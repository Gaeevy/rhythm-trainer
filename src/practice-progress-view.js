import { SCORING_VERSION } from "./session-summary.js";
import { setupSessionReport, reportable } from "./session-report.js";
import { activityLevel, calendarDate, indexPractice, lessonProgress, localDate,
    MINUTE_MS, offsetDays, PROGRESSION, recentDuration } from "./practice-progress.js";

const element = id => document.getElementById(id);
const dateLabel = new Intl.DateTimeFormat(undefined, { dateStyle: "long" });
const monthLabel = new Intl.DateTimeFormat(undefined, { month: "short" });

function minutes(ms) {
    return ms > 0 && ms < MINUTE_MS ? "<1" : String(Math.floor(ms / MINUTE_MS));
}

function duration(ms) {
    return `${minutes(ms)} min`;
}

function quantity(count, singular) {
    return `${count} ${singular}${count === 1 ? "" : "s"}`;
}

function prepareDownload(link, text, filename) {
    const data = new Blob([text], { type: "application/json" });
    link.href = URL.createObjectURL(data);
    link.download = filename;
}

export class PracticeProgressView {
    constructor(history, lessonPicker, currentLesson) {
        this.history = history;
        setupSessionReport(() => this.attempts());
        this.lessonPicker = lessonPicker;
        this.currentLesson = currentLesson;
        this.trigger = element("daily-practice");
        this.popover = element("practice-activity");
        this.calendar = element("activity-calendar");
        this.activityExport = element("activity-export");
        this.popover.addEventListener("beforetoggle", event => {
            if (event.newState !== "open") {
                this.clearActivityDownload();
                return;
            }
            this.positionPopover();
            this.renderDailyGoal();
            this.selectedDay = localDate(Date.now());
            this.renderActivity();
        });
        this.popover.addEventListener("toggle", event => {
            if (event.newState !== "open") return;
            const scroll = this.calendar.parentElement;
            scroll.scrollLeft = scroll.scrollWidth;
        });
        window.addEventListener("resize", () => {
            if (this.popover.matches(":popover-open")) this.positionPopover();
        });
        this.calendar.addEventListener("pointerover", event => {
            if (event.pointerType === "mouse" && event.target.dataset.date) this.renderDay(event.target.dataset.date);
        });
        this.calendar.addEventListener("pointerleave", () => {
            this.renderDay(this.calendar.contains(document.activeElement)
                ? document.activeElement.dataset.date : this.selectedDay);
        });
        this.calendar.addEventListener("focusin", event => {
            if (event.target.dataset.date) this.renderDay(event.target.dataset.date);
        });
        this.calendar.addEventListener("focusout", () => this.renderDay(this.selectedDay));
        this.calendar.addEventListener("click", event => {
            if (event.target.dataset.date) this.selectDay(event.target);
        });
        this.calendar.addEventListener("keydown", event => {
            const offsets = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -7, ArrowRight: 7 };
            if (!event.target.dataset.date || !Object.hasOwn(offsets, event.key)) return;
            event.preventDefault();
            const day = localDate(offsetDays(calendarDate(event.target.dataset.date), offsets[event.key]));
            this.cells.get(day)?.focus();
        });
        element("history-export").addEventListener("click", () => this.exportHistory());
        const fileInput = element("history-file");
        element("history-import").addEventListener("click", () => fileInput.click());
        fileInput.addEventListener("change", async () => {
            const file = fileInput.files[0];
            fileInput.value = "";
            if (!file) return;
            this.update("Importing practice history…");
            try {
                const added = await history.import(await file.text());
                if (added !== undefined) this.update(`Imported ${quantity(added, "session")}. Existing sessions were kept.`);
            } catch (error) {
                this.update(error.message, true);
            }
        });
        element("history-clear").addEventListener("click", () => {
            if (!window.confirm("Clear all detailed practice history from this browser?")) return;
            try {
                history.clear();
                this.update("Detailed practice history cleared.");
            } catch (error) {
                this.update(`Could not clear practice history. ${error.message}`, true);
            }
        });
        element("history-retry").addEventListener("click", async () => {
            await history.retry();
            this.update(history.backend ? "" : "Practice history saved.");
        });
        if (history.backend) {
            element("history-clear").hidden = true;
            element("history-storage-help").textContent = "Exports include sessions waiting to sync. Imports need a server connection.";
            this.conflictButton = document.createElement("button");
            this.conflictButton.type = "button";
            this.conflictButton.textContent = "Export conflicts";
            this.conflictButton.addEventListener("click", () => this.download(
                history.exportConflicts(), "rhythm-trainer-history-conflicts.json"));
            const rebuild = document.createElement("button");
            rebuild.type = "button";
            rebuild.textContent = "Rebuild history cache";
            rebuild.addEventListener("click", async () => {
                if (!window.confirm("Rebuild saved history from the server? Export a backup and close other Rhythm Trainer tabs first. Sessions waiting to sync will be kept.")) return;
                try {
                    await history.rebuildCache();
                    this.update();
                } catch (error) { this.update(error.message, true); }
            });
            element("history-clear").after(this.conflictButton, rebuild);
        }
        this.update();
        this.scheduleMidnight();
    }

    attempts() {
        const { entry } = this.currentLesson();
        return this.reports.get(entry?.id)?.filter(s => s.lessonRevision === entry.lessonRevision) ?? [];
    }

    update(message = "", warning = false) {
        const sessions = this.history.sessions;
        this.index = indexPractice(sessions);
        this.reports = new Map();
        for (const session of sessions) {
            if (!reportable(session)) continue;
            if (!this.reports.has(session.lessonId)) this.reports.set(session.lessonId, []);
            this.reports.get(session.lessonId).push(session);
        }
        this.lessonPicker.updateProgress(this.index, this.currentLesson().masteryMeter?.achievement);
        this.renderLesson();
        this.renderDailyGoal();
        if (this.popover.matches(":popover-open")) this.renderActivity();
        const status = element("history-status");
        status.textContent = message || this.history.warning || this.history.syncStatus || "";
        status.dataset.warning = String(Boolean(this.history.warning || warning));
        element("history-retry").hidden = !this.history.pending.length && !this.history.networkWarning;
        if (this.conflictButton) this.conflictButton.hidden = !this.history.conflicts.length;
        element("history-warning").textContent = this.history.warning;
        element("history-warning").hidden = !this.history.warning;
    }

    renderLesson() {
        const { entry, lastSession, showingSaved, masteryMeter, currentBpm } = this.currentLesson();
        this.renderMastery();
        element("lesson-history").hidden = !entry;
        element("open-report").hidden = !this.attempts().length;
        if (!entry) return;
        const { historicalBpm, targetBpm, previouslyMastered, durationMs, latest } =
            lessonProgress(this.index, entry, { currentBpm });
        const bpm = element("mastered-bpm");
        bpm.textContent = targetBpm === null ? (historicalBpm === null ? "—" : `${historicalBpm} BPM`)
            : `${historicalBpm ?? "—"} / ${targetBpm} BPM`;
        const history = historicalBpm === null ? "No historical Mastered BPM" : `Historical Mastered BPM ${historicalBpm}`;
        bpm.title = targetBpm === null ? history : `${history} · Target BPM ${targetBpm}`;
        bpm.setAttribute("aria-label", bpm.title);
        const check = element("selected-bpm-mastery");
        const achieved = masteryMeter?.achievement?.bpm === currentBpm;
        check.hidden = !achieved && !previouslyMastered;
        check.title = achieved ? `Selected ${currentBpm} BPM mastered this session`
            : `Selected ${currentBpm} BPM previously mastered`;
        check.setAttribute("aria-label", check.title);

        const time = element("lesson-practice-time");
        const totalMinutes = Math.floor(durationMs / MINUTE_MS);
        const hours = Math.floor(totalMinutes / 60);
        const remainder = totalMinutes % 60;
        time.textContent = hours ? `${hours}h ${remainder}m` : `${minutes(durationMs)}m`;
        time.dateTime = `PT${Math.floor(durationMs / 1000)}S`;
        time.title = `Total logged practice for this lesson: ${time.textContent}`;
        time.setAttribute("aria-label", time.title);

        const latestScore = latest && latest.scoringVersion <= SCORING_VERSION ? latest.liveScores.overall : null;
        const score = latest ? (latestScore === null ? null : Math.round(latestScore)) : lastSession?.score;
        const lastBpm = latest?.bpm ?? lastSession?.bpm;
        const alreadyShown = showingSaved && lastSession && score === lastSession.score && lastBpm === lastSession.bpm;
        element("history-last").hidden = lastBpm == null || alreadyShown;
        element("history-last-score").textContent = lastBpm == null ? "" : `${score == null ? "—" : `${score}/100`} · ${lastBpm} BPM`;
    }

    announceMastery() {
        const { entry, masteryMeter } = this.currentLesson();
        const { achievement } = masteryMeter;
        const { historicalBpm } = lessonProgress(this.index, entry);
        this.newRecord = achievement.bpm > (historicalBpm ?? 0) ? achievement : null;
        this.lessonPicker.updateProgress(this.index, achievement);
        this.renderLesson();
    }

    renderMastery() {
        const { entry, currentBpm, masteryMeter, masteryEligible } = this.currentLesson();
        const meter = element("live-mastery");
        meter.hidden = !entry;
        if (!entry) return;

        const required = masteryMeter?.result.requiredSeconds ?? PROGRESSION.minimumMasteryDurationSeconds;
        const progress = masteryMeter?.result.finalProgressSeconds ?? 0;
        const state = masteryEligible ? masteryMeter?.state ?? "waiting" : "ineligible";
        const bar = element("live-mastery-bar");
        meter.dataset.state = state;
        bar.max = required;
        bar.value = progress;
        const threshold = masteryMeter?.result.threshold ?? PROGRESSION.masteryScoreThreshold;
        const seconds = Number(progress.toFixed(1));
        const score = `${currentBpm} BPM · ${seconds} / ${required} seconds · Score ≥ ${threshold}`;
        const labels = {
            waiting: masteryMeter ? "Waiting for score" : "Start to track mastery",
            building: "Building progress",
            losing: "Losing progress",
            achieved: `${currentBpm} BPM mastered this session`,
            ineligible: "Enable all lesson instruments to track mastery.",
        };
        bar.title = state === "achieved" || state === "ineligible" ? labels[state] : `${score} · ${labels[state]}`;
        bar.setAttribute("aria-valuetext", bar.title);
        const status = element("live-mastery-status");
        const message = state === "achieved" ? `${labels.achieved}${this.newRecord === masteryMeter.achievement ? " · New record" : ""}` : "";
        if (status.textContent !== message) status.textContent = message;
    }

    renderDailyGoal() {
        const today = this.index.days.get(localDate(Date.now()))?.durationMs ?? 0;
        const goal = PROGRESSION.dailyPracticeGoalMinutes;
        const progress = Math.min(today / (goal * MINUTE_MS), 1);
        this.trigger.style.setProperty("--goal-progress", `${100 * progress}%`);
        element("daily-check").textContent = progress === 1 ? "✓" : "";
        element("daily-time").textContent = `${minutes(today)} / ${goal} min`;
        this.trigger.setAttribute("aria-label", `Practice Activity · ${duration(today)} today of ${goal} min`);
    }

    scheduleMidnight() {
        const midnight = new Date();
        midnight.setHours(24, 0, 0, 50);
        setTimeout(() => {
            this.renderDailyGoal();
            if (this.popover.matches(":popover-open")) this.renderActivity();
            this.scheduleMidnight();
        }, Math.max(50, midnight.getTime() - Date.now()));
    }

    positionPopover() {
        const anchor = this.trigger.getBoundingClientRect();
        const top = `${anchor.bottom + 6}px`;
        this.popover.style.top = top;
        this.popover.style.setProperty("--activity-side", `${Math.max(8, innerWidth - anchor.right)}px`);
        this.popover.style.setProperty("--activity-top", top);
    }

    renderActivity() {
        const todayKey = localDate(Date.now());
        const today = calendarDate(todayKey);
        const first = offsetDays(today, -89);
        const startRow = (first.getDay() + 6) % 7;
        this.calendar.style.setProperty("--weeks", Math.ceil((90 + startRow) / 7));
        const activeDate = this.calendar.contains(document.activeElement) ? document.activeElement.dataset.date : null;
        const nodes = [];
        this.cells = new Map();
        for (const [row, name] of [[2, "Mon"], [4, "Wed"], [6, "Fri"]]) {
            const label = document.createElement("span");
            label.className = "activity-weekday";
            label.textContent = name;
            label.style.gridArea = `${row} / 1`;
            nodes.push(label);
        }
        let lastMonthColumn = 0;
        for (let offset = 0; offset < 90; offset++) {
            const date = offsetDays(first, offset);
            const key = localDate(date);
            const column = 2 + Math.floor((offset + startRow) / 7);
            const row = 2 + (offset + startRow) % 7;
            if ((offset === 0 || date.getDate() === 1) && column - lastMonthColumn >= 2) {
                const label = document.createElement("span");
                label.className = "activity-month";
                label.textContent = monthLabel.format(date);
                label.style.gridArea = `1 / ${column}`;
                nodes.push(label);
                lastMonthColumn = column;
            }
            const day = this.index.days.get(key);
            const button = document.createElement("button");
            button.type = "button";
            button.className = "activity-cell";
            button.style.gridArea = `${row} / ${column}`;
            button.dataset.date = key;
            button.dataset.level = activityLevel(day?.durationMs ?? 0);
            button.setAttribute("aria-label", `${dateLabel.format(date)} · ${this.daySummary(day)}`);
            if (key === todayKey) button.setAttribute("aria-current", "date");
            this.cells.set(key, button);
            nodes.push(button);
        }
        this.calendar.replaceChildren(...nodes);
        this.selectDay(this.cells.get(this.selectedDay) ?? this.cells.get(todayKey));
        if (activeDate) this.cells.get(activeDate)?.focus({ preventScroll: true });
        element("activity-today").textContent = duration(recentDuration(this.index.days, today, 1));
        element("activity-week").textContent = duration(recentDuration(this.index.days, today, 7));
        element("activity-month").textContent = duration(recentDuration(this.index.days, today, 30));
        element("activity-all").textContent = duration(this.index.allTimeMs);
    }

    selectDay(button) {
        this.selectedDay = button.dataset.date;
        for (const cell of this.cells.values()) {
            cell.tabIndex = cell === button ? 0 : -1;
            cell.setAttribute("aria-pressed", String(cell === button));
        }
        this.clearActivityDownload();
        if (this.index.days.has(this.selectedDay)) {
            prepareDownload(this.activityExport, this.history.export(this.selectedDay), `rhythm-trainer-practice-${this.selectedDay}.json`);
        }
        this.renderDay(this.selectedDay);
    }

    clearActivityDownload() {
        if (this.activityExport.href) URL.revokeObjectURL(this.activityExport.href);
        this.activityExport.removeAttribute("href");
        this.activityExport.hidden = true;
    }

    daySummary(day) {
        return day ? `${duration(day.durationMs)} practiced · ${quantity(day.sessions, "session")} · ${quantity(day.lessons.size, "lesson")}`
            : "No logged practice";
    }

    renderDay(key) {
        if (!key) return;
        const day = this.index.days.get(key);
        this.activityExport.hidden = key !== this.selectedDay || !day;
        element("activity-date").textContent = dateLabel.format(calendarDate(key));
        element("activity-detail").textContent = this.daySummary(day);
        const lessons = [...(day?.lessons.values() ?? [])].sort((a, b) => a.title.localeCompare(b.title));
        element("activity-lessons").replaceChildren(...lessons.map(lesson => {
            const row = document.createElement("li"), title = document.createElement("span"), time = document.createElement("span");
            title.textContent = lesson.title;
            time.textContent = duration(lesson.durationMs);
            row.append(title, time);
            return row;
        }));
    }

    download(text, filename) {
        const link = document.createElement("a");
        prepareDownload(link, text, filename);
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    }

    async exportHistory() {
        const revision = this.history.revision;
        await this.history.refresh();
        if (this.history.backend && (!this.history.available || revision !== this.history.revision)) return;
        this.download(this.history.export(), `rhythm-trainer-history-${localDate(Date.now())}.json`);
        this.update("Practice history exported.");
    }
}
