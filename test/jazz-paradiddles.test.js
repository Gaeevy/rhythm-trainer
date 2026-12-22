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

const stage02 = BUNDLED_LESSONS.filter(lesson => lesson.group === "Jazz Paradiddles/02 - Swing Paradiddles");
const entries = stage02.filter(entry => entry.targetBpm != null);
const sixNoteEntries = BUNDLED_LESSONS.filter(lesson => lesson.group === "Jazz Paradiddles/03 - Six-note Rudiments");
const readLesson = async entry => parseLesson(await readFile(new URL("../lessons/" + entry.path, import.meta.url), "utf8"));
const straight = [0, 48, 96, 144, 192, 240, 288, 336];
const swing = [0, 64, 96, 160, 192, 256, 288, 352];
const pedal = [96, 288];
const quarterNotes = [0, 96, 192, 288];
const ride = [0, 96, 160, 192, 288, 352];
const A = [0, 4], B = [2, 6], C = [1, 5], D = [3, 7];

test("the four optional pedal preparations lead into 02.09 without adding mastery targets", async () => {
    const patterns = [
        ["A", pedal, [96, 288], "RL"],
        ["B", pedal, [96, 160, 288, 352], "RRLL"],
        ["C", [96], swing, "RLRRLRLL"],
        ["D", [288], swing, "RLRRLRLL"],
    ];
    assert.equal(stage02.length, 20);
    for (const [i, entry] of stage02.entries()) {
        assert.deepEqual(neighboringLessons(entry), { previous: stage02[i - 1], next: stage02[i + 1] });
    }
    assert.equal(stage02[12].id, "jazz-paradiddles-02-09-swing-paradiddle-with-hi-hat");
    for (const [index, [letter, foot, hands, sticking]] of patterns.entries()) {
        const entry = stage02[8 + index];
        assert.ok(entry.title.startsWith("02.09" + letter + " · "));
        assert.equal(entry.targetBpm, undefined);
        const lesson = await readLesson(entry);
        assert.equal(lesson.bpm, 80);
        assert.equal(lesson.bars, 1);
        assert.equal(lesson.notation.feel, "swing");
        assert.deepEqual(lesson.stabilityTracks, ["snare"]);
        assert.deepEqual(lesson.tracks, [
            { instrument: "hi_hat_pedal", notes: foot },
            { instrument: "snare", notes: hands, sticking },
        ]);
        const written = lessonNotation(lesson).bars[0].voices.flatMap(voice =>
            voice.notes.flatMap(note => note.refs.map(ref => [ref.instrument, ref.performanceTick])));
        const expected = lesson.tracks.flatMap(track => track.notes.map(tick => [track.instrument, tick]));
        assert.deepEqual(written.sort(), expected.sort());
    }
});

test("all 16 core and extension lessons match the Stage 02 order, rhythms, sticking and dynamics", async () => {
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
                const expectedDynamic = barAccents?.includes(position) ? "accent" : number === 15 ? "ghost" : "neutral";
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
                velocity: event.dynamic === "accent" ? 85 : 30,
            });
            assert.equal(result.status, "on_time");
            assert.equal(result.expected.iteration, loop);
            assert.equal(result.expected.dynamic, event.dynamic);
            if (result.dynamicsStatus) assert.equal(result.dynamicsStatus, "on_target");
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
                        ? (accents[bar].includes(tick) ? "accent" : "neutral") : "neutral";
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
        ["snare", 384, 30, undefined],
        ["snare", 416, 90, undefined],
        ["kick", 384, 30, "on_target"],
        ["snare", 768, 30, undefined],
        ["snare", 800, 95, undefined],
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
            const quietSnare = (number === 3 || number === 4) || (number === 8 && bar % 2 === 0)
                || (number === 13 && bar === 2);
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
                    const dynamic = marked.includes(tick) ? "accent" : quiet ? "ghost" : "neutral";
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
    for (const [tick, velocity, dynamic] of [[32, 1, "on_target"], [64, 66, "too_loud"]]) {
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

const displacementEntries = BUNDLED_LESSONS.filter(lesson => lesson.group === "Jazz Paradiddles/05 - Triplet Displacement");

test("all 16 Stage 05 lessons preserve global sticking, phases, phrase starts and orchestration", async () => {
    const regular = "RLRRLRLL";
    const inverted = [regular, "RLLRLRRL", "RRLRLLRL", "RLRLLRLR"];
    const phaseTicks = [[0, 128, 256], [32, 160, 288], [64, 192, 320], [96, 224, 352]];
    const bpms = [60, 55, 55, 55, 50, 50, 55, 50, 50, 55, 55, 55, 65, 60, 65, 65];
    const lengths = [2, 2, 2, 2, 2, 4, 2, 4, 4, 8, 4, 4, 4, 4, 4, 8];
    const phases = [[], [0, 0], [1, 1], [2, 2], [3, 3], [0, 1, 2, 3], [0, 0], [0, 1, 2, 3],
        [0, 0, 2, 3], Array(8).fill(0), [], [0, 0, 2, 3], [], [0, 0], [0], [0, 0, 2, 3]];
    const tripletTicks = [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352];
    const swingComping = { 13: phaseTicks, 14: [phaseTicks[0], phaseTicks[0]], 15: [[], [], []],
        16: [[], [64, 256], [128, 352], [64, 192]] };
    assert.equal(displacementEntries.length, 16);
    assert.equal(new Set(BUNDLED_LESSONS.map(lesson => lesson.id)).size, BUNDLED_LESSONS.length);
    for (const [index, entry] of displacementEntries.entries()) {
        const number = index + 1;
        const id = "05." + String(number).padStart(2, "0");
        assert.ok(entry.title.startsWith(id + " · "));
        assert.deepEqual(neighboringLessons(entry), { previous: displacementEntries[index - 1], next: displacementEntries[index + 1] });
        const lesson = await readLesson(entry);
        assert.equal(lesson.bpm, bpms[index], id);
        assert.equal(lesson.bars, lengths[index], id);
        assert.equal(lesson.notation.feel, number >= 13 ? "swing" : "straight", id);
        const notation = lessonNotation(lesson);
        const tracks = new Map(lesson.tracks.map(track => [track.instrument, track]));
        const hands = lesson.tracks.filter(track => track.sticking).flatMap(track => track.notes.map((tick, noteIndex) =>
            ({ tick, hand: track.sticking[noteIndex], instrument: track.instrument, dynamic: noteDynamic(track.dynamics, tick) })));
        hands.sort((a, b) => a.tick - b.tick);
        assert.equal(new Set(hands.map(note => note.tick)).size, hands.length, id);
        const allAccents = hands.filter(note => note.dynamic === "accent").map(note => note.tick);
        if ([2, 3, 4, 5, 7].includes(number)) {
            const wrapped = [...allAccents, allAccents[0] + lesson.bars * TICKS_PER_BAR];
            assert.ok(wrapped.slice(1).every((tick, i) => tick - wrapped[i] === 128), id);
        }
        if ([6, 8].includes(number)) {
            assert.deepEqual(allAccents, [0, 128, 256, 416, 544, 672, 832, 960, 1088, 1248, 1376, 1504], id);
        }
        if (number === 11) {
            assert.equal(hands.length, 32);
            assert.deepEqual([hands[0].tick, hands[15].tick, hands[16].tick, hands[31].tick], [32, 512, 832, 1312]);
            assert.deepEqual(allAccents, [32, 160, 288, 416, 832, 960, 1088, 1216]);
        }
        for (const bar of notation.bars) {
            const start = bar.index * TICKS_PER_BAR;
            const end = start + TICKS_PER_BAR;
            const relative = instrument => (tracks.get(instrument)?.notes ?? [])
                .filter(tick => tick >= start && tick < end).map(tick => tick - start);
            const played = hands.filter(note => note.tick >= start && note.tick < end);
            const swingBar = number === 14 ? swingComping[number][bar.index - 2] : swingComping[number]?.[bar.index];
            const phraseStarts = [32, 832];
            const entryTicks = tripletTicks.filter(tick => phraseStarts.some(entryTick =>
                start + tick >= entryTick && start + tick < entryTick + 512));
            const expected = swingBar ?? (number === 11 ? entryTicks : tripletTicks);
            assert.deepEqual(played.map(note => note.tick - start), expected, id);
            assert.deepEqual(relative("ride"), swingBar ? ride : [], id);
            const withPedal = number >= 7 && number !== 10;
            assert.deepEqual(relative("hi_hat_pedal"), withPedal ? pedal : [], id);
            assert.deepEqual(relative("kick"), number === 9 ? quarterNotes : [], id);
            assert.ok((tracks.get("kick")?.notes ?? []).every(tick => noteDynamic(tracks.get("kick").dynamics, tick) === "ghost"), id);
            assert.ok(!tracks.has("hi_hat_closed") && !tracks.has("hi_hat_open"), id);
            for (const note of played) {
                const relativeTick = note.tick - start;
                const origin = number === 11 ? (note.tick < 768 ? 32 : 832)
                    : number === 15 ? 1152 : number === 16 ? 1536 : 0;
                const pattern = number === 10 ? inverted[Math.floor(bar.index / 2)] : regular;
                const handIndex = (note.tick - origin) / 32;
                const accentedBar = !swingBar && number !== 1;
                const phase = number === 11 ? 0 : phases[index][number === 15 ? 0 : number === 16 ? bar.index - 4 : bar.index];
                const accent = accentedBar && handIndex % 4 === phase;
                const expectedHand = swingBar ? "L" : pattern[handIndex % 8];
                const tom = accent && (number === 12 || number === 15 || (number === 16 && bar.index >= 5));
                assert.equal(note.hand, expectedHand, id);
                assert.equal(note.instrument, tom ? (expectedHand === "R" ? "tom_3" : "tom_1") : "snare", id);
                assert.equal(note.dynamic, accent ? "accent" : number === 12 ? "ghost" : "neutral", id + " " + relativeTick);
            }
            const written = bar.voices.flatMap(voice => voice.notes);
            for (const note of written) {
                const handNote = note.refs.find(ref => ref.sticking);
                if (handNote && (!swingBar || handNote.performanceTick % TICKS_PER_BEAT === 32)) assert.ok(note.triplet, id);
            }
            if (number === 11) {
                const rests = written.filter(note => note.triplet && note.rest && !note.hidden);
                assert.deepEqual(rests.map(note => note.writtenTick - start), [[0], [160], [0, 32], []][bar.index], id);
            }
        }
        const events = lessonEvents(lesson, lesson.bpm, [], false);
        assert.deepEqual(events.map(event => [event.offset, event.instrument, event.dynamic]).sort(), lesson.tracks.flatMap(track =>
            track.notes.map(tick => [ticksToSeconds(tick, lesson.bpm), track.instrument, noteDynamic(track.dynamics, tick)])).sort(), id);
    }
});

test("displaced rests, tom dynamics and the Trading Fours return use exact assessment ticks", async () => {
    const entry = new Assessment(await readLesson(displacementEntries[10]), { origin: 1 });
    const trading = new Assessment(await readLesson(displacementEntries[15]), { origin: 1 });
    const hit = (assessment, instrument, tick, velocity) => {
        const audioTime = assessment.origin + ticksToSeconds(tick, assessment.bpm);
        return assessment.recordHit({ instrument, audioTime, originalTimeStamp: audioTime * 1000, source: "midi", velocity });
    };
    for (const [tick, status, dynamic] of [
        [0, "extra", undefined], [32, "on_time", undefined], [64, "on_time", undefined],
        [512, "on_time", undefined], [544, "extra", undefined], [800, "extra", undefined], [832, "on_time", undefined],
    ]) {
        const result = hit(entry, "snare", tick, 90);
        assert.equal(result.status, status);
        assert.equal(result.dynamicsStatus, dynamic);
    }
    for (const [instrument, tick, iteration, dynamic] of [
        ["ride", 1504, 0, undefined], ["snare", 1536, 0, undefined], ["tom_1", 1920, 0, "on_target"],
        ["tom_1", 3040, 0, "on_target"], ["ride", 3072, 1, undefined],
    ]) {
        const result = hit(trading, instrument, tick, 90);
        assert.equal(result.status, "on_time");
        assert.equal(result.expected.iteration, iteration);
        assert.equal(result.expected.tick, tick % (8 * TICKS_PER_BAR));
        assert.equal(result.dynamicsStatus, dynamic);
    }
});

const applicationEntries = BUNDLED_LESSONS.filter(lesson => lesson.group === "Jazz Paradiddles/06 - Musical Application");

test("all 16 Stage 06 lessons preserve their fills, dynamics, orchestration and form", async () => {
    const triplet = [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352];
    const offbeats = [64, 256], motif = [64, 128, 256], full = [32, 64, 128, 224, 256, 320];
    const bpm = [85, 75, 70, 70, 80, 80, 75, 85, 80, 75, 75, 75, 85, 90, 100, 90];
    const lengths = [4, 4, 4, 4, 4, 8, 4, 8, 4, 8, 8, 8, 8, 12, 32, 16];
    const specifications = {
        f1: [swing.slice(0, 4), "RLRR", [0]],
        f2: [triplet.slice(0, 6), "RLRRLL", [0]],
        f3: [triplet, "RLRLRRLRLRLL", [0, 192]],
        f4: [triplet, "RLRRLRLLRLRR", [0, 128, 256]],
        f5: [triplet, "RLRRLLRLRRLL", [0, 96, 192, 288]],
        f6: [swing, "RLRRLRLL", [0, 192]],
    };
    const pad = (instrument, ticks, dynamic = "neutral") => ticks.map(tick => ({ instrument, tick, hand: undefined, dynamic }));
    const snare = (ticks, hands = "L".repeat(ticks.length), dynamic = "neutral") => ticks.map((tick, index) =>
        ({ instrument: "snare", tick, hand: hands[index], dynamic }));
    const fill = (name, start = 0, toms = false, unaccented = "neutral") => {
        const [ticks, hands, accents] = specifications[name];
        return ticks.map((tick, index) => {
            const hand = hands[index];
            const accent = accents.includes(tick);
            const instrument = accent && toms ? (hand === "R" ? "tom_3" : "tom_1") : "snare";
            return { instrument, tick: start + tick, hand, dynamic: accent ? "accent" : unaccented };
        });
    };
    const g = (snareTicks = [], kicks = [], feather = false) => [
        ...pad("ride", ride), ...snare(snareTicks), ...pad("kick", kicks, feather ? "ghost" : undefined),
    ];
    const half = name => [...pad("ride", ride.slice(0, 3)), ...fill(name, 192)];
    const tradingTime = [g(), g(offbeats), g([64, 128, 320]), g([352])];
    const solo = ["f6", "f5", "f3", "f4"];
    const a = [g(), g(offbeats), g(motif), half("f1"), g(), g(offbeats), g([128, 320]), half("f2")];
    const b = [g([], quarterNotes, true), g(offbeats, quarterNotes, true), g([128, 320], [160, 352]), half("f2"),
        g([0, 128, 256]), g([32, 160, 288]), g(), fill("f4", 0, true)];
    const forms = [
        [g(), g(), g(), half("f1")],
        [g(), g(), g(), half("f2")],
        [g(), g(offbeats), g([64, 128]), [...fill("f1", 0, true), ...fill("f2", 192, true)]],
        [g(), g(), g(), fill("f4", 0, true)],
        [g(motif), g(), g([64, 128, 320]), g([352])],
        [g(motif), g(motif), g([96, 160, 288]), g(), g(motif), g([64, 128, 256, 320]), g(offbeats), g([352])],
        [g([0, 128, 256]), g([0, 128, 256]), fill("f4"), fill("f4", 0, true)],
        [g(), g([256]), g(offbeats), g([64, 128, 256, 320]),
            [...pad("ride", ride), ...full.flatMap(tick => snare([tick], "L", offbeats.includes(tick) ? "accent" : "ghost"))],
            g([64, 128, 256, 320]), g([256]), g()],
        [g(offbeats), g([128]), fill("f6"), fill("f3", 0, true)],
        [...tradingTime, ...solo.map(name => fill(name))],
        [...tradingTime, ...solo.map(name => fill(name, 0, true))],
        [g(), g([64]), g(offbeats), g(), snare([0, 64, 192, 256], "RLRL", "ghost"),
            fill("f3", 0, true), fill("f4", 0, true), [...fill("f2", 0, true, "ghost"), ...fill("f1", 192, false, "ghost")]],
        [g(), g(offbeats), g(motif), half("f1"), g(offbeats, [192]), g([128, 320], [160]), half("f2"), fill("f4", 0, true)],
        [g(), g(offbeats), g(motif), half("f1"), g(offbeats, [0, 192]), g([128, 320]), g(offbeats), half("f2"),
            g([160, 352]), g([64, 128, 256, 320]), g(), fill("f4", 0, true)],
        [...a, ...a, ...b, ...a.slice(0, 7), fill("f3", 0, true)],
        [g(offbeats), g(offbeats), g(motif), g(), g(offbeats, [192]), g([128, 320], [160]), g(motif, [320]), g(),
            fill("f6"), fill("f3", 0, true), fill("f4", 0, true), fill("f2"), g(), g([64]), g(offbeats), g()],
    ];
    function sortNotes(notes) {
        return notes.sort((a, b) => a.tick - b.tick || a.instrument.localeCompare(b.instrument));
    }
    assert.equal(applicationEntries.length, 16);
    assert.equal(new Set(BUNDLED_LESSONS.map(lesson => lesson.id)).size, BUNDLED_LESSONS.length);
    for (const [index, entry] of applicationEntries.entries()) {
        const id = "06." + String(index + 1).padStart(2, "0");
        assert.ok(entry.title.startsWith(id + " · "));
        assert.deepEqual(neighboringLessons(entry), { previous: applicationEntries[index - 1], next: applicationEntries[index + 1] });
        const lesson = await readLesson(entry);
        assert.equal(lesson.bpm, bpm[index], id);
        assert.equal(lesson.bars, lengths[index], id);
        assert.equal(lesson.notation.feel, "swing", id);
        assert.equal(forms[index].length, lengths[index], id);
        const actual = lesson.tracks.flatMap(track => track.notes.map((tick, index) => ({
            instrument: track.instrument, tick, hand: track.sticking?.[index], dynamic: noteDynamic(track.dynamics, tick),
        })));
        const expected = forms[index].flatMap((bar, index) => [...bar, ...pad("hi_hat_pedal", pedal)]
            .map(note => ({ ...note, tick: index * TICKS_PER_BAR + note.tick })));
        assert.deepEqual(sortNotes(actual), sortNotes(expected), id);
        const written = lessonNotation(lesson);
        for (const bar of written.bars) {
            const start = bar.index * TICKS_PER_BAR, end = start + TICKS_PER_BAR;
            const scoreNotes = bar.voices.flatMap(voice => voice.notes);
            const byTick = new Map();
            for (const note of scoreNotes) {
                for (const ref of note.refs) {
                    const position = byTick.get(ref.performanceTick);
                    if (position !== undefined) assert.equal(note.writtenTick, position, id + " simultaneous " + ref.instrument);
                    if (ref.performanceTick % TICKS_PER_BEAT === 32) assert.ok(note.triplet, id);
                    byTick.set(ref.performanceTick, note.writtenTick);
                }
            }
            const refs = scoreNotes.flatMap(note => note.refs.map(ref => [ref.instrument, ref.performanceTick]));
            assert.deepEqual(refs.sort(), expected.filter(note => note.tick >= start && note.tick < end)
                .map(note => [note.instrument, note.tick]).sort(), id);
        }
        const events = lessonEvents(lesson, lesson.bpm, [], false);
        assert.deepEqual(events.map(event => [event.offset, event.instrument, event.dynamic]).sort(), expected.map(note =>
            [ticksToSeconds(note.tick, lesson.bpm), note.instrument, note.dynamic]).sort(), id);
    }
    assert.match(applicationEntries[15].title, /Guided Improvisation — Reference Study$/);
});

test("the 32-bar AABA chorus scores and loops twice at its 100 BPM default", async () => {
    const lesson = await readLesson(applicationEntries[14]);
    const assessment = new Assessment(lesson, { origin: 1 });
    const events = lessonEvents(lesson, lesson.bpm, [], false);
    assert.equal(assessment.loopSeconds, 76.8);
    for (let iteration = 0; iteration < 2; iteration++) {
        for (const event of events) {
            const audioTime = assessment.origin + iteration * assessment.loopSeconds + event.offset;
            const result = assessment.recordHit({
                instrument: event.instrument, audioTime, originalTimeStamp: audioTime * 1000, source: "midi",
                velocity: event.dynamic === "accent" ? 85 : 30,
            });
            assert.equal(result.status, "on_time");
            assert.equal(result.expected.iteration, iteration);
            assert.equal(result.expected.dynamic, event.dynamic);
            if (result.dynamicsStatus) assert.equal(result.dynamicsStatus, "on_target");
        }
    }
    assert.equal(scorePractice(assessment, 64).overall.score, 100);
    const boundary = assessment.hits[events.length];
    assert.equal(boundary.instrument, "ride");
    assert.equal(boundary.expected.tick, 0);
});
