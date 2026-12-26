import assert from "node:assert/strict";
import test from "node:test";
import { Assessment } from "../src/assessment.js";
import { gaussianQuality, scorePractice, scoreWholeSession } from "../src/analytics.js";
import { TICKS_PER_BEAT } from "../src/music-time.js";
import { lessonNotation } from "../src/notation/model.js";
import { lessonEvents } from "../src/playback.js";

const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} ≈ ${expected}`);
const eighths = [0, 48, 96, 144, 192, 240, 288, 336];
const accents = [0, 96, 192, 288];
const relative = { instrument: "snare", notes: eighths, dynamics: { accents } };
const quality = error => gaussianQuality(error, 10);

function practice(tracks = [relative], options = {}, stabilityTracks = []) {
    const lesson = { version: 2, title: "Dynamics", bpm: 60, bars: 1, time_signature: [4, 4],
        notation: { feel: "straight" }, tracks, stabilityTracks };
    return new Assessment(lesson, { origin: 1, baseVelocity: null, ...options });
}

function hit(assessment, bar, index, velocity, instrument = "snare", source = "midi") {
    const { time: audioTime } = assessment.expected(instrument, bar, index);
    return assessment.recordHit({ instrument, audioTime, originalTimeStamp: 1000 * audioTime, velocity, source });
}

function closeBar(assessment, completed) {
    assessment.advance(1.2 + completed * 4);
    return scorePractice(assessment, completed);
}

function playRelative(assessment, bar, accent, normal) {
    for (let index = 0; index < eighths.length; index++) {
        const result = hit(assessment, bar, index, index % 2 ? normal : accent);
        assert.equal(result.dynamicsStatus, undefined);
    }
}

test("relative contrast recognizes quiet accents and distinguishes the two practice examples", () => {
    for (const [accent, normal, expected] of [
        [98, 84, 100 * quality(11)], [117, 81, 100], [60, 30, 100], [110, 80, 100],
        [90, 65, 100], [80, 60, 100 * quality(5)], [80, 65, 100 * quality(10)],
        [80, 75, 100 * quality(20)], [70, 70, 100 * quality(25)], [40, 70, 100 * quality(55)],
    ]) {
        const assessment = practice();
        playRelative(assessment, 0, accent, normal);
        const { dynamics, pads } = closeBar(assessment, 1);
        close(dynamics.score, expected);
        close(pads[0].dynamics, expected);
        assert.equal(scoreWholeSession(assessment, 1).dynamicsStats.objectives.contrast.evaluationCount, 1);
    }
});

test("normal is the preferred contrast reference and ghosts form their own equally weighted objective", () => {
    const notes = [...eighths, 24, 120, 216, 312].sort((a, b) => a - b);
    const ghosts = [24, 120, 216, 312];
    const assessment = practice([{ ...relative, notes, dynamics: { accents, ghosts } }]);
    for (const [index, tick] of notes.entries()) {
        hit(assessment, 0, index, accents.includes(tick) ? 70 : ghosts.includes(tick) ? 30 : 65);
    }
    const report = closeBar(assessment, 1);
    close(report.dynamics.score, 50 * (1 + quality(20)));
    const { dynamicsStats } = scoreWholeSession(assessment, 1);
    assert.deepEqual(dynamicsStats.pads.snare.applicable, { contrast: "neutral", ghost: true, accentFallback: false });
    assert.equal(dynamicsStats.objectives.ghost.evaluationCount, 4);
});

test("ghosts are the contrast reference when all unaccented notes are ghosts", () => {
    const assessment = practice([{ ...relative, dynamics: { accents, unmarked: "ghost" } }]);
    for (const [index, tick] of eighths.entries()) {
        hit(assessment, 0, index, accents.includes(tick) ? 90 : 70);
    }
    close(closeBar(assessment, 1).dynamics.score, 100 * quality(5));
    const { dynamicsStats } = scoreWholeSession(assessment, 1);
    assert.equal(dynamicsStats.pads.snare.applicable.contrast, "ghost");
});

test("notation, playback and expected notes agree, including scoped unmarked ghost metadata", () => {
    const tracks = [
        { ...relative, dynamics: { accents: [0], ghosts: [48], unmarked: "ghost" } },
        { instrument: "kick", notes: [0, 96], dynamics: { accents: [0] } },
    ];
    const lesson = { version: 2, title: "Notation", bpm: 60, bars: 1, time_signature: [4, 4],
        notation: { feel: "straight" }, tracks };
    const assessment = new Assessment(lesson, { origin: 1 });
    const marks = new Map(lessonNotation(lesson).bars[0].voices.flatMap(voice => voice.notes)
        .flatMap(note => note.refs.map(ref => [ref.id, ref.dynamicMark])));
    for (const { instrument, dynamic, offset } of lessonEvents(lesson, lesson.bpm, [], false)) {
        const tick = Math.round(offset * TICKS_PER_BEAT);
        assert.equal(assessment.tracks.get(instrument).notes.find(note => note.tick === tick).dynamic, dynamic);
        assert.equal(marks.get(`${instrument}:${tick}`), dynamic === "neutral" ? undefined : dynamic);
    }
    assert.equal(marks.get("snare:0"), "accent");
    assert.equal(marks.get("snare:48"), "ghost");
    assert.equal(marks.get("snare:96"), "ghost");
    assert.equal(marks.get("kick:96"), undefined);
});

test("absolute targets have smooth one-sided quality and preserve calibrated cutoffs", () => {
    for (const [velocity, error] of [[30, 0], [65, 0], [70, 5], [75, 10], [85, 20], [95, 30]]) {
        const assessment = practice([{ instrument: "snare", notes: [0], dynamics: { ghosts: [0] } }]);
        const result = hit(assessment, 0, 0, velocity);
        assert.equal(result.dynamicsStatus, error ? "too_loud" : "on_target");
        close(closeBar(assessment, 1).dynamics.score, 100 * quality(error));
    }
    const tracks = [
        { instrument: "snare", notes: [0], dynamics: { ghosts: [0] } },
        { instrument: "kick", notes: [0], dynamics: { accents: [0] } },
        { instrument: "ride", notes: [0] },
    ];
    const assessment = practice(tracks, { dynamicsByInstrument: {
        snare: { ghostMaxVelocity: 35, accentMinVelocity: 90 },
        kick: { ghostMaxVelocity: 40, accentMinVelocity: 80 },
    } });
    assert.equal(hit(assessment, 0, 0, 40).dynamicsStatus, "too_loud");
    assert.equal(hit(assessment, 0, 0, 70, "kick").dynamicsStatus, "too_soft");
    assert.equal(hit(assessment, 0, 0, 127, "ride").dynamicsStatus, undefined);
    const report = closeBar(assessment, 1);
    close(report.dynamics.score, 50 * (quality(5) + quality(10)));
    close(report.pads.find(pad => pad.instrument === "kick").dynamics, 100 * quality(10));
    assert.equal(report.pads.find(pad => pad.instrument === "ride").dynamicsState, "not-applicable");
});

test("separate instruments cannot form contrast, and a calibration fallback stays off during warm-up", () => {
    const assessment = practice([relative, { instrument: "kick", notes: eighths }]);
    for (let index = 0; index < eighths.length; index++) {
        const result = hit(assessment, 0, index, 30, "snare", index % 2 ? "keyboard" : "midi");
        assert.equal(result.dynamicsStatus, undefined);
        hit(assessment, 0, index, 1, "kick");
    }
    const report = closeBar(assessment, 1);
    assert.equal(report.dynamics, null);
    assert.equal(report.dynamicsState, "warming-up");
    assert.equal(report.pads.find(pad => pad.instrument === "kick").dynamicsState, "not-applicable");
    const { dynamicsStats } = scoreWholeSession(assessment, 1);
    assert.equal(dynamicsStats.objectives.accentFallback.evaluationCount, 0);
});

test("sparse contrast requires fresh samples in both categories and expires observations after eight bars", () => {
    const assessment = practice([{ instrument: "snare", notes: [0, 96], dynamics: { accents: [0] } }]);
    for (let bar = 0; bar < 3; bar++) {
        hit(assessment, bar, 0, 60);
        hit(assessment, bar, 1, 30);
    }
    assert.equal(closeBar(assessment, 3).dynamics, null);
    hit(assessment, 3, 0, 60);
    hit(assessment, 3, 1, 30);
    assert.equal(closeBar(assessment, 4).dynamics.score, 100);
    hit(assessment, 4, 0, 60);
    assert.equal(closeBar(assessment, 7).dynamics.score, 100);
    assert.equal(closeBar(assessment, 8).dynamicsState, "stale");
    hit(assessment, 11, 0, 60);
    hit(assessment, 11, 1, 30);
    assert.equal(closeBar(assessment, 12).dynamics, null);
    assert.equal(scoreWholeSession(assessment, 12).dynamicsStats.objectives.contrast.evaluationCount, 1);
});

test("live Dynamics weighs recent samples, while whole-session Dynamics weighs actual evaluations equally", () => {
    const assessment = practice([{ instrument: "snare", notes: [0, 96], dynamics: { ghosts: [0, 96] } }]);
    hit(assessment, 0, 0, 85);
    hit(assessment, 0, 1, 85);
    hit(assessment, 1, 0, 60);
    const expectedLive = 100 * (2 * 2 ** (-1 / 2) * quality(20) + 1) / (2 * 2 ** (-1 / 2) + 1);
    const report = closeBar(assessment, 2);
    close(report.dynamics.score, expectedLive);
    close(report.pads[0].dynamics, expectedLive);
    close(scoreWholeSession(assessment, 2).dynamics, 100 * (2 * quality(20) + 1) / 3);
    close(closeBar(assessment, 5).dynamics.score, expectedLive);
    assert.equal(closeBar(assessment, 6).pads[0].dynamicsState, "stale");
});

test("balanced ghost and accent objectives pool instrument evaluations by count and preserve overall weights", () => {
    const assessment = practice([
        relative,
        { instrument: "kick", notes: [0, 96], dynamics: { accents: [0, 96] } },
        { instrument: "ride", notes: [0], dynamics: { ghosts: [0] } },
    ], {}, ["snare"]);
    playRelative(assessment, 0, 80, 60);
    hit(assessment, 0, 0, 65, "kick");
    hit(assessment, 0, 1, 80, "kick");
    hit(assessment, 0, 0, 55, "ride");
    playRelative(assessment, 1, 80, 60);
    hit(assessment, 1, 0, 65, "kick");
    hit(assessment, 1, 1, 80, "kick");
    hit(assessment, 1, 0, 55, "ride");
    const report = closeBar(assessment, 2);
    const expected = 50 * ((quality(5) + quality(10) + 1) / 3 + quality(10));
    close(report.dynamics.score, expected);
    close(report.overall.score, 0.504 * report.timing + 0.216 * report.consistency.score
        + 0.18 * expected + 0.10 * report.stability.score);
});

test("contrast uses only the latest twelve strokes of each category", () => {
    const assessment = practice();
    playRelative(assessment, 0, 40, 100);
    playRelative(assessment, 1, 90, 60);
    playRelative(assessment, 2, 90, 60);
    playRelative(assessment, 3, 90, 60);
    closeBar(assessment, 4);
    const sample = scoreWholeSession(assessment, 4).dynamicsStats.objectives.contrast;
    assert.equal(sample.evaluationCount, 4);
    // Bar contrasts are -60, -15, 0 and 30. The fourth bar discards the first.
    close(sample.qualitySum, quality(85) + quality(40) + quality(25) + 1);
});

test("global Dynamics stays live while a different pad becomes stale", () => {
    const assessment = practice([
        { instrument: "snare", notes: [0], dynamics: { ghosts: [0] } },
        { instrument: "kick", notes: [0], dynamics: { accents: [0] } },
    ]);
    hit(assessment, 0, 0, 90);
    for (let bar = 0; bar < 5; bar++) hit(assessment, bar, 0, 85, "kick");
    const report = closeBar(assessment, 5);
    assert.equal(report.pads.find(pad => pad.instrument === "snare").dynamicsState, "stale");
    assert.equal(report.pads.find(pad => pad.instrument === "kick").dynamicsState, "valid");
    assert.equal(report.dynamics.score, 100);
    close(scoreWholeSession(assessment, 5).dynamics, 50 * (1 + quality(25)));
});
