import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { chromium } from "playwright";
import { loadArtifact, serve } from "./browser/server.mjs";
import { catalogFlow, lessonMenuFlow, cacheFlow } from "./browser/lessons.mjs";
import { backingFlow, practiceFlow, trackFlow, failureRecovery } from "./browser/transport.mjs";
import { midiFlow } from "./browser/midi.mjs";
import { notationFlow, notationLifecycleFlow, scoreFollowingFlow, notationCoverageFlow, sheetLayoutFlow, mixedSwingFlow } from "./browser/notation.mjs";
import { notationFeedbackFlow, noteheadMotionFlow, missedNoteFlow, severityMotionFlow, renderUpdatesFlow } from "./browser/notation-feedback.mjs";
import { toolbarFlow } from "./browser/toolbar.mjs";
import { analyticsFlow, dynamicsFlow, lastSessionFlow, stabilityFlow } from "./browser/analytics.mjs";
import { liveMasteryFlow, practiceProgressFlow, swingGeneratorFlow } from "./browser/progress.mjs";
import { compactPanelFlow } from "./browser/compact-panel.mjs";
import { offlineHistoryFlow, historyRetryFlow } from "./browser/history-sync.mjs";

const mounts = ["/", "/rhythm-trainer/"];
const syncFlows = [offlineHistoryFlow, historyRetryFlow];
const notationFlows = [
    notationFlow, notationLifecycleFlow, scoreFollowingFlow, notationFeedbackFlow, noteheadMotionFlow,
    missedNoteFlow, severityMotionFlow, mixedSwingFlow, notationCoverageFlow, renderUpdatesFlow, sheetLayoutFlow,
];
const practiceFlows = [
    catalogFlow, lessonMenuFlow, practiceFlow, backingFlow, trackFlow, failureRecovery, midiFlow, toolbarFlow,
    analyticsFlow, dynamicsFlow, lastSessionFlow, stabilityFlow, practiceProgressFlow, liveMasteryFlow, swingGeneratorFlow, compactPanelFlow,
];
const backendFlows = [...practiceFlows, ...notationFlows];
// Only the static test server seeds a legacy cache. Exercise localStorage and asset paths on both mounts.
const staticSmoke = [catalogFlow, cacheFlow, practiceFlow, midiFlow, backingFlow, stabilityFlow, practiceProgressFlow, liveMasteryFlow];
const fullSuite = [...backendFlows, cacheFlow];
const focusedSuites = {
    "progress-only": [swingGeneratorFlow, practiceProgressFlow, liveMasteryFlow],
    "polish-only": [analyticsFlow, severityMotionFlow],
    "stability-only": [stabilityFlow],
    "analytics-only": [analyticsFlow, dynamicsFlow, lastSessionFlow, stabilityFlow, compactPanelFlow],
    "compact-panel-only": [compactPanelFlow],
    "cleanup-only": [failureRecovery, notationLifecycleFlow, toolbarFlow],
    "notehead-motion-only": [noteheadMotionFlow, missedNoteFlow],
    "notation-feedback-only": [notationFeedbackFlow],
    "lesson-menu-only": [catalogFlow, lessonMenuFlow],
    "notation-coverage": [notationCoverageFlow, cacheFlow],
    "mixed-swing-only": [mixedSwingFlow],
};

function readOptions(args) {
    const { values } = parseArgs({
        args,
        options: {
            smoke: { type: "boolean" },
            group: { type: "string" },
            list: { type: "boolean" },
            mount: { type: "string" },
            site: { type: "string" },
            "backend-url": { type: "string" },
            "backend-db-dir": { type: "string" },
            "sync-only": { type: "boolean" },
            ...Object.fromEntries(Object.keys(focusedSuites).map(name => [name, { type: "boolean" }])),
        },
    });
    const selected = Object.keys(focusedSuites).filter(name => values[name]);
    if (selected.length > 1) throw new Error("Choose one focused browser suite per run.");
    if (values.mount !== undefined && !mounts.includes(values.mount)) {
        throw new Error(`Unknown mount "${values.mount}". Use / or /rhythm-trainer/.`);
    }
    if (values.site === "") throw new Error("--site requires a build directory.");
    if (values.smoke && (selected.length || values["backend-url"])) throw new Error("--smoke needs a static run without a focused suite.");
    if (values.group !== undefined && (!values["backend-url"] || selected.length || values["sync-only"]
        || !["practice", "notation"].includes(values.group))) throw new Error("Choose one backend group: practice or notation.");
    if (values["backend-url"] !== undefined) {
        if (!values.site || !values["backend-url"] || values.mount || (values["sync-only"] && selected.length)) {
            throw new Error("--backend-url requires a URL and --site. Choose at most one focused suite.");
        }
        const url = new URL(values["backend-url"]);
        if (url.protocol !== "http:" || !["localhost", "127.0.0.1"].includes(url.hostname)
            || url.pathname !== "/" || !values["backend-db-dir"]) {
            throw new Error("Backend checks require a loopback URL and --backend-db-dir for a fresh test database.");
        }
        const flows = values.group === "practice" ? practiceFlows : values.group === "notation" ? notationFlows : backendFlows;
        const focused = focusedSuites[selected[0]]?.filter(flow => flow !== cacheFlow);
        return { ...values, flows: values["sync-only"] ? [] : (focused ?? flows),
            backendUrl: url.href, backendDbDir: values["backend-db-dir"], checkSync: selected.length === 0 && values.group !== "notation" };
    }
    if (values["sync-only"]) throw new Error("--sync-only requires the backend URL and test database.");
    return { ...values, flows: values.smoke ? staticSmoke : focusedSuites[selected[0]] ?? fullSuite };
}

async function run({ flows, mount, site, backendUrl, backendDbDir, checkSync }) {
    const temporary = site ? undefined : await mkdtemp(join(tmpdir(), "rhythm-trainer-browser-"));
    const root = site ? resolve(site) : join(temporary, "site");
    try {
        if (temporary) {
            execFileSync("uv", ["run", "--locked", "python", "scripts/site.py", "build", "--output", root], { stdio: "inherit" });
        }
        await loadArtifact(root);
        // launch() creates a disposable profile. Never use connectOverCDP or launchPersistentContext.
        const browser = await chromium.launch({ channel: "chrome", headless: true });
        try {
            if (backendUrl) {
                const accounts = JSON.parse(execFileSync("uv", [
                    "run", "--locked", "python", "-m", "scripts.browser_accounts", backendDbDir,
                ], { encoding: "utf8" }));
                const nextAccount = () => {
                    const account = accounts.shift();
                    if (!account) throw new Error("No browser test account available.");
                    return account;
                };
                const authenticated = {
                    async newContext(options) {
                        const context = await browser.newContext(options);
                        const account = nextAccount();
                        const origin = new URL(backendUrl).origin;
                        await context.addCookies([{
                            name: "rhythm_trainer_session", value: account.token,
                            domain: new URL(origin).hostname, path: "/api/v1", httpOnly: true, sameSite: "Lax",
                        }]);
                        return context;
                    },
                };
                for (const flow of flows) {
                    console.log(`Running ${flow.name} on the backend`);
                    await flow(authenticated, backendUrl, { backend: true });
                }
                for (const flow of checkSync ? syncFlows : []) {
                    console.log(`Running ${flow.name} on the backend`);
                    await flow(browser, backendUrl, { nextAccount });
                }
            } else {
                for (const path of mount ? [mount] : mounts) {
                    const server = await serve(root, path);
                    try {
                        for (const flow of flows) {
                            console.log(`Running ${flow.name} on ${path}`);
                            await flow(browser, server.url);
                        }
                    } finally {
                        await server.close();
                    }
                }
            }
        } finally {
            await browser.close();
        }
    } finally {
        if (temporary) await rm(temporary, { recursive: true, force: true });
    }
    console.log("Browser checks passed. Real-kit timing and audible sound quality still need manual checks.");
}

let options;
try {
    options = readOptions(process.argv.slice(2));
} catch (error) {
    console.error(`${error.message}\nRun task test:browser:static -- --list for browser options.`);
    process.exitCode = 2;
}

if (options?.list) {
    console.log("Without a suite flag, run the full suite on both mounts.");
    for (const [name, flows] of Object.entries(focusedSuites)) {
        console.log(`--${name}: ${flows.map(flow => flow.name).join(", ")}`);
    }
    console.log("--smoke: static CI suite. Backend groups: --group practice (includes sync) or --group notation.");
    console.log("--mount / or --mount /rhythm-trainer/: run on one mount");
    console.log("--site PATH: test an existing build");
    console.log(`--site PATH --backend-url URL --backend-db-dir DIR: ${[...backendFlows, ...syncFlows].map(flow => flow.name).join(", ")}`);
    console.log("--sync-only: run browser synchronization checks against FastAPI");
} else if (options) {
    await run(options);
}
