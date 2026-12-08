import { parseBackingMidi } from "./backing-midi.js";

export async function loadBackingMidi({ midi, bars }, lessonUrl) {
    try {
        const response = await fetch(new URL(midi, lessonUrl));
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const bytes = await response.arrayBuffer();
        return parseBackingMidi(new Uint8Array(bytes), bars);
    } catch (error) {
        throw new Error(`Could not load ${midi} (${error.message}). Press Start to retry.`);
    }
}
