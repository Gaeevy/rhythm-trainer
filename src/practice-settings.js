import { validSwingSettings } from "./swing-generator.js";
import { VOLUME_MAX } from "./volume.js";
import { MIN_BPM, MAX_BPM } from "./tempo.js";
import { DEFAULT_KEY_BINDINGS, KEY_CODES } from "./input.js";
import { INSTRUMENTS } from "./instruments.js";
import { catalogLesson, defaultLessonId } from "./lesson-catalog.js";
import { DEFAULT_VELOCITY_PERCENTAGES, validVelocityPercentages, DEFAULT_DYNAMICS, SNARE_GHOST_DEFAULT, validBaseVelocity, validDynamicsThresholds } from "./dynamics.js";

export const PRACTICE_SETTINGS_KEY = "rhythm-trainer.practice.v1";
const BACKING_DEFAULTS = { backingVolume: 55, backingMuted: false };

export function defaultPracticeSettings() {
    return {
        version: 1, countIn: true, toleranceMs: 30, latencyOffsetMs: 0,
        guideVolume: 55, guideMuted: false, metronomeVolume: 35, metronomeMuted: false,
        ...BACKING_DEFAULTS, accompanimentByLesson: {},
        ...DEFAULT_DYNAMICS, ...DEFAULT_VELOCITY_PERCENTAGES,
        useSnareGhostDefault: true,
        dynamicsByInstrument: {}, baseVelocityByLesson: {},
        keyBindings: { ...DEFAULT_KEY_BINDINGS }, tempos: {}, disabledInstruments: [],
        lastBundledLessonId: defaultLessonId,
    };
}

function inRange(value, min, max) {
    return Number.isFinite(value) && value >= min && value <= max;
}

export function validPracticeSettings(settings) {
    if (!settings || settings.version !== 1 || typeof settings.countIn !== "boolean"
        || typeof settings.guideMuted !== "boolean" || typeof settings.metronomeMuted !== "boolean"
        || typeof settings.backingMuted !== "boolean"
        || !inRange(settings.toleranceMs, 0, 150) || !inRange(settings.latencyOffsetMs, -500, 500)
        || !inRange(settings.guideVolume, 0, VOLUME_MAX.guide) || !inRange(settings.metronomeVolume, 0, VOLUME_MAX.metronome)
        || !inRange(settings.backingVolume, 0, VOLUME_MAX.backing)
        || !catalogLesson(settings.lastBundledLessonId) || !validDynamicsThresholds(settings)) return false;
    if (!validVelocityPercentages(settings)) return false;
    if (typeof settings.useSnareGhostDefault !== "boolean"
        || (settings.useSnareGhostDefault && settings.accentMinVelocity <= SNARE_GHOST_DEFAULT)) return false;
    if (!settings.dynamicsByInstrument || typeof settings.dynamicsByInstrument !== "object"
        || Array.isArray(settings.dynamicsByInstrument)
        || Object.entries(settings.dynamicsByInstrument).some(([instrument, thresholds]) =>
            !Object.hasOwn(INSTRUMENTS, instrument) || !validDynamicsThresholds(thresholds))) return false;
    if (!Array.isArray(settings.disabledInstruments)
        || settings.disabledInstruments.some(instrument => !Object.hasOwn(INSTRUMENTS, instrument))
        || new Set(settings.disabledInstruments).size !== settings.disabledInstruments.length) return false;
    if (!settings.keyBindings || Array.isArray(settings.keyBindings)) return false;
    const entries = Object.entries(settings.keyBindings);
    if (entries.length !== Object.keys(INSTRUMENTS).length
        || entries.some(([code, instrument]) => !KEY_CODES.includes(code) || !Object.hasOwn(INSTRUMENTS, instrument))
        || new Set(entries.map(([, instrument]) => instrument)).size !== entries.length) return false;
    const bases = settings.baseVelocityByLesson;
    if (!bases || typeof bases !== "object" || Array.isArray(bases)
        || !Object.values(bases).every(validBaseVelocity)) return false;
    const modes = settings.accompanimentByLesson;
    if (!modes || typeof modes !== "object" || Array.isArray(modes)
        || Object.values(modes).some(mode => !["metronome", "backing"].includes(mode))) return false;
    if (!settings.tempos || typeof settings.tempos !== "object" || Array.isArray(settings.tempos)) return false;
    return Object.values(settings.tempos).every(bpm => Number.isInteger(bpm) && inRange(bpm, MIN_BPM, MAX_BPM));
}

export function loadPracticeSettings(storage) {
    try {
        if (!storage) throw new Error("Storage unavailable");
        const text = storage.getItem(PRACTICE_SETTINGS_KEY);
        if (text === null) return { settings: defaultPracticeSettings(), warning: "" };
        const settings = JSON.parse(text);
        // Keep existing controls and MIDI profiles when reserving Space for transport.
        if (settings?.version === 1) {
            delete settings.view;
            for (const [key, value] of Object.entries(DEFAULT_VELOCITY_PERCENTAGES)) settings[key] ??= value;
            settings.baseVelocityByLesson ??= {};
            if (!validSwingSettings(settings.swingGenerator)) delete settings.swingGenerator;
            // Only the last open lesson can be associated with the old global choice.
            if (settings.accompanimentByLesson === undefined) {
                settings.accompanimentByLesson = {};
                if (settings.accompaniment && catalogLesson(settings.lastBundledLessonId)) {
                    settings.accompanimentByLesson[settings.lastBundledLessonId] = settings.accompaniment;
                }
            }
            delete settings.accompaniment;
            for (const [key, value] of Object.entries(BACKING_DEFAULTS)) settings[key] ??= value;
            // Older saves can contain an explicit adjustment to the global thresholds.
            settings.useSnareGhostDefault ??= !Object.keys(DEFAULT_DYNAMICS).some(key => Object.hasOwn(settings, key));
            for (const [key, value] of Object.entries(DEFAULT_DYNAMICS)) settings[key] ??= value;
            if (settings.dynamicsByInstrument === undefined) settings.dynamicsByInstrument = {};
            delete settings.masterVolume;
            delete settings.masterMuted;
            if (settings.tempos && typeof settings.tempos === "object" && !Array.isArray(settings.tempos)) {
                for (const [id, bpm] of Object.entries(settings.tempos)) {
                    if (inRange(bpm, MIN_BPM, MAX_BPM)) settings.tempos[id] = Math.round(bpm);
                }
            }
            if (settings.disabledInstruments === undefined) settings.disabledInstruments = [];
            if (settings.keyBindings && Object.hasOwn(settings.keyBindings, "Space")) {
                const replacement = ["KeyD", ...KEY_CODES].find(code => !Object.hasOwn(settings.keyBindings, code));
                settings.keyBindings[replacement] = settings.keyBindings.Space;
                delete settings.keyBindings.Space;
            }
        }
        if (settings?.version === 1 && settings.keyBindings) {
            const bindings = settings.keyBindings;
            // One-time cleanup of old saved preferences; no generic hi-hat at runtime.
            const generic = Object.keys(bindings).find(code => bindings[code] === "hi_hat");
            const closed = Object.keys(bindings).find(code => bindings[code] === "hi_hat_closed");
            if (generic) {
                if (!closed || closed === "KeyL") {
                    if (closed) delete bindings[closed];
                    bindings[generic] = "hi_hat_closed";
                } else delete bindings[generic];
            }
            if (Array.isArray(settings.disabledInstruments) && settings.disabledInstruments.includes("hi_hat")) {
                settings.disabledInstruments = [...new Set(settings.disabledInstruments.map(
                    instrument => instrument === "hi_hat" ? "hi_hat_closed" : instrument,
                ))];
            }
            if (["kick", "snare", "hi_hat_closed", "ride"].every(instrument => Object.values(bindings).includes(instrument))) {
                for (const [preferred, instrument] of Object.entries(DEFAULT_KEY_BINDINGS)) {
                    if (Object.values(bindings).includes(instrument)) continue;
                    const code = [preferred, ...KEY_CODES].find(code => !Object.hasOwn(bindings, code));
                    if (code) bindings[code] = instrument;
                }
            }
        }
        if (settings?.version === 1 && typeof settings.lastBundledLessonId === "string"
            && !catalogLesson(settings.lastBundledLessonId)) {
            settings.lastBundledLessonId = defaultLessonId;
        }
        if (!validPracticeSettings(settings)) throw new SyntaxError("Invalid practice settings");
        return { settings, warning: "" };
    } catch (error) {
        return {
            settings: defaultPracticeSettings(),
            warning: error instanceof SyntaxError
                ? "Saved practice settings were invalid. Defaults restored."
                : "Local storage is unavailable. Practice settings will last for this page only.",
        };
    }
}

export function savePracticeSettings(storage, settings) {
    try {
        if (!storage) throw new Error("Storage unavailable");
        storage.setItem(PRACTICE_SETTINGS_KEY, JSON.stringify(settings));
        return "";
    } catch {
        return "Could not save practice settings. Changes will last for this page only.";
    }
}
