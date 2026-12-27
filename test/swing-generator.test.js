import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { DEFAULT_SWING, generateSwing } from "../src/swing-generator.js";
import { TICKS_PER_BAR } from "../src/music-time.js";
import { lessonNotation } from "../src/notation/model.js";
import { parseLesson } from "../src/lesson.js";
import { indexPractice, lessonProgress, MASTERY_POLICY_VERSION } from "../src/practice-progress.js";

test("v1 can replay a saved sequence and matches the Swing ride exercise", () => {
    const { entry, lesson } = generateSwing(DEFAULT_SWING, 42);
    const saved = JSON.parse(JSON.stringify(entry.generator));
    assert.deepEqual(generateSwing(saved, saved.seed).lesson, lesson);
    assert.deepEqual(lesson.tracks[2].notes.slice(0, 12), [64, 192, 448, 576, 832, 864, 1216, 1248, 1600, 1824, 1984, 2208]);
    const base = parseLesson(readFileSync(new URL("./fixtures/regressions/Swing/swing-ride.json", import.meta.url), "utf8"));
    for (const [index, track] of base.tracks.entries()) {
        assert.equal(lesson.tracks[index].instrument, track.instrument);
        assert.deepEqual(lesson.tracks[index].notes.filter(tick => tick < TICKS_PER_BAR), track.notes);
    }
    assert.equal(lesson.tracks.length, 3);
    assert.throws(() => parseLesson(JSON.stringify(lesson)), /lesson.bars/);
});

test("Swing uses exact counts and changes on block boundaries including the loop wrap", () => {
    for (const changeEveryBars of [1, 2, 4, 8]) {
        const { lesson } = generateSwing({ snareHits: 3, kickHits: 2, changeEveryBars }, 0);
        const bars = Array.from({ length: lesson.bars }, () => ({ snare: [], kick: [] }));
        for (const track of lesson.tracks.slice(2)) {
            for (const tick of track.notes) {
                assert.ok([0, 64].includes(tick % 96));
                bars[Math.floor(tick / TICKS_PER_BAR)][track.instrument].push(tick % TICKS_PER_BAR);
            }
        }
        for (const [i, bar] of bars.entries()) {
            assert.equal(new Set(bar.snare).size, 3);
            assert.equal(new Set(bar.kick).size, 2);
            if (i % changeEveryBars) assert.deepEqual(bar, bars[i - 1]);
            else assert.notDeepEqual(bar, bars.at(i - 1));
        }
    }
});

test("empty and full grids render, impossible settings fail before generation", () => {
    for (const hits of [0, 8]) {
        const { lesson } = generateSwing({ snareHits: hits, kickHits: hits, changeEveryBars: 1 }, 123);
        assert.equal(lesson.tracks.length, hits ? 4 : 2);
        assert.equal(lessonNotation(lesson).bars.length, 256);
    }
    for (const invalid of [{ snareHits: -1 }, { kickHits: 9 }, { changeEveryBars: 0 }]) {
        assert.throws(() => generateSwing({ ...DEFAULT_SWING, ...invalid }, 0), RangeError);
    }
});

test("mastery follows all three settings across seeds", () => {
    const { entry } = generateSwing(DEFAULT_SWING, 1);
    const index = indexPractice([{
        lessonId: entry.id, lessonRevision: entry.lessonRevision, bpm: 90, loggedDurationMs: 120000,
        mastery: { policyVersion: MASTERY_POLICY_VERSION, achieved: true }, durationByDate: {},
    }]);
    const progress = overrides => lessonProgress(index, generateSwing({ ...DEFAULT_SWING, ...overrides }, 2).entry);
    assert.equal(progress({}).masteredBpm, 90);
    for (const change of [{ snareHits: 3 }, { kickHits: 1 }, { changeEveryBars: 4 }]) {
        assert.equal(progress(change).masteredBpm, null);
        assert.equal(progress(change).durationMs, 0);
    }
});
