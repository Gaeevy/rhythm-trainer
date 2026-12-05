import { INSTRUMENTS } from "../instruments.js";
import { TICKS_PER_BAR, BEATS_PER_BAR } from "../music-time.js";
import { DRUM_KEY } from "./drum-key.js";
import { minimumBarWidth } from "./sheet.js";
import { scoreAnchors } from "./position.js";

// Leave space for downward stems, beams and brackets above a fixed row.
const STICKING_BASELINE = 222;

function addHiHatMark(note, index, entry) {
    if (!entry.articulation) return;
    const { Articulation, Glyphs, Modifier } = globalThis.VexFlow;
    note.addModifier(new Articulation(Glyphs[entry.articulation]).setPosition(Modifier.Position.ABOVE), index);
}

export function scoreWidth(host, bar) {
    return Math.max(minimumBarWidth(bar), host.getBoundingClientRect().width);
}

// SVG engraving from written-rhythm structures. Audio timing stays outside this renderer.
export function renderScoreBar(host, example, width = scoreWidth(host, example)) {
    const { Renderer, Stave, StaveNote, Voice, Formatter, Beam, Barline, Tuplet, Modifier } = globalThis.VexFlow;
    host.replaceChildren();
    const renderer = new Renderer(host, Renderer.Backends.SVG);
    const sticking = new Map();
    const hasSticking = example.voices.some(part => part.notes.some(note => note.refs.some(ref => ref.sticking)));
    const height = hasSticking ? STICKING_BASELINE + 14
        : example.voices.some(part => part.stem < 0 && part.tuplets.length) ? 220 : 190;
    renderer.resize(width, height);
    const context = renderer.getContext();
    context.setFillStyle("#242820").setStrokeStyle("#242820");
    const stave = new Stave(0, 50, width);
    if (example.showClef !== false) stave.addClef("percussion");
    if (example.showMeter !== false) stave.addTimeSignature(`${BEATS_PER_BAR}/4`);
    stave.setBegBarType(example.showClef === false ? Barline.type.NONE : Barline.type.SINGLE);
    stave.setEndBarType(Barline.type.SINGLE);
    stave.setContext(context).draw();
    // Mark closed at the start of each bar and after an open hit. Repeating +
    // above every closed sixteenth would hide the rhythm in dense grooves.
    const hiHatMarks = new Set();
    let previousHiHat;
    const hiHatRefs = example.voices.flatMap(part => part.notes.flatMap(note => note.refs ?? []))
        .filter(ref => ["hi_hat_closed", "hi_hat_open"].includes(ref.instrument))
        .sort((a, b) => a.performanceTick - b.performanceTick);
    for (const ref of hiHatRefs) {
        if (ref.instrument === "hi_hat_open" || previousHiHat !== "hi_hat_closed") hiHatMarks.add(ref.id);
        previousHiHat = ref.instrument;
    }
    const swing = example.feel === "swing";
    const beams = [], tuplets = [], engravedParts = [];
    const voices = example.voices.map(part => {
        const notes = part.notes.map(note => {
            const engraved = new StaveNote({ ...note, stemDirection: part.stem });
            for (const [index, ref] of (note.refs ?? []).entries()) {
                if (hiHatMarks.has(ref.id)) addHiHatMark(engraved, index, DRUM_KEY[ref.instrument]);
                if (ref.sticking) {
                    if (!sticking.has(note.writtenTick)) sticking.set(note.writtenTick, []);
                    sticking.get(note.writtenTick).push({ note: engraved, index, ref });
                }
            }
            return engraved;
        });
        for (const indices of part.beams) {
            const beam = new Beam(indices.map(index => notes[index]));
            beam.renderOptions.beamWidth = 3;
            beams.push(beam);
        }
        for (const indices of part.tuplets ?? []) {
            const engraving = new Tuplet(indices.map(index => notes[index]), {
                numNotes: 3, notesOccupied: 2, bracketed: true, location: part.stem,
            });
            const last = part.notes[indices.at(-1)];
            tuplets.push({ engraving, start: part.notes[indices[0]].writtenTick, end: last.writtenTick + last.durationTicks });
        }
        engravedParts.push({ part, notes });
        // Tuplet multipliers must be applied before the strict voice totals its ticks.
        return new Voice({ numBeats: BEATS_PER_BAR, beatValue: 4 }).addTickables(notes);
    });
    new Formatter().joinVoices(voices).formatToStave(voices, stave);
    for (const voice of voices) voice.draw(context, stave);
    for (const { part, notes } of engravedParts) {
        for (const [index, note] of part.notes.entries()) {
            if (note.hidden) notes[index].getSVGElement().setAttribute("visibility", "hidden");
        }
    }
    for (const beam of beams) beam.setContext(context).draw();
    for (const group of tuplets) {
        const { engraving, start, end } = group;
        // Independent, overlapping grids need their own side of the staff.
        if (swing && !tuplets.some(other => other !== group && other.start < end && other.end > start)) {
            engraving.setTupletLocation(Tuplet.LOCATION_TOP);
            engraving.options.yOffset = 16 - engraving.getYPosition();
        }
        engraving.setContext(context).draw();
    }
    context.save();
    context.setFont("sans-serif", 10, "bold");
    for (const notes of sticking.values()) {
        const cues = notes.map(({ note, index, ref }) => ({
            ...note.getModifierStartXY(Modifier.Position.BELOW, index),
            ref, width: context.measureText(ref.sticking).width,
        }));
        // Simultaneous hits read from the highest pad to the lowest.
        cues.sort((a, b) => a.y - b.y);
        const gap = 3;
        const center = cues.reduce((sum, cue) => sum + cue.x, 0) / cues.length;
        const span = cues.reduce((sum, cue) => sum + cue.width, gap * (cues.length - 1));
        let x = center - span / 2;
        for (const { ref, width } of cues) {
            const group = context.openGroup("annotation");
            if (cues.length > 1) {
                const title = document.createElementNS("http://www.w3.org/2000/svg", "title");
                title.textContent = INSTRUMENTS[ref.instrument].label;
                group.append(title);
            }
            context.fillText(ref.sticking, x, STICKING_BASELINE);
            x += width + gap;
            context.closeGroup();
        }
    }
    context.restore();
    const svg = host.querySelector("svg");
    // Mark the model's chosen layout for styling; do not select layouts here.
    svg.dataset.layout = example.voices.some(part => part.id === "combined") ? "combined" : "separate";
    const barline = document.createElementNS("http://www.w3.org/2000/svg", "line");
    barline.classList.add("notation-barline");
    for (const [key, value] of Object.entries({ x1: width - 1, x2: width - 1,
        y1: stave.getYForLine(0), y2: stave.getYForLine(4) })) barline.setAttribute(key, value);
    svg.append(barline);
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", `${example.title}. ${example.feel}. ${example.description}`);
    const positions = engravedParts.flatMap(({ part, notes }) => notes.map((engraved, index) => ({
        note: part.notes[index], voice: part.id,
        x: part.notes[index].rest && part.notes[index].durationTicks === TICKS_PER_BAR
            ? stave.getNoteStartX() + 8 : (engraved.getNoteHeadBeginX() + engraved.getNoteHeadEndX()) / 2,
    })));
    const barStart = Math.floor(example.voices[0].notes[0].writtenTick / TICKS_PER_BAR) * TICKS_PER_BAR;
    const anchors = scoreAnchors(positions, { barStart, endX: stave.getNoteEndX() - 3, feel: example.feel });
    const noteheads = engravedParts.flatMap(({ part, notes }) => notes.flatMap((engraved, index) => {
        return part.notes[index].refs.map((ref, headIndex) => {
            const node = engraved.noteHeads[headIndex].getSVGElement();
            if (!node) throw new Error("A score notehead could not be identified.");
            node.dataset.noteId = ref.id;
            node.dataset.instrument = ref.instrument;
            const title = document.createElementNS("http://www.w3.org/2000/svg", "title");
            node.prepend(title);
            return { ref, node, title, appearance: null };
        });
    }));
    // Resolve every instrument through the same stave/key table, even if it has
    // no written notes in this bar. Extras must not invent a second staff map.
    const staffYs = Object.fromEntries(Object.entries(DRUM_KEY).map(([instrument, entry]) =>
        [instrument, new StaveNote({ keys: [entry.key], duration: "4" }).setStave(stave).getYs()[0]]));
    return { svg, width, height, anchors, noteheads, staffYs };
}

export function renderDrumKey(host, instruments) {
    const { Renderer, Stave, StaveNote, Formatter } = globalThis.VexFlow;
    host.replaceChildren();
    for (const instrument of instruments) {
        const entry = DRUM_KEY[instrument];
        const item = document.createElement("li");
        const symbol = document.createElement("div");
        symbol.className = "key-symbol";
        const renderer = new Renderer(symbol, Renderer.Backends.SVG);
        renderer.resize(100, 160);
        const context = renderer.getContext();
        const stave = new Stave(5, 25, 90).setContext(context);
        stave.draw();
        const note = new StaveNote({ keys: [entry.key], duration: "4", stemDirection: instrument === "hi_hat_pedal" ? -1 : 1 });
        addHiHatMark(note, 0, entry);
        Formatter.FormatAndDraw(context, stave, [note]);
        const label = document.createElement("strong");
        label.textContent = INSTRUMENTS[instrument].label;
        const position = document.createElement("span");
        position.textContent = entry.position;
        const svg = symbol.querySelector("svg");
        svg.setAttribute("aria-hidden", "true");
        item.append(symbol, label, position);
        host.append(item);
    }
}
