import {
    BEATS_PER_BAR, BEAT_NOTE_VALUE, TICKS_PER_BEAT, TICKS_PER_EIGHTH, TICKS_PER_SIXTEENTH,
    TICKS_PER_THIRTY_SECOND, TICKS_PER_EIGHTH_TRIPLET, SWING_EIGHTH_TICK, TRIPLET_NOTES,
} from "../music-time.js";
import { REST_KEYS } from "./drum-key.js";
import { EIGHTH_NOTE, SIXTEENTH_NOTE, tripletUnit } from "./metadata.js";

export class NotationError extends Error {}

const BINARY_STEPS = [TICKS_PER_BEAT, TICKS_PER_EIGHTH, TICKS_PER_SIXTEENTH, TICKS_PER_THIRTY_SECOND];
const onGrid = (offsets, step) => offsets.every(offset => offset % step === 0);
const binaryUnit = ticks => BEAT_NOTE_VALUE * TICKS_PER_BEAT / ticks;

export function writtenNote(writtenTick, durationTicks, {
    refs = [], restKey, tripletUnit, swung = false, hidden = false,
} = {}) {
    const rest = refs.length === 0;
    const unit = tripletUnit ?? binaryUnit(durationTicks);
    return { writtenTick, durationTicks, duration: String(unit) + (rest ? "r" : ""),
        rest, refs, keys: rest ? [restKey] : refs.map(ref => ref.key), triplet: tripletUnit !== undefined, swung, hidden };
}

// Combine aligned quarter rests within one bar.
export function compactRests({ notes, beams, tuplets }) {
    const compact = [], indices = new Map();
    for (let index = 0; index < notes.length;) {
        const note = notes[index];
        const count = [BEATS_PER_BAR, 2].find(beats => {
            const rests = notes.slice(index, index + beats);
            return note.writtenTick % (TICKS_PER_BEAT * beats) === 0 && rests.length === beats
                && rests.every(item => item.rest && item.durationTicks === TICKS_PER_BEAT && item.hidden === note.hidden);
        }) ?? 1;
        for (let offset = 0; offset < count; offset++) indices.set(index + offset, compact.length);
        compact.push(count === 1 ? note : writtenNote(note.writtenTick, count * TICKS_PER_BEAT,
            { restKey: note.keys[0], swung: note.swung, hidden: note.hidden }));
        index += count;
    }
    const remap = groups => groups.map(group => group.map(index => indices.get(index)));
    return { notes: compact, beams: remap(beams), tuplets: remap(tuplets) };
}

function sectionGrid(offsets, { span, triplet, swing, location, voiceId }) {
    if (triplet !== undefined) {
        const step = span / TRIPLET_NOTES;
        if (!onGrid(offsets, step)) throw new NotationError(`${location}: unsupported rhythm; no notes were rounded`);
        return { step, swung: false };
    }

    // A literal binary subdivision keeps the section on its straight grid.
    const binarySubdivision = offsets.some(offset => offset > 0 && offset % TICKS_PER_THIRTY_SECOND === 0);
    if (swing && span === TICKS_PER_BEAT && !binarySubdivision) {
        if (!offsets.every(offset => offset === 0 || offset === SWING_EIGHTH_TICK)) {
            throw new NotationError(`${location}: add an explicit triplet hint; swing eighths use offsets 0/${SWING_EIGHTH_TICK}`);
        }
        return { step: offsets.includes(SWING_EIGHTH_TICK) ? TICKS_PER_EIGHTH : span, swung: true };
    }

    const step = BINARY_STEPS.find(ticks => ticks <= span && onGrid(offsets, ticks));
    if (step === undefined) throw new NotationError(`${voiceId}: unsupported rhythm; no notes were rounded`);
    return { step, swung: false };
}

function writeSection(voice, { start, span, hits, triplet, swing, location, padding, stem }) {
    const offsets = hits.map(hit => hit.performanceTick - start);
    const { step, swung } = sectionGrid(offsets, { span, triplet, swing, location, voiceId: voice.id });
    const onsets = new Map();
    for (const hit of hits) {
        const performanceOffset = hit.performanceTick - start;
        const offset = swung && performanceOffset === SWING_EIGHTH_TICK ? TICKS_PER_EIGHTH : performanceOffset;
        if (!onsets.has(offset)) onsets.set(offset, []);
        onsets.get(offset).push({ ...hit, writtenTick: start + offset });
    }

    const group = [];
    const writtenOffsets = [...onsets.keys()];
    for (let offset = 0; offset < span;) {
        // Use the longest aligned binary value before the next hit or section end.
        const durationTicks = triplet === undefined
            ? BINARY_STEPS.find(ticks => ticks >= step && offset % ticks === 0 && offset + ticks <= span
                && !writtenOffsets.some(next => next > offset && next < offset + ticks))
            : step;
        group.push(voice.notes.length);
        const note = writtenNote(start + offset, durationTicks, {
            refs: onsets.get(offset), restKey: voice.stem > 0 ? REST_KEYS.upper : REST_KEYS.lower,
            tripletUnit: triplet, swung, hidden: padding,
        });
        if (stem) note.stem = stem;
        voice.notes.push(note);
        offset += durationTicks;
    }
    if (step < span && onsets.size >= 2) voice.beams.push(group);
    if (triplet !== undefined) voice.tuplets.push(group);
}

/** Write one beat on its binary, swing or triplet grid. */
export function writeBeat(voice, { start, hits, beatHints, feel, location, sharedTriplet, padding, stem }) {
    const offsets = hits.map(hit => hit.performanceTick - start);
    const swing = feel === "swing";
    const binary = onGrid(offsets, TICKS_PER_THIRTY_SECOND);
    const eighthTriplet = sharedTriplet || beatHints.some(hint => tripletUnit(hint) === EIGHTH_NOTE)
        || (!swing && !binary && onGrid(offsets, TICKS_PER_EIGHTH_TRIPLET));
    const split = !eighthTriplet && (beatHints.some(hint => tripletUnit(hint) === SIXTEENTH_NOTE) || (!swing && !binary));
    if (!split) {
        writeSection(voice, { start, span: TICKS_PER_BEAT, hits, triplet: eighthTriplet ? EIGHTH_NOTE : undefined,
            swing, location, padding, stem });
        return;
    }
    for (let section = start; section < start + TICKS_PER_BEAT; section += TICKS_PER_EIGHTH) {
        const end = section + TICKS_PER_EIGHTH;
        const sectionHits = hits.filter(hit => hit.performanceTick >= section && hit.performanceTick < end);
        const hinted = beatHints.some(hint => tripletUnit(hint) === SIXTEENTH_NOTE && hint.tick >= section && hint.tick < end);
        const triplet = hinted || !onGrid(sectionHits.map(hit => hit.performanceTick - section), TICKS_PER_THIRTY_SECOND);
        writeSection(voice, { start: section, span: TICKS_PER_EIGHTH, hits: sectionHits,
            triplet: triplet ? SIXTEENTH_NOTE : undefined, swing, location });
    }
}
