import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import {
    parseSao82Message,
    parseSao82WithMetrics,
    syncStateFromSao82,
    buildPortableCampaignSave,
    currencyForEraOrLane,
    isGenericPlayerAlias,
    SAO82_ERA_CODES,
} from "./index.js";
import { detectActiveWorldAdapter } from "../worldRegistry.js";
import { migrateGameManagerData } from "../../migrations.js";
import { saoMaxMpForLevel, buildSaoTree } from "../../saoSkillCatalog.js";
import { readSaoQuickRuntime } from "../../saoCombat/saoQuickRuntime.js";

const SAMPLE_V82_WORLD = [
    "Cold azure lantern light fills the winding corridor of Floor 22.",
    "",
    "### WORLD STATE ###",
    "Day 412 · 2023-12-20 · 18:30 AST",
    "◆ Aincrad → Floor 22 → Coral Village → Forest Edge [In Transit]",
    "Era: SAO-AIN-02 · Lane MAIN · canon baseline",
    "Campaign Objective: Investigate phantom sightings near the southern pine clearing",
    "Modes: Standard · Co-Pilot · Standard · Standard · Linked",
    "Scene Cast: Asuna · Nishida · Argo",
    "Mirror: Canon Baseline",
    "Source: Aincrad Side Stories | Arc: Calm Before Clearing",
    "Identity: Kirito · Lv 42 · XP 1200/2200 · SP 4 | Beater · Kit: Dark Repulser (Pow 18) + Blackwyrm Coat",
    "Loadout: Sonic Leap ✓ (Pow 16 · MP 2 · CD 2) · Vorpal Strike ⏱1 (Pow 24 · MP 4 · CD 3)",
    "Condition: HP 890/920 · MP 78/92 · —",
    "Resources: ¤ 14,500 col · Teleport Crystal ×2 · Healing Potion ×4",
    "Party: Asuna (Lambent Light · Vanguard)",
    "Threads — Current Scene: Walking along the frozen lakeside path | Open: Meet Nishida at the dock · Inspect Guild Hall ledger",
    "Pair interaction: Kirito · Asuna",
    "Tracks: Linked",
    "◆ Divergence: Kept Argo briefed ahead of the Floor 22 ambush.",
].join("\n");

const SAMPLE_V82_COMBAT = [
    "### ⚔ COMBAT · R2 ###",
    "Foes: Ruin Kobold Trooper ×3 (shared · HP 210/300 · Armor 1 · DMG 14-18) · Kobold Lord (Lv 44 · HP 540/600)",
    "Party: Kirito HP ■■■■ 860/920 MP 70/92 · Asuna HP ■■■■ 790/840 MP 64/70",
    "Turn order: Asuna → Kirito → Ruin Kobold Trooper → Kobold Lord",
    "Skills: Kirito — Sonic Leap ⏱1 · Vorpal Strike ✓",
    "Status: Kirito — Focused (2t) · Asuna — Guarded (1t) · Kobold Lord — Stunned (1t)",
].join("\n");

test("Test A: World Card Detection matches SAO v8.2.0 card and rejects non-SAO cards", () => {
    const v82CardPath = process.env.SAO_V82_CARD_PATH || "";
    if (v82CardPath && fs.existsSync(v82CardPath)) {
        const card = JSON.parse(fs.readFileSync(v82CardPath, "utf8"));
        const detected = detectActiveWorldAdapter(card);
        assert.ok(detected, "Real v8.2.0 card JSON must be detected");
        assert.equal(detected.id, "sao_v82");
        assert.equal(detected.version, "8.2.0");
    }

    const inlineV82 = detectActiveWorldAdapter({
        name: "Sword Art Online RPG - The Living World",
        data: { character_version: "8.2.0" },
        description: "SAO LIVING WORLD v8.2.0",
    });
    assert.ok(inlineV82);
    assert.equal(inlineV82.id, "sao_v82");

    const nonSao = detectActiveWorldAdapter({
        name: "Cozy Coffee Shop",
        description: "A slice-of-life cafe scenario.",
    });
    assert.equal(nonSao, null);
});

test("Test B: Player identity rejects generic placeholders and adopts legacy 'you' sheet", () => {
    assert.equal(isGenericPlayerAlias("you"), true);
    assert.equal(isGenericPlayerAlias("Player"), true);
    assert.equal(isGenericPlayerAlias("Kirito"), false);

    const data = {
        characters: [
            { id: "c_legacy", name: "you", saoPlayer: true, resources: [], traits: [], inventory: [], skills: [], passives: [], statuses: [] },
        ],
    };
    const parsed = parseSao82Message(SAMPLE_V82_WORLD);
    const res = syncStateFromSao82(data, parsed, { playerName: "Player", chatId: "c1", mesId: 1, swipeId: 0 });
    assert.equal(res.changed, true);
    assert.equal(data.characters[0].name, "Kirito");
    assert.ok(data.characters[0].aliases.includes("you"));
    assert.equal(data.saoCampaign.identity.name, "Kirito");
});

test("Test C: NPC 4-tier tracking populates Party without invented levels and keeps Scene NPCs separate", () => {
    const data = {};
    const parsed = parseSao82Message(SAMPLE_V82_WORLD);
    syncStateFromSao82(data, parsed, { chatId: "c2", mesId: 1, swipeId: 0 });

    const kirito = data.characters.find(c => c.name === "Kirito");
    const asuna = data.characters.find(c => c.name === "Asuna");
    const nishida = data.characters.find(c => c.name === "Nishida");

    assert.ok(kirito?.saoPlayer);
    assert.equal(kirito.progression.level, 42);
    assert.ok(asuna, "Party member Asuna becomes a Party character");
    assert.equal(asuna.progression.level_known, false, "Unreported NPC level must not be invented");
    assert.equal(nishida, undefined, "Scene Cast NPC must not bloat active Party sheets");
    assert.ok(data.saoCampaign.sceneNpcs.includes("Nishida"));
    assert.ok(data.saoCampaign.npcDirectory["nishida"]);
    assert.equal(data.saoCampaign.npcDirectory["asuna"].tier, "activeParty");
});

test("Test D: Enemy shared pool vs individual pool, unknown level preservation, and peaceful archival", () => {
    const data = {};
    const combatParsed = parseSao82Message(SAMPLE_V82_COMBAT);
    syncStateFromSao82(data, combatParsed, { chatId: "c3", mesId: 2, swipeId: 0 });

    // v2.2.0: ×3 expands into three individually targetable foes.
    const troopers = data.enemies.filter(e => /trooper [abc]$/i.test(e.name));
    const lord = data.enemies.find(e => /kobold lord/i.test(e.name));
    assert.equal(troopers.length, 3, "×3 must expand into 3 separate foes");
    for (const t of troopers) {
        assert.equal(t.saoSharedPool, false, "Foes are never merged into a shared pool");
        assert.equal(t.saoGroupCount, 1);
        assert.equal(t.progression.level_known, false, "Mob with no Lv preserves unknown level");
        const h = t.resources.find(r => /^health$/i.test(r.name));
        assert.equal(h.value, 210, "Each expanded foe carries the listed 210/300 bar");
        assert.equal(h.max, 300);
    }

    assert.ok(lord);
    assert.equal(lord.saoSharedPool, false);
    assert.equal(lord.progression.level, 44);
    assert.equal(lord.progression.level_known, true);

    // The same HUD statuses seed the JavaScript quick-combat runtime.
    const kirito = data.characters.find(c => c.name === "Kirito");
    const asuna = data.characters.find(c => c.name === "Asuna");
    assert.equal(readSaoQuickRuntime(kirito).statuses.find(s => s.name === "FOCUSED")?.rounds, 2);
    assert.equal(readSaoQuickRuntime(asuna).statuses.find(s => s.name === "GUARDED")?.rounds, 1);
    assert.equal(readSaoQuickRuntime(lord).statuses.find(s => s.name === "STUNNED")?.rounds, 1);

    // Peaceful WORLD STATE archives active enemies and clears combat-only runtime statuses.
    const worldParsed = parseSao82Message(SAMPLE_V82_WORLD);
    syncStateFromSao82(data, worldParsed, { chatId: "c3", mesId: 3, swipeId: 0 });
    assert.equal(data.enemies.every(e => e.saoActive === false), true);
    assert.equal(data.saoCampaign.combat.active, false);
    assert.equal(readSaoQuickRuntime(kirito).statuses.length, 0);
    assert.equal(readSaoQuickRuntime(asuna).statuses.length, 0);
    assert.equal(readSaoQuickRuntime(lord).statuses.length, 0);
});

test("Test E: v8.2 edge cases (regex HTML, UW clock, blank dashes, lane currencies, CAMPAIGN SAVE)", () => {
    // 1. Regex-wrapped HTML + Status: — + Underworld UW clock
    const htmlUw = [
        '<div data-hms="p"><div>WORLD STATE</div>',
        "<div>Day 12 · 380-04-02 · 14:20 HEC · UW: 2026-07-08 09:11</div>",
        "<div>◆ Underworld → Rulid → Village Square</div>",
        "<div>Era: SAO-ALC-01 · Lane MAIN · canon baseline</div>",
        "<div>Identity: Eugeo · Lv 8 · XP 120/400 · SP 2 | Woodcutter</div>",
        "<div>Condition: HP 240/240 · MP 24/24 · — —</div>",
        "<div>Resources: ¤ 180 shia · Bread ×2</div>",
        "</div>",
        '<div data-hms="p"><div>⚔ COMBAT · R1</div>',
        "<div>Foes: Goblin ×2 (HP 60/60)</div>",
        "<div>Status: —</div>",
        "</div>",
    ].join("\n");

    const parsedUw = parseSao82Message(htmlUw);
    assert.equal(parsedUw.world.day.uw, "2026-07-08 09:11");
    assert.equal(parsedUw.world.condition.tags.length, 0, "Empty dash condition tags must be ignored");
    assert.equal(parsedUw.combat.statuses.length, 0, "'Status: —' must not create phantom status");
    assert.equal(parsedUw.world.condition.currency, 180);

    // 2. Lane-isolated currencies across eras
    assert.equal(currencyForEraOrLane("SAO-AIN-01"), "col");
    assert.equal(currencyForEraOrLane("SAO-ALO-01"), "Yuril");
    assert.equal(currencyForEraOrLane("GGOA-02"), "credits");
    assert.equal(currencyForEraOrLane("SAO-ALC-02"), "shia");
    assert.equal(currencyForEraOrLane("CR-01"), "mon");
    assert.equal(currencyForEraOrLane("SAO-OS"), "yen");
    assert.equal(currencyForEraOrLane("SAO-UR-01"), "barter");
    assert.ok(SAO82_ERA_CODES["SAO-UR-02"]);

    // 3. Different lanes keep isolated wallets in sharedResources
    const data = {};
    syncStateFromSao82(data, parseSao82Message(SAMPLE_V82_WORLD), { chatId: "c4", mesId: 1, swipeId: 0 });
    syncStateFromSao82(data, parsedUw, { chatId: "c4", mesId: 2, swipeId: 0 });
    const colWallet = data.sharedResources.find(w => w.saoWalletKey === "MAIN:SAO-AIN-02");
    const shiaWallet = data.sharedResources.find(w => w.saoWalletKey === "MAIN:SAO-ALC-01");
    assert.equal(colWallet.qty, 14500);
    assert.equal(shiaWallet.qty, 180);

    // 4. Portable CAMPAIGN SAVE export/re-parse
    const saveText = buildPortableCampaignSave(data);
    assert.match(saveText, /^CAMPAIGN SAVE/m);
    const saveParsed = parseSao82Message(saveText);
    assert.ok(saveParsed.campaignSave);
    syncStateFromSao82(data, saveParsed, { chatId: "c4", mesId: 3, swipeId: 0 });
    assert.ok(data.saoCampaign.campaignSaves.length >= 1);
});

test("Test F: Legacy v1.76/v1.77 state migrates cleanly to Definitive Edition schema v2", () => {
    const legacy = {
        characters: [
            {
                id: "ch1",
                name: "Kirito",
                progression: { level: 10, exp: 300, skill_points: 2 },
                resources: [{ id: "r1", name: "Health", value: 280, max: 280 }],
                statuses: [{ id: "s1", name: "Guarded", saoSource: "v73_combat" }],
            },
        ],
        sharedResources: [],
        saoCampaign: {
            version: "7.3",
            active: true,
            dayLine: "Day 120 · 10:00",
            place: "Town of Beginnings",
            era: { code: "SAO-00", lane: "MAIN" },
            campaignObjective: "Reach Floor 2 Labyrinth",
            activeParty: [{ name: "Asuna", role: "Fencer" }],
            wallets: { "AINCRAD-F1": 950 },
            activeWalletKey: "AINCRAD-F1",
        },
    };

    const { data: migrated, migrated: didMigrate } = migrateGameManagerData(legacy);
    assert.equal(didMigrate, true);
    assert.equal(migrated.schemaVersion, 2);
    assert.equal(migrated.saoCampaign.version, "8.2.0");
    assert.equal(migrated.characters[0].statuses[0].saoSource, "sao_combat");
    assert.ok(migrated.quests.some(q => q.title === "Reach Floor 2 Labyrinth"));
    assert.ok(migrated.sharedResources.some(w => w.qty === 950));
    assert.equal(migrated.saoCampaign.location.raw, "Town of Beginnings");
});

test("Test G: Idempotent event journaling and M11 Mana Well scaling", () => {
    // Mana Well (+10 MP per rank)
    const tree = buildSaoTree([{ id: "M11", rank: 2, unlocked: true }]);
    assert.equal(saoMaxMpForLevel(10, tree), 8 + 20 + 20);

    // Event journal idempotency on repeated message parse
    const data = {};
    const p1 = parseSao82Message(SAMPLE_V82_WORLD);
    syncStateFromSao82(data, p1, { chatId: "chat_idem", mesId: 5, swipeId: 0 });
    const countAfterFirst = data.eventJournal.length;
    assert.ok(countAfterFirst > 0);

    syncStateFromSao82(data, p1, { chatId: "chat_idem", mesId: 5, swipeId: 0 });
    assert.equal(data.eventJournal.length, countAfterFirst, "Re-syncing same swipe must not duplicate events");
});

test("Test H: Deterministic parse + sync microbenchmark (zero LLM calls)", (t) => {
    const combined = `${SAMPLE_V82_WORLD}\n\n${SAMPLE_V82_COMBAT}\n\n🌳 SKILL TREE · Kirito · Lv 42 · SP 4\nSWORD [S11] Sword Mastery ●●○ → [S21] Sonic Leap ●○○`;
    const iterations = 100;
    const t0 = performance.now();
    for (let i = 0; i < iterations; i++) {
        const parsed = parseSao82WithMetrics(combined);
        const scratch = {};
        syncStateFromSao82(scratch, parsed, { chatId: "bench", mesId: i, swipeId: 0 });
    }
    const totalMs = performance.now() - t0;
    const avgMs = totalMs / iterations;
    t.diagnostic(`100 full v8.2 parse+sync cycles: ${totalMs.toFixed(2)} ms total (${avgMs.toFixed(3)} ms/msg, 0 LLM calls)`);
    assert.ok(avgMs < 20, `Expected fast deterministic parse+sync (<20 ms/msg), got ${avgMs.toFixed(3)} ms`);
});
