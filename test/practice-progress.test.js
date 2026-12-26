import test from "node:test";
import assert from "node:assert/strict";
import { Assessment } from "../src/assessment.js";
import { completedBarCount, scorePractice } from "../src/analytics.js";
import { TICKS_PER_BAR, TICKS_PER_BEAT } from "../src/music-time.js";
import { activityLevel, calendarDate, indexPractice, lessonProgress, localDate,
    offsetDays, PROGRESSION, recentDuration } from "../src/practice-progress.js";
import { HISTORY_KEY, parseHistory, SessionEnd, SessionHistory } from "../src/session-history.js";
import { summarizeSession } from "../src/session-summary.js";
import { validateLesson } from "../src/lesson.js";
import { MasteryMeter } from "../src/mastery-meter.js";
import { bundledLesson } from "../src/lesson-catalog.js";

const lesson = {
    version: 1, title: "Test", bpm: 120, bars: 1, time_signature: [4, 4], targetBpm: 120,
    tracks: [{ instrument: "snare", notes: [0] }, { instrument: "kick", notes: [0] }],
};
const entry = { id: "test", lessonRevision: "revision", targetBpm: 120 };
const start = new Date(2026, 11, 31, 23, 59, 59).getTime();

function hit(assessment, audioTime, instrument = "snare", extra = {}) {
    return assessment.recordHit({ instrument, audioTime, originalTimeStamp: 1000 * audioTime, ...extra });
}

function summary(assessment, elapsedSeconds, overrides = {}) {
    assessment.advance(assessment.origin + elapsedSeconds);
    const completedBars = completedBarCount(assessment, elapsedSeconds);
    return summarizeSession(assessment, {
        id: "session", entry, lesson, originAt: start, startedAt: start - 2000, endedAt: start + elapsedSeconds * 1000,
        elapsedSeconds, completedBars, liveReport: scorePractice(assessment, completedBars),
        terminationReason: SessionEnd.STOP, ...overrides,
    });
}

function storage() {
    const values = new Map();
    return {
        getItem: key => values.get(key) ?? null,
        setItem: (key, value) => values.set(key, value),
        removeItem: key => values.delete(key),
    };
}

test("unattended bars, count-in and incomplete bars do not contribute logged time", () => {
    const assessment = new Assessment(lesson, { origin: 2, baseVelocity: null, disabledInstruments: ["kick"] });
    assert.equal(hit(assessment, 1), null);
    assert.equal(summary(assessment, 2.1), null);
    hit(assessment, 2.6); // Extra; a poor performance still counts.
    hit(assessment, 6, "snare", { source: "midi", velocity: 52 });
    hit(assessment, 8); // Incomplete bar.
    const session = summary(assessment, 6.3);
    assert.equal(session.activeDurationMs, 6300);
    assert.equal(session.assessedDurationMs, 6000);
    assert.equal(session.loggedDurationMs, 4000);
    assert.equal(session.completedLoops, 3);
    assert.deepEqual(session.durationByDate, { "2026-12-31": 1000, "2027-01-01": 3000 });
    assert.equal(session.fullLessonConfiguration, false);
    assert.deepEqual(session.counts, { expected: 3, matched: 1, missed: 2, extra: 1,
        dynamicsTargeted: 0, dynamicsValid: 0, dynamicsOnTarget: 0, simultaneousGroups: 0 });
    assert.equal(session.sessionScores.overall, 25);
    assert.notEqual(session.liveScores.overall, session.sessionScores.overall);
    assert.equal(session.inputMode, "mixed");
    assert.deepEqual(session.instruments.snare.velocities.neutral, { count: 1, sum: 52, sumSquares: 2704, min: 52, max: 52 });
    assert.equal(session.sessionScores.dynamics, null);
    assert.equal(session.sessionScores.consistency, null);
});

test("incomplete practice is saved with null scores and no scored duration", () => {
    const assessment = new Assessment(lesson, { origin: 2 });
    hit(assessment, 2);
    const session = summary(assessment, 0.6);
    assert.equal(session.completedBars, 0);
    assert.equal(session.loggedDurationMs, 0);
    assert.equal(session.sessionScores.overall, null);
    assert.equal(session.counts.matched, 0);
    assert.deepEqual(parseHistory(JSON.stringify({ version: 1, sessions: [session] })).length, 1);
});

test("daily history exports original sessions by their logged local dates", () => {
    const assessment = new Assessment(lesson, { origin: 0 });
    hit(assessment, 0, "snare", { source: "midi", velocity: 52 });
    const overnight = summary(assessment, 2.2);
    const later = new Date(2027, 0, 1, 23, 59, 59).getTime();
    const otherDay = summary(assessment, 2.2, { id: "next-night", originAt: later, startedAt: later, endedAt: later + 2200 });
    const incomplete = summary(assessment, 0.6, { id: "incomplete" });
    const history = new SessionHistory(storage());
    for (const session of [overnight, otherDay, incomplete]) history.save(session);

    assert.deepEqual(parseHistory(history.export("2026-12-31")), [overnight]);
    assert.deepEqual(parseHistory(history.export("2027-01-01")), [overnight, otherDay]);
    assert.deepEqual(parseHistory(history.export("2027-01-03")), []);
    assert.deepEqual(parseHistory(history.export()), [overnight, otherDay, incomplete]);
    assert.equal(indexPractice(history.sessions).days.get("2026-12-31").durationMs, 1000);
    assert.equal(overnight.loggedDurationMs, 2000);

    const imported = new SessionHistory(storage());
    assert.equal(imported.import(history.export("2026-12-31")), 1);
    assert.equal(imported.import(history.export("2027-01-01")), 1);
    assert.equal(imported.import(history.export()), 1);
    assert.deepEqual(imported.sessions, history.sessions);
});

test("summary keeps timing errors, dynamics opportunities and MIDI velocity samples by target", () => {
    const dynamicLesson = {
        ...lesson, version: 2, notation: { feel: "straight" },
        tracks: [
            { instrument: "snare", notes: [0, TICKS_PER_BEAT, 2 * TICKS_PER_BEAT],
                dynamics: { accents: [TICKS_PER_BEAT], ghosts: [2 * TICKS_PER_BEAT] } },
            { instrument: "kick", notes: [0] },
        ],
    };
    const assessment = new Assessment(dynamicLesson, { origin: 0, baseVelocity: null,
        dynamicsByInstrument: { snare: { ghostMaxVelocity: 30, accentMinVelocity: 90 } } });
    hit(assessment, 0.015, "snare", { source: "midi", velocity: 48 });
    hit(assessment, 0.48, "snare", { source: "midi", velocity: 96 });
    hit(assessment, 1, "snare", { source: "midi", velocity: 35 });
    hit(assessment, 0, "kick");
    const session = summary(assessment, 2.1, { lesson: dynamicLesson });
    assert.equal(session.counts.simultaneousGroups, 1);
    assert.equal(session.counts.dynamicsTargeted, 1);
    assert.equal(session.counts.dynamicsValid, 1);
    assert.equal(session.counts.dynamicsOnTarget, 0);
    assert.equal(session.sessionScores.dynamics, 100 * Math.exp(-0.125));
    const { timingErrorsMs, velocities } = session.instruments.snare;
    assert.equal(timingErrorsMs.count, 3);
    assert.ok(Math.abs(timingErrorsMs.sum - (-5)) < 1e-8);
    assert.ok(Math.abs(timingErrorsMs.absoluteSum - 35) < 1e-8);
    assert.ok(Math.abs(timingErrorsMs.sumSquares - 625) < 1e-8);
    assert.equal(velocities.neutral.sum, 48);
    assert.equal(velocities.accent.sum, 96);
    assert.equal(velocities.ghost.sum, 35);
    assert.equal(session.instruments.kick.velocities.neutral.min, null);
    assert.deepEqual(session.assessment.dynamicsByInstrument.snare, { ghostMaxVelocity: 30, accentMinVelocity: 90 });
});

test("highest qualifying BPM persists across poor runs, and mastery is revision-specific", () => {
    const base = {
        lessonId: entry.id, lessonTitle: "Test", lessonRevision: entry.lessonRevision,
        sessionScores: { overall: 85 }, bpm: 121, counts: { matched: 1 }, fullLessonConfiguration: true,
        assessedDurationMs: 120_000, loggedDurationMs: 120_000, durationByDate: { "2027-01-01": 120_000 },
    };
    const sessions = [
        base,
        { ...base, bpm: 140, sessionScores: { overall: 84.99 } },
        { ...base, bpm: 140, assessedDurationMs: 119_999, loggedDurationMs: 119_999, durationByDate: { "2027-01-01": 119_999 } },
        { ...base, bpm: 140, fullLessonConfiguration: false },
        { ...base, bpm: 140, counts: { matched: 0 } },
        { ...base, bpm: 130, lessonRevision: "old" },
    ];
    const index = indexPractice(sessions);
    assert.equal(lessonProgress(index, entry).masteredBpm, 121);
    assert.equal(lessonProgress(index, entry).mastered, true);
    assert.equal(lessonProgress(index, { ...entry, targetBpm: undefined }).mastered, false);
    assert.equal(lessonProgress(index, { ...entry, lessonRevision: "new" }).masteredBpm, null);
    assert.equal(lessonProgress(index, entry).sessions, 6);
    assert.equal(index.days.get("2027-01-01").lessons.size, 1);
    assert.equal(recentDuration(index.days, calendarDate("2027-01-02"), 7), index.allTimeMs);
    assert.equal(recentDuration(index.days, calendarDate("2026-12-31"), 30), 0);
    assert.equal(localDate(offsetDays(calendarDate("2027-01-01"), -1)), "2026-12-31");
    const startOfMarch = calendarDate("2026-03-29");
    assert.equal(localDate(offsetDays(startOfMarch, 1)), "2026-03-30");
    assert.equal(PROGRESSION.dailyPracticeGoalMinutes, 25);
    assert.deepEqual([0, 1, 599999, 600000, 1199999, 1200000, 2399999, 2400000].map(activityLevel),
        [0, 1, 1, 2, 2, 3, 3, 4]);
});

test("the curriculum migration carries mastered BPMs from the specific earlier dynamics revision", () => {
    const migrated = bundledLesson("jazz-paradiddles-02-04-downbeat-accents");
    assert.ok(migrated.previousDynamicsRevision);
    const base = {
        lessonId: migrated.id, lessonTitle: migrated.title, lessonRevision: migrated.previousDynamicsRevision,
        sessionScores: { overall: 89 }, bpm: 105, counts: { matched: 100 }, fullLessonConfiguration: true,
        assessedDurationMs: 120_000, loggedDurationMs: 120_000, durationByDate: { "2027-01-01": 120_000 },
    };
    const records = [base, { ...base, bpm: 140, lessonRevision: "unrelated" }];
    const index = indexPractice(records);
    const progress = lessonProgress(index, migrated, { currentBpm: 105 });
    assert.equal(progress.masteredBpm, 105);
    assert.equal(progress.previouslyMastered, true);
    assert.equal(progress.durationMs, 240_000);
    assert.equal(base.sessionScores.overall, 89);
    const next = indexPractice([...records, { ...base, bpm: 115, lessonRevision: migrated.lessonRevision }]);
    assert.equal(lessonProgress(next, migrated).masteredBpm, 115);
    const { previousDynamicsRevision: _omitted, ...future } = migrated;
    assert.equal(lessonProgress(next, { ...future, lessonRevision: "future" }).masteredBpm, null);
});

test("mastery uses the score at each finalized bar and distinguishes rests, misses and incomplete scores", () => {
    const sparse = {
        ...lesson, bars: 3,
        tracks: [{ instrument: "snare", notes: [0, TICKS_PER_BAR] }, { instrument: "kick", notes: [] }],
    };
    const assessment = new Assessment(sparse, { origin: 0, disabledInstruments: ["kick"] });
    const meter = new MasteryMeter(assessment, sparse, entry, start);
    for (let loop = 0; loop < 8; loop++) {
        hit(assessment, loop * 6);
        hit(assessment, loop * 6 + 2);
    }
    hit(assessment, 48);
    hit(assessment, 52.5); // Extra during the notated rest.
    assessment.advance(54.1);
    const snapshots = [];
    scorePractice(assessment, 27, 0, bar => {
        snapshots.push(bar);
        meter.recordBar(bar, start);
    });
    assert.equal(snapshots[0].score, 100);
    assert.ok(snapshots[25].score >= 85, "A stale qualifying Score can coexist with a missed bar");
    assert.equal(snapshots[25].matched, 0);
    assert.equal(snapshots[26].expected, 0);
    assert.equal(meter.state, "waiting");
    assert.equal(meter.result.peakProgressSeconds, 34);
    assert.equal(meter.result.finalProgressSeconds, 28);
    assert.equal(meter.result.belowThresholdDurationSeconds, 2);
    meter.recordBar({ expected: 1, matched: 1, score: null }, start);
    assert.equal(meter.result.finalProgressSeconds, 28);
    meter.recordBar({ expected: 1, matched: 1, score: 84.99 }, start);
    assert.equal(meter.state, "losing");
    assert.equal(meter.result.finalProgressSeconds, 22);
    hit(assessment, 50); // Correct a miss after the meter has processed it.
    scorePractice(assessment, 27, 27, () => assert.fail("Corrections must not replay processed bars"));
    assert.equal(meter.result.finalProgressSeconds, 22);

    const partial = new Assessment(lesson, { origin: 0, disabledInstruments: ["kick"] });
    const disabled = new MasteryMeter(partial, lesson, entry, start);
    disabled.recordBar({ expected: 1, matched: 1, score: 100 }, start);
    assert.equal(disabled.result.eligible, false);
    assert.equal(disabled.result.finalProgressSeconds, 0);
});

test("policy 2 latches at a fractional bar duration and remains authoritative in history", () => {
    const bpm = 110; // 55 bars round just below 120 seconds in floating point.
    const requiredBars = 55;
    const assessment = new Assessment(lesson, { origin: 0, bpm });
    const meter = new MasteryMeter(assessment, lesson, entry, start - 2000);
    for (let bar = 0; bar < requiredBars; bar++) {
        for (const instrument of assessment.tracks.keys()) hit(assessment, assessment.expected(instrument, bar, 0).time, instrument);
    }
    const barSeconds = 240 / bpm;
    assessment.advance((requiredBars - 1) * barSeconds + 0.1);
    scorePractice(assessment, requiredBars - 1, 0, bar => meter.recordBar(bar, start));
    assert.equal(meter.result.achieved, false);
    const legacy = summary(assessment, 121, { id: "legacy" });
    const attempt = { ...legacy, id: "attempt", mastery: { ...meter.result } };
    assert.ok(attempt.sessionScores.overall >= 85 && attempt.assessedDurationMs >= 120_000);
    assert.equal(lessonProgress(indexPractice([attempt]), entry).masteredBpm, null);
    const timestamp = start + 121_000;
    scorePractice(assessment, requiredBars, requiredBars - 1, bar => meter.recordBar(bar, timestamp));
    assert.deepEqual(meter.achievement, { lessonId: entry.id, lessonRevision: entry.lessonRevision, bpm, achievedAt: timestamp });
    assert.equal(meter.result.finalProgressSeconds, 120);
    const index = indexPractice([{ ...legacy, bpm: 100 }]);
    const live = lessonProgress(index, entry, { liveAchievement: meter.achievement, currentBpm: bpm });
    assert.equal(live.masteredBpm, bpm);
    assert.equal(live.historicalBpm, 100);
    assert.equal(live.previouslyMastered, false);
    assert.equal(live.sessions, 1);
    const elapsed = Math.ceil(100 * barSeconds) + 1;
    assessment.advance(elapsed);
    const completedBars = completedBarCount(assessment, elapsed);
    scorePractice(assessment, completedBars, requiredBars, bar => meter.recordBar(bar, timestamp + 1));
    const achieved = summary(assessment, elapsed, { id: "achieved", mastery: meter.result });
    assert.ok(achieved.sessionScores.overall < 85);
    assert.equal(achieved.mastery.achievedAt, timestamp);
    assert.equal(achieved.mastery.finalProgressSeconds, 120);
    assert.equal(achieved.mastery.peakProgressSeconds, 120);
    assert.ok(achieved.mastery.belowThresholdDurationSeconds > 0);

    const history = new SessionHistory(storage());
    history.import(JSON.stringify({ version: 1, sessions: [legacy, attempt, achieved] }));
    assert.deepEqual(parseHistory(history.export()), [legacy, attempt, achieved]);
    const saved = indexPractice(history.sessions);
    assert.equal(lessonProgress(saved, entry, { currentBpm: bpm }).previouslyMastered, true);
    assert.equal(lessonProgress(saved, { ...entry, lessonRevision: "new" },
        { liveAchievement: meter.achievement }).masteredBpm, null);
    const invalid = { ...achieved, mastery: { ...achieved.mastery, finalProgressSeconds: 119 } };
    assert.throws(() => parseHistory(JSON.stringify({ version: 1, sessions: [invalid] })), /Invalid/);
});

test("history round-trips, deduplicates and preserves data on conflicts, invalid imports or a failed write", () => {
    const assessment = new Assessment(lesson, { origin: 0 });
    hit(assessment, 0);
    const session = summary(assessment, 2.1);
    const fakeStorage = storage();
    const history = new SessionHistory(fakeStorage);
    history.save(session);
    const exported = history.export();
    assert.equal(new SessionHistory(fakeStorage).import(exported), 0);
    assert.equal(new SessionHistory(storage()).import(exported), 1);
    const reordered = Object.fromEntries(Object.entries(session).reverse());
    assert.equal(history.import(JSON.stringify({ version: 1, sessions: [reordered] })), 0);
    assert.throws(() => history.import(JSON.stringify({ version: 1, sessions: [{ ...session, bpm: 121 }] })), /conflict/);
    assert.throws(() => history.import(JSON.stringify({ version: 1, sessions: [{ ...session, practiceDate: "2027-02-29" }] })), /Invalid/);
    assert.throws(() => history.import("broken"), /JSON/);
    const write = fakeStorage.setItem;
    fakeStorage.setItem = () => { throw new Error("Quota exceeded"); };
    history.save({ ...session, id: "second" });
    assert.match(history.warning, /full/);
    assert.equal(parseHistory(history.export()).length, 2);
    assert.equal(fakeStorage.getItem(HISTORY_KEY), exported);
    fakeStorage.setItem = write;
    history.retry();
    assert.equal(history.warning, "");
    assert.equal(new SessionHistory(fakeStorage).sessions.length, 2);
    assert.match(new SessionHistory().warning, /unavailable/);
    fakeStorage.setItem(HISTORY_KEY, "broken");
    const corrupt = new SessionHistory(fakeStorage);
    corrupt.save(session);
    assert.equal(fakeStorage.getItem(HISTORY_KEY), "broken");
    corrupt.clear();
    assert.equal(fakeStorage.getItem(HISTORY_KEY), null);
});

test("optional targets must be integer tempos within the supported range", () => {
    assert.equal(validateLesson(lesson).targetBpm, 120);
    for (const targetBpm of [null, 19, 301, 100.5, "100"]) {
        assert.throws(() => validateLesson({ ...lesson, targetBpm }), /lesson.targetBpm/);
    }
});
