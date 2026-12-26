import assert from "node:assert/strict";
import { positionFromBpm } from "../../src/tempo.js";
import { FIXTURE_LESSONS } from "../fixtures/lessons.js";
import { BUNDLED_LESSONS } from "./server.mjs";

export async function mockMidi(context, options = {}) {
    // Never enumerate the developer's real devices in automated browser checks.
    await context.addInitScript(({ ports = [], denied = false, busy = false, unsupported = false }) => {
        const makePort = id => ({ id, name: id, state: "connected", onmidimessage: null,
            async open() { if (window.midiTest.busy) throw new Error("Device busy"); }, async close() {} });
        const access = { inputs: new Map(ports.map(id => [id, makePort(id)])), onstatechange: null };
        window.midiTest = {
            denied, busy, requests: [],
            sendData(id, data, timeStamp = performance.now()) {
                const event = new MIDIMessageEvent("midimessage", { data: new Uint8Array(data) });
                Object.defineProperty(event, "timeStamp", { value: timeStamp });
                access.inputs.get(id)?.onmidimessage?.(event);
            },
            connect(id, connected) { access.inputs.get(id).state = connected ? "connected" : "disconnected"; access.onstatechange?.(); },
            addPort(id) { access.inputs.set(id, makePort(id)); access.onstatechange?.(); },
        };
        Object.defineProperty(navigator, "requestMIDIAccess", { configurable: true, value: unsupported ? undefined : async options => {
            window.midiTest.requests.push(options);
            if (window.midiTest.denied) throw new DOMException("Permission denied", "NotAllowedError");
            return access;
        } });
    }, options);
}

export async function mockFixtureLessons(context) {
    const catalog = [...BUNDLED_LESSONS, ...Object.entries(FIXTURE_LESSONS).map(([id, lesson]) => ({ id, title: lesson.title, path: `${id}.json`, group: "Test fixtures", lessonRevision: `test-${id}` }))];
    await context.route("**/api/v1/lessons", route => route.fulfill({ json: catalog }));
    await context.route("**/generated/lesson-catalog.js", route => route.fulfill({
        contentType: "text/javascript", body: `export const BUNDLED_LESSONS = ${JSON.stringify(catalog)};`,
    }));
    for (const [id, lesson] of Object.entries(FIXTURE_LESSONS)) {
        await context.route(`**/lessons/${id}.json`, route => route.fulfill({
            contentType: "application/json", body: JSON.stringify(lesson),
        }));
    }
}

export async function selectLesson(page, id) {
    const group = BUNDLED_LESSONS.find(entry => entry.id === id)?.group ?? "Test fixtures";
    await page.locator("#lesson").click();
    const path = [];
    for (const part of group.split("/")) {
        path.push(part);
        await page.locator(`#lesson-menu button[data-folder="${path.join("/")}"]`).click();
    }
    await page.locator(`[data-lesson-id="${id}"]`).click();
}

export async function waitForLesson(page, id) {
    // Reselecting the current lesson leaves its old ID visible during loading.
    await page.waitForFunction(id => document.querySelector("#lesson").dataset.loadedId === id
        && !document.querySelector("#start-stop").disabled, id);
}

export async function setBpm(page, bpm) {
    await page.locator("#bpm").fill(String(positionFromBpm(bpm)));
    assert.equal(await page.locator("#bpm-level").textContent(), String(bpm));
}

export async function oneScoreColumn(page) {
    await page.waitForFunction(() => document.querySelector("#notation-sheet").style.getPropertyValue("--score-columns") === "1");
}

export async function ready(page) {
    await page.waitForFunction(() => document.querySelector("#start-stop")?.disabled === false);
}

export async function playing(page) {
    await page.waitForFunction(() => document.querySelector("#status").textContent.startsWith("Playing"));
}

export async function stopped(page) {
    assert.equal(await page.locator("#start-stop").getAttribute("data-running"), "false");
}

export async function prepareNotationPractice(page, lesson, { bpm = 60, toleranceMs = 10, countIn = false } = {}) {
    await selectLesson(page, lesson);
    await waitForLesson(page, lesson);
    await page.locator("#notation-score svg").waitFor();
    await setBpm(page, bpm);
    if (await page.locator("#practice-panel").getAttribute("open") === null) {
        await page.locator("#practice-panel > summary").click();
    }
    await page.locator("#count-in").setChecked(countIn);
    await page.locator("#tolerance").fill(String(toleranceMs));
    await page.locator("#practice-panel > summary").click();
    await observePlayback(page);
}

export async function startPlayback(page) {
    await page.locator("#start-stop").click();
    await playing(page);
    await page.waitForFunction(() => window.smoke.audio.context.getOutputTimestamp().performanceTime > 0);
}

// Observe the real audio and assessment calls; keep native timers and audio running.

export async function observePlayback(page) {
    await page.evaluate(async () => {
        const { Assessment } = await import("./src/assessment.js");
        const { DrumAudio } = await import("./src/audio.js");
        window.smoke = { scheduled: [], chords: [], nativeSetInterval: window.setInterval, nativeClearInterval: window.clearInterval };
        const loadSamples = DrumAudio.prototype.loadSamples;
        DrumAudio.prototype.loadSamples = function (...args) {
            window.smoke.audio = this;
            return loadSamples.apply(this, args);
        };
        const schedule = DrumAudio.prototype.schedule;
        DrumAudio.prototype.schedule = function (...args) {
            window.smoke.audio = this;
            window.smoke.scheduled.push(args);
            return schedule.apply(this, args);
        };
        const scheduleBacking = DrumAudio.prototype.scheduleBacking;
        DrumAudio.prototype.scheduleBacking = function (event, time) {
            window.smoke.chords.push({ ...event, time });
            return scheduleBacking.call(this, event, time);
        };
        const advance = Assessment.prototype.advance;
        Assessment.prototype.advance = function (...args) {
            window.smoke.assessment = this;
            return advance.apply(this, args);
        };
        window.smoke.stamp = (beat, errorMs = 0) => {
            const anchor = window.smoke.audio.context.getOutputTimestamp();
            const session = window.smoke.assessment;
            return anchor.performanceTime + (session.origin + beat * 60 / session.bpm - anchor.contextTime) * 1000 + errorMs;
        };
    });
}

export async function timedKey(page, code, beat, errorMs = 0, { sharedAnchor = false } = {}) {
    return page.evaluate(({ code, beat, errorMs, sharedAnchor }) => {
        const context = window.smoke.audio.context;
        const previous = Object.getOwnPropertyDescriptor(context, "getOutputTimestamp");
        if (sharedAnchor) {
            // A score assertion needs the timestamp generator and the input
            // handler to use the same sample. Playback keeps its native clock.
            const anchor = context.getOutputTimestamp();
            Object.defineProperty(context, "getOutputTimestamp", { configurable: true, value: () => anchor });
        }
        try {
            const event = new KeyboardEvent("keydown", { code, bubbles: true, cancelable: true });
            Object.defineProperty(event, "timeStamp", { value: window.smoke.stamp(beat, errorMs) });
            document.querySelector("#notation-panel").dispatchEvent(event);
            return window.smoke.assessment.hits.at(-1);
        } finally {
            if (sharedAnchor && previous) Object.defineProperty(context, "getOutputTimestamp", previous);
            else if (sharedAnchor) delete context.getOutputTimestamp;
        }
    }, { code, beat, errorMs, sharedAnchor });
}
