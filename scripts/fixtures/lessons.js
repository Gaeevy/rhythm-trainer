import { readFileSync, readdirSync } from "node:fs";

const archive = new URL("../../test/fixtures/jazz-paradiddles/", import.meta.url);
export const archivedJazz = Object.fromEntries(readdirSync(archive).sort().filter(file => file.endsWith(".json"))
    .map(file => [file.slice(0, -5), JSON.parse(readFileSync(new URL(file, archive), "utf8"))]));

// Test-only subset, subdivision, and full-kit exercises. Not in the app catalog.
function swing(title, instruments, triplets = []) {
    return { version: 2, title, bpm: 80, time_signature: [4, 4], bars: 1,
        tracks: Object.entries(instruments).map(([instrument, notes]) => ({ instrument, notes })),
        notation: { feel: "swing", triplets } };
}

export const FIXTURE_LESSONS = {
    ...archivedJazz,
    // Retired catalog examples used by engraving and input regression tests.
    "swing-01": {
      "version": 2,
      "title": "Swing 01: kick quarters and snare",
      "bpm": 80,
      "time_signature": [4, 4],
      "bars": 1,
      "notation": {"feel": "swing"},
      "tracks": [
        {"instrument": "ride", "notes": [0, 96, 160, 192, 288, 352]},
        {"instrument": "hi_hat_pedal", "notes": [96, 288]},
        {"instrument": "snare", "notes": [0, 160]},
        {"instrument": "kick", "notes": [0, 96, 192, 288]}
      ]
    },
    "swing-02": {
      "version": 2,
      "title": "Swing 02: two-bar snare phrase",
      "bpm": 80,
      "time_signature": [4, 4],
      "bars": 2,
      "notation": {"feel": "swing"},
      "tracks": [
        {"instrument": "ride", "notes": [0, 96, 160, 192, 288, 352, 384, 480, 544, 576, 672, 736]},
        {"instrument": "hi_hat_pedal", "notes": [96, 288, 480, 672]},
        {"instrument": "snare", "notes": [0, 160, 384, 544, 640]},
        {"instrument": "kick", "notes": [0, 96, 192, 288, 384, 480, 576, 672]}
      ]
    },
    "swing-03": {
      "version": 2,
      "title": "Swing 03: snare triplet pair",
      "bpm": 80,
      "time_signature": [4, 4],
      "bars": 2,
      "notation": {"feel": "swing", "triplets": [{"instrument": "snare", "tick": 608}]},
      "tracks": [
        {"instrument": "ride", "notes": [0, 96, 160, 192, 288, 352, 384, 480, 544, 576, 672, 736]},
        {"instrument": "hi_hat_pedal", "notes": [96, 288, 480, 672]},
        {"instrument": "snare", "notes": [0, 160, 384, 544, 608, 640]},
        {"instrument": "kick", "notes": [0, 96, 192, 288, 384, 480, 576, 672]}
      ]
    },
    "swing-04": {
      "version": 2,
      "title": "Swing 04: offbeat snare response",
      "bpm": 80,
      "time_signature": [4, 4],
      "bars": 2,
      "notation": {"feel": "swing"},
      "tracks": [
        {"instrument": "ride", "notes": [0, 96, 160, 192, 288, 352, 384, 480, 544, 576, 672, 736]},
        {"instrument": "hi_hat_pedal", "notes": [96, 288, 480, 672]},
        {"instrument": "snare", "notes": [0, 160, 448, 544]},
        {"instrument": "kick", "notes": [0, 96, 192, 288, 384, 480, 576, 672]}
      ]
    },
    "empty-tracks": {
      "version": 2,
      "title": "Swing ride and hi-hat",
      "bpm": 80,
      "time_signature": [4, 4],
      "bars": 1,
      "notation": {"feel": "swing"},
      "tracks": [
        {"instrument": "ride", "notes": [0, 96, 160, 192, 288, 352]},
        {"instrument": "hi_hat_pedal", "notes": [96, 288]},
        {"instrument": "snare", "notes": []},
        {"instrument": "kick", "notes": []}
      ]
    },
    "jazz-fill-03": {
      "version": 2,
      "title": "03 · High tom, floor tom, crash",
      "bpm": 72,
      "time_signature": [4, 4],
      "bars": 4,
      "notation": {"feel": "swing"},
      "tracks": [
        {"instrument": "ride", "notes": [0, 96, 160, 192, 288, 352, 384, 480, 544, 576, 672, 736, 768, 864, 928, 960, 1056, 1120, 1152, 1248, 1312, 1344]},
        {"instrument": "hi_hat_pedal", "notes": [96, 288, 480, 672, 864, 1056, 1248, 1440]},
        {"instrument": "tom_1", "notes": [1408], "sticking": "L"},
        {"instrument": "tom_3", "notes": [1440], "sticking": "R"},
        {"instrument": "crash_1", "notes": [1504], "sticking": "L"}
      ]
    },
    "jazz-paradiddle-01": {
      "version": 2,
      "title": "01 · Swing the snare paradiddle",
      "bpm": 72,
      "time_signature": [4, 4],
      "bars": 1,
      "notation": {"feel": "swing"},
      "tracks": [
        {"instrument": "hi_hat_pedal", "notes": [96, 288]},
        {"instrument": "snare", "notes": [0, 64, 96, 160, 192, 256, 288, 352], "sticking": "RLRRLRLL",
          "dynamics": {"accents": [0, 192], "unmarked": "ghost"}}
      ]
    },
    "jazz-paradiddle-01a": {
      "version": 2,
      "title": "02 · Play the snare paradiddle in triplets",
      "bpm": 72,
      "time_signature": [4, 4],
      "bars": 2,
      "notation": {
        "feel": "swing",
        "triplets": [
          {"instrument": "snare", "tick": 0}, {"instrument": "snare", "tick": 96},
          {"instrument": "snare", "tick": 192}, {"instrument": "snare", "tick": 288},
          {"instrument": "snare", "tick": 384}, {"instrument": "snare", "tick": 480},
          {"instrument": "snare", "tick": 576}, {"instrument": "snare", "tick": 672}
        ]
      },
      "tracks": [
        {"instrument": "hi_hat_pedal", "notes": [96, 288, 480, 672]},
        {
          "instrument": "snare",
          "notes": [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352,
                    384, 416, 448, 480, 512, 544, 576, 608, 640, 672, 704, 736],
          "sticking": "RLRRLRLLRLRRLRLLRLRRLRLL"
        }
      ]
    },
    "jazz-paradiddle-05": {
      "version": 2,
      "title": "10 · Fit eight strokes into triplets",
      "bpm": 72,
      "time_signature": [4, 4],
      "bars": 2,
      "notation": {"feel": "swing", "triplets": [{"instrument": "snare", "tick": 544}, {"instrument": "snare", "tick": 576}, {"instrument": "snare", "tick": 672}, {"instrument": "crash_1", "tick": 736}]},
      "tracks": [
        {"instrument": "ride", "notes": [384, 480]},
        {"instrument": "hi_hat_pedal", "notes": [96, 288, 480, 672]},
        {"instrument": "tom_1", "notes": [0, 640], "sticking": "LL"},
        {"instrument": "snare", "notes": [64, 96, 160, 256, 288, 352, 544, 576, 608, 672, 704], "sticking": "RLLLRRLRRRL"},
        {"instrument": "tom_3", "notes": [192, 512], "sticking": "RR"},
        {"instrument": "crash_1", "notes": [736], "sticking": "L"}
      ]
    },
    "paradiddle-diddle-04": {
      "version": 2,
      "title": "04 · Hi-hat pedal on 2 and 4",
      "bpm": 72,
      "time_signature": [4, 4],
      "bars": 1,
      "notation": {"feel": "swing", "triplets": [{"instrument": "snare", "tick": 32}, {"instrument": "snare", "tick": 128}, {"instrument": "snare", "tick": 224}, {"instrument": "snare", "tick": 320}]},
      "tracks": [
        {"instrument": "hi_hat_pedal", "notes": [96, 288]},
        {"instrument": "tom_1", "notes": [0], "sticking": "R"},
        {"instrument": "crash_2", "notes": [192], "sticking": "R"},
        {"instrument": "kick", "notes": [192]},
        {"instrument": "snare", "notes": [32, 64, 96, 128, 160, 224, 256, 288, 320, 352], "sticking": "LRRLLLRRLL"}
      ]
    },
    "notation-ordinary-swing": swing("Ordinary swing ride", { ride: [0, 64, 96, 192, 256, 288] }),
    "notation-middle-triplet": swing("Ride with middle-triplet snare", { ride: [0, 64, 96, 192, 288], snare: [32] }),
    "notation-simultaneous-triplet": swing("Simultaneous hits in explicit swing", {
        ride: [0, 64, 96, 192, 288], snare: [0, 32, 64], kick: [0, 64], hi_hat_pedal: [0, 64],
    }),
    "notation-triplet-rest": swing("Explicit triplets with rests", {
        ride: [0, 96, 192, 288], snare: [32, 64, 96, 160, 192, 224],
    }, [{ instrument: "snare", tick: 96 }]),
    "notation-independent-grids": swing("Straight rhythm beside triplets", {
        ride: [0, 24, 48, 96, 192, 288], snare: [0, 32, 64],
    }, [{ instrument: "snare", tick: 0 }]),
    "basic-straight": {
        "version": 1,
        "title": "Basic straight groove",
        "bpm": 80,
        "time_signature": [
            4,
            4
        ],
        "bars": 1,
        "tracks": [
            {
                "instrument": "hi_hat_closed",
                "notes": [
                    0,
                    48,
                    96,
                    144,
                    192,
                    240,
                    288,
                    336
                ]
            },
            {
                "instrument": "snare",
                "notes": [
                    96,
                    288
                ]
            },
            {
                "instrument": "kick",
                "notes": [
                    0,
                    192
                ]
            }
        ]
    },
    "mixed-subdivisions": {
        "version": 1,
        "title": "Mixed subdivisions: triplets and thirty-seconds",
        "bpm": 60,
        "time_signature": [
            4,
            4
        ],
        "bars": 2,
        "tracks": [
            {
                "instrument": "ride",
                "notes": [
                    0,
                    96,
                    192,
                    288,
                    384,
                    480,
                    576,
                    672
                ]
            },
            {
                "instrument": "hi_hat_pedal",
                "notes": [
                    96,
                    288,
                    480,
                    672
                ]
            },
            {
                "instrument": "snare",
                "notes": [
                    0,
                    24,
                    48,
                    72,
                    96,
                    128,
                    160,
                    192,
                    208,
                    224,
                    240,
                    256,
                    272,
                    288,
                    300,
                    312,
                    324,
                    336,
                    348,
                    360,
                    372,
                    384,
                    400,
                    416,
                    432,
                    448,
                    464,
                    480,
                    492,
                    504,
                    516,
                    528,
                    540,
                    552,
                    564,
                    576,
                    600,
                    624,
                    648,
                    672,
                    704,
                    736
                ]
            },
            {
                "instrument": "kick",
                "notes": [
                    0,
                    192,
                    384,
                    576
                ]
            }
        ]
    },
    "mps-850-check": {
        "version": 1,
        "title": "MPS-850 pad check",
        "bpm": 80,
        "time_signature": [
            4,
            4
        ],
        "bars": 4,
        "tracks": [
            {
                "instrument": "hi_hat_closed",
                "notes": [
                    0
                ]
            },
            {
                "instrument": "hi_hat_open",
                "notes": [
                    96
                ]
            },
            {
                "instrument": "hi_hat_pedal",
                "notes": [
                    192
                ]
            },
            {
                "instrument": "ride",
                "notes": [
                    288
                ]
            },
            {
                "instrument": "crash_1",
                "notes": [
                    384
                ]
            },
            {
                "instrument": "crash_2",
                "notes": [
                    480
                ]
            },
            {
                "instrument": "snare",
                "notes": [
                    576
                ]
            },
            {
                "instrument": "tom_1",
                "notes": [
                    672
                ]
            },
            {
                "instrument": "tom_2",
                "notes": [
                    768
                ]
            },
            {
                "instrument": "tom_3",
                "notes": [
                    864
                ]
            },
            {
                "instrument": "tom_4",
                "notes": [
                    960
                ]
            },
            {
                "instrument": "kick",
                "notes": [
                    1056
                ]
            }
        ]
    }
};

// Stress notation paging and simultaneous same-position hi-hat heads, without
// adding development exercises to the production lesson catalog.
FIXTURE_LESSONS["notation-sixteen-bars"] = {
    version: 2, title: "Notation coverage: sixteen bars", bpm: 80,
    time_signature: [4, 4], bars: 16, notation: { feel: "straight" },
    tracks: FIXTURE_LESSONS["mps-850-check"].tracks.map(track => ({
        instrument: track.instrument, notes: [0, 6144 - 12],
    })),
};
FIXTURE_LESSONS["notation-silent"] = {
    version: 2, title: "Notation coverage: silent bar", bpm: 80,
    time_signature: [4, 4], bars: 2, notation: { feel: "straight" },
    tracks: [{ instrument: "snare", notes: [384] }],
};
FIXTURE_LESSONS["notation-simultaneous-sticking"] = {
    version: 2, title: "Notation coverage: simultaneous sticking", bpm: 80,
    time_signature: [4, 4], bars: 1, notation: { feel: "straight" },
    tracks: [
        { instrument: "snare", notes: [96, 108], sticking: "LR" },
        { instrument: "crash_1", notes: [96], sticking: "R" },
    ],
};
