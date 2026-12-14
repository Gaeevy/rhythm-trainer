export const HALF_LIFE_BARS = 8;

export function barWeight(age) {
    return 2 ** (-age / HALF_LIFE_BARS);
}

export function gaussianQuality(difference, width) {
    if (!Number.isFinite(difference) || !Number.isFinite(width) || width <= 0) {
        throw new RangeError("Quality needs a finite error and positive finite width");
    }
    return Math.exp(-0.5 * (difference / width) ** 2);
}
