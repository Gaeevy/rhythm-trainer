import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { bundledLesson } from "../src/lesson-catalog.js";
import { indexPractice, lessonProgress } from "../src/practice-progress.js";
import { parseHistory, SessionHistory } from "../src/session-history.js";

const fixture = readFileSync(new URL("./fixtures/practice-history-v1.json", import.meta.url), "utf8");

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
