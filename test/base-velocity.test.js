import "../scripts/fixtures/catalog.js";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { Assessment } from "../src/assessment.js";
import { scorePractice, scoreWholeSession } from "../src/analytics.js";
import { parseLesson, validateLesson } from "../src/lesson.js";
import { MasteryMeter } from "../src/mastery-meter.js";
import { loadPracticeSettings, defaultPracticeSettings } from "../src/practice-settings.js";
import { parseHistory, SessionEnd } from "../src/session-history.js";
import { tempoGrid } from "../src/session-report.js";
import { summarizeSession } from "../src/session-summary.js";

const drill = id => parseLesson(readFileSync(new URL("./fixtures/regressions/Basic Drills/" + id + ".json", import.meta.url), "utf8"));
const singles = drill("basic-01-singles");
const moving = drill("basic-06-moving-accents");
const entry = { id: singles.id, lessonRevision: "same" };

function strike(a, index, velocity, source = "midi", loop = 0) {
    const audioTime = a.expected("snare", loop, index).time;
    return a.recordHit({ instrument: "snare", audioTime, originalTimeStamp: audioTime * 1000, velocity, source });
}

test("snare defaults to 60 with omitted or null metadata, and ignores empty or disabled tracks", () => {
    const practice = { ...singles.practice };
    delete practice.baseVelocity;
    const standard = { ...singles, practice };
    for (const lesson of [singles, standard]) {
        const a = new Assessment(lesson, { origin: 0 });
        assert.deepEqual(a.tracks.get("snare").dynamicsThresholds,
            { baseVelocity: 60, normalTolerance: 6, ghostMaxVelocity: 36, accentMinVelocity: 84 });
        assert.equal(strike(a, 0, 60).dynamicsStatus, "on_target");
        assert.equal(strike(a, 1, 67).dynamicsStatus, "too_loud");
        assert.equal(a.stabilityWeight, lesson === singles ? 0.20 : 0.10);
    }
    const empty = { ...standard, tracks: [{ instrument: "snare", notes: [] }, { instrument: "kick", notes: [0] }] };
    assert.equal(new Assessment(empty, { origin: 0 }).baseVelocity, null);
    assert.equal(new Assessment(standard, { origin: 0, disabledInstruments: ["snare"] }).baseVelocity, null);
});

test("Base Velocity respects MIDI limits, legacy settings and per-lesson overrides", () => {
    const old = defaultPracticeSettings();
    delete old.baseVelocityByLesson;
    delete old.tolerancePercent;
    delete old.ghostPercent;
    delete old.accentPercent;
    old.tempos[singles.id] = 92;
    const { settings } = loadPracticeSettings({ getItem: () => JSON.stringify(old) });
    assert.equal(settings.tempos[singles.id], 92);
    assert.deepEqual(settings.baseVelocityByLesson, {});
    assert.deepEqual([settings.tolerancePercent, settings.ghostPercent, settings.accentPercent], [10, 60, 140]);
    for (const baseVelocity of [20, 103, 1.1, "60", false]) {
        assert.throws(() => validateLesson({ ...singles, practice: { ...singles.practice, baseVelocity } }), /baseVelocity/);
        assert.throws(() => new Assessment(singles, { origin: 0, baseVelocity }), /Base Velocity/);
    }
    for (const [baseVelocity, ghost, accent] of [[21, 12, 30], [40, 24, 56], [60, 36, 84], [80, 48, 112], [102, 61, 127]]) {
        const lesson = { ...moving, practice: { ...moving.practice, baseVelocity } };
        const target = new Assessment(lesson, { origin: 0 });
        const free = new Assessment(lesson, { origin: 0, baseVelocity: null });
        assert.equal(target.tracks.get("snare").dynamicsThresholds.ghostMaxVelocity, ghost);
        assert.equal(strike(target, 0, accent).dynamicsStatus, "on_target");
        assert.equal(free.tracks.get("snare").objectives.contrast, "neutral");
    }
});

test("normal tolerance, accent and ghost limits apply independently of saved pad settings", () => {
    const lesson = { ...moving, tracks: [{ ...moving.tracks[0], dynamics: { accents: [0, 24], ghosts: [48, 72] } }] };
    const a = new Assessment(lesson, { origin: 0, baseVelocity: 40,
        dynamicsByInstrument: { snare: { ghostMaxVelocity: 65, accentMinVelocity: 90 } } });
    const results = [56, 55, 24, 25, 36, 44, 35, 45].map((v, i) => strike(a, i, v).dynamicsStatus);
    assert.deepEqual(results, ["on_target", "too_soft", "on_target", "too_loud",
        "on_target", "on_target", "too_soft", "too_loud"]);
    assert.equal(strike(a, 8, 40, "keyboard").dynamicsStatus, undefined);
    assert.equal(strike(a, 8, 40).dynamicsStatus, undefined);
    a.advance(4.2);
    const { dynamicsStats } = scoreWholeSession(a, 1);
    assert.deepEqual(Object.values(dynamicsStats.objectives).map(part => part.evaluationCount), [0, 2, 2, 4]);
    const ghosts = { ...singles, tracks: [{ ...singles.tracks[0], dynamics: { unmarked: "ghost" } }] };
    const quiet = new Assessment(ghosts, { origin: 0, baseVelocity: 40 });
    assert.equal(strike(quiet, 0, 20).dynamicsStatus, "on_target");
    quiet.advance(4.2);
    assert.equal(scoreWholeSession(quiet, 1).dynamicsStats.objectives.normal.evaluationCount, 0);
});

test("normal snare Dynamics falls smoothly with distance outside the inclusive target", () => {
    for (const [velocity, error] of [[50, 4], [53, 1], [54, 0], [60, 0], [66, 0], [67, 1], [70, 4], [74, 8]]) {
        const a = new Assessment(singles, { origin: 0, baseVelocity: 60 });
        for (let i = 0; i < 16; i++) strike(a, i, velocity);
        a.advance(4.2);
        const expected = 100 * Math.exp(-0.5 * (error / 4) ** 2);
        assert.ok(Math.abs(scorePractice(a, 1).dynamics.score - expected) < 1e-8);
        assert.ok(Math.abs(scoreWholeSession(a, 1).dynamics - expected) < 1e-8);
    }
});

test("custom percentages set inclusive MIDI bounds and preserve the session tolerance", () => {
    const settings = { ...defaultPracticeSettings(), tolerancePercent: 15, ghostPercent: 50, accentPercent: 150 };
    const a = new Assessment(singles, { origin: 0, baseVelocity: 41, dynamicsThresholds: settings });
    assert.deepEqual(a.tracks.get("snare").dynamicsThresholds,
        { baseVelocity: 41, normalTolerance: 6, ghostMaxVelocity: 20, accentMinVelocity: 62 });
    settings.tolerancePercent = 0;
    assert.deepEqual([34, 35, 47, 48].map((velocity, index) => strike(a, index, velocity).dynamicsStatus),
        ["too_soft", "on_target", "on_target", "too_loud"]);
    a.advance(4.2);
    assert.equal(scoreWholeSession(a, 1).dynamicsStats.normalTolerance, 6);
    for (const invalid of [{ tolerancePercent: 25 }, { ghostPercent: 90 }, { accentPercent: 110 }]) {
        assert.throws(() => new Assessment(singles, { origin: 0,
            dynamicsThresholds: { ...defaultPracticeSettings(), ...invalid } }), /percentages/);
    }
});

test("Free drills give Stability 20%, while Moving accents balances normal and accent scores", () => {
    const free = new Assessment(singles, { origin: 0, baseVelocity: null });
    const accented = new Assessment(moving, { origin: 0, baseVelocity: 40 });
    for (let i = 0; i < 16; i++) {
        strike(free, i, i % 2 ? 55 : 65);
        strike(accented, i, 40);
    }
    const result = scoreWholeSession(free, 1);
    assert.equal(Math.round(result.stability), 71);
    assert.equal(result.dynamics, null);
    assert.equal(result.overall, 80 + 0.2 * result.stability);
    const target = scoreWholeSession(accented, 1);
    assert.equal(Math.round(target.dynamics), 64);
    assert.ok(Math.abs(target.overall - (80 + 0.2 * target.dynamics)) < 1e-8);
});

test("a steady wrong velocity cannot earn Mastery and stays separate in history", () => {
    const sessions = [40, 60].map(baseVelocity => {
        const a = new Assessment(singles, { origin: 0, baseVelocity });
        const meter = new MasteryMeter(a, singles, entry, 0);
        for (let bar = 0; bar < 30; bar++) {
            for (let i = 0; i < 16; i++) strike(a, i, 60, "midi", bar);
        }
        a.advance(120.2);
        const liveReport = scorePractice(a, 30, 0, bar => meter.recordBar(bar, 120000));
        assert.equal(meter.result.achieved, baseVelocity === 60);
        const session = summarizeSession(a, {
            id: "base-" + baseVelocity, entry, lesson: singles, startedAt: 0, originAt: 0, endedAt: 120200,
            elapsedSeconds: 120.2, completedBars: 30, liveReport, mastery: meter.result, terminationReason: SessionEnd.STOP,
        });
        assert.equal(session.counts.dynamicsValid, 480);
        assert.equal(session.counts.dynamicsOnTarget, baseVelocity === 60 ? 480 : 0);
        assert.equal(session.sessionScores.stability, 100);
        assert.equal(Math.round(session.sessionScores.overall), baseVelocity === 60 ? 100 : 80);
        assert.equal(session.dynamics.normalWidth, 4);
        return session;
    });
    const previous = structuredClone(sessions[1]);
    previous.id = "previous-width";
    previous.dynamics.normalWidth = 7;
    sessions.push(previous);
    const saved = parseHistory(JSON.stringify({ version: 1, sessions }));
    assert.deepEqual(saved, sessions);
    assert.deepEqual(tempoGrid(saved, saved[1], "overall").dates.get(saved[1].practiceDate).get(60), saved[1]);
});
