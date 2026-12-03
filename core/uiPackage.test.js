import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = rel => fs.readFileSync(path.join(root, rel), "utf8");

test("manifest UI entry points exist at the extension root", () => {
    const manifest = JSON.parse(read("manifest.json"));
    assert.equal(manifest.js, "index.js");
    assert.equal(manifest.css, "style.css");
    assert.ok(fs.existsSync(path.join(root, manifest.js)), `Missing ${manifest.js}`);
    assert.ok(fs.existsSync(path.join(root, manifest.css)), `Missing ${manifest.css}`);
    assert.equal(manifest.version, JSON.parse(read("package.json")).version);
});

test("HTML template includes the required floating window and settings controls exactly once", () => {
    const html = read("index.html");
    for (const id of ["gm_floating_window", "gm_window_header", "gm_window_body", "gm_btn_close", "gm_settings_block", "gm_open_panel"]) {
        const occurrences = [...html.matchAll(new RegExp(`\\bid=[\"']${id}[\"']`, "g"))].length;
        assert.equal(occurrences, 1, `Expected exactly one #${id}, found ${occurrences}`);
    }
});

test("entry point mounts the template before dynamically importing feature modules", () => {
    const index = read("index.js");
    assert.match(index, /registerUiStartup\(context, initializeGameManager/);
    assert.match(index, /await loadUiTemplate\(\)/);
    assert.match(index, /async function loadModule\(path, stage\)/);
    assert.match(index, /await loadModule\("\.\/ui\/mainPanel\.js", "Main panel UI"\)/);
    assert.doesNotMatch(index, /^import .*\.\/ui\/mainPanel\.js/m);
    assert.match(index, /gm_startup_diagnostic/);
});

test("UI bootstrap has visible fallback controls before feature initialization", () => {
    const index = read("index.js");
    assert.match(index, /openButton\.addEventListener\("click", openWindow\)/);
    assert.match(index, /closeButton\.addEventListener\("click", closeWindow\)/);
    assert.match(index, /floatingWindow\.style\.cssText \+= .*display:flex/);
    assert.match(index, /removeEventListener\("click", mountedUiHandlers\.openWindow\)/);
});


test("every dynamically loaded UI and feature module exists", () => {
    const index = read("index.js");
    const directPaths = [...index.matchAll(/loadModule\("(\.\/[^"]+\.js)"/g)].map(m => m[1]);
    const optionalBlock = index.match(/const optionalInitializers = \[([\s\S]*?)\n        \];/);
    assert.ok(optionalBlock, "Expected an optional initializer registry");
    const optionalPaths = [...optionalBlock[1].matchAll(/"(\.\/[^"]+\.js)"/g)].map(m => m[1]);
    const dynamicPaths = [...new Set([...directPaths, ...optionalPaths])];
    assert.ok(dynamicPaths.length >= 15, `Expected complete bootstrap + optional module list, found ${dynamicPaths.length} modules`);
    for (const specifier of dynamicPaths) {
        const target = path.resolve(root, specifier);
        assert.ok(fs.existsSync(target), `Missing dynamic module ${specifier}`);
    }
});


test("the DOM-ready emergency fallback does not require global jQuery", () => {
    const index = read("index.js");
    assert.match(index, /document\.addEventListener\("DOMContentLoaded", callback/);
    assert.doesNotMatch(index, /registerUiStartup\(context, initializeGameManager, callback => jQuery\(callback\)\)/);
});
