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

/** Validate version 1 or 2 lesson data. Return it unchanged or throw a path-specific error. */
export function validateLesson(lesson, { runtime = false } = {}) {
    const fields = ["version", "title", "bpm", "time_signature", "bars", "tracks"];
    if (lesson?.version === 2) fields.push("notation");
    validateFields(lesson, fields, "lesson", ["backing", "targetBpm", "stabilityTracks"]);
    requireCondition(lesson.version === 1 || lesson.version === 2, "lesson.version", "must be 1 or 2");
    requireCondition(
        typeof lesson.title === "string" && lesson.title.trim().length > 0,
        "lesson.title", "must be a nonempty string",
    );
    requireCondition(
        Number.isFinite(lesson.bpm) && lesson.bpm > 0,
        "lesson.bpm", "must be a finite positive number",
    );
    requireCondition(
        Array.isArray(lesson.time_signature) && lesson.time_signature.length === 2
            && lesson.time_signature[0] === BEATS_PER_BAR && lesson.time_signature[1] === BEAT_NOTE_VALUE,
        "lesson.time_signature", `must be [${BEATS_PER_BAR}, ${BEAT_NOTE_VALUE}]`,
    );
    if (Object.hasOwn(lesson, "targetBpm")) {
        requireCondition(Number.isInteger(lesson.targetBpm) && lesson.targetBpm >= MIN_BPM && lesson.targetBpm <= MAX_BPM,
            "lesson.targetBpm", `must be an integer from ${MIN_BPM} to ${MAX_BPM}`);
    }
    const maxBars = lesson.version === 2 ? (runtime ? 256 : 32) : 16;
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
        validateFields(track, ["instrument", "notes"], path, lesson.version === 2 ? ["sticking", "dynamics"] : []);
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
    requireCondition(noteCount > 0, "lesson.tracks", "must contain at least one note across all tracks");
    if (Object.hasOwn(lesson, "stabilityTracks")) {
        requireCondition(Array.isArray(lesson.stabilityTracks), "lesson.stabilityTracks", "must be an array");
        const configured = new Set();
        for (const [index, instrument] of lesson.stabilityTracks.entries()) {
            const path = `lesson.stabilityTracks[${index}]`;
            requireCondition(instruments.has(instrument), path, "must reference an instrument in the lesson");
            requireCondition(instrument !== "hi_hat_pedal", path, "pedal hi-hat velocity is unsupported");
            requireCondition(!configured.has(instrument), path, "duplicates another Stability track");
            configured.add(instrument);
        }
    }
    if (lesson.version === 2) {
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
