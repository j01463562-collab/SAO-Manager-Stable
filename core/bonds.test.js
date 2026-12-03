import test from "node:test";
import assert from "node:assert/strict";
import { stageLabel } from "./bonds.js";

test("stageLabel resolves canonical keys and displayed names", () => {
    assert.equal(stageLabel("best_friend"), "Best friend");
    assert.equal(stageLabel("Crush"), "Crush");
    assert.equal(stageLabel("wary"), "Wary");
});

test("stageLabel safely falls back for missing or unknown stages", () => {
    assert.equal(stageLabel(undefined), "Stranger");
    assert.equal(stageLabel("not-a-stage"), "Stranger");
});
