import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { BUNDLED_LESSONS } from "../generated/lesson-catalog.js";
import { Assessment } from "../src/assessment.js";
import { scorePractice } from "../src/analytics.js";
import { noteDynamic } from "../src/dynamics.js";
import { parseLesson } from "../src/lesson.js";
import { neighboringLessons } from "../src/lesson-catalog.js";
import { TICKS_PER_BAR, TICKS_PER_BEAT, ticksToSeconds } from "../src/music-time.js";
import { lessonNotation } from "../src/notation/model.js";
import { lessonEvents } from "../src/playback.js";

const entries = BUNDLED_LESSONS.filter(lesson => lesson.group === "Jazz Paradiddles/02 - Swing Paradiddles");
const sixNoteEntries = BUNDLED_LESSONS.filter(lesson => lesson.group === "Jazz Paradiddles/03 - Six-note Rudiments");
const readLesson = async entry => parseLesson(await readFile(new URL("../lessons/" + entry.path, import.meta.url), "utf8"));
const straight = [0, 48, 96, 144, 192, 240, 288, 336];
const swing = [0, 64, 96, 160, 192, 256, 288, 352];
const pedal = [96, 288];
const quarterNotes = [0, 96, 192, 288];
const ride = [0, 96, 160, 192, 288, 352];
const A = [0, 4], B = [2, 6], C = [1, 5], D = [3, 7];

test("all 16 Jazz Paradiddles lessons match the Stage 02 order, rhythms, sticking and dynamics", async () => {
    const expected = [
        [80, 1, []], [70, 1, []], [70, 4, []],
        [70, 1, [A]], [65, 1, [B]], [65, 1, [C]], [60, 1, [D]], [60, 4, [A, B, C, D]],
        [70, 1, []], [65, 1, [A]], [65, 1, [B]], [60, 4, [C, C, D, D]],
        [60, 1, []], [60, 4, [A, B, C, D]], [65, 4, [A, B, C, D]], [70, 4, [null, null, null, A]],
    ];
    assert.equal(entries.length, expected.length);
    for (const [index, [bpm, bars, accents]] of expected.entries()) {
        const entry = entries[index], number = index + 1;
        const id = "02." + String(number).padStart(2, "0");
        assert.equal(entry.group, "Jazz Paradiddles/02 - Swing Paradiddles");
        assert.ok(entry.title.startsWith(id + " · "));
        assert.deepEqual(neighboringLessons(entry), { previous: entries[index - 1], next: entries[index + 1] });
        const lesson = await readLesson(entry);
        assert.equal(lesson.bpm, bpm, id);
        assert.equal(lesson.bars, bars, id);
        const actual = lesson.tracks.flatMap(track => track.notes.map((tick, i) => ({
            tick, instrument: track.instrument, hand: track.sticking?.[i], dynamic: noteDynamic(track.dynamics, tick),
        })));
        const score = lessonNotation(lesson);
        for (const bar of score.bars) {
            const start = bar.index * TICKS_PER_BAR, end = start + TICKS_PER_BAR;
            const played = actual.filter(note => note.tick >= start && note.tick < end).sort((a, b) => a.tick - b.tick);
            const hands = played.filter(note => note.hand);
            const barAccents = accents[bar.index];
            const ticks = number === 1 || (number === 3 && bar.index < 2) ? straight : swing;
            const groove = number === 16 && bar.index < 3;
            assert.deepEqual(hands.map(note => note.tick - start), groove ? [] : ticks, id);
            assert.equal(hands.map(note => note.hand).join(""), groove ? "" : "RLRRLRLL", id);
            for (const [position, note] of hands.entries()) {
                const expectedDynamic = barAccents?.includes(position) ? "accent" : barAccents ? "ghost" : undefined;
                const expectedPad = number === 15 && expectedDynamic === "accent"
                    ? (note.hand === "R" ? "tom_3" : "tom_1") : "snare";
                assert.equal(note.instrument, expectedPad, id);
                assert.equal(note.dynamic, expectedDynamic, id);
            }
            const padNotes = instrument => played.filter(note => note.instrument === instrument).map(note => note.tick - start);
            assert.deepEqual(padNotes("hi_hat_pedal"), number >= 9 ? pedal : [], id);
            assert.deepEqual(padNotes("kick"), number === 13 || number === 14 ? quarterNotes : [], id);
            assert.deepEqual(padNotes("ride"), groove ? ride : [], id);
            assert.ok(played.filter(note => note.instrument === "kick").every(note => note.dynamic === "ghost"), id);
            const voiceNotes = bar.voices.flatMap(voice => voice.notes);
            const written = voiceNotes.flatMap(note => note.refs.map(ref => [ref.instrument, ref.performanceTick]));
            assert.deepEqual(written.sort(), played.map(note => [note.instrument, note.tick]).sort(), id);
            const triplets = bar.voices.flatMap(voice => voice.tuplets);
            assert.equal(triplets.length, number === 3 && bar.index >= 2 ? 4 : 0, id);
            if (triplets.length) {
                assert.equal(voiceNotes.filter(note => note.rest && note.triplet && !note.hidden).length, 4);
            }
        }
        const events = lessonEvents(lesson, bpm, [], false);
        assert.deepEqual(events.map(event => [event.offset, event.instrument, event.dynamic]).sort(), actual.map(note =>
            [ticksToSeconds(note.tick, bpm), note.instrument, note.dynamic]).sort(), id);
    }
});

test("the fill returns to the ride at the exact loop boundary", async () => {
    const lesson = await readLesson(entries.at(-1));
    const assessment = new Assessment(lesson, { origin: 1 });
    const results = [];
    for (let loop = 0; loop < 2; loop++) {
        for (const event of lessonEvents(lesson, lesson.bpm, [], false)) {
            const audioTime = assessment.origin + loop * assessment.loopSeconds + event.offset;
            const result = assessment.recordHit({
                instrument: event.instrument, audioTime, originalTimeStamp: audioTime * 1000, source: "midi",
                velocity: event.dynamic === "ghost" ? 30 : 85,
            });
            assert.equal(result.status, "on_time");
            assert.equal(result.expected.iteration, loop);
            if (event.dynamic) assert.equal(result.dynamicsStatus, "on_target");
            results.push(result);
        }
    }
    const boundary = results.findIndex(hit => hit.expected.iteration === 1);
    assert.deepEqual(results.slice(boundary - 1, boundary + 2).map(hit => hit.instrument), ["snare", "ride", "hi_hat_pedal"]);
    assert.equal(results[boundary].expected.tick, 0);
    assert.equal(scorePractice(assessment, 8).overall.score, 100);
});

test("tom accents and kick feathering use their own velocity thresholds", async () => {
    const orchestration = await readLesson(entries[14]);
    const feathering = await readLesson(entries[12]);
    const thresholds = {
        kick: { ghostMaxVelocity: 33, accentMinVelocity: 75 },
        tom_3: { ghostMaxVelocity: 40, accentMinVelocity: 60 },
    };
    const toms = new Assessment(orchestration, { origin: 1, dynamicsByInstrument: thresholds });
    const kick = new Assessment(feathering, { origin: 1, dynamicsByInstrument: thresholds });
    const hit = (assessment, instrument, beat, velocity) => {
        const audioTime = 1 + ticksToSeconds(beat * TICKS_PER_BEAT, assessment.bpm);
        return assessment.recordHit({ instrument, audioTime, originalTimeStamp: audioTime * 1000, source: "midi", velocity });
    };
    assert.equal(hit(toms, "tom_3", 0, 65).dynamicsStatus, "on_target");
    assert.equal(hit(toms, "tom_1", 2, 65).dynamicsStatus, "too_soft");
    assert.equal(hit(kick, "kick", 0, 34).dynamicsStatus, "too_loud");
    assert.equal(hit(kick, "snare", 0, 34).dynamicsStatus, undefined);
});

test("all 16 Stage 03 lessons preserve triplet grids, rests, sticking, accents and feet", async () => {
    const right = "RLRRLLRLRRLL", left = "LRLLRRLRLLRR";
    const double = "RLRLRRLRLRLL", shifted = "RLLRLRRLLRLR";
    const group = [0, 192], quarter = [0, 96, 192, 288], late = [64, 160, 256, 352], middle = [32, 128, 224, 320];
    const rightAccents = [0, 96, 160, 192, 288, 352], leftAccents = [32, 64, 128, 224, 256, 320];
    const moving = [group, quarter, late, middle];
    const repeatedRight = [right, right, right, right];
    const expected = [
        [60, [right]], [60, [left]], [60, [right.slice(0, -1), left.slice(0, -1)]],
        [60, [right], [group]], [60, [right], [quarter]], [55, [right], [late]], [55, [right], [middle]],
        [50, repeatedRight, moving], [60, [double]], [60, [double, double], [group, quarter]],
        [60, [shifted]], [55, [shifted, shifted], [rightAccents, leftAccents]],
        [60, [right, right], [null, group]], [55, repeatedRight, moving], [60, [double, double], [group, quarter]],
        [55, [shifted, shifted, shifted], [null, rightAccents, leftAccents]],
    ];
    const tripletTicks = [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352];
    assert.equal(sixNoteEntries.length, expected.length);
    assert.equal(new Set(BUNDLED_LESSONS.map(lesson => lesson.id)).size, BUNDLED_LESSONS.length);
    for (const [index, [bpm, sticking, accents = []]] of expected.entries()) {
        const entry = sixNoteEntries[index], number = index + 1;
        const id = "03." + String(number).padStart(2, "0");
        assert.ok(entry.title.startsWith(id + " · "));
        assert.deepEqual(neighboringLessons(entry), { previous: sixNoteEntries[index - 1], next: sixNoteEntries[index + 1] });
        const lesson = await readLesson(entry);
        assert.equal(lesson.bpm, bpm, id);
        assert.equal(lesson.bars, sticking.length, id);
        assert.equal(lesson.notation.feel, "straight", id);
        const tracks = new Map(lesson.tracks.map(track => [track.instrument, track]));
        const expectedPads = ["snare", ...(number >= 13 ? ["hi_hat_pedal"] : []), ...(number === 16 ? ["kick"] : [])].sort();
        assert.deepEqual([...tracks.keys()].sort(), expectedPads, id);
        const snare = tracks.get("snare");
        assert.equal(snare.sticking, sticking.join(""), id);
        assert.equal(lesson.notation.triplets.length, 4 * lesson.bars, id);
        const written = lessonNotation(lesson);
        const expectedEvents = [];
        for (const [bar, pattern] of sticking.entries()) {
            const start = bar * TICKS_PER_BAR, end = start + TICKS_PER_BAR;
            const relative = instrument => (tracks.get(instrument)?.notes ?? [])
                .filter(tick => tick >= start && tick < end).map(tick => tick - start);
            assert.deepEqual(relative("snare"), tripletTicks.slice(0, pattern.length), id);
            assert.deepEqual(relative("hi_hat_pedal"), number >= 13 ? pedal : [], id);
            assert.deepEqual(relative("kick"), number === 16 ? quarterNotes : [], id);
            const voices = written.bars[bar].voices;
            assert.equal(voices.flatMap(voice => voice.tuplets).length, 4, id);
            const rests = voices.flatMap(voice => voice.notes).filter(note => note.triplet && note.rest && !note.hidden);
            assert.deepEqual(rests.map(note => note.writtenTick - start), number === 3 ? [352] : [], id);
            for (const instrument of expectedPads) {
                for (const tick of relative(instrument)) {
                    const dynamic = instrument === "kick" ? "ghost" : instrument === "snare" && accents[bar]
                        ? (accents[bar].includes(tick) ? "accent" : "ghost") : undefined;
                    assert.equal(noteDynamic(tracks.get(instrument).dynamics, start + tick), dynamic, id);
                    expectedEvents.push([ticksToSeconds(start + tick, bpm), instrument, dynamic]);
                }
            }
        }
        assert.deepEqual(lessonEvents(lesson, bpm, [], false).map(event =>
            [event.offset, event.instrument, event.dynamic]).sort(), expectedEvents.sort(), id);
    }
});

test("Switching Lead rests stay empty across loops and Four-limb dynamics do not change timing", async () => {
    const alternating = await readLesson(sixNoteEntries[2]);
    const fourLimb = await readLesson(sixNoteEntries[15]);
    const record = (assessment, instrument, tick, velocity) => {
        const audioTime = assessment.origin + ticksToSeconds(tick, assessment.bpm);
        return assessment.recordHit({ instrument, audioTime, originalTimeStamp: audioTime * 1000, source: "midi", velocity });
    };
    const switching = new Assessment(alternating, { origin: 1 });
    for (const [tick, status] of [[320, "on_time"], [352, "extra"], [384, "on_time"],
        [704, "on_time"], [736, "extra"], [768, "on_time"]]) {
        const result = record(switching, "snare", tick, 95);
        assert.equal(result.status, status);
        assert.equal(result.expected?.tick, status === "extra" ? undefined : tick % (2 * TICKS_PER_BAR));
        assert.equal(result.dynamicsStatus, undefined);
    }
    const dynamics = new Assessment(fourLimb, { origin: 1 });
    for (const [instrument, tick, velocity, expectedDynamics] of [
        ["snare", 0, 95, undefined],
        ["snare", 384, 30, "too_soft"],
        ["snare", 416, 90, "too_loud"],
        ["kick", 384, 30, "on_target"],
        ["snare", 768, 30, "on_target"],
        ["snare", 800, 95, "on_target"],
        ["snare", 1152, 95, undefined],
    ]) {
        const result = record(dynamics, instrument, tick, velocity);
        assert.equal(result.status, "on_time");
        assert.equal(result.dynamicsStatus, expectedDynamics);
    }
});

const compingEntries = BUNDLED_LESSONS.filter(lesson => lesson.group === "Jazz Paradiddles/04 - Jazz Ride and Comping");

test("all 16 Stage 04 lessons preserve ride time, the comping phrases and the substitution grid", async () => {
    const full = [32, 64, 128, 224, 256, 320], offbeats = [64, 256], mixed = [64, 128, 256, 320];
    const expected = [
        [70, [full]], [65, [full]], [65, [full]], [60, [full, full]], [65, [full]],
        [60, [full, full]], [60, [full, full, full, full]], [65, [full, offbeats, full, mixed]],
        [80, [[64], [256], offbeats, []]], [70, [[32, 224], [128, 320], [32, 320], []]],
        [70, [[64, 128], [224, 256], [64, 256, 320], [32, 64, 320]]],
        [65, [[0, 192], [160, 352], [64, 160, 256], [128, 192, 352]]],
        [70, [[], offbeats, full, mixed], [quarterNotes, quarterNotes, quarterNotes, quarterNotes]],
        [60, [[32, 128, 224, 320], [64, 128, 256, 320], [32, 64, 224, 256], [32, 256, 320]],
            [offbeats, [32, 224], [128, 320], [64, 128, 224]]],
        [65, [offbeats, [128, 320], [64, 160, 256], [32, 288]], [[0, 192], [160, 352], [96, 256], [64, 224, 352]]],
        [75, [[], offbeats, mixed, [160, 352], [], offbeats, [64, 128, 256], [128, 352]],
            [[], [], [], [], [], [192], [320], [160]]],
    ];
    const accentBars = {
        5: [offbeats], 6: [[32, 224], [128, 320]], 7: [offbeats, [32, 224], [128, 320], mixed],
        8: [offbeats, [], mixed, []], 11: [[], [256], [], [64]],
    };
    assert.equal(compingEntries.length, expected.length);
    assert.equal(new Set(BUNDLED_LESSONS.map(lesson => lesson.id)).size, BUNDLED_LESSONS.length);
    for (const [index, [bpm, snareBars, kickBars = []]] of expected.entries()) {
        const number = index + 1, entry = compingEntries[index];
        const id = "04." + String(number).padStart(2, "0");
        assert.ok(entry.title.startsWith(id + " · "));
        assert.deepEqual(neighboringLessons(entry), { previous: compingEntries[index - 1], next: compingEntries[index + 1] });
        const lesson = await readLesson(entry);
        assert.equal(lesson.bpm, bpm, id);
        assert.equal(lesson.bars, snareBars.length, id);
        assert.equal(lesson.notation.feel, "swing", id);
        const tracks = new Map(lesson.tracks.map(track => [track.instrument, track]));
        const expectedPads = ["ride", "snare", ...(number > 1 ? ["hi_hat_pedal"] : []), ...(kickBars.length ? ["kick"] : [])].sort();
        assert.deepEqual([...tracks.keys()].sort(), expectedPads, id);
        assert.equal(tracks.get("snare").sticking, "L".repeat(snareBars.flat().length), id);
        const notation = lessonNotation(lesson);
        const expectedEvents = [];
        for (const [bar, snare] of snareBars.entries()) {
            const start = bar * TICKS_PER_BAR, end = start + TICKS_PER_BAR;
            const relative = instrument => (tracks.get(instrument)?.notes ?? [])
                .filter(tick => tick >= start && tick < end).map(tick => tick - start);
            assert.deepEqual(relative("ride"), ride, id);
            assert.deepEqual(relative("snare"), snare, id);
            assert.deepEqual(relative("hi_hat_pedal"), number > 1 ? pedal : [], id);
            const kick = kickBars[bar] ?? [];
            assert.deepEqual(relative("kick"), kick, id);
            if (number === 14) {
                assert.ok(snare.every(tick => !kick.includes(tick)), id);
                assert.deepEqual([...snare, ...kick].sort((a, b) => a - b), full, id);
            }
            const quietSnare = (number >= 3 && number <= 7) || (number === 8 && bar % 2 === 0)
                || (number === 13 && bar === 2) || number === 14;
            const writtenPositions = new Map();
            for (const note of notation.bars[bar].voices.flatMap(voice => voice.notes)) {
                for (const { instrument, performanceTick } of note.refs) {
                    const written = writtenPositions.get(performanceTick);
                    if (written !== undefined) assert.equal(note.writtenTick, written, id + " simultaneous " + instrument);
                    writtenPositions.set(performanceTick, note.writtenTick);
                    if (performanceTick % TICKS_PER_BEAT === 32) assert.ok(note.triplet, id);
                }
            }
            for (const instrument of expectedPads) {
                const marked = instrument === "ride" && number === 4 && bar === 1 ? pedal
                    : instrument === "snare" ? accentBars[number]?.[bar] ?? [] : [];
                const quiet = (instrument === "snare" && quietSnare) || (instrument === "kick" && number === 13);
                for (const tick of relative(instrument)) {
                    const dynamic = marked.includes(tick) ? "accent" : quiet ? "ghost" : undefined;
                    assert.equal(noteDynamic(tracks.get(instrument).dynamics, start + tick), dynamic, id);
                    expectedEvents.push([ticksToSeconds(start + tick, bpm), instrument, dynamic]);
                }
            }
        }
        assert.deepEqual(lessonEvents(lesson, bpm, [], false).map(event =>
            [event.offset, event.instrument, event.dynamic]).sort(), expectedEvents.sort(), id);
    }
});

test("quiet comping, simultaneous pads and the eight-bar return score independently", async () => {
    const soft = new Assessment(await readLesson(compingEntries[2]), { origin: 1 });
    const layered = new Assessment(await readLesson(compingEntries[14]), { origin: 1 });
    const phrase = await readLesson(compingEntries[15]);
    const eightBars = new Assessment(phrase, { origin: 1 });
    const hit = (assessment, instrument, tick, velocity) => {
        const audioTime = assessment.origin + ticksToSeconds(tick, assessment.bpm);
        return assessment.recordHit({ instrument, audioTime, originalTimeStamp: audioTime * 1000, source: "midi", velocity });
    };
    for (const [tick, velocity, dynamic] of [[32, 1, "on_target"], [64, 46, "too_loud"]]) {
        const result = hit(soft, "snare", tick, velocity);
        assert.equal(result.status, "on_time");
        assert.equal(result.dynamicsStatus, dynamic);
    }
    const simultaneous = 2 * TICKS_PER_BAR + 256;
    for (const instrument of ["snare", "kick"]) {
        const result = hit(layered, instrument, simultaneous, 70);
        assert.equal(result.status, "on_time");
        assert.equal(result.expected.tick, simultaneous);
        assert.equal(result.dynamicsStatus, undefined);
    }
    for (const [instrument, tick, iteration] of [["snare", 7 * TICKS_PER_BAR + 352, 0],
        ["ride", 8 * TICKS_PER_BAR, 1], ["ride", 8 * TICKS_PER_BAR + 96, 1],
        ["hi_hat_pedal", 8 * TICKS_PER_BAR + 96, 1]]) {
        const result = hit(eightBars, instrument, tick, 70);
        assert.equal(result.status, "on_time");
        assert.equal(result.expected.iteration, iteration);
    }
    assert.equal(hit(eightBars, "snare", 8 * TICKS_PER_BAR + 64, 70).status, "extra");
});
