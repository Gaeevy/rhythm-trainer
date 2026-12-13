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

const entries = BUNDLED_LESSONS.filter(lesson => lesson.group.startsWith("Jazz Paradiddles/"));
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
