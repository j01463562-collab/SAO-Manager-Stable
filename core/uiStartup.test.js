import test from "node:test";
import assert from "node:assert/strict";
import { registerUiStartup } from "./uiStartup.js";

function makeEventSource() {
    const listeners = new Map();
    return {
        on(name, callback) {
            if (!listeners.has(name)) listeners.set(name, []);
            listeners.get(name).push(callback);
        },
        async emit(name) {
            for (const callback of listeners.get(name) || []) await callback();
        },
    };
}

test("waits for APP_INITIALIZED and initializes exactly once", async () => {
    const eventSource = makeEventSource();
    let calls = 0;
    const registration = registerUiStartup(
        { eventSource, event_types: { APP_INITIALIZED: "app_initialized" } },
        () => { calls += 1; },
    );
    assert.equal(registration.mode, "APP_INITIALIZED");
    assert.equal(calls, 0);
    await eventSource.emit("app_initialized");
    await eventSource.emit("app_initialized");
    assert.equal(calls, 1);
});

test("supports eventTypes aliases and APP_READY fallback", async () => {
    const eventSource = makeEventSource();
    let calls = 0;
    const registration = registerUiStartup(
        { eventSource, eventTypes: { APP_READY: "app_ready" } },
        () => { calls += 1; },
    );
    assert.equal(registration.mode, "APP_READY");
    await eventSource.emit("app_ready");
    assert.equal(calls, 1);
});

test("uses DOM-ready fallback when SillyTavern lifecycle events are unavailable", async () => {
    let queued;
    let calls = 0;
    const registration = registerUiStartup({}, () => { calls += 1; }, callback => { queued = callback; });
    assert.equal(registration.mode, "DOM_READY_FALLBACK");
    await queued();
    await queued();
    assert.equal(calls, 1);
});

test("rejects invalid setup rather than failing silently", () => {
    assert.throws(() => registerUiStartup({}, null), /initialize must be a function/);
    assert.throws(() => registerUiStartup({}, () => {}), /neither APP_INITIALIZED/);
});
