import { INSTRUMENTS } from "../instruments.js";
import { TICKS_PER_BAR, BEATS_PER_BAR, BEAT_NOTE_VALUE, TRIPLET_NOTES, TRIPLET_NOTES_OCCUPIED } from "../music-time.js";
import { DRUM_KEY, VOICE } from "./drum-key.js";
import { minimumBarWidth } from "./sheet.js";
import { scoreAnchors } from "./position.js";
import { svgElement } from "./svg.js";

function addHiHatMark(note, index, entry) {
    if (!entry.articulation) return;
    const { Articulation, Glyphs, Modifier } = globalThis.VexFlow;
    note.addModifier(new Articulation(Glyphs[entry.articulation]).setPosition(Modifier.Position.ABOVE), index);
}

function addDynamicMark(note, index, mark) {
    const { Articulation, Glyphs, Modifier, Parenthesis } = globalThis.VexFlow;
    if (mark === "accent") {
        note.addModifier(new Articulation(Glyphs.articAccentAbove).setPosition(Modifier.Position.ABOVE), index);
    } else if (mark === "ghost") {
        note.addModifier(new Parenthesis(Modifier.Position.LEFT), index);
        note.addModifier(new Parenthesis(Modifier.Position.RIGHT), index);
    }
}

function svgContext(host, width, height) {
    const { Renderer } = globalThis.VexFlow;
    const renderer = new Renderer(host, Renderer.Backends.SVG);
    renderer.resize(width, height);
    return renderer.getContext();
}

// Bravura text boxes span the entire font, even for a single small notehead.
// Measure the actual glyphs and include room for extra hits on any staff line.
function scoreBounds(svg, stave) {
    const context = document.createElement("canvas").getContext("2d");
    let top = stave.getYForLine(0) - 15;
    let bottom = stave.getYForLine(4) + 5;
    for (const node of svg.querySelectorAll("text, path, rect, line, polygon")) {
        if (node.closest('[visibility="hidden"], [opacity="0"]')) continue;
        if (node.tagName === "text") {
            context.font = getComputedStyle(node).font;
            const metrics = context.measureText(node.textContent);
            const y = Number(node.getAttribute("y"));
            top = Math.min(top, y - metrics.actualBoundingBoxAscent);
            bottom = Math.max(bottom, y + metrics.actualBoundingBoxDescent);
        } else {
            const box = node.getBBox();
            top = Math.min(top, box.y);
            bottom = Math.max(bottom, box.y + box.height);
        }
    }
    return { top: Math.floor(top), bottom: Math.ceil(bottom) };
}

function drawSticking(context, sticking, baseline) {
    const { Modifier } = globalThis.VexFlow;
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
                const title = svgElement("title");
                title.textContent = INSTRUMENTS[ref.instrument].label;
                group.append(title);
            }
            context.fillText(ref.sticking, x, baseline);
            x += width + gap;
            context.closeGroup();
        }
    }
    context.restore();
}

export function scoreWidth(host, bar) {
    return Math.max(minimumBarWidth(bar), host.getBoundingClientRect().width);
}

// SVG engraving from written-rhythm structures. Audio timing stays outside this renderer.
export function renderScoreBar(host, bar, {
    title, feel, description, showClef = true, showMeter = true, width = scoreWidth(host, bar),
}) {
    const { voices: parts, engraving } = bar;
    const { Stave, StaveNote, Voice, Formatter, Beam, Barline, Tuplet } = globalThis.VexFlow;
    host.replaceChildren();
    const sticking = new Map();
    const context = svgContext(host, width, 240);
    context.setFillStyle("#242820").setStrokeStyle("#242820");
    const stave = new Stave(0, 50, width);
    if (showClef) stave.addClef("percussion");
    if (showMeter) stave.addTimeSignature(`${BEATS_PER_BAR}/${BEAT_NOTE_VALUE}`);
    stave.setBegBarType(showClef ? Barline.type.SINGLE : Barline.type.NONE);
    stave.setEndBarType(Barline.type.SINGLE);
    stave.setContext(context).draw();
    const articulationIds = new Set(engraving.articulationNoteIds);
    const topTuplets = new Set(engraving.topTupletTicks);
    const beams = [], tuplets = [], engravedParts = [];
    const voices = parts.map(part => {
        const notes = part.notes.map(note => {
            const engraved = new StaveNote({ ...note, stemDirection: note.stem ?? part.stem });
            // Padding and suppressed rests still take time in the voice. Leave
            // them out of VexFlow's collision adjustments for visible notes.
            if (note.hidden) engraved.renderOptions.draw = false;
            for (const [index, ref] of note.refs.entries()) {
                if (articulationIds.has(ref.id)) addHiHatMark(engraved, index, DRUM_KEY[ref.instrument]);
                if (ref.dynamicMark) addDynamicMark(engraved, index, ref.dynamicMark);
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
        for (const indices of part.tuplets) {
            const top = topTuplets.has(part.notes[indices[0]].writtenTick);
            const tuplet = new Tuplet(indices.map(index => notes[index]), {
                numNotes: TRIPLET_NOTES, notesOccupied: TRIPLET_NOTES_OCCUPIED, bracketed: true,
                location: top ? Tuplet.LOCATION_TOP : part.stem,
            });
            if (!part.hiddenTuplets?.has(indices[0])) tuplets.push({ tuplet, top });
        }
        engravedParts.push({ part, notes });
        // Tuplet multipliers must be applied before the strict voice totals its ticks.
        return new Voice({ numBeats: BEATS_PER_BAR, beatValue: BEAT_NOTE_VALUE }).addTickables(notes);
    });
    new Formatter().joinVoices(voices).formatToStave(voices, stave);
    for (const { part, notes } of engravedParts) {
        for (const [index, note] of part.notes.entries()) {
            if (note.hidden) notes[index].renderOptions.draw = true;
        }
    }
    for (const voice of voices) voice.draw(context, stave);
    for (const { part, notes } of engravedParts) {
        for (const [index, note] of part.notes.entries()) {
            if (note.hidden) notes[index].getSVGElement().setAttribute("visibility", "hidden");
        }
    }
    for (const beam of beams) beam.setContext(context).draw();
    for (const { tuplet, top } of tuplets) {
        if (top) tuplet.options.yOffset = 16 - tuplet.getYPosition();
        tuplet.setContext(context).draw();
    }
    const svg = host.querySelector("svg");
    // Measure once per cached engraving, before adding hand cues or live overlays.
    const { top, bottom } = scoreBounds(svg, stave);
    svg.style.removeProperty("height");
    drawSticking(context, sticking, bottom + 22);
    // Mark the model's chosen layout for styling; do not select layouts here.
    svg.dataset.layout = parts.some(part => part.id === VOICE.COMBINED) ? VOICE.COMBINED : "separate";
    const barline = svgElement("line", { x1: width - 1, x2: width - 1,
        y1: stave.getYForLine(0), y2: stave.getYForLine(4) });
    barline.classList.add("notation-barline");
    svg.append(barline);
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", `${title}. ${feel}. ${description}`);
    const positions = engravedParts.flatMap(({ part, notes }) => notes.map((engraved, index) => ({
        note: part.notes[index], voice: part.id,
        x: part.notes[index].rest && part.notes[index].durationTicks === TICKS_PER_BAR
            ? stave.getNoteStartX() + 8 : (engraved.getNoteHeadBeginX() + engraved.getNoteHeadEndX()) / 2,
    })));
    const barStart = bar.index * TICKS_PER_BAR;
    const anchors = scoreAnchors(positions, { barStart, endX: stave.getNoteEndX() - 3, feel });
    const noteheads = engravedParts.flatMap(({ part, notes }) => notes.flatMap((engraved, index) => {
        return part.notes[index].refs.map((ref, headIndex) => {
            const node = engraved.noteHeads[headIndex].getSVGElement();
            if (!node) throw new Error("A score notehead could not be identified.");
            node.dataset.noteId = ref.id;
            node.dataset.instrument = ref.instrument;
            const title = svgElement("title");
            node.prepend(title);
            return { ref, node, title, appearance: null };
        });
    }));
    // Resolve every instrument through the same stave/key table, even if it has
    // no written notes in this bar. Extras must not invent a second staff map.
    const staffYs = Object.fromEntries(Object.entries(DRUM_KEY).map(([instrument, entry]) =>
        [instrument, new StaveNote({ keys: [entry.key], duration: String(BEAT_NOTE_VALUE) }).setStave(stave).getYs()[0]]));
    return { svg, width, top, bottom, anchors, noteheads, staffYs };
}

export function renderDrumKey(host, instruments) {
    const { Stave, StaveNote, Formatter } = globalThis.VexFlow;
    host.replaceChildren();
    for (const instrument of instruments) {
        const entry = DRUM_KEY[instrument];
        const item = document.createElement("li");
        const symbol = document.createElement("div");
        symbol.className = "key-symbol";
        const context = svgContext(symbol, 100, 160);
        const stave = new Stave(5, 25, 90).setContext(context);
        stave.draw();
        const note = new StaveNote({
            keys: [entry.key], duration: String(BEAT_NOTE_VALUE), stemDirection: instrument === "hi_hat_pedal" ? -1 : 1,
        });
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
