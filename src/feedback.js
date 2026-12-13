import { TimingStatus } from "./assessment.js";

export const FEEDBACK = Object.freeze({
    [TimingStatus.EARLY]: { label: "Early", color: "#79c3e0", symbol: "◀" },
    [TimingStatus.ON_TIME]: { label: "On time", color: "#b8d88b", symbol: "●" },
    [TimingStatus.LATE]: { label: "Late", color: "#e8b35a", symbol: "▶" },
    [TimingStatus.MISSED]: { label: "Missed", color: "#df908b", symbol: "×" },
    [TimingStatus.EXTRA]: { label: "Extra", color: "#c2aacd", symbol: "+" },
});

export function feedbackText(result) {
    const { label, symbol } = FEEDBACK[result.status];
    if (result.errorMs === null) return `${symbol} ${label}`;
    const error = Number(result.errorMs.toFixed(1));
    const magnitude = Math.abs(error).toFixed(1);
    const signedError = error === 0 ? magnitude : error > 0 ? `+${magnitude}` : `−${magnitude}`;
    const dynamicsLabel = { on_target: "Dynamics on target", too_loud: "Too loud", too_soft: "Too soft" }[result.dynamicsStatus];
    const dynamics = dynamicsLabel ? ` · ${dynamicsLabel} (velocity ${result.velocity})` : "";
    return `${symbol} ${label} ${signedError} ms${dynamics}`;
}
