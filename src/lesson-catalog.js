import { BUNDLED_LESSONS } from "../generated/lesson-catalog.js";
import { SWING_GENERATOR } from "./swing-generator.js";
import { parseLesson } from "./lesson.js";

const entriesById = new Map();
const entriesByGroup = new Map();

for (const entry of BUNDLED_LESSONS) {
    entriesById.set(entry.id, entry);
    if (!entriesByGroup.has(entry.group)) entriesByGroup.set(entry.group, []);
    entriesByGroup.get(entry.group).push(entry);
}

entriesById.set(SWING_GENERATOR.id, SWING_GENERATOR);
entriesByGroup.get("Swing")?.unshift(SWING_GENERATOR);

for (const [group, entries] of entriesByGroup) {
    if (!group.startsWith("Songs/") || entries.some(entry => entry.order !== undefined)) continue;
    const sections = Map.groupBy(entries, entry => entry.title.replace(/ \d{2} · .*$/, ""));
    entriesByGroup.set(group, [...sections.values()].flatMap(section =>
        section.sort((left, right) => left.title.localeCompare(right.title))));
}

export const defaultLessonId = BUNDLED_LESSONS[0].id;

export function bundledLesson(id) {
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

export async function loadBundledLesson(id) {
    const entry = bundledLesson(id);
    if (!entry) throw new Error("Unknown bundled lesson");
    const path = entry.path.split("/").map(encodeURIComponent).join("/");
    const url = new URL(`../lessons/${path}`, import.meta.url);
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Could not load lesson (HTTP ${response.status})`);
    const lesson = parseLesson(await response.text());
    if (lesson.version === 3 && lesson.id !== id) throw new Error("Lesson ID differs from catalog");
    return { lesson, url };
}
