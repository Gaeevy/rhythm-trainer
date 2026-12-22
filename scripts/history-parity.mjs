import { readFileSync } from "node:fs";
import { isDeepStrictEqual, parseArgs } from "node:util";
import { bundledLesson } from "../src/lesson-catalog.js";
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

function parity(records) {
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
            const entry = bundledLesson(id);
            return [id, {
                loggedDurationMs: durationMs,
                masteredBpmByRevision: Object.fromEntries([...masteredByRevision.keys()].sort().map(revision =>
                    [revision, Math.max(...masteredByRevision.get(revision))])),
                currentMasteredBpm: entry ? lessonProgress(index, entry).masteredBpm : null,
            }];
        })),
    };
}

try {
    const { values, positionals } = parseArgs({
        allowPositionals: true, options: { compare: { type: "string" } },
    });
    if (!positionals.length) throw new Error("Usage: node scripts/history-parity.mjs [--compare RESULT.json] SOURCE.json …");
    const source = readSessions(positionals);
    const report = parity(source);
    if (values.compare) {
        const result = readSessions([values.compare]);
        if (result.size !== source.size
            || [...source].some(([id, record]) => !result.has(id) || !sameSession(record, result.get(id)))) {
            throw new Error("History records differ.");
        }
        if (!isDeepStrictEqual(report, parity(result))) throw new Error("Practice progression differs.");
    }
    console.log(JSON.stringify(report, null, 2));
} catch (error) {
    console.error(error.message);
    process.exitCode = 1;
}
