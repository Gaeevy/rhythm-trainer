import { lessonProgress } from "./practice-progress.js";

function labelRow(button, title) {
    const label = document.createElement("span");
    label.className = "lesson-menu-title";
    label.textContent = title;
    const progress = document.createElement("span");
    progress.className = "lesson-menu-progress";
    progress.setAttribute("aria-hidden", "true");
    progress.hidden = true;
    button.setAttribute("aria-label", title);
    button.append(label, progress);
    return progress;
}

/** One lesson control with folder flyouts. Opening folders never changes practice. */
export class LessonPicker {
    constructor(button, menu, groups, onSelect) {
        this.button = button;
        this.menu = menu;
        this.folders = new Map();
        this.items = new Map();
        for (const [group, lessons] of groups) {
            const parts = group.split("/");
            let parent = null;
            for (const [index, part] of parts.entries()) {
                const path = parts.slice(0, index + 1).join("/");
                if (!this.folders.has(path)) this.addFolder(path, part || "Other", parent);
                parent = path;
            }
            const { panel } = this.folders.get(group);
            for (const lesson of lessons) {
                const item = document.createElement("button");
                item.type = "button";
                item.role = "menuitemradio";
                item.dataset.lessonId = lesson.id;
                const progress = labelRow(item, lesson.title);
                this.items.set(lesson.id, { lesson, group, item, progress });
                item.title = lesson.title;
                item.setAttribute("aria-checked", "false");
                item.addEventListener("click", () => { this.close(); onSelect(lesson.id); });
                panel.append(item);
            }
        }
        button.addEventListener("click", () => {
            if (menu.matches(":popover-open")) this.close();
            else this.open(true);
        });
        button.addEventListener("keydown", event => {
            if (!["ArrowDown", "ArrowUp"].includes(event.key)) return;
            event.preventDefault();
            this.open(true, event.key === "ArrowUp");
        });
        menu.addEventListener("toggle", event => {
            button.setAttribute("aria-expanded", String(event.newState === "open"));
            if (event.newState === "closed") this.hideFolders();
        });
        menu.addEventListener("keydown", event => this.navigate(event));
        window.addEventListener("resize", () => { if (menu.matches(":popover-open")) this.close(); });
    }

    addFolder(group, name, parent) {
        const folder = document.createElement("button");
        folder.type = "button";
        folder.role = "menuitem";
        folder.dataset.folder = group;
        const progress = labelRow(folder, name);
        folder.setAttribute("aria-haspopup", "menu");
        folder.setAttribute("aria-expanded", "false");

        const panel = document.createElement("div");
        panel.role = "menu";
        panel.id = `lesson-submenu-${this.folders.size}`;
        panel.className = "lesson-submenu";
        panel.dataset.group = group;
        panel.setAttribute("aria-label", name);
        panel.hidden = true;
        folder.setAttribute("aria-controls", panel.id);

        const parentFolder = this.folders.get(parent);
        if (parentFolder) {
            panel.classList.add("lesson-child-menu");
            parentFolder.panel.classList.add("lesson-folder-menu");
            const back = document.createElement("button");
            back.type = "button";
            back.role = "menuitem";
            back.className = "lesson-back";
            back.textContent = `← ${parentFolder.folder.getAttribute("aria-label")}`;
            back.addEventListener("click", () => this.backFrom(group));
            panel.append(back);
            parentFolder.panel.append(folder);
        } else {
            this.menu.append(folder);
        }
        folder.addEventListener("pointerenter", event => {
            if (event.pointerType === "mouse"
                && (!parentFolder || this.menu.classList.contains("lesson-menu-wide"))) this.showFolder(group);
        });
        folder.addEventListener("click", () => this.showFolder(group, Boolean(parentFolder)));
        this.folders.set(group, { folder, panel, parent, progress });
        this.menu.append(panel);
    }

    updateProgress(index, liveAchievement) {
        const totals = new Map([...this.folders.keys()].map(group => [group, { mastered: 0, targets: 0 }]));
        for (const { lesson, group, item, progress } of this.items.values()) {
            if (!lesson.lessonRevision) continue; // Generator progress belongs to individual settings.
            const { masteredBpm, targetBpm, mastered, durationMs } = lessonProgress(index, lesson, { liveAchievement });
            const practiced = durationMs > 0 || masteredBpm !== null;
            const state = mastered ? "Mastered" : practiced ? "In progress" : "Not started";
            const bpm = targetBpm === null ? (masteredBpm === null ? "" : `${masteredBpm} BPM`)
                : `${masteredBpm ?? "—"}/${targetBpm}`;
            progress.textContent = `${mastered ? "✓" : practiced ? "◌" : "○"} ${bpm}`.trimEnd();
            progress.hidden = false;
            item.dataset.mastered = String(mastered);
            item.setAttribute("aria-description", bpm ? `${state} · ${bpm}` : state);
            if (targetBpm === null) continue;
            for (let path = group; path !== null; path = this.folders.get(path).parent) {
                const total = totals.get(path);
                total.targets++;
                total.mastered += Number(mastered);
            }
        }
        for (const [group, { folder, progress }] of this.folders) {
            const { mastered, targets } = totals.get(group);
            progress.hidden = targets === 0;
            progress.textContent = targets ? `${mastered}/${targets}` : "";
            if (targets) folder.setAttribute("aria-description", `${mastered} of ${targets} lessons mastered`);
        }
    }

    select(lesson) {
        this.button.value = lesson.id;
        this.button.dataset.group = lesson.group;
        this.button.querySelector("span").textContent = lesson.title;
        this.button.title = `${lesson.group || "Other"} / ${lesson.title}`;
        for (const item of this.menu.querySelectorAll("[data-lesson-id]")) {
            item.setAttribute("aria-checked", String(item.dataset.lessonId === lesson.id));
        }
    }

    hideFolders() {
        for (const { folder, panel } of this.folders.values()) {
            folder.setAttribute("aria-expanded", "false");
            panel.hidden = true;
        }
    }

    showFolder(group, focus = false) {
        const { folder, panel, parent } = this.folders.get(group);
        const wide = this.menu.classList.contains("lesson-menu-wide");
        this.hideFolders();
        for (let path = group; path !== null; path = this.folders.get(path).parent) {
            const ancestor = this.folders.get(path);
            ancestor.folder.setAttribute("aria-expanded", "true");
            if (wide && ancestor.parent === null) ancestor.panel.hidden = false;
        }
        panel.hidden = false;
        if (wide && parent !== null) {
            const folderTop = folder.getBoundingClientRect().top;
            const menuTop = this.menu.getBoundingClientRect().top;
            panel.style.setProperty("--child-top", `${Math.max(0, Math.min(folderTop, innerHeight - panel.offsetHeight - 8) - menuTop)}px`);
        }
        if (focus) (panel.querySelector("button:not(.lesson-back)") || folder).focus();
    }

    backFrom(group) {
        const { folder, parent } = this.folders.get(group);
        if (parent === null) this.hideFolders();
        else this.showFolder(parent);
        folder.focus();
    }

    open(focus = false, last = false) {
        this.hideFolders();
        const rect = this.button.getBoundingClientRect();
        const folderWidth = innerWidth <= 600 ? 140 : 180;
        const wide = innerWidth >= 740;
        const songWidth = wide ? 200 : 0;
        const lessonWidth = Math.min(330, innerWidth - folderWidth - songWidth - 16);
        this.menu.classList.toggle("lesson-menu-wide", wide);
        this.menu.style.setProperty("--submenu-width", `${lessonWidth}px`);
        this.menu.style.setProperty("--song-menu-width", `${songWidth}px`);
        this.menu.style.left = `${Math.max(8, Math.min(rect.left, innerWidth - folderWidth - songWidth - lessonWidth - 8))}px`;
        this.menu.style.top = `${Math.max(8, Math.min(rect.bottom + 6, innerHeight - Math.min(480, innerHeight * 0.7) - 8))}px`;
        if (!this.menu.matches(":popover-open")) this.menu.showPopover();
        if (focus) [...this.menu.querySelectorAll(":scope > button")].at(last ? -1 : 0).focus();
    }

    close() {
        this.menu.hidePopover();
        this.button.focus({ preventScroll: true });
    }

    navigate(event) {
        const item = event.target.closest("button");
        if (!item || event.ctrlKey || event.metaKey || event.altKey) return;
        const panel = item.closest('[role="menu"]');
        const items = [...panel.querySelectorAll(":scope > button")];
        const index = items.indexOf(item);
        const positions = { ArrowDown: (index + 1) % items.length, ArrowUp: (index - 1 + items.length) % items.length,
            Home: 0, End: items.length - 1 };
        if (Object.hasOwn(positions, event.key)) {
            event.preventDefault(); items[positions[event.key]].focus();
        } else if (event.key === "ArrowRight" && item.hasAttribute("data-folder")) {
            event.preventDefault(); this.showFolder(item.dataset.folder, true);
        } else if (event.key === "ArrowLeft" && panel !== this.menu) {
            event.preventDefault(); this.backFrom(panel.dataset.group);
        } else if (event.key === "Escape") {
            event.preventDefault(); this.close();
        } else if (event.key === "Tab") {
            this.menu.hidePopover();
        } else if (/^\S$/.test(event.key)) {
            const match = [...items.slice(index + 1), ...items.slice(0, index + 1)]
                .find(button => button.textContent.toLowerCase().startsWith(event.key.toLowerCase()));
            if (match) { event.preventDefault(); match.focus(); }
        }
    }
}
