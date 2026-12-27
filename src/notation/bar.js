import { TICKS_PER_BAR } from "../music-time.js";
import { renderScoreBar, scoreWidth } from "./renderer.js";
import { markerX } from "./position.js";
import { noteAppearance, noteheadShift, timingSeverity } from "./feedback.js";
import { svgElement } from "./svg.js";

/** Clone cached engraving into a bar with independent noteheads and overlays. */
export function createScoreBar(sheet, model, { absoluteBar, columns, scale, cache }) {
    const barIndex = absoluteBar % model.bars.length;
    const iteration = Math.floor(absoluteBar / model.bars.length);
    const node = document.createElement("section");
    node.className = "notation-bar";
    node.dataset.absoluteBar = String(absoluteBar);
    node.dataset.barIndex = String(barIndex);
    node.dataset.iteration = String(iteration);
    const label = document.createElement("p");
    label.className = "notation-bar-label";
    label.textContent = String(absoluteBar + 1);
    const host = document.createElement("div");
    host.className = "notation-score";
    host.tabIndex = 0;
    host.setAttribute("aria-label", `Loop ${iteration + 1}, bar ${barIndex + 1}; scroll horizontally if needed`);
    node.append(label, host);
    sheet.append(node);
    const bar = model.bars[barIndex];
    const displayWidth = scoreWidth(host, bar);
    const width = displayWidth / scale;
    const rowStart = absoluteBar % columns === 0;
    const signature = absoluteBar === 0 ? "initial" : rowStart ? "row" : "continuation";
    const key = `${barIndex}:${width}:${signature}`;
    let template = cache.get(key);
    if (!template) {
        template = renderScoreBar(host, bar, {
            title: model.title, feel: model.feel,
            description: `Bar ${barIndex + 1}`,
            showClef: rowStart, showMeter: absoluteBar === 0, width,
        });
        cache.set(key, template);
    }
    const svg = template.svg.cloneNode(true);
    // VexFlow's internal IDs are not used by this view. Do not duplicate them
    // when a repeated bar is cloned; bind each hit through its source note ID.
    for (const child of svg.querySelectorAll("[id]")) child.removeAttribute("id");
    svg.removeAttribute("id");
    svg.setAttribute("width", displayWidth);
    svg.style.removeProperty("width");
    host.replaceChildren(svg);
    const marker = svgElement("line", { "aria-hidden": true });
    marker.classList.add("notation-playhead");
    marker.style.display = "none";
    svg.append(marker);
    const extraLayer = svgElement("g", { "aria-hidden": true });
    extraLayer.classList.add("notation-extra-hits");
    svg.append(extraLayer);
    const noteheads = template.noteheads.map(head => {
        const node = svg.querySelector(`[data-note-id="${head.ref.id}"]`);
        // Wrap the glyph, preserving VexFlow's transforms and fixed stems/beams.
        // Cached templates and later loop copies must never inherit a played offset.
        const bounds = node.getBBox();
        const motion = svgElement("g");
        motion.classList.add("notation-notehead-motion");
        node.before(motion);
        motion.append(node);
        const tick = head.ref.performanceTick % TICKS_PER_BAR;
        const targetX = markerX(tick, template.anchors);
        // Bound motion inside neighboring time columns, including dense subdivisions.
        const gap = Math.min(...template.anchors.filter(anchor => anchor.tick !== tick)
            .map(anchor => Math.abs(anchor.x - targetX)).filter(distance => distance > 0));
        // Halve the full geometry budget too, so capped offsets also move half as far.
        const availableTravel = Math.max(0, Math.min(gap * 0.4,
            bounds.x - 2, template.width - bounds.x - bounds.width - 2)) * 0.5;
        return { ref: head.ref, node, motion, availableTravel,
            title: node.querySelector("title"), appearance: null };
    });
    return { node, host, width, scale, barIndex, iteration, svg, marker, extraLayer, noteheads,
        anchors: template.anchors, staffYs: template.staffYs, top: template.top, bottom: template.bottom,
        hands: [...svg.querySelectorAll(".vf-annotation text")], extraSignature: "", feedbackRevision: -1,
        paddingLeft: parseFloat(getComputedStyle(host).paddingLeft) };
}

/** Keep the staff and hand cues aligned across all bars in one row. */
export function fitScoreRow(cards) {
    const top = Math.min(...cards.map(card => card.top)) - 6;
    const bottom = Math.max(...cards.map(card => card.bottom));
    const height = bottom - top + (cards.some(card => card.hands.length) ? 31 : 9);
    for (const { svg, hands, marker, width, scale } of cards) {
        const viewBox = `0 ${top} ${width} ${height}`;
        if (svg.getAttribute("viewBox") === viewBox) continue;
        svg.setAttribute("viewBox", viewBox);
        svg.setAttribute("height", height * scale);
        for (const hand of hands) hand.setAttribute("y", bottom + 22);
        marker.setAttribute("y1", top + 2);
        marker.setAttribute("y2", bottom + 4);
    }
}

export function updateScoreFeedback(bar, assessment, disabled) {
    for (const head of bar.noteheads) {
        const appearance = noteAppearance(assessment, head.ref, bar.iteration, disabled);
        const severity = timingSeverity(appearance, assessment?.toleranceMs);
        const signature = `${bar.iteration}:${appearance.text}:${severity}`;
        if (head.appearance === signature) continue;
        // Shake only a newly missed displayed head, never a replayed historical miss
        // after resize/view changes. Correction/reset removes the class immediately.
        const newMiss = head.appearance !== null && head.node.dataset.timing !== "missed" && appearance.status === "missed";
        head.motion.classList.toggle("is-new-miss", newMiss);
        // Historical feedback reconstructed after resize/view changes stays still.
        head.motion.classList.toggle("is-new-severe", head.appearance !== null && severity === "severe");
        head.appearance = signature;
        head.node.dataset.timing = appearance.status;
        head.node.dataset.iteration = String(bar.iteration);
        // Keep timing feedback in screen pixels as the staff scales.
        const shift = noteheadShift(appearance, head.availableTravel * bar.scale) / bar.scale;
        head.motion.dataset.timing = appearance.status;
        head.motion.dataset.shift = String(shift);
        head.motion.dataset.severity = severity ?? "";
        head.motion.style.setProperty("--notehead-shift", `${shift}px`);
        head.motion.style.transform = `translateX(${shift}px)`;
        head.node.setAttribute("aria-label", appearance.text);
        head.title.textContent = appearance.text;
        for (const glyph of head.node.querySelectorAll("text, path")) {
            glyph.style.fill = appearance.color;
            glyph.style.stroke = glyph.tagName.toLowerCase() === "text" ? "none" : appearance.color;
        }
    }
}

export function updateScoreExtras(bar, extras) {
    const visible = extras.filter(extra => extra.iteration === bar.iteration && extra.barIndex === bar.barIndex).slice(-3);
    const signature = visible.map(extra => extra.id).join(":");
    if (signature !== bar.extraSignature) {
        bar.extraSignature = signature;
        // Retain live overlays so another extra never restarts their fade.
        const ids = new Set(visible.map(extra => String(extra.id)));
        for (const node of [...bar.extraLayer.children]) if (!ids.has(node.dataset.extraId)) node.remove();
        for (const extra of visible) {
            if (bar.extraLayer.querySelector(`[data-extra-id="${extra.id}"]`)) continue;
            const x = markerX(extra.tick, bar.anchors), y = bar.staffYs[extra.result.instrument];
            const head = svgElement("ellipse", { cx: x, cy: y, rx: 6, ry: 4, transform: `rotate(-20 ${x} ${y})` });
            head.classList.add("notation-extra-hit");
            head.dataset.extraId = String(extra.id);
            head.dataset.instrument = extra.result.instrument;
            head.dataset.tick = String(extra.tick);
            head.style.animationDuration = `${Math.max(0, extra.expires - performance.now())}ms`;
            bar.extraLayer.append(head);
        }
    }
}
