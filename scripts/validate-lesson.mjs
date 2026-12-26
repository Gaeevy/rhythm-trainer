import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const { parseLesson, LessonValidationError } = await import(pathToFileURL(process.argv[2]));
try {
    parseLesson(readFileSync(0, "utf8"));
} catch (error) {
    if (!(error instanceof LessonValidationError)) throw error;
    process.stdout.write(error.message);
    process.exitCode = 1;
}
