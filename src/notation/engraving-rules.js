import { TICKS_PER_BEAT, TICKS_PER_EIGHTH } from "../music-time.js";
import { DRUM_KEY, REST_KEYS, VOICE } from "./drum-key.js";
import { writtenNote } from "./rhythm.js";

function splitPadBeams(notes, beams) {
    return beams.flatMap(indices => {
        if (indices.every(index => notes[index].triplet)) return [indices];
        const groups = [];
        let group = [], sharedPads = [];
        const flush = () => { if (group.filter(index => !notes[index].rest).length >= 2) groups.push(group); };
        for (const index of indices) {
            const pads = notes[index].refs.map(ref => ref.instrument);
            if (pads.length) {
                const common = sharedPads.filter(pad => pads.includes(pad));
                if (sharedPads.length && !common.length) { flush(); group = []; }
                sharedPads = common.length ? common : pads;
            }
            group.push(index);
        }
        flush();
        return groups;
    });
}

// Complementary groups form one fill on a shared grid. Keep the upper voice
// available for its independent rhythm elsewhere in the bar.
export function joinComplementaryTriplets(bar) {
    const cymbals = bar.voices.find(voice => voice.id === VOICE.CYMBALS);
    const drums = bar.voices.find(voice => voice.id === VOICE.DRUMS);
    if (!cymbals || !drums) return;
    const drumGroups = new Map(drums.tuplets.map(group => [drums.notes[group[0]].writtenTick, group]));
    const padding = new Map();
    for (const upper of cymbals.tuplets) {
        const first = cymbals.notes[upper[0]];
        const lower = drumGroups.get(first.writtenTick);
        if (!lower || first.durationTicks !== drums.notes[lower[0]].durationTicks
            || !upper.every((index, slot) => cymbals.notes[index].rest !== drums.notes[lower[slot]].rest)) continue;
        for (const [slot, index] of upper.entries()) {
            const note = cymbals.notes[index];
            if (!note.rest) drums.notes[lower[slot]] = note;
        }
        drums.beams = drums.beams.filter(group => group[0] !== lower[0]);
        drums.beams.push(lower);
        const durationTicks = first.durationTicks * upper.length;
        const rest = writtenNote(first.writtenTick, durationTicks, { restKey: REST_KEYS.upper });
        padding.set(upper[0], { ...rest, hidden: true });
    }
    if (!padding.size) return;
    drums.beams.sort((a, b) => a[0] - b[0]);
    const removed = new Set(cymbals.tuplets.filter(group => padding.has(group[0])).flatMap(group => group.slice(1)));
    const indices = new Map();
    const notes = [];
    for (const [index, note] of cymbals.notes.entries()) {
        if (removed.has(index)) continue;
        indices.set(index, notes.length);
        notes.push(padding.get(index) ?? note);
    }
    const keepGroups = groups => groups.filter(group => !padding.has(group[0]))
        .map(group => group.map(index => indices.get(index)));
    cymbals.notes = notes;
    cymbals.beams = keepGroups(cymbals.beams);
    cymbals.tuplets = keepGroups(cymbals.tuplets);
}

const endTick = note => note.writtenTick + note.durationTicks;
const overlaps = (aStart, aEnd, bStart, bEnd) => aStart < bEnd && bStart < aEnd;

// Keep hidden rests' durations and anchors after choosing the layout.
function markRests(bar, swing) {
    const sharedRestVoice = bar.voices.find(voice => voice.stem < 0) ?? bar.voices[0];
    for (const voice of bar.voices) {
        const others = bar.voices.filter(other => other !== voice);
        const lastHit = voice.notes.findLastIndex(note => !note.rest);
        for (const [index, note] of voice.notes.entries()) {
            if (!note.rest || note.triplet || note.hidden) continue;
            const { writtenTick: start, durationTicks: duration } = note;
            const end = endTick(note);
            const nextHit = voice.stem > 0 && voice.notes.slice(index + 1).find(next => !next.rest);
            const beforeCrash = nextHit && nextHit.refs.every(ref => DRUM_KEY[ref.instrument].crash);
            if (beforeCrash && duration === TICKS_PER_EIGHTH) note.keys = [REST_KEYS.beforeCrash];

            const sharedRest = swing && voice !== sharedRestVoice && others.every(other =>
                other.notes.some(rest => rest.rest && rest.writtenTick === start && rest.durationTicks === duration));
            const coveredOffbeat = note.swung && duration === TICKS_PER_EIGHTH && start % TICKS_PER_BEAT === 0
                && others.some(other => other.notes.some(hit => !hit.rest && hit.writtenTick === start));
            // Each voice fills the bar, so any overlapping rest breaks coverage.
            const coveredRest = swing && duration >= TICKS_PER_BEAT && others.some(other =>
                !other.notes.some(gap => gap.rest && overlaps(start, end, gap.writtenTick, endTick(gap))));
            const trailingRest = index > lastHit && duration >= TICKS_PER_BEAT;
            const crashQuarterRest = beforeCrash && duration === TICKS_PER_BEAT;
            const coveredEnd = (trailingRest || crashQuarterRest) && others.some(other =>
                other.notes.some(hit => !hit.rest && hit.writtenTick >= start && hit.writtenTick < end));
            if (sharedRest || coveredOffbeat || coveredRest || coveredEnd) note.hidden = true;
        }
    }
}

function articulationNoteIds(voices) {
    const refs = voices.flatMap(voice => voice.notes.flatMap(note => note.refs))
        .filter(ref => DRUM_KEY[ref.instrument].articulation)
        .sort((a, b) => a.performanceTick - b.performanceTick);
    const ids = [];
    let previousInstrument;
    for (const ref of refs) {
        // Mark closed at the start of the bar and after an open hit.
        if (DRUM_KEY[ref.instrument].repeatArticulation || ref.instrument !== previousInstrument) ids.push(ref.id);
        previousInstrument = ref.instrument;
    }
    return ids;
}

function topTupletTicks(voices) {
    const ranges = voices.flatMap(voice => voice.tuplets.filter(indices => !voice.hiddenTuplets?.has(indices[0])).map(indices => ({
        start: voice.notes[indices[0]].writtenTick,
        end: endTick(voice.notes[indices.at(-1)]),
    })));
    // Overlapping groups keep their voice placement.
    return ranges.filter(range => !ranges.some(other => other !== range
        && overlaps(range.start, range.end, other.start, other.end))).map(range => range.start);
}

function markSharedFootTuplets({ voices }) {
    const feet = voices.find(voice => voice.id === VOICE.FEET);
    if (!feet?.tuplets.length) return;
    const handGroups = voices.filter(voice => voice !== feet).flatMap(voice =>
        voice.tuplets.map(group => group.map(index => voice.notes[index])));
    feet.hiddenTuplets = new Set();
    for (const group of feet.tuplets) {
        const notes = group.map(index => feet.notes[index]);
        const hand = handGroups.find(other => other[0].writtenTick === notes[0].writtenTick
            && other[0].durationTicks === notes[0].durationTicks);
        if (!hand) continue;
        feet.hiddenTuplets.add(group[0]);
        for (const [slot, note] of notes.entries()) {
            if (note.rest) note.hidden = true;
            if (!note.rest && hand[slot].rest) hand[slot].hidden = true;
        }
    }
}

export function applyEngravingRules(model) {
    const swing = model.feel === "swing";
    for (const bar of model.bars) {
        if (swing) {
            for (const voice of bar.voices) voice.beams = splitPadBeams(voice.notes, voice.beams);
            markSharedFootTuplets(bar);
        }
        markRests(bar, swing);
        bar.engraving = {
            articulationNoteIds: articulationNoteIds(bar.voices),
            topTupletTicks: swing ? topTupletTicks(bar.voices) : [],
        };
    }
    return model;
}
