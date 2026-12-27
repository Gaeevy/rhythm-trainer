import { baseVelocityControl } from "./base-velocity.js";
import { defaultBaseVelocity, practiceDefaults } from "./lesson.js";
import { SWING_GENERATOR, SWING_OPTIONS, DEFAULT_SWING, generateSwing } from "./swing-generator.js";
import { LessonPicker } from "./lesson-picker.js";
import { VOLUME_MAX, volumeFromPosition, positionFromVolume } from "./volume.js";
import { practiceBpm, bpmFromPosition, positionFromBpm, MIN_BPM, MAX_BPM } from "./tempo.js";
import { bundledLesson, lessonGroups, neighboringLessons, loadBundledLesson, loadServerCatalog } from "./lesson-catalog.js";
import { loadBackingMidi } from "./backing-file.js";
import { DrumAudio } from "./audio.js";
import { Playback } from "./playback.js";
import { NotationView } from "./notation/view.js";
import { BEATS_PER_BAR } from "./music-time.js";
import { Assessment } from "./assessment.js";
import { audioTimeForEvent } from "./clock.js";
import { keyboardInstrument, keyboardTransport, instrumentKeyLabel, remapKey, DEFAULT_KEY_BINDINGS } from "./input.js";
import { MidiInput } from "./midi.js";
import { renderMidi, renderMidiActivity } from "./midi-view.js";
import { loadPracticeSettings, savePracticeSettings } from "./practice-settings.js";
import { loadLastSession, saveLastSession } from "./practice-session.js";
import { resultBar } from "./analytics.js";
import { renderKeyboardBindings } from "./keyboard-view.js";
import { INSTRUMENTS } from "./instruments.js";
import { bindSliderKeys } from "./slider-keys.js";
import { AnalyticsView } from "./analytics-view.js";
import { dynamicsObjectives, effectiveDynamicsThresholds, noteDynamic, validVelocityPercentages, validDynamicsThresholds } from "./dynamics.js";
import { HISTORY_KEY, SessionEnd, SessionHistory } from "./session-history.js";
import { summarizeFreePlay, summarizeSession } from "./session-summary.js";
import { PracticeProgressView } from "./practice-progress-view.js";
import { fullLessonConfiguration, MasteryMeter } from "./mastery-meter.js";

const element = id => document.getElementById(id);
const lessonSelect = element("lesson");
const freePlayInput = element("free-play");
let freePlay = false;
const startButton = element("start-stop");
const bpmInput = element("bpm");
let currentBpm = 80;
const countInInput = element("count-in");
const accompanimentInput = element("accompaniment");
const toleranceInput = element("tolerance");
const latencyInput = element("latency-offset");
const dynamicsInstrument = element("dynamics-instrument");
const useDefaultThresholds = element("dynamics-use-default");
const percentInputs = {
    tolerancePercent: element("velocity-tolerance"),
    ghostPercent: element("ghost-percent"),
    accentPercent: element("accent-percent"),
};
const dynamicsInputs = {
    ghostMaxVelocity: element("ghost-max-velocity"),
    accentMinVelocity: element("accent-min-velocity"),
};
const status = element("status");
const position = element("position");
let lesson;
let lessonUrl;
let audio;
let playback;
let animation = null;
let starting = false;
let startRequest = 0;
let lessonRequest = 0;
let loading = true;
let assessment = null;
let activeLessonId = null;
let activeEntry;
let generatorPlayed = false;
let sessionElapsedSeconds = 0;
let lastSession = null;
let sessionIdentity = null;
let masteryMeter = null;
let masteryEligible = false;
const analyticsView = new AnalyticsView(element("analytics"), bar => masteryMeter?.recordBar(bar, Date.now()));

function setText(id, value) {
    const node = element(id);
    const text = String(value);
    if (node.textContent !== text) node.textContent = text;
}

function showFeedback(result) {
    notationView.showFeedback(result);
    analyticsView.onResult(result);
}

function recordInputHit(hit) {
    if (freePlay) return;
    analyticsView.showHit(hit);
    if (!playback?.running || !assessment) return;
    const instrument = hit.instrument;
    if (!assessment.tracks.has(instrument)) return;
    const result = assessment.recordHit({
        ...hit, instrument, audioTime: audioTimeForEvent(audio.context, hit.originalTimeStamp),
    });
    analyticsView.showHitResult(hit, result);
    if (result) showFeedback(result);
    updateSummary();
}

const notationView = new NotationView({
    onToggle: instrument => toggleTrack(instrument),
});

let browserStorage;
try { browserStorage = window.localStorage; } catch { /* Storage can be disabled; input still works. */ }
const backendMode = document.querySelector('meta[name="rhythm-trainer-mode"]')?.content === "backend";
let midiEnabled = false;
let updateAccount;
const history = backendMode ? await createSyncedHistory() : new SessionHistory(browserStorage);

async function createSyncedHistory() {
    const { SyncedHistory } = await import("./synced-history.js");
    const { HistoryAccountView } = await import("./history-account-view.js");
    const signedIn = Promise.withResolvers();
    const synced = new SyncedHistory(browserStorage, () => {
        accountView.update();
        if (synced.available) signedIn.resolve();
        updateAccount?.();
    }, () => {
        if (!updateAccount) return;
        element("session-report").close();
        if (element("practice-activity").matches(":popover-open")) element("practice-activity").hidePopover();
        stop("Account changed · Loop stopped");
    });
    const accountView = new HistoryAccountView(synced);
    synced.start();
    await signedIn.promise;
    try {
        await loadServerCatalog();
    } catch (error) {
        // A returning player can still use the packaged lessons during an API outage.
        if (synced.verified) throw error;
        element("catalog-warning").hidden = false;
    }
    return synced;
}

const restoredPractice = loadPracticeSettings(browserStorage);
const preferences = restoredPractice.settings;
const lessonPicker = new LessonPicker(lessonSelect, element("lesson-menu"), lessonGroups(), id => loadLesson(id));
function selectedBase() {
    const initial = lesson && defaultBaseVelocity(lesson);
    if (initial === undefined) return undefined;
    const saved = preferences.baseVelocityByLesson;
    return Object.hasOwn(saved, activeLessonId) ? saved[activeLessonId] : initial;
}

function previousAttempt() {
    const saved = loadLastSession(browserStorage, activeEntry.id);
    return (saved?.baseVelocity ?? null) === (selectedBase() ?? null) ? saved : null;
}

const velocityControl = baseVelocityControl(preferences, value => {
    stop("Base velocity changed · Press Start to restart", SessionEnd.SETTINGS);
    preferences.baseVelocityByLesson[activeLessonId] = value;
    persistPractice();
    assessment = null;
    sessionElapsedSeconds = 0;
    lastSession = previousAttempt();
    updateAnalyticsInstruments();
    progressView.renderLesson();
    draw();
});

const swingControls = element("swing-generator");
for (const [key, values] of Object.entries(SWING_OPTIONS)) {
    const select = element(key);
    for (const value of values) {
        const label = key === "changeEveryBars" ? `${value} bar${value === 1 ? "" : "s"}` : String(value);
        select.add(new Option(label, String(value)));
    }
    select.value = String((preferences.swingGenerator ?? DEFAULT_SWING)[key]);
}
swingControls.addEventListener("change", () => {
    preferences.swingGenerator = Object.fromEntries(Object.keys(SWING_OPTIONS).map(key => [key, Number(element(key).value)]));
    void loadLesson(SWING_GENERATOR.id);
});
const progressView = new PracticeProgressView(history, lessonPicker, () => ({
    entry: activeEntry,
    masteryMeter, masteryEligible, currentBpm,
}));
window.addEventListener("storage", event => {
    if (backendMode || event.storageArea !== browserStorage || (event.key !== HISTORY_KEY && event.key !== null)) return;
    history.refresh();
    progressView.update();
});
for (const id of ["lesson-previous", "lesson-next"]) {
    element(id).addEventListener("click", () => loadLesson(element(id).value));
}
const midi = new MidiInput({
    requestAccess: window.isSecureContext && typeof navigator.requestMIDIAccess === "function"
        ? options => navigator.requestMIDIAccess(options) : undefined,
    onHit: recordInputHit,
    onChange: () => renderMidi(midi),
    onActivity: () => renderMidiActivity(midi),
    onConnect: () => {
        if (!freePlay && (starting || playback?.running)) stop("MIDI inputs changed · Press Start to restart", SessionEnd.MIDI_CHANGE);
        analyticsView.clearVelocity();
    },
    onDisconnect: () => {
        if (!freePlay) stop("MIDI disconnected · Loop stopped", SessionEnd.MIDI);
        analyticsView.clearVelocity();
    },
});

function persistPractice() {
    const warning = savePracticeSettings(browserStorage, preferences);
    element("practice-settings-status").textContent = warning || "Practice settings saved in this browser.";
    element("practice-settings-status").dataset.warning = String(Boolean(warning));
}

function showDynamicsThresholds() {
    const instrument = dynamicsInstrument.value;
    const override = preferences.dynamicsByInstrument[instrument];
    const thresholds = effectiveDynamicsThresholds(instrument, preferences, preferences.dynamicsByInstrument);
    for (const [setting, input] of Object.entries(dynamicsInputs)) {
        input.setCustomValidity("");
        input.value = thresholds[setting];
    }
    useDefaultThresholds.hidden = !override;
}

function updateKeyHints() {
    const hint = Object.entries(INSTRUMENTS).map(([instrument, details]) =>
        `${instrumentKeyLabel(instrument, preferences.keyBindings)}: ${details.label.toLowerCase()}`).join(" · ");
    element("keyboard-hint").textContent = hint;
    renderKeyboardBindings(preferences.keyBindings, (instrument, code) => {
        stop("Keyboard mapping changed · Press Start to restart", SessionEnd.SETTINGS);
        preferences.keyBindings = remapKey(preferences.keyBindings, instrument, code);
        updateKeyHints();
        persistPractice();
    });
}

function updateLessonPicker() {
    const entry = bundledLesson(activeLessonId ?? preferences.lastBundledLessonId);
    velocityControl.load(lesson, freePlay || loading ? undefined : selectedBase());
    swingControls.hidden = freePlay || loading || entry !== SWING_GENERATOR;
    lessonPicker.select(entry);
    const { previous, next } = neighboringLessons(entry);
    for (const [id, target] of [["lesson-previous", previous], ["lesson-next", next]]) {
        element(id).value = target?.id ?? "";
        element(id).disabled = freePlay || loading || !target;
    }
}

function setTempo(value) {
    currentBpm = practiceBpm(value);
    bpmInput.value = positionFromBpm(currentBpm);
    bpmInput.setAttribute("aria-valuenow", String(currentBpm));
    bpmInput.setAttribute("aria-valuetext", `${currentBpm} BPM`);
    element("bpm-level").textContent = currentBpm;
    element("bpm-down").disabled = !lesson || currentBpm <= MIN_BPM;
    element("bpm-up").disabled = !lesson || currentBpm >= MAX_BPM;
    updateTempoReset();
    progressView.renderLesson();
}

function updateTempoReset() {
    const button = element("lesson-tempo");
    const lessonTempo = lesson ? practiceBpm(practiceDefaults(lesson).bpm) : null;
    button.disabled = freePlay || !lesson || currentBpm === lessonTempo;
    button.setAttribute("aria-label", lesson ? `Restore lesson tempo (${lessonTempo} BPM)` : "Restore lesson tempo");
    button.title = button.getAttribute("aria-label");
}

function updateSummary() {
    const previousBars = analyticsView.completedBars;
    const previousAchievement = masteryMeter?.achievement;
    analyticsView.update(assessment, sessionElapsedSeconds, lastSession);
    if (masteryMeter?.achievement && !previousAchievement) progressView.announceMastery();
    else if (masteryMeter && analyticsView.completedBars !== previousBars) progressView.renderMastery();
}

function updateAssessment() {
    if (freePlay) return;
    if (assessment && playback?.running && assessment.origin === playback.origin) {
        const now = audioTimeForEvent(audio.context, performance.now());
        // A new output-clock anchor can briefly move back across a completed bar.
        sessionElapsedSeconds = Math.max(sessionElapsedSeconds, now - assessment.origin);
        for (const result of assessment.advance(now)) showFeedback(result);
    }
    updateSummary();
}

function showStatus(message, error = false) {
    if (status.textContent !== message) status.textContent = message;
    status.dataset.error = String(error);
}

const volumeLabels = { guide: "guide drums", metronome: "metronome", backing: "backing track" };

function updateMuteButton(bus, muted) {
    const button = element(`${bus}-mute`);
    const label = `${muted ? "Unmute" : "Mute"} ${volumeLabels[bus]}`;
    button.setAttribute("aria-pressed", String(muted));
    button.setAttribute("aria-label", label);
    button.title = label;
}

function updateAccompaniment() {
    const mode = freePlay ? "metronome" : preferences.accompanimentByLesson[activeLessonId] ?? "metronome";
    accompanimentInput.disabled = freePlay || !activeLessonId;
    accompanimentInput.value = mode;
    element("metronome-control").hidden = mode !== "metronome";
    element("backing-control").hidden = mode !== "backing";
}

function updateAnalyticsInstruments() {
    const tracks = lesson.tracks.filter(track => !preferences.disabledInstruments.includes(track.instrument));
    const instruments = tracks.map(track => track.instrument);
    masteryEligible = fullLessonConfiguration(lesson, new Set(instruments));
    const objectives = Object.fromEntries(tracks.map(({ instrument, notes, dynamics }) =>
        [instrument, dynamicsObjectives(instrument, new Set(notes.map(tick => noteDynamic(dynamics, tick))), selectedBase())]));
    const stabilityTracks = (practiceDefaults(lesson).stabilityTracks ?? []).filter(instrument => instruments.includes(instrument));
    analyticsView.setInstruments(instruments, { objectives, stabilityTracks });
    updateVelocityThresholds();
}

function updateVelocityThresholds() {
    analyticsView.setVelocityThresholds(instrument =>
        effectiveDynamicsThresholds(instrument, preferences, preferences.dynamicsByInstrument, selectedBase()));
}

function toggleTrack(instrument) {
    stop("Tracks changed · Press Space or Start to restart", SessionEnd.TRACKS);
    preferences.disabledInstruments = preferences.disabledInstruments.includes(instrument)
        ? preferences.disabledInstruments.filter(value => value !== instrument)
        : [...preferences.disabledInstruments, instrument];
    assessment = null;
    sessionElapsedSeconds = 0;
    updateAnalyticsInstruments();
    progressView.renderLesson();
    notationView.updateInstruments(preferences.disabledInstruments);
    persistPractice();
    draw();
    element("notation-panel").focus({ preventScroll: true });
}

function updateVolumes(save = true) {
    for (const bus of Object.keys(VOLUME_MAX)) {
        const slider = element(`${bus}-volume`);
        const volume = volumeFromPosition(Number(slider.value), VOLUME_MAX[bus]);
        slider.setAttribute("aria-valuenow", String(volume));
        slider.setAttribute("aria-valuetext", `${volume}%`);
        const muted = element(`${bus}-mute`).getAttribute("aria-pressed") === "true";
        element(`${bus}-level`).textContent = `${volume}%`;
        audio?.setVolume(bus, volume / 100, muted);
        preferences[`${bus}Volume`] = volume;
        preferences[`${bus}Muted`] = muted;
    }
    if (save) persistPractice();
}

function displayFreeTime(ms) {
    const seconds = Math.max(0, Math.floor(ms / 1000));
    setText("free-time", `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`);
}

function draw() {
    if (freePlay) {
        if (sessionIdentity) {
            displayFreeTime(Date.now() - sessionIdentity.startedAt);
            animation = requestAnimationFrame(draw);
        }
        return;
    }
    updateAssessment();
    const beat = playback?.running
        ? playback.beatAt(audioTimeForEvent(audio.context, performance.now())) : 0;
    notationView.updatePlayback(beat, Boolean(playback?.running), assessment);
    const positiveBeat = Math.max(0, beat);
    const loopBeats = lesson.bars * BEATS_PER_BAR;
    position.textContent = [
        `Bar ${Math.floor(positiveBeat / BEATS_PER_BAR) % lesson.bars + 1} / ${lesson.bars}`,
        `Beat ${Math.floor(positiveBeat) % BEATS_PER_BAR + 1}`,
        `Loop ${Math.floor(positiveBeat / loopBeats) + 1}`,
    ].join(" · ");
    if (playback?.running) {
        showStatus(beat < 0 ? `Count-in · ${Math.min(BEATS_PER_BAR, Math.ceil(-beat))}` : "Playing");
        animation = requestAnimationFrame(draw);
    }
}

function stop(message = "Stopped", terminationReason = SessionEnd.STOP) {
    startRequest++;
    starting = false;
    const identity = sessionIdentity;
    sessionIdentity = null;
    updateAssessment();
    playback?.stop();
    const mastery = masteryMeter?.result;
    masteryMeter = null;
    const report = analyticsView.report;
    if (identity && !freePlay && report?.overall.score != null && assessment.hits.some(hit =>
        hit.expected && resultBar(assessment, hit) < analyticsView.completedBars)) {
        lastSession = {
            score: Math.round(report.overall.score),
            consistency: report.consistency?.score == null ? null : Math.round(report.consistency.score),
            dynamics: report.dynamics?.score == null ? null : Math.round(report.dynamics.score),
            stability: report.stability?.score == null ? null : Math.round(report.stability.score),
            stabilityPads: Object.fromEntries(report.pads.filter(pad => pad.stability !== null).map(pad =>
                [pad.instrument, Math.round(pad.stability)])),
            durationSeconds: Math.floor(sessionElapsedSeconds),
            bpm: assessment.bpm,
            baseVelocity: assessment.baseVelocity,
        };
        saveLastSession(browserStorage, activeEntry.id, lastSession);
    }
    if (identity) {
        const endedAt = Math.max(identity.startedAt, mastery?.achievedAt ?? 0, Date.now());
        if (freePlay) displayFreeTime(endedAt - identity.startedAt);
        const session = freePlay ? summarizeFreePlay({
            ...identity, endedAt, bpm: currentBpm, terminationReason,
        }) : summarizeSession(assessment, {
            ...identity, entry: activeEntry, lesson,
            endedAt, elapsedSeconds: sessionElapsedSeconds,
            completedBars: analyticsView.completedBars, liveReport: report, terminationReason, mastery,
        });
        if (session) {
            history.save(session);
            progressView.update();
        } else {
            progressView.renderLesson();
        }
    }
    if (animation !== null) cancelAnimationFrame(animation);
    animation = null;
    startButton.textContent = freePlay ? "Start ▶" : "Start loop ▶";
    startButton.dataset.running = "false";
    if (lesson) draw();
    showStatus(message);
}

async function loadLesson(id = lessonSelect.value, { initial = false } = {}) {
    const request = ++lessonRequest;
    stop("Loading lesson…", SessionEnd.LESSON);
    loading = true;
    freePlayInput.disabled = true;
    updateLessonPicker();
    startButton.disabled = true;
    startButton.setAttribute("aria-busy", "true");
    element("lesson-error").hidden = true;
    try {
        const { lesson: nextLesson, url, entry } = id === SWING_GENERATOR.id
            ? generateSwing(preferences.swingGenerator ?? DEFAULT_SWING)
            : await loadBundledLesson(id);
        if (request !== lessonRequest) return;
        lesson = nextLesson;
        lessonUrl = url;
        activeLessonId = id;
        activeEntry = entry ?? bundledLesson(id);
        generatorPlayed = false;
        updateAccompaniment();
        lastSession = previousAttempt();
        preferences.lastBundledLessonId = id;
        assessment = null;
        sessionElapsedSeconds = 0;
        updateAnalyticsInstruments();
        notationView.setLesson(lesson, preferences.disabledInstruments);
        void notationView.show();
        lessonSelect.dataset.loadedId = id;
        const requestedTempo = Object.hasOwn(preferences.tempos, id) ? preferences.tempos[id] : practiceDefaults(lesson).bpm;
        setTempo(requestedTempo);
        if (!initial) persistPractice();
        showStatus(currentBpm === requestedTempo ? "Ready"
            : `Tempo set to ${currentBpm} BPM (integer range ${MIN_BPM}–${MAX_BPM})`);
        draw();
    } catch (error) {
        if (request !== lessonRequest) return;
        const message = `${error.message}${lesson ? " Previous lesson kept; press Start to resume." : " Choose a lesson again to retry."}`;
        element("lesson-error").textContent = message;
        element("lesson-error").hidden = false;
        showStatus(message, true);
    } finally {
        if (request === lessonRequest) {
            loading = false;
            updateLessonPicker();
            freePlayInput.disabled = !lesson;
            lessonSelect.disabled = false;
            startButton.disabled = !lesson || (backendMode && (!history.available || history.loadingAccount));
            startButton.removeAttribute("aria-busy");
        }
    }
}

freePlayInput.addEventListener("change", () => {
    stop("Ready", SessionEnd.LESSON);
    freePlay = freePlayInput.checked;
    element("free-panel").hidden = !freePlay;
    lessonSelect.disabled = freePlay;
    updateLessonPicker();
    for (const id of ["guide-volume", "guide-mute", "count-in"]) element(id).disabled = freePlay;
    updateAccompaniment();
    setTempo(preferences.tempos[freePlay ? "free-play" : activeLessonId] ?? practiceDefaults(lesson).bpm);
    displayFreeTime(0);
    if (!freePlay) draw();
    startButton.textContent = freePlay ? "Start ▶" : "Start loop ▶";
    element(freePlay ? "free-panel" : "notation-panel").focus({ preventScroll: true });
});

function sessionId() {
    return crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)),
        byte => byte.toString(16).padStart(2, "0")).join("");
}

startButton.addEventListener("click", async () => {
    if (starting || playback?.running) {
        stop();
        return;
    }
    if (loading || !lesson || (backendMode && (!history.available || history.loadingAccount))) return;
    const invalidSetting = [toleranceInput, latencyInput, ...Object.values(dynamicsInputs), ...Object.values(percentInputs)]
        .find(input => !input.validity.valid);
    if (!freePlay && invalidSetting) {
        element("practice-panel").open = true;
        const group = invalidSetting.closest(".dynamics-settings");
        if (group) group.open = true;
        invalidSetting.reportValidity();
        showStatus("Check the highlighted practice setting before starting", true);
        return;
    }
    const request = ++startRequest;
    starting = true;
    startButton.textContent = "Stop ■";
    startButton.dataset.running = "true";
    showStatus("Starting audio…");
    try {
        if (!audio) {
            const context = new AudioContext({ latencyHint: "interactive" });
            audio = new DrumAudio(context);
            playback = new Playback({
                clock: () => context.currentTime,
                schedule: (instrument, time, accent, dynamic) => audio.schedule(instrument, time, accent, dynamic),
                scheduleBacking: (event, time) => audio.scheduleBacking(event, time),
                cancel: () => audio.stop(),
            });
            context.addEventListener("statechange", () => {
                if (playback.running && context.state !== "running") stop("Audio interrupted · Press Start to restart", SessionEnd.AUDIO);
            });
        }
        await audio.context.resume();
        if (request !== startRequest) return;
        if (audio.context.state !== "running") throw new Error("Audio is unavailable. Try Start again.");
        if (freePlay) {
            updateVolumes(false);
            playback.start(lesson, {
                bpm: currentBpm, countIn: false, disabledInstruments: lesson.tracks.map(track => track.instrument),
            });
            sessionIdentity = { id: sessionId(), startedAt: Date.now() };
            starting = false;
            element("free-panel").focus({ preventScroll: true });
            showStatus("Playing");
            draw();
            return;
        }
        showStatus("Loading drum sounds…");
        const samplesReady = await audio.loadSamples();
        if (request !== startRequest) return;
        if (audio.context.state !== "running") throw new Error("Audio is unavailable. Try Start again.");
        element("guide-sound-status").textContent = samplesReady ? "Guide drums: acoustic recordings."
            : "Could not load drum recordings. Check the connection, then press Start to retry.";
        if (!samplesReady) throw new Error("Drum recordings could not load. Press Start to retry.");
        const backing = accompanimentInput.value === "backing";
        let preparedBacking;
        if (backing && lesson.backing?.midi) {
            showStatus("Loading backing track…");
            preparedBacking = await loadBackingMidi(lesson.backing, lessonUrl);
            if (request !== startRequest) return;
            if (audio.context.state !== "running") throw new Error("Audio is unavailable. Try Start again.");
        }
        updateVolumes(false);
        if (activeEntry.generator && generatorPlayed) {
            ({ lesson, entry: activeEntry } = generateSwing(activeEntry.generator));
            notationView.setLesson(lesson, preferences.disabledInstruments);
            await notationView.show();
            if (request !== startRequest) return;
        }
        generatorPlayed = Boolean(activeEntry.generator);
        analyticsView.clearVelocity();
        playback.start(lesson, {
            bpm: currentBpm, countIn: countInInput.checked, disabledInstruments: preferences.disabledInstruments,
            backing, preparedBacking,
        });
        assessment = new Assessment(lesson, {
            origin: playback.origin,
            bpm: currentBpm,
            toleranceMs: Number(toleranceInput.value),
            latencyOffsetMs: Number(latencyInput.value),
            disabledInstruments: preferences.disabledInstruments,
            baseVelocity: selectedBase(),
            dynamicsThresholds: preferences,
            dynamicsByInstrument: preferences.dynamicsByInstrument,
        });
        const startedAt = Date.now();
        const now = audioTimeForEvent(audio.context, performance.now());
        sessionIdentity = {
            id: sessionId(),
            startedAt,
            originAt: startedAt + Math.round((assessment.origin - now) * 1000),
        };
        masteryMeter = new MasteryMeter(assessment, lesson, activeEntry, startedAt);
        sessionElapsedSeconds = 0;
        progressView.renderLesson();
        element("notation-panel").focus({ preventScroll: true });
        starting = false;
        draw();
    } catch (error) {
        if (request === startRequest) {
            stop();
            showStatus(`Could not start playback: ${error.message}`, true);
        }
    }
});

for (const bus of Object.keys(VOLUME_MAX)) {
    const slider = element(`${bus}-volume`);
    slider.addEventListener("input", updateVolumes);
    bindSliderKeys(slider, {
        value: () => preferences[`${bus}Volume`], min: 0, max: VOLUME_MAX[bus],
        position: value => positionFromVolume(value, VOLUME_MAX[bus]),
    });
    element(`${bus}-mute`).addEventListener("click", event => {
        const button = event.currentTarget;
        const muted = button.getAttribute("aria-pressed") !== "true";
        updateMuteButton(bus, muted);
        updateVolumes();
    });
}
function changeTempo(value) {
    stop("Tempo changed · Press Start to restart", SessionEnd.TEMPO);
    setTempo(value);
    if (activeLessonId) {
        preferences.tempos[freePlay ? "free-play" : activeLessonId] = currentBpm;
        persistPractice();
    }
}

bpmInput.addEventListener("input", () => changeTempo(bpmFromPosition(Number(bpmInput.value))));
element("bpm-down").addEventListener("click", () => changeTempo(currentBpm - 5));
element("bpm-up").addEventListener("click", () => changeTempo(currentBpm + 5));
bindSliderKeys(bpmInput, {
    value: () => currentBpm, min: MIN_BPM, max: MAX_BPM, position: positionFromBpm,
});
countInInput.addEventListener("change", () => {
    stop("Count-in changed · Press Start to restart", SessionEnd.SETTINGS);
    preferences.countIn = countInInput.checked;
    persistPractice();
});
accompanimentInput.addEventListener("change", () => {
    stop("Accompaniment changed · Press Start to restart", SessionEnd.SETTINGS);
    preferences.accompanimentByLesson[activeLessonId] = accompanimentInput.value;
    updateAccompaniment();
    persistPractice();
});
for (const [input, setting] of [[toleranceInput, "toleranceMs"], [latencyInput, "latencyOffsetMs"]]) {
    input.addEventListener("input", () => {
        stop("Timing settings changed · Press Start to restart", SessionEnd.SETTINGS);
        if (input.validity.valid) {
            preferences[setting] = Number(input.value);
            persistPractice();
        }
    });
}
for (const [key, input] of Object.entries(percentInputs)) {
    input.value = preferences[key];
    input.addEventListener("input", () => {
        stop("Velocity targets changed · Press Start to restart", SessionEnd.SETTINGS);
        for (const field of Object.values(percentInputs)) field.setCustomValidity("");
        if (Object.values(percentInputs).some(field => !field.validity.valid)) return;
        const values = Object.fromEntries(Object.entries(percentInputs).map(([name, field]) => [name, field.valueAsNumber]));
        if (!validVelocityPercentages(values)) {
            input.setCustomValidity("Keep the ghost maximum below and the accent minimum above the normal range.");
            return;
        }
        Object.assign(preferences, values);
        velocityControl.describe();
        analyticsView.clearVelocity();
        updateVelocityThresholds();
        persistPractice();
    });
}
for (const input of Object.values(dynamicsInputs)) {
    input.addEventListener("input", () => {
        stop("Dynamics thresholds changed · Press Start to restart", SessionEnd.SETTINGS);
        for (const field of Object.values(dynamicsInputs)) field.setCustomValidity("");
        if (Object.values(dynamicsInputs).some(field => !field.validity.valid)) return;
        const thresholds = Object.fromEntries(Object.entries(dynamicsInputs)
            .map(([setting, field]) => [setting, Number(field.value)]));
        if (!validDynamicsThresholds(thresholds)) {
            input.setCustomValidity("Ghost note maximum must be below accent minimum.");
            return;
        }
        const instrument = dynamicsInstrument.value;
        if (instrument) {
            preferences.dynamicsByInstrument[instrument] = thresholds;
            useDefaultThresholds.hidden = false;
        } else {
            Object.assign(preferences, thresholds, { useSnareGhostDefault: false });
        }
        analyticsView.clearVelocity();
        updateVelocityThresholds();
        persistPractice();
    });
}
dynamicsInstrument.addEventListener("change", showDynamicsThresholds);
useDefaultThresholds.addEventListener("click", () => {
    stop("Dynamics thresholds changed · Press Start to restart", SessionEnd.SETTINGS);
    delete preferences.dynamicsByInstrument[dynamicsInstrument.value];
    analyticsView.clearVelocity();
    updateVelocityThresholds();
    showDynamicsThresholds();
    dynamicsInstrument.focus();
    persistPractice();
});
document.addEventListener("keydown", event => {
    if (event.target.closest?.("#practice-activity, #session-report")) return;
    if (keyboardTransport(event)) {
        event.preventDefault();
        if (!startButton.disabled) startButton.click();
        return;
    }
    if (freePlay || !playback?.running || !assessment) return;
    const instrument = keyboardInstrument(event, preferences.keyBindings);
    if (!instrument || !assessment.tracks.has(instrument)) return;
    event.preventDefault();
    recordInputHit({ instrument, originalTimeStamp: event.timeStamp, source: "keyboard" });
});
element("notation-retry").addEventListener("click", () => { void notationView.show(); });
element("midi-connect").addEventListener("click", () => midi.connect());
element("lesson-tempo").addEventListener("click", () => {
    if (!lesson) return;
    stop("Lesson tempo restored · Press Start to restart", SessionEnd.TEMPO);
    delete preferences.tempos[activeLessonId];
    setTempo(practiceDefaults(lesson).bpm);
    persistPractice();
});
element("reset-keys").addEventListener("click", () => {
    stop("Default keys restored · Press Start to restart", SessionEnd.SETTINGS);
    preferences.keyBindings = { ...DEFAULT_KEY_BINDINGS };
    updateKeyHints();
    persistPractice();
});
document.addEventListener("visibilitychange", () => {
    if (document.hidden && !freePlay && (starting || playback?.running)) stop("Tab hidden · Press Start to restart", SessionEnd.HIDDEN);
    if (!document.hidden) progressView.renderDailyGoal();
});
window.addEventListener("pagehide", () => { stop("Stopped", SessionEnd.EXIT); midi.disconnect(); });
window.addEventListener("pageshow", event => {
    if (event.persisted && (!backendMode || history.available)) midi.connect();
});
renderMidi(midi);
countInInput.checked = preferences.countIn;
updateAccompaniment();
toleranceInput.value = preferences.toleranceMs;
latencyInput.value = preferences.latencyOffsetMs;
for (const [instrument, { label }] of Object.entries(INSTRUMENTS)) {
    dynamicsInstrument.add(new Option(label, instrument));
}
showDynamicsThresholds();
for (const bus of Object.keys(VOLUME_MAX)) {
    element(`${bus}-volume`).value = positionFromVolume(preferences[`${bus}Volume`], VOLUME_MAX[bus]);
    updateMuteButton(bus, preferences[`${bus}Muted`]);
}
element("practice-settings-status").textContent = restoredPractice.warning
    || "Practice settings are saved automatically in this browser.";
element("practice-settings-status").dataset.warning = String(Boolean(restoredPractice.warning));
updateVolumes(false);
updateKeyHints();
updateLessonPicker();
loadLesson(preferences.lastBundledLessonId, { initial: true });

if (backendMode) {
    updateAccount = () => {
        if (history.available !== midiEnabled) {
            midiEnabled = history.available;
            if (midiEnabled) midi.connect();
            else midi.disconnect();
        }
        startButton.disabled = loading || !lesson || !history.available || history.loadingAccount;
        progressView.update();
    };
    updateAccount();
} else midi.connect();
