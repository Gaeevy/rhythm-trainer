import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { parseHistoryPage } from "../src/history-api.js";
import { bundledLesson } from "../src/lesson-catalog.js";
import { indexPractice, lessonProgress } from "../src/practice-progress.js";
import { summarizeFreePlay } from "../src/session-summary.js";
import { parseHistory, SessionEnd, SessionHistory } from "../src/session-history.js";

const fixture = readFileSync(new URL("./fixtures/practice-history-v1.json", import.meta.url), "utf8");

test("free play logs partial bars across midnight without a score or mastery", () => {
    const midnight = new Date(2027, 0, 1).getTime();
    const options = { id: "free", startedAt: midnight - 500, bpm: 80, terminationReason: SessionEnd.STOP };
    assert.equal(summarizeFreePlay({ ...options, endedAt: options.startedAt }), null);
    const session = summarizeFreePlay({ ...options, endedAt: midnight + 750 });
    const envelope = record => JSON.stringify({ version: 1, sessions: [record] });
    const index = indexPractice(parseHistory(envelope(session)));
    assert.equal(index.allTimeMs, 1250);
    assert.equal(index.days.get("2026-12-31").durationMs, 500);
    assert.equal(index.days.get("2027-01-01").durationMs, 750);
    assert.equal(index.lessons.get("free-play").masteredByRevision.size, 0);
    assert.throws(() => parseHistory(envelope({ ...session, assessedDurationMs: 1250 })), /record 1/);
    assert.throws(() => parseHistory(envelope({ ...session, mastery: {} })), /record 1/);
});

test("migration fixture preserves full sessions and progression across overlapping daily exports", () => {
    const source = parseHistory(fixture);
    const historyFromStorage = () => {
        let saved = null;
        return new SessionHistory({ getItem: () => saved, setItem: (_key, value) => { saved = value; } });
    };
    const browser = historyFromStorage();
    assert.equal(browser.import(fixture), 4);
    const imported = historyFromStorage();
    assert.equal(imported.import(browser.export("2026-12-31")), 3);
    assert.equal(imported.import(browser.export("2027-01-01")), 0);
    assert.equal(imported.import(browser.export()), 1);
    assert.equal(imported.import(browser.export()), 0);
    assert.deepEqual(imported.sessions, source);

    const lesson = bundledLesson(source[0].lessonId);
    assert.equal(lesson.previousDynamicsRevision, source[0].lessonRevision);
    for (const sessions of [source, imported.sessions]) {
        const index = indexPractice(sessions);
        assert.equal(index.allTimeMs, 365619);
        assert.equal(index.days.get("2026-12-31").durationMs, 3000);
        assert.equal(index.days.get("2027-01-01").durationMs, 362619);
        assert.equal(index.lessons.get("removed-from-catalog").durationMs, 0);
        assert.equal(index.lessons.get(lesson.id).durationMs, index.allTimeMs);
        assert.equal(lessonProgress(index, lesson, { currentBpm: 120 }).previouslyMastered, true);
        assert.equal(lessonProgress(index, lesson).masteredBpm, 126);
    }
    assert.equal(source[0].liveScores.stability, null);
    assert.equal(source[1].stability.pairCount, 15);
    assert.equal(source[2].mastery.achieved, true);
    assert.deepEqual(source[2].extraDetails, { drummer: "fixture 🎵", flags: [true, null, 2.75], stability: null });
});

test("migration fixture keeps the first record on malformed imports and ID conflicts", () => {
    const [legacy] = JSON.parse(fixture).sessions;
    const envelope = (...sessions) => JSON.stringify({ version: 1, sessions });
    assert.equal(parseHistory(envelope(legacy, parseHistory(envelope(legacy))[0])).length, 1);
    assert.throws(() => parseHistory(envelope(legacy, { ...legacy, bpm: 121 })), /conflict/);
    assert.throws(() => parseHistory(envelope(legacy, { ...legacy, durationByDate: {} })), /record 2/);
});

test("an unfamiliar score version contributes practice time without legacy score-based mastery", () => {
    const [legacy] = JSON.parse(fixture).sessions;
    const lesson = bundledLesson(legacy.lessonId);
    const future = { ...legacy, scoringVersion: 75 };
    const progress = lessonProgress(indexPractice([future]), lesson);
    assert.equal(progress.durationMs, future.loggedDurationMs);
    assert.equal(progress.masteredBpm, null);
});

test("history pages keep exact wire numbers for export and leave display values usable", () => {
    const exact = "0.123456789012345678901234567891";
    const text = `{"sessions":[{"id":"precise","scoringVersion":75,"future":${exact}},{"id":"normal","future":0.5}],"cursor":"2","hasMore":false}`;
    const page = parseHistoryPage(text);
    assert.equal(page.sessions[0].scoringVersion, 75);
    assert.equal(typeof page.sessions[0].future, "number");
    assert.equal(page.originals.get("precise"), `{"id":"precise","scoringVersion":75,"future":${exact}}`);
    assert.equal(page.originals.has("normal"), false);
});
