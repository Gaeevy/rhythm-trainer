import { TICKS_PER_BEAT, TICKS_PER_BAR, BEATS_PER_BAR, TICKS_PER_EIGHTH } from "../music-time.js";
import { validateLesson } from "../lesson.js";
import { DRUM_KEY, VOICE } from "./drum-key.js";
import { applyEngravingRules, joinComplementaryTriplets } from "./engraving-rules.js";
import { compactRests, NotationError, writeBeat } from "./rhythm.js";

export { NotationError };

/**
 * Build a notation model without changing lesson ticks or note identities.
 * The strategy defines how instruments map to voices. lessonNotation selects it.
 */
function convertLesson(lesson, strategy = "default") {
    const feel = lesson.version === 2 ? lesson.notation.feel : "straight";
    const hints = lesson.notation?.triplets ?? [];
    // Last-resort grid separation: retain hinted triplets and their required rests.
    const separate = new Set(strategy === "separateTuplets" ? hints.map(hint => hint.instrument) : []);
    function voiceFor(instrument) {
        if (strategy === VOICE.COMBINED) return VOICE.COMBINED;
        return separate.has(instrument) ? instrument : DRUM_KEY[instrument].voice;
    }
    const parts = new Map();
    for (const track of lesson.tracks) {
        const id = voiceFor(track.instrument);
        if (!parts.has(id)) parts.set(id, []);
        for (const [noteIndex, performanceTick] of track.notes.entries()) parts.get(id).push({
            instrument: track.instrument, performanceTick, noteIndex,
            sticking: track.sticking?.[noteIndex],
            id: `${track.instrument}:${performanceTick}`, key: DRUM_KEY[track.instrument].key,
        });
    }
    // Empty tracks must not create extra rows of rests beside active instruments.
    for (const [id, notes] of parts) if (!notes.length) parts.delete(id);
    const bars = Array.from({ length: lesson.bars }, (_, index) => ({ index, voices: [] }));
    for (const [id, events] of parts) {
        const stem = id === VOICE.CYMBALS || DRUM_KEY[id]?.voice === VOICE.CYMBALS ? 1 : -1;
        const partHints = hints.filter(hint => voiceFor(hint.instrument) === id);
        for (const bar of bars) {
            const voice = { id, stem, notes: [], beams: [], tuplets: [] };
            for (let beat = 0; beat < BEATS_PER_BAR; beat++) {
                const start = bar.index * TICKS_PER_BAR + beat * TICKS_PER_BEAT;
                const hits = events.filter(event => event.performanceTick >= start && event.performanceTick < start + TICKS_PER_BEAT);
                const beatHints = partHints.filter(hint => hint.tick >= start && hint.tick < start + TICKS_PER_BEAT);
                writeBeat(voice, { start, hits, beatHints, feel,
                    location: `${id}, bar ${bar.index + 1}, beat ${beat + 1}`,
                });
            }
            bar.voices.push({ ...voice, ...compactRests(voice) });
        }
    }
    const refs = bars.flatMap(bar => bar.voices.flatMap(voice => voice.notes.flatMap(note => note.refs)));
    const expected = lesson.tracks.reduce((count, track) => count + track.notes.length, 0);
    if (refs.length !== expected || new Set(refs.map(ref => ref.id)).size !== expected) {
        throw new NotationError("Notation must reference every lesson note exactly once");
    }
    return { title: lesson.title, feel, bars };
}

const restCount = model => model.bars.flatMap(bar => bar.voices)
    .reduce((count, voice) => count + voice.notes.filter(note => note.rest).length, 0);

/** Select the voice strategy for the lesson. See docs/development.md#notation-layout. */
export function lessonNotation(lesson) {
    validateLesson(lesson);
    let separate;
    try { separate = convertLesson(lesson); }
    catch (error) {
        if (!(error instanceof NotationError)) throw error;
        return applyEngravingRules(convertLesson(lesson, "separateTuplets"));
    }
    const cymbals = separate.bars.flatMap(bar => bar.voices.filter(voice => voice.id === VOICE.CYMBALS)
        .flatMap(voice => voice.notes.filter(note => !note.rest)));
    if (cymbals.length && cymbals.every(note => note.durationTicks <= TICKS_PER_EIGHTH)) {
        try {
            const combined = convertLesson(lesson, VOICE.COMBINED);
            if (restCount(combined) <= restCount(separate)) return applyEngravingRules(combined);
        } catch (error) {
            if (!(error instanceof NotationError)) throw error;
        }
    }
    if (separate.feel === "swing") separate.bars.forEach(joinComplementaryTriplets);
    return applyEngravingRules(separate);
}
