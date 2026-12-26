import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import test from "node:test";
import { LessonValidationError, parseLesson, validateLesson } from "../src/lesson.js";
import { parseBackingMidi } from "../src/backing-midi.js";
import { Assessment } from "../src/assessment.js";

import { BUNDLED_LESSONS } from "../generated/lesson-catalog.js";

function example() {
    return {
        version: 1, title: "Test lesson", bpm: 80, time_signature: [4, 4], bars: 1,
        tracks: [{ instrument: "ride", notes: [0, 96, 160, 383] }],
    };
}

test("all bundled lessons parse and validate", async () => {
    const directory = new URL("../lessons/", import.meta.url);
    const entries = await readdir(directory, { recursive: true });
    const files = entries.filter(file => file.endsWith(".json"));
    assert.deepEqual(files.sort(), BUNDLED_LESSONS.map(({ path }) => path).sort(),
        "Each lesson JSON must have exactly one entry in the generated catalog");
    const backingFiles = new Set();
    for (const file of files) {
        const url = new URL(`./${file}`, directory);
        const lesson = parseLesson(await readFile(url, "utf8"));
        if (lesson.version === 3) {
            const entry = BUNDLED_LESSONS.find(item => item.path === file);
            for (const field of ["id", "group", "order", "title"]) assert.equal(entry[field], lesson[field], file);
            assert.equal(entry.targetBpm ?? null, lesson.practice.targetBpm, file);
        }
        const { midi, bars } = lesson.backing ?? {};
        if (!midi) continue;
        backingFiles.add(join(dirname(file), midi));
        parseBackingMidi(await readFile(new URL(midi, url)), bars);
    }
    assert.deepEqual(entries.filter(file => /\.(mid|wav)$/.test(file)).sort(), [...backingFiles].sort(),
        "Each backing file must be a MIDI clip referenced by a lesson");
});

test("v3 separates catalog and practice fields and applies the same assessment defaults as v2", () => {
    const legacy = { ...example(), version: 2, notation: { feel: "swing" }, stabilityTracks: ["ride"] };
    const { bpm, time_signature: timeSignature, stabilityTracks, ...score } = legacy;
    const practice = { bpm, targetBpm: null, stabilityTracks };
    const lesson = { ...score, version: 3, id: "swing-test", group: "Swing", order: 2, timeSignature, practice };
    assert.equal(validateLesson(lesson), lesson);
    const current = new Assessment(lesson, { origin: 1 });
    const previous = new Assessment(legacy, { origin: 1 });
    assert.equal(current.bpm, previous.bpm);
    assert.deepEqual(current.stabilityTracks, previous.stabilityTracks);
    assert.deepEqual(current.tracks, previous.tracks);
    for (const [field, value] of [
        ["id", "swing-generator"], ["id", "Upper"], ["group", "Swing/"], ["group", " /Test"],
        ["order", 0], ["order", 1.5], ["timeSignature", [3, 4]], ["bars", 33],
        ["bpm", 75], ["targetBpm", 100], ["stabilityTracks", []], ["time_signature", [4, 4]],
    ]) {
        assert.throws(() => validateLesson({ ...lesson, [field]: value }), new RegExp("lesson\\." + field));
    }
    for (const [field, value] of [
        ["bpm", 301], ["bpm", 80.5], ["targetBpm", 19], ["targetBpm", false],
        ["stabilityTracks", ["kick"]], ["stabilityTracks", ["ride", "ride"]], ["unknown", true],
    ]) {
        assert.throws(() => validateLesson({ ...lesson, practice: { ...practice, [field]: value } }),
            new RegExp("lesson\\.practice\\." + field));
    }
    for (const field of Object.keys(practice)) {
        const partial = { ...practice };
        delete partial[field];
        assert.throws(() => validateLesson({ ...lesson, practice: partial }), /is required/);
    }
});

test("validation preserves data, track order, subsets, and simultaneous notes", () => {
    const lesson = example();
    lesson.tracks.push({ instrument: "kick", notes: [0] }, { instrument: "snare", notes: [] });
    const before = structuredClone(lesson);
    assert.equal(validateLesson(lesson), lesson);
    assert.deepEqual(lesson, before);
});

test("sticking requires one hand per note on a version 2 snare, tom or crash track", () => {
    const track = { instrument: "snare", notes: [0, 32, 64], sticking: "LLR" };
    const lesson = { ...example(), version: 2, notation: { feel: "straight" }, tracks: [track] };
    for (const instrument of ["snare", "tom_1", "tom_2", "tom_3", "tom_4", "crash_1", "crash_2"]) {
        validateLesson({ ...lesson, tracks: [{ ...track, instrument }] });
    }
    for (const sticking of ["LL", "LLRX", "LRX", null]) {
        assert.throws(() => validateLesson({ ...lesson, tracks: [{ ...track, sticking }] }), /sticking/);
    }
    assert.throws(() => validateLesson({ ...lesson, tracks: [{ ...track, instrument: "kick" }] }), /sticking/);
    assert.throws(() => validateLesson({ ...example(), tracks: [track] }), /sticking/);
});

test("one and sixteen bars accept first and last ticks", () => {
    for (const bars of [1, 16]) {
        const lesson = example();
        lesson.bars = bars;
        lesson.tracks[0].notes = [0, bars * 384 - 1];
        validateLesson(lesson);
        lesson.tracks[0].notes.push(bars * 384);
        assert.throws(() => validateLesson(lesson), /lesson\.tracks\[0\]\.notes\[2\]/);
    }
});

test("version 2 lessons support a complete 32-bar form", () => {
    const lesson = { ...example(), version: 2, bars: 32, notation: { feel: "swing" } };
    lesson.tracks[0].notes = [0, 32 * 384 - 1];
    assert.equal(validateLesson(lesson), lesson);
    assert.throws(() => validateLesson({ ...lesson, bars: 33 }), /lesson\.bars/);
    lesson.tracks[0].notes.push(32 * 384);
    assert.throws(() => validateLesson(lesson), /lesson\.tracks\[0\]\.notes\[2\]/);
});

const invalidCases = [
    ["version", 4, /lesson\.version/],
    ["title", "  ", /lesson\.title/],
    ["title", 123, /lesson\.title/],
    ...[0, -1, NaN, Infinity, "80", null].map(value => ["bpm", value, /lesson\.bpm/]),
    ...[0, 17, 1.5, "1", null].map(value => ["bars", value, /lesson\.bars/]),
    ...[[3, 4], [4, 4, 4], "4/4", null].map(value => ["time_signature", value, /lesson\.time_signature/]),
    ...[[], null, {}].map(value => ["tracks", value, /lesson\.tracks/]),
];

for (const [field, value, message] of invalidCases) {
    test(`rejects ${field} = ${String(value)}`, () => {
        assert.throws(() => validateLesson({ ...example(), [field]: value }), message);
    });
}

test("missing and unknown fields have useful paths", () => {
    for (const field of Object.keys(example())) {
        const lesson = example();
        delete lesson[field];
        assert.throws(() => validateLesson(lesson), new RegExp(`lesson\\.${field}: is required`));
    }
    assert.throws(() => validateLesson({ ...example(), swing: true }), /lesson\.swing: is not supported/);
    for (const field of ["instrument", "notes"]) {
        const lesson = example();
        delete lesson.tracks[0][field];
        assert.throws(() => validateLesson(lesson), /is required/);
    }
    const lesson = example();
    lesson.tracks[0].velocity = 100;
    assert.throws(() => validateLesson(lesson), /tracks\[0\]\.velocity: is not supported/);
});

test("rejects malformed objects, unknown instruments, and duplicate tracks", () => {
    for (const value of [null, [], 1, "lesson"]) {
        assert.throws(() => validateLesson(value), LessonValidationError);
        assert.throws(() => validateLesson({ ...example(), tracks: [value] }), LessonValidationError);
    }
    const lesson = example();
    lesson.tracks[0].instrument = "tom";
    assert.throws(() => validateLesson(lesson), /tracks\[0\]\.instrument/);
    lesson.tracks = [example().tracks[0], example().tracks[0]];
    assert.throws(() => validateLesson(lesson), /tracks\[1\]\.instrument: duplicates/);
});

test("rejects malformed, unsorted, duplicate, fractional, and out-of-range notes", () => {
    for (const notes of [null, {}, "0", [-1], [384], [0.5], [NaN], [Infinity], ["0"], [null], [96, 0], [0, 0]]) {
        const lesson = example();
        lesson.tracks[0].notes = notes;
        assert.throws(() => validateLesson(lesson), /lesson\.tracks\[0\]\.notes/);
    }
    const lesson = example();
    lesson.tracks[0].notes = [];
    assert.throws(() => validateLesson(lesson), /at least one note/);
});

test("JSON parse errors use the same user-facing error type", () => {
    for (const text of ["", '{"version": 1,}', "// comment", undefined]) {
        assert.throws(() => parseLesson(text), LessonValidationError);
    }
    assert.throws(() => parseLesson("null"), /lesson: must be an object/);
});

test("removed generic hi-hat IDs are rejected", () => {
    const lesson = example();
    lesson.tracks = [{ instrument: "hi_hat", notes: [0] }, { instrument: "hi_hat_pedal", notes: [96] }];
    assert.throws(() => validateLesson(lesson), /must be one of/);
});

test("sheet swing exercises 7–20 retain the photographed coordination", async () => {
    for (const [id, snare] of [
        ["swing-exercise-07", [0, 256]], ["swing-exercise-08", [96, 160]],
        ["swing-exercise-09", [96, 256]], ["swing-exercise-10", [192, 256]],
        ["swing-exercise-11", [192, 352]], ["swing-exercise-12", [288, 352]],
        ["swing-exercise-13", [64, 160]], ["swing-exercise-14", [64, 192]],
        ["swing-exercise-15", [64, 256]], ["swing-exercise-16", [64, 352]],
        ["swing-exercise-17", [160, 256]], ["swing-exercise-18", [160, 288]],
        ["swing-exercise-19", [160, 352]], ["swing-exercise-20", [256, 352]],
    ]) {
        const entry = BUNDLED_LESSONS.find(lesson => lesson.id === id);
        assert.equal(entry.group, "Swing");
        const lesson = parseLesson(await readFile(new URL(`../lessons/${entry.path}`, import.meta.url), "utf8"));
        assert.equal(lesson.practice.bpm, 80);
        assert.equal(lesson.bars, 1);
        assert.equal(lesson.notation.feel, "swing");
        assert.deepEqual(lesson.tracks.map(track => [track.instrument, track.notes]), [
            ["ride", [0, 96, 160, 192, 288, 352]], ["hi_hat_pedal", [96, 288]], ["snare", snare],
        ]);
    }
});

test("basic drills preserve the sticking, subdivisions and moving accents", async () => {
    const drills = BUNDLED_LESSONS.filter(entry => entry.group === "Basic Drills");
    const singles = "RL".repeat(8), doubles = "RRLL".repeat(4);
    const patterns = [singles, doubles, singles + doubles, "RLRRLRLL".repeat(2), "RL".repeat(6), singles.repeat(4)];
    assert.equal(drills.length, patterns.length);
    for (const [index, entry] of drills.entries()) {
        const lesson = parseLesson(await readFile(new URL(`../lessons/${entry.path}`, import.meta.url), "utf8"));
        const sticking = patterns[index];
        const ticks = index === 4 ? 32 : 24;
        assert.equal(lesson.bars * 384, sticking.length * ticks);
        assert.deepEqual(lesson.practice.stabilityTracks, ["snare"]);
        assert.deepEqual(lesson.tracks, [{
            instrument: "snare", sticking, notes: Array.from(sticking, (_, i) => i * ticks),
            ...(index === 5 && { dynamics: { accents: Array.from({ length: 16 },
                (_, beat) => beat * 96 + Math.floor(beat / 4) * 24) } }),
        }]);
    }
});

test("basic swing keeps only ride and pedal in the Swing folder", async () => {
    const entry = BUNDLED_LESSONS.find(entry => entry.id === "swing-ride");
    assert.equal(entry.group, "Swing");
    const lesson = parseLesson(await readFile(new URL(`../lessons/${entry.path}`, import.meta.url), "utf8"));
    assert.equal(lesson.notation.feel, "swing");
    assert.deepEqual(lesson.tracks, [
        { instrument: "ride", notes: [0, 96, 160, 192, 288, 352] },
        { instrument: "hi_hat_pedal", notes: [96, 288] },
    ]);
});
