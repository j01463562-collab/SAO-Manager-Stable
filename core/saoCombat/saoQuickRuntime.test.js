import test from "node:test";
import assert from "node:assert/strict";
import { readSaoQuickRuntime, writeSaoQuickRuntime } from "./saoQuickRuntime.js";
import { hasStatus, tickStatuses } from "./saoCombatMath.js";

test("quick runtime round statuses survive sheet save/load independently of HUD statuses", () => {
    const sheet = {
        statuses: [{ id: "hud1", name: "Poisoned", saoSource: "sao_combat", saoDuration: "scene" }],
        saoQuickRuntime: { statuses: [{ name: "BIND", rounds: 2, note: "rooted" }] },
    };
    const loaded = readSaoQuickRuntime(sheet);
    assert.deepEqual(loaded.statuses, [{ name: "BIND", rounds: 2, note: "rooted" }]);
    assert.equal(sheet.statuses[0].name, "Poisoned");
});

test("runtime write persists telegraphed enemy move and drops expired statuses", () => {
    const sheet = {};
    writeSaoQuickRuntime(sheet, {
        statuses: [{ name: "STUN", rounds: 0 }, { name: "SLOW", rounds: 1, note: "slowed" }],
        telegraph: { name: "Nodachi sweep", pow: 40 },
        defeatRecorded: false,
    }, { includeTelegraph: true });
    assert.deepEqual(readSaoQuickRuntime(sheet), {
        statuses: [{ name: "SLOW", rounds: 1, note: "slowed" }],
        telegraph: { name: "Nodachi sweep", pow: 40 },
        defeatRecorded: false,
    });
});

test("defeat bookkeeping remains persistent after enemy HP reaches zero", () => {
    const sheet = {};
    writeSaoQuickRuntime(sheet, { statuses: [], defeatRecorded: true });
    assert.equal(readSaoQuickRuntime(sheet).defeatRecorded, true);
});

test("HUD conditions with no duration remain active until explicitly cleared", () => {
    const sheet = {
        statuses: [{ id: "status1", name: "POISON", effect: "Ongoing poison", saoSource: "sao_combat", saoDuration: null }],
    };
    const loaded = readSaoQuickRuntime(sheet);
    assert.equal(loaded.statuses[0].persistent, true);
    const combatant = { statuses: loaded.statuses };
    tickStatuses(combatant);
    assert.equal(hasStatus(combatant, "POISON"), true);
    writeSaoQuickRuntime(sheet, combatant);
    assert.equal(readSaoQuickRuntime(sheet).statuses[0].persistent, true);
});

test("an initialized empty quick runtime does not resurrect stale HUD statuses", () => {
    const sheet = {
        statuses: [{ id: "status1", name: "BIND", saoSource: "sao_combat", saoDuration: 2 }],
        saoQuickRuntime: { initialized: true, statuses: [] },
    };
    assert.deepEqual(readSaoQuickRuntime(sheet).statuses, []);
});
