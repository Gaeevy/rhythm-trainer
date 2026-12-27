import assert from "node:assert/strict";
import { mockFixtureLessons, mockMidi, prepareNotationPractice, selectLesson, setBpm, startPlayback, timedKey, waitForLesson } from "./helpers.mjs";

async function assertGrid(page) {
    const layout = await page.locator("#analytics").evaluate(panel => {
        const rows = [...panel.querySelectorAll(".analytics-pad")];
        const positions = row => [...row.children].map(cell => cell.getBoundingClientRect().left);
        const first = positions(rows[0]);
        const headline = panel.querySelector(".analytics-headline");
        const score = headline.querySelector(".analytics-total").getBoundingClientRect();
        const history = panel.querySelector(".analytics-history").getBoundingClientRect();
        const notation = document.querySelector(".practice-view").getBoundingClientRect();
        const fits = node => node.scrollWidth <= node.clientWidth;
        return {
            aligned: rows.every(row => positions(row).every((left, index) => left === first[index])),
            overflow: [panel, headline, ...panel.querySelectorAll(".analytics-secondary > div"),
                ...rows, ...rows.flatMap(row => [...row.children])]
                .filter(node => !fits(node))
                .map(node => [node.className, node.textContent, node.clientWidth, node.scrollWidth]),
            metersFit: [...panel.querySelectorAll(".analytics-pad-feedback")].every(feedback => {
                const row = feedback.querySelector(".analytics-pad").getBoundingClientRect();
                const element = feedback.querySelector(".pad-velocity");
                const meter = element.getBoundingClientRect();
                const pedal = element.classList.contains("pad-velocity--pedal");
                return meter.top > row.bottom && meter.left === row.left
                    && (pedal ? meter.width === meter.height : meter.width === row.width && meter.height === 8);
            }),
            headlineFits: !history.width || history.bottom <= score.top,
            notationFits: notation.top < panel.getBoundingClientRect().top || notation.width >= 870,
            railWidth: panel.querySelector("#live-mastery-bar").getBoundingClientRect().width,
            railBottom: panel.querySelector("#live-mastery-bar").getBoundingClientRect().bottom,
            panelBottom: panel.getBoundingClientRect().bottom,
            documentFits: document.documentElement.scrollWidth <= innerWidth,
        };
    });
    assert.equal(layout.aligned, true);
    assert.deepEqual(layout.overflow, []);
    assert.equal(layout.metersFit, true);
    assert.equal(layout.headlineFits, true);
    assert.equal(layout.notationFits, true);
    assert.equal(layout.railWidth, 8);
    assert.equal(layout.railBottom, layout.panelBottom);
    assert.equal(layout.documentFits, true);
}

async function playMidiBars(page, count) {
    await startPlayback(page);
    await page.evaluate(count => {
        const notes = { ride: 51, hi_hat_pedal: 44, snare: 38, kick: 36, tom_3: 43, tom_1: 48 };
        for (const [instrument, track] of window.smoke.assessment.tracks) {
            for (const { tick, dynamic } of track.notes) {
                if (tick >= 384 * count) continue;
                const velocity = dynamic === "accent" ? 92 : dynamic === "ghost" ? 27 : 71;
                window.midiTest.sendData("kit", [0x99, notes[instrument], velocity], window.smoke.stamp(tick / 96));
            }
        }
    }, count);
    await page.waitForFunction(count => Number(document.querySelector("#analytics").dataset.completedBars) >= count, count);
}

export async function compactPanelFlow(browser, url) {
    const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
    await mockFixtureLessons(context);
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
            await page.screenshot({ path: `/tmp/rhythm-panel-v2-${name}.png`, fullPage: true });
        };
        assert.equal(await panel.evaluate(node => node.getBoundingClientRect().width), 420);
        assert.equal(await panel.locator(".session-details").count(), 0);
        assert.equal(await panel.locator("#session-duration").isVisible(), true);
        assert.equal(await panel.locator(".lesson-progress, #mastery-progress, #live-mastery-remaining").count(), 0);
        assert.equal(await panel.locator(".analytics-pad-header").textContent(), "PadTimingDynStab");
        assert.equal(await row("hi_hat_pedal").locator(".pad-velocity-mark").count(), 0);
        assert.equal(await fill(snare), "");
        await assertGrid(page);

        const lessonPanel = panel.locator("#lesson-panel:last-child");
        assert.equal(await lessonPanel.evaluate(node => node.open), false);
        await lessonPanel.locator("summary").click();
        await page.locator("#base-free").check();
        // Update a specific pad's calibration through the normal controls.
        await page.locator("#practice-panel > summary").click();
        await page.locator(".dynamics-settings > summary").click();
        await page.locator("#dynamics-instrument").selectOption("snare");
        await page.locator("#ghost-max-velocity").fill("32");
        await page.locator("#accent-min-velocity").fill("85");
        await page.locator("#practice-panel > summary").click();
        assert.equal(await snare.locator(".pad-velocity-mark").count(), 0);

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
            const normal = state();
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
            const extraAfterNormal = state();
            send(38, 1, 160 / 96);
            return { accent, normal, closure, independent, extraAfterNormal, minimum: state(),
                flashed: snare.classList.contains("is-hit") };
        });
        assert.deepEqual(feedback, {
            accent: [`${100 * 84 / 127}%`, null], normal: [`${100 * 32 / 127}%`, null],
            closure: true, independent: [`${100 * 32 / 127}%`, null],
            extraAfterNormal: ["100%", null], minimum: [`${100 / 127}%`, null], flashed: true,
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
        await page.waitForFunction(() => Number(document.querySelector("#analytics").dataset.completedBars) >= 4);
        assert.ok(Number(await row("snare").locator(".analytics-pad-dynamics").textContent()) > 75);
        // The first bar includes velocity 1 before the steady normal strokes at 28.
        assert.equal(await row("snare").locator(".analytics-pad-stability").textContent(), "75");
        assert.equal(await row("hi_hat_pedal").locator(".analytics-pad-dynamics").textContent(), "—");
        await screenshot("two-instruments");
        await page.evaluate(() => window.midiTest.connect("kit", false));
        assert.equal(await fill(snare), "");
        await page.evaluate(() => window.midiTest.connect("kit", true));

        const sixPads = "jazz-paradiddles-06-13-eight-bar-musical-study";
        await selectLesson(page, sixPads);
        await waitForLesson(page, sixPads);
        assert.equal(await row("snare").locator(".pad-velocity").getAttribute("aria-label"), "Snare: No MIDI velocity");
        assert.equal(await panel.locator(".analytics-pad-feedback[data-instrument]").count(), 6);
        await setBpm(page, 300);
        await playMidiBars(page, 8);
        await assertGrid(page);
        await screenshot("six-instruments");
        await page.locator("#start-stop").click();
        await startPlayback(page);
        assert.equal(await fill(snare), "", "Starting clears held velocities");
        await page.evaluate(() => window.midiTest.sendData("kit", [0x99, 38, 110]));
        assert.equal(await fill(snare), `${100 * 110 / 127}%`);
        await page.getByRole("button", { name: "Disable Kick in notation", exact: true }).click();
        assert.equal(await fill(snare), "", "Changing enabled tracks clears held velocities");
        await page.getByRole("button", { name: "Enable Kick in notation", exact: true }).click();

        const complex = "jazz-paradiddles-04-13-feathering-the-bass-drum";
        await selectLesson(page, complex);
        await waitForLesson(page, complex);
        await setBpm(page, 300);
        await playMidiBars(page, 4);
        assert.equal(await panel.locator(".analytics-pad-header").textContent(), "PadTimingDynStab");
        assert.equal(await row("kick").locator(".analytics-pad-score").textContent(), "100");
        assert.equal(await meter("kick").locator(".pad-velocity-mark").getAttribute("data-threshold"), "ghostMaxVelocity");
        for (const [width, height, sidebarWidth] of [
            [1920, 1080, 420], [1600, 900, 352], [1440, 900, 340], [1280, 800, 340],
            [1279, 800, 1213], [800, 900, 766], [390, 844, 356], [320, 800, 286],
        ]) {
            await page.setViewportSize({ width, height });
            assert.equal(await panel.evaluate(node => node.getBoundingClientRect().width), sidebarWidth);
            assert.ok(await lessonPanel.evaluate(node =>
                Math.abs(node.getBoundingClientRect().bottom - node.parentElement.getBoundingClientRect().bottom) < 1));
            await assertGrid(page);
            assert.equal(await panel.locator(".analytics-pad-header").textContent(), "PadTimingDynStab");
            if (width === 1440) await screenshot("complex-1440");
            if (width === 390) await screenshot("mobile");
        }
        await selectLesson(page, "straight-exercise-01");
        await waitForLesson(page, "straight-exercise-01");
        await page.setViewportSize({ width: 320, height: 800 });
        assert.equal(await row("hi_hat_closed").locator(".analytics-pad-input > span").first().textContent(), "Hi-hat closed");
        await assertGrid(page);
        assert.deepEqual(errors, []);
        console.log("PASS compact panel alignment, calibrated velocity, hit identity, pedal and reset: " + new URL(url).pathname);
    } finally { await context.close(); }
}
