import { isMidiVelocity } from "./dynamics.js";

const FLASH_MS = 130;
const targetLabels = {
    on_target: "on target",
    too_loud: "above the ghost-note maximum",
    too_soft: "below the accent minimum",
};

const BASE_RADIUS = 30;

export class PadVelocityView {
    constructor(instrument, label, objectives) {
        this.label = label;
        this.pedal = instrument === "hi_hat_pedal";
        this.element = document.createElement("span");
        this.element.className = this.pedal ? "pad-velocity pad-velocity--pedal" : "pad-velocity";
        this.element.setAttribute("role", "img");
        this.markers = new Map();
        this.dots = new Map();
        for (const [objective, threshold] of [["normal", "baseVelocity"], ["ghost", "ghostMaxVelocity"], ["accentFallback", "accentMinVelocity"]]) {
            if (!objectives[objective]) continue;
            const marker = document.createElement("span");
            marker.className = "pad-velocity-mark";
            this.element.append(marker);
            marker.dataset.threshold = threshold;
            this.markers.set(threshold, marker);
        }
        this.clear();
    }

    setThresholds(thresholds) {
        const { baseVelocity, normalTolerance } = thresholds;
        this.minimum = baseVelocity == null ? 0 : baseVelocity - BASE_RADIUS;
        this.span = baseVelocity == null ? 127 : 2 * BASE_RADIUS;
        for (const [key, marker] of this.markers) {
            const offset = thresholds[key] - this.minimum;
            marker.hidden = offset < 0 || offset > this.span;
            marker.style.left = this.position(offset);
            if (key === "baseVelocity") marker.style.width = this.position(2 * normalTolerance);
        }
    }

    position(offset) {
        return `${100 * offset / this.span}%`;
    }

    showDot(velocity) {
        const offset = Math.max(0, Math.min(this.span, velocity - this.minimum));
        // Replace coincident dots so each stroke restarts the pulse without stacking opacity.
        this.dots.get(offset)?.remove();
        const dot = document.createElement("span");
        dot.className = "pad-velocity-dot";
        dot.style.setProperty("--position", this.position(offset));
        dot.addEventListener("animationend", event => {
            if (event.pseudoElement) return;
            this.dots.delete(offset);
            dot.remove();
        });
        this.dots.set(offset, dot);
        this.element.append(dot);
        return dot;
    }

    describe(feedback) {
        const description = `${this.label}: ${feedback}`;
        this.element.title = description;
        this.element.setAttribute("aria-label", description);
    }

    showHit(hit) {
        if (hit.source !== "midi" || !isMidiVelocity(hit.velocity)) return;
        this.hit = hit;
        if (this.pedal) {
            this.describe("MIDI pedal closure");
            this.flashPedal();
        } else {
            this.dot = this.showDot(hit.velocity);
            this.describe(`MIDI velocity ${hit.velocity}`);
        }
    }

    showResult(hit, result) {
        if (this.hit !== hit || this.pedal || !result?.dynamicsStatus) return;
        const { dynamicsStatus } = result;
        this.dot.dataset.target = dynamicsStatus;
        const normal = result.expected?.dynamic === "neutral" && dynamicsStatus !== "on_target";
        const label = normal ? (dynamicsStatus === "too_soft" ? "below normal range" : "above normal range")
            : targetLabels[dynamicsStatus];
        this.describe(`MIDI velocity ${hit.velocity}, ${label}`);
    }

    flashPedal() {
        this.element.classList.add("is-hit");
        clearTimeout(this.timer);
        this.timer = setTimeout(() => {
            this.element.classList.remove("is-hit");
            this.describe("No recent MIDI pedal closure");
        }, FLASH_MS);
    }

    clear() {
        clearTimeout(this.timer);
        this.hit = null;
        this.element.classList.remove("is-hit");
        this.dot = null;
        for (const dot of this.dots.values()) dot.remove();
        this.dots.clear();
        this.describe(this.pedal ? "No recent MIDI pedal closure" : "No MIDI velocity");
    }
}
