import test from "node:test";
import assert from "node:assert/strict";
import { parseSaoV73Message, syncStateFromV73 } from "./saoV73Parser.js";
import { buildSaoTree } from "./saoSkillCatalog.js";

const SAMPLE_WORLD_HUD = `
Dawn filters through the crystal arch of Floor 12.

### WORLD STATE ###
Day 412 · 08:15 · Lindarth Forge Quarter
◆ Blacksmith District, Lindarth
Era: Aincrad · Mid Campaign · Floor 12
Identity: Kirito | Lv 8 · XP 180/450 · SP 3 | Frontline Beater
Loadout: Sonic Leap ✓ (Pow 16) · Rage Spike ⏳1 · Shadow Step ✓
Condition: HP 220/240 · MP 21/24 — Resources: ¤ 3,150 · Potion ×2 · Hi-Potion ×1
Party: Asuna (Rapier) · Lisbeth (Blacksmith)
Threads — Current Scene: Tempered alloy order awaiting delivery.
***
`;

const SAMPLE_COMBAT_HUD = `
### ⚔ COMBAT · R2 ###
Foes: Kobold Sentinel (Lv 8 · HP 44/90) · Dire Wolf (Lv 7 · HP 30/70)
Party: Kirito HP ■■■□ 190/240 MP 17/24 · Asuna HP ■■□□ 135/240 MP 20/24
Skills: Kirito — Sonic Leap ⏳2 · Rage Spike ✓
***
`;

const SAMPLE_TREE_MSG = `
🌳 SKILL TREE · Kirito · Lv 8 · SP 3
SWORD [S11] Sword Mastery ●●○ → [S21] Sonic Leap ●○○ → [S31] Vorpal Strike ✗ → [S41] Nova Ascension ✗
[S12] Rage Spike ●●○ → [S22] Savage Fulcrum ✗ → [S32] Avalanche ✗ → [S42] Starburst Stream ✗
HEALER [A11] Battle Healing ●○○ → [A21] Healing Art ✗ → [A31] Circle of Healing ✗ → [A41] Sanctuary ✗
`;

test("parseSaoV73Message parses peaceful WORLD STATE HUD accurately", () => {
    const parsed = parseSaoV73Message(SAMPLE_WORLD_HUD);
    assert.equal(parsed.detected, true);
    assert.equal(parsed.kind, "world");
    assert.equal(parsed.world.identity.name, "Kirito");
    assert.equal(parsed.world.identity.level, 8);
    assert.equal(parsed.world.identity.exp, 180);
    assert.equal(parsed.world.identity.sp, 3);
    assert.equal(parsed.world.condition.hp, 220);
    assert.equal(parsed.world.condition.hpMax, 240);
    assert.equal(parsed.world.condition.mp, 21);
    assert.equal(parsed.world.condition.mpMax, 24);
    assert.equal(parsed.world.condition.currency, 3150);
    assert.equal(parsed.world.condition.potions.length, 2);
    assert.deepEqual(parsed.world.loadout.map(l => [l.name, l.cooldownLeft]), [
        ["Sonic Leap", 0],
        ["Rage Spike", 1],
        ["Shadow Step", 0],
    ]);
    assert.deepEqual(parsed.world.party.map(p => p.name), ["Asuna", "Lisbeth"]);
});

test("parseSaoV73Message parses COMBAT HUD with foe gauges, party HP/MP, and skill cooldowns", () => {
    const parsed = parseSaoV73Message(SAMPLE_COMBAT_HUD);
    assert.equal(parsed.detected, true);
    assert.equal(parsed.kind, "combat");
    assert.equal(parsed.combat.round, 2);
    assert.deepEqual(parsed.combat.foes.map(({ name, level, hp, hpMax }) => ({ name, level, hp, hpMax })), [
        { name: "Kobold Sentinel", level: 8, hp: 44, hpMax: 90 },
        { name: "Dire Wolf", level: 7, hp: 30, hpMax: 70 },
    ]);
    assert.deepEqual(parsed.combat.party, [
        { name: "Kirito", hp: 190, hpMax: 240, mp: 17, mpMax: 24 },
        { name: "Asuna", hp: 135, hpMax: 240, mp: 20, mpMax: 24 },
    ]);
    assert.deepEqual(parsed.combat.skills.map(({ owner, name, cooldownLeft }) => ({ owner, name, cooldownLeft })), [
        { owner: "Kirito", name: "Sonic Leap", cooldownLeft: 2 },
        { owner: "Kirito", name: "Rage Spike", cooldownLeft: 0 },
    ]);
});

test("parseSaoV73Message parses inline 🌳 SKILL TREE block and syncStateFromV73 updates character ranks", () => {
    const parsed = parseSaoV73Message(SAMPLE_TREE_MSG);
    assert.equal(parsed.detected, true);
    assert.equal(parsed.kind, "tree");
    assert.equal(parsed.tree.name, "Kirito");
    assert.equal(parsed.tree.level, 8);
    assert.equal(parsed.tree.sp, 3);
    assert.equal(parsed.tree.ranks.S11, 2);
    assert.equal(parsed.tree.ranks.S21, 1);
    assert.equal(parsed.tree.ranks.S31, 0);
    assert.equal(parsed.tree.ranks.S12, 2);
    assert.equal(parsed.tree.ranks.A11, 1);

    const data = {
        characters: [
            {
                id: "c1",
                name: "Kirito",
                progression: { level: 1, exp: 0, skill_points: 1 },
                resources: [{ id: "r1", name: "Health", value: 100, max: 100 }],
                skills: [{ id: "sk1", name: "Sonic Leap", cooldown: 2, cooldown_left: 0 }],
                passives: [],
                inventory: [],
                skillTree: buildSaoTree([]),
            },
        ],
        enemies: [],
        sharedResources: [],
    };

    const res = syncStateFromV73(data, parsed);
    assert.equal(res.changed, true);
    assert.equal(data.characters[0].progression.level, 8);
    assert.equal(data.characters[0].progression.skill_points, 3);
    assert.equal(data.characters[0].skillTree.nodes.find(n => n.id === "S11").rank, 2);
    assert.equal(data.characters[0].skillTree.nodes.find(n => n.id === "S21").rank, 1);
    assert.equal(data.characters[0].skillTree.nodes.find(n => n.id === "A11").rank, 1);

    const combatSync = syncStateFromV73(data, parseSaoV73Message(SAMPLE_COMBAT_HUD));
    assert.equal(combatSync.changed, true);
    assert.equal(data.characters[0].resources[0].value, 190);
    assert.equal(data.characters[0].skills[0].cooldown_left, 2);
    assert.equal(data.enemies.length, 2);
    assert.equal(data.enemies[0].name, "Kobold Sentinel");
    assert.equal(data.enemies[0].resources[0].value, 44);
});

const SAMPLE_V73_WORLD = `
### WORLD STATE ###
Day 46 · 7 Dec 2022 | 09:40 AST
◆ Aincrad → Floor 3 → Omotoi → west ward → the smith's row
Era: SAO-AIN-01 — Lane: PROG — Branch: canon baseline
Campaign Objective: find the dark knight patrol before the bell | Modes: Hard · Eco
Mirror: GGOA-02 — canon (Track: Linked)
Source: [PROG v03 · Ch 4] · Arc: SAO-AIN-01
Identity: Kiro | Lv 9 · XP 120/500 · SP 1 | swordsman — Kit: Anneal Blade · Coat of Midnight
Loadout: Sonic Leap ✓ (Pow 16 · MP 2 · CD 2) · Guard ✓ · Potion ⏳3 (60% HP)
Condition: HP 240/260 · MP 22/26 · sprained wrist, exhausted — Resources: ¤ 3,150 · Potion ×2 · party 2/4
Party: Asuna (rapier · healer) · Kizmel (dark knight · scout)
Threads — Current Scene: Kizmel wants the west alley checked before the bell; Asuna is pricing a new rapier.
Threads — Open: Asuna's commission · Kizmel's patrol report
***
`;

const SAMPLE_V73_COMBAT = `
### ⚔ COMBAT · R2 ###
Foes: Kobold Sentinel A (Lv 8 · HP ▮▮▮▮▯▯ 44/90) · Kobold Sentinel B (Lv 8 · HP ▮▮▮▮▮▮▮▮▯ 81/90) · Kobold Guard (Lv 9 · HP ▮▮▮▮▮▮▮▮▮▮ 120/120)
Party: Kiro HP ▮▮▮▮▮▮▯▯▯▯ 190/260 MP 18/26 · Asuna HP ▮▮▮▮▮▮▮▮▯▯ 210/240 MP 22/24
Turn order: Asuna → Kiro → Sentinel A → Kizmel → Sentinel B → Guard
Skills: Kiro — Sonic Leap ✓ (Pow 16 · CD 2) · Guard ✓ · Potion ⏳2 (60% HP)
Status: Kiro Slow (2) · Kizmel Poison (1)
Log — R1: Asuna hit Sentinel A for 34 · Kiro's Strike broke Sentinel A's guard (−12) · the Guard bit Kiro (−22)
Commands: [name] use [skill] / strike / guard / item / flee — or "auto"
***
`;

test("real v7.3 WORLD STATE syntax preserves nested separators and campaign fields", () => {
    const parsed = parseSaoV73Message(SAMPLE_V73_WORLD);
    assert.equal(parsed.kind, "world");
    assert.equal(parsed.world.day.day, 46);
    assert.equal(parsed.world.day.date, "7 Dec 2022");
    assert.equal(parsed.world.day.time, "09:40");
    assert.equal(parsed.world.day.clock, "AST");
    assert.equal(parsed.world.era.code, "SAO-AIN-01");
    assert.equal(parsed.world.era.lane, "PROG");
    assert.equal(parsed.world.era.branch, "canon baseline");
    assert.equal(parsed.world.campaignObjective, "find the dark knight patrol before the bell");
    assert.deepEqual(parsed.world.modes, ["Hard", "Eco"]);
    assert.equal(parsed.world.mirror, "GGOA-02 — canon (Track: Linked)");
    assert.equal(parsed.world.source, "[PROG v03 · Ch 4] · Arc: SAO-AIN-01");
    assert.equal(parsed.world.arc, "SAO-AIN-01");
    assert.deepEqual(parsed.world.party, [
        { name: "Asuna", weapon: "rapier", role: "healer" },
        { name: "Kizmel", weapon: "dark knight", role: "scout" },
    ]);
    assert.equal(parsed.world.loadout[0].name, "Sonic Leap");
    assert.equal(parsed.world.loadout[0].pow, 16);
    assert.equal(parsed.world.loadout[0].mpCost, 2);
    assert.equal(parsed.world.loadout[0].cooldown, 2);
    assert.deepEqual(parsed.world.condition.items, [{ name: "Potion", qty: 2 }]);
    assert.deepEqual(parsed.world.condition.potions, [{ name: "Potion", qty: 2 }]);
    assert.equal(parsed.world.condition.currency, 3150);
    assert.equal(parsed.world.condition.conditionText, "sprained wrist, exhausted");
    assert.deepEqual(parsed.world.openThreads, ["Asuna's commission", "Kizmel's patrol report"]);
});

test("real v7.3 COMBAT syntax parses full foe list, party values, nested skill metadata and statuses", () => {
    const parsed = parseSaoV73Message(SAMPLE_V73_COMBAT);
    assert.equal(parsed.kind, "combat");
    assert.equal(parsed.combat.round, 2);
    assert.deepEqual(parsed.combat.foes.map(({ name, level, hp, hpMax }) => ({ name, level, hp, hpMax })), [
        { name: "Kobold Sentinel A", level: 8, hp: 44, hpMax: 90 },
        { name: "Kobold Sentinel B", level: 8, hp: 81, hpMax: 90 },
        { name: "Kobold Guard", level: 9, hp: 120, hpMax: 120 },
    ]);
    assert.deepEqual(parsed.combat.party, [
        { name: "Kiro", hp: 190, hpMax: 260, mp: 18, mpMax: 26 },
        { name: "Asuna", hp: 210, hpMax: 240, mp: 22, mpMax: 24 },
    ]);
    assert.deepEqual(parsed.combat.skills.map(({ owner, name, cooldownLeft, pow, mpCost, cooldown, meta }) => ({ owner, name, cooldownLeft, pow, mpCost, cooldown, meta })), [
        { owner: "Kiro", name: "Sonic Leap", cooldownLeft: 0, pow: 16, mpCost: null, cooldown: 2, meta: "Pow 16 · CD 2" },
        { owner: "Kiro", name: "Guard", cooldownLeft: 0, pow: null, mpCost: null, cooldown: null, meta: "" },
        { owner: "Kiro", name: "Potion", cooldownLeft: 2, pow: null, mpCost: null, cooldown: null, meta: "60% HP" },
    ]);
    assert.deepEqual(parsed.combat.statuses, [
        { owner: "Kiro", name: "Slow", duration: 2 },
        { owner: "Kizmel", name: "Poison", duration: 1 },
    ]);
    assert.equal(parsed.combat.turnOrder, "Asuna → Kiro → Sentinel A → Kizmel → Sentinel B → Guard");
    assert.match(parsed.combat.log, /^R1:/);
});

test("SAO sync preserves Game Manager scenario brief and stores a separate campaign state", () => {
    const data = {
        scenario: { text: "User-authored Game Manager scenario brief remains intact." },
        characters: [{
            id: "pc", name: "Kiro",
            progression: { level: 1, exp: 0, skill_points: 1 },
            resources: [{ id: "hp", name: "Health", value: 90, max: 100 }, { id: "mp", name: "Mana", value: 10, max: 10 }],
            traits: [], inventory: [], skills: [], passives: [], statuses: [],
        }],
        enemies: [], sharedResources: [],
    };
    const result = syncStateFromV73(data, parseSaoV73Message(SAMPLE_V73_WORLD), { makeId: (() => { let n = 0; return () => `test_${++n}`; })() });
    assert.equal(result.changed, true);
    assert.equal(data.scenario.text, "User-authored Game Manager scenario brief remains intact.");
    assert.equal(data.saoCampaign.era.code, "SAO-AIN-01");
    assert.equal(data.saoCampaign.day.day, 46);
    assert.equal(data.saoCampaign.campaignObjective, "find the dark knight patrol before the bell");
    assert.deepEqual(data.saoCampaign.modes, ["Hard", "Eco"]);
    assert.equal(data.characters[0].progression.level, 9);
    assert.equal(data.characters[0].progression.exp, 120);
    assert.equal(data.characters[0].progression.skill_points, 1);
    assert.equal(data.characters[0].skillTree.mode, "sao");
    assert.equal(data.characters[0].resources.find(r => r.name === "Health").value, 240);
    assert.equal(data.characters[0].resources.find(r => r.name === "Health").max, 260);
    assert.equal(data.characters[0].inventory.find(i => i.name === "Potion").qty, 2);
    assert.ok(data.characters[0].statuses.some(st => st.name === "sprained wrist" && st.saoSource === "v73_condition"));
    assert.ok(data.characters[0].statuses.some(st => st.name === "exhausted" && st.saoSource === "v73_condition"));
    assert.ok(data.sharedResources.some(r => r.saoWalletKey === "PROG:SAO-AIN-01" && r.qty === 3150));
    const asuna = data.characters.find(c => c.name === "Asuna");
    assert.ok(asuna);
    assert.equal(asuna.progression.skill_points, 0);
    assert.equal(asuna.progression.level, null);
    assert.equal(asuna.progression.level_known, false);
    assert.equal(asuna.skillTree, undefined);
    assert.equal(asuna.resources.length, 0);
    assert.equal(asuna.traits.find(t => t.name === "Weapon").value, "rapier");
});

test("combat sync updates enemy/party sheets and peaceful HUD closes round statuses", () => {
    const data = { scenario: { text: "keep me" }, characters: [], enemies: [], sharedResources: [] };
    syncStateFromV73(data, parseSaoV73Message(SAMPLE_V73_WORLD));
    const combatResult = syncStateFromV73(data, parseSaoV73Message(SAMPLE_V73_COMBAT));
    assert.equal(combatResult.changed, true);
    assert.equal(data.enemies.length, 3);
    assert.equal(data.enemies.find(e => e.name === "Kobold Sentinel A").resources[0].value, 44);
    assert.equal(data.characters.find(c => c.name === "Kiro").resources.find(r => r.name === "Health").value, 190);
    assert.ok(data.characters.find(c => c.name === "Kiro").statuses.some(st => st.name === "Slow" && st.saoSource === "v73_combat"));
    assert.ok(data.characters.find(c => c.name === "Kizmel").statuses.some(st => st.name === "Poison" && st.saoSource === "v73_combat"));
    const peaceful = parseSaoV73Message(SAMPLE_V73_WORLD.replace("sprained wrist, exhausted", "exhausted"));
    syncStateFromV73(data, peaceful);
    const kiro = data.characters.find(c => c.name === "Kiro");
    assert.equal(kiro.statuses.some(st => st.name === "Slow" && st.saoSource === "v73_combat"), false);
    assert.equal(kiro.statuses.some(st => st.name === "sprained wrist" && st.saoSource === "v73_condition"), false);
    assert.equal(kiro.statuses.some(st => st.name === "exhausted" && st.saoSource === "v73_condition"), true);
    assert.equal(data.scenario.text, "keep me");
});


const SCREENSHOT_COMBAT_HUD = `
### ⚔ COMBAT
Foes: Ruin Kobold Sentinels ×2 (Lv 2 · HP ▮▮▮▮▮▮▮▯▯▯ 50/60 — shared)
Party: you HP ▮▮▮▮▮▮▮▮▯▯ 87/100
Turn order: you ➜ Sentinels ×2
Skills: you — Strike ✓ (Pow 10) · Guard ✓ · Potion ⏳2 (60% HP)
Status: —
Log — R1: your Strike hit the lead Sentinel (−10) · the pack answered for 13 total (−7, −6)
Commands: [name] use [skill] / strike / guard / item / flee — or "auto"
***
`;

test("compact unclosed COMBAT heading parses the user's displayed SAO battle panel", () => {
    const parsed = parseSaoV73Message(SCREENSHOT_COMBAT_HUD);
    assert.equal(parsed.detected, true);
    assert.equal(parsed.kind, "combat");
    assert.equal(parsed.combat.round, 1);
    // v2.2.0: ×2 expands into two individually targetable foes.
    assert.deepEqual(parsed.combat.foes.map(f => ({ name: f.name, level: f.level, hp: f.hp, hpMax: f.hpMax })), [
        { name: "Ruin Kobold Sentinels A", level: 2, hp: 50, hpMax: 60 },
        { name: "Ruin Kobold Sentinels B", level: 2, hp: 50, hpMax: 60 },
    ]);
    assert.deepEqual(parsed.combat.party, [{ name: "you", hp: 87, hpMax: 100, mp: null, mpMax: null }]);
    assert.equal(parsed.combat.skills[0].owner, "you");
    assert.equal(parsed.combat.skills[0].name, "Strike");
    assert.equal(parsed.combat.skills[0].pow, 10);
});

test("HTML-formatted panel output is normalized and parsed without losing its HUD fields", () => {
    const html = `<div data-hms="p"><div>⚔ COMBAT</div><div style="white-space:pre-line">${SCREENSHOT_COMBAT_HUD
        .replace(/^\s*### ⚔ COMBAT\s*/m, "")
        .replace(/\n\*\*\*\s*$/m, "")
        .replace(/✓/g, '<span style="color:green">✓</span>')
        .replace(/⏳2/g, '<span style="color:orange">⏳2</span>')}\n</div></div>\n***`;
    const parsed = parseSaoV73Message(html);
    assert.equal(parsed.detected, true);
    assert.equal(parsed.combat.foes[0].name, "Ruin Kobold Sentinels A");
    assert.equal(parsed.combat.foes.length, 2);
    assert.equal(parsed.combat.party[0].hp, 87);
    assert.equal(parsed.combat.skills[0].name, "Strike");
});

test("combat HUD maps 'you' to the active SillyTavern persona and creates player/enemy sheets", () => {
    const data = { characters: [], enemies: [], sharedResources: [], scenario: { text: "preserve" } };
    const parsed = parseSaoV73Message(SCREENSHOT_COMBAT_HUD);
    const result = syncStateFromV73(data, parsed, { playerName: "Avery", makeId: (() => { let n = 0; return () => `screen_${++n}`; })() });
    assert.equal(result.changed, true);
    const player = data.characters.find(entry => entry.name === "Avery");
    assert.ok(player);
    assert.equal(player.resources.find(entry => entry.name === "Health").value, 87);
    assert.equal(player.resources.find(entry => entry.name === "Health").max, 100);
    assert.equal(player.skillTree.mode, "sao");
    assert.equal(player.progression.level, 1, "SAO clean-slate player starts at Lv 1 when no level is reported");
    assert.equal(player.progression.level_known, true);
    assert.equal(player.progression.skill_points, 1, "SAO clean-slate player starts with 1 SP");
    // v2.2.0: two separate enemy sheets, never merged.
    const foes = data.enemies.filter(entry => /^Ruin Kobold Sentinels [AB]$/i.test(entry.name));
    assert.equal(foes.length, 2);
    for (const enemy of foes) {
        assert.equal(enemy.progression.level, 2);
        assert.equal(enemy.saoEnemy, true);
        assert.equal(enemy.saoGroupCount, 1);
        assert.equal(enemy.saoSharedHp, false);
        assert.equal(enemy.resources.find(entry => entry.name === "Health").value, 50);
        assert.equal(enemy.resources.find(entry => entry.name === "Health").max, 60);
    }
    assert.equal(data.saoCampaign.identity.name, "Avery");
    assert.equal(data.saoCampaign.combat.party[0].name, "Avery");
    assert.match(data.saoCampaign.combat.turnOrder, /Avery/);
    assert.equal(data.scenario.text, "preserve");
});


test("successive SAO combat HUDs keep the player sheet current and adopt a legacy 'you' sheet", () => {
    const data = {
        characters: [{
            id: "old-player", name: "you",
            progression: { level: null, level_known: false, exp: 0, skill_points: 0 },
            resources: [{ id: "old-hp", name: "Health", value: 80, min: 0, max: 100 }],
            traits: [], inventory: [], skills: [], passives: [], statuses: [],
        }],
        enemies: [], sharedResources: [],
    };
    const first = syncStateFromV73(data, parseSaoV73Message(SCREENSHOT_COMBAT_HUD), { playerName: "Avery" });
    assert.equal(first.changed, true);
    assert.equal(data.characters.length, 1, "the old alias sheet should be adopted, not duplicated");
    const player = data.characters[0];
    assert.equal(player.name, "Avery");
    assert.equal(player.progression.level, 1);
    assert.equal(player.progression.level_known, true);
    assert.equal(player.progression.skill_points, 1);
    assert.equal(player.resources.find(resource => resource.name === "Health").value, 87);

    const roundThree = SCREENSHOT_COMBAT_HUD.replace("### ⚔ COMBAT", "### ⚔ COMBAT · R3")
        .replace("87/100", "77/100")
        .replace("Log — R1:", "Log — R3:");
    const second = syncStateFromV73(data, parseSaoV73Message(roundThree), { playerName: "Avery" });
    assert.equal(second.changed, true);
    assert.equal(player.resources.find(resource => resource.name === "Health").value, 77,
        "the Party sheet must use the latest round's absolute HP value");
    assert.equal(data.saoCampaign.combat.party[0].hp, 77,
        "Campaign and Party views must be based on the same latest HUD");
});

test("World State condition synchronization reuses post-pass statuses instead of duplicating them", () => {
    const data = {
        characters: [{
            id: "pc", name: "Kiro",
            progression: { level: 9, exp: 120, skill_points: 1 },
            resources: [], traits: [], inventory: [], skills: [], passives: [],
            statuses: [{ id: "tracked", name: "exhausted", effect: "The post-pass recorded exhaustion." }],
        }],
        enemies: [], sharedResources: [],
    };
    syncStateFromV73(data, parseSaoV73Message(SAMPLE_V73_WORLD));
    const exhausted = data.characters[0].statuses.filter(status => status.name.toLowerCase() === "exhausted");
    assert.equal(exhausted.length, 1);
    assert.equal(exhausted[0].saoSource, "v73_condition");
});
