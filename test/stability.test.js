import assert from "node:assert/strict";
import test from "node:test";
import { Assessment } from "../src/assessment.js";
import { gaussianQuality, scorePractice, scoreWholeSession } from "../src/analytics.js";
import { validateLesson } from "../src/lesson.js";
import { MasteryMeter } from "../src/mastery-meter.js";
import { indexPractice, lessonProgress } from "../src/practice-progress.js";
import { parseHistory, SessionEnd, SessionHistory } from "../src/session-history.js";
import { summarizeSession } from "../src/session-summary.js";
import { DEFAULT_STABILITY } from "../src/stability.js";

const eighths = [0, 48, 96, 144, 192, 240, 288, 336];
const baseLesson = {
    version: 2, title: "Stability test", bpm: 60, targetBpm: 60, bars: 1, time_signature: [4, 4],
    notation: { feel: "straight" }, stabilityTracks: ["snare"],
    tracks: [{ instrument: "snare", notes: eighths, sticking: "RLRRLRLL" }],
};
const entry = { id: "stability-test", lessonRevision: "same-revision", targetBpm: 60 };
const audioOrigin = 5;
const start = new Date(2026, 11, 14, 14).getTime();

const session = (lesson = baseLesson, options = {}) => new Assessment(lesson, { origin: audioOrigin, ...options });
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} ≈ ${expected}`);
const quality = difference => gaussianQuality(difference, DEFAULT_STABILITY.stabilityVelocityWidth);

function hit(assessment, iteration, index, velocity, { instrument = "snare", source = "midi", errorMs = 0 } = {}) {
    const audioTime = assessment.expected(instrument, iteration, index).time + errorMs / 1000;
    return assessment.recordHit({ instrument, audioTime, originalTimeStamp: audioTime * 1000, velocity, source });
}

function finish(assessment, bars) {
    assessment.advance(assessment.origin + bars * 4 * assessment.secondsPerBeat + 0.2);
    return scorePractice(assessment, bars);
}

test("Stability uses the Gaussian quality in MIDI velocity units", () => {
    assert.equal(quality(0), 1);
    close(quality(15), 0.6065306597);
    close(quality(30), 0.1353352832);
    for (let difference = 0; difference <= 126; difference++) {
        assert.equal(quality(-difference), quality(difference));
        assert.ok(quality(difference) > 0 && quality(difference) <= 1);
    }
});

test("Stability metadata validates both lesson versions and excludes pedal hi-hat", () => {
    const tracks = [...baseLesson.tracks, { instrument: "hi_hat_pedal", notes: [0] }];
    for (const stabilityTracks of [null, {}, "snare", ["ride"], ["invalid"], ["snare", "snare"], ["hi_hat_pedal"]]) {
        assert.throws(() => validateLesson({ ...baseLesson, tracks, stabilityTracks }), /lesson.stabilityTracks/);
    }
    for (const stabilityTracks of [["snare"], []]) {
        assert.doesNotThrow(() => validateLesson({ ...baseLesson, tracks, stabilityTracks }));
        assert.doesNotThrow(() => validateLesson({
            version: 1, title: "Version one", bpm: 60, bars: 1, time_signature: [4, 4],
            tracks: [{ instrument: "snare", notes: [0] }], stabilityTracks,
        }));
    }
});

test("pairs are ordered by expected notes, ignore sticking and cross both bar and loop boundaries", () => {
    const lesson = { ...baseLesson, bars: 2,
        tracks: [{ instrument: "snare", notes: [...eighths, 384], sticking: "RLRRLRLLR" }] };
    const assessment = session(lesson);
    for (let index = 7; index >= 0; index--) hit(assessment, 0, index, 62 + index);
    assert.equal(finish(assessment, 1).stability, null);
    assert.equal(scoreWholeSession(assessment, 1).stabilityStats.pairCount, 7);
    hit(assessment, 0, 8, 70);
    close(finish(assessment, 2).stability.score, 100 * quality(1));
    assert.equal(scoreWholeSession(assessment, 2).stabilityStats.pairCount, 8);
    hit(assessment, 1, 0, 71);
    hit(assessment, 1, 0, 127); // Extra.
    close(finish(assessment, 3).stability.score, 100 * quality(1));
    assert.equal(scoreWholeSession(assessment, 3).stabilityStats.pairCount, 9);
    assert.equal(scoreWholeSession(assessment, 1).stabilityStats.pairCount, 7);
    const restarted = session(lesson, { bpm: 90 });
    hit(restarted, 0, 0, 71);
    assert.equal(finish(restarted, 1).stability, null);
    assert.equal(scoreWholeSession(restarted, 1).stabilityStats.pairCount, 0);
});

test("only comparable matched MIDI notes contribute, including wrongly played accents", () => {
    const lesson = { ...baseLesson, stabilityTracks: ["snare", "kick"], tracks: [
        { ...baseLesson.tracks[0], dynamics: { accents: [0, 192], unmarked: "ghost" } },
        { instrument: "kick", notes: eighths }, { instrument: "ride", notes: eighths },
    ] };
    const assessment = session(lesson);
    for (let index = 0; index < 8; index++) {
        hit(assessment, 0, index, index % 4 === 0 ? 35 : 100);
        hit(assessment, 0, index, 50, { instrument: "kick" });
        hit(assessment, 0, index, index % 2 ? 10 : 120, { instrument: "ride" });
    }
    const report = finish(assessment, 1);
    assert.equal(report.stability.score, 100);
    assert.equal(report.dynamics.score, 0);
    assert.ok(report.pads.every(pad => pad.stability === null));
    const { pads, pairCount } = scoreWholeSession(assessment, 1).stabilityStats;
    assert.equal(pairCount, 13);
    assert.deepEqual(pads.snare.categories, {
        neutral: { pairCount: 0, qualitySum: 0 },
        accent: { pairCount: 1, qualitySum: 1 },
        ghost: { pairCount: 5, qualitySum: 5 },
    });
    assert.equal(pads.ride, undefined);
    const disabled = session(lesson, { disabledInstruments: ["snare", "kick"] });
    assert.equal(finish(disabled, 1).stability, null);
    assert.deepEqual(scoreWholeSession(disabled, 1).stabilityStats.enabledTracks, []);
});

test("misses, invalid MIDI velocities and keyboard hits break only their own group's chain", () => {
    const lesson = { ...baseLesson, tracks: [
        { ...baseLesson.tracks[0], dynamics: { accents: [0, 96, 192, 288], unmarked: "ghost" } },
    ] };
    const assessment = session(lesson);
    hit(assessment, 0, 0, 85);
    hit(assessment, 0, 1, 35);
    // Miss index 2, an accent.
    hit(assessment, 0, 3, 35);
    hit(assessment, 0, 4, 85);
    hit(assessment, 0, 5, 35, { source: "keyboard" });
    hit(assessment, 0, 6, 85);
    hit(assessment, 0, 7, 35);
    hit(assessment, 1, 0, 128);
    hit(assessment, 1, 1, 35);
    hit(assessment, 1, 2, 85);
    finish(assessment, 2);
    const { categories } = scoreWholeSession(assessment, 2).stabilityStats.pads.snare;
    assert.equal(categories.accent.pairCount, 1);
    assert.equal(categories.ghost.pairCount, 2);
});

test("bar weighting uses pair counts, preserves the mastery prefix and updates late corrections", () => {
    const assessment = session();
    for (let index = 0; index < 8; index++) hit(assessment, 0, index, 45);
    hit(assessment, 1, 0, 75);
    hit(assessment, 1, 2, 75);
    finish(assessment, 2);
    const weight = 2 ** (-1 / 8);
    const weighted = (pairs, sum) => 100 * (7 * weight + sum) / (7 * weight + pairs);
    const received = [];
    const live = scorePractice(assessment, 2, 0, bar => received.push(bar.score));
    const whole = scoreWholeSession(assessment, 2);
    assert.equal(received[0], 100);
    close(live.stability.score, weighted(1, quality(30)));
    close(live.pads[0].stability, live.stability.score);
    close(live.overall.score, 0.9 * live.timing + 0.1 * live.stability.score);
    close(received[1], live.overall.score);
    close(whole.stability, 100 * (7 + quality(30)) / 8);
    close(whole.overall, 0.9 * whole.timing + 0.1 * whole.stability);

    hit(assessment, 1, 1, 45);
    const corrected = scorePractice(assessment, 2, 2, bar => received.push(bar.score));
    close(corrected.stability.score, weighted(3, 3 * quality(30)));
    assert.equal(scoreWholeSession(assessment, 2).stabilityStats.pairCount, 10);
    assert.equal(received.length, 2, "mastery only receives each bar once");

    hit(assessment, 1, 7, 75);
    hit(assessment, 2, 0, 75);
    finish(assessment, 3);
    assert.equal(scoreWholeSession(assessment, 3).stabilityStats.pairCount, 11);
    hit(assessment, 1, 6, 75); // Correction adds a pair in bar 2, retains the pair in bar 3.
    assert.equal(scoreWholeSession(assessment, 3).stabilityStats.pairCount, 12);
});

test("a delayed correction rebuilds its outgoing pair in the next loop", () => {
    const assessment = session();
    hit(assessment, 0, 6, 30);
    hit(assessment, 1, 0, 50);
    finish(assessment, 2);
    assert.equal(scoreWholeSession(assessment, 2).stabilityStats.pairCount, 0);
    hit(assessment, 0, 7, 40);
    assert.equal(scoreWholeSession(assessment, 1).stabilityStats.pairCount, 1);
    const corrected = scoreWholeSession(assessment, 2).stabilityStats;
    assert.equal(corrected.pairCount, 2);
    close(corrected.qualitySum, 2 * quality(10));
});

test("the 10% blend applies only when sampled and preserves the existing overall", () => {
    const { stabilityTracks: _omitted, ...unconfigured } = baseLesson;
    const run = (lesson, timing, stability, source = "midi") => {
        const assessment = session(lesson);
        const errorMs = 50 * Math.sqrt(-2 * Math.log(timing / 100));
        const difference = 15 * Math.sqrt(-2 * Math.log(stability / 100));
        for (let bar = 0; bar < 2; bar++) {
            for (let index = 0; index < 8; index++) {
                hit(assessment, bar, index, index % 2 ? 50 + Math.round(difference) : 50, { errorMs, source });
            }
        }
        return finish(assessment, 2);
    };
    for (const [timing, stability, blended] of [[90, 80, 89], [85, 70, 83.5]]) {
        const configured = run(baseLesson, timing, stability);
        close(configured.overall.score, 0.9 * timing + 0.1 * configured.stability.score);
        assert.ok(Math.abs(configured.overall.score - blended) < 0.25, "MIDI velocities are integers");
        assert.equal(run(unconfigured, timing, stability).stability, null);
        close(run(unconfigured, timing, stability).overall.score, timing);
        close(run({ ...baseLesson, stabilityTracks: [] }, timing, stability).overall.score, timing);
        const keyboard = run(baseLesson, timing, stability, "keyboard");
        assert.equal(keyboard.stability, null);
        close(keyboard.overall.score, timing);
    }
});

test("Mastery uses Stability when available and preserves a latched achievement", () => {
    const assessment = session();
    const meter = new MasteryMeter(assessment, baseLesson, entry, start);
    for (let bar = 0; bar < 30; bar++) {
        for (let index = 0; index < 8; index++) hit(assessment, bar, index, 60);
    }
    assessment.advance(audioOrigin + 120.2);
    scorePractice(assessment, 30, 0, result => meter.recordBar(result, start + 120_200));
    assert.equal(meter.result.achieved, true);
    for (let bar = 30; bar < 70; bar++) {
        for (let index = 0; index < 8; index++) hit(assessment, bar, index, index % 2 ? 90 : 30, { errorMs: 25 });
    }
    assessment.advance(audioOrigin + 280.2);
    const live = scorePractice(assessment, 70, 30, result => meter.recordBar(result, start + 280_200));
    assert.ok(live.timing > 85 && live.overall.score < 85);
    assert.equal(meter.result.achieved, true);
    assert.ok(meter.result.belowThresholdDurationSeconds > 0);
});

test("history round-trips Stability aggregates and legacy mastery without reconstructing scores", () => {
    const assessment = session();
    for (let loop = 0; loop < 2; loop++) {
        for (let index = 0; index < 8; index++) hit(assessment, loop, index, 60);
    }
    const liveReport = finish(assessment, 2);
    const summary = summarizeSession(assessment, {
        id: "new", entry, lesson: baseLesson, startedAt: start, originAt: start, endedAt: start + 8200,
        elapsedSeconds: 8.2, completedBars: 2, liveReport, terminationReason: SessionEnd.STOP,
    });
    assert.equal(summary.scoringVersion, 2);
    assert.equal(summary.liveScores.stability, 100);
    assert.equal(summary.sessionScores.stability, 100);
    assert.equal(summary.stability.pairCount, 15);
    assert.equal(summary.stability.pads.snare.categories.neutral.qualitySum, 15);
    assert.equal(summary.instruments.snare.velocities.neutral.count, 16);
    assert.equal(summary.loggedDurationMs, 8000);
    const old = structuredClone(summary);
    Object.assign(old, { id: "old", scoringVersion: 1, assessedDurationMs: 120_000, activeDurationMs: 120_000 });
    delete old.stability;
    delete old.liveScores.stability;
    delete old.sessionScores.stability;
    delete old.instruments.snare.stability;
    const serialize = (...sessions) => JSON.stringify({ version: 1, sessions });
    let stored = null;
    const history = new SessionHistory({ getItem: () => stored, setItem: (_key, value) => { stored = value; } });
    assert.equal(history.import(serialize(old, summary)), 2);
    assert.equal(history.import(serialize(old, summary)), 0);
    const [legacy, current] = parseHistory(history.export());
    assert.equal(legacy.sessionScores.stability, null);
    assert.equal(legacy.liveScores.stability, null);
    assert.equal(legacy.instruments.snare.stability, null);
    assert.deepEqual(current, summary);
    assert.equal(lessonProgress(indexPractice([legacy]), entry).masteredBpm, 60);
    assert.throws(() => parseHistory(serialize({ ...summary, stability: { ...summary.stability, pairCount: 1 } })),
        /Invalid practice session/);
});
