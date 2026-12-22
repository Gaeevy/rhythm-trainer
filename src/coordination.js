import { INSTRUMENTS } from "./instruments.js";
import { TICKS_PER_BAR, TICKS_PER_BEAT } from "./music-time.js";
import { gaussianQuality } from "./score-quality.js";

// Stable polarity across lessons, independent of track order. Delta = second minus first.
const order = Object.keys(INSTRUMENTS);
export const BIN_CENTERS = Array.from({ length: 11 }, (_, i) => (i - 5) * 10);
const empty = () => ({ expected: 0, matched: 0, sum: 0, absoluteSum: 0, sumSquares: 0, within20: 0, quality: 0 });

export function collectPairs(pairs, tick, members, errors, width) {
    const beat = 1 + Math.floor((tick % TICKS_PER_BAR) / TICKS_PER_BEAT);
    for (let i = 0; i < members.length; i++) {
        for (let j = i + 1; j < members.length; j++) {
            const [a, b] = order.indexOf(members[i].instrument) < order.indexOf(members[j].instrument) ? [i, j] : [j, i];
            const instruments = [members[a].instrument, members[b].instrument];
            const key = instruments.join("/");
            if (!pairs.has(key)) pairs.set(key, { instruments, beats: {}, histogram: BIN_CENTERS.map(() => 0) });
            const pair = pairs.get(key);
            const sample = pair.beats[beat] ??= empty();
            sample.expected++;
            if (errors[a] === null || errors[b] === null) continue;
            const delta = errors[b] - errors[a];
            sample.matched++;
            sample.sum += delta;
            sample.absoluteSum += Math.abs(delta);
            sample.sumSquares += delta ** 2;
            if (Math.abs(delta) <= 20 + 1e-8) sample.within20++;
            sample.quality += gaussianQuality(delta, width);
            const bin = Math.round(delta / 10) + 5;
            pair.histogram[Math.max(0, Math.min(bin, BIN_CENTERS.length - 1))]++;
        }
    }
}

export function pairStats(samples) {
    const total = empty();
    for (const sample of samples) {
        for (const field of Object.keys(total)) total[field] += sample[field];
    }
    const { expected, matched, sum, absoluteSum, sumSquares, within20, quality } = total;
    const bias = matched ? sum / matched : null;
    return {
        expected, matched, bias, score: 100 * quality / expected,
        gap: matched ? absoluteSum / matched : null,
        deviation: matched > 1 ? Math.sqrt(Math.max(0, sumSquares / matched - bias ** 2)) : null,
        closePercent: matched ? 100 * within20 / matched : null,
    };
}

// Optional data from an import must never block access to the rest of the session.
export function reportPairs(coordination) {
    if (coordination?.version !== 1 || !Array.isArray(coordination.pairs)) return [];
    return coordination.pairs.filter(pair => {
        if (!Array.isArray(pair?.instruments) || pair.instruments.length !== 2
            || !pair.instruments.every(name => order.includes(name))
            || !Array.isArray(pair.histogram) || pair.histogram.length !== BIN_CENTERS.length
            || !pair.histogram.every(n => Number.isSafeInteger(n) && n >= 0)) return false;
        const beats = Object.entries(pair.beats ?? {});
        return beats.length > 0 && beats.every(([beat, s]) => /^[1-4]$/.test(beat)
            && Object.keys(empty()).every(key => Number.isFinite(s?.[key]))
            && s.expected > 0 && s.matched >= 0 && s.matched <= s.expected
            && s.within20 >= 0 && s.within20 <= s.matched && s.quality >= 0 && s.quality <= s.matched);
    });
}
