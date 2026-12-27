import { execFileSync } from "node:child_process";
import { parseArgs } from "node:util";
import { chromium } from "playwright";
import { loadCatalog } from "./browser/catalog.mjs";
import { catalogFlow, lessonMenuFlow } from "./browser/lessons.mjs";
import { backingFlow, practiceFlow, trackFlow, failureRecovery } from "./browser/transport.mjs";
import { midiFlow } from "./browser/midi.mjs";
import { notationFlow, notationLifecycleFlow, scoreFollowingFlow, notationCoverageFlow, sheetLayoutFlow, mixedSwingFlow } from "./browser/notation.mjs";
import { notationFeedbackFlow, noteheadMotionFlow, missedNoteFlow, severityMotionFlow, renderUpdatesFlow } from "./browser/notation-feedback.mjs";
import { toolbarFlow } from "./browser/toolbar.mjs";
import { analyticsFlow, dynamicsFlow, lastSessionFlow, stabilityFlow } from "./browser/analytics.mjs";
import { liveMasteryFlow, practiceProgressFlow, swingGeneratorFlow } from "./browser/progress.mjs";
import { compactPanelFlow } from "./browser/compact-panel.mjs";
import { offlineHistoryFlow, historyRetryFlow } from "./browser/history-sync.mjs";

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
    "notation-coverage": [notationCoverageFlow],
    "mixed-swing-only": [mixedSwingFlow],
};

function readOptions(args) {
    const { values } = parseArgs({
        args,
        options: {
            group: { type: "string" },
            list: { type: "boolean" },
            "backend-url": { type: "string" },
            "backend-db-dir": { type: "string" },
            "sync-only": { type: "boolean" },
            ...Object.fromEntries(Object.keys(focusedSuites).map(name => [name, { type: "boolean" }])),
        },
    });
    const selected = Object.keys(focusedSuites).filter(name => values[name]);
    if (selected.length > 1) throw new Error("Choose one focused browser suite per run.");
    if (values.list) return values;
    if (values.group && (selected.length || values["sync-only"] || !["practice", "notation"].includes(values.group))) {
        throw new Error("Choose one backend group: practice or notation.");
    }
    if (values["sync-only"] && selected.length) throw new Error("Choose one suite.");
    const url = new URL(values["backend-url"]);
    if (url.protocol !== "http:" || !["localhost", "127.0.0.1"].includes(url.hostname)
        || url.pathname !== "/" || !values["backend-db-dir"]) {
        throw new Error("Browser checks require a loopback URL and a fresh test database.");
    }
    const flows = values.group === "practice" ? practiceFlows : values.group === "notation" ? notationFlows : backendFlows;
    return { flows: values["sync-only"] ? [] : focusedSuites[selected[0]] ?? flows,
        backendUrl: url.href, backendDbDir: values["backend-db-dir"], checkSync: selected.length === 0 && values.group !== "notation" };
}

async function run({ flows, backendUrl, backendDbDir, checkSync }) {
    const browser = await chromium.launch({ channel: "chrome", headless: true });
    try {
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
        await loadCatalog(backendUrl, accounts[0].token);
        for (const flow of flows) {
            console.log(`Running ${flow.name} on the backend`);
            await flow(authenticated, backendUrl);
        }
        for (const flow of checkSync ? syncFlows : []) {
            console.log(`Running ${flow.name} on the backend`);
            await flow(browser, backendUrl, { nextAccount });
        }
    } finally {
        await browser.close();
    }
    console.log("Browser checks passed. Real-kit timing and audible sound quality still need manual checks.");
}

let options;
try {
    options = readOptions(process.argv.slice(2));
} catch (error) {
    console.error(`${error.message}\nRun task test:browser:backend -- --list for browser options.`);
    process.exitCode = 2;
}

if (options?.list) {
    console.log("Without a suite flag, run the full suite against FastAPI.");
    for (const [name, flows] of Object.entries(focusedSuites)) {
        console.log(`--${name}: ${flows.map(flow => flow.name).join(", ")}`);
    }
    console.log("Backend groups: --group practice (includes sync) or --group notation.");
    console.log(`--backend-url URL --backend-db-dir DIR: ${[...backendFlows, ...syncFlows].map(flow => flow.name).join(", ")}`);
    console.log("--sync-only: run browser synchronization checks against FastAPI");
} else if (options) {
    await run(options);
}
