import { DYNAMIC_SCORING } from "./dynamics.js";
import { gaussianQuality } from "./score-quality.js";

/** Bounded velocity samples in expected note order. */
export class VelocityWindow {
    constructor(capacity) {
        this.samples = new Array(capacity);
        this.start = 0;
        this.count = 0;
        this.sum = 0;
        this.sumSquares = 0;
    }

    first() {
        return this.samples[this.start];
    }

    last() {
        return this.samples[(this.start + this.count - 1 + this.samples.length) % this.samples.length];
    }

    removeFirst() {
        const { velocity } = this.first();
        this.start = (this.start + 1) % this.samples.length;
        this.count--;
        this.sum -= velocity;
        this.sumSquares -= velocity ** 2;
    }

    expire(bar) {
        while (this.count && bar - this.first().bar >= DYNAMIC_SCORING.observationExpiryBars) {
            this.removeFirst();
        }
    }

    add(velocity, bar) {
        this.expire(bar);
        if (this.count === this.samples.length) this.removeFirst();
        this.samples[(this.start + this.count) % this.samples.length] = { velocity, bar };
        this.count++;
        this.sum += velocity;
        this.sumSquares += velocity ** 2;
    }

    mean() {
        return this.sum / this.count;
    }
}

export function stabilityQuality(window) {
    if (window.count < DYNAMIC_SCORING.stabilityMinimumSamples) return null;
    const variance = Math.max(0, window.sumSquares / window.count - window.mean() ** 2);
    return gaussianQuality(Math.sqrt(variance), DYNAMIC_SCORING.stabilityVelocityWidth);
}
