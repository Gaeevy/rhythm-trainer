import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

// Check the inline links and ATX headings used in this repository, including git archives.
export function checkDocs(root) {
    const files = ["README.md", "AGENTS.md"];
    for (const dir of ["docs", "assets"]) {
        for (const file of readdirSync(join(root, dir), { recursive: true })) {
            if (file.endsWith(".md")) files.push(join(dir, file));
        }
    }
    const headings = new Map();
    const links = [];
    const errors = [];
    for (const file of files) {
        const ids = new Set();
        headings.set(file, ids);
        let fenced = false;
        const lines = readFileSync(join(root, file), "utf8").split("\n");
        for (const [index, line] of lines.entries()) {
            if (/^\s*```/.test(line)) fenced = !fenced;
            if (fenced) continue;
            const heading = line.match(/^#{1,6}\s+(.+)/);
            if (heading) {
                const slug = heading[1].trim().toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, "").replaceAll(" ", "-");
                let id = slug;
                for (let i = 1; ids.has(id); i++) id = `${slug}-${i}`;
                ids.add(id);
            }
            for (const [, url] of line.matchAll(/\]\(([^)\s]+)\)/g)) {
                if (!/^(?:[a-z]+:|\/\/)/i.test(url)) links.push({ file, line: index + 1, url });
            }
        }
    }
    for (const { file, line, url } of links) {
        const [path, anchor] = url.split("#");
        const target = path ? relative(root, resolve(root, dirname(file), decodeURIComponent(path))) : file;
        if (target.startsWith("..") || !existsSync(join(root, target))
            || (anchor && target.endsWith(".md") && !headings.get(target)?.has(decodeURIComponent(anchor)))) {
            errors.push(`${file}:${line}: broken link ${url}`);
        }
    }
    return errors;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const errors = checkDocs(process.cwd());
    if (errors.length) {
        console.error(errors.join("\n"));
        process.exitCode = 1;
    }
}
