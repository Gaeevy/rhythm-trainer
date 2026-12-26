import { DYNAMIC_SCORING, isMidiVelocity } from "./dynamics.js";

const FLASH_MS = 130;
const targetLabels = {
    on_target: "on target",
    too_loud: "above the ghost-note maximum",
    too_soft: "below the accent minimum",
};

const velocityPosition = velocity => `${100 * velocity / 127}%`;

export class PadVelocityView {
    constructor(instrument, label, objectives) {
        this.label = label;
        this.pedal = instrument === "hi_hat_pedal";
        this.element = document.createElement("span");
        this.element.className = this.pedal ? "pad-velocity pad-velocity--pedal" : "pad-velocity";
        this.element.setAttribute("role", "img");
        this.markers = new Map();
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
        for (const [key, marker] of this.markers) {
            marker.style.left = velocityPosition(thresholds[key]);
            if (key === "baseVelocity") marker.style.width = velocityPosition(2 * DYNAMIC_SCORING.normalTolerance);
        }
    }

    describe(feedback) {
        const description = `${this.label}: ${feedback}`;
        this.element.title = description;
        this.element.setAttribute("aria-label", description);
    }

    showHit(hit) {
        if (hit.source !== "midi" || !isMidiVelocity(hit.velocity)) return;
        this.hit = hit;
        delete this.element.dataset.target;
        if (this.pedal) {
            this.describe("MIDI pedal closure");
        } else {
            this.element.style.setProperty("--velocity", velocityPosition(hit.velocity));
            this.describe(`MIDI velocity ${hit.velocity}`);
        }
        this.flash();
    }

    showResult(hit, result) {
        if (this.hit !== hit || this.pedal || !result?.dynamicsStatus) return;
        const { dynamicsStatus } = result;
        this.element.dataset.target = dynamicsStatus;
        const normal = result.expected?.dynamic === "neutral" && dynamicsStatus !== "on_target";
        const label = normal ? (dynamicsStatus === "too_soft" ? "below normal range" : "above normal range")
            : targetLabels[dynamicsStatus];
        this.describe(`MIDI velocity ${hit.velocity}, ${label}`);
        if (dynamicsStatus !== "on_target") this.flash();
    }

    flash() {
        this.element.classList.add("is-hit");
        clearTimeout(this.timer);
        this.timer = setTimeout(() => {
            this.element.classList.remove("is-hit");
            if (this.element.dataset.target !== "on_target") delete this.element.dataset.target;
            if (this.pedal) this.describe("No recent MIDI pedal closure");
        }, FLASH_MS);
    }

    clear() {
        clearTimeout(this.timer);
        this.hit = null;
        delete this.element.dataset.target;
        this.element.classList.remove("is-hit");
        this.element.style.removeProperty("--velocity");
        this.describe(this.pedal ? "No recent MIDI pedal closure" : "No MIDI velocity");
    }
}
