import {
    DYNAMIC_CATEGORIES, DYNAMIC_SCORING, DYNAMICS_ALGORITHM_VERSION, DYNAMICS_OBJECTIVES,
    STABILITY_ALGORITHM_VERSION, dynamicsQuality, dynamicsTarget, matchedMidiVelocity, targetError,
} from "./dynamics.js";
import { TICKS_PER_BAR } from "./music-time.js";
import { barWeight } from "./score-quality.js";
import { stabilityQuality, VelocityWindow } from "./stability.js";

const projections = new WeakMap();
const config = DYNAMIC_SCORING;
const sample = () => ({ evaluationCount: 0, qualitySum: 0 });
const byKey = (keys, value) => Object.fromEntries([...keys].map(key => [key, value(key)]));
const categories = () => byKey(DYNAMIC_CATEGORIES, sample);
const objectives = () => byKey(DYNAMICS_OBJECTIVES, sample);
const stabilitySamples = () => ({ ...sample(), categories: categories() });

function addQuality(aggregate, quality) {
    aggregate.qualitySum += quality;
    aggregate.evaluationCount++;
}

function merge(total, part, weight = 1) {
    total.qualitySum += weight * part.qualitySum;
    total.evaluationCount += weight * part.evaluationCount;
}

function createProjection(assessment) {
    const notesByBar = Array.from({ length: assessment.barsPerLoop }, () => []);
    const windows = new Map();
    for (const [instrument, track] of assessment.tracks) {
        const { contrast, ghost, accentFallback, normal } = track.objectives;
        const stability = assessment.stabilityTracks.includes(instrument);
        if (!contrast && !ghost && !accentFallback && !normal && !stability) continue;
        windows.set(instrument, {
            lastContrast: -1,
            contrast: contrast ? byKey(["accent", contrast], () => new VelocityWindow(config.dynamicsWindowSize)) : null,
            stability: stability ? byKey(DYNAMIC_CATEGORIES, () => new VelocityWindow(config.stabilityWindowSize)) : null,
        });
        for (const [index, { tick, dynamic }] of track.notes.entries()) {
            notesByBar[Math.floor(tick / TICKS_PER_BAR)].push({ instrument, index, tick, dynamic });
        }
    }
    for (const notes of notesByBar) notes.sort((a, b) => a.tick - b.tick);
    return { notesByBar, windows, bars: [], corrections: assessment.velocityCorrections.length };
}

function evaluateContrast(windows, reference, absoluteBar) {
    const accent = windows.contrast.accent;
    const unaccented = windows.contrast[reference];
    for (const window of [accent, unaccented]) {
        window.expire(absoluteBar);
        if (window.count < config.dynamicsMinimumCategorySamples || window.last().bar <= windows.lastContrast) return null;
    }
    windows.lastContrast = absoluteBar;
    return dynamicsQuality(config.contrastTarget - (accent.mean() - unaccented.mean()));
}

function evaluateBar(assessment, projection, absoluteBar) {
    const iteration = Math.floor(absoluteBar / assessment.barsPerLoop);
    const dynamics = byKey(projection.windows.keys(), objectives);
    const stability = byKey(assessment.stabilityTracks, stabilitySamples);
    for (const { instrument, index, dynamic } of projection.notesByBar[absoluteBar % assessment.barsPerLoop]) {
        const velocity = matchedMidiVelocity(assessment.resultFor(instrument, iteration, index));
        if (velocity === null) continue;
        const track = assessment.tracks.get(instrument);
        const windows = projection.windows.get(instrument);
        const target = dynamicsTarget(dynamic, track.objectives);
        if (target) addQuality(dynamics[instrument][target],
            dynamicsQuality(targetError(target, velocity, track.dynamicsThresholds), target));
        windows.contrast?.[dynamic]?.add(velocity, absoluteBar);
        const window = windows.stability?.[dynamic];
        if (window) {
            window.add(velocity, absoluteBar);
            const quality = stabilityQuality(window);
            if (quality !== null) {
                addQuality(stability[instrument], quality);
                addQuality(stability[instrument].categories[dynamic], quality);
            }
        }
    }
    for (const [instrument, windows] of projection.windows) {
        if (!windows.contrast) continue;
        const reference = assessment.tracks.get(instrument).objectives.contrast;
        const quality = evaluateContrast(windows, reference, absoluteBar);
        if (quality !== null) addQuality(dynamics[instrument].contrast, quality);
    }
    return { dynamics, stability };
}

/** Cache finalized evaluations. A corrected miss can change subsequent rolling windows. */
export function projectDynamicBars(assessment, completedBars) {
    let projection = projections.get(assessment);
    if (!projection || assessment.velocityCorrections.slice(projection.corrections).some(note =>
        note.iteration * assessment.barsPerLoop + Math.floor(note.tick / TICKS_PER_BAR) < projection.bars.length)) {
        projection = createProjection(assessment);
        projections.set(assessment, projection);
    }
    projection.corrections = assessment.velocityCorrections.length;
    for (let bar = projection.bars.length; bar < completedBars; bar++) {
        projection.bars.push(evaluateBar(assessment, projection, bar));
    }
    return projection.bars;
}

function score(sample) {
    return sample.evaluationCount ? 100 * sample.qualitySum / sample.evaluationCount : null;
}

function liveState(value, latestBar, applicable) {
    if (!applicable) return "not-applicable";
    if (value !== null) return "valid";
    return latestBar === -1 ? "warming-up" : "stale";
}

function dynamicsResult(stats, latest, completedBars, applicable, live) {
    const accent = sample();
    merge(accent, stats.contrast);
    merge(accent, stats.accentFallback);
    const scores = [
        [accent, Math.max(latest.contrast, latest.accentFallback)],
        [stats.ghost, latest.ghost],
        [stats.normal, latest.normal],
    ].map(([part, bar]) => live && completedBars - 1 - bar >= config.scoreStaleAfterBars ? null : score(part))
        .filter(value => value !== null);
    const value = scores.length ? scores.reduce((sum, item) => sum + item, 0) / scores.length : null;
    return { score: value, state: liveState(value, Math.max(...Object.values(latest)), applicable) };
}

function stabilityResult(stats, latest, completedBars, applicable, live) {
    const value = live && completedBars - 1 - latest >= config.scoreStaleAfterBars ? null : score(stats);
    return { score: value, state: liveState(value, latest, applicable) };
}

export function summarizeDynamicBars(assessment, bars, completedBars, live) {
    const instruments = assessment.tracks.keys();
    const dynamicsPads = byKey(instruments, () => ({ objectives: objectives(), latest: byKey(DYNAMICS_OBJECTIVES, () => -1) }));
    const stabilityPads = byKey(assessment.stabilityTracks, () => ({ ...stabilitySamples(), latest: -1 }));
    const dynamicsTotal = objectives();
    const dynamicsLatest = byKey(DYNAMICS_OBJECTIVES, () => -1);
    const stabilityTotal = stabilitySamples();
    let stabilityLatest = -1;
    for (let bar = 0; bar < completedBars; bar++) {
        const { dynamics, stability } = bars[bar];
        const age = completedBars - 1 - bar;
        const dynamicsWeight = live ? barWeight(age, config.dynamicsHalfLifeBars) : 1;
        const stabilityWeight = live ? barWeight(age, config.stabilityHalfLifeBars) : 1;
        for (const [instrument, parts] of Object.entries(dynamics)) {
            const pad = dynamicsPads[instrument];
            for (const objective of DYNAMICS_OBJECTIVES) {
                const part = parts[objective];
                if (!part.evaluationCount) continue;
                pad.latest[objective] = dynamicsLatest[objective] = bar;
                merge(pad.objectives[objective], part, dynamicsWeight);
                merge(dynamicsTotal[objective], part, dynamicsWeight);
            }
        }
        for (const [instrument, part] of Object.entries(stability)) {
            if (!part.evaluationCount) continue;
            const pad = stabilityPads[instrument];
            pad.latest = stabilityLatest = bar;
            merge(pad, part, stabilityWeight);
            merge(stabilityTotal, part, stabilityWeight);
            if (!live) {
                for (const category of DYNAMIC_CATEGORIES) {
                    merge(pad.categories[category], part.categories[category]);
                    merge(stabilityTotal.categories[category], part.categories[category]);
                }
            }
        }
    }

    const applicability = byKey(assessment.tracks.keys(), instrument => assessment.tracks.get(instrument).objectives);
    const hasDynamics = instrument => Object.values(applicability[instrument]).some(Boolean);
    const dynamics = dynamicsResult(dynamicsTotal, dynamicsLatest, completedBars, Object.keys(applicability).some(hasDynamics), live);
    const stability = stabilityResult(stabilityTotal, stabilityLatest, completedBars, Boolean(assessment.stabilityTracks.length), live);
    const result = {
        dynamics, stability,
        dynamicsPads: byKey(assessment.tracks.keys(), instrument => {
            const pad = dynamicsPads[instrument];
            return dynamicsResult(pad.objectives, pad.latest, completedBars, hasDynamics(instrument), live);
        }),
        stabilityPads: byKey(assessment.stabilityTracks, instrument =>
            stabilityResult(stabilityPads[instrument], stabilityPads[instrument].latest, completedBars, true, live)),
    };
    if (live) return result;
    return {
        ...result,
        dynamicsStats: {
            algorithmVersion: DYNAMICS_ALGORITHM_VERSION,
            contrastTarget: config.contrastTarget,
            penaltyWidth: config.penaltyWidth,
            normalWidth: config.normalWidth,
            normalTolerance: assessment.tracks.get("snare")?.dynamicsThresholds.normalTolerance ?? 0,
            windowSize: config.dynamicsWindowSize,
            minimumCategorySamples: config.dynamicsMinimumCategorySamples,
            halfLifeBars: config.dynamicsHalfLifeBars,
            observationExpiryBars: config.observationExpiryBars,
            scoreStaleAfterBars: config.scoreStaleAfterBars,
            objectives: dynamicsTotal,
            pads: byKey(assessment.tracks.keys(), instrument => ({
                applicable: applicability[instrument],
                objectives: dynamicsPads[instrument].objectives,
            })),
        },
        stabilityStats: {
            algorithmVersion: STABILITY_ALGORITHM_VERSION,
            weight: assessment.stabilityWeight,
            windowSize: config.stabilityWindowSize,
            minimumSamples: config.stabilityMinimumSamples,
            velocityWidth: config.stabilityVelocityWidth,
            halfLifeBars: config.stabilityHalfLifeBars,
            observationExpiryBars: config.observationExpiryBars,
            scoreStaleAfterBars: config.scoreStaleAfterBars,
            enabledTracks: assessment.stabilityTracks,
            ...stabilityTotal,
            pads: byKey(assessment.stabilityTracks, instrument => {
                const { evaluationCount, qualitySum, categories } = stabilityPads[instrument];
                return { evaluationCount, qualitySum, categories };
            }),
        },
    };
}
