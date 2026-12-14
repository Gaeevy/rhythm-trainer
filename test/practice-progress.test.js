import test from "node:test";
import assert from "node:assert/strict";
import { Assessment } from "../src/assessment.js";
import { completedBarCount, scorePractice } from "../src/analytics.js";
import { TICKS_PER_BEAT } from "../src/music-time.js";
import { activityLevel, calendarDate, indexPractice, lessonProgress, localDate,
    MINUTE_MS, offsetDays, PROGRESSION, recentDuration } from "../src/practice-progress.js";
import { HISTORY_KEY, parseHistory, SessionEnd, SessionHistory } from "../src/session-history.js";
import { summarizeSession } from "../src/session-summary.js";
import { validateLesson } from "../src/lesson.js";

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
    const assessment = new Assessment(lesson, { origin: 2, disabledInstruments: ["kick"] });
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

test("summary keeps timing errors, dynamics opportunities and MIDI velocity samples by target", () => {
    const dynamicLesson = {
        ...lesson, version: 2, notation: { feel: "straight" },
        tracks: [
            { instrument: "snare", notes: [0, TICKS_PER_BEAT, 2 * TICKS_PER_BEAT],
                dynamics: { accents: [TICKS_PER_BEAT], ghosts: [2 * TICKS_PER_BEAT] } },
            { instrument: "kick", notes: [0] },
        ],
    };
    const assessment = new Assessment(dynamicLesson, { origin: 0,
        dynamicsByInstrument: { snare: { ghostMaxVelocity: 30, accentMinVelocity: 90 } } });
    hit(assessment, 0.015, "snare", { source: "midi", velocity: 48 });
    hit(assessment, 0.48, "snare", { source: "midi", velocity: 96 });
    hit(assessment, 1, "snare", { source: "midi", velocity: 35 });
    hit(assessment, 0, "kick");
    const session = summary(assessment, 2.1, { lesson: dynamicLesson });
    assert.equal(session.counts.simultaneousGroups, 1);
    assert.equal(session.counts.dynamicsTargeted, 2);
    assert.equal(session.counts.dynamicsValid, 2);
    assert.equal(session.counts.dynamicsOnTarget, 1);
    assert.equal(session.sessionScores.dynamics, 50);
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
