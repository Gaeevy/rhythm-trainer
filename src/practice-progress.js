import { SCORING_VERSION } from "./score-quality.js";

export const PROGRESSION = Object.freeze({
    dailyPracticeGoalMinutes: 25,
    masteryScoreThreshold: 85,
    minimumMasteryDurationSeconds: 120,
    masteryDecayMultiplier: 3,
});

export const MASTERY_POLICY_VERSION = 2;
export const MINUTE_MS = 60_000;

export function localDate(timestamp) {
    const date = new Date(timestamp);
    return [String(date.getFullYear()).padStart(4, "0"), date.getMonth() + 1, date.getDate()]
        .map(part => String(part).padStart(2, "0")).join("-");
}

export function calendarDate(key) {
    return new Date(`${key}T12:00:00`);
}

export function offsetDays(date, days) {
    const next = new Date(date);
    next.setDate(next.getDate() + days);
    return next;
}

export function activityLevel(ms) {
    if (ms >= 40 * MINUTE_MS) return 4;
    if (ms >= 20 * MINUTE_MS) return 3;
    if (ms >= 10 * MINUTE_MS) return 2;
    return ms > 0 ? 1 : 0;
}

/** Index history once after each change. Practice totals include older lesson revisions. */
export function indexPractice(sessions) {
    const lessons = new Map(), days = new Map();
    let allTimeMs = 0;
    for (const session of sessions) {
        const { lessonId, lessonRevision, lessonTitle, durationByDate, loggedDurationMs } = session;
        if (!lessons.has(lessonId)) {
            lessons.set(lessonId, { durationMs: 0, sessions: 0, latest: null, masteredByRevision: new Map() });
        }
        const lesson = lessons.get(lessonId);
        if (!lesson.latest || session.endedAt >= lesson.latest.endedAt) lesson.latest = session;
        lesson.sessions++;
        if (loggedDurationMs) {
            lesson.durationMs += loggedDurationMs;
            allTimeMs += loggedDurationMs;
        }
        const achieved = session.lessonId !== "free-play" && (session.mastery === undefined
            ? (session.scoringVersion ?? 1) <= SCORING_VERSION && session.sessionScores.overall >= PROGRESSION.masteryScoreThreshold
            && session.assessedDurationMs >= PROGRESSION.minimumMasteryDurationSeconds * 1000
            && session.fullLessonConfiguration && session.counts.matched > 0
            : session.mastery.policyVersion === MASTERY_POLICY_VERSION && session.mastery.achieved);
        if (achieved) {
            if (!lesson.masteredByRevision.has(lessonRevision)) lesson.masteredByRevision.set(lessonRevision, new Set());
            lesson.masteredByRevision.get(lessonRevision).add(session.bpm);
        }
        for (const [date, durationMs] of Object.entries(durationByDate)) {
            if (!days.has(date)) days.set(date, { durationMs: 0, sessions: 0, lessons: new Map() });
            const day = days.get(date);
            day.durationMs += durationMs;
            day.sessions++;
            const previous = day.lessons.get(lessonId);
            day.lessons.set(lessonId, {
                title: !previous || session.endedAt >= previous.endedAt ? lessonTitle : previous.title,
                endedAt: Math.max(session.endedAt, previous?.endedAt ?? 0),
                durationMs: durationMs + (previous?.durationMs ?? 0),
            });
        }
    }
    return { lessons, days, allTimeMs };
}

export function lessonProgress(index, entry, { liveAchievement, currentBpm } = {}) {
    const totals = index.lessons.get(entry.id);
    const tempos = new Set(totals?.masteredByRevision.get(entry.lessonRevision));
    if (entry.previousDynamicsRevision) {
        for (const bpm of totals?.masteredByRevision.get(entry.previousDynamicsRevision) ?? []) tempos.add(bpm);
    }
    const historicalBpm = tempos.size ? Math.max(...tempos) : null;
    const liveBpm = liveAchievement?.lessonId === entry.id && liveAchievement.lessonRevision === entry.lessonRevision
        ? liveAchievement.bpm : null;
    const masteredBpm = Math.max(historicalBpm ?? 0, liveBpm ?? 0) || null;
    const targetBpm = entry.targetBpm ?? null;
    const mastered = targetBpm !== null && masteredBpm !== null && masteredBpm >= targetBpm;
    return {
        masteredBpm, targetBpm, mastered, historicalBpm, previouslyMastered: tempos.has(currentBpm),
        durationMs: totals?.durationMs ?? 0,
        sessions: totals?.sessions ?? 0,
        latest: totals?.latest ?? null,
    };
}

export function recentDuration(days, today, length) {
    let durationMs = 0;
    for (let offset = 0; offset < length; offset++) {
        durationMs += days.get(localDate(offsetDays(today, -offset)))?.durationMs ?? 0;
    }
    return durationMs;
}
