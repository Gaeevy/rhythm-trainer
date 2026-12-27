import { DEFAULT_BASE_VELOCITY, baseThresholds, noteDynamic } from "./dynamics.js";

export function baseVelocityControl(settings, onChange) {
    const panel = document.getElementById("lesson-panel");
    const slider = document.getElementById("base-slider");
    const free = document.getElementById("base-free");
    const output = document.getElementById("base-value");
    const targets = document.getElementById("base-targets");
    let categories = new Set();

    function describe() {
        slider.disabled = free.checked;
        const base = slider.valueAsNumber;
        output.textContent = free.checked ? "—" : base;
        const labels = [];
        if (!free.checked) {
            const { ghostMaxVelocity, accentMinVelocity, normalTolerance } = baseThresholds(base, settings);
            if (categories.has("ghost")) labels.push(`Ghost ≤ ${ghostMaxVelocity}`);
            if (categories.has("neutral")) labels.push(`Normal ${base - normalTolerance}–${base + normalTolerance}`);
            if (categories.has("accent")) labels.push(`Accent ≥ ${accentMinVelocity}`);
        }
        targets.textContent = labels.join(" · ");
    }

    slider.oninput = free.onchange = () => {
        describe();
        onChange(free.checked ? null : slider.valueAsNumber);
    };

    return {
        describe,
        load(lesson, value) {
            panel.hidden = value === undefined;
            if (panel.hidden) return;
            const snare = lesson.tracks.find(track => track.instrument === "snare");
            categories = new Set(snare.notes.map(tick => noteDynamic(snare.dynamics, tick)));
            free.checked = value === null;
            slider.value = String(value ?? DEFAULT_BASE_VELOCITY);
            describe();
        },
    };
}
