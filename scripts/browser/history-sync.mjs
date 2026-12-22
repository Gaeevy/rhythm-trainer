import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { exposeHistoryReader } from "./history-data.mjs";
import { mockMidi, prepareNotationPractice, ready, startPlayback, timedKey } from "./helpers.mjs";

const LESSON = "jazz-paradiddles-02-01-straight-eighths";
const SESSIONS = "/api/v1/practice-sessions";
const EXPORT = "/api/v1/practice-history/export";
const fixture = JSON.parse(await readFile(new URL("../../test/fixtures/practice-history-v1.json", import.meta.url), "utf8"));

async function signIn(page, account) {
    await page.locator('.history-account input[name="username"]').fill(account.username);
    await page.locator('.history-account input[name="password"]').fill(account.password);
    await page.locator(".history-account form button").click();
    await page.locator(".history-account form").waitFor({ state: "hidden" });
    await ready(page);
    assert.equal(await page.locator(".page-header [data-account]").textContent(), account.username);
    assert.equal(await page.locator(".page-header [data-logout]").isVisible(), true);
}

async function downloadText(page, target) {
    const [file] = await Promise.all([page.waitForEvent("download"), target.click()]);
    return readFile(await file.path(), "utf8");
}

async function download(page, target) {
    return JSON.parse(await downloadText(page, target)).sessions;
}

async function showHistorySettings(page) {
    if (await page.locator("#practice-panel").getAttribute("open") === null) {
        await page.locator("#practice-panel > summary").click();
    }
    if (await page.locator(".history-settings").getAttribute("open") === null) {
        await page.locator(".history-settings > summary").click();
    }
}

async function fullExport(page) {
    await showHistorySettings(page);
    return download(page, page.locator("#history-export"));
}

async function playBar(page) {
    await page.evaluate(() => {
        if (window.smoke.audio) delete window.smoke.audio.context.getOutputTimestamp;
    });
    await startPlayback(page);
    const hit = await timedKey(page, "KeyF", 0);
    assert.ok(hit, "A hit was recorded");
    await page.evaluate(() => {
        const { assessment, audio } = window.smoke;
        audio.context.getOutputTimestamp = () => ({
            performanceTime: performance.now(), contextTime: assessment.origin + 2.25,
        });
    });
    await page.waitForFunction(() => Number(document.querySelector("#analytics").dataset.completedBars) === 1);
}

async function waitSynced(page) {
    await showHistorySettings(page);
    await page.waitForFunction(() => document.querySelector("#history-status").textContent === "Practice history synced.");
}

async function serverSessions(context, url) {
    const response = await context.request.get(new URL(EXPORT, url).href);
    assert.equal(response.status(), 200);
    return (await response.json()).sessions;
}

async function upload(context, url, session) {
    const response = await context.request.post(new URL(SESSIONS, url).href, {
        headers: { Origin: new URL(url).origin }, data: session,
    });
    assert.equal(response.status(), 201);
}

export async function offlineHistoryFlow(browser, url, { nextAccount }) {
    const owner = nextAccount(), second = nextAccount();
    let serverAvailable = true;
    async function openContext(storageState) {
        const context = await browser.newContext({ acceptDownloads: true, storageState });
        await mockMidi(context);
        await exposeHistoryReader(context);
        await context.route("**/api/v1/**", route => serverAvailable ? route.continue() : route.abort("internetdisconnected"));
        return context;
    }
    let context = await openContext();
    try {
        const page = await context.newPage();
        await page.goto(url);
        await page.getByRole("heading", { name: "Sign in to Rhythm Trainer" }).waitFor();
        assert.equal(await page.locator("main").isVisible(), false);
        await page.keyboard.press("Space");
        assert.notEqual(await page.locator("#start-stop").getAttribute("data-running"), "true");
        await signIn(page, owner);
        await prepareNotationPractice(page, LESSON, { bpm: 120 });
        await waitSynced(page);
        assert.equal(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length), 0);
        // Load the guide recordings in this page before taking it offline.
        await startPlayback(page);
        await page.locator("#start-stop").click();
        serverAvailable = false;
        await context.setOffline(true);
        await playBar(page);
        await page.locator("#start-stop").click();
        const [offline] = await fullExport(page);
        assert.equal(offline.terminationReason, "manual-stop");
        assert.ok(offline.loggedDurationMs > 0);
        await page.locator("#daily-practice").click();
        await page.locator("#activity-export").waitFor();
        assert.deepEqual(await download(page, page.locator("#activity-export")), [offline]);
        await page.keyboard.press("Escape");

        await playBar(page);
        await page.evaluate(() => {
            const transaction = IDBDatabase.prototype.transaction;
            IDBDatabase.prototype.transaction = function (stores, mode, ...options) {
                if (mode === "readwrite") throw new DOMException("Test interrupted IDX write", "AbortError");
                return transaction.call(this, stores, mode, ...options);
            };
            Object.defineProperty(document, "hidden", { configurable: true, value: true });
            document.dispatchEvent(new Event("visibilitychange"));
        });
        assert.ok(await page.evaluate(() => Object.keys(localStorage)
            .some(key => key.startsWith("rhythm-trainer.history.journal/"))));
        await page.close();

        // Start a fresh browser context with the persisted IndexedDB and localStorage.
        // Load the app over the network while the history API stays unavailable.
        await context.setOffline(false);
        const storageState = await context.storageState({ indexedDB: true });
        await context.close();
        context = await openContext(storageState);
        const reopened = await context.newPage();
        await reopened.goto(url);
        await ready(reopened);
        const offlineRecords = await fullExport(reopened);
        assert.equal(offlineRecords.length, 2);
        assert.equal(offlineRecords[1].terminationReason, "tab-hidden");
        assert.equal(await reopened.evaluate(() => Object.keys(localStorage)
            .some(key => key.startsWith("rhythm-trainer.history.journal/"))), false);

        const otherTab = await context.newPage();
        await otherTab.goto(url);
        await ready(otherTab);
        await context.setOffline(true);
        serverAvailable = true;
        await context.setOffline(false);
        await waitSynced(reopened);
        await waitSynced(otherTab);
        const synced = await serverSessions(context, url);
        assert.deepEqual(new Set(synced.map(record => record.id)), new Set(offlineRecords.map(record => record.id)));

        await reopened.getByRole("button", { name: "Sign out", exact: true }).click();
        await otherTab.getByRole("heading", { name: "Sign in to Rhythm Trainer" }).waitFor();
        assert.equal(await otherTab.locator("main").isVisible(), false);
        await signIn(reopened, second);
        await waitSynced(reopened);
        assert.deepEqual(await fullExport(reopened), []);
        assert.deepEqual(await serverSessions(context, url), []);
        console.log("PASS first-use sign-in, offline Stop, journal recovery after close and reload, two tabs and account isolation");
    } finally { await context.close(); }
}

export async function historyRetryFlow(browser, url, { nextAccount }) {
    const account = nextAccount();
    const context = await browser.newContext({ acceptDownloads: true });
    await context.addCookies([{
        name: "rhythm_trainer_session", value: account.token, domain: new URL(url).hostname,
        path: "/api/v1", httpOnly: true, sameSite: "Lax",
    }]);
    await mockMidi(context);
    await exposeHistoryReader(context);
    try {
        const page = await context.newPage();
        const attempts = [];
        let pulls = 0;
        const firstPull = Promise.withResolvers();
        await context.route(`**${SESSIONS}*`, async route => {
            if (route.request().method() !== "POST") {
                pulls++;
                if (pulls === 1) await firstPull.promise;
                await route.continue();
                return;
            }
            const now = Date.now();
            if (attempts.length === 1) {
                attempts.push({ status: 429, now });
                await route.fulfill({ status: 429, json: { detail: "Test retry" }, headers: { "Retry-After": "3" } });
                return;
            }
            const response = await route.fetch();
            attempts.push({ status: response.status(), now });
            if (attempts.length === 1) await route.abort("timedout");
            else await route.fulfill({ response });
        });
        await page.goto(url);
        await ready(page);
        await showHistorySettings(page);
        try {
            await page.waitForFunction(() => document.querySelector("#history-status").textContent === "Syncing practice history…");
        } finally { firstPull.resolve(); }
        await waitSynced(page);
        await prepareNotationPractice(page, LESSON, { bpm: 120 });
        await playBar(page);
        await page.locator("#start-stop").click();
        await waitSynced(page);
        assert.deepEqual(attempts.map(attempt => attempt.status), [201, 429, 200]);
        assert.ok(attempts[2].now - attempts[1].now >= 2900, "Retry-After held the retransmission");
        assert.equal((await serverSessions(context, url)).length, 1);

        const exact = "0.123456789012345678901234567891";
        const future = { ...fixture.sessions[2], id: "future-from-server", scoringVersion: 75,
            mastery: { policyVersion: 67, additional: [true, null] }, precision: Number(exact) };
        const uploaded = await context.request.post(new URL(SESSIONS, url).href, {
            headers: { Origin: new URL(url).origin, "Content-Type": "application/json" },
            data: JSON.stringify({ ...future, precision: "exact-number" }).replace('"exact-number"', exact),
        });
        assert.equal(uploaded.status(), 201);
        const idlePulls = pulls;
        await page.waitForTimeout(1200);
        assert.equal(pulls, idlePulls, "Idle history did not poll");
        await page.evaluate(() => window.dispatchEvent(new Event("online")));
        await page.waitForFunction(async id => (await globalThis.readRecords()).some(record => record.id === id), future.id);
        const downloaded = await downloadText(page, page.locator("#history-export"));
        assert.ok(downloaded.includes(exact), "Export kept the exact value of an unfamiliar field");
        assert.deepEqual(JSON.parse(downloaded).sessions.find(record => record.id === future.id), future);

        await context.clearCookies({ name: "rhythm_trainer_session" });
        await playBar(page);
        await page.locator("#start-stop").click();
        await page.waitForFunction(() => document.querySelector("[data-account-status]").textContent.includes("expired"));
        assert.equal((await fullExport(page)).length, 3);
        await page.locator("[data-reauth]").click();
        await signIn(page, account);
        await waitSynced(page);
        assert.equal((await serverSessions(context, url)).length, 3);

        const serverCopy = { ...fixture.sessions[0], id: "conflicting-copy" };
        await upload(context, url, serverCopy);
        await page.evaluate(id => { Object.defineProperty(crypto, "randomUUID", { configurable: true, value: () => id }); }, serverCopy.id);
        await playBar(page);
        await page.locator("#start-stop").click();
        await page.waitForFunction(() => document.querySelector("#history-warning").textContent.includes("conflicts"));
        // The rejected local copy stays downloadable even after the saved server copy arrives.
        await page.waitForFunction(async ({ id, bpm }) =>
            (await globalThis.readRecords()).some(record => record.id === id && record.bpm === bpm), serverCopy);
        const saved = (await fullExport(page)).find(record => record.id === serverCopy.id);
        assert.deepEqual(saved, serverCopy);
        const [conflict] = await download(page, page.getByRole("button", { name: "Export conflicts" }));
        assert.equal(conflict.id, serverCopy.id);
        assert.notDeepEqual(conflict, serverCopy);
        await page.evaluate(() => { delete crypto.randomUUID; });

        await page.evaluate(() => {
            const setItem = Storage.prototype.setItem, transaction = IDBDatabase.prototype.transaction;
            Storage.prototype.setItem = function (key, value) {
                if (key.startsWith("rhythm-trainer.history.journal/")) throw new DOMException("Test storage full", "QuotaExceededError");
                return setItem.call(this, key, value);
            };
            IDBDatabase.prototype.transaction = function (stores, mode, ...options) {
                if (mode === "readwrite") throw new DOMException("Test storage full", "QuotaExceededError");
                return transaction.call(this, stores, mode, ...options);
            };
            globalThis.restoreHistoryStorage = () => {
                Storage.prototype.setItem = setItem;
                IDBDatabase.prototype.transaction = transaction;
            };
        });
        const beforeFailure = await serverSessions(context, url);
        await playBar(page);
        await page.locator("#start-stop").click();
        const volatile = await fullExport(page);
        assert.equal(volatile.length, beforeFailure.length + 1);
        assert.match(await page.locator("#history-warning").textContent(), /Export a backup/);
        await page.evaluate(() => globalThis.restoreHistoryStorage());
        await Promise.all([
            page.waitForResponse(response => response.url().endsWith(SESSIONS)
                && response.request().method() === "POST" && response.status() === 201),
            page.locator("#history-retry").click(),
        ]);
        await page.waitForFunction(() => !document.querySelector("#history-warning").textContent.includes("Export a backup"));
        const afterFailure = await serverSessions(context, url);
        assert.equal(afterFailure.length, beforeFailure.length + 1);
        page.once("dialog", dialog => dialog.accept());
        await Promise.all([
            page.waitForResponse(response => response.url().endsWith(SESSIONS)
                && response.request().method() === "GET" && response.status() === 200),
            page.getByRole("button", { name: "Rebuild history cache" }).click(),
        ]);
        await page.waitForFunction(async length => (await globalThis.readRecords()).length === length, afterFailure.length);
        assert.deepEqual(new Set((await fullExport(page)).map(record => record.id)),
            new Set(afterFailure.map(record => record.id)));
        assert.equal((await download(page, page.getByRole("button", { name: "Export conflicts" }))).length, 1);
        console.log("PASS lost acknowledgment, retry delay, event-triggered pulls, session expiry, conflicts and quota recovery");
    } finally { await context.close(); }
}
