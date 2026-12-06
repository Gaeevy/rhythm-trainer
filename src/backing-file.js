import { parseBackingMidi } from "./backing-midi.js";

export async function loadBackingFile({ filename, format, bars }, lessonUrl, context) {
    try {
        const response = await fetch(new URL(filename, lessonUrl));
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const bytes = await response.arrayBuffer();
        if (format === "wav") return { bars, buffer: await context.decodeAudioData(bytes) };
        return parseBackingMidi(new Uint8Array(bytes), bars);
    } catch (error) {
        throw new Error(`Could not load ${filename} (${error.message}). Press Start to retry.`);
    }
}
