import assert from "node:assert/strict";
import { mockMidi, prepareNotationPractice, selectLesson, setBpm, startPlayback, timedKey, waitForLesson } from "./helpers.mjs";

async function assertGrid(page) {
    const layout = await page.locator("#analytics").evaluate(panel => {
        const rows = [...panel.querySelectorAll(".analytics-pad")];
        const positions = row => [...row.children].map(cell => cell.getBoundingClientRect().left);
        const first = positions(rows[0]);
        return {
            aligned: rows.every(row => positions(row).every((left, index) => left === first[index])),
            overflow: [panel, ...rows, ...rows.flatMap(row => [...row.children])]
                .filter(node => node.scrollWidth > node.clientWidth)
                .map(node => [node.className, node.textContent, node.clientWidth, node.scrollWidth]),
            railWidth: panel.querySelector("#live-mastery-bar").getBoundingClientRect().width,
            railBottom: panel.querySelector("#live-mastery-bar").getBoundingClientRect().bottom,
            panelBottom: panel.getBoundingClientRect().bottom,
            documentFits: document.documentElement.scrollWidth <= innerWidth,
        };
    });
    assert.equal(layout.aligned, true);
    assert.deepEqual(layout.overflow, []);
    assert.equal(layout.railWidth, 8);
    assert.equal(layout.railBottom, layout.panelBottom);
    assert.equal(layout.documentFits, true);
}

export async function compactPanelFlow(browser, url) {
    const context = await browser.newContext({ viewport: { width: 1680, height: 1000 } });
    await mockMidi(context, { ports: ["kit"] });
    try {
        const page = await context.newPage();
        const errors = [];
        page.on("pageerror", error => errors.push(error.message));
        await page.goto(url);
        const lesson = "jazz-paradiddles-02-10-downbeat-accents-with-hi-hat";
        await prepareNotationPractice(page, lesson, { bpm: 300 });
        const panel = page.locator(".practice-analytics");
        const row = instrument => panel.locator(`[data-instrument="${instrument}"]`);
        const meter = instrument => row(instrument).locator(".pad-velocity");
        const snare = meter("snare");
        const fill = node => node.evaluate(element => element.style.getPropertyValue("--velocity"));
        const screenshot = async name => {
            if (new URL(url).pathname !== "/") return;
            const clip = await panel.evaluate(node => {
                const { left, top, width } = node.getBoundingClientRect();
                const bottom = node.querySelector(".session-details").getBoundingClientRect().bottom;
                return { x: left + scrollX, y: top + scrollY, width, height: bottom - top };
            });
            await page.screenshot({ path: `/tmp/rhythm-compact-${name}.png`, fullPage: true, clip });
        };
        assert.equal(await panel.evaluate(node => node.getBoundingClientRect().width), 300);
        assert.equal(await panel.locator(".session-details").getAttribute("open"), null);
        assert.equal(await panel.locator("#session-duration").isVisible(), false);
        assert.equal(await panel.locator(".lesson-progress, #mastery-progress, #live-mastery-remaining").count(), 0);
        assert.equal(await panel.locator(".analytics-pad-header").textContent(), "PadTimingDynStab");
        assert.equal(await row("hi_hat_pedal").locator(".pad-velocity-mark").count(), 0);
        assert.equal(await fill(snare), "");
        await assertGrid(page);

        // Update a specific pad's calibration through the normal controls.
        await page.locator("#practice-panel > summary").click();
        await page.locator(".dynamics-settings > summary").click();
        await page.locator("#dynamics-instrument").selectOption("snare");
        await page.locator("#ghost-max-velocity").fill("32");
        await page.locator("#accent-min-velocity").fill("85");
        await page.locator("#practice-panel > summary").click();
        const markers = await snare.locator(".pad-velocity-mark").evaluateAll(nodes => nodes.map(node => parseFloat(node.style.left)));
        assert.ok(markers.every((value, index) => Math.abs(value - 100 * [32, 85][index] / 127) < 0.0001));

        await startPlayback(page);
        await timedKey(page, "KeyF", 2);
        assert.equal(await fill(snare), "", "Keyboard input has no MIDI velocity");

        const feedback = await page.evaluate(() => {
            const send = (note, velocity, beat) => window.midiTest.sendData("kit", [0x99, note, velocity], window.smoke.stamp(beat));
            const snare = document.querySelector('[data-instrument="snare"] .pad-velocity');
            const pedal = document.querySelector(".pad-velocity--pedal");
            const state = () => [snare.style.getPropertyValue("--velocity"), snare.dataset.target ?? null];
            send(38, 84, 0);
            const accent = state();
            send(38, 32, 64 / 96);
            const ghost = state();
            send(44, 127, 1);
            const closure = pedal.classList.contains("is-hit") && !pedal.style.getPropertyValue("--velocity");
            const independent = state();
            // Deliver a newer MIDI hit before the earlier assessment returns.
            const assessment = window.smoke.assessment, original = assessment.recordHit;
            assessment.recordHit = function (hit) {
                const result = original.call(this, hit);
                if (hit.velocity === 33) send(38, 127, 96 / 96);
                return result;
            };
            send(38, 33, 96 / 96);
            assessment.recordHit = original;
            const extraAfterGhost = state();
            send(38, 1, 160 / 96);
            return { accent, ghost, closure, independent, extraAfterGhost, minimum: state(),
                flashed: snare.classList.contains("is-hit") };
        });
        assert.deepEqual(feedback, {
            accent: [`${100 * 84 / 127}%`, "too_soft"], ghost: [`${100 * 32 / 127}%`, "on_target"],
            closure: true, independent: [`${100 * 32 / 127}%`, "on_target"],
            extraAfterGhost: ["100%", null], minimum: [`${100 / 127}%`, "on_target"], flashed: true,
        });
        await page.waitForFunction(() => !document.querySelector(".pad-velocity.is-hit"));
        assert.equal(await fill(snare), `${100 / 127}%`);
        assert.equal(await snare.textContent(), "");
        await page.evaluate(() => {
            for (let loop = 1; loop <= 3; loop++) {
                for (const tick of [0, 64, 96, 160, 192, 256, 288, 352]) {
                    const velocity = tick === 0 || tick === 192 ? 100 : 28;
                    window.midiTest.sendData("kit", [0x99, 38, velocity], window.smoke.stamp(loop * 4 + tick / 96));
                }
                for (const beat of [1, 3]) window.midiTest.sendData("kit", [0x99, 44, 90], window.smoke.stamp(loop * 4 + beat));
            }
        });
        await page.waitForFunction(() => Number(document.querySelector("#analytics").dataset.completedBars) >= 3);
        assert.ok(Number(await row("snare").locator(".analytics-pad-dynamics").textContent()) > 75);
        assert.ok(Number(await row("snare").locator(".analytics-pad-stability").textContent()) > 75);
        assert.equal(await row("hi_hat_pedal").locator(".analytics-pad-dynamics").textContent(), "—");
        await screenshot("two-instruments");
        await page.evaluate(() => window.midiTest.connect("kit", false));
        assert.equal(await fill(snare), "");
        await page.evaluate(() => window.midiTest.connect("kit", true));

        const complex = "jazz-paradiddles-06-13-eight-bar-musical-study";
        await selectLesson(page, complex);
        await waitForLesson(page, complex);
        assert.equal(await row("snare").locator(".pad-velocity").getAttribute("aria-label"), "Snare: No MIDI velocity");
        assert.equal(await panel.locator(".analytics-pad[data-instrument]").count(), 6);
        await setBpm(page, 300);
        await startPlayback(page);
        await page.evaluate(() => {
            const notes = { ride: 51, hi_hat_pedal: 44, snare: 38, kick: 36, tom_3: 43, tom_1: 48 };
            for (const [instrument, track] of window.smoke.assessment.tracks) {
                for (const { tick, dynamic } of track.notes) {
                    if (tick >= 384 * 4) continue;
                    const velocity = dynamic === "accent" ? 92 : dynamic === "ghost" ? 27 : 71;
                    window.midiTest.sendData("kit", [0x99, notes[instrument], velocity], window.smoke.stamp(tick / 96));
                }
            }
        });
        await page.waitForFunction(() => Number(document.querySelector("#analytics").dataset.completedBars) >= 4);
        await page.locator("#start-stop").click();
        await assertGrid(page);
        await screenshot("six-instruments");
        await page.setViewportSize({ width: 320, height: 800 });
        await assertGrid(page);
        await screenshot("narrow");
        await page.setViewportSize({ width: 1680, height: 1000 });
        await startPlayback(page);
        assert.equal(await fill(snare), "", "Starting clears held velocities");
        await page.evaluate(() => window.midiTest.sendData("kit", [0x99, 38, 110]));
        assert.equal(await fill(snare), `${100 * 110 / 127}%`);
        await page.getByRole("button", { name: "Disable Kick in notation", exact: true }).click();
        assert.equal(await fill(snare), "", "Changing enabled tracks clears held velocities");
        await selectLesson(page, "straight-exercise-01");
        await waitForLesson(page, "straight-exercise-01");
        await page.setViewportSize({ width: 320, height: 800 });
        assert.equal(await row("hi_hat_closed").locator(".analytics-pad-input > span").first().textContent(), "Hi-hat closed");
        await assertGrid(page);
        assert.deepEqual(errors, []);
        console.log("PASS compact panel alignment, calibrated velocity, hit identity, pedal and reset: " + new URL(url).pathname);
    } finally { await context.close(); }
}
