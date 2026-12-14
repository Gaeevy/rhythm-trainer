import { barClosingDelay, completedBarCount, resultBar, scorePractice, TREND_BARS } from "./analytics.js";
import { INSTRUMENTS } from "./instruments.js";
import { PROGRESSION } from "./practice-progress.js";

const stabilityHelp = "Dynamic Stability measures how consistently you reproduce the velocity of comparable strokes on the same instrument.";
const stabilityTitle = value => value == null ? `${stabilityHelp} Waiting for comparable MIDI strokes.` : stabilityHelp;

const text = (node, value) => { if (node.textContent !== value) node.textContent = value; };

function showScore(row, metric, threshold = Infinity) {
    const score = row.querySelector("output"), trend = row.querySelector(".analytics-trend");
    const value = metric?.score;
    let display = "—";
    if (value != null) {
        const rounded = Math.round(value);
        display = value < threshold && rounded >= threshold
            ? (Math.floor(value * 10) / 10).toFixed(1) : String(rounded);
    }
    text(score, display);
    const symbols = { up: "↑", down: "↓", steady: "~" };
    text(trend, symbols[metric?.trend] ?? "");
    const label = metric?.change == null ? "Building trend"
        : `${metric.trend === "steady" ? "Approximately unchanged" : metric.trend === "up" ? "Improving" : "Declining"}; `
            + `${Math.abs(metric.change).toFixed(1)} points ${metric.change < 0 ? "lower" : "higher"} than ${TREND_BARS} bars ago`;
    if (trend.title !== label) {
        trend.title = label;
        trend.setAttribute("aria-label", label);
    }
}

/** Display-only snapshot, gated on completed bars and canonical result changes. */
export class AnalyticsView {
    constructor(host, onBar) {
        this.host = host;
        this.onBar = onBar;
        this.rows = new Map();
        this.assessment = null;
        this.savedSession = null;
        this.report = null;
        this.hasDynamics = false;
        this.stabilityTracks = new Set();
        this.completedBars = null;
        this.dirty = false;
        this.duration = host.querySelector("#session-duration");
        this.durationLabel = host.querySelector("#session-duration-label");
    }

    setInstruments(instruments, { hasDynamics = false, stabilityTracks = [] } = {}) {
        this.hasDynamics = hasDynamics;
        this.stabilityTracks = new Set(stabilityTracks);
        const pads = this.host.querySelector(".analytics-pads");
        pads.classList.toggle("analytics-pads-with-stability", this.stabilityTracks.size > 0);
        const header = document.createElement("div");
        header.className = "analytics-pad analytics-pad-header";
        for (const label of ["", "Timing", "", "Stability"]) {
            const cell = document.createElement("span");
            cell.textContent = label;
            header.append(cell);
        }
        this.rows.clear();
        for (const instrument of instruments) {
            const row = document.createElement("div");
            row.className = "analytics-pad";
            row.dataset.instrument = instrument;
            const name = document.createElement("span");
            name.textContent = INSTRUMENTS[instrument].label;
            const score = document.createElement("output");
            score.setAttribute("aria-label", `${INSTRUMENTS[instrument].label} timing score out of 100`);
            const trend = document.createElement("span");
            trend.className = "analytics-trend";
            row.append(name, score, trend);
            if (this.stabilityTracks.size) {
                const stability = document.createElement("output");
                stability.className = "analytics-pad-stability";
                stability.setAttribute("aria-label", `${INSTRUMENTS[instrument].label} Stability score out of 100`);
                row.append(stability);
            }
            this.rows.set(instrument, row);
            showScore(row, null);
        }
        pads.replaceChildren(...(this.stabilityTracks.size ? [header] : []), ...this.rows.values());
        this.completedBars = null;
    }

    onResult(result) {
        // An unfinished bar cannot affect displayed scores. Late corrections
        // and extras in completed bars can, even when no new bar has elapsed.
        if (this.assessment && this.completedBars > 0 && resultBar(this.assessment, result) < this.completedBars) {
            this.dirty = true;
        }
    }

    update(assessment, elapsedSeconds, lastSession) {
        const savedSession = assessment ? null : lastSession;
        const seconds = savedSession?.durationSeconds ?? Math.floor(elapsedSeconds);
        const duration = `PT${seconds}S`;
        if (this.duration.dateTime !== duration) {
            this.duration.dateTime = duration;
            text(this.duration, `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`);
        }
        text(this.durationLabel, savedSession ? `Last session · ${savedSession.bpm} BPM` : "Session");
        if (assessment !== this.assessment || savedSession !== this.savedSession) {
            this.assessment = assessment;
            this.savedSession = savedSession;
            this.closingDelay = assessment ? barClosingDelay(assessment) : 0;
            this.completedBars = null;
            this.dirty = false;
        }
        const completedBars = assessment ? completedBarCount(assessment, elapsedSeconds, this.closingDelay) : 0;
        if (completedBars === this.completedBars && !this.dirty) return;
        const previousBars = this.completedBars ?? 0;
        this.completedBars = completedBars;
        this.dirty = false;
        const report = assessment && completedBars > 0
            ? scorePractice(assessment, completedBars, previousBars, this.onBar) : null;
        this.report = report;
        const overall = savedSession ? { score: savedSession.score } : report?.overall;
        showScore(this.host.querySelector(".analytics-total"), overall, PROGRESSION.masteryScoreThreshold);
        const consistency = this.host.querySelector(".analytics-consistency");
        const consistencyMetric = savedSession?.consistency != null ? { score: savedSession.consistency } : report?.consistency;
        const dynamicsMetric = savedSession?.dynamics != null ? { score: savedSession.dynamics } : report?.dynamics;
        consistency.hidden = !consistencyMetric;
        showScore(consistency, consistencyMetric);
        const dynamics = this.host.querySelector(".analytics-dynamics");
        if (savedSession) dynamics.hidden = !dynamicsMetric;
        else dynamics.hidden = !this.hasDynamics;
        showScore(dynamics, dynamicsMetric);
        const stability = this.host.querySelector(".analytics-stability");
        const stabilityMetric = savedSession ? { score: savedSession.stability } : report?.stability;
        stability.hidden = !this.stabilityTracks.size;
        stability.firstElementChild.title = stabilityTitle(stabilityMetric?.score);
        showScore(stability, stabilityMetric);
        for (const [instrument, row] of this.rows) {
            const pad = report?.pads.find(pad => pad.instrument === instrument);
            showScore(row, pad);
            const output = row.querySelector(".analytics-pad-stability");
            if (output) {
                const available = this.stabilityTracks.has(instrument);
                const value = available ? savedSession ? savedSession.stabilityPads?.[instrument] : pad?.stability : null;
                text(output, value == null ? "—" : String(Math.round(value)));
                output.title = available ? stabilityTitle(value) : "Stability is unavailable for this instrument.";
            }
        }
        this.host.dataset.completedBars = String(completedBars);
    }
}
