export class HistoryRequestError extends Error {
    constructor(status, detail, retryAfter) {
        super(typeof detail === "string" ? detail : "The server rejected the practice history request.");
        this.status = status;
        this.detail = detail;
        this.retryAfter = retryAfter;
    }
}

/** Keep a wire copy only for records with numbers that change during a JavaScript round-trip. */
export function parseHistoryPage(text) {
    let needsWireCopy = false;
    const page = JSON.parse(text, (_key, value, context) => {
        if (typeof value !== "number" || !context?.source || typeof JSON.rawJSON !== "function"
            || context.source === JSON.stringify(value)) return value;
        needsWireCopy = true;
        return JSON.rawJSON(context.source);
    });
    const originals = new Map();
    if (!needsWireCopy || !Array.isArray(page?.sessions)) return { ...page, originals };
    page.sessions = page.sessions.map(session => {
        const original = JSON.stringify(session);
        const parsed = JSON.parse(original);
        if (original !== JSON.stringify(parsed)) originals.set(parsed?.id, original);
        return parsed;
    });
    return { ...page, originals };
}

export async function historyRequest(path, { method = "GET", body, user, page = false } = {}) {
    const headers = {};
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (user) headers["X-Rhythm-Trainer-User"] = String(user.id);
    const response = await fetch(new URL(`/api/v1/${path}`, location.origin), {
        method, headers, body, credentials: "same-origin", cache: "no-store",
        signal: AbortSignal.timeout(10000),
    });
    if (response.status === 204) return null;
    const content = await response.text().then(text =>
        page && response.ok ? parseHistoryPage(text) : JSON.parse(text)).catch(() => null);
    if (!response.ok) {
        const retryAfter = response.headers.get("Retry-After");
        const delay = retryAfter === null ? 0 : /^\d+$/.test(retryAfter)
            ? Number(retryAfter) * 1000 : Date.parse(retryAfter) - Date.now();
        throw new HistoryRequestError(response.status, content?.detail, Math.max(0, delay || 0));
    }
    if (content === null) throw new Error("The server did not return JSON.");
    return content;
}
