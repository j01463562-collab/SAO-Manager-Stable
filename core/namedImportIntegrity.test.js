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

function resolveLocalModule(fromFile, specifier) {
    const base = path.resolve(path.dirname(fromFile), specifier);
    const candidates = [base, `${base}.js`, path.join(base, "index.js")];
    return candidates.find(candidate => fs.existsSync(candidate) && fs.statSync(candidate).isFile()) || null;
}

function exportNames(file, visited = new Set()) {
    const absolute = path.resolve(file);
    if (visited.has(absolute)) return new Set();
    visited.add(absolute);
    const source = fs.readFileSync(absolute, "utf8");
    const names = new Set();

    for (const match of source.matchAll(/\bexport\s+(?:async\s+)?(?:function|class)\s+([A-Za-z_$][\w$]*)/g)) {
        names.add(match[1]);
    }
    for (const match of source.matchAll(/\bexport\s+(?:const|let|var)\s+([A-Za-z_$][\w$]*)/g)) {
        names.add(match[1]);
    }
    if (/\bexport\s+default\b/.test(source)) names.add("default");

    // Named exports and re-exports. Aliases export the right-hand name.
    const namedExport = /\bexport\s*\{([\s\S]*?)\}(?:\s*from\s*["']([^"']+)["'])?\s*;?/g;
    for (const match of source.matchAll(namedExport)) {
        const specifier = match[2];
        if (specifier && specifier.startsWith(".")) {
            const target = resolveLocalModule(absolute, specifier);
            if (!target) continue;
            const targetNames = exportNames(target, visited);
            for (const part of match[1].split(",")) {
                const clean = part.trim().replace(/^type\s+/, "");
                if (!clean) continue;
                const [imported, exported] = clean.split(/\s+as\s+/);
                const origin = imported.trim();
                if (targetNames.has(origin)) names.add((exported || origin).trim());
            }
        } else {
            for (const part of match[1].split(",")) {
                const clean = part.trim().replace(/^type\s+/, "");
                if (!clean) continue;
                const [local, exported] = clean.split(/\s+as\s+/);
                names.add((exported || local).trim());
            }
        }
    }

    // Star re-exports (excluding the default export, as ES modules do).
    const starExport = /\bexport\s+\*\s+from\s*["']([^"']+)["']/g;
    for (const match of source.matchAll(starExport)) {
        if (!match[1].startsWith(".")) continue;
        const target = resolveLocalModule(absolute, match[1]);
        if (!target) continue;
        for (const name of exportNames(target, visited)) if (name !== "default") names.add(name);
    }
    return names;
}

function importedNames(clause) {
    return clause.split(",").map(part => part.trim())
        .filter(part => part && !part.startsWith("*"))
        .map(part => part.replace(/^type\s+/, "").split(/\s+as\s+/)[0].trim());
}

test("every named import from an extension-local module is actually exported", () => {
    const missing = [];
    const importPattern = /\bimport\s*\{([\s\S]*?)\}\s*from\s*["']([^"']+)["']/g;
    for (const file of listJavaScriptFiles(extensionRoot)) {
        const source = fs.readFileSync(file, "utf8");
        for (const match of source.matchAll(importPattern)) {
            const specifier = match[2];
            if (!specifier.startsWith(".")) continue;
            const target = resolveLocalModule(file, specifier);
            if (!target) continue; // The separate import-path test reports missing local modules.
            const exports = exportNames(target);
            for (const name of importedNames(match[1])) {
                if (name === "type") continue;
                if (!exports.has(name)) {
                    missing.push(`${path.relative(extensionRoot, file)} imports { ${name} } from ${path.relative(extensionRoot, target)}, but that module does not export it`);
                }
            }
        }
    }
    assert.deepEqual(missing, [], `Broken named imports:\n${missing.join("\n")}`);
});
