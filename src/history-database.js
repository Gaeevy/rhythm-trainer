import { sameSession } from "./session-history.js";

function result(request) {
    return new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

export class HistoryDatabase {
    async open() {
        if (!this.connection) {
            const opening = indexedDB.open("rhythm-trainer.history", 1);
            opening.onupgradeneeded = () => {
                const records = opening.result.createObjectStore("records", { keyPath: ["owner", "id"] });
                records.createIndex("owner", "owner");
                opening.result.createObjectStore("cursors");
            };
            this.connection = result(opening).then(db => {
                db.onversionchange = () => {
                    db.close();
                    this.connection = null;
                };
                return db;
            }).catch(error => {
                this.connection = null;
                throw error;
            });
        }
        return this.connection;
    }

    async transaction(stores, mode, action) {
        const db = await this.open();
        const transaction = mode === "readonly" ? db.transaction(stores)
            : db.transaction(stores, mode, { durability: "strict" });
        const completion = new Promise((resolve, reject) => {
            transaction.oncomplete = resolve;
            transaction.onabort = () => reject(transaction.error ?? new Error("History write aborted."));
        });
        // Wait for the commit, even if the request itself has already succeeded.
        try {
            const value = await action(transaction.objectStore("records"),
                stores.includes("cursors") ? transaction.objectStore("cursors") : null);
            await completion;
            return value;
        } catch (error) {
            try { transaction.abort(); } catch { /* The transaction has already ended. */ }
            await completion.catch(() => {});
            throw error;
        }
    }

    records(owner) {
        return this.transaction(["records"], "readonly", records => result(records.index("owner").getAll(owner)));
    }

    cursor(owner) {
        return this.transaction(["records", "cursors"], "readonly", async (_records, cursors) =>
            (await result(cursors.get(owner))) ?? null);
    }

    queue(owner, session) {
        return this.transaction(["records"], "readwrite", async records => {
            const row = (await result(records.get([owner, session.id]))) ?? { owner, id: session.id };
            if (row.pending && !sameSession(row.pending, session)) {
                throw new Error("A different local record already uses this session ID.");
            }
            if (row.pending) return;
            const matchesSaved = row.saved && sameSession(row.saved, session);
            if (matchesSaved && !row.savedJSON) return;
            records.put({ ...row, pending: session, issue: row.saved && !matchesSaved ? "conflict" : null });
        });
    }

    acknowledge(owner, session, issue = null) {
        return this.transaction(["records"], "readwrite", async records => {
            const row = await result(records.get([owner, session.id]));
            // Another tab may already have moved the same record into the cache.
            if (!row?.pending || !sameSession(row.pending, session)) return;
            if (issue) records.put({ ...row, issue });
            else records.put({ owner, id: session.id, saved: row.saved ?? session, savedJSON: row.savedJSON });
        });
    }

    mergePage(owner, cursor, page) {
        return this.transaction(["records", "cursors"], "readwrite", async (records, cursors) => {
            if (((await result(cursors.get(owner))) ?? null) !== cursor) return false;
            for (const session of page.sessions) {
                const row = await result(records.get([owner, session.id]));
                const savedJSON = page.originals.get(session.id);
                const saved = { owner, id: session.id, saved: session, savedJSON };
                if (row?.pending) {
                    const conflict = row.issue === "conflict" || !sameSession(row.pending, session);
                    if (conflict || savedJSON) {
                        saved.pending = row.pending;
                        saved.issue = conflict ? "conflict" : row.issue;
                    }
                }
                records.put(saved);
            }
            cursors.put(page.cursor, owner);
            return true;
        });
    }

    resetCache(owner) {
        return this.transaction(["records", "cursors"], "readwrite", async (records, cursors) => {
            for (const row of await result(records.index("owner").getAll(owner))) {
                if (row.pending) records.put({ owner, id: row.id, pending: row.pending, issue: row.issue });
                else records.delete([owner, row.id]);
            }
            cursors.delete(owner);
        });
    }
}
