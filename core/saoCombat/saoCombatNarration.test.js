import test from "node:test";
import assert from "node:assert/strict";
import {
    queueSaoQuickNarration,
    drainSaoQuickHistory,
    confirmSaoQuickNarrationDelivery,
    consumeSaoQuickNarrationDelivery,
    hasQueuedNarration,
} from "./saoCombatNarration.js";

test("a drained history block is not considered narrated until delivery is confirmed", () => {
    queueSaoQuickNarration("[SAO QUICK BATTLE HISTORY] round one");
    assert.equal(hasQueuedNarration(), true);
    assert.match(drainSaoQuickHistory(), /round one/);
    assert.equal(hasQueuedNarration(), false);
    assert.equal(consumeSaoQuickNarrationDelivery(), false);
    assert.equal(confirmSaoQuickNarrationDelivery(), true);
    assert.equal(consumeSaoQuickNarrationDelivery(), true);
    assert.equal(consumeSaoQuickNarrationDelivery(), false);
});

test("an empty or failed injection cannot acknowledge narration", () => {
    queueSaoQuickNarration("[SAO QUICK BATTLE HISTORY] round two");
    assert.match(drainSaoQuickHistory(), /round two/);
    assert.equal(consumeSaoQuickNarrationDelivery(), false);
    assert.equal(confirmSaoQuickNarrationDelivery(), true);
    assert.equal(consumeSaoQuickNarrationDelivery(), true);
    assert.equal(confirmSaoQuickNarrationDelivery(), false);
});
