import { isMidiVelocity } from "./dynamics.js";
import { TICKS_PER_BAR } from "./music-time.js";
import { barWeight, gaussianQuality } from "./score-quality.js";

export const DEFAULT_STABILITY = Object.freeze({
    stabilityWeight: 0.10,
    stabilityVelocityWidth: 15,
    stabilityMinimumPairs: 8,
});
export const STABILITY_ALGORITHM_VERSION = 1;
export const DYNAMIC_CATEGORIES = Object.freeze(["neutral", "accent", "ghost"]);

const projections = new WeakMap();
const sample = () => ({ pairCount: 0, qualitySum: 0 });
const categories = () => Object.fromEntries(DYNAMIC_CATEGORIES.map(category => [category, sample()]));
const barOf = tick => Math.floor(tick / TICKS_PER_BAR);

function addSample(total, { pairCount, qualitySum }) {
    total.pairCount += pairCount;
    total.qualitySum += qualitySum;
}

function midiVelocity(result) {
    return result?.source === "midi" && isMidiVelocity(result.velocity) ? result.velocity : null;
}

function createProjection(assessment) {
    const { barsPerLoop, stabilityTracks } = assessment;
    const notesByBar = Array.from({ length: barsPerLoop }, () => []);
    const successors = new Map();
    for (const instrument of stabilityTracks) {
        const notes = assessment.tracks.get(instrument).notes;
        const byCategory = Object.groupBy(notes.keys(), index => notes[index].dynamic ?? "neutral");
        const successorByTick = new Map();
        successors.set(instrument, successorByTick);
        for (const [category, indices] of Object.entries(byCategory)) {
            for (const [position, index] of indices.entries()) {
                const previousIndex = indices[position - 1] ?? indices.at(-1);
                const loopOffset = position === 0 ? 1 : 0;
                const { tick } = notes[index];
                const bar = barOf(tick);
                notesByBar[bar].push({ instrument, category, index, tick, previousIndex, loopOffset });
                successorByTick.set(notes[previousIndex].tick, bar
                    + loopOffset * barsPerLoop - barOf(notes[previousIndex].tick));
            }
        }
    }
    for (const notes of notesByBar) notes.sort((a, b) => a.tick - b.tick);
    return { notesByBar, successors, bars: [], prefixes: [], corrections: 0 };
}

function projectBar(assessment, notesByBar, absoluteBar) {
    const { barsPerLoop, stabilityTracks } = assessment;
    const iteration = Math.floor(absoluteBar / barsPerLoop);
    const pads = Object.fromEntries(stabilityTracks.map(instrument =>
        [instrument, { ...sample(), categories: categories() }]));
    const bar = { ...sample(), pads };
    for (const { instrument, category, index, previousIndex, loopOffset } of notesByBar[absoluteBar % barsPerLoop]) {
        if (iteration < loopOffset) continue;
        const current = midiVelocity(assessment.resultFor(instrument, iteration, index));
        const previous = midiVelocity(assessment.resultFor(instrument, iteration - loopOffset, previousIndex));
        if (current === null || previous === null) continue;
        const pair = { pairCount: 1, qualitySum: gaussianQuality(current - previous, DEFAULT_STABILITY.stabilityVelocityWidth) };
        addSample(bar, pair);
        addSample(pads[instrument], pair);
        addSample(pads[instrument].categories[category], pair);
    }
    return bar;
}

function extendPrefix(previous, bar, absoluteBar) {
    if (!bar.pairCount) return previous;
    const weight = previous ? barWeight(absoluteBar - previous.absoluteBar) : 0;
    return {
        absoluteBar,
        pairCount: (previous?.pairCount ?? 0) + bar.pairCount,
        weightedCount: bar.pairCount + weight * (previous?.weightedCount ?? 0),
        weightedQuality: bar.qualitySum + weight * (previous?.weightedQuality ?? 0),
    };
}

function stabilityScore(aggregate) {
    return aggregate?.pairCount >= DEFAULT_STABILITY.stabilityMinimumPairs
        ? 100 * ((aggregate.weightedQuality ?? aggregate.qualitySum) / (aggregate.weightedCount ?? aggregate.pairCount)) : null;
}

function updateProjection(assessment, completedBars) {
    let projection = projections.get(assessment);
    if (!projection) {
        projection = createProjection(assessment);
        projections.set(assessment, projection);
    }
    const { bars, corrections, notesByBar, prefixes, successors } = projection;
    const dirty = new Set();
    // A corrected miss can change only its incoming pair and its successor's pair.
    for (const { expected, instrument } of assessment.stabilityCorrections.slice(corrections)) {
        const absoluteBar = expected.iteration * assessment.barsPerLoop + barOf(expected.tick);
        for (const bar of [absoluteBar, absoluteBar + successors.get(instrument).get(expected.tick)]) {
            if (bar < bars.length) dirty.add(bar);
        }
    }
    projection.corrections = assessment.stabilityCorrections.length;
    let first = bars.length;
    for (const bar of dirty) {
        bars[bar] = projectBar(assessment, notesByBar, bar);
        first = Math.min(first, bar);
    }
    for (let bar = bars.length; bar < completedBars; bar++) bars.push(projectBar(assessment, notesByBar, bar));
    for (let index = first; index < bars.length; index++) {
        const bar = bars[index];
        const previous = prefixes[index - 1];
        prefixes[index] = {
            overall: extendPrefix(previous?.overall, bar, index),
            pads: Object.fromEntries(assessment.stabilityTracks.map(instrument =>
                [instrument, extendPrefix(previous?.pads[instrument], bar.pads[instrument], index)])),
        };
    }
    return projection;
}

/** Incremental projection of finalized pairs. A new Assessment starts a new chain. */
export function liveStability(assessment, completedBars) {
    if (!assessment.stabilityTracks.length) return () => ({ score: null, pads: {} });
    const { prefixes } = updateProjection(assessment, completedBars);
    return barCount => {
        const prefix = prefixes[barCount - 1];
        return {
            score: stabilityScore(prefix?.overall),
            pads: Object.fromEntries(assessment.stabilityTracks.map(instrument =>
                [instrument, stabilityScore(prefix?.pads[instrument])])),
        };
    };
}

export function sessionStability(assessment, completedBars) {
    const enabledTracks = assessment.stabilityTracks;
    const pads = Object.fromEntries(enabledTracks.map(instrument =>
        [instrument, { ...sample(), categories: categories() }]));
    const totals = { ...sample(), pads };
    if (enabledTracks.length) {
        const { bars } = updateProjection(assessment, completedBars);
        for (let index = 0; index < completedBars; index++) {
            const bar = bars[index];
            addSample(totals, bar);
            for (const [instrument, pad] of Object.entries(pads)) {
                addSample(pad, bar.pads[instrument]);
                for (const category of DYNAMIC_CATEGORIES) {
                    addSample(pad.categories[category], bar.pads[instrument].categories[category]);
                }
            }
        }
    }
    return {
        score: stabilityScore(totals),
        pads: Object.fromEntries(Object.entries(pads).map(([instrument, pad]) => [instrument, stabilityScore(pad)])),
        stats: {
            algorithmVersion: STABILITY_ALGORITHM_VERSION,
            weight: DEFAULT_STABILITY.stabilityWeight,
            velocityWidth: DEFAULT_STABILITY.stabilityVelocityWidth,
            minimumPairs: DEFAULT_STABILITY.stabilityMinimumPairs,
            enabledTracks,
            ...totals,
        },
    };
}
