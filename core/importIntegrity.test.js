import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const extensionRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ignoredDirs = new Set(["node_modules", ".git", "host"]);
function listJavaScriptFiles(dir) {
    const files = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory() && ignoredDirs.has(entry.name)) continue;
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) files.push(...listJavaScriptFiles(fullPath));
        else if (entry.isFile() && entry.name.endsWith(".js")) files.push(fullPath);
    }
    return files;
}

test("all extension-local relative imports resolve to existing files", () => {
    const missing = [];
    const pattern = /(?:\bfrom\s*|\bimport\s*)["'](\.{1,2}\/[^"']+)["']/g;
    for (const file of listJavaScriptFiles(extensionRoot)) {
        const source = fs.readFileSync(file, "utf8");
        for (const match of source.matchAll(pattern)) {
            const target = path.resolve(path.dirname(file), match[1]);
            const relative = path.relative(extensionRoot, target);
            // SillyTavern host imports intentionally resolve above the extension folder.
            if (relative.startsWith("..") || path.isAbsolute(relative)) continue;
            if (!fs.existsSync(target)) missing.push(`${path.relative(extensionRoot, file)} -> ${match[1]}`);
        }
    }
    assert.deepEqual(missing, [], `Missing local modules:\n${missing.join("\n")}`);
});
