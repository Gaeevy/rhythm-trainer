import { TICKS_PER_BEAT, BEATS_PER_BAR, TICKS_PER_EIGHTH, TICKS_PER_EIGHTH_TRIPLET } from "../music-time.js";
import { validateLesson } from "../lesson.js";
import { noteDynamic } from "../dynamics.js";
import { DRUM_KEY, VOICE } from "./drum-key.js";
import { applyEngravingRules, joinComplementaryTriplets } from "./engraving-rules.js";
import { compactRests, NotationError, writeBeat } from "./rhythm.js";
import { EIGHTH_NOTE, tripletUnit } from "./metadata.js";

export { NotationError };

function prepareNotation(lesson) {
    let noteCount = 0;
    const tracks = new Map();
    const beats = [];
    for (const { instrument, notes, sticking, dynamics } of lesson.tracks) {
        const staff = DRUM_KEY[instrument];
        const refs = notes.map((performanceTick, noteIndex) => {
            const dynamic = noteDynamic(dynamics, performanceTick);
            return {
                instrument, performanceTick, noteIndex, sticking: sticking?.[noteIndex],
                dynamicMark: dynamic === "neutral" ? undefined : dynamic,
                id: `${instrument}:${performanceTick}`, key: staff.key,
            };
        });
        tracks.set(instrument, { staff, refs, hints: [] });
        for (const ref of refs) beatAtTick(beats, ref.performanceTick).hits.push(ref);
        noteCount += refs.length;
    }
    for (const hint of lesson.notation?.triplets ?? []) {
        tracks.get(hint.instrument).hints.push(hint);
        beatAtTick(beats, hint.tick).beatHints.push(hint);
    }
    const feel = lesson.version === 2 ? lesson.notation.feel : "straight";
    return { title: lesson.title, feel, barCount: lesson.bars, tracks, beats, noteCount };
}

const EMPTY_BEAT = { hits: [], beatHints: [] };

function beatAtTick(beats, tick) {
    const index = Math.floor(tick / TICKS_PER_BEAT);
    return beats[index] ??= { hits: [], beatHints: [] };
}

const isMiddleTriplet = ref => ref.performanceTick % TICKS_PER_BEAT === TICKS_PER_EIGHTH_TRIPLET;

function sharedTripletBeats(beats, parts) {
    for (const [index, beat] of beats.entries()) {
        if (!beat?.hits.some(hit => isMiddleTriplet(hit)
            && !beat.beatHints.some(hint => hint.instrument === hit.instrument && tripletUnit(hint) !== EIGHTH_NOTE
                && hint.tick % TICKS_PER_BEAT < TICKS_PER_EIGHTH))) continue;

        const hands = [], feet = [];
        for (const [id, part] of parts) {
            const voice = part.beats[index];
            if (!voice?.hits.length || voice.hits.some(hit => hit.performanceTick % TICKS_PER_EIGHTH_TRIPLET)
                || voice.beatHints.some(hint => tripletUnit(hint) !== EIGHTH_NOTE)) continue;
            for (const foot of [false, true]) {
                const hits = voice.hits.filter(hit => Boolean(DRUM_KEY[hit.instrument].foot) === foot);
                if (!hits.length) continue;
                const hints = voice.beatHints.filter(hint => Boolean(DRUM_KEY[hint.instrument].foot) === foot);
                const triplet = hints.length > 0 || hits.some(hit => hit.performanceTick % TICKS_PER_BEAT);
                (foot ? feet : hands).push({ id, hits, hints, triplet, voice });
            }
        }
        const tripletHands = hands.filter(group => group.triplet);
        const handVoice = tripletHands.find(group => group.id === VOICE.DRUMS)?.id ?? tripletHands[0]?.id;
        for (const { hits, hints, voice } of [...hands, ...feet]) {
            voice.hits = voice.hits.filter(hit => !hits.includes(hit));
            voice.beatHints = voice.beatHints.filter(hint => !hints.includes(hint));
            voice.padding = true;
        }
        for (const group of [...hands, ...feet]) {
            const { id, hits, hints, triplet } = group;
            const separateFeet = feet.includes(group) && (hands.some(hand => hand.id === id) || (triplet && handVoice));
            const destination = separateFeet ? VOICE.FEET : tripletHands.includes(group) ? handVoice : id;
            if (!parts.has(destination)) parts.set(destination, { beats: [], stem: -1 });
            const voice = beatAtTick(parts.get(destination).beats, index * TICKS_PER_BEAT);
            voice.hits.push(...hits);
            voice.beatHints.push(...hints);
            voice.sharedTriplet = triplet || voice.sharedTriplet;
            if (destination === handVoice && feet.length && hands.every(hand => hand.triplet)) voice.stem = 1;
        }
    }
}

/**
 * Build a notation model without changing lesson ticks or note identities.
 * The strategy defines how instruments map to voices. lessonNotation selects it.
 */
function convertLesson({ title, feel, barCount, tracks, beats: allBeats, noteCount }, strategy = "default") {
    const parts = new Map();
    for (const [instrument, { staff, refs, hints }] of tracks) {
        let id = staff.voice;
        if (strategy === VOICE.COMBINED) id = VOICE.COMBINED;
        if (strategy === "separateTuplets" && (hints.length || (feel === "swing" && refs.some(isMiddleTriplet)))) id = instrument;
        if (!parts.has(id)) parts.set(id, {
            beats: [], stem: id !== VOICE.COMBINED && staff.voice === VOICE.CYMBALS ? 1 : -1,
        });
        const { beats } = parts.get(id);
        for (const ref of refs) beatAtTick(beats, ref.performanceTick).hits.push(ref);
        for (const hint of hints) beatAtTick(beats, hint.tick).beatHints.push(hint);
    }
    if (feel === "swing") sharedTripletBeats(allBeats, parts);
    const bars = Array.from({ length: barCount }, (_, index) => ({ index, voices: [] }));
    for (const [id, { beats, stem }] of parts) {
        // A voice with no hits in the lesson adds no rests to the score.
        if (!beats.length) continue;
        for (const bar of bars) {
            const firstBeat = bar.index * BEATS_PER_BAR;
            if (id === VOICE.FEET && !beats.slice(firstBeat, firstBeat + BEATS_PER_BAR).some(beat => beat?.hits.length)) continue;
            const voice = { id, stem, notes: [], beams: [], tuplets: [] };
            for (let beat = 0; beat < BEATS_PER_BAR; beat++) {
                const index = firstBeat + beat;
                const { hits, beatHints, sharedTriplet, padding, stem: beatStem } = beats[index] ?? EMPTY_BEAT;
                writeBeat(voice, { start: index * TICKS_PER_BEAT, hits, beatHints, feel, sharedTriplet,
                    stem: beatStem,
                    padding: !hits.length && (padding || id === VOICE.FEET),
                    location: `${id}, bar ${bar.index + 1}, beat ${beat + 1}`,
                });
            }
            bar.voices.push({ ...voice, ...compactRests(voice) });
        }
    }
    const refs = bars.flatMap(bar => bar.voices.flatMap(voice => voice.notes.flatMap(note => note.refs)));
    if (refs.length !== noteCount || new Set(refs.map(ref => ref.id)).size !== noteCount) {
        throw new NotationError("Notation must reference every lesson note exactly once");
    }
    return { title, feel, bars };
}

const restCount = model => model.bars.flatMap(bar => bar.voices)
    .reduce((count, voice) => count + voice.notes.filter(note => note.rest).length, 0);

function independentQuarters(bar) {
    const tripletBeats = new Set(bar.voices.flatMap(voice => voice.notes.filter(note => note.triplet)
        .map(note => Math.floor(note.writtenTick / TICKS_PER_BEAT))));
    return bar.voices.flatMap(voice => voice.notes.filter(note => !note.rest && note.durationTicks === TICKS_PER_BEAT
        && tripletBeats.has(note.writtenTick / TICKS_PER_BEAT)).flatMap(note => note.refs.map(ref => ref.id)));
}

/** Select the voice strategy for the lesson. See docs/development/notation.md#notation-layout. */
export function lessonNotation(lesson) {
    validateLesson(lesson, { runtime: true });
    const source = prepareNotation(lesson);
    let separate;
    try { separate = convertLesson(source); }
    catch (error) {
        if (!(error instanceof NotationError)) throw error;
        return applyEngravingRules(convertLesson(source, "separateTuplets"));
    }
    const cymbals = separate.bars.flatMap(bar => bar.voices.filter(voice => voice.id === VOICE.CYMBALS)
        .flatMap(voice => voice.notes.filter(note => !note.rest)));
    const hasCymbals = [...source.tracks.values()].some(({ staff, refs }) => staff.voice === VOICE.CYMBALS && refs.length);
    if (hasCymbals && cymbals.every(note => note.durationTicks <= TICKS_PER_EIGHTH)) {
        try {
            const combined = convertLesson(source, VOICE.COMBINED);
            const keepsQuarters = separate.feel !== "swing" || separate.bars.every((bar, index) => {
                const quarters = new Set(independentQuarters(combined.bars[index]));
                return independentQuarters(bar).every(id => quarters.has(id));
            });
            if (keepsQuarters && restCount(combined) <= restCount(separate)) return applyEngravingRules(combined);
        } catch (error) {
            if (!(error instanceof NotationError)) throw error;
        }
    }
    if (separate.feel === "swing") separate.bars.forEach(joinComplementaryTriplets);
    return applyEngravingRules(separate);
}
