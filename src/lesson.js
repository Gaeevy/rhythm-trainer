import { DEFAULT_BASE_VELOCITY, validBaseVelocity } from "./dynamics.js";
import { validateNotation } from "./notation/metadata.js";
import { TICKS_PER_BAR, BEATS_PER_BAR, BEAT_NOTE_VALUE } from "./music-time.js";
import { INSTRUMENTS } from "./instruments.js";
import { MIN_BPM, MAX_BPM } from "./tempo.js";
import { validateBacking } from "./backing.js";

export const SUPPORTED_INSTRUMENTS = Object.freeze(Object.keys(INSTRUMENTS));

export class LessonValidationError extends Error {
    constructor(path, reason) {
        super(`${path}: ${reason}`);
        this.name = "LessonValidationError";
    }
}

function requireCondition(condition, path, reason) {
    if (!condition) throw new LessonValidationError(path, reason);
}

function validateFields(value, fields, path, optional = []) {
    requireCondition(
        value !== null && typeof value === "object" && !Array.isArray(value),
        path, "must be an object",
    );
    for (const field of fields) {
        requireCondition(Object.hasOwn(value, field), `${path}.${field}`, "is required");
    }
    for (const field of Object.keys(value)) {
        requireCondition(fields.includes(field) || optional.includes(field), `${path}.${field}`, "is not supported");
    }
}

/** Read practice defaults without changing legacy lessons or generated exercises. */
export function practiceDefaults(lesson) {
    return lesson.version === 3 ? lesson.practice : lesson;
}

/** Only a saved UI choice can select Free (null). An empty snare has no target. */
export function defaultBaseVelocity(lesson) {
    if (!lesson.tracks.some(track => track.instrument === "snare" && track.notes.length)) return undefined;
    return practiceDefaults(lesson).baseVelocity ?? DEFAULT_BASE_VELOCITY;
}

function validateMetadata(lesson) {
    const { id, group, order, practice } = lesson;
    requireCondition(typeof id === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)
        && !["free-play", "swing-generator"].includes(id), "lesson.id", "must be a non-reserved lowercase slug");
    requireCondition(typeof group === "string" && group.split("/").every(part =>
        part && part.trim() === part && part !== "." && part !== ".."),
        "lesson.group", "must contain nonempty folder names separated by /");
    requireCondition(Number.isSafeInteger(order) && order > 0, "lesson.order", "must be a positive integer");
    validateFields(practice, ["bpm", "targetBpm", "stabilityTracks"], "lesson.practice", ["baseVelocity"]);
    if (Object.hasOwn(practice, "baseVelocity")) {
        requireCondition(validBaseVelocity(practice.baseVelocity), "lesson.practice.baseVelocity",
            "must be null or an integer from 21 to 102");
    }
}

/** Validate a lesson without changing its data. */
export function validateLesson(lesson, { runtime = false } = {}) {
    const v3 = lesson?.version === 3;
    const fields = ["version", "title", "bars", "tracks"];
    if (v3) fields.push("id", "group", "order", "practice", "timeSignature");
    else fields.push("bpm", "time_signature");
    if (v3 || lesson?.version === 2) fields.push("notation");
    validateFields(lesson, fields, "lesson", v3 ? ["backing"] : ["backing", "targetBpm", "stabilityTracks"]);
    requireCondition([1, 2, 3].includes(lesson.version), "lesson.version", "must be 1, 2 or 3");
    if (v3) validateMetadata(lesson);
    requireCondition(
        typeof lesson.title === "string" && lesson.title.trim().length > 0,
        "lesson.title", "must be a nonempty string",
    );
    const practice = practiceDefaults(lesson);
    const prefix = v3 ? "lesson.practice" : "lesson";
    const meter = v3 ? lesson.timeSignature : lesson.time_signature;
    requireCondition(Array.isArray(meter) && meter.length === 2
        && meter[0] === BEATS_PER_BAR && meter[1] === BEAT_NOTE_VALUE,
        v3 ? "lesson.timeSignature" : "lesson.time_signature", "must be [4, 4]");
    const validTempo = bpm => Number.isInteger(bpm) && bpm >= MIN_BPM && bpm <= MAX_BPM;
    const tempoRange = `must be an integer from ${MIN_BPM} to ${MAX_BPM}`;
    if (v3) requireCondition(validTempo(practice.bpm), "lesson.practice.bpm", tempoRange);
    else requireCondition(Number.isFinite(practice.bpm) && practice.bpm > 0,
        "lesson.bpm", "must be a finite positive number");
    if (v3 ? practice.targetBpm !== null : Object.hasOwn(practice, "targetBpm")) {
        requireCondition(validTempo(practice.targetBpm), prefix + ".targetBpm", tempoRange);
    }
    const maxBars = runtime && lesson.version === 2 ? 256 : lesson.version === 1 ? 16 : 32;
    requireCondition(
        Number.isInteger(lesson.bars) && lesson.bars >= 1 && lesson.bars <= maxBars,
        "lesson.bars", `must be an integer from 1 to ${maxBars}`,
    );
    requireCondition(
        Array.isArray(lesson.tracks) && lesson.tracks.length > 0,
        "lesson.tracks", "must be a nonempty array",
    );

    const instruments = new Set();
    let noteCount = 0;
    for (const [index, track] of lesson.tracks.entries()) {
        const path = `lesson.tracks[${index}]`;
        validateFields(track, ["instrument", "notes"], path, lesson.version !== 1 ? ["sticking", "dynamics"] : []);
        requireCondition(
            SUPPORTED_INSTRUMENTS.includes(track.instrument),
            `${path}.instrument`, `must be one of ${SUPPORTED_INSTRUMENTS.join(", ")}`,
        );
        requireCondition(
            !instruments.has(track.instrument), `${path}.instrument`, "duplicates another track",
        );
        instruments.add(track.instrument);
        requireCondition(Array.isArray(track.notes), `${path}.notes`, "must be an array");
        if (Object.hasOwn(track, "sticking")) {
            requireCondition(["snare", "tom_1", "tom_2", "tom_3", "tom_4", "crash_1", "crash_2"].includes(track.instrument),
                `${path}.sticking`, "requires a snare, tom or crash track");
            requireCondition(typeof track.sticking === "string" && !/[^LR]/.test(track.sticking)
                && track.sticking.length === track.notes.length,
                `${path}.sticking`, "must contain one L or R per note in order");
        }
        let previousTick = -1;
        for (const [noteIndex, tick] of track.notes.entries()) {
            const notePath = `${path}.notes[${noteIndex}]`;
            requireCondition(
                Number.isSafeInteger(tick) && tick >= 0 && tick < lesson.bars * TICKS_PER_BAR,
                notePath, `must be an integer from 0 to ${lesson.bars * TICKS_PER_BAR - 1}`,
            );
            requireCondition(tick > previousTick, notePath, "must be sorted and unique");
            previousTick = tick;
            noteCount++;
        }
        if (Object.hasOwn(track, "dynamics")) {
            const dynamics = track.dynamics;
            const dynamicsPath = `${path}.dynamics`;
            validateFields(dynamics, [], dynamicsPath, ["accents", "ghosts", "unmarked"]);
            if (Object.hasOwn(dynamics, "unmarked")) {
                requireCondition(dynamics.unmarked === "ghost", `${dynamicsPath}.unmarked`, 'must be "ghost"');
            }
            const marked = new Set();
            for (const kind of ["accents", "ghosts"]) {
                if (!Object.hasOwn(dynamics, kind)) continue;
                const ticks = dynamics[kind];
                requireCondition(Array.isArray(ticks), `${dynamicsPath}.${kind}`, "must be an array of note ticks");
                for (const [index, tick] of ticks.entries()) {
                    requireCondition(track.notes.includes(tick) && !marked.has(tick),
                        `${dynamicsPath}.${kind}[${index}]`, "must reference an unmarked note on this track");
                    marked.add(tick);
                }
            }
        }
    }
    if (Object.hasOwn(practice, "baseVelocity")) {
        const snare = lesson.tracks.find(track => track.instrument === "snare");
        requireCondition(snare?.notes.length, "lesson.practice.baseVelocity", "requires snare notes");
    }
    requireCondition(noteCount > 0, "lesson.tracks", "must contain at least one note across all tracks");
    if (Object.hasOwn(practice, "stabilityTracks")) {
        requireCondition(Array.isArray(practice.stabilityTracks), prefix + ".stabilityTracks", "must be an array");
        const configured = new Set();
        for (const [index, instrument] of practice.stabilityTracks.entries()) {
            const path = `${prefix}.stabilityTracks[${index}]`;
            requireCondition(instruments.has(instrument), path, "must reference an instrument in the lesson");
            requireCondition(instrument !== "hi_hat_pedal", path, "pedal hi-hat velocity is unsupported");
            requireCondition(!configured.has(instrument), path, "duplicates another Stability track");
            configured.add(instrument);
        }
    }
    if (lesson.version !== 1) {
        try { validateNotation(lesson.notation, lesson.tracks); }
        catch (error) { throw new LessonValidationError("lesson.notation", error.message); }
    }
    if (Object.hasOwn(lesson, "backing")) validateBacking(lesson.backing, requireCondition);
    return lesson;
}

/** Parse a JSON file's text and validate it before callers use it for playback. */
export function parseLesson(text) {
    requireCondition(typeof text === "string", "lesson", "JSON input must be text");
    let lesson;
    try {
        lesson = JSON.parse(text);
    } catch (error) {
        if (!(error instanceof SyntaxError)) throw error;
        throw new LessonValidationError("lesson", "invalid JSON; check commas, quotes, and brackets");
    }
    return validateLesson(lesson);
}
