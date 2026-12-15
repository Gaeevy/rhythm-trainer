import { barClosingDelay, completedBarCount, resultBar, scorePractice, TREND_BARS } from "./analytics.js";
import { INSTRUMENTS } from "./instruments.js";
import { PadVelocityView } from "./pad-velocity-view.js";
import { PROGRESSION } from "./practice-progress.js";

const stabilityHelp = "Dynamic Stability measures how consistently you reproduce the velocity of comparable strokes on the same instrument.";
const dynamicsHelp = "Dynamics measures relative accent contrast and prescribed absolute velocity targets.";
const metricHelp = { dynamics: dynamicsHelp, stability: stabilityHelp };
const stateHelp = {
    "not-applicable": "Unavailable for this lesson or pad.",
    "warming-up": "Waiting for comparable MIDI strokes.",
    stale: "No recent MIDI evaluations.",
};

function metricTitle(metric, state) {
    return [metricHelp[metric], stateHelp[state]].filter(Boolean).join(" ");
}
const text = (node, value) => { if (node.textContent !== value) node.textContent = value; };

function showScore(output, value, threshold = Infinity) {
    const rounded = Math.round(value);
    const display = value < threshold && rounded >= threshold
        ? (Math.floor(value * 10) / 10).toFixed(1) : String(rounded);
    text(output, value == null ? "—" : display);
}

function showTrend(trend, metric) {
    const symbols = { up: "↑", down: "↓", steady: "~" };
    text(trend, symbols[metric?.trend] ?? "");
    const label = metric?.change == null ? "Building trend"
        : `${metric.trend === "steady" ? "Approximately unchanged" : metric.trend === "up" ? "Improving" : "Declining"}. `
            + `${Math.abs(metric.change).toFixed(1)} points ${metric.change < 0 ? "lower" : "higher"} than ${TREND_BARS} bars ago`;
    trend.title = label;
    trend.setAttribute("aria-label", label);
}

function padRow() {
    const row = document.createElement("div");
    row.className = "analytics-pad";
    row.setAttribute("role", "row");
    return row;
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
        this.stabilityTracks = new Set();
        this.dynamicsTracks = new Set();
        this.completedBars = null;
        this.dirty = false;
        this.duration = document.getElementById("session-duration");
        this.durationLabel = document.getElementById("session-duration-label");
    }

    setInstruments(instruments, { objectives, stabilityTracks }) {
        this.clearVelocity();
        this.stabilityTracks = new Set(stabilityTracks);
        this.dynamicsTracks = new Set(instruments.filter(instrument => Object.values(objectives[instrument]).some(Boolean)));
        const pads = this.host.querySelector(".analytics-pads");
        const columns = [{ heading: "Timing", metric: "score", label: "Timing" }];
        if (this.dynamicsTracks.size) columns.push({ heading: "Dyn", metric: "dynamics", label: "Dynamics" });
        if (this.stabilityTracks.size) columns.push({ heading: "Stab", metric: "stability", label: "Dynamic Stability" });
        pads.style.setProperty("--analytics-metrics", columns.length);
        const header = padRow();
        header.classList.add("analytics-pad-header");
        for (const [heading, label] of [["Pad", "Pad"], ...columns.map(column => [column.heading, column.label])]) {
            const cell = document.createElement("span");
            cell.setAttribute("role", "columnheader");
            cell.textContent = heading;
            cell.title = label;
            header.append(cell);
        }

        this.rows.clear();
        pads.replaceChildren();
        if (instruments.length) pads.append(header);
        for (const instrument of instruments) {
            const feedback = document.createElement("div");
            feedback.className = "analytics-pad-feedback";
            feedback.dataset.instrument = instrument;
            feedback.setAttribute("role", "rowgroup");
            const row = padRow();
            const label = INSTRUMENTS[instrument].label;
            const pad = document.createElement("div");
            pad.setAttribute("role", "rowheader");
            pad.className = "analytics-pad-input";
            const name = document.createElement("span");
            name.textContent = INSTRUMENTS[instrument].compactLabel ?? label;
            name.title = label;
            pad.append(name);
            row.append(pad);

            const scores = new Map();
            for (const { metric, label: scoreLabel } of columns) {
                const cell = document.createElement("div");
                cell.setAttribute("role", "cell");
                const output = document.createElement("output");
                output.className = `analytics-pad-${metric}`;
                output.setAttribute("aria-label", `${label} ${scoreLabel} score out of 100`);
                showScore(output, null);
                cell.append(output);
                row.append(cell);
                scores.set(metric, output);
            }
            const velocity = new PadVelocityView(instrument, label, objectives[instrument]);
            const velocityRow = document.createElement("div");
            velocityRow.setAttribute("role", "row");
            const velocityCell = document.createElement("div");
            velocityCell.setAttribute("role", "cell");
            velocityCell.setAttribute("aria-colspan", columns.length + 1);
            velocityCell.append(velocity.element);
            velocityRow.append(velocityCell);
            feedback.append(row, velocityRow);
            this.rows.set(instrument, { scores, velocity });
            pads.append(feedback);
        }
        this.completedBars = null;
    }

    setVelocityThresholds(thresholdsFor) {
        for (const [instrument, { velocity }] of this.rows) velocity.setThresholds(thresholdsFor(instrument));
    }

    clearVelocity() {
        for (const { velocity } of this.rows.values()) velocity.clear();
    }

    showHit(hit) {
        this.rows.get(hit.instrument)?.velocity.showHit(hit);
    }

    showHitResult(hit, result) {
        this.rows.get(hit.instrument)?.velocity.showResult(hit, result);
    }

    onResult(result) {
        // Late corrections and extras in completed bars can change displayed scores.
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
        showScore(this.host.querySelector(".analytics-total output"), savedSession?.score ?? report?.overall.score,
            PROGRESSION.masteryScoreThreshold);
        showTrend(this.host.querySelector(".analytics-trend"), report?.overall);
        for (const metric of ["consistency", "dynamics", "stability"]) {
            const row = this.host.querySelector(`.analytics-${metric}`);
            const value = savedSession?.[metric] ?? report?.[metric]?.score;
            showScore(row.querySelector("output"), value);
            if (metricHelp[metric]) {
                const state = report?.[`${metric}State`] ?? (value != null ? "valid"
                    : this[`${metric}Tracks`].size ? "warming-up" : "not-applicable");
                row.firstElementChild.title = metricTitle(metric, state);
            }
        }
        for (const [instrument, { scores }] of this.rows) {
            const pad = report?.pads.find(pad => pad.instrument === instrument);
            for (const [metric, output] of scores) {
                const value = metric === "stability" && savedSession && this.stabilityTracks.has(instrument)
                    ? savedSession.stabilityPads?.[instrument] : pad?.[metric];
                showScore(output, value);
                if (metricHelp[metric]) {
                    const state = pad?.[`${metric}State`] ?? (value != null ? "valid"
                        : this[`${metric}Tracks`].has(instrument) ? "warming-up" : "not-applicable");
                    output.title = metricTitle(metric, state);
                }
            }
        }
        this.host.dataset.completedBars = String(completedBars);
    }
}
