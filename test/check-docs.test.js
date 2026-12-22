import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { checkDocs } from "../scripts/check-docs.mjs";

test("documentation checks resolve relative links, fragments and encoded paths", t => {
    const root = mkdtempSync(join(tmpdir(), "trainer-docs-"));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    for (const dir of ["docs", "assets"]) mkdirSync(join(root, dir));
    writeFileSync(join(root, "AGENTS.md"), "[guide](docs/a%20b.md#step--one)");
    writeFileSync(join(root, "docs/a b.md"), "## Step — One\n[return](../README.md)\n[self](#step--one)");
    writeFileSync(join(root, "README.md"), "[web](https://example.org)\n```\n[example](missing)\n```");
    assert.deepEqual(checkDocs(root), []);
    writeFileSync(join(root, "README.md"), "[broken](docs/a%20b.md#gone)\n![image](missing.png)");
    assert.deepEqual(checkDocs(root), [
        "README.md:1: broken link docs/a%20b.md#gone",
        "README.md:2: broken link missing.png",
    ]);
});
