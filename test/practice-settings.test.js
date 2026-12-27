import "../scripts/fixtures/catalog.js";
import assert from "node:assert/strict";
import test from "node:test";
import { defaultPracticeSettings, loadPracticeSettings, savePracticeSettings, validPracticeSettings, PRACTICE_SETTINGS_KEY } from "../src/practice-settings.js";
import { remapKey, DEFAULT_KEY_BINDINGS } from "../src/input.js";
import { effectiveDynamicsThresholds } from "../src/dynamics.js";

test("defaults are valid and do not share mutable bindings or tempo overrides", () => {
    const first = defaultPracticeSettings();
    const second = defaultPracticeSettings();
    assert.equal(validPracticeSettings(first), true);
    first.tempos["swing-ride"] = 90;
    delete first.keyBindings.KeyF;
    assert.deepEqual(second.tempos, {});
    assert.equal(second.keyBindings.KeyF, "snare");
});

test("the introductory snare target preserves older global and per-pad calibration", () => {
    const defaults = defaultPracticeSettings();
    const effective = (instrument, settings) => effectiveDynamicsThresholds(instrument, settings, settings.dynamicsByInstrument);
    assert.deepEqual(effective("snare", defaults), { ghostMaxVelocity: 65, accentMinVelocity: 75 });
    assert.deepEqual(effective("kick", defaults), { ghostMaxVelocity: 45, accentMinVelocity: 75 });
    const { useSnareGhostDefault: _omitted, ...legacy } = defaults;
    for (const [ghostMaxVelocity, accentMinVelocity] of [[45, 75], [38, 70]]) {
        const { settings, warning } = loadPracticeSettings({ getItem: () =>
            JSON.stringify({ ...legacy, ghostMaxVelocity, accentMinVelocity }) });
        assert.equal(warning, "");
        assert.deepEqual(effective("snare", settings), { ghostMaxVelocity, accentMinVelocity });
    }
    const custom = { ghostMaxVelocity: 32, accentMinVelocity: 62 };
    for (const settings of [defaults, legacy]) {
        const restored = loadPracticeSettings({ getItem: () =>
            JSON.stringify({ ...settings, dynamicsByInstrument: { snare: custom } }) });
        assert.deepEqual(effective("snare", restored.settings), custom);
    }
});

test("practice controls and per-lesson tempo overrides survive storage without touching MIDI", () => {
    const values = new Map([["rhythm-trainer.midi.v1", "Existing device profiles"]]);
    const storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
    const settings = {
        ...defaultPracticeSettings(), countIn: false, toleranceMs: 12.5, latencyOffsetMs: -24.5,
        disabledInstruments: ["kick"], guideVolume: 20, guideMuted: true, metronomeVolume: 75, metronomeMuted: false,
        dynamicsByInstrument: { kick: { ghostMaxVelocity: 35, accentMinVelocity: 65 } },
        accompanimentByLesson: { "swing-ride": "backing", "swing-exercise-07": "metronome" }, backingVolume: 39, backingMuted: true,
        keyBindings: remapKey(defaultPracticeSettings().keyBindings, "snare", "KeyQ"),
        tempos: { "swing-ride": 93, "basic-straight": 110, "mixed-subdivisions": 80 },
        lastBundledLessonId: "swing-exercise-07",
    };
    assert.equal(validPracticeSettings(settings), true);
    assert.equal(savePracticeSettings(storage, settings), "");
    assert.ok(values.has(PRACTICE_SETTINGS_KEY));
    assert.deepEqual(loadPracticeSettings(storage), { settings, warning: "" });
    assert.equal(values.get("rhythm-trainer.midi.v1"), "Existing device profiles");
});

test("corrupt or incompatible preferences restore defaults with a useful warning", () => {
    const invalid = [null, {}, { ...defaultPracticeSettings(), version: 2 }];
    for (const [field, value] of [
        ["accompanimentByLesson", []], ["accompanimentByLesson", { "swing-ride": "invalid" }],
        ["disabledInstruments", null], ["disabledInstruments", ["tom"]], ["disabledInstruments", ["kick", "kick"]],
        ["countIn", "false"], ["guideMuted", 1], ["metronomeMuted", null],
        ["toleranceMs", -1], ["toleranceMs", 151], ["latencyOffsetMs", 501],
        ["guideVolume", -1], ["metronomeVolume", 301],
        ["dynamicsByInstrument", { kick: null }],
        ["dynamicsByInstrument", { tom: { ghostMaxVelocity: 45, accentMinVelocity: 75 } }],
        ["tempos", { "swing-ride": 301 }], ["tempos", []], ["keyBindings", {}],
        ["keyBindings", { Space: "snare", KeyF: "snare", KeyJ: "hi_hat", KeyK: "ride" }],
        ["keyBindings", { Space: "kick", Escape: "snare", KeyJ: "hi_hat", KeyK: "ride" }],
    ]) invalid.push({ ...defaultPracticeSettings(), [field]: value });
    for (const settings of invalid) {
        assert.equal(validPracticeSettings(settings), false);
        const loaded = loadPracticeSettings({ getItem: () => JSON.stringify(settings) });
        assert.deepEqual(loaded.settings, defaultPracticeSettings());
        assert.match(loaded.warning, /invalid/);
    }
    assert.match(loadPracticeSettings({ getItem: () => "{bad JSON}" }).warning, /invalid/);
});

test("missing or denied storage never blocks practice", () => {
    assert.deepEqual(loadPracticeSettings({ getItem: () => null }), { settings: defaultPracticeSettings(), warning: "" });
    for (const storage of [undefined, { getItem() { throw new Error("Denied"); }, setItem() { throw new Error("Full"); } }]) {
        assert.deepEqual(loadPracticeSettings(storage).settings, defaultPracticeSettings());
        assert.match(loadPracticeSettings(storage).warning, /unavailable/);
        assert.match(savePracticeSettings(storage, defaultPracticeSettings()), /Could not save/);
    }
});

test("existing Space bindings migrate to a free letter without losing practice settings", () => {
    for (const bindings of [
        { Space: "kick", KeyF: "snare", KeyJ: "hi_hat", KeyK: "ride" },
        { Space: "snare", KeyD: "kick", KeyJ: "hi_hat", KeyK: "ride" },
    ]) {
        const saved = { ...defaultPracticeSettings(), guideVolume: 17, tempos: { "swing-ride": 92 }, keyBindings: bindings };
        delete saved.disabledInstruments;
        const loaded = loadPracticeSettings({ getItem: () => JSON.stringify(saved) });
        assert.equal(loaded.warning, "");
        assert.equal(loaded.settings.guideVolume, 17);
        assert.deepEqual(loaded.settings.tempos, saved.tempos);
        assert.equal(Object.hasOwn(loaded.settings.keyBindings, "Space"), false);
        assert.equal(new Set(Object.values(loaded.settings.keyBindings)).size, Object.keys(DEFAULT_KEY_BINDINGS).length);
        assert.equal(loaded.settings.keyBindings.KeyD, "kick");
        assert.deepEqual(loaded.settings.disabledInstruments, []);
    }
});

test("old generic hi-hat preferences become closed hi-hat without resetting controls", () => {
    const saved = { ...defaultPracticeSettings(), guideVolume: 17, latencyOffsetMs: 23,
        keyBindings: { ...defaultPracticeSettings().keyBindings, KeyJ: "hi_hat", KeyL: "hi_hat_closed" },
        disabledInstruments: ["hi_hat", "hi_hat_closed"] };
    const { settings, warning } = loadPracticeSettings({ getItem: () => JSON.stringify(saved) });
    assert.equal(warning, "");
    assert.equal(settings.keyBindings.KeyJ, "hi_hat_closed");
    assert.equal(Object.hasOwn(settings.keyBindings, "KeyL"), false);
    assert.deepEqual(settings.disabledInstruments, ["hi_hat_closed"]);
    assert.equal(settings.guideVolume, 17);
    assert.equal(settings.latencyOffsetMs, 23);
});

test("removing a selected catalog lesson preserves other practice preferences", () => {
    const saved = { ...defaultPracticeSettings(), lastBundledLessonId: "basic-straight", guideVolume: 23, latencyOffsetMs: 12 };
    const loaded = loadPracticeSettings({ getItem: () => JSON.stringify(saved) });
    assert.equal(loaded.warning, "");
    assert.equal(loaded.settings.lastBundledLessonId, defaultPracticeSettings().lastBundledLessonId);
    assert.equal(loaded.settings.guideVolume, 23);
    assert.equal(loaded.settings.latencyOffsetMs, 12);
});

test("retired view preferences are dropped without changing other settings", () => {
    const settings = { ...defaultPracticeSettings(), guideVolume: 23, latencyOffsetMs: 17 };
    assert.equal(validPracticeSettings(settings), true);
    assert.deepEqual(loadPracticeSettings({ getItem: () => JSON.stringify(settings) }).settings, settings);
    for (const view of ["lanes", "notation", null]) {
        const old = { ...settings, view };
        const restored = loadPracticeSettings({ getItem: () => JSON.stringify(old) });
        assert.deepEqual(restored.settings, settings);
        assert.equal(restored.settings.guideVolume, 23);
        assert.equal(restored.settings.latencyOffsetMs, 17);
        assert.equal(restored.warning, "");
    }
});


test("the legacy accompaniment follows only the last open lesson", () => {
    const old = { ...defaultPracticeSettings(), accompaniment: "backing", lastBundledLessonId: "swing-ride" };
    delete old.accompanimentByLesson;
    const { settings, warning } = loadPracticeSettings({ getItem: () => JSON.stringify(old) });
    assert.equal(warning, "");
    assert.deepEqual(settings.accompanimentByLesson, { "swing-ride": "backing" });
    assert.equal(Object.hasOwn(settings, "accompaniment"), false);
});

test("obsolete master preferences are discarded without losing existing controls", () => {
    assert.equal(Object.hasOwn(defaultPracticeSettings(), "masterVolume"), false);
    const old = { ...defaultPracticeSettings(), view: "lanes", guideVolume: 18, metronomeVolume: 100,
        tempos: { "swing-ride": 90.5220994475138 }, latencyOffsetMs: 27 };
    old.masterVolume = 190;
    old.masterMuted = true;
    delete old.accompanimentByLesson;
    delete old.backingVolume;
    delete old.backingMuted;
    const restored = loadPracticeSettings({ getItem: () => JSON.stringify(old) });
    assert.equal(restored.warning, "");
    assert.equal(Object.hasOwn(restored.settings, "view"), false);
    assert.equal(restored.settings.tempos["swing-ride"], 91);
    assert.equal(Object.hasOwn(restored.settings, "masterVolume"), false);
    assert.equal(Object.hasOwn(restored.settings, "masterMuted"), false);
    assert.equal(restored.settings.guideVolume, 18);
    assert.equal(restored.settings.metronomeVolume, 100);
    assert.equal(restored.settings.latencyOffsetMs, 27);
    assert.deepEqual(restored.settings.accompanimentByLesson, {});
    assert.equal(restored.settings.backingVolume, 55);
    assert.equal(restored.settings.backingMuted, false);
    assert.equal(validPracticeSettings({ ...defaultPracticeSettings(), metronomeVolume: 300 }), true);
});
