import assert from "node:assert/strict";
import { BUNDLED_LESSONS, releasePath } from "./server.mjs";
import { mockMidi, selectLesson, waitForLesson, setBpm, ready, playing, stopped, observePlayback } from "./helpers.mjs";

const adeleGroup = "Songs/Set Fire to the Rain";
const adeleLessons = ["set-fire-to-the-rain", "set-fire-to-the-rain-chorus"]
    .flatMap(id => ["-01", "-02", "-03", "-04", ""].map(suffix => id + suffix));
const californicationLessons = [
    "californication",
    "californication-verse-02",
    "californication-verse-03",
    "rhcp-californication-02-pre-chorus-02",
    "rhcp-californication-02-pre-chorus-03",
    "rhcp-californication-03-chorus-02",
    "rhcp-californication-03-chorus-03",
];
const lessonOrder = new Map([
    [adeleGroup, adeleLessons],
    ["Songs/Californication", californicationLessons],
]);

export async function catalogFlow(browser, url, { backend } = {}) {
    const context = await browser.newContext();
    await mockMidi(context);
    try {
        const page = await context.newPage();
        const errors = [];
        page.on("pageerror", error => errors.push(error.message));
        page.on("response", response => { if (response.status() >= 400) errors.push(`${response.status()}: ${response.url()}`); });
        await page.goto(url);
        await ready(page);
        assert.deepEqual(await page.locator("#lesson-menu > [data-folder]").evaluateAll(options => options.map(option => option.querySelector(".lesson-menu-title").textContent)),
            ["Basic Drills", "Jazz Paradiddles", "Songs", "Straight Exercises", "Swing"]);
        lessonOrder.set("Swing", ["swing-generator", ...BUNDLED_LESSONS.filter(entry => entry.group === "Swing").map(entry => entry.id)]);
        for (const { id, title, group } of BUNDLED_LESSONS) {
            await selectLesson(page, id);
            await waitForLesson(page, id);
            assert.equal(await page.locator(`[data-lesson-id="${id}"] .lesson-menu-title`).textContent(), title);
            assert.equal(await page.locator("#lesson").getAttribute("data-group"), group);
            assert.deepEqual(await page.locator(`#lesson-menu [role="menu"][data-group="${group}"] [data-lesson-id]`).evaluateAll(options => options.map(option => option.dataset.lessonId)),
                lessonOrder.get(group) ?? BUNDLED_LESSONS.filter(entry => entry.group === group).map(entry => entry.id));
        }
        assert.deepEqual(errors, []);
        await selectLesson(page, "swing-exercise-07");
        await waitForLesson(page, "swing-exercise-07");
        await page.locator("#notation-sheet svg").first().waitFor();
        const barline = page.locator("#notation-sheet .notation-barline").first();
        assert.equal(await barline.evaluate(line => getComputedStyle(line).strokeWidth), "1.8px");
        assert.equal(await barline.evaluate(line => getComputedStyle(line).stroke), "rgb(36, 40, 32)");
        assert.equal(await barline.evaluate(line => Number(line.getAttribute("y2")) - Number(line.getAttribute("y1"))), 40);
        if (new URL(url).pathname === "/") await page.screenshot({ path: "/tmp/rhythm-swing-exercise-07.png", fullPage: true });

        assert.equal(await page.locator("#notation-instruments button").count(), 3);
        await setBpm(page, 93);
        await page.reload();
        await waitForLesson(page, "swing-exercise-07");
        assert.equal(await page.locator("#bpm-level").textContent(), "93");
        assert.equal(await page.locator("#lesson").getAttribute("data-group"), "Swing");
        assert.equal(await page.locator('#lesson-menu [data-group="Swing"] [data-lesson-id]').count(), 16);
        await selectLesson(page, "swing-exercise-08");
        await waitForLesson(page, "swing-exercise-08");

        await page.locator("#notation-sheet svg").first().waitFor();
        if (new URL(url).pathname === "/") await page.screenshot({ path: "/tmp/rhythm-swing-exercise-08.png", fullPage: true });
        assert.deepEqual(errors, []);
        if (backend) {
            const api = new URL("/api/v1/lessons", url);
            const headers = { Origin: api.origin };
            const sample = await (await context.request.get(`${api}/basic-01-singles`)).json();
            const data = { ...sample, id: "refresh-test", title: "Refresh test", group: "Test fixtures", order: 1 };
            assert.equal((await context.request.post(api.href, { headers, data })).status(), 201);
            await page.reload();
            await ready(page);
            await selectLesson(page, data.id);
            await waitForLesson(page, data.id);
            assert.equal((await context.request.patch(`${api}/${data.id}`, { headers, data: { archived: true } })).status(), 204);
            await page.reload();
            await ready(page);
            assert.equal(await page.locator('[data-lesson-id="refresh-test"]').count(), 0);
            assert.deepEqual(errors, []);
        }
        console.log(`PASS grouped repository lesson catalog, nested assets, new exercises and persistence: ${new URL(url).pathname}`);
    } finally { await context.close(); }
}

export async function lessonMenuFlow(browser, url) {
    const songs = ["Autumn Leaves", "Californication", "Chop Suey!", "Come Undone (Placebo)",
        "Fascination Street", "Set Fire to the Rain", "Summertime"];
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, hasTouch: true });
    await mockMidi(context);
    try {
        const page = await context.newPage();
        const errors = [];
        page.on("pageerror", error => errors.push(error.message));
        await page.goto(url);
        await ready(page);
        await page.locator("#lesson").click();
        assert.equal(await page.getByRole("menuitemradio").count(), 0, "Start with folders only");
        await page.getByRole("menuitem", { name: "Swing", exact: true }).hover();
        assert.equal(await page.getByRole("menuitemradio").count(), 16);
        if (new URL(url).pathname === "/") await page.screenshot({ path: "/tmp/rhythm-nested-desktop.png" });
        await page.getByRole("menuitem", { name: "Songs", exact: true }).hover();
        assert.deepEqual(await page.locator('[data-group="Songs"] [data-folder]').allTextContents(), songs);
        assert.equal(await page.getByRole("menuitemradio").count(), 0);
        await page.getByRole("menuitem", { name: "Set Fire to the Rain", exact: true }).hover();
        assert.equal(await page.getByRole("menuitemradio", { name: "Chorus 02 · Snare double", exact: true }).isVisible(), true);
        await page.getByRole("menuitem", { name: "Californication", exact: true }).hover();
        assert.deepEqual(await page.getByRole("menuitemradio").evaluateAll(items => items.map(item => item.dataset.lessonId)),
            californicationLessons);
        await page.keyboard.press("Escape");
        await selectLesson(page, "swing-exercise-20");
        await waitForLesson(page, "swing-exercise-20");
        await page.reload();
        await waitForLesson(page, "swing-exercise-20");
        assert.equal(await page.locator('#lesson-menu [data-lesson-id="swing-exercise-20"]').getAttribute("aria-checked"), "true");
        await page.locator("#practice-panel > summary").click();
        await page.locator("#count-in").uncheck();
        await page.locator("#practice-panel > summary").click();
        await observePlayback(page);
        await page.locator("#start-stop").click();
        await playing(page);
        const origin = await page.evaluate(() => window.smoke.assessment.origin);
        await page.locator("#lesson").focus();
        await page.keyboard.press("ArrowDown");
        assert.equal(await page.evaluate(() => document.activeElement.dataset.folder), "Basic Drills");
        await page.keyboard.press("ArrowDown");
        assert.equal(await page.evaluate(() => document.activeElement.dataset.folder), "Jazz Paradiddles");
        await page.keyboard.press("ArrowDown");
        assert.equal(await page.evaluate(() => document.activeElement.dataset.folder), "Songs");
        await page.keyboard.press("ArrowRight");
        assert.equal(await page.evaluate(() => document.activeElement.dataset.folder), "Songs/Autumn Leaves");
        await page.keyboard.press("s");
        assert.equal(await page.evaluate(() => document.activeElement.dataset.folder), adeleGroup);
        await page.keyboard.press("ArrowRight");
        assert.equal(await page.evaluate(() => document.activeElement.dataset.lessonId), adeleLessons[0]);
        await page.keyboard.press("End");
        assert.equal(await page.evaluate(() => document.activeElement.dataset.lessonId), adeleLessons.at(-1));
        await page.keyboard.press("ArrowLeft");
        assert.equal(await page.evaluate(() => document.activeElement.dataset.folder), adeleGroup);
        await page.keyboard.press("ArrowLeft");
        assert.equal(await page.evaluate(() => document.activeElement.dataset.folder), "Songs");
        await page.keyboard.press("ArrowDown");
        await page.keyboard.press("ArrowRight");
        assert.equal(await page.evaluate(() => document.activeElement.dataset.lessonId), "straight-exercise-01");
        await page.keyboard.press("ArrowLeft");
        await page.keyboard.press("ArrowDown");
        await page.keyboard.press("ArrowRight");
        assert.equal(await page.evaluate(() => document.activeElement.dataset.lessonId), "swing-generator");
        await page.keyboard.press("End");
        await page.keyboard.press("Escape");
        assert.equal(await page.locator("#lesson").evaluate(button => button === document.activeElement), true);
        assert.equal(await page.evaluate(() => window.smoke.assessment.origin), origin, "Browsing does not restart playback");
        assert.equal(await page.locator("#start-stop").getAttribute("data-running"), "true");
        await page.locator("#lesson").press("Enter");
        await page.keyboard.press("ArrowDown");
        await page.keyboard.press("ArrowDown");
        await page.keyboard.press("ArrowDown");
        await page.keyboard.press("ArrowDown");
        await page.keyboard.press("ArrowRight");
        await page.keyboard.press("ArrowDown");
        await page.keyboard.press("Enter");
        await waitForLesson(page, "swing-exercise-07");
        await stopped(page);
        assert.equal(await page.locator("#lesson-previous").isDisabled(), false);
        let release;
        const held = new Promise(resolve => { release = resolve; });
        const nextLesson = /\/swing-exercise-08(?:\.json|\?digest=\w+)$/;
        await page.route(nextLesson, async route => {
            await held;
            await route.fulfill({ status: 503, body: "Unavailable" });
        });
        await page.locator("#start-stop").click();
        await playing(page);
        await page.getByRole("button", { name: "Next lesson", exact: true }).click();
        await stopped(page);
        assert.equal(await page.locator("#lesson-previous").isDisabled(), true);
        assert.equal(await page.locator("#lesson-next").isDisabled(), true);
        assert.equal(await page.locator("#start-stop").isDisabled(), true);
        assert.equal(await page.locator("#start-stop").getAttribute("aria-busy"), "true");
        assert.equal(await page.locator("#start-stop").evaluate(button => getComputedStyle(button).opacity), "1");
        release();
        await page.locator("#lesson-error").waitFor({ state: "visible" });
        assert.equal(await page.locator("#start-stop").getAttribute("aria-busy"), null);
        assert.equal(await page.locator("#start-stop").isEnabled(), true);
        assert.equal(await page.locator("#lesson").evaluate(button => button.value), "swing-exercise-07");
        await page.unroute(nextLesson);
        await page.locator("#lesson-next").click();
        await waitForLesson(page, "swing-exercise-08");
        await page.getByRole("button", { name: "Previous lesson", exact: true }).press("Enter");
        await waitForLesson(page, "swing-exercise-07");
        await page.reload();
        await waitForLesson(page, "swing-exercise-07");
        await selectLesson(page, "autumn-leaves");
        assert.equal(await page.locator("#lesson-previous").isDisabled(), true);
        assert.equal(await page.locator("#lesson-next").isDisabled(), true);
        await selectLesson(page, "set-fire-to-the-rain");
        await page.locator("#lesson-next").click();
        await waitForLesson(page, "set-fire-to-the-rain-chorus-01");
        await selectLesson(page, adeleLessons.at(-1));
        assert.equal(await page.locator("#lesson-next").isDisabled(), true);
        await page.setViewportSize({ width: 390, height: 844 });
        await page.locator("#lesson").tap();
        await page.getByRole("menuitem", { name: "Songs", exact: true }).tap();
        await page.getByRole("menuitem", { name: "Set Fire to the Rain", exact: true }).tap();
        const fit = await page.locator('#lesson-menu, .lesson-submenu:not([hidden])').evaluateAll(menus => menus.every(menu => {
            const rect = menu.getBoundingClientRect();
            return rect.left >= 0 && rect.right <= innerWidth && rect.top >= 0 && rect.bottom <= innerHeight;
        }));
        assert.equal(fit, true, "Folder and flyout fit a narrow screen");
        if (new URL(url).pathname === "/") await page.screenshot({ path: "/tmp/rhythm-nested-narrow.png" });
        await page.getByRole("menuitem", { name: "← Songs", exact: true }).tap();
        await page.getByRole("menuitem", { name: "Set Fire to the Rain", exact: true }).tap();
        await page.getByRole("menuitemradio", { name: "Chorus 01 · Chorus beat", exact: true }).tap();
        await waitForLesson(page, "set-fire-to-the-rain-chorus-01");
        await page.locator("#lesson").tap();
        await page.getByRole("menuitem", { name: "Swing", exact: true }).tap();
        await page.getByRole("menuitemradio", { name: "15 · Ride and hi-hat", exact: true }).tap();
        await waitForLesson(page, "swing-ride");
        assert.equal(await page.locator("#lesson-next").isDisabled(), true);
        await page.locator("#lesson-previous").tap();
        await waitForLesson(page, "swing-exercise-20");
        await page.locator("#lesson-next").tap();
        await waitForLesson(page, "swing-ride");
        await page.locator("#lesson").tap();
        await page.locator(".wordmark").tap();
        assert.equal(await page.locator("#lesson-menu").evaluate(menu => menu.matches(":popover-open")), false);
        assert.deepEqual(errors, []);
        console.log(`PASS nested lesson menu, hover, keyboard, touch, focus, persistence and playback continuity: ${new URL(url).pathname}`);
    } finally { await context.close(); }
}

export async function cacheFlow(browser, url) {
    const context = await browser.newContext();
    await mockMidi(context);
    try {
        const page = await context.newPage();
        await page.goto(new URL("cache-check.html", url).href);
        await page.waitForFunction(() => globalThis.legacyRelease === true);
        assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor), "rgb(255, 255, 255)");
        const requests = [];
        page.on("request", request => requests.push(request.url()));
        await page.goto(url);
        await ready(page);

        await page.locator("#notation-score svg").waitFor();
        assert.equal(await page.evaluate(() => Boolean(globalThis.legacyRelease)), false, "The cached old module is not used");
        assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor), "rgb(23, 34, 28)");
        const assets = requests.filter(url => /\.(css|js|json|wav)$/.test(url));
        assert.ok(assets.length > 10);
        assert.ok(assets.every(url => url.includes(`/${releasePath}`)), "The whole runtime uses one release path");
        assert.ok(assets.every(asset => new URL(asset).origin === new URL(url).origin), "No external assets");
        console.log(`PASS cached prior CSS/module cannot mix with versioned release: ${new URL(url).pathname}`);
    } finally { await context.close(); }
}
