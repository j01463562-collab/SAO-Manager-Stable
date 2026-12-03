import test from "node:test";
import assert from "node:assert/strict";
import { migrateChatMetadataBucket } from "./chatStorageUtils.js";

test("SAO chat bucket migrates old Game Manager data without deleting the legacy bucket", () => {
    const legacy = { data: { characters: [{ id: "pc", name: "Avery" }] }, features: { mode: "sao_living_world" }, snapshots: { 12: { ts: 1 } } };
    const metadata = { game_manager: legacy, game_manager_rezero: { data: { characters: [{ name: "Subaru" }] } } };
    const migrated = migrateChatMetadataBucket(metadata, "game_manager_sao", ["game_manager"]);
    assert.deepEqual(migrated.data, legacy.data);
    assert.deepEqual(migrated.features, legacy.features);
    assert.deepEqual(migrated.snapshots, legacy.snapshots);
    assert.equal(migrated.migratedFrom, "game_manager");
    assert.notEqual(migrated, legacy);
    assert.deepEqual(metadata.game_manager, legacy, "legacy bucket remains intact for rollback");
    assert.equal(metadata.game_manager_rezero.data.characters[0].name, "Subaru", "other world's state is untouched");
});

test("an existing SAO bucket wins and is not overwritten by legacy generic data", () => {
    const metadata = {
        game_manager: { data: { characters: [{ name: "Old data" }] } },
        game_manager_sao: { data: { characters: [{ name: "Current SAO save" }] } },
    };
    const current = migrateChatMetadataBucket(metadata, "game_manager_sao", ["game_manager"]);
    assert.equal(current.data.characters[0].name, "Current SAO save");
});

test("different manager profiles can use independent metadata keys", () => {
    const metadata = {
        game_manager_sao: { managerProfile: "sao", data: { marker: "SAO save" } },
        game_manager_rezero: { managerProfile: "rezero", data: { marker: "Re:Zero save" } },
    };
    assert.deepEqual(Object.keys(metadata).sort(), ["game_manager_rezero", "game_manager_sao"]);
    assert.notEqual(metadata.game_manager_sao, metadata.game_manager_rezero);
    assert.equal(metadata.game_manager_sao.data.marker, "SAO save");
    assert.equal(metadata.game_manager_rezero.data.marker, "Re:Zero save");
});
