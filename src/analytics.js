import { TimingStatus } from "./assessment.js";
import { barWeight, gaussianQuality } from "./score-quality.js";
import { DEFAULT_STABILITY, liveStability, sessionStability } from "./stability.js";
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

function summarize(bars, instruments, hasConsistency, stability, recencyWeighted = true) {
    const score = sampleForBar => aggregateScore(bars, sampleForBar, recencyWeighted);
    const pads = Object.fromEntries(instruments.map(instrument =>
        [instrument, score(bar => bar.pads[instrument])]));
    const padScore = score(bar => Object.values(bar.pads).reduce((sum, sample) => ({
        quality: sum.quality + sample.quality,
        opportunities: sum.opportunities + sample.opportunities,
    }), emptySample()));
    const consistency = hasConsistency ? score(bar => bar.consistency) : null;
    const dynamics = score(bar => bar.dynamics);
    const timingScore = padScore === null || (hasConsistency && consistency === null) ? null
        : hasConsistency ? (1 - CONSISTENCY_WEIGHT) * padScore + CONSISTENCY_WEIGHT * consistency : padScore;
    const existingOverall = timingScore === null || dynamics === null ? timingScore
        : (1 - DYNAMICS_WEIGHT) * timingScore + DYNAMICS_WEIGHT * dynamics;
    const { stabilityWeight } = DEFAULT_STABILITY;
    const overall = existingOverall === null || stability === null ? existingOverall
        : (1 - stabilityWeight) * existingOverall + stabilityWeight * stability;
    return { pads, timing: padScore, consistency, dynamics, stability, overall };
}

function projectBars(assessment, completedBars) {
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
        absoluteBar, expected: 0, matched: 0,
        pads: Object.fromEntries(instruments.map(instrument => [instrument, emptySample()])),
        padDynamics: Object.fromEntries(instruments.map(instrument => [instrument, emptySample()])),
        consistency: emptySample(), dynamics: emptySample(),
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
                if (result.dynamicsStatus) {
                    const quality = Number(result.dynamicsStatus === "on_target");
                    bar.padDynamics[instrument].opportunities++;
                    bar.padDynamics[instrument].quality += quality;
                    bar.dynamics.opportunities++;
                    bar.dynamics.quality += quality;
                }
                errors.push(error);
            }
            if (members.length > 1) {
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
        if (sample) sample.opportunities++;
    }
    return { bars, instruments, hasConsistency };
}

/** Score finalized assessment results without changing the assessment. */
export function scoreWholeSession(assessment, completedBars) {
    const { bars, instruments, hasConsistency } = projectBars(assessment, completedBars);
    const stability = sessionStability(assessment, completedBars);
    return {
        ...summarize(bars, instruments, hasConsistency, stability.score, false),
        stabilityPads: stability.pads,
        stabilityStats: stability.stats,
        simultaneousGroups: bars.reduce((total, bar) => total + bar.consistency.opportunities, 0),
    };
}

/** Rebuilding the projection incorporates delayed miss corrections. */
export function scorePractice(assessment, completedBars, previousBars = completedBars, onBar) {
    const { bars, instruments, hasConsistency } = projectBars(assessment, completedBars);
    const stabilityAt = liveStability(assessment, completedBars);
    const stability = stabilityAt(completedBars);
    const current = summarize(bars, instruments, hasConsistency, stability.score);
    if (onBar) {
        for (let index = previousBars; index < completedBars; index++) {
            const { expected, matched } = bars[index];
            const snapshot = index + 1 === completedBars ? current
                : summarize(bars.slice(0, index + 1), instruments, hasConsistency, stabilityAt(index + 1).score);
            onBar({ expected, matched, score: snapshot.overall });
        }
    }
    const referenceBars = Math.max(0, completedBars - TREND_BARS);
    const referenceStability = stabilityAt(referenceBars);
    const reference = summarize(bars.slice(0, referenceBars), instruments, hasConsistency, referenceStability.score);
    const comparableOverall = (current.dynamics === null || reference.dynamics !== null)
        && (current.stability === null || reference.stability !== null);
    return {
        timing: current.timing,
        overall: scoreTrend(current.overall, comparableOverall ? reference.overall : null, completedBars),
        pads: instruments.map(instrument => ({ instrument,
            ...scoreTrend(current.pads[instrument], reference.pads[instrument], completedBars),
            dynamics: aggregateScore(bars, bar => bar.padDynamics[instrument], true),
            stability: stability.pads[instrument] ?? null,
        })),
        consistency: hasConsistency ? scoreTrend(current.consistency, reference.consistency, completedBars) : null,
        stability: current.stability === null ? null : scoreTrend(current.stability, reference.stability, completedBars),
        dynamics: current.dynamics === null ? null : scoreTrend(current.dynamics, reference.dynamics, completedBars),
    };
}
