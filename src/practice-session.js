import { MIN_BPM, MAX_BPM } from "./tempo.js";

const SESSION_KEY = "rhythm-trainer.session.v1.";

function isScore(value) {
    return Number.isInteger(value) && value >= 0 && value <= 100;
}

export function loadLastSession(storage, lessonId) {
    try {
        const session = JSON.parse(storage?.getItem(SESSION_KEY + lessonId) ?? "null");
        if (session && isScore(session.score)
            && (session.consistency === null || isScore(session.consistency))
            && (session.dynamics === null || isScore(session.dynamics))
            && (session.stability == null || isScore(session.stability))
            && (session.stabilityPads === undefined || (session.stabilityPads && typeof session.stabilityPads === "object"
                && !Array.isArray(session.stabilityPads) && Object.values(session.stabilityPads).every(isScore)))
            && Number.isSafeInteger(session.durationSeconds) && session.durationSeconds >= 0
            && Number.isInteger(session.bpm) && session.bpm >= MIN_BPM && session.bpm <= MAX_BPM) return session;
    } catch { /* Invalid or unavailable storage leaves the card ready for a new session. */ }
    return null;
}

export function saveLastSession(storage, lessonId, session) {
    try {
        storage?.setItem(SESSION_KEY + lessonId, JSON.stringify(session));
    } catch { /* The current session remains available in the Score card. */ }
}
