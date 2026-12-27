import { readFileSync, readdirSync } from "node:fs";
import { installCatalog } from "../../src/lesson-catalog.js";

const folder = new URL("../../test/fixtures/regressions/", import.meta.url);
const migrations = JSON.parse(readFileSync(new URL("../../config/dynamics-v2-lesson-revisions.json", import.meta.url)));
export const regressionCatalog = readdirSync(folder, { recursive: true }).filter(path => path.endsWith(".json"))
    .map(path => {
        const { id, title, group, order, practice } = JSON.parse(readFileSync(new URL(path, folder)));
        const entry = { id, title, group, order, path };
        if (practice.targetBpm !== null) entry.targetBpm = practice.targetBpm;
        if (migrations[id]) {
            entry.lessonRevision = migrations[id].to;
            entry.previousDynamicsRevision = migrations[id].from;
        }
        return entry;
    }).sort((a, b) => a.group.localeCompare(b.group) || a.order - b.order);

installCatalog(regressionCatalog);
