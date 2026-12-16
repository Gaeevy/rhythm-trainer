export const VOICE = Object.freeze({ CYMBALS: "cymbals", DRUMS: "drums", COMBINED: "combined", FEET: "feet" });

// Staff positions, not MIDI pitches. Keep all notation renderers on this table.
export const DRUM_KEY = Object.freeze({
    hi_hat_closed: { key: "g/5/x2", position: "Above the staff · X with +", articulation: "brassMuteClosed", voice: VOICE.CYMBALS },
    hi_hat_open: { key: "g/5/x2", position: "Above the staff · X with circle", articulation: "brassMuteOpen", repeatArticulation: true, voice: VOICE.CYMBALS },
    ride: { key: "f/5/x2", position: "Top line · X", voice: VOICE.CYMBALS },
    snare: { key: "c/5", position: "Third space · normal head", voice: VOICE.DRUMS },
    kick: { key: "f/4", position: "Bottom space · normal head", voice: VOICE.DRUMS, foot: true },
    hi_hat_pedal: { key: "d/4/x2", position: "Below the staff · X", voice: VOICE.DRUMS, foot: true },
    tom_1: { key: "e/5", position: "Top space", voice: VOICE.DRUMS },
    tom_2: { key: "d/5", position: "Fourth line", voice: VOICE.DRUMS },
    tom_3: { key: "b/4", position: "Middle line", voice: VOICE.DRUMS },
    tom_4: { key: "a/4", position: "Second space", voice: VOICE.DRUMS },
    crash_1: { key: "a/5/x2", position: "Above the staff · X", voice: VOICE.CYMBALS, crash: true },
    crash_2: { key: "b/5/x2", position: "Above the staff · X", voice: VOICE.CYMBALS, crash: true },
});

export const REST_KEYS = Object.freeze({ upper: "d/5", lower: "b/4", beforeCrash: "g/5" });
