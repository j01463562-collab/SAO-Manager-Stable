import test from "node:test";
import assert from "node:assert/strict";
import { clampWindowPosition } from "./uiDragFallback.js";

test("window drag coordinates stay reachable on every viewport edge", () => {
    assert.deepEqual(clampWindowPosition(-900, -40, 440, 580, 1280, 900, 55), { x: -350, y: 55 });
    assert.deepEqual(clampWindowPosition(1800, 1200, 440, 580, 1280, 900, 55), { x: 1190, y: 840 });
});

test("drag clamp accounts for small screens and keeps the title bar below the top inset", () => {
    assert.deepEqual(clampWindowPosition(-900, 900, 900, 800, 390, 844, 48), { x: -810, y: 784 });
    assert.deepEqual(clampWindowPosition(0, 0, 300, 160, 900, 700, 70), { x: 0, y: 70 });
});
