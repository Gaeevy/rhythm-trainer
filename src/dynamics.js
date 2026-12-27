import { gaussianQuality } from "./score-quality.js";

export const DEFAULT_BASE_VELOCITY = 60;
export const DEFAULT_DYNAMICS = Object.freeze({ ghostMaxVelocity: 45, accentMinVelocity: 75 });
export const DEFAULT_VELOCITY_PERCENTAGES = Object.freeze({ tolerancePercent: 10, ghostPercent: 60, accentPercent: 140 });
export const SNARE_GHOST_DEFAULT = 65;
export const DYNAMIC_CATEGORIES = Object.freeze(["neutral", "accent", "ghost"]);
export const DYNAMICS_OBJECTIVES = Object.freeze(["contrast", "ghost", "accentFallback", "normal"]);
export const DYNAMICS_ALGORITHM_VERSION = 3;
export const STABILITY_ALGORITHM_VERSION = 2;
export const DYNAMIC_SCORING = Object.freeze({
    contrastTarget: 25,
    penaltyWidth: 10,
    dynamicsWindowSize: 12,
    dynamicsMinimumCategorySamples: 4,
    stabilityWindowSize: 12,
    stabilityMinimumSamples: 8,
    stabilityVelocityWidth: 6,
    drillStabilityWeight: 0.20,
    normalWidth: 4,
    stabilityWeight: 0.10,
    dynamicsHalfLifeBars: 2,
    stabilityHalfLifeBars: 2,
    observationExpiryBars: 8,
    scoreStaleAfterBars: 4,
});

export function validBaseVelocity(value) {
    return value === null || (Number.isInteger(value) && value >= 21 && value <= 102);
}

export function isMidiVelocity(value) {
    return Number.isInteger(value) && value >= 1 && value <= 127;
}

export function validDynamicsThresholds(thresholds) {
    if (!thresholds || typeof thresholds !== "object" || Array.isArray(thresholds)) return false;
    const { ghostMaxVelocity, accentMinVelocity } = thresholds;
    return isMidiVelocity(ghostMaxVelocity) && isMidiVelocity(accentMinVelocity)
        && ghostMaxVelocity < accentMinVelocity;
}

export function validVelocityPercentages({ tolerancePercent, ghostPercent, accentPercent }) {
    // At bases 21–102, keep ghosts ≥ 1 and leave room for an accent at 127.
    return [tolerancePercent, ghostPercent, accentPercent].every(Number.isInteger)
        && tolerancePercent >= 0 && tolerancePercent <= 24
        && ghostPercent >= 5 && ghostPercent < 100 - tolerancePercent
        && accentPercent > 100 + tolerancePercent && accentPercent <= 200;
}

export function baseThresholds(baseVelocity, settings = {}) {
    const percentages = { ...DEFAULT_VELOCITY_PERCENTAGES, ...settings };
    if (!validVelocityPercentages(percentages)) throw new RangeError("Invalid velocity percentages");
    const { tolerancePercent, ghostPercent, accentPercent } = percentages;
    return {
        baseVelocity,
        normalTolerance: Math.floor(baseVelocity * tolerancePercent / 100),
        ghostMaxVelocity: Math.floor(baseVelocity * ghostPercent / 100),
        accentMinVelocity: Math.min(127, Math.ceil(baseVelocity * accentPercent / 100)),
    };
}

export function effectiveDynamicsThresholds(instrument, defaults = DEFAULT_DYNAMICS, overrides = {}, baseVelocity = null) {
    if (instrument === "snare" && baseVelocity !== null) return baseThresholds(baseVelocity, defaults);
    const { ghostMaxVelocity, accentMinVelocity, useSnareGhostDefault = defaults === DEFAULT_DYNAMICS } = defaults;
    return overrides[instrument] ?? {
        ghostMaxVelocity: instrument === "snare" && useSnareGhostDefault ? SNARE_GHOST_DEFAULT : ghostMaxVelocity,
        accentMinVelocity,
    };
}

export function noteDynamic(dynamics, tick) {
    if (dynamics?.accents?.includes(tick)) return "accent";
    if (dynamics?.ghosts?.includes(tick)) return "ghost";
    return dynamics?.unmarked ?? "neutral";
}

export function dynamicsObjectives(instrument, categories, baseVelocity = null) {
    const ghost = instrument !== "hi_hat_pedal" && categories.has("ghost");
    const accent = instrument !== "hi_hat_pedal" && categories.has("accent");
    if (instrument === "snare" && baseVelocity !== null) {
        return { contrast: null, ghost, accentFallback: accent, normal: categories.has("neutral") };
    }
    const reference = categories.has("neutral") ? "neutral" : ghost ? "ghost" : null;
    return { contrast: accent ? reference : null, ghost, accentFallback: accent && !reference };
}

export function dynamicsTarget(dynamic, objectives) {
    if (dynamic === "neutral" && objectives.normal) return "normal";
    if (dynamic === "ghost" && objectives.ghost) return "ghost";
    if (dynamic === "accent" && objectives.accentFallback) return "accentFallback";
    return null;
}

export function matchedMidiVelocity(result) {
    return result?.expected && result.instrument !== "hi_hat_pedal"
        && result.source === "midi" && isMidiVelocity(result.velocity) ? result.velocity : null;
}

export function targetError(target, velocity, { ghostMaxVelocity, accentMinVelocity, baseVelocity, normalTolerance }) {
    if (target === "normal") return Math.abs(velocity - baseVelocity) - normalTolerance;
    return target === "ghost" ? velocity - ghostMaxVelocity : accentMinVelocity - velocity;
}

export function dynamicsQuality(error, target) {
    const width = target === "normal" ? DYNAMIC_SCORING.normalWidth : DYNAMIC_SCORING.penaltyWidth;
    return gaussianQuality(Math.max(0, error), width);
}
