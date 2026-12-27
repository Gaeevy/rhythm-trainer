import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { BUNDLED_LESSONS } from "./server.mjs";
import { exposeHistoryReader, readBackendSessions } from "./history-data.mjs";
import { Assessment } from "../../src/assessment.js";
import { scorePractice } from "../../src/analytics.js";
import { summarizeSession } from "../../src/session-summary.js";
import { HISTORY_KEY, SessionEnd, parseHistory } from "../../src/session-history.js";
import { localDate, offsetDays } from "../../src/practice-progress.js";
import { mockMidi, observePlayback, playing, ready, selectLesson, setBpm, timedKey, waitForLesson } from "./helpers.mjs";

const FIRST_LESSON = "jazz-paradiddles-02-01-straight-eighths";
const SECOND_LESSON = "jazz-paradiddles-02-02-swing-eighths";

async function sample(entry, date, bpm, bars, id) {
    const lesson = JSON.parse(await readFile(new URL(`../../lessons/${entry.path}`, import.meta.url), "utf8"));
    const assessment = new Assessment(lesson, { origin: 0, bpm });
    for (const [instrument, track] of assessment.tracks) {
        for (let bar = 0; bar < bars; bar++) {
            for (const index of track.notes.keys()) {
                const { time } = assessment.expected(instrument, bar, index);
                assessment.recordHit({ instrument, audioTime: time, originalTimeStamp: time * 1000 });
            }
        }
    }
    const elapsedSeconds = bars * assessment.loopSeconds + 0.1;
    return summarizeSession(assessment, {
        id, entry, lesson, originAt: date, startedAt: date, endedAt: date + Math.round(elapsedSeconds * 1000),
        elapsedSeconds, completedBars: bars, liveReport: scorePractice(assessment, bars), terminationReason: SessionEnd.STOP,
    });
}

async function savedHistory(page, backend, count) {
    if (!backend) return page.evaluate(key => localStorage.getItem(key), HISTORY_KEY);
    const sessions = await readBackendSessions(page, count);
    return sessions.length ? JSON.stringify({ version: 1, sessions }) : null;
}

export async function practiceProgressFlow(browser, url, { backend = false } = {}) {
    const first = BUNDLED_LESSONS.find(entry => entry.id === FIRST_LESSON);
    const second = BUNDLED_LESSONS.find(entry => entry.id === SECOND_LESSON);
    const context = await browser.newContext({ viewport: { width: 1680, height: 1000 }, hasTouch: true, acceptDownloads: true });
    await mockMidi(context);
    if (backend) await exposeHistoryReader(context);
    try {
        const page = await context.newPage();
        const errors = [];
        page.on("pageerror", error => errors.push(error.message));
        await page.goto(url);
        await ready(page);
        await selectLesson(page, first.id);
        await waitForLesson(page, first.id);
        assert.equal(await page.locator("#daily-time").textContent(), "0 / 25 min");
        assert.equal(await page.locator("#daily-practice").evaluate(node => node.style.getPropertyValue("--goal-progress")), "0%");
        assert.equal(await page.locator("#mastered-bpm").textContent(), "— / 120 BPM");

        await page.locator("#practice-panel > summary").click();
        await page.locator("#count-in").uncheck();
        await page.locator("#practice-panel > summary").click();
        await setBpm(page, 120);
        await observePlayback(page);
        await page.locator("#start-stop").click();
        await playing(page);
        assert.equal(await page.locator("#open-report").isVisible(), false);
        await page.locator("#daily-practice").click();
        await page.locator("#practice-activity").waitFor();
        await page.keyboard.press("Tab");
        await page.keyboard.press("f");
        assert.equal(await page.locator("#start-stop").getAttribute("data-running"), "true");
        await page.keyboard.press("Escape");
        await page.locator("#practice-activity").waitFor({ state: "hidden" });
        await timedKey(page, "KeyF", 4);
        await page.waitForFunction(() => Number(document.querySelector("#analytics").dataset.completedBars) >= 2);
        await setBpm(page, 125);
        const firstExport = await savedHistory(page, backend, 1);
        const [played] = parseHistory(firstExport);
        assert.equal(played.terminationReason, SessionEnd.TEMPO);
        assert.equal(played.bpm, 120);
        assert.equal(played.counts.matched, 1);
        assert.equal(played.timingDetail.byTick.snare[0].count, 1);
        assert.equal(played.timingDetail.blocks[0].bars, played.completedBars);
        assert.equal(played.timingDetail.blocks[0].timing, played.sessionScores.timing);
        assert.ok(played.sessionScores.overall < 85);
        assert.equal(played.loggedDurationMs, 2000, "One hit bar out of two is logged");
        await page.locator("#open-report").click();
        assert.equal(await page.locator("#report-coordination").isVisible(), false);
        assert.equal(await page.locator("#report-scores strong").first().textContent(), String(Math.round(played.sessionScores.overall)));
        await page.keyboard.press("Escape");
        await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide")));
        assert.equal(await savedHistory(page, backend, 1), firstExport);
        assert.equal(await page.locator("#daily-time").textContent(), "<1 / 25 min");
        await page.reload();
        await waitForLesson(page, first.id);
        assert.equal(await page.locator("#lesson-practice-time").textContent(), "<1m");
        assert.equal(await page.locator("#bpm-level").textContent(), "125");
        assert.match(await page.locator("#session-duration-label").textContent(), /Last session · 120 BPM/);

        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const sessions = await Promise.all([
            sample(first, today.getTime(), 120, 599, "example-1"),
            sample(second, today.getTime(), 100, 125, "example-2"),
            sample(first, offsetDays(today, -1).getTime(), 125, 375, "example-3"),
        ]);
        async function importSessions(records, added) {
            await page.locator("#history-file").setInputFiles({
                name: "history.json", mimeType: "application/json",
                buffer: Buffer.from(JSON.stringify({ version: 1, sessions: records })),
            });
            await page.waitForFunction(added => document.querySelector("#history-status").textContent.startsWith(`Imported ${added} session`), added);
        }
        await page.locator("#practice-panel > summary").click();
        await page.locator(".history-settings > summary").click();
        await importSessions(sessions, 3);
        assert.equal(await page.locator("#daily-time").textContent(), "25 / 25 min");
        assert.equal(await page.locator("#daily-check").textContent(), "✓");
        await importSessions(sessions, 0);
        await importSessions([await sample(second, today.getTime() + 1800_000, 100, 175, "example-4")], 1);
        assert.equal(await page.locator("#daily-time").textContent(), "32 / 25 min");
        assert.equal(await page.locator("#mastered-bpm").textContent(), "125 / 120 BPM");
        assert.match(await page.locator("#selected-bpm-mastery").getAttribute("aria-label"), /Selected 125 BPM previously mastered/);

        const [download] = await Promise.all([page.waitForEvent("download"), page.locator("#history-export").click()]);
        assert.equal(parseHistory(await readFile(await download.path(), "utf8")).length, 5);
        const overnight = await sample(first, today.getTime() - 1000, 120, 1, "overnight");
        await importSessions([overnight], 1);
        await page.locator("#practice-panel > summary").click();
        if (new URL(url).pathname === "/") {
            await page.screenshot({ path: "/tmp/rhythm-practice-progress-main.png", fullPage: true });
        }
        await page.locator("#lesson").click();
        const folder = page.locator('[data-folder="Jazz Paradiddles"]');
        assert.equal(await folder.locator(".lesson-menu-progress").textContent(), "1/16");
        await folder.hover();
        const selected = page.locator(`[data-lesson-id="${first.id}"]`);
        assert.equal(await selected.getAttribute("aria-checked"), "true");
        assert.equal(await selected.locator(".lesson-menu-progress").textContent(), "✓ 125/120");
        if (new URL(url).pathname === "/") {
            await page.screenshot({ path: "/tmp/rhythm-practice-progress-dropdown.png" });
        }
        await page.keyboard.press("Escape");

        await page.locator("#daily-practice").click();
        const calendar = page.locator("#activity-calendar");
        assert.equal(await calendar.locator("button").count(), 90);
        const todayCell = calendar.locator('[aria-current="date"]');
        const exportLink = page.getByRole("link", { name: "Download practice details" });
        const readDailyExport = async date => {
            const [file] = await Promise.all([page.waitForEvent("download"), exportLink.click()]);
            assert.equal(file.suggestedFilename(), `rhythm-trainer-practice-${date}.json`);
            return parseHistory(await readFile(await file.path(), "utf8"));
        };
        assert.equal(await todayCell.getAttribute("aria-pressed"), "true");
        assert.deepEqual((await readDailyExport(localDate(today))).map(session => session.id).sort(),
            [played.id, "example-1", "example-2", "example-4", "overnight"].sort());
        assert.equal(await todayCell.getAttribute("data-level"), "3");
        assert.equal(await page.locator("#activity-week").textContent(), "44 min");
        const yesterday = calendar.locator(`[data-date="${localDate(offsetDays(today, -1))}"]`);
        const empty = calendar.locator(`[data-date="${localDate(offsetDays(today, -2))}"]`);
        await empty.hover();
        assert.equal(await page.locator("#activity-detail").textContent(), "No logged practice");
        await empty.tap();
        assert.equal(await exportLink.isVisible(), false);
        await todayCell.focus();
        await page.keyboard.press("ArrowUp");
        assert.equal(await yesterday.evaluate(node => document.activeElement === node), true);
        assert.match(await page.locator("#activity-detail").textContent(), /12 min practiced/);
        await yesterday.tap();
        const previousDayExport = await readDailyExport(localDate(offsetDays(today, -1)));
        assert.deepEqual(previousDayExport, [sessions[2], overnight]);
        await todayCell.tap();
        assert.equal(await page.locator("#activity-lessons li").count(), 2);
        if (new URL(url).pathname === "/") {
            await page.screenshot({ path: "/tmp/rhythm-practice-progress-activity.png" });
        }
        await page.locator(".wordmark").click();
        await page.locator("#practice-activity").waitFor({ state: "hidden" });
        assert.equal(await page.locator("#lesson").getAttribute("data-loaded-id"), first.id);
        assert.equal(await page.locator("#bpm-level").textContent(), "125");

        await page.setViewportSize({ width: 320, height: 780 });
        await page.locator("#daily-practice").tap();
        await page.locator("#practice-activity").waitFor();
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
        assert.equal(await page.locator(".activity-scroll").evaluate(node => node.scrollWidth > node.clientWidth), true);
        await yesterday.tap();
        assert.equal(await yesterday.getAttribute("aria-pressed"), "true");
        if (new URL(url).pathname === "/") {
            await page.screenshot({ path: "/tmp/rhythm-practice-progress-mobile.png" });
        }
        await page.keyboard.press("Escape");

        await page.locator("#practice-panel > summary").click();
        await importSessions(previousDayExport, 0);
        if (backend) {
            assert.equal(await page.locator("#history-clear").isVisible(), false);
            assert.equal(await page.locator("#daily-time").textContent(), "32 / 25 min");
        } else {
            page.once("dialog", dialog => dialog.dismiss());
            await page.locator("#history-clear").click();
            assert.equal(await page.locator("#daily-time").textContent(), "32 / 25 min");
            page.once("dialog", dialog => dialog.accept());
            await page.locator("#history-clear").click();
            assert.equal(await page.locator("#daily-time").textContent(), "0 / 25 min");
        }
        assert.equal(await page.locator("#bpm-level").textContent(), "125");
        assert.match(await page.locator("#session-duration-label").textContent(), /Last session · 120 BPM/);

        const twoPads = BUNDLED_LESSONS.find(entry => entry.id === "jazz-paradiddles-02-10-downbeat-accents-with-hi-hat");
        const past = offsetDays(today, -3).getTime();
        await importSessions([await sample(twoPads, past, 65, 1170, "long-practice")], 1);
        await selectLesson(page, twoPads.id);
        await waitForLesson(page, twoPads.id);
        assert.equal(await page.locator("#mastered-bpm").textContent(), "65 / 100 BPM");
        assert.equal(await page.locator("#lesson-practice-time").textContent(), "1h 12m");
        assert.equal(await page.locator("#selected-bpm-mastery").isVisible(), true);
        await setBpm(page, 100);
        assert.equal(await page.locator("#selected-bpm-mastery").isVisible(), false);
        await importSessions([await sample(twoPads, past, 300, 160, "high-bpm")], 1);
        await setBpm(page, 300);
        await page.setViewportSize({ width: 320, height: 780 });
        assert.equal(await page.locator("#mastered-bpm").textContent(), "300 / 100 BPM");
        assert.equal(await page.locator("#selected-bpm-mastery").isVisible(), true);
        assert.equal(await page.locator("#analytics").evaluate(node => node.scrollWidth <= node.clientWidth), true);
        await page.locator("#open-report").click();
        assert.equal(await page.locator("#report-beats tr").count(), 3);
        assert.equal(await page.locator("#report-metric").inputValue(), "consistency");
        assert.equal(await page.locator("#report-history button").count(), 2);
        await page.locator("#report-history button").first().click();
        assert.match(await page.locator("#report-attempt option:checked").textContent(), /65 BPM/);
        await page.locator("#report-metric").selectOption("overall");
        assert.equal(await page.locator("#session-report").evaluate(node => node.scrollWidth <= node.clientWidth), true);
        await page.getByRole("button", { name: "Close report" }).click();
        await observePlayback(page);
        await page.locator("#free-play").check();
        await setBpm(page, 100);
        await page.locator("#start-stop").click();
        await page.waitForFunction(() => window.smoke.scheduled.length >= 2);
        await page.locator("#metronome-mute").click();
        await page.evaluate(() => {
            Object.defineProperty(document, "hidden", { configurable: true, value: true });
            document.dispatchEvent(new Event("visibilitychange"));
            delete document.hidden;
            document.dispatchEvent(new Event("visibilitychange"));
        });
        assert.equal(await page.locator("#start-stop").getAttribute("data-running"), "true");
        await page.waitForFunction(() => document.getElementById("free-time").textContent !== "0:00");
        await page.locator("#start-stop").click();
        assert.ok(await page.evaluate(() => window.smoke.scheduled.every(([name]) => name === "metronome")));
        await page.locator("#daily-practice").click();
        await page.locator("#activity-lessons").getByText("Free play", { exact: false }).first().waitFor();
        const free = (await readDailyExport(localDate(today))).find(session => session.lessonId === "free-play");
        assert.ok(free.loggedDurationMs >= 1000);
        assert.equal(free.bpm, 100);
        if (backend) {
            await page.waitForFunction(() => document.querySelector("#history-status").textContent === "Practice history synced.");
        }
        await page.keyboard.press("Escape");
        await page.locator("#free-play").uncheck();
        assert.equal(await page.locator("#bpm-level").textContent(), "300");
        assert.deepEqual(errors, []);
        console.log("PASS Practice Progress, recording, backup, calendar, keyboard and touch: " + new URL(url).pathname);
    } finally { await context.close(); }
}

export async function liveMasteryFlow(browser, url, { backend = false } = {}) {
    const first = BUNDLED_LESSONS.find(entry => entry.id === FIRST_LESSON);
    const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
    await mockMidi(context, { ports: ["kit"] });
    if (backend) await exposeHistoryReader(context);
    try {
        const page = await context.newPage();
        const errors = [];
        page.on("pageerror", error => errors.push(error.message));
        await page.goto(url);
        await ready(page);
        await selectLesson(page, first.id);
        await waitForLesson(page, first.id);
        await page.locator("#lesson-panel > summary").click();
        await page.locator("#base-free").check();
        await setBpm(page, 120);
        const meter = page.locator("#live-mastery");
        const bar = page.locator("#live-mastery-bar");
        const progress = () => bar.evaluate(node => node.value);
        const saved = count => savedHistory(page, backend, count);
        const screenshot = async name => {
            if (new URL(url).pathname === "/") {
                await page.screenshot({ path: `/tmp/rhythm-panel-v2-${name}.png`, fullPage: true });
            }
        };
        assert.deepEqual(await bar.evaluate(node => [getComputedStyle(node).writingMode, getComputedStyle(node).direction]),
            ["vertical-lr", "rtl"]);

        const startAtCountIn = async () => {
            await observePlayback(page);
            await page.locator("#start-stop").click();
            await page.waitForFunction(() => window.smoke.assessment && document.querySelector("#status").textContent.startsWith("Count-in"));
            // Step the assessment's output-clock anchor while keeping the
            // native audio context, transport and animation running.
            await page.evaluate(() => {
                const { audio: { context }, assessment } = window.smoke;
                window.smoke.elapsed = -0.5;
                context.getOutputTimestamp = () => ({
                    performanceTime: window.smoke.inputAnchor ?? performance.now(),
                    contextTime: assessment.origin + window.smoke.elapsed,
                });
            });
        };
        const complete = async (count, played = [], errorMs = 0) => {
            await page.evaluate(({ count, played, errorMs }) => {
                window.smoke.inputAnchor = performance.now();
                for (const index of played) {
                    for (let beat = 0; beat < 4; beat += 0.5) {
                        window.midiTest.sendData("kit", [0x99, 38, 90], window.smoke.stamp(index * 4 + beat, errorMs));
                    }
                }
                window.smoke.inputAnchor = null;
                window.smoke.elapsed = count * 2 + 0.05;
            }, { count, played, errorMs });
            await page.waitForFunction(count => Number(document.querySelector("#analytics").dataset.completedBars) === count, count);
        };
        // Eight constant-velocity hits already earn Stability 100 in one bar.
        const errorForScore = score => 50 * Math.sqrt(-2 * Math.log((score - 10) / 90));
        await startAtCountIn();
        assert.equal(await progress(), 0);
        assert.equal(await meter.getAttribute("data-state"), "waiting");
        await complete(16, Array.from({ length: 16 }, (_, index) => index));
        assert.equal(await progress(), 32);
        assert.match(await bar.getAttribute("aria-valuetext"), /32 \/ 120 seconds · Score ≥ 85/);
        assert.equal(await meter.getAttribute("data-state"), "building");
        assert.equal(await page.locator(".analytics-total output").textContent(), "100");
        await screenshot("single-pad-partial-mastery");
        await complete(17);
        assert.ok(Number(await page.locator(".analytics-total output").textContent()) >= 85);
        assert.equal(await progress(), 26);
        assert.equal(await meter.getAttribute("data-state"), "losing");
        assert.equal(await page.locator("#mastered-bpm").textContent(), "— / 120 BPM");

        await complete(64, Array.from({ length: 47 }, (_, index) => index + 17));
        assert.equal(await progress(), 120);
        assert.equal(await meter.getAttribute("data-state"), "achieved");
        assert.equal(await page.locator("#live-mastery-status").textContent(), "120 BPM mastered this session · New record");
        assert.equal(await page.locator("#mastered-bpm").textContent(), "— / 120 BPM");
        assert.match(await page.locator("#selected-bpm-mastery").getAttribute("aria-label"), /Selected 120 BPM mastered this session/);
        assert.equal(await page.locator(`[data-lesson-id="${first.id}"]`).getAttribute("data-mastered"), "true");
        assert.equal(await page.locator("#lesson-practice-time").textContent(), "0m");
        assert.equal(await saved(), null);
        await screenshot("mastery-achieved");
        await complete(100);
        assert.ok(Number(await page.locator(".analytics-total output").textContent()) < 85);
        assert.equal(await progress(), 120);
        assert.equal(await page.locator("#start-stop").getAttribute("data-running"), "true");
        await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide")));
        const exported = await saved(1);
        const [achieved] = parseHistory(exported);
        assert.equal(achieved.terminationReason, SessionEnd.EXIT);
        assert.equal(achieved.mastery.achieved, true);
        assert.equal(achieved.mastery.finalProgressSeconds, 120);
        assert.ok(achieved.sessionScores.overall < 85);
        await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide")));
        assert.equal(await saved(1), exported);

        await page.reload();
        await waitForLesson(page, first.id);
        assert.match(await page.locator("#selected-bpm-mastery").getAttribute("aria-label"), /Selected 120 BPM previously mastered/);
        assert.equal(await page.locator("#selected-bpm-mastery").isVisible(), true);
        assert.equal(await progress(), 0);
        await page.locator('#notation-instruments [data-instrument="snare"]').click();
        assert.equal(await meter.getAttribute("data-state"), "ineligible");
        assert.equal(await bar.getAttribute("aria-valuetext"), "Enable all lesson instruments to track mastery.");
        await page.locator('#notation-instruments [data-instrument="snare"]').click();
        await page.setViewportSize({ width: 320, height: 780 });
        assert.equal(await bar.evaluate(node => getComputedStyle(node).writingMode), "vertical-lr");
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
        await startAtCountIn();
        await complete(1, [0], errorForScore(84.95));
        assert.equal(await page.locator(".analytics-total output").textContent(), "84.9");
        assert.equal(await meter.getAttribute("data-state"), "losing");
        assert.equal(await progress(), 0);
        assert.match(await page.locator("#selected-bpm-mastery").getAttribute("aria-label"), /Selected 120 BPM previously mastered/);
        assert.equal(await page.locator("#selected-bpm-mastery").isVisible(), true);
        await setBpm(page, 125);
        assert.equal(await page.locator("#selected-bpm-mastery").isVisible(), false);
        assert.equal(await page.locator("#live-mastery-status").textContent(), "");
        const [, repeat] = parseHistory(await saved(2));
        assert.equal(repeat.terminationReason, SessionEnd.TEMPO);
        assert.equal(repeat.mastery.achieved, false);

        await setBpm(page, 120);
        await startAtCountIn();
        await complete(1);
        assert.equal(await page.locator(".analytics-total output").textContent(), "0");
        await complete(1, [0], errorForScore(85.05));
        await page.waitForFunction(() => document.querySelector(".analytics-total output").textContent === "85");
        assert.equal(await page.locator("#analytics").evaluate(node => node.scrollWidth <= node.clientWidth), true);
        assert.deepEqual(errors, []);
        console.log("PASS Live Mastery Meter, live target, page-exit persistence, restart and responsive display: " + new URL(url).pathname);
    } finally { await context.close(); }
}

export async function swingGeneratorFlow(browser, url, { backend = false } = {}) {
    const context = await browser.newContext();
    await mockMidi(context);
    if (backend) await exposeHistoryReader(context);
    try {
        const page = await context.newPage();
        await page.goto(url);
        await ready(page);
        await page.locator("#lesson").click();
        await page.locator('[data-folder="Swing"]').click();
        await page.locator('[data-lesson-id="swing-generator"]').click();
        await waitForLesson(page, "swing-generator");
        assert.equal(await page.locator("#base-slider").inputValue(), "60");
        await page.locator("#snareHits").selectOption("0");
        assert.equal(await page.locator("#lesson-panel").isVisible(), false);
        await page.locator("#snareHits").selectOption("3");
        await page.locator("#kickHits").selectOption("1");
        await page.locator("#changeEveryBars").selectOption("4");
        await setBpm(page, 240);
        await page.reload();
        await waitForLesson(page, "swing-generator");
        assert.deepEqual(await page.locator("#swing-generator select").evaluateAll(nodes => nodes.map(n => n.value)), ["3", "1", "4"]);
        await page.locator("#notation-sheet svg").first().waitFor();
        await observePlayback(page);
        for (let i = 0; i < 2; i++) {
            await page.locator("#start-stop").click();
            await playing(page);
            await timedKey(page, "KeyK", 0);
            await page.waitForFunction(() => Number(document.querySelector("#analytics").dataset.completedBars) >= 1);
            if (i === 0) await page.locator("#start-stop").click();
            else await page.locator("#kickHits").selectOption("0");
        }
        const [first, second] = parseHistory(await savedHistory(page, backend, 2));
        assert.equal(first.lessonId, "swing-generator-s3-k1-b4");
        assert.equal(second.lessonId, first.lessonId);
        assert.notEqual(first.generator.seed, second.generator.seed);
        assert.equal(second.instruments.kick.counts.expected, second.completedBars);
        assert.equal(await page.locator("#lesson-practice-time").textContent(), "0m");
        await page.locator("#kickHits").selectOption("1");
        assert.equal(await page.locator("#lesson-practice-time").textContent(), "<1m");
        await selectLesson(page, "swing-ride");
        await waitForLesson(page, "swing-ride");
        assert.equal(await page.locator("#swing-generator").isVisible(), false);
        console.log("PASS Swing Generator settings, notation, random restarts and progress by combination");
    } finally { await context.close(); }
}
