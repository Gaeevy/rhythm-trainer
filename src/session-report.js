import { BIN_CENTERS, pairStats, reportPairs } from "./coordination.js";
import { SCORING_VERSION } from "./session-summary.js";
import { INSTRUMENTS } from "./instruments.js";

const metrics = { overall: "Score", timing: "Timing", consistency: "Consistency", dynamics: "Dynamics", stability: "Stability" };
const element = id => document.getElementById(id);
const number = value => Number.isFinite(value) ? String(Math.round(value)) : "—";
const label = name => INSTRUMENTS[name].label;

function node(tag, text) {
    const item = document.createElement(tag);
    item.textContent = text;
    return item;
}

const baseVelocity = session => session.assessment?.dynamicsByInstrument?.snare?.baseVelocity ?? null;

// Use a real attempt for each cell. Never average scores from dissimilar sessions.
export function tempoGrid(sessions, selected, metric) {
    const dates = new Map();
    for (const session of sessions) {
        if (session.lessonId !== selected.lessonId || session.lessonRevision !== selected.lessonRevision
            || baseVelocity(session) !== baseVelocity(selected)
            || session.scoringVersion !== selected.scoringVersion || session.inputMode !== selected.inputMode
            || !Array.isArray(session.enabledInstruments) || session.enabledInstruments.length !== selected.enabledInstruments.length
            || !session.enabledInstruments.every(name => selected.enabledInstruments.includes(name))
            || !Number.isFinite(session.sessionScores[metric])) continue;
        const { practiceDate, bpm } = session;
        if (!dates.has(practiceDate)) dates.set(practiceDate, new Map());
        const row = dates.get(practiceDate);
        if (!row.has(bpm) || row.get(bpm).endedAt < session.endedAt) row.set(bpm, session);
    }
    const days = [...dates.keys()].sort().reverse();
    for (const day of days.slice(30)) dates.delete(day);
    const tempos = new Set([...dates.values()].flatMap(row => [...row.keys()]));
    return { dates, tempos: [...tempos].sort((a, b) => a - b) };
}

function renderPair(pair) {
    const [first, second] = pair.instruments.map(label);
    const beats = Object.entries(pair.beats);
    const all = pairStats(Object.values(pair.beats));
    const bias = Math.round(all.bias);
    element("report-bias").textContent = !all.matched ? "No complete pairs."
        : bias === 0 ? "Average offset rounds to 0 ms. Check the gap for individual differences."
        : `${second} averages ${Math.abs(bias)} ms ${bias < 0 ? "before" : "after"} ${first}.`;
    element("report-direction").textContent = all.matched ? "Offset in ms · Negative means " + second + " arrived first. Positive means " + first + " arrived first." : "";
    const peak = Math.max(...pair.histogram, 1);
    const chart = element("report-distribution");
    chart.hidden = !all.matched;
    chart.replaceChildren(...pair.histogram.map((count, i) => {
        const center = BIN_CENTERS[i];
        const bar = node("div", "");
        const bucket = i === 0 ? "<−45" : i === BIN_CENTERS.length - 1 ? "≥45" : center > 0 ? "+" + center : center;
        const fill = node("i", "");
        fill.style.height = 100 * count / peak + "%";
        bar.append(fill, node("span", bucket));
        bar.title = `${bucket} ms · ${count} pairs`;
        return bar;
    }));
    const rows = element("report-beats");
    rows.replaceChildren();
    for (const [beat, stats] of [["All", all], ...beats.map(([n, sample]) => [n, pairStats([sample])])]) {
        const row = rows.insertRow();
        row.append(node("th", beat));
        for (const value of [`${stats.matched}/${stats.expected}`, number(stats.score),
            number(stats.bias), number(stats.gap), number(stats.deviation),
            stats.closePercent === null ? "—" : number(stats.closePercent) + "%"]) row.insertCell().textContent = value;
    }
}

export function reportable(session) {
    return session.scoringVersion <= SCORING_VERSION && Array.isArray(session.enabledInstruments)
        && Number.isFinite(session.sessionScores?.overall);
}

export function setupSessionReport(getAttempts) {
    const dialog = element("session-report");
    const trigger = element("open-report");
    const attempt = element("report-attempt");
    const pair = element("report-pair");
    const metric = element("report-metric");
    let sessions = [], pairs = [];
    for (const [key, name] of Object.entries(metrics)) metric.add(new Option(name, key));

    function renderGrid() {
        const selected = sessions[attempt.selectedIndex];
        const { dates, tempos } = tempoGrid(sessions, selected, metric.value);
        const table = element("report-history");
        table.replaceChildren();
        const head = table.createTHead().insertRow();
        head.append(node("th", "Date"), ...tempos.map(bpm => node("th", bpm + " BPM")));
        const body = table.createTBody();
        for (const date of [...dates.keys()].sort().reverse()) {
            const row = body.insertRow();
            row.append(node("th", date));
            for (const bpm of tempos) {
                const session = dates.get(date).get(bpm);
                const cell = row.insertCell();
                if (!session) continue;
                const score = session.sessionScores[metric.value];
                const button = node("button", number(score));
                button.style.setProperty("--score", score + "%");
                button.setAttribute("aria-label", `${date}, ${bpm} BPM, ${metrics[metric.value]} ${number(score)}`);
                button.setAttribute("aria-pressed", String(session === selected));
                button.onclick = () => {
                    attempt.selectedIndex = sessions.indexOf(session);
                    renderAttempt();
                    attempt.focus();
                };
                cell.append(button);
            }
        }
        if (!dates.size) body.insertRow().insertCell().textContent = "No measurements for this metric.";
    }

    function renderAttempt() {
        const session = sessions[attempt.selectedIndex];
        element("report-scores").replaceChildren(...Object.entries(metrics).map(([key, name]) => {
            const tile = node("div", name);
            tile.append(node("strong", number(session.sessionScores[key])));
            return tile;
        }));
        pairs = reportPairs(session.coordination);
        element("report-coordination").hidden = !pairs.length;
        element("report-legacy").hidden = pairs.length > 0 || !session.counts?.simultaneousGroups;
        pair.replaceChildren(...pairs.map(p => new Option(p.instruments.map(label).join(" × "))));
        if (pairs.length) renderPair(pairs[0]);
        renderGrid();
    }

    attempt.onchange = renderAttempt;
    pair.onchange = () => renderPair(pairs[pair.selectedIndex]);
    metric.onchange = renderGrid;
    trigger.onclick = () => {
        sessions = getAttempts().slice().sort((a, b) => b.endedAt - a.endedAt);
        if (!sessions.length) return;
        element("report-lesson").textContent = sessions[0].lessonTitle;
        attempt.replaceChildren(...sessions.map(s => {
            const time = new Date(s.startedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
            const seconds = Math.round(s.loggedDurationMs / 1000);
            const duration = Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
            const target = baseVelocity(s) === null ? "" : ` · Base ${baseVelocity(s)}`;
            return new Option(`${s.practiceDate} ${time} · ${s.bpm} BPM${target} · ${duration} · ${s.inputMode}${s.fullLessonConfiguration ? "" : " · partial"}`);
        }));
        metric.value = sessions[0].sessionScores.consistency == null ? "overall" : "consistency";
        renderAttempt();
        dialog.showModal();
    };
    dialog.onclose = () => {
        sessions = [];
        pairs = [];
        attempt.replaceChildren();
        for (const id of ["report-history", "report-scores", "report-beats", "report-bias", "report-distribution", "report-pair"]) element(id).replaceChildren();
    };
}
