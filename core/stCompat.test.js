import test from "node:test";
import assert from "node:assert/strict";
import { getStEventTypes } from "./stCompat.js";

test("SillyTavern event type accessor supports current camelCase context", () => {
    const eventTypes = { CHAT_CHANGED: "chat_changed" };
    assert.equal(getStEventTypes({ eventTypes }), eventTypes);
});

test("SillyTavern event type accessor supports legacy snake_case context", () => {
    const event_types = { CHAT_CHANGED: "chat_changed" };
    assert.equal(getStEventTypes({ event_types }), event_types);
});

test("SillyTavern event type accessor safely handles missing context", () => {
    assert.equal(getStEventTypes(null), null);
});
