import test from "node:test";
import assert from "node:assert/strict";
import { normalizeProgressionRecord } from "./progressionNormalization.js";

test("unknown SAO level remains unknown after normalization/reload", () => {
    assert.deepEqual(normalizeProgressionRecord({ level: null, level_known: false, exp: 0, skill_points: 0 }), {
        level: null, level_known: false, exp: 0, skill_points: 0,
    });
});

test("known and legacy progression tracks retain expected defaults", () => {
    assert.deepEqual(normalizeProgressionRecord({ level: 8, level_known: true, exp: 12, skill_points: 3 }), {
        level: 8, level_known: true, exp: 12, skill_points: 3,
    });
    assert.deepEqual(normalizeProgressionRecord({}), { level: 1, exp: 0, skill_points: 0 });
});
