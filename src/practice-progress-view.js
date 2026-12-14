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

export class PracticeProgressView {
    constructor(history, lessonPicker, currentLesson) {
        this.history = history;
        this.lessonPicker = lessonPicker;
        this.currentLesson = currentLesson;
        this.trigger = element("daily-practice");
        this.popover = element("practice-activity");
        this.calendar = element("activity-calendar");
        this.popover.addEventListener("beforetoggle", event => {
            if (event.newState !== "open") return;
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
            try {
                const added = history.import(await file.text());
                this.update(`Imported ${quantity(added, "session")}. Existing sessions were kept.`);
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
        element("history-retry").addEventListener("click", () => {
            history.retry();
            this.update("Practice history saved.");
        });
        this.update();
        this.scheduleMidnight();
    }

    update(message = "", warning = false) {
        this.index = indexPractice(this.history.sessions);
        this.lessonPicker.updateProgress(this.index);
        this.renderLesson();
        this.renderDailyGoal();
        if (this.popover.matches(":popover-open")) this.renderActivity();
        const status = element("history-status");
        status.textContent = this.history.warning || message;
        status.dataset.warning = String(Boolean(this.history.warning || warning));
        element("history-retry").hidden = !this.history.pending.length;
        element("history-warning").textContent = this.history.warning;
        element("history-warning").hidden = !this.history.warning;
    }

    renderLesson() {
        const { entry, lastSession, showingSaved } = this.currentLesson();
        const section = element("lesson-progress");
        section.hidden = !entry;
        if (!entry) return;
        const { masteredBpm, targetBpm, mastered, durationMs, sessions, latest } = lessonProgress(this.index, entry);
        section.dataset.mastered = String(mastered);
        element("mastered-label").textContent = targetBpm === null ? "Mastered BPM" : "Mastered / Target BPM";
        element("mastered-bpm").textContent = targetBpm === null ? (masteredBpm === null ? "—" : `${masteredBpm} BPM`)
            : `${masteredBpm ?? "—"} / ${targetBpm} BPM${mastered ? " ✓" : ""}`;
        const progress = element("mastery-progress");
        progress.hidden = targetBpm === null;
        progress.value = targetBpm === null ? 0 : Math.min((masteredBpm ?? 0) / targetBpm, 1);
        element("lesson-practice-time").textContent = duration(durationMs);
        element("lesson-session-count").textContent = quantity(sessions, "session");

        const latestScore = latest?.liveScores.overall;
        const score = latest ? (latestScore === null ? null : Math.round(latestScore)) : lastSession?.score;
        const bpm = latest?.bpm ?? lastSession?.bpm;
        const alreadyShown = showingSaved && lastSession && score === lastSession.score && bpm === lastSession.bpm;
        element("history-last").hidden = bpm == null || alreadyShown;
        element("history-last-score").textContent = bpm == null ? "" : `${score == null ? "—" : `${score}/100`} · ${bpm} BPM`;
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
        this.renderDay(this.selectedDay);
    }

    daySummary(day) {
        return day ? `${duration(day.durationMs)} practiced · ${quantity(day.sessions, "session")} · ${quantity(day.lessons.size, "lesson")}`
            : "No logged practice";
    }

    renderDay(key) {
        if (!key) return;
        const day = this.index.days.get(key);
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

    exportHistory() {
        this.history.refresh();
        const data = new Blob([this.history.export()], { type: "application/json" });
        const url = URL.createObjectURL(data);
        const link = document.createElement("a");
        link.href = url;
        link.download = `rhythm-trainer-history-${localDate(Date.now())}.json`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        this.update("Practice history exported.");
    }
}
