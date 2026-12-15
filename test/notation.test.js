import { BUNDLED_LESSONS } from "../generated/lesson-catalog.js";
import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { validateLesson } from "../src/lesson.js";
import { lessonNotation, NotationError } from "../src/notation/model.js";
import { lessonEvents } from "../src/playback.js";
import { FIXTURE_LESSONS } from "../scripts/fixtures/lessons.js";

const example = (notes = [0, 48], notation = { feel: "straight" }) => ({
    version: 2, title: "Notation test", bpm: 80, time_signature: [4, 4], bars: 1,
    tracks: [{ instrument: "snare", notes }], notation,
});
const references = model => model.bars.flatMap(bar => bar.voices.flatMap(voice => voice.notes.flatMap(note => note.refs)));

test("the middle position changes only its beat, with one shared hand beam and aligned simultaneous hits", () => {
    const ordinary = lessonNotation(FIXTURE_LESSONS["notation-ordinary-swing"]).bars[0].voices[0];
    assert.deepEqual(ordinary.notes.slice(0, 3).map(note => [note.writtenTick, note.durationTicks]), [[0, 48], [48, 48], [96, 96]]);
    assert.deepEqual(ordinary.tuplets, []);
    for (const id of ["notation-middle-triplet", "notation-simultaneous-triplet"]) {
        const [bar] = lessonNotation(FIXTURE_LESSONS[id]).bars;
        const hand = bar.voices.find(voice => voice.notes.some(note => note.refs.some(ref => ref.id === "snare:32")));
        assert.deepEqual(hand.beams, [[0, 1, 2]]);
        assert.deepEqual(hand.tuplets[0].map(index => hand.notes[index]).map(note => [note.writtenTick, note.durationTicks]),
            [[0, 32], [32, 32], [64, 32]]);
        assert.ok(hand.notes[0].refs.some(ref => ref.id === "ride:0"));
        assert.deepEqual(bar.engraving.topTupletTicks, [0]);
        for (const voice of bar.voices) {
            assert.equal(voice.notes.reduce((sum, note) => sum + note.durationTicks, 0), 384);
        }
        assert.equal(bar.voices.flatMap(voice => voice.notes).find(note => note.refs.some(ref => ref.id === "ride:96")).duration, "4");
        if (id === "notation-simultaneous-triplet") {
            const feet = bar.voices.find(voice => voice.id === "feet");
            assert.deepEqual([...feet.hiddenTuplets], [0]);
            assert.ok(feet.notes[1].rest && feet.notes[1].hidden);
            assert.deepEqual(feet.notes[0].refs.map(ref => ref.id), ["kick:0", "hi_hat_pedal:0"]);
        }
    }
});

test("independent straight subdivisions stay binary beside explicit triplets", () => {
    const [bar] = lessonNotation(FIXTURE_LESSONS["notation-independent-grids"]).bars;
    const ride = bar.voices.find(voice => voice.id === "cymbals");
    assert.deepEqual(ride.notes.slice(0, 3).map(note => [note.writtenTick, note.durationTicks]), [[0, 24], [24, 24], [48, 48]]);
    assert.deepEqual(ride.tuplets, []);
    assert.equal(bar.voices.find(voice => voice.id === "drums").tuplets.length, 1);

    const sameVoice = example([0, 48], { feel: "swing" });
    sameVoice.tracks.push({ instrument: "tom_1", notes: [0, 32, 64] });
    const [separate] = lessonNotation(sameVoice).bars;
    assert.deepEqual(separate.voices.find(voice => voice.id === "drums").notes.slice(0, 2).map(note => note.durationTicks), [48, 48]);
    assert.equal(separate.voices.find(voice => voice.id === "tom_1").tuplets.length, 1);
});

test("a quarter-note hand voice stays independent of another hand's triplet", () => {
    const lesson = example([0], { feel: "swing" });
    lesson.tracks.push({ instrument: "ride", notes: [0, 32, 64] });
    const [bar] = lessonNotation(lesson).bars;
    assert.equal(bar.voices.find(voice => voice.id === "drums").notes[0].durationTicks, 96);
    assert.equal(bar.voices.find(voice => voice.id === "cymbals").tuplets.length, 1);
});

test("Trading Fours bar 3 keeps original ticks and a quarter pedal under one beamed hand triplet", async () => {
    const entry = BUNDLED_LESSONS.find(lesson => lesson.id === "jazz-paradiddles-05-16-trading-fours");
    const lesson = JSON.parse(await readFile(new URL(`../lessons/${entry.path}`, import.meta.url)));
    const model = lessonNotation(lesson);
    const { voices, engraving } = model.bars[2];
    const drums = voices.find(voice => voice.id === "drums");
    assert.deepEqual(drums.tuplets, [[1, 2, 3]]);
    assert.deepEqual(drums.beams, drums.tuplets);
    assert.deepEqual(drums.notes.slice(1, 4).map(note => [note.refs[0].id, note.writtenTick, note.durationTicks]),
        [["ride:864", 864, 32], ["snare:896", 896, 32], ["ride:928", 928, 32]]);
    assert.equal(voices.find(voice => voice.id === "feet").notes.find(note => note.writtenTick === 864).duration, "4");
    assert.deepEqual(engraving.topTupletTicks, [864]);
    assert.deepEqual(references(model).map(ref => ref.id).sort(),
        lesson.tracks.flatMap(track => track.notes.map(tick => `${track.instrument}:${tick}`)).sort());
});

test("version 1 remains unchanged and version 2 metadata is strict", () => {
    const lesson = example(); delete lesson.notation; lesson.version = 1;
    assert.equal(validateLesson(lesson), lesson);
    assert.throws(() => validateLesson({ ...lesson, notation: { feel: "swing" } }), /not supported/);
    for (const notation of [null, [], {}, { feel: "classic" }, { feel: "swing", ratio: 3 }, { feel: "straight", triplets: null }]) {
        assert.throws(() => validateLesson({ ...example(), notation }), /lesson.notation/);
    }
    const missing = example(); delete missing.notation;
    assert.throws(() => validateLesson(missing), /notation: is required/);
});

test("swing maps performed tick 64 to written tick 48 exactly once", () => {
    const lesson = example([0, 64], { feel: "swing" });
    const original = structuredClone(lesson);
    const model = lessonNotation(lesson);
    assert.deepEqual(references(model).map(ref => [ref.writtenTick, ref.performanceTick]), [[0, 0], [48, 64]]);
    assert.deepEqual(lesson, original);
    assert.deepEqual(lessonNotation(lesson), model);
});

test("literal triplets are not mistaken for swing and explicit hints preserve the rest", () => {
    const literal = example([32, 64]); literal.version = 1; delete literal.notation;
    assert.deepEqual(references(lessonNotation(literal)).map(ref => ref.writtenTick), [32, 64]);
    const lesson = example([32, 64], { feel: "swing", triplets: [{ instrument: "snare", tick: 32 }] });
    const voice = lessonNotation(lesson).bars[0].voices[0];
    assert.deepEqual(voice.tuplets, [[0, 1, 2]]);
    assert.equal(voice.notes[0].rest, true);
    assert.deepEqual(voice.notes.slice(0, 3).map(note => note.durationTicks), [32, 32, 32]);
    assert.deepEqual(references(lessonNotation(lesson)).map(ref => ref.writtenTick), [32, 64]);
    assert.deepEqual(lessonNotation(example([32, 64], { feel: "swing" })).bars[0].voices[0].tuplets, [[0, 1, 2]]);
});

test("invalid, duplicate and incompatible triplet references fail before playback", () => {
    const hint = { instrument: "snare", tick: 32 };
    for (const triplets of [[null], [{ ...hint, instrument: "kick" }], [{ ...hint, tick: 16 }], [hint, { ...hint, tick: 64 }], [{ ...hint, duration: 8 }]]) {
        assert.throws(() => validateLesson(example([32, 64], { feel: "swing", triplets })), /notation/);
    }
    assert.throws(() => validateLesson(example([0, 48], { feel: "swing", triplets: [{ instrument: "snare", tick: 0 }] })), /three eighth-note triplets/);
});

test("bars and voices cover four beats with simultaneous notes, empty tracks/bars, and final sixteenth", () => {
    const lesson = example([0, 360]); lesson.bars = 2;
    lesson.tracks.push({ instrument: "ride", notes: [0] }, { instrument: "kick", notes: [0, 336] }, { instrument: "tom_1", notes: [] });
    const model = lessonNotation(lesson);
    for (const bar of model.bars) for (const voice of bar.voices) {
        assert.equal(voice.notes.reduce((sum, note) => sum + note.durationTicks, 0), 384);
    }
    assert.equal(model.bars[1].voices.every(voice => voice.notes.every(note => note.rest)), true);
    assert.equal(references(model).length, 5);
    assert.equal(new Set(references(model).map(ref => ref.id)).size, 5);
    assert.equal(references(model).filter(ref => ref.performanceTick === 0).length, 3);
    assert.equal(references(model).find(ref => ref.performanceTick === 360).writtenTick, 360);
});

test("unsupported rhythms remain playable but notation fails without rounding or discarding", () => {
    const lesson = example([0, 383]);
    validateLesson(lesson);
    assert.throws(() => lessonNotation(lesson), NotationError);
    assert.deepEqual(lesson.tracks[0].notes, [0, 383]);
});

test("straight eighths/sixteenths get beat-local beams and sorted references", () => {
    const voice = lessonNotation(example([0, 24, 48, 72, 96, 144])).bars[0].voices[0];
    assert.deepEqual(voice.beams, [[0, 1, 2, 3], [4, 5]]);
    assert.deepEqual(voice.notes.slice(0, 4).map(note => note.duration), ["16", "16", "16", "16"]);
});

test("migrated lessons preserve all scheduled events and note identities from before notation", async () => {
    const originals = JSON.parse(await readFile(new URL("./fixtures/notation-originals.json", import.meta.url)));
    for (const [id, original] of Object.entries(originals)) {
        const migrated = JSON.parse(await readFile(new URL(`../lessons/${BUNDLED_LESSONS.find(lesson => lesson.id === id).path}`, import.meta.url)));
        validateLesson(migrated);
        for (const bpm of [60, 96, 180]) assert.deepEqual(lessonEvents(migrated, bpm), lessonEvents(original, bpm));
        const refs = references(lessonNotation(migrated));
        assert.deepEqual(refs.map(ref => ref.id).sort(), original.tracks.flatMap(track => track.notes.map(tick => `${track.instrument}:${tick}`)).sort());
        for (const bar of lessonNotation(migrated).bars) for (const voice of bar.voices) {
            assert.equal(voice.notes.reduce((sum, note) => sum + note.durationTicks, 0), 384);
        }
    }
});

test("Californication isolates the pickup before adding the open hi-hat", async () => {
    const [pickup, groove] = await Promise.all(["californication", "californication-verse-02"].map(async id => {
        const { path } = BUNDLED_LESSONS.find(lesson => lesson.id === id);
        return JSON.parse(await readFile(new URL(`../lessons/${path}`, import.meta.url)));
    }));
    assert.equal(pickup.bpm, 60);
    const notes = (lesson, instrument) => lesson.tracks.find(track => track.instrument === instrument).notes;
    assert.deepEqual(notes(pickup, "kick"), [0, 192]);
    assert.deepEqual(notes(pickup, "snare"), [96, 168, 180, 288, 360, 372]);
    assert.deepEqual(notes(groove, "hi_hat_open"), [288]);
    assert.equal(notes(groove, "hi_hat_closed").includes(288), false);
    assert.equal(notes(groove, "hi_hat_closed").includes(336), true);
    assert.deepEqual(notes(groove, "snare").slice(-3), [288, 360, 372]);
});

test("quarter rests combine into aligned half/bar rests without moving later beams or tuplets", () => {
    const lesson = example([0]); lesson.bars = 2;
    const model = lessonNotation(lesson);
    assert.deepEqual(model.bars[0].voices[0].notes.map(note => note.duration), ["4", "4r", "2r"]);
    assert.deepEqual(model.bars[1].voices[0].notes.map(note => [note.duration, note.durationTicks]), [["1r", 384]]);
    const sparse = lessonNotation(example([224, 256], { feel: "swing", triplets: [{ instrument: "snare", tick: 224 }] }));
    const voice = sparse.bars[0].voices[0];
    assert.equal(voice.notes[0].duration, "2r");
    assert.deepEqual(voice.tuplets, [[1, 2, 3]]);
    assert.equal(voice.notes[voice.tuplets[0][0]].writtenTick, 192);
});

test("thirty-seconds and sixteenth triplets retain exact ticks and partition each bar", () => {
    for (const notes of [[0, 12, 24, 36, 48, 60, 72, 84, 372], [0, 16, 32, 48, 64, 80], [0, 48, 80]]) {
        const model = lessonNotation(example(notes));
        assert.deepEqual(references(model).map(ref => ref.performanceTick), notes);
        assert.equal(model.bars[0].voices[0].notes.reduce((sum, note) => sum + note.durationTicks, 0), 384);
    }
    const thirtySeconds = lessonNotation(example([0, 12, 372])).bars[0].voices[0];
    assert.equal(thirtySeconds.notes[0].duration, "32");
    const triplets = lessonNotation(example([0, 16, 32, 48, 64, 80])).bars[0].voices[0];
    assert.deepEqual(triplets.tuplets, [[0, 1, 2], [3, 4, 5]]);
    assert.equal(triplets.notes[0].duration, "16");
});

test("explicit sixteenth triplets retain rests, allow separate half-beat groups and reject overlaps", () => {
    const hints = [{ instrument: "snare", tick: 48, unit: 16 }];
    const voice = lessonNotation(example([0, 48, 80], { feel: "straight", triplets: hints })).bars[0].voices[0];
    assert.deepEqual(voice.tuplets, [[1, 2, 3]]);
    assert.equal(voice.notes[2].rest, true);
    assert.deepEqual(voice.notes.slice(1, 4).map(note => note.durationTicks), [16, 16, 16]);
    for (const triplets of [
        [...hints, { instrument: "snare", tick: 80, unit: 16 }],
        [...hints, { instrument: "snare", tick: 0, unit: 8 }],
        [{ instrument: "snare", tick: 0, unit: 32 }],
    ]) assert.throws(() => validateLesson(example([0, 48, 80], { feel: "straight", triplets })), /notation/);
    assert.throws(() => validateLesson(example([0, 24], { feel: "straight", triplets: [{ instrument: "snare", tick: 0, unit: 16 }] })), /sixteenth-note triplets/);
});

test("all twelve instruments and sixteen bars preserve independent references including hi-hat collisions", async () => {
    const { DRUM_KEY } = await import("../src/notation/drum-key.js");
    const lesson = example(); lesson.bars = 16;
    lesson.tracks = Object.keys(DRUM_KEY).map(instrument => ({ instrument, notes: [0, 6144 - 12] }));
    const model = lessonNotation(lesson);
    assert.equal(model.bars.length, 16);
    assert.equal(references(model).length, 24);
    assert.equal(new Set(references(model).map(ref => ref.id)).size, 24);
    for (const bar of model.bars) for (const voice of bar.voices) {
        assert.equal(voice.notes.reduce((sum, note) => sum + note.durationTicks, 0), 384);
    }
    const originals = JSON.parse(await readFile(new URL("./fixtures/notation-originals.json", import.meta.url)));
    assert.equal(Object.keys(originals).length, 7, "Unchanged pre-migration lessons have comparison fixtures");
});


test("Swing retains literal finer subdivisions without swinging or rounding them twice", () => {
    const lesson = example([0, 64, 96, 108, 120, 144, 168], { feel: "swing" });
    const refs = references(lessonNotation(lesson));
    assert.deepEqual(refs.map(ref => ref.writtenTick), [0, 48, 96, 108, 120, 144, 168]);
    assert.deepEqual(refs.map(ref => ref.performanceTick), lesson.tracks[0].notes);
    assert.throws(() => lessonNotation(example([0, 24, 64], { feel: "swing" })), /unsupported rhythm/);
});

test("cymbals and drums retain their own rhythms, stems and beams", async () => {
    for (const id of ["swing-exercise-07", "swing-exercise-13"]) {
        const entry = BUNDLED_LESSONS.find(lesson => lesson.id === id);
        const lesson = JSON.parse(await readFile(new URL(`../lessons/${entry.path}`, import.meta.url)));
        const bar = lessonNotation(lesson).bars[0];
        assert.equal(bar.voices.length, 2);
        const cymbals = bar.voices.find(voice => voice.id === "cymbals");
        const drums = bar.voices.find(voice => voice.id === "drums");
        assert.equal(cymbals.stem, 1);
        assert.equal(drums.stem, -1);
        assert.ok(cymbals.notes.flatMap(note => note.refs).every(ref => ref.instrument === "ride"));
        assert.ok(drums.notes.flatMap(note => note.refs).every(ref => ref.instrument !== "ride"));
        if (id === "swing-exercise-07") {
            const rideBeat3 = cymbals.notes.find(note => note.writtenTick === 192);
            assert.equal(rideBeat3.duration, "4", "Offbeat snare must not turn the ride quarter into an eighth");
            assert.deepEqual(drums.notes.find(note => note.writtenTick === 240).refs.map(ref => ref.performanceTick), [256]);
        }

    }
});

test("incompatible grids keep separate voices without changing events", () => {
    for (const instrument of ["kick", "ride"]) {
        const lesson = example([0, 32, 64], { feel: "straight", triplets: [{ instrument: "snare", tick: 0 }] });
        lesson.tracks.push({ instrument, notes: [0, 48] });
        const original = structuredClone(lesson);
        const model = lessonNotation(lesson);
        assert.equal(model.bars[0].voices.length, 2);
        assert.equal(references(model).length, 5);
        assert.equal(new Set(references(model).map(ref => ref.id)).size, 5);
        assert.deepEqual(lesson, original);
    }
});

test("dense song grooves combine their notation without added rest clutter", async () => {
    for (const id of ["fascination-street", "californication", "chop-suey", "placebo-come-undone"]) {
        const entry = BUNDLED_LESSONS.find(lesson => lesson.id === id);
        const lesson = JSON.parse(await readFile(new URL(`../lessons/${entry.path}`, import.meta.url)));
        const model = lessonNotation(lesson);
        assert.ok(model.bars.every(bar => bar.voices.length === 1 && bar.voices[0].stem === -1), id);
        const rests = model.bars.flatMap(bar => bar.voices[0].notes.filter(note => note.rest));
        assert.equal(rests.length, { "fascination-street": 0, californication: 0, "chop-suey": 0, "placebo-come-undone": 2 }[id], id);
        assert.deepEqual(references(model).map(ref => ref.id).sort(),
            lesson.tracks.flatMap(track => track.notes.map(tick => `${track.instrument}:${tick}`)).sort());
    }
});

test("straight quarter-note ride also stays independent from offbeat snare", () => {
    const lesson = example([48]);
    lesson.tracks.unshift({ instrument: "ride", notes: [0, 96, 192, 288] });
    const model = lessonNotation(lesson);
    assert.equal(model.bars[0].voices.length, 2);
    const ride = model.bars[0].voices.find(voice => voice.id === "cymbals");
    assert.ok(ride.notes.every(note => note.duration === "4"));
});

test("mixed binary durations remove subdivision rests within a beat-local beam", () => {
    for (const [hits, durations] of [
        [[0, 48, 72], ["8", "16", "16"]],
        [[0, 24, 48], ["16", "16", "8"]],
        [[0, 24, 72], ["16", "16", "16r", "16"]],
        [[24, 48, 72], ["16r", "16", "16", "16"]],
        [[0, 12, 48, 72], ["32", "32", "16r", "16", "16"]],
    ]) {
        const lesson = example(hits);
        const original = structuredClone(lesson);
        const voice = lessonNotation(lesson).bars[0].voices[0];
        const beat = voice.notes.filter(note => note.writtenTick < 96);
        assert.deepEqual(beat.map(note => note.duration), durations);
        assert.equal(beat.reduce((sum, note) => sum + note.durationTicks, 0), 96);
        assert.deepEqual(voice.beams[0], beat.map((_, index) => index));
        assert.deepEqual(beat.flatMap(note => note.refs.map(ref => ref.performanceTick)), hits);
        assert.deepEqual(lesson, original);
    }
});

test("mixed durations never absorb a triplet rest or cross beat boundaries", () => {
    const triplet = lessonNotation(example([0, 64], { feel: "straight", triplets: [{ instrument: "snare", tick: 0 }] }));
    assert.deepEqual(triplet.bars[0].voices[0].notes.slice(0, 3).map(note => note.duration), ["8", "8r", "8"]);
    const model = lessonNotation(example([72, 96, 144, 168]));
    for (const note of model.bars[0].voices[0].notes) {
        if (note.durationTicks <= 96) assert.ok(note.writtenTick % 96 + note.durationTicks <= 96);
    }
    assert.deepEqual(references(model).map(ref => ref.performanceTick), [72, 96, 144, 168]);
});

test("Swing splits mixed-pad beams while keeping a shared pad beamed through simultaneous hits", () => {
    const lesson = example([0, 96, 160], { feel: "swing" });
    lesson.tracks.push({ instrument: "kick", notes: [64, 192, 256] });
    const original = structuredClone(lesson);
    const voice = lessonNotation(lesson).bars[0].voices[0];
    assert.deepEqual(voice.beams.map(group => group.map(index => voice.notes[index].writtenTick)), [[96, 144], [192, 240]]);
    assert.equal(voice.notes.reduce((sum, note) => sum + note.durationTicks, 0), 384);
    assert.deepEqual(lesson, original);

    const straight = structuredClone(lesson);
    straight.notation.feel = "straight";
    for (const track of straight.tracks) track.notes = track.notes.map(tick => tick % 96 === 64 ? tick - 16 : tick);
    assert.equal(lessonNotation(straight).bars[0].voices[0].beams.length, 3);

    const chords = example([0, 64], { feel: "swing" });
    chords.tracks.push({ instrument: "kick", notes: [0, 64] });
    assert.equal(lessonNotation(chords).bars[0].voices[0].beams.length, 1);
    chords.tracks[1].notes = [0];
    assert.deepEqual(lessonNotation(chords).bars[0].voices[0].beams, [[0, 1]]);

    const changing = example([0, 24], { feel: "swing" });
    changing.tracks.push({ instrument: "kick", notes: [24, 48] });
    assert.deepEqual(lessonNotation(changing).bars[0].voices[0].beams, [[0, 1]]);
});

test("Swing beams a complete triplet across pads and keeps an empty slot visible", () => {
    const lesson = example([0, 64], { feel: "swing", triplets: [{ instrument: "snare", tick: 0 }] });
    let voice = lessonNotation(lesson).bars[0].voices[0];
    assert.deepEqual(voice.beams, [[0, 1, 2]]);
    assert.equal(voice.notes[1].rest, true);
    assert.ok(!voice.notes[1].hidden);
    lesson.tracks.push({ instrument: "tom_1", notes: [32] });
    voice = lessonNotation(lesson).bars[0].voices[0];
    assert.deepEqual(voice.beams, [[0, 1, 2]]);
    assert.deepEqual(voice.tuplets, [[0, 1, 2]]);
    assert.deepEqual(voice.notes.flatMap(note => note.refs.map(ref => ref.performanceTick)), [0, 32, 64]);
});

test("a Swing fill joins complementary triplets and preserves independent ride quarters", async () => {
    const entry = BUNDLED_LESSONS.find(lesson => lesson.id === "jazz-paradiddle-05");
    const lesson = JSON.parse(await readFile(new URL(`../lessons/${entry.path}`, import.meta.url)));
    const model = lessonNotation(lesson);
    const [ride, drums] = model.bars[1].voices;
    assert.deepEqual(ride.notes.filter(note => !note.rest).map(note => note.duration), ["4", "4"]);
    assert.deepEqual(ride.tuplets, []);
    assert.deepEqual(drums.beams, drums.tuplets);
    assert.equal(drums.tuplets.length, 3);
    assert.deepEqual(drums.notes.filter(note => note.rest && !note.hidden).map(note => note.writtenTick), [480]);
    const lastTriplet = drums.tuplets.at(-1).map(index => drums.notes[index].refs);
    assert.deepEqual(lastTriplet.map(refs => refs.map(ref => ref.instrument)),
        [["snare"], ["snare"], ["crash_1"]]);
    assert.deepEqual(model.bars[1].voices.find(voice => voice.id === "feet").notes.filter(note => !note.rest)
        .map(note => note.duration), ["4", "4"]);
    assert.deepEqual(lastTriplet.flat().map(ref => ref.sticking).filter(Boolean), ["R", "L", "L"]);
    for (const voice of model.bars[1].voices) {
        assert.equal(voice.notes.reduce((sum, note) => sum + note.durationTicks, 0), 384);
    }
    assert.deepEqual(references(model).map(ref => ref.id).sort(),
        lesson.tracks.flatMap(track => track.notes.map(tick => `${track.instrument}:${tick}`)).sort());
});

test("joining a sixteenth triplet keeps later cymbal tuplets and beams indexed correctly", () => {
    const lesson = example([0, 16], { feel: "swing", triplets: [
        { instrument: "snare", tick: 0, unit: 16 },
        { instrument: "crash_1", tick: 32, unit: 16 },
        { instrument: "crash_1", tick: 240, unit: 16 },
    ] });
    lesson.tracks.push({ instrument: "crash_1", notes: [32, 240, 272] }, { instrument: "ride", notes: [96] });
    const { voices } = lessonNotation(lesson).bars[0];
    const cymbals = voices.find(voice => voice.id === "cymbals");
    const drums = voices.find(voice => voice.id === "drums");
    assert.equal(cymbals.notes[0].duration, "8r");
    assert.equal(cymbals.notes[0].hidden, true);
    assert.deepEqual(drums.tuplets[0].map(index => drums.notes[index].refs[0].performanceTick), [0, 16, 32]);
    assert.deepEqual(cymbals.tuplets[0].map(index => cymbals.notes[index].writtenTick), [240, 256, 272]);
    assert.deepEqual(cymbals.beams, cymbals.tuplets);
});

test("the bar marks only non-overlapping swing triplets for top alignment", () => {
    const lesson = example([0, 64, 96, 128], { feel: "swing", triplets: [
        { instrument: "snare", tick: 0 },
        { instrument: "snare", tick: 96 },
        { instrument: "crash_1", tick: 0, unit: 16 },
    ] });
    lesson.tracks.push({ instrument: "crash_1", notes: [0, 16] }, { instrument: "ride", notes: [192] });
    const [bar] = lessonNotation(lesson).bars;
    assert.equal(bar.voices.reduce((count, voice) => count + voice.tuplets.length, 0), 3);
    assert.deepEqual(bar.engraving.topTupletTicks, [96]);
});

test("the bar marks every open hi-hat and the first closed hi-hat in each run", () => {
    const lesson = example([0]);
    lesson.bars = 2;
    lesson.tracks.push(
        { instrument: "hi_hat_closed", notes: [0, 24, 96, 120, 384, 408] },
        { instrument: "hi_hat_open", notes: [48, 72] },
    );
    const [first, second] = lessonNotation(lesson).bars;
    assert.deepEqual(first.engraving.articulationNoteIds, [
        "hi_hat_closed:0", "hi_hat_open:48", "hi_hat_open:72", "hi_hat_closed:96",
    ]);
    assert.deepEqual(second.engraving.articulationNoteIds, ["hi_hat_closed:384"]);
});

test("inactive voice rests hide only after its last hit while another voice plays", () => {
    const lesson = example([48, 192]);
    lesson.bars = 3;
    lesson.tracks.push({ instrument: "ride", notes: [0, 96, 384] });
    const original = structuredClone(lesson);
    const model = lessonNotation(lesson);
    const ride = model.bars[0].voices.find(voice => voice.id === "cymbals");
    assert.equal(ride.notes.find(note => note.writtenTick === 192).hidden, true, "Trailing half rest is redundant beside snare");
    const drums = model.bars[0].voices.find(voice => voice.id === "drums");
    assert.ok(drums.notes.filter(note => note.rest).every(note => !note.hidden), "Leading/internal rests and shared silence stay visible");
    assert.equal(model.bars[1].voices.find(voice => voice.id === "drums").notes[0].hidden, true, "A silent voice's full bar rest hides");
    assert.ok(model.bars[2].voices.every(voice => voice.notes.every(note => !note.hidden)), "An entirely silent bar stays readable");
    for (const bar of model.bars) for (const voice of bar.voices) {
        assert.equal(voice.notes.reduce((sum, note) => sum + note.durationTicks, 0), 384);
    }
    assert.deepEqual(references(model).map(ref => ref.id).sort(), lesson.tracks.flatMap(track => track.notes.map(tick => `${track.instrument}:${tick}`)).sort());
    assert.deepEqual(lesson, original);
});

test("trailing explicit triplet rests remain visible beside another active voice", () => {
    const lesson = example([0], { feel: "swing", triplets: [{ instrument: "snare", tick: 0 }] });
    lesson.tracks.push({ instrument: "ride", notes: [0, 96, 192, 288] });
    const voice = lessonNotation(lesson).bars[0].voices.find(voice => voice.id === "drums");
    assert.ok(voice.notes.filter(note => note.triplet && note.rest).every(note => !note.hidden));
    assert.ok(voice.notes.some(note => note.hidden));
});

test("Swing shows one common rest where both voices pause", () => {
    const lesson = example([0, 192], { feel: "swing" });
    lesson.tracks.push({ instrument: "ride", notes: [0, 192] });
    const { voices } = lessonNotation(lesson).bars[0];
    for (const tick of [96, 288]) {
        const rests = voices.flatMap(voice => voice.notes.filter(note => note.rest && note.writtenTick === tick));
        assert.equal(rests.length, 2);
        assert.equal(rests.filter(note => !note.hidden).length, 1);
    }
});

test("Swing keeps the leading eighth rest when no other voice marks that beat", () => {
    const lesson = example([64], { feel: "swing" });
    lesson.tracks.push({ instrument: "ride", notes: [96] });
    const drums = lessonNotation(lesson).bars[0].voices.find(voice => voice.id === "drums");
    assert.equal(drums.notes[0].duration, "8r");
    assert.ok(!drums.notes[0].hidden);
});

test("Swing keeps paired snare notes beamed and hides a quarter rest covered by the ride", async () => {
    const entry = BUNDLED_LESSONS.find(lesson => lesson.id === "swing-exercise-08");
    const lesson = JSON.parse(await readFile(new URL(`../lessons/${entry.path}`, import.meta.url)));
    const { voices } = lessonNotation(lesson).bars[0];
    const ride = voices.find(voice => voice.id === "cymbals");
    const drums = voices.find(voice => voice.id === "drums");
    assert.equal(ride.notes.find(note => note.writtenTick === 192).duration, "4");
    const rest = drums.notes.find(note => note.writtenTick === 192);
    assert.equal(rest.duration, "4r");
    assert.equal(rest.hidden, true);
    assert.deepEqual(drums.beams.map(group => group.map(index => drums.notes[index].writtenTick)), [[96, 144]]);
    assert.deepEqual(drums.beams[0].map(index => drums.notes[index].refs.map(ref => ref.instrument)),
        [["hi_hat_pedal", "snare"], ["snare"]]);

    const rideTrack = lesson.tracks.find(track => track.instrument === "ride");
    rideTrack.notes = rideTrack.notes.filter(tick => tick !== 192);
    const drumsWithoutRide = lessonNotation(lesson).bars[0].voices.find(voice => voice.id === "drums");
    assert.ok(!drumsWithoutRide.notes.find(note => note.writtenTick === 192).hidden);
});

test("Swing hides a half rest before a crash when the other voice fills both beats", async () => {
    const entry = BUNDLED_LESSONS.find(lesson => lesson.id === "paradiddle-diddle-04");
    const lesson = JSON.parse(await readFile(new URL(`../lessons/${entry.path}`, import.meta.url)));
    const cymbals = model => model.bars[0].voices.find(voice => voice.id === "cymbals").notes;
    const notes = cymbals(lessonNotation(lesson));
    assert.equal(notes[0].duration, "2r");
    assert.equal(notes[0].hidden, true);
    assert.equal(notes[1].refs[0].performanceTick, 192);

    const snare = lesson.tracks.find(track => track.instrument === "snare");
    const drop = snare.notes.indexOf(64);
    snare.notes.splice(drop, 1);
    snare.sticking = snare.sticking.slice(0, drop) + snare.sticking.slice(drop + 1);
    const withGap = lessonNotation(lesson);
    assert.equal(cymbals(withGap)[0].duration, "2r");
    assert.ok(!cymbals(withGap)[0].hidden);
    const tripletRest = withGap.bars[0].voices.find(voice => voice.id === "drums").notes[2];
    assert.ok(tripletRest.triplet && tripletRest.rest && !tripletRest.hidden);
});

test("Swing hides eighth rests before a tom or crash offbeat when the other voice marks the beat", async () => {
    const entry = BUNDLED_LESSONS.find(lesson => lesson.id === "jazz-fill-03");
    const lesson = JSON.parse(await readFile(new URL(`../lessons/${entry.path}`, import.meta.url)));
    const { voices } = lessonNotation(lesson).bars[3];
    for (const [id, tick, instrument] of [["drums", 1344, "tom_1"], ["cymbals", 1440, "crash_1"]]) {
        const voice = voices.find(part => part.id === id);
        const rest = voice.notes.find(note => note.writtenTick === tick);
        assert.equal(rest.duration, "8r");
        assert.equal(rest.hidden, true);
        const upbeat = voice.notes[voice.notes.indexOf(rest) + 1];
        assert.deepEqual(upbeat.refs.map(ref => [ref.instrument, ref.performanceTick]), [[instrument, tick + 64]]);
        assert.equal(voice.notes.reduce((sum, note) => sum + note.durationTicks, 0), 384);
    }
});

test("rests before a crash clear the lower voice while retaining their duration", () => {
    const lesson = example([64, 256], { feel: "swing" });
    lesson.tracks.push({ instrument: "ride", notes: [96] }, { instrument: "crash_1", notes: [352] });
    const cymbals = lessonNotation(lesson).bars[0].voices.find(voice => voice.id === "cymbals");
    assert.deepEqual(cymbals.notes.filter(note => note.hidden).map(note => note.writtenTick), [192]);
    const eighthRest = cymbals.notes.find(note => note.writtenTick === 288);
    assert.equal(eighthRest.duration, "8r");
    assert.deepEqual(eighthRest.keys, ["g/5"]);
    assert.equal(cymbals.notes.reduce((sum, note) => sum + note.durationTicks, 0), 384);
});
