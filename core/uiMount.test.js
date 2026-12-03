import test from "node:test";
import assert from "node:assert/strict";
import { resolveExtensionSettingsHost } from "./uiMount.js";

test("prefers the current SillyTavern third-party settings host", () => {
    const available = new Set(["#extensions_settings", "#extensions_settings2"]);
    assert.equal(resolveExtensionSettingsHost(selector => available.has(selector)), "#extensions_settings2");
});

test("falls back to the legacy extension settings host", () => {
    assert.equal(resolveExtensionSettingsHost(selector => selector === "#extensions_settings"), "#extensions_settings");
});

test("fails clearly when no extension settings host exists", () => {
    assert.equal(resolveExtensionSettingsHost(() => false), null);
    assert.equal(resolveExtensionSettingsHost(null), null);
});
