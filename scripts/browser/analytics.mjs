import assert from "node:assert/strict";
import { exposeHistoryReader, readBackendSessions } from "./history-data.mjs";
import { mockMidi, mockFixtureLessons, selectLesson, waitForLesson, setBpm, ready, playing, stopped, observePlayback, timedKey } from "./helpers.mjs";

export async function analyticsFlow(browser, url) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1100 } });
    await mockMidi(context, { ports: ["kit"] });
    await mockFixtureLessons(context);
    await context.route("**/api/v1/lessons/basic-straight", route => route.fulfill({ json: {
        version: 1, title: "Analytics example", bpm: 300, bars: 1, time_signature: [4, 4],
        tracks: [{ instrument: "snare", notes: [0] }, { instrument: "kick", notes: [0] }, { instrument: "ride", notes: [] }],
    } }));
    try {
        const page = await context.newPage();
        const errors = [];
        page.on("pageerror", error => errors.push(error.message));
        await page.goto(url);
        await ready(page);
        await selectLesson(page, "basic-straight");
        await waitForLesson(page, "basic-straight");
        await page.locator("#lesson-panel > summary").click();
        await page.locator("#base-free").check();
        await setBpm(page, 300);
        const total = page.locator(".analytics-total output");
        assert.equal(await total.textContent(), "—");
        assert.match(await page.locator(".analytics-total").textContent(), /Score/);
        assert.equal(await page.locator(".analytics-blend, .analytics-groups, .analytics-progress").count(), 0);
        assert.ok(await total.evaluate(node => parseFloat(getComputedStyle(node).fontSize) >= 72));
        assert.equal(await page.locator(".analytics-pads").evaluate(node => getComputedStyle(node).borderTopWidth), "1px");
        await observePlayback(page);
        await page.locator("#start-stop").click();
        await playing(page);
        await page.waitForFunction(() => window.smoke.audio.context.getOutputTimestamp().performanceTime > 0);
        await page.evaluate(() => {
            // Timestamped simulated input uses native audio time. Playback/bar
            // completion still runs in real time; never fake its clock or timers.
            for (let bar = 0; bar < 16; bar++) {
                for (const note of [38, 36]) {
                    if (bar === 0 && note === 36) continue;
                    window.midiTest.sendData("kit", [0x99, note, 90], window.smoke.stamp(bar * 4, bar < 8 ? 0 : 100));
                }
            }
        });
        assert.equal(await total.textContent(), "—", "Future hits cannot score unfinished bars");
        await page.waitForFunction(() => document.querySelector("#analytics").dataset.completedBars === "1");
        assert.equal(await total.textContent(), "35", "Pad score 50 plus incomplete-group consistency 0 gives overall 35");
        assert.equal(await page.locator(".analytics-consistency output").textContent(), "0");
        assert.equal(await page.locator('.analytics-pad-feedback[data-instrument="ride"] output').textContent(), "—");
        await page.evaluate(() => window.midiTest.sendData("kit", [0x99, 36, 90], window.smoke.stamp(0)));
        await page.waitForFunction(() => document.querySelector(".analytics-total output").textContent === "100");
        assert.equal(await page.locator(".analytics-consistency output").textContent(), "100");
        await page.evaluate(() => window.midiTest.sendData("kit", [0x99, 38, 90], window.smoke.stamp(0, 17)));
        await page.waitForFunction(() => document.querySelector(".analytics-total output").textContent === "77");
        const unfinished = await page.evaluate(() => {
            const assessment = window.smoke.assessment, original = assessment.resultFor;
            let reads = 0;
            assessment.resultFor = function (...args) { reads++; return original.apply(this, args); };
            try {
                // Both duplicate hits are outside the completed score window.
                // Matching and analytics update synchronously; notation's later
                // animation frame is deliberately outside this measurement.
                for (const beat of [4, 8]) window.midiTest.sendData("kit", [0x99, 38, 90], window.smoke.stamp(beat, 17));
                return { reads, completedBars: document.querySelector("#analytics").dataset.completedBars,
                    score: document.querySelector(".analytics-total output").textContent,
                    status: assessment.hits.at(-1).status };
            } finally { assessment.resultFor = original; }
        });
        assert.deepEqual(unfinished, { reads: 0, completedBars: "1", score: "77", status: "extra" },
            "Unfinished/future hits must not re-project completed history");
        // Allow the pending notation feedback frame to consume that input too.
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        const work = await page.evaluate(async () => {
            const assessment = window.smoke.assessment, original = assessment.resultFor;
            let reads = 0, writes = 0;
            assessment.resultFor = function (...args) { reads++; return original.apply(this, args); };
            const observer = new MutationObserver(records => {
                for (const { target } of records) {
                    const element = target.nodeType === Node.ELEMENT_NODE ? target : target.parentElement;
                    if (!element?.closest(".pad-velocity")) writes++;
                }
            });
            observer.observe(document.querySelector("#analytics"), { attributes: true, childList: true, subtree: true, characterData: true });
            try {
                for (let i = 0; i < 5; i++) await new Promise(resolve => requestAnimationFrame(resolve));
                return { reads, writes };
            } finally { assessment.resultFor = original; observer.disconnect(); }
        });
        assert.deepEqual(work, { reads: 0, writes: 0 }, "Unchanged frames do not project history or rewrite analytics");
        assert.equal(await page.locator(".analytics-total .analytics-trend").textContent(), "");
        await page.waitForFunction(() => Number(document.querySelector("#analytics").dataset.completedBars) >= 16);
        assert.equal(await page.locator(".analytics-total .analytics-trend").textContent(), "↓");
        assert.match(await page.locator(".analytics-total .analytics-trend").getAttribute("aria-label"), /Declining/);
        assert.equal(await page.locator(".analytics-consistency output").textContent(), "100", "Uniformly late groups remain tightly coordinated");
        const origin = await page.evaluate(() => window.smoke.assessment.origin);
        await page.locator("#guide-volume").fill("1000");

        assert.equal(await page.evaluate(() => window.smoke.assessment.origin), origin);
        await page.locator("#start-stop").click();
        await stopped(page);
        const frozen = await page.locator("#analytics").textContent();
        const frozenScore = await total.textContent();
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        assert.equal(await page.locator("#analytics").textContent(), frozen);
        await page.setViewportSize({ width: 2000, height: 1100 });
        await page.waitForFunction(() => getComputedStyle(document.querySelector(".practice-body")).display === "grid");
        const wide = await page.evaluate(() => {
            const view = document.querySelector(".practice-view").getBoundingClientRect();
            const panel = document.querySelector(".practice-analytics").getBoundingClientRect();
            const toolbar = document.querySelector(".lesson-controls").getBoundingClientRect();
            return { sideBySide: Math.abs(view.right - panel.left) < 1 && Math.abs(view.top - panel.top) < 1,
                readable: view.width > 1000, sidebarWidth: panel.width, toolbarAbove: toolbar.bottom <= view.top,
                overflow: document.documentElement.scrollWidth > innerWidth };
        });
        assert.deepEqual(wide, { sideBySide: true, readable: true, sidebarWidth: 420, toolbarAbove: true, overflow: false });
        assert.equal(await total.evaluate(node => getComputedStyle(node).fontSize), "84px");
        assert.equal(await page.locator("#analytics").count(), 1, "Sidebar uses the same panel, not duplicated stats");
        assert.equal(await page.locator("#analytics").textContent(), frozen);
        assert.equal(await page.locator("#session-duration").isVisible(), true);

        if (new URL(url).pathname === "/") await page.screenshot({ path: "/tmp/rhythm-analytics-wide.png", fullPage: true });
        await page.setViewportSize({ width: 1440, height: 1100 });
        assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector(".practice-body")).display), "grid");
        if (new URL(url).pathname === "/") await page.screenshot({ path: "/tmp/rhythm-analytics-desktop.png", fullPage: true });
        await page.setViewportSize({ width: 390, height: 844 });
        assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector(".practice-body")).display), "block");
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
        if (new URL(url).pathname === "/") await page.screenshot({ path: "/tmp/rhythm-analytics-narrow.png", fullPage: true });
        await page.setViewportSize({ width: 1440, height: 1100 });
        await page.locator("#start-stop").click();
        await page.waitForFunction(() => document.querySelector("#analytics").dataset.completedBars === "0");
        assert.equal(await total.textContent(), "—");
        assert.equal(await page.locator(".analytics-consistency output").textContent(), "—");
        await page.locator("#start-stop").click();
        await page.getByRole("button", { name: "Disable Kick in notation", exact: true }).click();
        assert.equal(await page.locator('.analytics-pad-feedback[data-instrument="kick"]').count(), 0);
        assert.equal(await total.textContent(), frozenScore);
        assert.match(await page.locator("#session-duration-label").textContent(), /^Last session/);
        await page.locator("#start-stop").click();
        await playing(page);
        await page.waitForFunction(() => window.smoke.audio.context.getOutputTimestamp().performanceTime > 0);
        await timedKey(page, "KeyF", 0);
        await page.waitForFunction(() => document.querySelector("#analytics").dataset.completedBars === "1");
        assert.equal(await total.textContent(), "100");
        assert.equal(await page.locator(".analytics-consistency output").textContent(), "—");
        await page.locator("#start-stop").click();
        await selectLesson(page, "swing-01");
        await waitForLesson(page, "swing-01");
        assert.equal(await total.textContent(), "—");
        await page.setViewportSize({ width: 390, height: 844 });
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
        await page.setViewportSize({ width: 1440, height: 1100 });
        await context.route("**/api/v1/lessons/basic-straight", route => route.fulfill({ json: {
            version: 1, title: "Later simultaneous group", bpm: 300, bars: 2, time_signature: [4, 4],
            tracks: [{ instrument: "snare", notes: [0, 384] }, { instrument: "kick", notes: [384] }],
        } }));
        // Restore the disabled group member before loading the two-bar example.
        await page.getByRole("button", { name: "Enable Kick in notation", exact: true }).click();
        await selectLesson(page, "basic-straight");
        await waitForLesson(page, "basic-straight");
        await page.locator("#start-stop").click();
        await playing(page);
        await timedKey(page, "KeyF", 0);
        await page.waitForFunction(() => document.querySelector("#analytics").dataset.completedBars === "1");
        assert.equal(await total.textContent(), "—", "Future groups must not receive invented consistency credit");
        assert.equal(await page.locator(".analytics-consistency output").textContent(), "—");
        await page.waitForFunction(() => document.querySelector("#analytics").dataset.completedBars === "2");
        assert.equal(await page.locator(".analytics-consistency output").textContent(), "0");
        await timedKey(page, "KeyF", 4);
        await timedKey(page, "KeyD", 4);
        await page.waitForFunction(() => document.querySelector(".analytics-total output").textContent === "100");
        await page.locator("#start-stop").click();
        assert.deepEqual(errors, []);
        console.log(`PASS 70/30 overall, overall trend, group coverage/correction, no-group fallback, native bars, frame gating and reset: ${new URL(url).pathname}`);
    } finally { await context.close(); }
}

export async function dynamicsFlow(browser, url) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    await mockMidi(context, { ports: ["kit"] });
    await mockFixtureLessons(context);
    await context.route("**/api/v1/lessons/basic-straight", route => route.fulfill({ json: {
        version: 2, title: "Explicit ghost note", bpm: 72, bars: 1, time_signature: [4, 4], notation: { feel: "straight" },
        tracks: [{ instrument: "snare", notes: [0, 48, 96], dynamics: { ghosts: [48], accents: [96] } }],
    } }));
    try {
        const page = await context.newPage();
        const errors = [];
        page.on("pageerror", error => errors.push(error.message));
        await page.goto(url);
        await ready(page);
        await selectLesson(page, "jazz-paradiddle-01");
        await waitForLesson(page, "jazz-paradiddle-01");
        assert.equal(await page.locator("#base-targets").textContent(), "Ghost ≤ 36 · Accent ≥ 84");
        await page.locator("#lesson-panel > summary").click();
        await page.locator("#base-free").check();
        const bar = page.locator('[data-absolute-bar="0"] svg');
        await bar.waitFor();
        const glyphCount = glyph => bar.locator("text").evaluateAll((nodes, char) =>
            nodes.filter(node => node.textContent === char).length, glyph);
        assert.equal(await glyphCount("\uE4A0"), 2);
        assert.equal(await glyphCount("\uE0F5"), 6);
        assert.deepEqual(await page.locator('[data-instrument="snare"] .pad-velocity-mark').evaluateAll(nodes =>
            nodes.map(node => node.dataset.threshold)), ["ghostMaxVelocity"]);
        assert.equal(await page.locator(".analytics-dynamics output").textContent(), "—");
        await page.locator("#practice-panel > summary").click();
        await page.locator(".dynamics-settings > summary").click();
        await page.locator("#ghost-max-velocity").fill("90");
        assert.match(await page.locator("#ghost-max-velocity").evaluate(node => node.validationMessage), /below accent/);
        await page.locator("#ghost-max-velocity").fill("40");
        await page.locator("#accent-min-velocity").fill("80");
        await page.locator("#count-in").uncheck();
        await page.reload();
        await waitForLesson(page, "jazz-paradiddle-01");
        assert.equal(await page.locator("#ghost-max-velocity").inputValue(), "40");
        assert.equal(await page.locator("#accent-min-velocity").inputValue(), "80");
        await setBpm(page, 300);
        await observePlayback(page);
        await page.locator("#start-stop").click();
        await playing(page);
        await page.waitForFunction(() => window.smoke.audio.context.getOutputTimestamp().performanceTime > 0);
        const results = await page.evaluate(() => {
            for (const [tick, velocity] of [[0, 80], [64, 41], [96, 40], [160, 40], [192, 79], [256, 40], [288, 40], [352, 40]]) {
                window.midiTest.sendData("kit", [0x99, 38, velocity], window.smoke.stamp(tick / 96));
            }
            for (const beat of [1, 3]) window.midiTest.sendData("kit", [0x99, 44, 100], window.smoke.stamp(beat));
            return window.smoke.assessment.hits.map(hit => [hit.status, hit.dynamicsStatus ?? null]);
        });
        assert.deepEqual(results.map(([timing]) => timing), Array(10).fill("on_time"));
        assert.deepEqual(results.map(([, dynamics]) => dynamics), [
            null, "too_loud", "on_target", "on_target", null, "on_target", "on_target", "on_target", null, null,
        ]);
        await page.waitForFunction(() => document.querySelector(".analytics-dynamics output").textContent === "100");
        assert.equal(await page.locator(".analytics-total output").textContent(), "100");
        assert.match(await bar.locator('[data-note-id="snare:64"] title').textContent(), /Too loud/);
        await page.evaluate(() => {
            const send = (tick, velocity) =>
                window.midiTest.sendData("kit", [0x99, 38, velocity], window.smoke.stamp(4 + tick / 96));
            const meter = document.querySelector('[data-instrument="snare"] .pad-velocity');
            const assessment = window.smoke.assessment, original = assessment.recordHit;
            assessment.recordHit = function (hit) {
                const result = original.call(this, hit);
                if (hit.velocity === 100) send(64, 37); // Newer extra replaces the meter's active hit.
                return result;
            };
            send(64, 100);
            assessment.recordHit = original;
            if (meter.lastElementChild.dataset.target) throw new Error("Delayed ghost feedback recolored a newer hit");
            for (const [tick, velocity] of [[0, 68], [96, 38], [160, 38], [192, 68], [256, 38], [288, 38], [352, 38]]) {
                send(tick, velocity);
            }
        });
        await page.waitForFunction(() => Number(document.querySelector("#analytics").dataset.completedBars) >= 2);
        assert.equal(await page.locator(".analytics-dynamics output").textContent(), "95");
        await page.locator("#start-stop").click();
        if (new URL(url).pathname === "/") await page.locator(".practice-body").screenshot({ path: "/tmp/rhythm-dynamics-swing.png" });
        await selectLesson(page, "jazz-paradiddle-01a");
        await waitForLesson(page, "jazz-paradiddle-01a");
        await page.locator("#lesson-panel > summary").click();
        await page.locator("#base-free").check();
        await bar.waitFor();
        assert.equal(await bar.locator(".vf-tuplet").count(), 4);
        assert.equal(await page.locator('.analytics-pad-header [title="Dynamics"]').count(), 0);
        assert.equal(await page.locator(".analytics-dynamics output").textContent(), "—");
        await selectLesson(page, "basic-straight");
        await waitForLesson(page, "basic-straight");
        await bar.waitFor();
        assert.equal(await glyphCount("\uE0F5"), 1);
        assert.equal(await glyphCount("\uE0F6"), 1);
        assert.equal(await glyphCount("\uE4A0"), 1);
        if (new URL(url).pathname === "/") await page.locator("#notation-paper").screenshot({ path: "/tmp/rhythm-dynamics-straight.png" });

        const orchestration = "jazz-paradiddles-02-15-tom-orchestration";
        await selectLesson(page, orchestration);
        await waitForLesson(page, orchestration);
        await page.locator("#practice-panel > summary").click();
        await page.locator(".dynamics-settings > summary").click();
        await page.locator("#dynamics-instrument").selectOption("tom_3");
        await page.locator("#accent-min-velocity").fill("60");
        await page.reload();
        await waitForLesson(page, orchestration);
        assert.equal(await page.locator("#accent-min-velocity").inputValue(), "80");
        await page.locator("#practice-panel > summary").click();
        await page.locator(".dynamics-settings > summary").click();
        await page.locator("#dynamics-instrument").selectOption("tom_3");
        assert.equal(await page.locator("#accent-min-velocity").inputValue(), "60");
        await setBpm(page, 300);
        await observePlayback(page);
        await page.locator("#start-stop").click();
        await playing(page);
        await page.waitForFunction(() => window.smoke.audio.context.getOutputTimestamp().performanceTime > 0);
        assert.equal(await page.locator('[data-instrument="tom_3"] .pad-velocity-mark').getAttribute("data-threshold"),
            "accentMinVelocity");
        const toms = await page.evaluate(() => {
            window.midiTest.sendData("kit", [0x99, 43, 65], window.smoke.stamp(0));
            window.midiTest.sendData("kit", [0x99, 48, 65], window.smoke.stamp(2));
            return window.smoke.assessment.hits.map(hit => [hit.instrument, hit.status, hit.dynamicsStatus]);
        });
        assert.deepEqual(toms, [["tom_3", "on_time", "on_target"], ["tom_1", "on_time", "too_soft"]]);
        await page.locator("#dynamics-use-default").click();
        await stopped(page);
        assert.equal(await page.locator("#accent-min-velocity").inputValue(), "80");
        assert.deepEqual(errors, []);
        console.log("PASS dynamics notation, thresholds, MIDI assessment and score: " + new URL(url).pathname);
    } finally { await context.close(); }
}

export async function lastSessionFlow(browser, url) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    await mockMidi(context, { ports: ["kit"] });
    await mockFixtureLessons(context);
    const first = "basic-straight", second = "mixed-subdivisions";
    for (const id of [first, second]) {
        await context.route("**/api/v1/lessons/" + id, route => route.fulfill({ json: {
            version: 1, title: id, bpm: 120, bars: 1, time_signature: [4, 4],
            tracks: [{ instrument: "snare", notes: [0] }],
        } }));
    }
    try {
        const page = await context.newPage();
        const errors = [];
        page.on("pageerror", error => errors.push(error.message));
        await page.goto(url);
        await ready(page);
        const choose = async id => { await selectLesson(page, id); await waitForLesson(page, id); };
        const total = page.locator(".analytics-total output");
        const timer = page.locator("#session-duration");
        const label = page.locator("#session-duration-label");
        const start = () => page.locator("#start-stop").click();
        const scored = () => page.waitForFunction(() => Number(document.querySelector("#analytics").dataset.completedBars) === 1);
        const observeClock = async () => {
            await playing(page);
            await page.waitForFunction(() => window.smoke.audio.context.getOutputTimestamp().performanceTime > 0);
        };
        const expectCard = async (score, duration, name) => {
            assert.equal(await total.textContent(), score);
            assert.equal(await timer.textContent(), duration);
            assert.equal(await label.textContent(), name);
        };
        const scoreHit = errorMs => timedKey(page, "KeyF", 0, errorMs, { sharedAnchor: true });
        await choose(first);
        await expectCard("—", "0:00", "Session");
        await page.locator("#practice-panel > summary").click();
        await page.locator("#count-in").uncheck();
        await observePlayback(page);
        await start();
        await observeClock();
        await scoreHit(0);
        await scored();
        await start();
        await stopped(page);
        await expectCard("100", "0:02", "Session");
        await page.reload();
        await waitForLesson(page, first);
        await expectCard("100", "0:02", "Last session · 120 BPM");
        if (new URL(url).pathname === "/") {
            await page.setViewportSize({ width: 390, height: 844 });
            assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
            await page.locator("#analytics").screenshot({ path: "/tmp/rhythm-last-session-card.png" });
            await page.setViewportSize({ width: 1440, height: 1000 });
        }

        await choose(second);
        await expectCard("—", "0:00", "Session");
        await observePlayback(page);
        await start();
        await observeClock();
        await scoreHit(50);
        await scored();
        await page.reload();
        await waitForLesson(page, second);
        await expectCard("61", "0:02", "Last session · 120 BPM");
        await choose(first);
        await expectCard("100", "0:02", "Last session · 120 BPM");

        await page.route("**/assets/drums/kick.wav", route => route.fulfill({ status: 404, body: "Missing sample" }));
        await start();
        await page.waitForFunction(() => document.querySelector("#status").textContent.startsWith("Could not start"));
        await expectCard("100", "0:02", "Last session · 120 BPM");
        await page.unroute("**/assets/drums/kick.wav");

        await page.locator("#practice-panel > summary").click();
        await page.locator("#count-in").check();
        await start();
        await page.waitForFunction(() => document.querySelector("#status").textContent.startsWith("Count-in"));
        await expectCard("—", "0:00", "Session");
        await start();
        await stopped(page);
        await page.reload();
        await waitForLesson(page, first);
        await expectCard("100", "0:02", "Last session · 120 BPM");

        await page.locator("#practice-panel > summary").click();
        await page.locator("#count-in").uncheck();
        await setBpm(page, 80);
        await observePlayback(page);
        await start();
        await observeClock();
        await scoreHit(40);
        await scored();
        await start();
        await page.reload();
        await waitForLesson(page, first);
        await expectCard("73", "0:03", "Last session · 80 BPM");
        await choose(second);
        await expectCard("61", "0:02", "Last session · 120 BPM");
        assert.deepEqual(errors, []);
        console.log("PASS last session per lesson, live timer, reload, failed Start, empty restart and replacement: " + new URL(url).pathname);
    } finally { await context.close(); }
}

export async function stabilityFlow(browser, url) {
    const context = await browser.newContext({ viewport: { width: 1680, height: 1000 } });
    await mockMidi(context, { ports: ["kit"] });
    await mockFixtureLessons(context);
    await exposeHistoryReader(context);
    try {
        const page = await context.newPage();
        const errors = [];
        page.on("pageerror", error => errors.push(error.message));
        await page.goto(url);
        await ready(page);
        const lesson = "jazz-paradiddles-02-13-four-limb-swing-paradiddle";
        await selectLesson(page, lesson);
        await waitForLesson(page, lesson);
        await setBpm(page, 300);
        await page.locator("#practice-panel > summary").click();
        await page.locator("#count-in").uncheck();
        await page.locator("#practice-panel > summary").click();
        const panel = page.locator("#analytics");
        const stability = panel.locator(".analytics-stability output");
        const pad = instrument => panel.locator(`[data-instrument="${instrument}"] .analytics-pad-stability`);
        assert.equal(await stability.textContent(), "—");
        assert.match(await panel.locator(".analytics-stability > span").first().getAttribute("title"), /Waiting for comparable MIDI strokes/);
        await observePlayback(page);
        await page.locator("#start-stop").click();
        await playing(page);
        await page.waitForFunction(() => window.smoke.audio.context.getOutputTimestamp().performanceTime > 0);
        await page.evaluate(() => {
            for (let loop = 0; loop < 3; loop++) {
                for (const [index, tick] of [0, 64, 96, 160, 192, 256, 288, 352].entries()) {
                    if (loop || index < 4) window.midiTest.sendData("kit", [0x99, 38, index % 2 ? 80 : 65], window.smoke.stamp(loop * 4 + tick / 96));
                }
                for (let beat = 0; beat < 4; beat++) {
                    window.midiTest.sendData("kit", [0x99, 36, 32], window.smoke.stamp(loop * 4 + beat));
                }
                for (const beat of [1, 3]) {
                    window.midiTest.sendData("kit", [0x99, 44, 80], window.smoke.stamp(loop * 4 + beat));
                }
            }
        });
        await page.waitForFunction(() => document.querySelector("#analytics").dataset.completedBars === "1");
        assert.equal(await stability.textContent(), "—");
        await page.waitForFunction(() => document.querySelector(".analytics-stability output").textContent === "55");
        assert.equal(await pad("snare").textContent(), "46");
        assert.equal(await pad("kick").textContent(), "100");
        assert.equal(await pad("hi_hat_pedal").textContent(), "—");
        await page.waitForFunction(() => document.querySelector(".analytics-stability output").textContent === "62");
        assert.equal(await stability.textContent(), "62");
        await page.locator("#start-stop").click();
        await stopped(page);
        const history = (await readBackendSessions(page, 1)).at(-1);
        assert.equal(history.stability.evaluationCount, 18);
        assert.equal(history.stability.pads.kick.evaluationCount, 5);
        assert.equal(history.scoringVersion, 4);
        if (new URL(url).pathname === "/") {
            await page.locator(".practice-body").screenshot({ path: "/tmp/rhythm-stability-desktop.png" });
        }
        await page.setViewportSize({ width: 390, height: 844 });
        assert.equal(await panel.evaluate(node => node.scrollWidth <= node.clientWidth), true);
        if (new URL(url).pathname === "/") {
            await panel.screenshot({ path: "/tmp/rhythm-stability-mobile.png" });
        }
        await page.reload();
        await waitForLesson(page, lesson);
        assert.equal(await stability.textContent(), "62");
        assert.equal(await pad("snare").textContent(), "46");
        assert.equal(await pad("kick").textContent(), "100");
        await observePlayback(page);
        await page.locator("#start-stop").click();
        await playing(page);
        await page.waitForFunction(() => window.smoke.audio.context.getOutputTimestamp().performanceTime > 0);
        await page.evaluate(() => {
            for (const tick of [0, 64, 96, 160, 192, 256, 288, 352]) {
                window.midiTest.sendData("kit", [0x99, 38, 70], window.smoke.stamp(tick / 96));
            }
        });
        await page.waitForFunction(() => document.querySelector(".analytics-stability output").textContent === "100");
        await page.waitForFunction(() => Number(document.querySelector("#analytics").dataset.completedBars) >= 5);
        assert.equal(await stability.textContent(), "—");
        assert.match(await pad("snare").getAttribute("title"), /No recent MIDI evaluations/);
        assert.match(await pad("kick").getAttribute("title"), /Waiting for comparable MIDI strokes/);
        await selectLesson(page, "jazz-paradiddle-01");
        await waitForLesson(page, "jazz-paradiddle-01");
        assert.equal(await panel.locator('.analytics-pad-header [title="Dynamic Stability"]').count(), 0);
        assert.equal(await stability.textContent(), "—");
        assert.deepEqual(errors, []);
        assert.equal(await page.locator("#base-slider").inputValue(), "60");
        await selectLesson(page, "empty-tracks");
        await waitForLesson(page, "empty-tracks");
        assert.equal(await page.locator("#lesson-panel").isVisible(), false);
        await selectLesson(page, "basic-06-moving-accents");
        await waitForLesson(page, "basic-06-moving-accents");
        const slider = page.locator("#base-slider");
        assert.equal(await slider.isVisible(), false);
        await page.locator("#lesson-panel > summary").click();
        assert.equal(await slider.isVisible(), true);
        assert.equal(await slider.inputValue(), "60");
        await slider.fill("40");
        assert.equal(await page.locator("#base-targets").textContent(), "Normal 36–44 · Accent ≥ 56");
        assert.equal(await panel.locator(".pad-velocity-mark").count(), 2);
        await page.locator("#practice-panel > summary").click();
        await page.locator(".dynamics-settings > summary").click();
        const tolerance = page.locator("#velocity-tolerance");
        assert.equal(await tolerance.inputValue(), "10");
        await tolerance.fill("15");
        await page.locator("#accent-percent").fill("110");
        assert.match(await page.locator("#accent-percent").evaluate(node => node.validationMessage), /normal range/);
        await page.locator("#accent-percent").fill("150");
        assert.equal(await page.locator("#base-targets").textContent(), "Normal 34–46 · Accent ≥ 60");
        await page.locator("#practice-panel > summary").click();
        await selectLesson(page, "basic-01-singles");
        await waitForLesson(page, "basic-01-singles");
        assert.equal(await slider.inputValue(), "60");
        await page.locator("#base-slider").fill("32");
        await setBpm(page, 180);
        await page.reload();
        await waitForLesson(page, "basic-01-singles");
        assert.equal(await slider.inputValue(), "32");
        assert.equal(await tolerance.inputValue(), "15");
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
        const meter = panel.locator('[data-instrument="snare"] .pad-velocity');
        const positions = await meter.evaluate(element => {
            const send = velocity => window.midiTest.sendData("kit", [0x99, 38, velocity]);
            for (const velocity of [2, 1, 32, 62]) send(velocity);
            const edge = element.lastElementChild;
            send(127);
            const dots = [...element.querySelectorAll(".pad-velocity-dot")];
            const zone = element.querySelector('[data-threshold="baseVelocity"]');
            return {
                left: dots.map(dot => getComputedStyle(dot).left).map(value =>
                    Math.round(100 * parseFloat(value) / element.clientWidth)),
                zone: [zone.style.left, Math.round(100 * zone.offsetWidth / element.clientWidth)],
                pulse: getComputedStyle(dots.at(-1), "::before").animationName,
                replaced: !edge.isConnected,
            };
        });
        assert.deepEqual(positions, { left: [0, 50, 100], zone: ["50%", 13], pulse: "velocity-pulse", replaced: true });
        await meter.locator(".pad-velocity-dot").first().waitFor({ state: "detached", timeout: 4000 });
        assert.match(await meter.getAttribute("aria-label"), /velocity 127/);
        await observePlayback(page);
        await page.locator("#start-stop").click();
        await playing(page);
        await page.waitForFunction(() => window.smoke.audio.context.getOutputTimestamp().performanceTime > 0);
        await page.evaluate(() => {
            for (let i = 0; i < 16; i++) window.midiTest.sendData("kit", [0x99, 38, 40], window.smoke.stamp(i / 4));
        });
        assert.match(await panel.locator(".pad-velocity").getAttribute("aria-label"), /above normal range/);
        await page.waitForFunction(() => document.querySelector(".analytics-dynamics output").textContent === "61");
        assert.equal(await stability.textContent(), "100");
        await page.locator("#lesson-panel > summary").click();
        await page.locator("#base-free").check();
        await stopped(page);
        assert.equal(await panel.locator(".pad-velocity-mark").count(), 0);
        const saved = (await readBackendSessions(page, 3)).at(-1);
        assert.equal(saved.assessment.dynamicsByInstrument.snare.baseVelocity, 32);
        assert.equal(saved.dynamics.normalWidth, 4);
        assert.equal(saved.terminationReason, "settings-change");
        assert.deepEqual(errors, []);
        console.log("PASS Stability warm-up, per-instrument scores, history and mobile layout: " + new URL(url).pathname);
    } finally { await context.close(); }
}
