import { TICKS_PER_BAR, TICKS_PER_BEAT, SWING_EIGHTH_TICK } from "./music-time.js";

export const SWING_GENERATOR = { id: "swing-generator", group: "Swing", title: "Swing Generator" };
export const SWING_OPTIONS = {
    snareHits: [0, 1, 2, 3, 4, 5, 6, 7, 8],
    kickHits: [0, 1, 2, 3, 4, 5, 6, 7, 8],
    changeEveryBars: [1, 2, 4, 8],
};
export const DEFAULT_SWING = { snareHits: 2, kickHits: 0, changeEveryBars: 2 };

export function validSwingSettings(settings) {
    return Object.entries(SWING_OPTIONS).every(([key, choices]) => choices.includes(settings?.[key]));
}

const grid = [0, 1, 2, 3].flatMap(beat => [beat * TICKS_PER_BEAT, beat * TICKS_PER_BEAT + SWING_EIGHTH_TICK]);
const ride = [0, 2, 3, 4, 6, 7].map(index => grid[index]);
const pedal = [grid[2], grid[6]];

// A fixed mask order and PRNG make v1 sessions reproducible from the seed.
const patterns = Array.from({ length: 9 }, () => []);
for (let mask = 0; mask < 256; mask++) {
    const notes = grid.filter((_, index) => mask & (1 << index));
    patterns[notes.length].push(notes);
}

export function generateSwing(settings, seed = crypto.getRandomValues(new Uint32Array(1))[0]) {
    if (!validSwingSettings(settings) || !Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
        throw new RangeError("Invalid Swing Generator settings or seed");
    }
    const { snareHits, kickHits, changeEveryBars } = settings;
    const bars = 256;
    const generator = {
        type: "swing", version: 1, subdivision: "swing-eighths", snareHits, kickHits, changeEveryBars, seed, bars,
    };
    const entry = {
        id: `swing-generator-s${snareHits}-k${kickHits}-b${changeEveryBars}`,
        lessonRevision: "swing-eighths-v1", generator,
    };
    const snare = patterns[snareHits], kick = patterns[kickHits];
    const count = snare.length * kick.length;
    const notes = { ride: [], hi_hat_pedal: [], snare: [], kick: [] };
    let state = seed, first, current;
    for (let bar = 0; bar < bars; bar++) {
        if (bar % changeEveryBars === 0) {
            let next;
            do {
                state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
                next = Math.floor(state / 2 ** 32 * count);
            } while (count > 1 && (next === current || (bar === bars - changeEveryBars && next === first)));
            current = next;
            first ??= next;
        }
        const offset = bar * TICKS_PER_BAR;
        for (const tick of ride) notes.ride.push(offset + tick);
        for (const tick of pedal) notes.hi_hat_pedal.push(offset + tick);
        for (const tick of snare[Math.floor(current / kick.length)]) notes.snare.push(offset + tick);
        for (const tick of kick[current % kick.length]) notes.kick.push(offset + tick);
    }
    const lesson = {
        version: 2, bpm: 80, bars, time_signature: [4, 4], notation: { feel: "swing" },
        title: `Swing · Snare ${snareHits} · Kick ${kickHits} · Every ${changeEveryBars} bar${changeEveryBars === 1 ? "" : "s"}`,
        tracks: Object.entries(notes).filter(([, ticks]) => ticks.length).map(([instrument, notes]) => ({ instrument, notes })),
    };
    return { entry, lesson };
}
