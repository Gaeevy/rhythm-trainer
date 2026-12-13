import assert from "node:assert/strict";
import test from "node:test";
import { loadLastSession, saveLastSession } from "../src/practice-session.js";

const session = { score: 92, consistency: 0, dynamics: null, durationSeconds: 153, bpm: 75 };

test("stores the last summary for each lesson without touching practice settings", () => {
    const values = new Map([["rhythm-trainer.practice.v1", "existing preferences"]]);
    const storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
    saveLastSession(storage, "first", session);
    saveLastSession(storage, "second", { ...session, score: 75 });
    saveLastSession(storage, "first", { ...session, score: 100, durationSeconds: 0 });
    assert.deepEqual(loadLastSession(storage, "first"), { ...session, score: 100, durationSeconds: 0 });
    assert.deepEqual(loadLastSession(storage, "second"), { ...session, score: 75 });
    assert.equal(loadLastSession(storage, "third"), null);
    assert.equal(values.get("rhythm-trainer.practice.v1"), "existing preferences");
});

test("ignores invalid records and unavailable browser storage", () => {
    const denied = {
        getItem() { throw new Error("storage denied"); },
        setItem() { throw new Error("storage denied"); },
    };
    assert.equal(loadLastSession(null, "first"), null);
    assert.equal(loadLastSession(denied, "first"), null);
    assert.doesNotThrow(() => saveLastSession(denied, "first", session));
    for (const stored of ["{", "null", "[]", JSON.stringify({ ...session, score: 105 }),
        JSON.stringify({ ...session, durationSeconds: -2 }), JSON.stringify({ ...session, bpm: 0 })]) {
        assert.equal(loadLastSession({ getItem: () => stored }, "first"), null);
    }
});
