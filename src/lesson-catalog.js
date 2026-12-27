import { SWING_GENERATOR } from "./swing-generator.js";
import { parseLesson } from "./lesson.js";

const entriesById = new Map();
const entriesByGroup = new Map();

export let defaultLessonId;

export function installCatalog(entries) {
    entriesById.clear();
    entriesByGroup.clear();
    defaultLessonId = entries[0]?.id ?? SWING_GENERATOR.id;
    for (const entry of entries) {
        entriesById.set(entry.id, entry);
        if (!entriesByGroup.has(entry.group)) entriesByGroup.set(entry.group, []);
        entriesByGroup.get(entry.group).push(entry);
    }

    entriesById.set(SWING_GENERATOR.id, SWING_GENERATOR);
    if (!entriesByGroup.has("Swing")) entriesByGroup.set("Swing", []);
    entriesByGroup.get("Swing").unshift(SWING_GENERATOR);
}

installCatalog([]);

export async function loadServerCatalog() {
    const response = await fetch("/api/v1/lessons");
    if (!response.ok) throw new Error(`Could not load catalog (HTTP ${response.status})`);
    installCatalog(await response.json());
}

export function catalogLesson(id) {
    return entriesById.get(id);
}

export function* lessonGroups() {
    yield* entriesByGroup;
}

export function neighboringLessons(entry) {
    const group = entriesByGroup.get(entry.group);
    const index = group.indexOf(entry);
    return { previous: group[index - 1], next: group[index + 1] };
}

export async function loadCatalogLesson(id) {
    const entry = catalogLesson(id);
    if (!entry) throw new Error("Unknown lesson");
    // The logical path retains the original backing folder across group changes.
    const path = entry.path.split("/").map(encodeURIComponent).join("/");
    const url = new URL(`../assets/backing/${path}`, import.meta.url);
    const digest = entry.contentHash ? "?digest=" + entry.contentHash : "";
    const response = await fetch("/api/v1/lessons/" + id + digest);
    if (response.status === 409 || response.status === 404 && entry.contentHash) {
        throw new Error("Lesson changed. Reload the page to update the catalog.");
    }
    if (!response.ok) throw new Error(`Could not load lesson (HTTP ${response.status})`);
    const lesson = parseLesson(await response.text());
    if (lesson.version === 3 && lesson.id !== id) throw new Error("Lesson ID differs from catalog");
    return { lesson, url };
}
