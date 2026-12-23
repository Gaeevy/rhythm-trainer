import { HistoryDatabase } from "./history-database.js";
import { historyRequest } from "./history-api.js";
import { sameSession, serializeHistory, validSession } from "./session-history.js";

export const ACCOUNT_KEY = "rhythm-trainer.history.account";
export const JOURNAL_PREFIX = "rhythm-trainer.history.journal/";
const LOGOUT_PENDING = "logout-pending";
const ownerKey = user => JSON.stringify([user.id, user.username]);
const order = (a, b) => a.endedAt - b.endedAt || (a.id < b.id ? -1 : Number(a.id > b.id));
const isObject = value => Boolean(value) && typeof value === "object" && !Array.isArray(value);

function usableRecord(session) {
    if (session?.lessonId === "free-play") return validSession(session);
    return isObject(session)
        && ["id", "lessonId", "lessonTitle", "lessonRevision"].every(key => typeof session[key] === "string")
        && ["endedAt", "loggedDurationMs", "scoringVersion"].every(key => Number.isSafeInteger(session[key]))
        && ["durationByDate", "liveScores", "sessionScores", "counts", "instruments"].every(key => isObject(session[key]))
        && (session.mastery === undefined || isObject(session.mastery));
}

function savedAccount(storage) {
    try {
        const value = JSON.parse(storage?.getItem(ACCOUNT_KEY) ?? "null");
        return value === false || value === LOGOUT_PENDING || (Number.isSafeInteger(value?.id) && typeof value.username === "string")
            ? value : null;
    } catch { return null; }
}

function importError(error) {
    const { invalid, conflicts, record } = error.detail ?? {};
    if (invalid?.length) return `Invalid practice history at record ${invalid[0].record} (${invalid[0].field}).`;
    if (conflicts?.length) return `Session ID conflict (${conflicts[0].id}). Existing history was kept.`;
    if (record) return `Practice history request rejected at record ${record}.`;
    return error.message;
}

export class SyncedHistory {
    available = false;
    verified = false;
    backend = true;
    volatile = new Map();
    persistence = new Map();
    rows = [];
    retryDelay = 1000;
    retryAt = 0;
    authRetryDelay = 1000;
    networkWarning = "";
    storageWarning = "";
    authMessage = "";
    revision = 0;
    authRevision = 0;
    refreshRevision = 0;
    requested = false;
    restoring = false;

    constructor(storage, onChange, beforeAccountChange) {
        this.storage = storage;
        this.onChange = onChange;
        this.beforeAccountChange = beforeAccountChange;
        this.db = new HistoryDatabase();
        this.channel = new BroadcastChannel("rhythm-trainer.history");
        this.channel.onmessage = event => {
            if (event.data === this.owner) void this.refresh();
            if (event.data === ACCOUNT_KEY) this.accountChanged();
        };
        window.addEventListener("storage", event => {
            if (event.key === ACCOUNT_KEY || event.key === null) this.accountChanged();
        });
        window.addEventListener("online", () => { void this.verify(); });
        window.addEventListener("offline", () => {
            clearTimeout(this.timer);
            clearTimeout(this.authTimer);
            this.onChange();
        });
        window.addEventListener("pageshow", event => {
            if (event.persisted) this.accountChanged();
        });
    }

    start() {
        const saved = savedAccount(this.storage);
        if (saved && saved !== LOGOUT_PENDING) this.setAccount(saved, false);
        void this.verify();
    }

    accountChanged() {
        const saved = savedAccount(this.storage);
        const user = saved && saved !== LOGOUT_PENDING ? saved : null;
        if (user && this.owner === ownerKey(user)) {
            if (!this.verified) void this.verify();
            return;
        }
        if (!user && !this.owner) return;
        this.authRevision++;
        clearTimeout(this.authTimer);
        this.setAccount(user, false);
        if (user) void this.verify();
    }

    remember(value) {
        try {
            this.storage.setItem(ACCOUNT_KEY, JSON.stringify(value));
        } catch { return; }
        this.channel.postMessage(ACCOUNT_KEY);
    }

    setAccount(user, verified) {
        const owner = user ? ownerKey(user) : null;
        if (this.owner !== owner) {
            if (this.available) this.beforeAccountChange();
            this.revision++;
            this.user = user;
            this.owner = owner;
            this.rows = [];
            this.loadingAccount = Boolean(user);
            this.retryAt = 0;
            this.retryDelay = 1000;
            this.networkWarning = "";
            this.storageWarning = "";
            clearTimeout(this.timer);
        }
        this.verified = verified;
        this.available = Boolean(user);
        this.authMessage = user && !verified && navigator.onLine ? "Sign in to sync practice history." : "";
        this.onChange();
        if (user) void this.kick();
    }

    async verify() {
        if (this.authOperation || this.checking) return;
        clearTimeout(this.authTimer);
        const saved = savedAccount(this.storage);
        if (!this.available && saved === false) return;
        if (!this.available && saved === LOGOUT_PENDING) {
            if (navigator.onLine) await this.signOut();
            return;
        }
        const revision = ++this.authRevision;
        this.checking = true;
        try {
            const user = await historyRequest("auth/session");
            if (revision !== this.authRevision) return;
            this.authRetryDelay = 1000;
            this.remember(user);
            this.setAccount(user, true);
        } catch (error) {
            if (revision !== this.authRevision) return;
            if (error.status === 401) this.signInRequired();
            else {
                this.authMessage = this.available ? "Cannot reach the server. Practice remains available."
                    : "Connect to the server to sign in.";
                if (this.available && navigator.onLine) {
                    const delay = Math.max(this.authRetryDelay, error.retryAfter ?? 0);
                    this.authTimer = setTimeout(() => { void this.verify(); }, Math.min(delay, 2147483647));
                    this.authRetryDelay = Math.min(this.authRetryDelay * 2, 60000);
                }
                this.onChange();
            }
        } finally {
            this.checking = false;
            if (revision !== this.authRevision && this.available && !this.verified) void this.verify();
        }
    }

    signInRequired() {
        this.authRetryDelay = 1000;
        this.verified = false;
        this.authMessage = this.available ? "Session expired. Sign in to sync practice history." : "";
        this.onChange();
    }

    async signIn(username, password) {
        clearTimeout(this.authTimer);
        this.authOperation = true;
        const revision = ++this.authRevision;
        try {
            const user = await historyRequest("auth/login", { method: "POST", body: JSON.stringify({ username, password }) });
            if (revision !== this.authRevision) return;
            this.remember(user);
            this.retryAt = 0;
            this.setAccount(user, true);
        } finally { this.authOperation = false; }
    }

    async signOut() {
        clearTimeout(this.authTimer);
        this.authOperation = true;
        const revision = ++this.authRevision;
        this.remember(LOGOUT_PENDING);
        this.setAccount(null, false);
        try {
            await historyRequest("auth/logout", { method: "POST" });
            if (revision === this.authRevision) this.remember(false);
        } catch {
            if (revision !== this.authRevision) return;
            this.authMessage = "Signed out in this browser. The server could not be reached to end the session.";
            this.onChange();
        } finally { this.authOperation = false; }
    }

    get local() { return this.volatile.get(this.owner) ?? new Map(); }
    get pending() {
        return [...new Set([...this.rows.filter(row => row.pending).map(row => row.id), ...this.local.keys()])];
    }
    get conflicts() {
        const result = this.rows.filter(row => row.issue === "conflict" && row.pending).map(row => row.pending);
        for (const [id, session] of this.local) {
            const row = this.rows.find(item => item.id === id);
            if ((row?.saved || row?.pending) && !sameSession(row.saved ?? row.pending, session)) result.push(session);
        }
        return result.sort(order);
    }
    get sessions() {
        const sessions = new Map(this.rows.map(row => [row.id, row.saved ?? (row.issue === "conflict" ? null : row.pending)]));
        for (const [id, session] of this.local) if (!sessions.has(id)) sessions.set(id, session);
        return [...sessions.values()].filter(Boolean).sort(order);
    }
    get warning() {
        if (!this.available) return "";
        return this.storageWarning
            || (this.conflicts.length ? "A session conflicts with saved history. Export the conflicting copy." : "")
            || (this.rows.some(row => row.issue === "invalid") ? "The server rejected a session. Export a copy for recovery." : "")
            || this.networkWarning;
    }
    get syncStatus() {
        const pending = this.pending.length;
        if (!pending) {
            if (!this.verified || !navigator.onLine) return "Showing history saved in this browser.";
            if (this.running || this.restoring) return "Syncing practice history…";
            return "Practice history synced.";
        }
        return `${pending} ${pending === 1 ? "session" : "sessions"} waiting to sync.`;
    }

    export(date) {
        const originals = new Map(this.rows.filter(row => row.savedJSON).map(row => [row.id, row.savedJSON]));
        const payloads = this.sessions.filter(session => date === undefined || session.durationByDate[date] > 0)
            .map(session => originals.get(session.id) ?? JSON.stringify(session));
        return '{"version":1,"sessions":[' + payloads.join(",") + "]}";
    }
    exportConflicts() { return serializeHistory(this.conflicts); }

    journalKey(owner, id = "") { return JOURNAL_PREFIX + encodeURIComponent(owner) + "/" + id; }

    save(session) {
        const owner = this.owner;
        if (!owner) return;
        if (!this.volatile.has(owner)) this.volatile.set(owner, new Map());
        this.local.set(session.id, session);
        try {
            this.storage.setItem(this.journalKey(owner, session.id), JSON.stringify(session));
        } catch {
            this.storageWarning = "Could not write the history journal. Export a backup if this warning remains.";
        }
        void this.persist(owner).then(() => {
            if (owner === this.owner) void this.kick();
        });
    }

    persist(owner) {
        const previous = this.persistence.get(owner) ?? Promise.resolve();
        const writing = previous.then(() => this.adopt(owner));
        this.persistence.set(owner, writing);
        return writing.finally(() => {
            if (this.persistence.get(owner) === writing) this.persistence.delete(owner);
        });
    }

    async adopt(owner) {
        const pending = new Map(this.volatile.get(owner));
        const journal = new Map();
        const prefix = this.journalKey(owner);
        let failure = false;
        try {
            for (let index = 0; index < this.storage.length; index++) {
                const key = this.storage.key(index);
                if (!key?.startsWith(prefix)) continue;
                const text = this.storage.getItem(key);
                if (text === null) continue;
                try {
                    const session = JSON.parse(text);
                    if (!usableRecord(session) || this.journalKey(owner, session.id) !== key) {
                        throw new Error("Invalid journal.");
                    }
                    journal.set(session.id, text);
                    if (!pending.has(session.id)) {
                        pending.set(session.id, session);
                        if (!this.volatile.has(owner)) this.volatile.set(owner, new Map());
                        this.volatile.get(owner).set(session.id, session);
                    }
                } catch { failure = true; }
            }
        } catch { failure = true; }

        const completed = [];
        for (const [id, session] of pending) {
            try {
                await this.db.queue(owner, session);
                completed.push([id, session]);
                const key = this.journalKey(owner, id);
                if (journal.has(id) && this.storage.getItem(key) === journal.get(id)) this.storage.removeItem(key);
            } catch { failure = true; }
        }
        if (completed.length) {
            if (owner === this.owner) await this.refresh();
            for (const [id, session] of completed) {
                const volatile = this.volatile.get(owner);
                if (volatile?.get(id) === session) volatile.delete(id);
            }
            this.channel.postMessage(owner);
        }
        if (owner !== this.owner) return;
        this.storageWarning = failure ? "Could not finish saving practice history in this browser. Export a backup before closing this tab." : "";
    }

    async refresh() {
        if (!this.owner) return;
        const owner = this.owner, revision = ++this.refreshRevision;
        try {
            const rows = await this.db.records(owner);
            if (this.owner !== owner || this.refreshRevision !== revision) return;
            this.rows = rows;
        } catch {
            if (this.owner !== owner || this.refreshRevision !== revision) return;
            this.storageWarning = "Could not read practice history in this browser.";
        }
        this.loadingAccount = false;
        this.onChange();
    }

    retry() { return this.kick(); }

    kick() {
        this.requested = true;
        if (!this.running) {
            this.running = this.drain().finally(() => {
                this.running = null;
                if (this.requested && !this.restoring) return this.kick();
                this.onChange();
            });
        }
        return this.running;
    }

    async drain() {
        while (this.requested && !this.restoring) {
            this.requested = false;
            if (!this.owner) return;
            const scope = { owner: this.owner, user: this.user, revision: this.revision };
            await this.persist(scope.owner);
            if (!this.current(scope)) continue;
            await this.refresh();
            if (!this.verified || !navigator.onLine || !this.current(scope)) continue;
            if (Date.now() < this.retryAt) {
                this.armRetry();
                continue;
            }
            try {
                await this.sync(scope);
                if (!this.current(scope)) continue;
                this.retryDelay = 1000;
                this.retryAt = 0;
                this.networkWarning = "";
            } catch (error) {
                if (!this.current(scope)) continue;
                if (error.status === 401) this.signInRequired();
                else {
                    this.networkWarning = "History sync paused. Saved sessions will be retried.";
                    const delay = Math.max(this.retryDelay, error.retryAfter ?? 0);
                    this.retryAt = Date.now() + delay;
                    this.retryDelay = Math.min(this.retryDelay * 2, 60000);
                    this.armRetry();
                }
            }
            if (this.current(scope)) await this.refresh();
        }
    }

    armRetry() {
        clearTimeout(this.timer);
        const delay = Math.min(Math.max(0, this.retryAt - Date.now()), 2147483647);
        this.timer = setTimeout(() => { if (navigator.onLine) void this.kick(); }, delay);
    }

    current(scope) { return scope.revision === this.revision; }

    async sync(scope) {
        for (const row of this.rows) {
            if (!this.current(scope) || !this.verified) return;
            if (!row.pending || row.issue) continue;
            let issue = null;
            try {
                const receipt = await historyRequest("practice-sessions", {
                    method: "POST", body: JSON.stringify(row.pending), user: scope.user,
                });
                if (!((receipt?.inserted === 1 && receipt.identical === 0)
                    || (receipt?.inserted === 0 && receipt.identical === 1))) {
                    throw new Error("Missing session acknowledgement.");
                }
            } catch (error) {
                if (error.status === 409) issue = "conflict";
                else if ([413, 422].includes(error.status)) issue = "invalid";
                else throw error;
            }
            await this.db.acknowledge(scope.owner, row.pending, issue);
            this.channel.postMessage(scope.owner);
        }

        for (;;) {
            if (!this.current(scope) || !this.verified) return;
            const cursor = await this.db.cursor(scope.owner);
            const query = cursor === null ? "" : `?cursor=${encodeURIComponent(cursor)}`;
            const page = await historyRequest("practice-sessions" + query, { user: scope.user, page: true });
            if (!Array.isArray(page.sessions) || !page.sessions.every(usableRecord) || typeof page.cursor !== "string"
                || typeof page.hasMore !== "boolean" || (page.hasMore && page.cursor === cursor)) {
                throw new Error("Invalid practice history page.");
            }
            if (!this.current(scope) || !this.verified) return;
            if (!await this.db.mergePage(scope.owner, cursor, page)) continue;
            this.channel.postMessage(scope.owner);
            if (!page.hasMore) return;
        }
    }

    async import(text) {
        if (!this.verified) throw new Error("Sign in and connect to import history.");
        const revision = this.revision;
        try {
            const result = await historyRequest("practice-history/import", { method: "POST", body: text, user: this.user });
            if (!Number.isSafeInteger(result?.inserted) || !Number.isSafeInteger(result?.identical)) {
                throw new Error("Missing import acknowledgement.");
            }
            if (revision !== this.revision) return;
            await this.kick();
            return revision === this.revision ? result.inserted : undefined;
        } catch (error) {
            if (revision !== this.revision) return;
            if (error.status === 401) this.signInRequired();
            if (!error.status) throw new Error("Could not confirm the import. Keep the file and retry when connected.");
            throw new Error(importError(error));
        }
    }

    async rebuildCache() {
        const owner = this.owner;
        if (!owner || !this.verified || !navigator.onLine) throw new Error("Sign in and connect to rebuild history.");
        this.restoring = true;
        try {
            await this.running;
            await this.db.resetCache(owner);
            this.channel.postMessage(owner);
        } finally { this.restoring = false; }
        await this.kick();
    }
}
