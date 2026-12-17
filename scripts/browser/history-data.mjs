export async function exposeHistoryReader(context) {
    await context.addInitScript(() => {
        globalThis.readRecords = async () => {
            if (!(await indexedDB.databases()).some(db => db.name === "rhythm-trainer.history")) return [];
            const account = JSON.parse(localStorage.getItem("rhythm-trainer.history.account"));
            if (!account?.id) return [];
            const db = await new Promise((resolve, reject) => {
                const request = indexedDB.open("rhythm-trainer.history");
                request.onsuccess = () => resolve(request.result);
                request.onerror = () => reject(request.error);
            });
            try {
                return await new Promise((resolve, reject) => {
                    const request = db.transaction("records").objectStore("records").index("owner")
                        .getAll(JSON.stringify([account.id, account.username]));
                    request.onsuccess = () => resolve(request.result.map(row => row.saved ?? row.pending)
                        .sort((a, b) => a.endedAt - b.endedAt));
                    request.onerror = () => reject(request.error);
                });
            } finally { db.close(); }
        };
    });
}

export async function readBackendSessions(page, count) {
    if (count) await page.waitForFunction(async count => (await globalThis.readRecords()).length >= count, count);
    return page.evaluate(() => globalThis.readRecords());
}
