import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const virtualExtensionRoot = "/sillytavern/public/scripts/extensions/third-party/SAO-Game-Manager";
const publicRoot = "/sillytavern/public";
const knownHostModules = new Set([
    "script.js",
    "scripts/extensions.js",
    "scripts/macros/macro-system.js",
    "scripts/RossAscends-mods.js",
    "scripts/slash-commands/SlashCommandParser.js",
    "scripts/power-user.js",
    "scripts/world-info.js",
]);

function walk(dir) {
    const result = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory() && ["host", "node_modules", ".git"].includes(entry.name)) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) result.push(...walk(full));
        else if (entry.isFile() && entry.name.endsWith(".js")) result.push(full);
    }
    return result;
}

test("SillyTavern host imports resolve to the correct public paths", () => {
    const errors = [];
    const pattern = /(?:\bfrom\s*|\bimport\s*\()\s*["'](\.{1,2}\/[^"']+)["']/g;
    for (const file of walk(root)) {
        const relativeFile = path.relative(root, file).split(path.sep).join("/");
        const fileUrlPath = path.posix.join(virtualExtensionRoot, relativeFile);
        const source = fs.readFileSync(file, "utf8");
        for (const match of source.matchAll(pattern)) {
            const target = path.posix.resolve(path.posix.dirname(fileUrlPath), match[1]);
            const insideExtension = target === virtualExtensionRoot || target.startsWith(virtualExtensionRoot + "/");
            if (insideExtension) continue;
            const relativeToPublic = path.posix.relative(publicRoot, target);
            if (relativeToPublic.startsWith("../") || path.posix.isAbsolute(relativeToPublic)) {
                errors.push(`${relativeFile} -> ${match[1]} resolves outside /public: ${target}`);
                continue;
            }
            if (!knownHostModules.has(relativeToPublic)) {
                errors.push(`${relativeFile} -> ${match[1]} targets an unknown host module: ${relativeToPublic}`);
            }
        }
    }
    assert.deepEqual(errors, [], errors.join("\n"));
});
