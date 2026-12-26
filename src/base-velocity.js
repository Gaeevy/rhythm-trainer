import { DEFAULT_BASE_VELOCITY, DYNAMIC_SCORING, baseThresholds, noteDynamic } from "./dynamics.js";

export function baseVelocityControl(onChange) {
    const panel = document.getElementById("base-velocity");
    const preset = document.getElementById("base-preset");
    const custom = document.getElementById("base-custom");
    const targets = document.getElementById("base-targets");
    let categories = new Set();

    function describe(base) {
        const labels = [];
        if (base !== null) {
            const { ghostMaxVelocity, accentMinVelocity } = baseThresholds(base);
            if (categories.has("ghost")) labels.push(`Ghost ≤ ${ghostMaxVelocity}`);
            if (categories.has("neutral")) labels.push(`Normal ${base} ± ${DYNAMIC_SCORING.normalTolerance}`);
            if (categories.has("accent")) labels.push(`Accent ≥ ${accentMinVelocity}`);
        }
        targets.textContent = labels.join(" · ");
    }

    preset.onchange = () => {
        custom.hidden = preset.value !== "custom";
        if (!custom.hidden) {
            if (!custom.validity.valid) custom.value = String(DEFAULT_BASE_VELOCITY);
            custom.focus();
            custom.select();
        }
        const value = custom.hidden ? (preset.value ? Number(preset.value) : null) : custom.valueAsNumber;
        if (custom.hidden) custom.value = String(value ?? DEFAULT_BASE_VELOCITY);
        describe(value);
        onChange(value);
    };
    custom.oninput = () => {
        const value = custom.validity.valid ? custom.valueAsNumber : undefined;
        describe(value ?? null);
        onChange(value);
    };

    return {
        load(lesson, value) {
            panel.hidden = value === undefined;
            if (panel.hidden) return;
            const snare = lesson.tracks.find(track => track.instrument === "snare");
            categories = new Set(snare.notes.map(tick => noteDynamic(snare.dynamics, tick)));
            preset.value = String(value ?? "");
            if (preset.selectedIndex < 0) preset.value = "custom";
            custom.hidden = preset.value !== "custom";
            custom.value = String(value ?? DEFAULT_BASE_VELOCITY);
            describe(value);
        },
        valid() {
            return panel.hidden || custom.hidden || custom.reportValidity();
        },
    };
}
