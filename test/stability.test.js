import assert from "node:assert/strict";
import test from "node:test";
import { Assessment } from "../src/assessment.js";
import { gaussianQuality, scorePractice, scoreWholeSession } from "../src/analytics.js";
import { validateLesson } from "../src/lesson.js";
import { MasteryMeter } from "../src/mastery-meter.js";
import { indexPractice, lessonProgress } from "../src/practice-progress.js";
import { parseHistory, SessionEnd, SessionHistory } from "../src/session-history.js";
import { summarizeSession } from "../src/session-summary.js";
import { DYNAMIC_SCORING } from "../src/dynamics.js";

const eighths = [0, 48, 96, 144, 192, 240, 288, 336];
const baseLesson = {
    version: 2, title: "Stability test", bpm: 60, targetBpm: 60, bars: 1, time_signature: [4, 4],
    notation: { feel: "straight" }, stabilityTracks: ["snare"],
    tracks: [{ instrument: "snare", notes: eighths, sticking: "RLRRLRLL" }],
};
const entry = { id: "stability-test", lessonRevision: "same-revision", targetBpm: 60 };
const audioOrigin = 5;
const start = new Date(2026, 11, 14, 14).getTime();

const session = (lesson = baseLesson, options = {}) => new Assessment(lesson, { origin: audioOrigin, baseVelocity: null, ...options });
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} ≈ ${expected}`);
const quality = difference => gaussianQuality(difference, DYNAMIC_SCORING.stabilityVelocityWidth);

function hit(assessment, iteration, index, velocity, { instrument = "snare", source = "midi", errorMs = 0 } = {}) {
    const audioTime = assessment.expected(instrument, iteration, index).time + errorMs / 1000;
    return assessment.recordHit({ instrument, audioTime, originalTimeStamp: audioTime * 1000, velocity, source });
}

function finish(assessment, bars) {
    assessment.advance(assessment.origin + bars * 4 * assessment.secondsPerBeat + 0.2);
    return scorePractice(assessment, bars);
}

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

function deviation(values) {
    const mean = values.reduce((total, value) => total + value, 0) / values.length;
    return Math.sqrt(values.reduce((total, value) => total + (value - mean) ** 2, 0) / values.length);
}

test("eight comparable strokes warm up, then stability detects variation and gradual drift", () => {
    const sequences = [
        [60, 60, 60, 60, 60, 60, 60, 60],
        [60, 62, 58, 61, 59, 63, 60, 61],
        [45, 75, 50, 68, 42, 78, 55, 64],
        [35, 40, 45, 50, 55, 60, 65, 70],
    ];
    const scores = sequences.map(values => {
        const assessment = session();
        values.slice(0, -1).forEach((velocity, index) => hit(assessment, 0, index, velocity));
        assert.equal(finish(assessment, 1).stability, null);
        hit(assessment, 0, 7, values[7]);
        const { stability: { score } } = finish(assessment, 1);
        close(score, 100 * quality(deviation(values)));
        return score;
    });
    assert.equal(scores[0], 100);
    assert.ok(scores[1] > 95 && scores[2] < 30 && scores[3] < 40);
});

test("expected-note order, bar and loop boundaries, and a 12-stroke window", () => {
    const lesson = { ...baseLesson, bars: 2,
        tracks: [{ instrument: "snare", notes: [...eighths, 384], sticking: "RLRRLRLLR" }] };
    const assessment = session(lesson);
    const values = [10, 20, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75, 76];
    for (let index = 7; index >= 0; index--) hit(assessment, 0, index, values[index]);
    close(finish(assessment, 1).stability.score, 100 * quality(deviation(values.slice(0, 8))));
    hit(assessment, 0, 8, values[8]);
    for (let index = 0; index < 5; index++) hit(assessment, 1, index, values[index + 9]);
    hit(assessment, 1, 0, 127); // Extra.
    finish(assessment, 3);
    const whole = scoreWholeSession(assessment, 3).stabilityStats;
    assert.equal(whole.evaluationCount, 7);
    const expected = values.slice(7).reduce((sum, _value, index) => {
        const end = index + 8;
        return sum + quality(deviation(values.slice(Math.max(0, end - 12), end)));
    }, 0);
    close(whole.qualitySum, expected);
    assert.equal(scoreWholeSession(assessment, 1).stabilityStats.evaluationCount, 1);
    const restarted = session(lesson, { bpm: 90 });
    hit(restarted, 0, 0, 75);
    assert.equal(finish(restarted, 1).stabilityState, "warming-up");
});

test("Stability isolates categories and instruments, ignoring misses, extras, keyboard and pedal", () => {
    const lesson = { ...baseLesson, stabilityTracks: ["snare", "kick"], tracks: [
        { ...baseLesson.tracks[0], dynamics: { accents: [0, 192], unmarked: "ghost" } },
        { instrument: "kick", notes: eighths }, { instrument: "ride", notes: eighths },
        { instrument: "hi_hat_pedal", notes: [0], dynamics: { ghosts: [0] } },
    ] };
    const assessment = session(lesson);
    for (let bar = 0; bar < 5; bar++) {
        for (let index = 0; index < 8; index++) {
            if (!(bar === 0 && index === 0)) hit(assessment, bar, index, index % 4 === 0 ? 31 : 95);
            hit(assessment, bar, index, 50, { instrument: "kick", source: "keyboard" });
            hit(assessment, bar, index, 128, { instrument: "ride" });
        }
        hit(assessment, bar, 0, 127, { instrument: "hi_hat_pedal" });
    }
    const report = finish(assessment, 5);
    assert.equal(report.stability.score, 100);
    assert.ok(report.dynamics.score < 1);
    const { pads, evaluationCount } = scoreWholeSession(assessment, 5).stabilityStats;
    assert.equal(evaluationCount, 25);
    assert.deepEqual(pads.snare.categories, {
        neutral: { evaluationCount: 0, qualitySum: 0 },
        accent: { evaluationCount: 2, qualitySum: 2 },
        ghost: { evaluationCount: 23, qualitySum: 23 },
    });
    assert.equal(pads.kick.evaluationCount, 0);
    assert.equal(pads.ride, undefined);
    assert.equal(report.pads.find(pad => pad.instrument === "hi_hat_pedal").dynamicsState, "not-applicable");
    const disabled = session(lesson, { disabledInstruments: ["snare", "kick"] });
    assert.equal(finish(disabled, 1).stabilityState, "not-applicable");
});

test("two-bar live weighting uses evaluation counts and delayed corrections rebuild later windows", () => {
    const assessment = session();
    for (let index = 0; index < 8; index++) hit(assessment, 0, index, 45);
    hit(assessment, 1, 0, 75);
    hit(assessment, 1, 2, 75);
    finish(assessment, 2);
    const weight = 2 ** (-1 / 2);
    const first = Array(8).fill(45);
    const q1 = quality(deviation([...first, 75]));
    const q2 = quality(deviation([...first, 75, 75]));
    const received = [];
    const live = scorePractice(assessment, 2, 0, bar => received.push(bar.score));
    const whole = scoreWholeSession(assessment, 2);
    assert.equal(received[0], 100);
    close(live.stability.score, 100 * (weight + q1 + q2) / (weight + 2));
    close(live.pads[0].stability, live.stability.score);
    close(received[1], live.overall.score);
    close(whole.stability, 100 * (1 + q1 + q2) / 3);

    hit(assessment, 1, 1, 45);
    const corrected = scorePractice(assessment, 2, 2, bar => received.push(bar.score));
    const q3 = quality(deviation([...first, 75, 45]));
    const q4 = quality(deviation([...first, 75, 45, 75]));
    close(corrected.stability.score, 100 * (weight + q1 + q3 + q4) / (weight + 3));
    assert.equal(received.length, 2);
    assert.equal(scoreWholeSession(assessment, 2).stabilityStats.evaluationCount, 4);
});

test("Stability becomes stale and expires windows after eight bars", () => {
    const assessment = session();
    for (let index = 0; index < 8; index++) hit(assessment, 0, index, 40);
    assert.equal(finish(assessment, 4).stability.score, 100);
    assert.equal(finish(assessment, 5).stabilityState, "stale");
    assert.equal(finish(assessment, 5).pads[0].stabilityState, "stale");
    for (let index = 0; index < 7; index++) hit(assessment, 8, index, 100);
    assert.equal(finish(assessment, 9).stability, null);
    assert.equal(scoreWholeSession(assessment, 9).stability, 100);
    hit(assessment, 9, 0, 100);
    assert.equal(finish(assessment, 10).stability.score, 100);
});

test("the 10% blend applies only when sampled and preserves the existing overall", () => {
    const { stabilityTracks: _omitted, ...unconfigured } = baseLesson;
    const run = (lesson, timing, stability, source = "midi") => {
        const assessment = session(lesson);
        const errorMs = 50 * Math.sqrt(-2 * Math.log(timing / 100));
        const difference = 2 * DYNAMIC_SCORING.stabilityVelocityWidth * Math.sqrt(-2 * Math.log(stability / 100));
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
    assert.equal(summary.scoringVersion, 4);
    assert.equal(summary.liveScores.stability, 100);
    assert.equal(summary.sessionScores.stability, 100);
    assert.equal(summary.stability.evaluationCount, 9);
    assert.equal(summary.stability.pads.snare.categories.neutral.qualitySum, 9);
    assert.equal(summary.instruments.snare.velocities.neutral.count, 16);
    assert.equal(summary.loggedDurationMs, 8000);
    const old = structuredClone(summary);
    Object.assign(old, { id: "old", scoringVersion: 1, assessedDurationMs: 120_000, activeDurationMs: 120_000 });
    delete old.stability;
    delete old.dynamics;
    delete old.liveScores.stability;
    delete old.sessionScores.stability;
    delete old.instruments.snare.stability;
    delete old.instruments.snare.dynamics;
    const v2 = structuredClone(old);
    Object.assign(v2, { id: "pairwise", scoringVersion: 2 });
    const pairs = { pairCount: 15, qualitySum: 13.5 };
    const empty = { pairCount: 0, qualitySum: 0 };
    v2.stability = {
        ...pairs, algorithmVersion: 1, minimumPairs: 8, velocityWidth: 15, weight: 0.1, enabledTracks: ["snare"],
        pads: { snare: { ...pairs, categories: { neutral: empty, accent: empty, ghost: pairs } } },
    };
    const velocity = v2.instruments.snare.velocities;
    [velocity.neutral, velocity.ghost] = [velocity.ghost, velocity.neutral];
    for (const counts of [v2.counts, v2.instruments.snare.counts]) {
        Object.assign(counts, { dynamicsTargeted: 16, dynamicsValid: 16, dynamicsOnTarget: 4 });
    }
    v2.instruments.snare.stability = v2.sessionScores.stability = 90;
    v2.liveScores.stability = 89;
    v2.sessionScores.dynamics = 25;
    v2.liveScores.dynamics = 26.1;
    const serialize = (...sessions) => JSON.stringify({ version: 1, sessions });
    let stored = null;
    const history = new SessionHistory({ getItem: () => stored, setItem: (_key, value) => { stored = value; } });
    assert.equal(history.import(serialize(old, v2, summary)), 3);
    assert.equal(history.import(serialize(old, v2, summary)), 0);
    const [legacy, pairwise, current] = parseHistory(history.export());
    assert.deepEqual(pairwise, v2);
    assert.equal(legacy.sessionScores.stability, null);
    assert.equal(legacy.liveScores.stability, null);
    assert.equal(legacy.instruments.snare.stability, null);
    assert.deepEqual(current, summary);
    assert.equal(lessonProgress(indexPractice([legacy]), entry).masteredBpm, 60);
    assert.throws(() => parseHistory(serialize({ ...summary, stability: { ...summary.stability, evaluationCount: 1 } })),
        /Invalid practice session/);
});

test("history can retain an available session score with a stale live score", () => {
    const lesson = { ...baseLesson, tracks: [{ ...baseLesson.tracks[0], dynamics: { ghosts: eighths } }] };
    const assessment = session(lesson);
    for (let index = 0; index < 8; index++) hit(assessment, 0, index, 60);
    const liveReport = finish(assessment, 5);
    const summary = summarizeSession(assessment, {
        id: "stale", entry, lesson, startedAt: start, originAt: start, endedAt: start + 20200,
        elapsedSeconds: 20.2, completedBars: 5, liveReport, terminationReason: SessionEnd.STOP,
    });
    assert.equal(summary.liveScores.stability, null);
    assert.equal(summary.liveScores.dynamics, null);
    assert.equal(summary.sessionScores.stability, 100);
    assert.equal(summary.sessionScores.dynamics, 100);
    assert.equal(summary.loggedDurationMs, 4000);
    assert.deepEqual(parseHistory(JSON.stringify({ version: 1, sessions: [summary] })), [summary]);
});
