import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { BUNDLED_LESSONS } from "../../generated/lesson-catalog.js";
import { Assessment } from "../../src/assessment.js";
import { scorePractice } from "../../src/analytics.js";
import { summarizeSession } from "../../src/session-summary.js";
import { HISTORY_KEY, SessionEnd, parseHistory } from "../../src/session-history.js";
import { localDate, offsetDays } from "../../src/practice-progress.js";
import { mockMidi, observePlayback, playing, ready, selectLesson, setBpm, timedKey, waitForLesson } from "./helpers.mjs";

const first = BUNDLED_LESSONS.find(entry => entry.id === "jazz-paradiddles-02-01-straight-eighths");
const second = BUNDLED_LESSONS.find(entry => entry.id === "jazz-paradiddles-02-02-swing-eighths");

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

export async function practiceProgressFlow(browser, url) {
    const context = await browser.newContext({ viewport: { width: 1680, height: 1000 }, hasTouch: true, acceptDownloads: true });
    await mockMidi(context);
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
        const firstExport = await page.evaluate(key => localStorage.getItem(key), HISTORY_KEY);
        const [played] = parseHistory(firstExport);
        assert.equal(played.terminationReason, SessionEnd.TEMPO);
        assert.equal(played.bpm, 120);
        assert.equal(played.counts.matched, 1);
        assert.ok(played.sessionScores.overall < 85);
        assert.equal(played.loggedDurationMs, 2000, "One hit bar out of two is logged");
        await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide")));
        assert.equal(await page.evaluate(key => localStorage.getItem(key), HISTORY_KEY), firstExport);
        assert.equal(await page.locator("#daily-time").textContent(), "<1 / 25 min");
        await page.reload();
        await waitForLesson(page, first.id);
        assert.equal(await page.locator("#lesson-practice-time").textContent(), "<1 min");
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
        assert.equal(await page.locator("#mastered-bpm").textContent(), "125 / 120 BPM ✓");

        const [download] = await Promise.all([page.waitForEvent("download"), page.locator("#history-export").click()]);
        assert.equal(parseHistory(await readFile(await download.path(), "utf8")).length, 5);
        await page.locator("#practice-panel > summary").click();
        if (new URL(url).pathname === "/") {
            await page.screenshot({ path: "/tmp/rhythm-practice-progress-main.png", fullPage: true });
        }
        await page.locator("#lesson").click();
        const folder = page.locator('[data-folder="Jazz Paradiddles"]');
        assert.equal(await folder.locator(".lesson-menu-progress").textContent(), "1/80");
        await folder.hover();
        const stage = page.locator('[data-folder="Jazz Paradiddles/02 - Swing Paradiddles"]');
        await stage.hover();
        assert.equal(await stage.locator(".lesson-menu-progress").textContent(), "1/16");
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
        assert.equal(await todayCell.getAttribute("data-level"), "3");
        assert.equal(await page.locator("#activity-week").textContent(), "44 min");
        const yesterday = calendar.locator(`[data-date="${localDate(offsetDays(today, -1))}"]`);
        const empty = calendar.locator(`[data-date="${localDate(offsetDays(today, -2))}"]`);
        await empty.hover();
        assert.equal(await page.locator("#activity-detail").textContent(), "No logged practice");
        await todayCell.focus();
        await page.keyboard.press("ArrowUp");
        assert.equal(await yesterday.evaluate(node => document.activeElement === node), true);
        assert.match(await page.locator("#activity-detail").textContent(), /12 min practiced/);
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
        page.once("dialog", dialog => dialog.dismiss());
        await page.locator("#history-clear").click();
        assert.equal(await page.locator("#daily-time").textContent(), "32 / 25 min");
        page.once("dialog", dialog => dialog.accept());
        await page.locator("#history-clear").click();
        assert.equal(await page.locator("#daily-time").textContent(), "0 / 25 min");
        assert.equal(await page.locator("#bpm-level").textContent(), "125");
        assert.match(await page.locator("#session-duration-label").textContent(), /Last session · 120 BPM/);
        assert.deepEqual(errors, []);
        console.log("PASS Practice Progress, recording, backup, calendar, keyboard and touch: " + new URL(url).pathname);
    } finally { await context.close(); }
}
