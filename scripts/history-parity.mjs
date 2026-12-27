import { readFileSync } from "node:fs";
import { isDeepStrictEqual, parseArgs } from "node:util";
import { indexPractice, lessonProgress } from "../src/practice-progress.js";
import { parseHistory, sameSession } from "../src/session-history.js";

function readSessions(paths) {
    const records = new Map();
    for (const path of paths) {
        for (const record of parseHistory(readFileSync(path, "utf8"))) {
            const previous = records.get(record.id);
            if (previous && !sameSession(previous, record)) throw new Error(`Session ID conflict: ${record.id}`);
            if (!previous) records.set(record.id, record);
        }
    }
    return records;
}

function parity(records, catalog) {
    const counts = new Map();
    for (const { scoringVersion } of records.values()) {
        counts.set(scoringVersion, (counts.get(scoringVersion) ?? 0) + 1);
    }
    const index = indexPractice(records.values());
    return {
        distinctIds: [...records.keys()].sort(),
        countsByScoringVersion: Object.fromEntries(counts),
        loggedDurationMs: index.allTimeMs,
        loggedDurationByDate: Object.fromEntries([...index.days.keys()].sort().map(date =>
            [date, index.days.get(date).durationMs])),
        lessons: Object.fromEntries([...index.lessons.keys()].sort().map(id => {
            const { durationMs, masteredByRevision } = index.lessons.get(id);
            const entry = catalog.get(id);
            return [id, {
                currentMasteredBpm: entry ? lessonProgress(index, entry).masteredBpm : null,
                loggedDurationMs: durationMs,
                masteredBpmByRevision: Object.fromEntries([...masteredByRevision.keys()].sort().map(revision =>
                    [revision, Math.max(...masteredByRevision.get(revision))])),
            }];
        })),
    };
}

try {
    const { values, positionals } = parseArgs({
        allowPositionals: true, options: { compare: { type: "string" }, catalog: { type: "string" } },
    });
    if (!positionals.length) throw new Error("Usage: node scripts/history-parity.mjs [--catalog LIST.json] [--compare RESULT.json] SOURCE.json …");
    const source = readSessions(positionals);
    const entries = values.catalog ? JSON.parse(readFileSync(values.catalog, "utf8")) : [];
    if (!Array.isArray(entries) || entries.some(entry => !entry?.id || !entry.lessonRevision)) {
        throw new Error("Expected the active catalog from the lessons list command.");
    }
    const catalog = new Map(entries.map(entry => [entry.id, entry]));
    const report = parity(source, catalog);
    if (values.compare) {
        const result = readSessions([values.compare]);
        if (result.size !== source.size
            || [...source].some(([id, record]) => !result.has(id) || !sameSession(record, result.get(id)))) {
            throw new Error("History records differ.");
        }
        if (!isDeepStrictEqual(report, parity(result, catalog))) throw new Error("Practice progression differs.");
    }
    console.log(JSON.stringify(report, null, 2));
} catch (error) {
    console.error(error.message);
    process.exitCode = 1;
}
