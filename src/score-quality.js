export const SCORING_VERSION = 4;
export const HALF_LIFE_BARS = 8;

export function barWeight(age, halfLife = HALF_LIFE_BARS) {
    return 2 ** (-age / halfLife);
}

export function gaussianQuality(difference, width) {
    if (!Number.isFinite(difference) || !Number.isFinite(width) || width <= 0) {
        throw new RangeError("Quality needs a finite error and positive finite width");
    }
    return Math.exp(-0.5 * (difference / width) ** 2);
}
