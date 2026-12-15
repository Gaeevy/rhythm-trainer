import { TICKS_PER_BEAT, BEATS_PER_BAR, TICKS_PER_EIGHTH } from "../music-time.js";
import { validateLesson } from "../lesson.js";
import { noteDynamic } from "../dynamics.js";
import { DRUM_KEY, VOICE } from "./drum-key.js";
import { applyEngravingRules, joinComplementaryTriplets } from "./engraving-rules.js";
import { compactRests, NotationError, writeBeat } from "./rhythm.js";

export { NotationError };

function prepareNotation(lesson) {
    let noteCount = 0;
    const tracks = new Map();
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
        noteCount += refs.length;
    }
    for (const hint of lesson.notation?.triplets ?? []) tracks.get(hint.instrument).hints.push(hint);
    const feel = lesson.version === 2 ? lesson.notation.feel : "straight";
    return { title: lesson.title, feel, barCount: lesson.bars, tracks, noteCount };
}

const EMPTY_BEAT = { hits: [], beatHints: [] };

function beatAtTick(beats, tick) {
    const index = Math.floor(tick / TICKS_PER_BEAT);
    return beats[index] ??= { hits: [], beatHints: [] };
}

/**
 * Build a notation model without changing lesson ticks or note identities.
 * The strategy defines how instruments map to voices. lessonNotation selects it.
 */
function convertLesson({ title, feel, barCount, tracks, noteCount }, strategy = "default") {
    const parts = new Map();
    for (const [instrument, { staff, refs, hints }] of tracks) {
        let id = staff.voice;
        if (strategy === VOICE.COMBINED) id = VOICE.COMBINED;
        if (strategy === "separateTuplets" && hints.length) id = instrument;
        if (!parts.has(id)) parts.set(id, {
            beats: [], stem: id !== VOICE.COMBINED && staff.voice === VOICE.CYMBALS ? 1 : -1,
        });
        const { beats } = parts.get(id);
        for (const ref of refs) beatAtTick(beats, ref.performanceTick).hits.push(ref);
        for (const hint of hints) beatAtTick(beats, hint.tick).beatHints.push(hint);
    }
    const bars = Array.from({ length: barCount }, (_, index) => ({ index, voices: [] }));
    for (const [id, { beats, stem }] of parts) {
        // A voice with no hits in the lesson adds no rests to the score.
        if (!beats.length) continue;
        for (const bar of bars) {
            const voice = { id, stem, notes: [], beams: [], tuplets: [] };
            for (let beat = 0; beat < BEATS_PER_BAR; beat++) {
                const index = bar.index * BEATS_PER_BAR + beat;
                const { hits, beatHints } = beats[index] ?? EMPTY_BEAT;
                writeBeat(voice, { start: index * TICKS_PER_BEAT, hits, beatHints, feel,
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

/** Select the voice strategy for the lesson. See docs/notation.md#notation-layout. */
export function lessonNotation(lesson) {
    validateLesson(lesson);
    const source = prepareNotation(lesson);
    let separate;
    try { separate = convertLesson(source); }
    catch (error) {
        if (!(error instanceof NotationError)) throw error;
        return applyEngravingRules(convertLesson(source, "separateTuplets"));
    }
    const cymbals = separate.bars.flatMap(bar => bar.voices.filter(voice => voice.id === VOICE.CYMBALS)
        .flatMap(voice => voice.notes.filter(note => !note.rest)));
    if (cymbals.length && cymbals.every(note => note.durationTicks <= TICKS_PER_EIGHTH)) {
        try {
            const combined = convertLesson(source, VOICE.COMBINED);
            if (restCount(combined) <= restCount(separate)) return applyEngravingRules(combined);
        } catch (error) {
            if (!(error instanceof NotationError)) throw error;
        }
    }
    if (separate.feel === "swing") separate.bars.forEach(joinComplementaryTriplets);
    return applyEngravingRules(separate);
}
