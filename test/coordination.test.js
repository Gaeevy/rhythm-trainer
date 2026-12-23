import test from "node:test";
import assert from "node:assert/strict";
import { INSTRUMENTS } from "../src/instruments.js";
import { Assessment } from "../src/assessment.js";
import { scorePractice, scoreWholeSession } from "../src/analytics.js";
import { pairStats, reportPairs } from "../src/coordination.js";
import { parseHistory } from "../src/session-history.js";
import { summarizeSession } from "../src/session-summary.js";
import { tempoGrid } from "../src/session-report.js";

const lesson = {
    title: "Test", version: 1, bpm: 60, time_signature: [4, 4], bars: 1,
    tracks: ["hi_hat_pedal", "snare", "kick"].map(instrument => ({ instrument, notes: [96, 288] })),
};
function strike(assessment, instrument, time) {
    assessment.recordHit({ instrument, audioTime: time, originalTimeStamp: time * 1000, source: "midi", velocity: 72 });
}

test("pair offsets retain direction, separate beats, and count misses without inventing gaps", () => {
    const a = new Assessment(lesson, { origin: 0 });
    for (const time of [1, 3]) strike(a, "snare", time);
    strike(a, "hi_hat_pedal", 1.020);
    strike(a, "hi_hat_pedal", 2.96);
    strike(a, "kick", 1);
    a.advance(4.2);
    const record = summarizeSession(a, {
        id: "pair", entry: { id: "test", lessonRevision: "r1" }, lesson, startedAt: 0, endedAt: 4200,
        originAt: 0, elapsedSeconds: 4.2, completedBars: 1, terminationReason: "manual-stop",
    });
    const [saved] = parseHistory(JSON.stringify({ version: 1, sessions: [record] }));
    const pairs = reportPairs(saved.coordination);
    assert.equal(pairs.length, 3);
    const pair = pairs.find(p => p.instruments.join("/") === "snare/hi_hat_pedal");
    assert.deepEqual(Object.keys(pair.beats), ["2", "4"]);
    assert.equal(Math.round(pair.beats[2].sum), 20);
    assert.equal(Math.round(pair.beats[4].sum), -40);
    assert.equal(pair.histogram[7], 1);
    assert.equal(pair.histogram[1], 1);
    const stats = pairStats(Object.values(pair.beats));
    assert.deepEqual([stats.bias, stats.gap, stats.deviation, stats.closePercent].map(Math.round), [-10, 30, 30, 50]);
    const kick = pairs.find(p => p.instruments.join("/") === "kick/snare");
    const gap = pairStats([kick.beats[4]]);
    assert.equal(gap.expected, 1);
    assert.equal(gap.matched, 0);
    assert.equal(gap.gap, null);
    assert.equal(gap.score, 0);
    assert.equal(saved.sessionScores.consistency, scorePractice(a, 1).consistency.score);
    assert.equal(saved.counts.simultaneousGroups, 2);
    assert.equal(saved.sessionScores.coordination, undefined);
});

test("final projection includes a timestamped late correction and excludes unfinished bars", () => {
    const a = new Assessment({ ...lesson, tracks: lesson.tracks.slice(0, 2) }, { origin: 0 });
    strike(a, "snare", 1);
    a.advance(4.2);
    strike(a, "hi_hat_pedal", 0.99);
    const report = scoreWholeSession(a, 1);
    const stats = pairStats(Object.values(report.coordination.pairs[0].beats));
    assert.equal(stats.expected, 2);
    assert.equal(stats.matched, 1);
    assert.equal(Math.round(stats.bias), -10);
    assert.equal(stats.score, report.consistency);
    assert.equal(stats.deviation, null);
    assert.equal(scoreWholeSession(a, 0).coordination, null);
    assert.deepEqual(reportPairs(undefined), []);
    assert.deepEqual(reportPairs({ version: 1, pairs: [null, {}] }), []);
});

test("tempo cells point to the latest measured attempt for a comparable setup", () => {
    const original = { lessonId: "a", lessonRevision: "r", scoringVersion: 3, inputMode: "midi",
        enabledInstruments: ["snare", "kick"], practiceDate: "2026-01-02", bpm: 90, endedAt: 10,
        sessionScores: { overall: 80, consistency: 50 } };
    const recent = { ...original, endedAt: 20, sessionScores: { overall: 85, consistency: null } };
    const excluded = [{ lessonId: "b" }, { lessonRevision: "old" }, { scoringVersion: 2 },
        { inputMode: "keyboard" }, { enabledInstruments: ["snare"] }].map(change => ({ ...original, endedAt: 30, ...change }));
    const sessions = [recent, original, { ...original, bpm: 100 }, ...excluded];
    const grid = tempoGrid(sessions, original, "consistency");
    assert.deepEqual(grid.tempos, [90, 100]);
    assert.equal(grid.dates.get(original.practiceDate).get(90), original);
    assert.equal(tempoGrid(sessions, original, "overall").dates.get(original.practiceDate).get(90), recent);
});

test("all kit pairs across four beats fit in a single backend record", () => {
    const tracks = Object.keys(INSTRUMENTS).map(instrument => ({ instrument, notes: [0, 96, 192, 288] }));
    const kit = { ...lesson, tracks };
    const a = new Assessment(kit, { origin: 1 });
    for (let beat = 1; beat <= 4; beat++) {
        tracks.forEach(({ instrument }, i) => strike(a, instrument, beat + Math.sin(i) / 100));
    }
    a.advance(5.2);
    const record = summarizeSession(a, {
        id: "kit", entry: { id: "kit", lessonRevision: "r1" }, lesson: kit, startedAt: 0, endedAt: 4200,
        originAt: 0, elapsedSeconds: 4.2, completedBars: 1, terminationReason: "manual-stop",
    });
    assert.equal(reportPairs(record.coordination).length, tracks.length * (tracks.length - 1) / 2);
    assert.ok(Buffer.byteLength(JSON.stringify(record)) < 128 * 1024);
});

test("old practice dates do not leave empty tempo columns", () => {
    const session = { enabledInstruments: ["snare"], sessionScores: { overall: 80 } };
    const sessions = Array.from({ length: 31 }, (_, i) => ({
        ...session, practiceDate: "2026-01-" + String(i + 1).padStart(2, "0"), bpm: i ? 90 : 70,
    }));
    const grid = tempoGrid(sessions, session, "overall");
    assert.equal(grid.dates.size, 30);
    assert.deepEqual(grid.tempos, [90]);
});

test("timing detail folds exact ticks across bars and keeps a short final block", () => {
    const pattern = { ...lesson, bars: 2, tracks: [
        { instrument: "ride", notes: [96, 160, 480] },
        { instrument: "hi_hat_pedal", notes: [96, 480] },
    ] };
    const a = new Assessment(pattern, { origin: 0 });
    for (let bar = 0; bar < 8; bar++) {
        strike(a, "ride", bar * 4 + 1);
        strike(a, "hi_hat_pedal", bar * 4 + 1);
        if (bar % 2 === 0) strike(a, "ride", bar * 4 + 160 / 96);
    }
    strike(a, "ride", 32.5); // Extra.
    strike(a, "ride", 33.02);
    a.advance(36.2);
    strike(a, "hi_hat_pedal", 32.99); // Correct a finalized miss.
    strike(a, "ride", 37); // Unfinished bar.
    const record = summarizeSession(a, {
        id: "ticks", entry: { id: "test", lessonRevision: "r1" }, lesson: pattern, startedAt: 0, endedAt: 37200,
        originAt: 0, elapsedSeconds: 37.2, completedBars: 9, terminationReason: "manual-stop",
    });
    const [saved] = parseHistory(JSON.stringify({ version: 1, sessions: [record] }));
    const { version, byTick, blocks } = saved.timingDetail;
    assert.equal(version, 1);
    assert.deepEqual(Object.keys(byTick.ride), ["96", "160"]);
    assert.equal(byTick.ride[96].count, 9);
    assert.equal(Math.round(byTick.ride[96].sum), 20);
    assert.equal(Math.round(byTick.ride[96].sumSquares), 400);
    assert.equal(Math.round(byTick.hi_hat_pedal[96].sum), -10);
    assert.equal(Math.round(byTick.hi_hat_pedal[96].absoluteSum), 10);
    assert.equal(byTick.ride[160].expected, 5);
    assert.equal(byTick.ride[160].count, 4);
    assert.deepEqual(blocks.map(b => [b.bars, b.expected, b.matched, b.extra, b.simultaneousGroups]),
        [[8, 20, 20, 0, 8], [1, 3, 2, 1, 1]]);
    assert.equal(blocks[0].timing, 100);
    assert.equal(blocks[0].consistency, 100);
    assert.ok(blocks[1].pads.ride < 34);
    assert.ok(blocks[1].consistency > 0 && blocks[1].consistency < 100);
    assert.equal(saved.sessionScores.blocks, undefined);
});

test("oversized timing detail yields to the original record and keeps positions when possible", () => {
    const a = new Assessment(lesson, { origin: 0 });
    strike(a, "snare", 1);
    a.advance(4.2);
    const summary = title => summarizeSession(a, {
        id: "large", entry: { id: "test", lessonRevision: "r1" }, lesson: { ...lesson, title },
        startedAt: 0, endedAt: 4200, originAt: 0, elapsedSeconds: 4.2, completedBars: 1, terminationReason: "manual-stop",
    });
    const full = summary("x");
    const remaining = 128 * 1024 - JSON.stringify(full).length;
    const reduced = summary("é".repeat(Math.ceil((remaining + 2) / 6)));
    assert.deepEqual(reduced.timingDetail.byTick, full.timingDetail.byTick);
    assert.equal(reduced.timingDetail.blocks, undefined);
    const minimal = summary("x".repeat(remaining + JSON.stringify(full.timingDetail).length));
    assert.equal(minimal.timingDetail, undefined);
    assert.equal(minimal.sessionScores.timing, full.sessionScores.timing);
    assert.ok(JSON.stringify(minimal).length <= 128 * 1024);
});
