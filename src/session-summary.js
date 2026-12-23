import { resultBar, scorePractice, scoreWholeSession } from "./analytics.js";
import { TimingStatus } from "./assessment.js";
import { dynamicsTarget, isMidiVelocity } from "./dynamics.js";
import { BEATS_PER_BAR, TICKS_PER_BAR } from "./music-time.js";
import { localDate } from "./practice-progress.js";
import { fullLessonConfiguration } from "./mastery-meter.js";

export const SCORING_VERSION = 3;

function velocitySample() {
    return { count: 0, sum: 0, sumSquares: 0, min: null, max: null };
}

function recordVelocity(sample, velocity) {
    sample.count++;
    sample.sum += velocity;
    sample.sumSquares += velocity ** 2;
    sample.min = Math.min(sample.min ?? velocity, velocity);
    sample.max = Math.max(sample.max ?? velocity, velocity);
}

function instrumentStats(track, completedBars, barsPerLoop, timing) {
    const counts = { expected: 0, matched: 0, missed: 0, extra: 0,
        dynamicsTargeted: 0, dynamicsValid: 0, dynamicsOnTarget: 0 };
    const loops = Math.floor(completedBars / barsPerLoop);
    const remainingBars = completedBars % barsPerLoop;
    for (const note of track.notes) {
        const occurrences = loops + Number(note.tick < remainingBars * TICKS_PER_BAR);
        counts.expected += occurrences;
        if (dynamicsTarget(note.dynamic, track.objectives)) counts.dynamicsTargeted += occurrences;
    }
    return {
        counts, timing,
        timingErrorsMs: { count: 0, sum: 0, absoluteSum: 0, sumSquares: 0 },
        velocities: { neutral: velocitySample(), accent: velocitySample(), ghost: velocitySample() },
    };
}

function addDurationByDate(durations, start, end) {
    while (start < end) {
        const midnight = new Date(start);
        midnight.setHours(24, 0, 0, 0);
        const boundary = Math.min(end, midnight.getTime());
        const date = localDate(start);
        durations[date] = (durations[date] ?? 0) + boundary - start;
        start = boundary;
    }
}

export function summarizeFreePlay({ id, startedAt, endedAt, bpm, terminationReason }) {
    const activeDurationMs = endedAt - startedAt;
    if (activeDurationMs <= 0) return null;
    const durationByDate = {};
    addDurationByDate(durationByDate, startedAt, endedAt);
    return {
        id, lessonId: "free-play", lessonTitle: "Free play", lessonRevision: "free-play-v1",
        startedAt, endedAt, bpm, terminationReason, practiceDate: localDate(startedAt),
        activeDurationMs, loggedDurationMs: activeDurationMs, assessedDurationMs: 0, durationByDate,
    };
}

export function summarizeSession(assessment, {
    id, entry, lesson, startedAt, endedAt, originAt, elapsedSeconds, completedBars, liveReport, terminationReason, mastery,
}) {
    if (!assessment.hits.length) return null;
    const barMs = 1000 * BEATS_PER_BAR * assessment.secondsPerBeat;
    const barsPerLoop = lesson.bars;
    const activeDurationMs = Math.round(elapsedSeconds * 1000);
    const assessedDurationMs = Math.min(activeDurationMs, Math.round(completedBars * barMs));
    const finalReport = liveReport ?? (completedBars ? scorePractice(assessment, completedBars) : null);
    const {
        pads, dynamicsPads, dynamicsStats, stabilityPads, stabilityStats, simultaneousGroups, coordination, ...sessionScores
    } = scoreWholeSession(assessment, completedBars);
    const instruments = Object.fromEntries([...assessment.tracks.entries()].map(([instrument, track]) =>
        [instrument, {
            ...instrumentStats(track, completedBars, barsPerLoop, pads[instrument]),
            dynamics: dynamicsPads[instrument],
            stability: stabilityPads[instrument] ?? null,
        }]));
    const participation = new Set(), sources = new Set();
    for (const hit of assessment.hits) {
        sources.add(hit.source);
        const bar = resultBar(assessment, hit);
        if (bar < 0 || bar >= completedBars) continue;
        participation.add(bar);
        const stats = instruments[hit.instrument];
        if (hit.status === TimingStatus.EXTRA) {
            stats.counts.extra++;
            continue;
        }
        stats.counts.matched++;
        stats.timingErrorsMs.count++;
        stats.timingErrorsMs.sum += hit.errorMs;
        stats.timingErrorsMs.absoluteSum += Math.abs(hit.errorMs);
        stats.timingErrorsMs.sumSquares += hit.errorMs ** 2;
        if (hit.dynamicsStatus) stats.counts.dynamicsValid++;
        if (hit.dynamicsStatus === "on_target") stats.counts.dynamicsOnTarget++;
        if (hit.source === "midi" && isMidiVelocity(hit.velocity)) {
            recordVelocity(stats.velocities[hit.expected.dynamic ?? "neutral"], hit.velocity);
        }
    }

    const durationByDate = {};
    for (const bar of [...participation].sort((a, b) => a - b)) {
        addDurationByDate(durationByDate, originAt + Math.round(bar * barMs),
            originAt + Math.min(assessedDurationMs, Math.round((bar + 1) * barMs)));
    }
    const counts = { simultaneousGroups };
    for (const stats of Object.values(instruments)) {
        stats.counts.missed = stats.counts.expected - stats.counts.matched;
        for (const [key, count] of Object.entries(stats.counts)) counts[key] = (counts[key] ?? 0) + count;
    }
    return {
        id, lessonId: entry.id, lessonTitle: lesson.title, lessonRevision: entry.lessonRevision,
        startedAt, endedAt,
        practiceDate: Object.keys(durationByDate)[0] ?? localDate(startedAt),
        bpm: assessment.bpm, activeDurationMs, assessedDurationMs,
        loggedDurationMs: Object.values(durationByDate).reduce((total, duration) => total + duration, 0),
        durationByDate, completedBars, completedLoops: Math.floor(completedBars / barsPerLoop),
        enabledInstruments: [...assessment.tracks.keys()],
        fullLessonConfiguration: fullLessonConfiguration(lesson, assessment.tracks),
        inputMode: sources.size > 1 ? "mixed" : sources.values().next().value,
        terminationReason, scoringVersion: SCORING_VERSION,
        assessment: {
            toleranceMs: assessment.toleranceMs,
            matchingWindowMs: assessment.matchingWindowMs,
            latencyOffsetMs: assessment.latencyOffsetMs,
            dynamicsByInstrument: Object.fromEntries([...assessment.tracks.entries()].map(([instrument, track]) =>
                [instrument, track.dynamicsThresholds])),
        },
        liveScores: {
            overall: finalReport?.overall.score ?? null,
            timing: finalReport?.timing ?? null,
            consistency: finalReport?.consistency?.score ?? null,
            dynamics: finalReport?.dynamics?.score ?? null,
            stability: finalReport?.stability?.score ?? null,
        },
        sessionScores, counts, instruments, dynamics: dynamicsStats, stability: stabilityStats,
        ...(coordination && { coordination }),
        ...(mastery && { mastery }),
    };
}
