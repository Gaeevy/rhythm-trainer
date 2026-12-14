import { BEATS_PER_BAR } from "./music-time.js";
import { MASTERY_POLICY_VERSION, PROGRESSION } from "./practice-progress.js";

export function fullLessonConfiguration(lesson, enabledInstruments) {
    return lesson.tracks.every(track => !track.notes.length || enabledInstruments.has(track.instrument));
}

export class MasteryMeter {
    constructor(assessment, lesson, entry, startedAt) {
        this.barSeconds = assessment.secondsPerBeat * BEATS_PER_BAR;
        this.bpm = assessment.bpm;
        this.entry = entry;
        this.startedAt = startedAt;
        this.balanceBars = 0;
        this.qualifyingBars = 0;
        this.losingBars = 0;
        this.state = "waiting";
        this.achievement = null;
        this.result = {
            policyVersion: MASTERY_POLICY_VERSION,
            threshold: PROGRESSION.masteryScoreThreshold,
            requiredSeconds: PROGRESSION.minimumMasteryDurationSeconds,
            decayMultiplier: PROGRESSION.masteryDecayMultiplier,
            eligible: fullLessonConfiguration(lesson, assessment.tracks),
            achieved: false,
            achievedAt: null,
            finalProgressSeconds: 0,
            peakProgressSeconds: 0,
            qualifyingDurationSeconds: 0,
            belowThresholdDurationSeconds: 0,
        };
    }

    recordBar({ expected, matched, score }, timestamp) {
        const result = this.result;
        if (!result.eligible) return;
        if (!expected || (matched && score === null)) {
            if (!result.achieved) this.state = "waiting";
            return;
        }
        const building = matched > 0 && score >= result.threshold;
        if (building) result.qualifyingDurationSeconds = ++this.qualifyingBars * this.barSeconds;
        else result.belowThresholdDurationSeconds = ++this.losingBars * this.barSeconds;
        if (result.achieved) return;

        this.state = building ? "building" : "losing";
        // A session has one BPM and meter. Count bars to avoid accumulating float error.
        this.balanceBars = Math.max(0, this.balanceBars + (building ? 1 : -result.decayMultiplier));
        const progressSeconds = this.balanceBars * this.barSeconds;
        if (progressSeconds >= result.requiredSeconds - 1e-9) {
            result.achieved = true;
            result.achievedAt = Math.max(this.startedAt, timestamp);
            this.achievement = {
                lessonId: this.entry.id, lessonRevision: this.entry.lessonRevision,
                bpm: this.bpm, achievedAt: result.achievedAt,
            };
            this.state = "achieved";
        }
        result.finalProgressSeconds = result.achieved ? result.requiredSeconds : progressSeconds;
        result.peakProgressSeconds = Math.max(result.peakProgressSeconds, result.finalProgressSeconds);
    }
}
