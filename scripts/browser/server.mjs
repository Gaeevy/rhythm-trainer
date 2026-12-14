import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";

export let releasePath;
export let runtimeRoot;
export let BUNDLED_LESSONS;

export async function loadArtifact(root) {
    const html = await readFile(resolve(root, "index.html"), "utf8");
    releasePath = html.match(/<base href="\.\/(runtime\/[a-f0-9]{16}\/)"/)?.[1];
    if (!releasePath) throw new Error(`No versioned runtime found in ${root}`);
    runtimeRoot = resolve(root, releasePath);
    ({ BUNDLED_LESSONS } = await import(pathToFileURL(resolve(runtimeRoot, "generated/lesson-catalog.js")).href));
}

const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".wav": "audio/wav", ".mid": "audio/midi" };

// Serve only the selected mount. A root-relative asset fails in the subpath run.
export async function serve(root, mount) {
    const server = createServer(async (request, response) => {
        try {
            const pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
            if (!pathname.startsWith(mount)) throw new Error("Outside test mount");
            // Seed an older unversioned release in the real HTTP cache. Routing
            // mocks disable that cache, so cacheFlow uses these native responses.
            const legacy = {
                [`${mount}cache-check.html`]: ["text/html", '<link rel="stylesheet" href="./style.css"><script type="module" src="./src/app.js"></script>'],
                [`${mount}style.css`]: ["text/css", ':root { background: white; }'],
                [`${mount}src/app.js`]: ["text/javascript", 'globalThis.legacyRelease = true;'],
            }[pathname];
            if (legacy) {
                response.writeHead(200, { "Content-Type": legacy[0], "Cache-Control": "public, max-age=3600" });
                response.end(legacy[1]);
                return;
            }
            const path = resolve(root, pathname.slice(mount.length) || "index.html");
            if (!path.startsWith(root + sep)) throw new Error("Outside site artifact");
            const body = await readFile(path);
            response.writeHead(200, { "Content-Type": types[extname(path)] || "application/octet-stream" });
            response.end(body);
        } catch {
            response.writeHead(404);
            response.end("Not found");
        }
    });
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    return {
        url: `http://127.0.0.1:${server.address().port}${mount}`,
        close: () => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }),
    };
}

