import { collectPairs } from "./coordination.js";
import { TimingStatus } from "./assessment.js";
import { barWeight, gaussianQuality } from "./score-quality.js";
import { projectDynamicBars, summarizeDynamicBars } from "./dynamic-analytics.js";
import { BEATS_PER_BAR, TICKS_PER_BAR, TICKS_PER_BEAT } from "./music-time.js";

// Scoring calibration, not matching windows or user settings. Quality stays 0–1;
// only the returned scores use 0–100. No rounding before presentation.
export const TIMING_WIDTH_MS = 50;
export const CONSISTENCY_WIDTH_MS = 25;
export { gaussianQuality, HALF_LIFE_BARS } from "./score-quality.js";
export const TREND_BARS = 8;
export const TREND_POINTS = 3;
const CONSISTENCY_WEIGHT = 0.3;
const DYNAMICS_WEIGHT = 0.2;

/** Conservative lesson-wide delay for notes whose late windows cross a bar end. */
export function barClosingDelay(assessment) {
    const barSeconds = assessment.secondsPerBeat * BEATS_PER_BAR;
    return Math.max(0, ...[...assessment.tracks.values()].flatMap(track => track.notes.map(note =>
        (note.tick % TICKS_PER_BAR) / TICKS_PER_BEAT * assessment.secondsPerBeat
            + note.lateWindow - barSeconds)));
}

/** elapsedSeconds is frozen on Stop; apply the same latency correction as misses.
 * The tiny boundary allowance matches Assessment's inclusive late windows.
 */
export function completedBarCount(assessment, elapsedSeconds, closingDelay = barClosingDelay(assessment)) {
    const correctedElapsed = elapsedSeconds - assessment.latencyOffsetMs / 1000;
    return Math.max(0, Math.floor((correctedElapsed - closingDelay - 1e-9)
        / (assessment.secondsPerBeat * BEATS_PER_BAR)));
}

/** Matched/missed results use their expected bar; extras use corrected input time. */
export function resultBar(assessment, result) {
    const barSeconds = assessment.secondsPerBeat * BEATS_PER_BAR;
    if (result.expected) return result.expected.iteration * Math.round(assessment.loopSeconds / barSeconds)
        + Math.floor(result.expected.tick / TICKS_PER_BAR);
    return Math.floor((result.correctedTime - assessment.origin) / barSeconds);
}

/** A null trend means insufficient history, not an unchanged score. */
export function scoreTrend(score, referenceScore, completedBars) {
    if (completedBars < 2 * TREND_BARS || score === null || referenceScore === null) {
        return { score, referenceScore: null, change: null, trend: null };
    }
    const change = score - referenceScore;
    return { score, referenceScore, change,
        trend: change >= TREND_POINTS ? "up" : change <= -TREND_POINTS ? "down" : "steady" };
}

const emptySample = () => ({ quality: 0, opportunities: 0 });

// Sum weighted opportunities, never averages of rounded pad/bar percentages.
// Anchor weights to the last actual sample so silence does not erase a score.
function aggregateScore(bars, sampleForBar, recencyWeighted) {
    const samples = bars.map(bar => ({ absoluteBar: bar.absoluteBar, ...sampleForBar(bar) }))
        .filter(sample => sample.opportunities > 0);
    if (!samples.length) return null;
    const latest = samples.at(-1).absoluteBar;
    let quality = 0, opportunities = 0;
    for (const sample of samples) {
        const weight = recencyWeighted ? barWeight(latest - sample.absoluteBar) : 1;
        quality += weight * sample.quality;
        opportunities += weight * sample.opportunities;
    }
    return 100 * quality / opportunities;
}

function summarize(bars, instruments, hasConsistency, recencyWeighted, assessment, dynamics = null, stability = null) {
    const score = sampleForBar => aggregateScore(bars, sampleForBar, recencyWeighted);
    const pads = Object.fromEntries(instruments.map(instrument =>
        [instrument, score(bar => bar.pads[instrument])]));
    const padScore = score(bar => Object.values(bar.pads).reduce((sum, sample) => ({
        quality: sum.quality + sample.quality,
        opportunities: sum.opportunities + sample.opportunities,
    }), emptySample()));
    const consistency = hasConsistency ? score(bar => bar.consistency) : null;
    const timingScore = padScore === null || (hasConsistency && consistency === null) ? null
        : hasConsistency ? (1 - CONSISTENCY_WEIGHT) * padScore + CONSISTENCY_WEIGHT * consistency : padScore;
    const existingOverall = timingScore === null || dynamics === null ? timingScore
        : (1 - DYNAMICS_WEIGHT) * timingScore + DYNAMICS_WEIGHT * dynamics;
    let overall = existingOverall;
    if (overall !== null && stability !== null) {
        const { stabilityWeight } = assessment;
        if (assessment.velocityDrill && dynamics !== null) {
            overall = (1 - (stabilityWeight + DYNAMICS_WEIGHT)) * timingScore
                + DYNAMICS_WEIGHT * dynamics + stabilityWeight * stability;
        } else overall = (1 - stabilityWeight) * existingOverall + stabilityWeight * stability;
    }
    return { pads, timing: padScore, consistency, dynamics, stability, overall };
}

function projectBars(assessment, completedBars, pairs) {
    if (!Number.isSafeInteger(completedBars) || completedBars < 0) {
        throw new RangeError("completedBars must be a nonnegative safe integer");
    }
    const instruments = [...assessment.tracks.keys()];
    const barSeconds = assessment.secondsPerBeat * BEATS_PER_BAR;
    const barsPerLoop = Math.round(assessment.loopSeconds / barSeconds);
    const groups = new Map();
    for (const [instrument, track] of assessment.tracks) {
        for (const [index, note] of track.notes.entries()) {
            if (!groups.has(note.tick)) groups.set(note.tick, []);
            groups.get(note.tick).push({ instrument, index });
        }
    }
    const hasConsistency = [...groups.values()].some(members => members.length > 1);
    const bars = Array.from({ length: completedBars }, (_, absoluteBar) => ({
        absoluteBar, expected: 0, matched: 0, extra: 0,
        pads: Object.fromEntries(instruments.map(instrument => [instrument, emptySample()])),
        consistency: emptySample(),
    }));
    for (const bar of bars) {
        const iteration = Math.floor(bar.absoluteBar / barsPerLoop);
        const barIndex = bar.absoluteBar % barsPerLoop;
        for (const [tick, members] of groups) {
            if (Math.floor(tick / TICKS_PER_BAR) !== barIndex) continue;
            const errors = [];
            for (const { instrument, index } of members) {
                const result = assessment.resultFor(instrument, iteration, index);
                if (!result) throw new RangeError("Expected notes must be finalized before scoring completed bars");
                const error = result.status === TimingStatus.MISSED ? null : result.errorMs;
                const sample = bar.pads[instrument];
                sample.opportunities++;
                bar.expected++;
                if (error !== null) {
                    bar.matched++;
                    sample.quality += gaussianQuality(error, TIMING_WIDTH_MS);
                }
                errors.push(error);
            }
            if (members.length > 1) {
                if (pairs) collectPairs(pairs, tick, members, errors, CONSISTENCY_WIDTH_MS);
                bar.consistency.opportunities++;
                if (errors.every(error => error !== null)) {
                    const spread = Math.max(...errors) - Math.min(...errors);
                    bar.consistency.quality += gaussianQuality(spread, CONSISTENCY_WIDTH_MS);
                }
            }
        }
    }
    // Extras use their corrected input bar, not a nearby expected note's bar.
    // The canonical hit list contains each extra once, including duplicate hits.
    for (const hit of assessment.hits) {
        if (hit.status !== TimingStatus.EXTRA) continue;
        const absoluteBar = resultBar(assessment, hit);
        const sample = bars[absoluteBar]?.pads[hit.instrument];
        if (sample) {
            sample.opportunities++;
            bars[absoluteBar].extra++;
        }
    }
    return { bars, instruments, hasConsistency };
}

function timingBlocks(bars, instruments, hasConsistency) {
    const blocks = [];
    for (let start = 0; start < bars.length; start += 8) {
        const group = bars.slice(start, start + 8);
        const { timing, consistency, pads } = summarize(group, instruments, hasConsistency, false);
        const expected = group.reduce((sum, bar) => sum + bar.expected, 0);
        const matched = group.reduce((sum, bar) => sum + bar.matched, 0);
        const extra = group.reduce((sum, bar) => sum + bar.extra, 0);
        const simultaneousGroups = group.reduce((sum, bar) => sum + bar.consistency.opportunities, 0);
        blocks.push({ bars: group.length, expected, matched, extra,
            simultaneousGroups, timing, consistency, pads });
    }
    return blocks;
}

/** Score finalized assessment results without changing the assessment. */
export function scoreWholeSession(assessment, completedBars) {
    const pairs = new Map();
    const { bars, instruments, hasConsistency } = projectBars(assessment, completedBars, pairs);
    const velocityBars = projectDynamicBars(assessment, completedBars);
    const { dynamics, stability, dynamicsPads, stabilityPads, dynamicsStats, stabilityStats } =
        summarizeDynamicBars(assessment, velocityBars, completedBars, false);
    const padScores = metrics => Object.fromEntries(Object.entries(metrics).map(([pad, metric]) => [pad, metric.score]));
    return {
        ...summarize(bars, instruments, hasConsistency, false, assessment, dynamics.score, stability.score),
        dynamicsPads: padScores(dynamicsPads),
        stabilityPads: padScores(stabilityPads),
        dynamicsStats, stabilityStats,
        blocks: timingBlocks(bars, instruments, hasConsistency),
        coordination: pairs.size ? { version: 1, pairs: [...pairs.values()] } : null,
        simultaneousGroups: bars.reduce((total, bar) => total + bar.consistency.opportunities, 0),
    };
}

/** Rebuilding the timing projection incorporates delayed miss corrections. */
export function scorePractice(assessment, completedBars, previousBars = completedBars, onBar) {
    const { bars, instruments, hasConsistency } = projectBars(assessment, completedBars);
    const velocityBars = projectDynamicBars(assessment, completedBars);
    const snapshot = count => {
        const velocity = summarizeDynamicBars(assessment, velocityBars, count, true);
        return {
            ...summarize(bars.slice(0, count), instruments, hasConsistency, true, assessment,
                velocity.dynamics.score, velocity.stability.score),
            velocity,
        };
    };
    const current = snapshot(completedBars);
    if (onBar) {
        for (let index = previousBars; index < completedBars; index++) {
            const { expected, matched } = bars[index];
            const assessed = index + 1 === completedBars ? current : snapshot(index + 1);
            onBar({ expected, matched, score: assessed.overall });
        }
    }
    const reference = snapshot(Math.max(0, completedBars - TREND_BARS));
    const comparableOverall = (current.dynamics === null) === (reference.dynamics === null)
        && (current.stability === null) === (reference.stability === null);
    return {
        timing: current.timing,
        overall: scoreTrend(current.overall, comparableOverall ? reference.overall : null, completedBars),
        pads: instruments.map(instrument => ({
            instrument,
            ...scoreTrend(current.pads[instrument], reference.pads[instrument], completedBars),
            dynamics: current.velocity.dynamicsPads[instrument].score,
            dynamicsState: current.velocity.dynamicsPads[instrument].state,
            stability: current.velocity.stabilityPads[instrument]?.score ?? null,
            stabilityState: current.velocity.stabilityPads[instrument]?.state ?? "not-applicable",
        })),
        consistency: hasConsistency ? scoreTrend(current.consistency, reference.consistency, completedBars) : null,
        stability: current.stability === null ? null : scoreTrend(current.stability, reference.stability, completedBars),
        dynamics: current.dynamics === null ? null : scoreTrend(current.dynamics, reference.dynamics, completedBars),
        dynamicsState: current.velocity.dynamics.state,
        stabilityState: current.velocity.stability.state,
    };
}
