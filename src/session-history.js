import {
    DYNAMIC_CATEGORIES, DYNAMICS_OBJECTIVES, isMidiVelocity, validBaseVelocity, validDynamicsThresholds,
} from "./dynamics.js";
import { INSTRUMENTS } from "./instruments.js";
import { MIN_BPM, MAX_BPM } from "./tempo.js";
import { BEATS_PER_BAR } from "./music-time.js";
import { MASTERY_POLICY_VERSION } from "./practice-progress.js";

export const HISTORY_KEY = "rhythm-trainer.history.v1";
const VERSION = 1;

export const SessionEnd = Object.freeze({
    STOP: "manual-stop", LESSON: "lesson-change", TEMPO: "tempo-change", TRACKS: "track-change",
    SETTINGS: "settings-change", AUDIO: "audio-interrupted", MIDI: "midi-disconnected",
    HIDDEN: "tab-hidden", EXIT: "page-exit", MIDI_CHANGE: "midi-inputs-changed",
});

const count = value => Number.isSafeInteger(value) && value >= 0;
const record = value => value !== null && typeof value === "object" && !Array.isArray(value);
const nonempty = value => typeof value === "string" && value.trim().length > 0;
const score = value => value === null || (Number.isFinite(value) && value >= 0 && value <= 100 + 1e-10);
const metricNames = ["overall", "timing", "consistency", "dynamics"];
const countNames = ["expected", "matched", "missed", "extra", "dynamicsTargeted", "dynamicsValid", "dynamicsOnTarget"];
const sum = values => values.reduce((total, value) => total + value, 0);

function validDate(key) {
    if (typeof key !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(key)) return false;
    const date = new Date(`${key}T12:00:00Z`);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === key;
}

function validCounts(counts) {
    return record(counts) && countNames.every(key => count(counts[key]))
        && counts.expected === counts.matched + counts.missed
        && counts.dynamicsTargeted <= counts.expected
        && counts.dynamicsValid <= Math.min(counts.dynamicsTargeted, counts.matched)
        && counts.dynamicsOnTarget <= counts.dynamicsValid;
}

function validVelocity(sample) {
    if (!record(sample) || ![sample.count, sample.sum, sample.sumSquares].every(count)) return false;
    if (!sample.count) return sample.min === null && sample.max === null && !sample.sum && !sample.sumSquares;
    return isMidiVelocity(sample.min) && isMidiVelocity(sample.max) && sample.min <= sample.max
        && sample.sum >= sample.count * sample.min && sample.sum <= sample.count * sample.max
        && sample.sumSquares >= sample.count * sample.min ** 2 && sample.sumSquares <= sample.count * sample.max ** 2;
}

function validInstrument(stats) {
    if (!record(stats) || !validCounts(stats.counts) || !score(stats.timing)) return false;
    const { timingErrorsMs: errors, velocities } = stats;
    if (!record(errors) || errors.count !== stats.counts.matched
        || ![errors.sum, errors.absoluteSum, errors.sumSquares].every(Number.isFinite)
        || errors.absoluteSum < Math.abs(errors.sum) || errors.sumSquares < 0
        || (!errors.count && (errors.sum || errors.absoluteSum || errors.sumSquares))) return false;
    return record(velocities) && DYNAMIC_CATEGORIES.every(key => validVelocity(velocities[key]))
        && sum(DYNAMIC_CATEGORIES.map(key => velocities[key].count)) <= stats.counts.matched
        && (stats.stability === undefined || score(stats.stability));
}

function validMastery(session) {
    const { mastery } = session;
    if (mastery === undefined) return true;
    if (!record(mastery) || mastery.policyVersion !== MASTERY_POLICY_VERSION
        || !score(mastery.threshold) || mastery.threshold === null
        || ![mastery.requiredSeconds, mastery.decayMultiplier].every(value => Number.isFinite(value) && value > 0)
        || mastery.eligible !== session.fullLessonConfiguration || typeof mastery.achieved !== "boolean") return false;

    const { finalProgressSeconds, peakProgressSeconds, qualifyingDurationSeconds, belowThresholdDurationSeconds } = mastery;
    const durations = [finalProgressSeconds, peakProgressSeconds, qualifyingDurationSeconds, belowThresholdDurationSeconds];
    const barSeconds = BEATS_PER_BAR * 60 / session.bpm;
    if (!durations.every(value => Number.isFinite(value) && value >= 0)
        || finalProgressSeconds > peakProgressSeconds || peakProgressSeconds > mastery.requiredSeconds
        || peakProgressSeconds > qualifyingDurationSeconds + 1e-9
        || qualifyingDurationSeconds + belowThresholdDurationSeconds > session.completedBars * barSeconds + 1e-9
        || (!mastery.eligible && durations.some(value => value > 0))
        || (qualifyingDurationSeconds > 0 && !session.counts.matched)) return false;

    return mastery.achieved
        ? mastery.eligible && finalProgressSeconds === mastery.requiredSeconds
            && count(mastery.achievedAt) && mastery.achievedAt >= session.startedAt && mastery.achievedAt <= session.endedAt
        : mastery.achievedAt === null && peakProgressSeconds < mastery.requiredSeconds;
}

function validPairSample(sample) {
    return record(sample) && count(sample.pairCount)
        && Number.isFinite(sample.qualitySum) && sample.qualitySum >= 0 && sample.qualitySum <= sample.pairCount;
}

function totalsMatch(sample, parts) {
    return sample.pairCount === sum(parts.map(part => part.pairCount))
        && Math.abs(sample.qualitySum - sum(parts.map(part => part.qualitySum))) <= 1e-10 * sample.pairCount;
}

function validLegacyStability(session) {
    const { stability, enabledInstruments, instruments, liveScores, sessionScores } = session;
    if (stability === undefined) {
        return session.scoringVersion === 1 && liveScores.stability == null && sessionScores.stability == null;
    }
    if (!validPairSample(stability) || !count(stability.algorithmVersion) || !stability.algorithmVersion
        || !Number.isFinite(stability.weight) || stability.weight <= 0 || stability.weight > 1
        || !Number.isFinite(stability.velocityWidth) || stability.velocityWidth <= 0
        || !count(stability.minimumPairs) || !stability.minimumPairs
        || !Array.isArray(stability.enabledTracks) || new Set(stability.enabledTracks).size !== stability.enabledTracks.length
        || !record(stability.pads) || Object.keys(stability.pads).length !== stability.enabledTracks.length) return false;

    const available = stability.pairCount >= stability.minimumPairs;
    if (![liveScores, sessionScores].every(scores => score(scores.stability) && (scores.stability !== null) === available)) {
        return false;
    }
    for (const instrument of enabledInstruments) {
        if (!stability.enabledTracks.includes(instrument) && instruments[instrument].stability != null) return false;
    }
    return stability.enabledTracks.every(instrument => {
        if (instrument === "hi_hat_pedal" || !enabledInstruments.includes(instrument)) return false;
        const pad = stability.pads[instrument];
        const stats = instruments[instrument];
        if (!validPairSample(pad) || !record(pad.categories)
            || !score(stats.stability) || (stats.stability !== null) !== (pad.pairCount >= stability.minimumPairs)) return false;
        return DYNAMIC_CATEGORIES.every(category => validPairSample(pad.categories[category])
            && pad.categories[category].pairCount <= stats.velocities[category].count)
            && totalsMatch(pad, DYNAMIC_CATEGORIES.map(category => pad.categories[category]));
    }) && totalsMatch(stability, Object.values(stability.pads));
}

function validEvaluation(sample) {
    return record(sample) && count(sample.evaluationCount) && Number.isFinite(sample.qualitySum)
        && sample.qualitySum >= 0 && sample.qualitySum <= sample.evaluationCount;
}

function evaluationTotalsMatch(total, parts) {
    return total.evaluationCount === sum(parts.map(part => part.evaluationCount))
        && Math.abs(total.qualitySum - sum(parts.map(part => part.qualitySum))) <= 1e-10 * total.evaluationCount;
}

function validWindow(stats, minimum) {
    return count(stats.windowSize) && count(minimum) && minimum > 0 && minimum <= stats.windowSize
        && Number.isFinite(stats.halfLifeBars) && stats.halfLifeBars > 0
        && count(stats.observationExpiryBars) && stats.observationExpiryBars > 0
        && count(stats.scoreStaleAfterBars) && stats.scoreStaleAfterBars > 0;
}

function validMetricScores(session, metric, available) {
    const whole = session.sessionScores[metric];
    const live = session.liveScores[metric];
    return score(whole) && score(live) && (whole !== null) === available && (available || live === null);
}

function validRollingStability(session) {
    const { stability, enabledInstruments, instruments } = session;
    if (!validEvaluation(stability) || stability.algorithmVersion !== 2 || !validWindow(stability, stability.minimumSamples)
        || !Number.isFinite(stability.weight) || stability.weight <= 0 || stability.weight > 1
        || !Number.isFinite(stability.velocityWidth) || stability.velocityWidth <= 0
        || !Array.isArray(stability.enabledTracks) || new Set(stability.enabledTracks).size !== stability.enabledTracks.length
        || !record(stability.pads) || Object.keys(stability.pads).length !== stability.enabledTracks.length
        || !record(stability.categories)
        || !DYNAMIC_CATEGORIES.every(category => validEvaluation(stability.categories[category]))
        || !validMetricScores(session, "stability", stability.evaluationCount > 0)) return false;

    for (const instrument of enabledInstruments) {
        if (!stability.enabledTracks.includes(instrument) && instruments[instrument].stability !== null) return false;
    }
    const padsValid = stability.enabledTracks.every(instrument => {
        if (instrument === "hi_hat_pedal" || !enabledInstruments.includes(instrument)) return false;
        const pad = stability.pads[instrument];
        const stats = instruments[instrument];
        return validEvaluation(pad) && record(pad.categories)
            && score(stats.stability) && (stats.stability !== null) === (pad.evaluationCount > 0)
            && DYNAMIC_CATEGORIES.every(category => validEvaluation(pad.categories[category])
                && pad.categories[category].evaluationCount <= stats.velocities[category].count)
            && evaluationTotalsMatch(pad, DYNAMIC_CATEGORIES.map(category => pad.categories[category]));
    });
    const pads = Object.values(stability.pads);
    return padsValid && evaluationTotalsMatch(stability, pads)
        && DYNAMIC_CATEGORIES.every(category =>
            evaluationTotalsMatch(stability.categories[category], pads.map(pad => pad.categories[category])));
}

function validDynamics(session) {
    const { dynamics, enabledInstruments, instruments, completedBars } = session;
    const current = session.scoringVersion >= 4;
    const keys = current ? DYNAMICS_OBJECTIVES : ["contrast", "ghost", "accentFallback"];
    if (!record(dynamics) || dynamics.algorithmVersion !== (current ? 3 : 2)
        || (current && (!count(dynamics.normalTolerance) || !Number.isFinite(dynamics.normalWidth) || dynamics.normalWidth <= 0))
        || !validWindow(dynamics, dynamics.minimumCategorySamples)
        || ![dynamics.contrastTarget, dynamics.penaltyWidth].every(value => Number.isFinite(value) && value > 0)
        || !record(dynamics.pads) || Object.keys(dynamics.pads).length !== enabledInstruments.length
        || !record(dynamics.objectives)
        || !keys.every(key => validEvaluation(dynamics.objectives[key]))) return false;

    const padsValid = enabledInstruments.every(instrument => {
        const pad = dynamics.pads[instrument];
        const stats = instruments[instrument];
        if (!record(pad) || !record(pad.applicable) || !record(pad.objectives)) return false;
        const { contrast, ghost, accentFallback } = pad.applicable;
        if (![null, "neutral", "ghost"].includes(contrast) || typeof ghost !== "boolean" || typeof accentFallback !== "boolean"
            || (contrast && accentFallback) || (contrast === "ghost" && !ghost)
            || (instrument === "hi_hat_pedal" && (contrast || ghost || accentFallback))) return false;
        if (!keys.every(key => validEvaluation(pad.objectives[key])
            && (pad.applicable[key] || pad.objectives[key].evaluationCount === 0))) return false;
        const base = session.assessment.dynamicsByInstrument[instrument].baseVelocity;
        if (base !== undefined && (base === null || !current || instrument !== "snare" || !validBaseVelocity(base) || contrast)) return false;
        if (pad.applicable.normal && (base == null || pad.applicable.normal !== true)) return false;
        const evaluations = keys.map(key => pad.objectives[key].evaluationCount);
        return evaluations[0] <= completedBars && sum(evaluations.slice(1)) === stats.counts.dynamicsValid
            && score(stats.dynamics) && (stats.dynamics !== null) === evaluations.some(Boolean);
    });
    return padsValid && keys.every(key => evaluationTotalsMatch(dynamics.objectives[key],
        enabledInstruments.map(instrument => dynamics.pads[instrument].objectives[key])))
        && validMetricScores(session, "dynamics", keys.some(key => dynamics.objectives[key].evaluationCount > 0));
}

export function validSession(session) {
    if (!record(session) || ![session.id, session.lessonId, session.lessonTitle, session.lessonRevision].every(nonempty)
        || ![session.startedAt, session.endedAt, session.activeDurationMs, session.assessedDurationMs, session.loggedDurationMs].every(count)
        || session.endedAt < session.startedAt || session.endedAt > 8.64e15
        || !Number.isInteger(session.bpm) || session.bpm < MIN_BPM || session.bpm > MAX_BPM
        || !validDate(session.practiceDate)
        || !Object.values(SessionEnd).includes(session.terminationReason)) return false;

    const { durationByDate, liveScores, sessionScores, counts, enabledInstruments, instruments, assessment } = session;
    if (!record(durationByDate)
        || !Object.entries(durationByDate).every(([day, ms]) => validDate(day) && count(ms) && ms > 0)
        || sum(Object.values(durationByDate)) !== session.loggedDurationMs
        || (session.loggedDurationMs > 0 && !Object.hasOwn(durationByDate, session.practiceDate))) return false;

    if (session.lessonId === "free-play") {
        return session.loggedDurationMs > 0 && session.loggedDurationMs === session.activeDurationMs
            && session.activeDurationMs === session.endedAt - session.startedAt && session.assessedDurationMs === 0
            && !["mastery", "scoringVersion", "liveScores", "sessionScores", "instruments"].some(key => key in session);
    }
    if (![session.completedBars, session.completedLoops, session.scoringVersion].every(count)
        || session.loggedDurationMs > session.assessedDurationMs || session.assessedDurationMs > session.activeDurationMs
        || session.completedLoops > session.completedBars || !session.scoringVersion
        || typeof session.fullLessonConfiguration !== "boolean"
        || !["midi", "keyboard", "mixed"].includes(session.inputMode)
        || ![liveScores, sessionScores].every(scores => record(scores) && metricNames.every(key => score(scores[key])))
        || !validCounts(counts) || !count(counts.simultaneousGroups)
        || !Array.isArray(enabledInstruments) || new Set(enabledInstruments).size !== enabledInstruments.length
        || !record(instruments) || Object.keys(instruments).length !== enabledInstruments.length
        || !record(assessment) || ![assessment.toleranceMs, assessment.matchingWindowMs, assessment.latencyOffsetMs].every(Number.isFinite)
        || assessment.matchingWindowMs <= 0 || assessment.toleranceMs < 0 || assessment.toleranceMs > assessment.matchingWindowMs
        || !record(assessment.dynamicsByInstrument) || !validMastery(session)) return false;

    return enabledInstruments.length > 0 && enabledInstruments.every(instrument => Object.hasOwn(INSTRUMENTS, instrument)
        && validInstrument(instruments[instrument]) && validDynamicsThresholds(assessment.dynamicsByInstrument[instrument]))
        && countNames.every(key => sum(enabledInstruments.map(instrument => instruments[instrument].counts[key])) === counts[key])
        && (session.scoringVersion >= 3
            ? validRollingStability(session) && validDynamics(session) : validLegacyStability(session));
}

function canonical(value) {
    if (Array.isArray(value)) return value.map(canonical);
    if (!record(value)) return value;
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
}

function merge(existing, incoming) {
    const byId = new Map(existing.map(session => [session.id, session]));
    for (const session of incoming) {
        const previous = byId.get(session.id);
        if (!previous) byId.set(session.id, session);
        else if (JSON.stringify(canonical(previous)) !== JSON.stringify(canonical(session))) {
            throw new Error(`Session ID conflict (${session.id}). Existing history was kept.`);
        }
    }
    return [...byId.values()];
}

export function parseHistory(text) {
    let history;
    try { history = JSON.parse(text); }
    catch { throw new Error("Practice history is not valid JSON."); }
    if (!record(history) || history.version !== VERSION || !Array.isArray(history.sessions)) {
        throw new Error("Unsupported practice history format or version.");
    }
    const invalid = history.sessions.findIndex(session => !validSession(session));
    if (invalid !== -1) throw new Error(`Invalid practice session at record ${invalid + 1}.`);
    for (const session of history.sessions) {
        if (session.lessonId === "free-play") continue;
        session.liveScores.stability ??= null;
        session.sessionScores.stability ??= null;
        for (const stats of Object.values(session.instruments)) stats.stability ??= null;
    }
    return merge([], history.sessions);
}

function serialize(sessions) {
    return JSON.stringify({ version: VERSION, sessions });
}

/** Cache saved records and retain new sessions in memory if a write fails. */
export class SessionHistory {
    constructor(storage) {
        this.storage = storage;
        this.saved = [];
        this.pending = [];
        this.warning = "";
        this.refresh();
    }

    get sessions() {
        return merge(this.saved, this.pending);
    }

    read() {
        if (!this.storage) throw new Error("Browser storage is unavailable.");
        const raw = this.storage.getItem(HISTORY_KEY);
        return raw === null ? [] : parseHistory(raw);
    }

    refresh() {
        try {
            const saved = this.read();
            merge(saved, this.pending);
            this.saved = saved;
            if (!this.pending.length) this.warning = "";
        } catch (error) {
            this.warning = `Could not read practice history. ${error.message}`;
        }
    }

    save(session) {
        this.pending = merge(this.pending, [session]);
        this.retry();
    }

    retry() {
        if (!this.pending.length) return;
        try {
            const saved = this.read();
            this.write(merge(saved, this.pending));
        } catch (error) {
            this.warning = `Practice history could not be saved. Export a backup before closing this tab. ${error.message}`;
        }
    }

    write(sessions) {
        try { this.storage.setItem(HISTORY_KEY, serialize(sessions)); }
        catch { throw new Error("Browser storage is unavailable or full."); }
        this.saved = sessions;
        this.pending = [];
        this.warning = "";
    }

    export(date) {
        const sessions = this.sessions;
        return serialize(date === undefined ? sessions : sessions.filter(session => session.durationByDate[date] > 0));
    }

    import(text) {
        const incoming = parseHistory(text);
        const existing = merge(this.read(), this.pending);
        const merged = merge(existing, incoming);
        if (merged.length !== existing.length || this.pending.length) this.write(merged);
        else {
            this.saved = existing;
            this.warning = "";
        }
        return merged.length - existing.length;
    }

    clear() {
        if (!this.storage) throw new Error("Browser storage is unavailable.");
        this.storage.removeItem(HISTORY_KEY);
        this.saved = [];
        this.pending = [];
        this.warning = "";
    }
}

/** Compare complete records with the same legacy Stability defaults as the v1 importer. */
export function sameSession(left, right) {
    function normalized(session) {
        if (session.lessonId === "free-play") return session;
        const scores = value => ({ stability: null, ...value });
        return { ...session, liveScores: scores(session.liveScores), sessionScores: scores(session.sessionScores),
            instruments: Object.fromEntries(Object.entries(session.instruments).map(([id, stats]) => [id, scores(stats)])) };
    }
    return JSON.stringify(canonical(normalized(left))) === JSON.stringify(canonical(normalized(right)));
}

export { serialize as serializeHistory };
