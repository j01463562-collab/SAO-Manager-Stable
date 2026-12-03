// SAO Quick Battle combat tests — the deterministic engine over the card's
// real skill data. Runs under `node --test` with zero SillyTavern imports.

import test from "node:test";
import assert from "node:assert/strict";

import {
    computeDamage, applyDamage, computeMultiHitDamage, capAoeTargets,
    applyStatus, removeStatus, tickStatuses, applyHeal, potionHeal, isDefeated,
} from "./saoCombatMath.js";
import {
    xpForDefeat, masteryBonus, conditionalPow, skillIgnoresArmor,
    resolveSkillUse, resolveStrike, resolveEnemyTurn, setNextTelegraph, roundEndUpkeep,
} from "./saoCombatEngine.js";
import { parseSaoAction, validateSkillUse } from "./saoActionParser.js";
import { rollAttackTier } from "./saoCombatMath.js";
import { resolveQuickRound } from "./saoQuickBattleDriver.js";

import {
    ensureJournal, beginEncounter, commitRound, completeEncounter,
    pendingNarration, markNarrated, buildNarrationBlock, activeEncounter, journalStatusLine,
} from "./saoQuickBattleJournal.js";

import { getSaoNode, effectivePower } from "../saoSkillCatalog.js";

// ---- fixtures ----
function mkFoe({ name = "Ruin Kobold Sentinel A", id = "f1", hp = 90, maxHp = 90, armor = 2, level = 8, dmg = 12, kit = [], ...rest } = {}) {
    return { id, name, hp, maxHp, armor, level, dmg, kit, statuses: [], ...rest };
}
function mkPlayer({ mp = 30, hp = 120, maxHp = 120, nodes = {} } = {}) {
    const tree = { nodes: Object.entries(nodes).map(([id, rank]) => ({ id, rank })) };
    return { id: "p1", name: "Kirito", hp, maxHp, mp, maxMp: 30, level: 8, armor: 2, weaponPow: 22, skillTree: tree, cooldowns: {}, statuses: [], inventory: [{ name: "Potion", qty: 2 }] };
}
function mkState(player = mkPlayer(), foes = [mkFoe()]) {
    return { player, party: [], foes, saoCampaign: {} };
}
const R = () => 0.5; // deterministic rng midpoint

// ===================== SKILL TESTS =====================

test("valid unlocked skill resolves and deducts MP + applies cooldown exactly once", () => {
    const st = mkState(mkPlayer({ nodes: { S21: 2 } }));
    const r = resolveQuickRound(st, "Use Sonic Leap against Ruin Kobold Sentinel A.", { rng: R });
    assert.equal(r.ok, true);
    const skillEv = r.events.find(e => e.action === "skill");
    assert.equal(skillEv.skillName, "Sonic Leap");
    assert.equal(skillEv.rank, 2);
    assert.equal(skillEv.mpSpent, 2);
    assert.equal(skillEv.pow, 24); // S21 r2 Pow 24, no mastery (S11 unlearned); −2 Armor → 22 damage
    // MP: 30 spent 2 → 28, then round-end regen +3 → capped at maxMp 30.
    assert.equal(st.player.mp, 30);
    assert.equal(st.player.cooldowns["S21"], 1); // 2 applied, 1 ticked at round end
    // second identical round: cooldown now blocks the SAME skill
    const r2 = resolveQuickRound(st, "Use Sonic Leap against Ruin Kobold Sentinel A.", { rng: R });
    assert.equal(r2.ok, false);
    assert.equal(r2.reason, "cooldown");
});

test("unlearned skill is rejected with a clear validation message (never granted)", () => {
    const st = mkState();
    const r = resolveQuickRound(st, "Use Starburst Stream against Ruin Kobold Sentinel A.", { rng: R });
    assert.equal(r.ok, false);
    assert.equal(r.reason, "not_learned");
    assert.match(r.error, /not learned/);
});

test("insufficient MP is rejected before any resource is spent", () => {
    const st = mkState(mkPlayer({ mp: 1, nodes: { S31: 2 } }));
    const r = resolveQuickRound(st, "Use Vorpal Strike against Ruin Kobold Sentinel A.", { rng: R });
    assert.equal(r.ok, false);
    assert.equal(r.reason, "no_mp");
    assert.equal(st.player.mp, 1); // untouched
    assert.equal(st.player.cooldowns["S31"], undefined);
});

test("passive skill cannot be cast", () => {
    const st = mkState(mkPlayer({ nodes: { S11: 3 } }));
    const r = resolveQuickRound(st, "Use Sword Mastery against Ruin Kobold Sentinel A.", { rng: R });
    assert.equal(r.ok, false);
    assert.equal(r.reason, "passive");
});

test("correct skill rank powers and mastery bonus are applied", () => {
    const node = getSaoNode("S21");
    assert.equal(effectivePower(node, 1), 16);
    assert.equal(effectivePower(node, 3), 32);
    const player = mkPlayer({ nodes: { S11: 3, S21: 2 } });
    assert.equal(masteryBonus(player, node), 9); // S11 r3 = +9
});

test("armor interaction: Pow 16 vs Armor 2 deals 14", () => {
    const foe = mkFoe({ armor: 2 });
    const d = computeDamage(16, foe, {});
    assert.equal(d.dealt, 14);
    assert.equal(d.armor, 2);
});

test("armor pierce: Luminous Lance ignores armor", () => {
    const lance = getSaoNode("M41");
    assert.equal(skillIgnoresArmor(lance), true);
    const foe = mkFoe({ armor: 5 });
    const d = computeDamage(48, foe, { pierce: true });
    assert.equal(d.dealt, 48); // full Pow, no armor subtraction
});

test("critical hit doubles Pow before armor", () => {
    const foe = mkFoe({ armor: 2 });
    const d = computeDamage(16, foe, { crit: true });
    assert.equal(d.dealt, 30); // 16*2 - 2
    assert.equal(d.crit, true);
});

test("healing skill restores an ally and respects max HP", () => {
    const ally = { id: "a1", name: "Asuna", hp: 50, maxHp: 120, statuses: [] };
    const st = { player: mkPlayer({ nodes: { A21: 2 } }), party: [ally], foes: [mkFoe()], saoCampaign: {} };
    const r = resolveQuickRound(st, "Use Healing Art on Asuna.", { rng: R });
    assert.equal(r.ok, true);
    const heal = r.events.find(e => e.action === "heal");
    assert.equal(heal.healing, 45); // A21 r2 = 45
    assert.equal(ally.hp, 83); // healed +45 → 95, then Sentinel attacked Asuna (lowest HP) for 12 → 83
    assert.equal(st.player.mp, 28); // 30 − 5 MP spent + 3 regen = 28
});

test("multi-hit attack applies per-hit armor (Burst Fire 2 hits)", () => {
    const foe = mkFoe({ armor: 2 });
    const mh = computeMultiHitDamage(10, foe, { hits: 2 });
    assert.equal(mh.hits, 2);
    assert.deepEqual(mh.per, [8, 8]); // (10-2) each
    assert.equal(mh.total, 16);
});

test("AoE skill respects its documented target cap", () => {
    const foes = [mkFoe({ id: "f1", name: "A" }), mkFoe({ id: "f2", name: "B" }), mkFoe({ id: "f3", name: "C" }), mkFoe({ id: "f4", name: "D" })];
    const capped = capAoeTargets(foes, 3);
    assert.equal(capped.length, 3);
});

test("status application, duration tick and removal", () => {
    const foe = mkFoe();
    applyStatus(foe, "BIND", 1);
    assert.equal(foe.statuses.length, 1);
    tickStatuses(foe);
    assert.equal(foe.statuses.length, 0); // expired
    applyStatus(foe, "SLOW", 2);
    removeStatus(foe, "slow");
    assert.equal(foe.statuses.length, 0);
});

// ===================== ENEMY TESTS =====================

test("one enemy attacks the player; damage falls in its band", () => {
    const foe = mkFoe({ dmg: 12 });
    const st = mkState();
    const r = resolveEnemyTurn(st, foe, R);
    assert.equal(r.events.length, 1);
    const ev = r.events[0];
    assert.equal(ev.actor, foe.name);
    assert.ok(ev.damage >= 1);
    assert.ok(st.player.hp < 120);
});

test("separate enemies keep independent HP", () => {
    const f1 = mkFoe({ id: "f1", name: "Sentinel A" });
    const f2 = mkFoe({ id: "f2", name: "Sentinel B" });
    const st = mkState(mkPlayer({ nodes: { S21: 2 } }), [f1, f2]);
    const r = resolveQuickRound(st, "Use Sonic Leap against Sentinel A.", { rng: R });
    const hit = r.events.find(e => e.action === "skill");
    assert.equal(hit.targetName, "Sentinel A");
    assert.equal(f1.hp, 90 - hit.damage);
    assert.equal(f2.hp, 90); // untouched
});

test("genuinely shared HP group: one pool, no invented individual bars", () => {
    const group = mkFoe({ id: "g1", name: "Ruin Kobold Sentinels ×4", shared: true, hp: 360, maxHp: 360 });
    const st = mkState(mkPlayer({ nodes: { S21: 2 } }), [group]);
    const r = resolveQuickRound(st, "Use Sonic Leap against Ruin Kobold Sentinels.", { rng: R });
    const hit = r.events.find(e => e.action === "skill");
    assert.equal(group.hp, 360 - hit.damage);
    assert.equal(group.defeatRecorded, undefined); // not dead yet
});

test("defeated enemy cannot act and is excluded from active combat", () => {
    const foe = mkFoe({ hp: 0 });
    const st = mkState(mkPlayer(), [foe]);
    assert.equal(isDefeated(foe), true);
    const r = resolveEnemyTurn(st, foe, R);
    assert.deepEqual(r.events, []);
    assert.equal(r.skipped, "defeated");
    const rr = resolveQuickRound(st, "Attack Sentinel A.", { rng: R });
    assert.equal(rr.ok, false);
    assert.equal(rr.reason, "no_enemies");
});

test("incorrect target name is rejected, not silently substituted", () => {
    // The skill IS learned here, so the target check is what fails.
    const st = mkState(mkPlayer({ nodes: { S21: 3 } }));
    const r = resolveQuickRound(st, "Use Sonic Leap against Illfang the Kobold Lord.", { rng: R });
    assert.equal(r.ok, false);
    assert.equal(r.reason, "bad_target");
    // An unlearned skill is caught even earlier — never granted by name alone.
    const st2 = mkState();
    const r2 = resolveQuickRound(st2, "Use Starburst Stream against Ruin Kobold Sentinel A.", { rng: R });
    assert.equal(r2.reason, "not_learned");
});

test("enemy statuses: STUNNED enemy skips its turn", () => {
    const foe = mkFoe();
    applyStatus(foe, "STUN", 1);
    const st = mkState();
    const r = resolveEnemyTurn(st, foe, R);
    assert.equal(r.skipped, "stunned");
});

test("enemy defenses: armor reduces incoming player damage", () => {
    const heavyFoe = mkFoe({ armor: 4 });
    const d = computeDamage(20, heavyFoe, {});
    assert.equal(d.dealt, 16);
});

test("boss stat block: kit telegraph resolves the strongest documented move", () => {
    const boss = mkFoe({
        name: "Illfang the Kobold Lord", hp: 500, maxHp: 500, armor: 3, level: 15,
        kit: [{ name: "Nodachi sweep", pow: 40 }, { name: "Leap slam", pow: 52 }],
    });
    const tell = setNextTelegraph(boss, R);
    assert.equal(tell.name, "Leap slam");
    assert.equal(tell.pow, 52);
    const st = mkState(mkPlayer({ hp: 200, maxHp: 200 }), [boss]);
    boss.telegraph = { name: "Leap slam", pow: 52 };
    const r = resolveEnemyTurn(st, boss, R);
    assert.equal(r.events[0].move, "Leap slam");
    assert.equal(r.events[0].damage, 52 - 2); // armor 2 player
});

// ===================== JOURNAL TESTS =====================

test("one quick battle round journals real computed results", () => {
    const st = mkState(mkPlayer({ nodes: { S21: 2 } }));
    const r = resolveQuickRound(st, "Use Sonic Leap against Ruin Kobold Sentinel A.", { rng: R });
    const enc = activeEncounter(ensureJournal(st.saoCampaign));
    assert.equal(enc.rounds, 1);
    const skillEv = enc.events.find(e => e.action === "skill");
    assert.ok(skillEv.hpBefore === 90 && skillEv.hpAfter === 90 - skillEv.damage);
    assert.ok(skillEv.eventId.startsWith("qb_"));
    assert.equal(skillEv.narrated, false);
});

test("three consecutive rounds stay chronological and immutable", () => {
    const st = mkState(mkPlayer({ mp: 99, maxMp: 99, nodes: { S21: 3, S12: 3 } }));
    resolveQuickRound(st, "Use Sonic Leap against Ruin Kobold Sentinel A.", { rng: R });
    // cooldown forces a different skill round 2
    resolveQuickRound(st, "Use Rage Spike against Ruin Kobold Sentinel A.", { rng: R });
    resolveQuickRound(st, "Attack Ruin Kobold Sentinel A.", { rng: R });
    const enc = activeEncounter(ensureJournal(st.saoCampaign));
    assert.equal(enc.rounds, 3);
    const rounds = enc.events.map(e => e.round);
    assert.deepEqual(rounds, [...rounds].sort((a, b) => a - b)); // chronological
    const r1 = enc.events.filter(e => e.round === 1).map(e => e.skillName || e.action);
    assert.ok(r1.includes("Sonic Leap"));
    const r2 = enc.events.filter(e => e.round === 2).map(e => e.skillName || e.action);
    assert.ok(r2.includes("Rage Spike"));
    const r3 = enc.events.filter(e => e.round === 3);
    assert.ok(r3.some(e => e.action === "strike"));
});

test("duplicate round commit is rejected (no double execution)", () => {
    const enc = beginEncounter(ensureJournal({}));
    commitRound(enc, 1, [{ actor: "A", action: "skill", damage: 10 }]);
    const dup = commitRound(enc, 1, [{ actor: "A", action: "skill", damage: 10 }]);
    assert.equal(dup.ok, false);
    assert.equal(dup.reason, "duplicate_round");
    assert.equal(enc.events.length, 1);
});

test("multiple encounters: journal keeps both; new encounter gets a new id", () => {
    const st = mkState(mkPlayer({ nodes: { S21: 3 } }), [mkFoe({ hp: 1 })]);
    const r1 = resolveQuickRound(st, "Use Sonic Leap against Ruin Kobold Sentinel A.", { rng: R });
    assert.ok(r1.outcome && r1.outcome.xp > 0); // victory
    const j = ensureJournal(st.saoCampaign);
    assert.equal(j.length, 1);
    assert.equal(j[0].status, "complete");
    // new encounter
    st.foes = [mkFoe({ id: "f2", name: "Dire Wolf" })];
    const r2 = resolveQuickRound(st, "Attack the Dire Wolf.", { rng: R });
    assert.equal(j.length, 2);
    assert.notEqual(j[1].encounterId, j[0].encounterId);
});

test("victory: XP awarded once, defeat recorded once", () => {
    const st = mkState(mkPlayer({ nodes: { S21: 3 } }), [mkFoe({ hp: 1, level: 8, xpReward: 150 })]);
    const r = resolveQuickRound(st, "Use Sonic Leap against Ruin Kobold Sentinel A.", { rng: R });
    assert.equal(r.outcome.defeated.length, 1);
    const enc = activeEncounter(ensureJournal(st.saoCampaign)) || ensureJournal(st.saoCampaign).at(-1);
    assert.equal(enc.summary.xpGained, 150);
    // the defeated foe never re-acts
    const again = resolveEnemyTurn(st, st.foes[0], R);
    assert.equal(again.skipped, "defeated");
});

test("narration block lists pending events in order with hard rules", () => {
    const st = mkState(mkPlayer({ nodes: { S21: 3 } }), [mkFoe({ hp: 1 })]);
    resolveQuickRound(st, "Use Sonic Leap against Ruin Kobold Sentinel A.", { rng: R });
    const j = ensureJournal(st.saoCampaign);
    const block = buildNarrationBlock(j);
    assert.match(block, /SAO QUICK BATTLE HISTORY — ALREADY RESOLVED/);
    assert.match(block, /DO NOT: reroll/);
    assert.match(block, /Sonic Leap/);
    assert.match(block, /End-of-round upkeep/);
    assert.match(block, /MP \d+→\d+/);
});

test("narration history retains enemy skips, telegraphs and detailed resolution notes", () => {
    const journal = ensureJournal({});
    const enc = beginEncounter(journal);
    commitRound(enc, 1, [
        { actor: "Ruin Kobold", action: "enemy_skip", detail: "Ruin Kobold cannot act (stunned)." },
        { actor: "Illfang", action: "tell", detail: "Illfang telegraphs Nodachi sweep (Pow 52) for next round." },
        { actor: "Kirito", action: "skill", skillName: "Sonic Leap", detail: "Pow 24 − Armor 2 → 22", damage: 22, hpBefore: 50, hpAfter: 28 },
    ]);
    const block = buildNarrationBlock(journal);
    assert.match(block, /cannot act \(stunned\)/);
    assert.match(block, /telegraphs Nodachi sweep \(Pow 52\)/);
    assert.match(block, /Pow 24 − Armor 2 → 22/);
});

test("markNarrated consumes pending events; re-narration gets nothing", () => {
    const st = mkState(mkPlayer({ nodes: { S21: 3 } }), [mkFoe({ hp: 1 })]);
    resolveQuickRound(st, "Use Sonic Leap against Ruin Kobold Sentinel A.", { rng: R });
    const j = ensureJournal(st.saoCampaign);
    assert.equal(pendingNarration(j).length, 1);
    const ids = markNarrated(j);
    assert.equal(ids.length, 1);
    assert.equal(buildNarrationBlock(j), "");
    assert.equal(pendingNarration(j).length, 0);
    // journal survives for history
    assert.equal(j[0].events.length > 0, true);
    assert.equal(j[0].narrationStatus, "narrated");
});

test("journalStatusLine reports encounter + narration state", () => {
    const st = mkState(mkPlayer({ nodes: { S21: 3 } }));
    resolveQuickRound(st, "Use Sonic Leap against Ruin Kobold Sentinel A.", { rng: R });
    const line = journalStatusLine(ensureJournal(st.saoCampaign));
    assert.match(line, /active encounter/);
    assert.match(line, /round 2/);
});

test("no live enemies: quick battle does not force an encounter", () => {
    const st = mkState(mkPlayer(), []);
    const r = resolveQuickRound(st, "Use Sonic Leap against nothing.", { rng: R });
    assert.equal(r.ok, false);
    assert.equal(r.reason, "no_enemies");
});

test("ordinary dialogue is never consumed as a combat round", () => {
    const st = mkState(mkPlayer({ nodes: { S21: 2 } }));
    const r = resolveQuickRound(st, "hello Asuna, nice weather today", { rng: R });
    assert.equal(r.ok, false);
    assert.equal(r.reason, "not_an_action");
    assert.equal(activeEncounter(ensureJournal(st.saoCampaign)), null);
});

// ===================== STATE MATH TESTS =====================

test("XP interpolation from the card's monster tier table", () => {
    assert.equal(xpForDefeat({ level: 2 }, 8), 20); // band 1-4 midpoint
    assert.equal(xpForDefeat({ level: 7, xpReward: 100 }, 8), 100); // override wins
});

test("round-end upkeep ticks cooldowns and regens MP (+3, +6 guarded)", () => {
    const st = mkState(mkPlayer({ mp: 10 }));
    st.player.cooldowns = { S21: 2 };
    roundEndUpkeep(st, {});
    assert.equal(st.player.cooldowns["S21"], 1);
    assert.equal(st.player.mp, 13);
    const st2 = mkState(mkPlayer({ mp: 10 }));
    roundEndUpkeep(st2, { guarded: true });
    assert.equal(st2.player.mp, 16);
});

test("Battle Healing fires at round end only when damaged this fight", () => {
    const st = mkState(mkPlayer({ hp: 50, nodes: { A11: 1 } }));
    st.player.tookDamage = true;
    roundEndUpkeep(st, {});
    assert.equal(st.player.hp, 60); // +10 r1
    const st2 = mkState(mkPlayer({ hp: 50, nodes: { A11: 1 } }));
    roundEndUpkeep(st2, {});
    assert.equal(st2.player.hp, 50); // untouched: no damage taken
});

test("potion heals 60% of max HP", () => {
    const p = { hp: 40, maxHp: 200 };
    const { heal } = potionHeal(p);
    assert.equal(heal, 120);
    const r = applyHeal(p, heal);
    assert.equal(r.after, 160);
});

test("guard halves incoming damage", () => {
    const foe = mkFoe({ armor: 0 });
    const d = computeDamage(20, foe, { guard: true });
    assert.equal(d.dealt, 10);
});

test("hidden attacker CRITS; Sneak Attack doubles when hidden", () => {
    const attacker = { statuses: [{ name: "HIDDEN", rounds: 2 }] };
    const target = mkFoe({ armor: 2 });
    const c1 = conditionalPow(getSaoNode("S21"), attacker, target, 16);
    assert.equal(c1.crit, true);
    const sneak = conditionalPow(getSaoNode("H21"), attacker, target, 16);
    assert.equal(sneak.pow, 32); // x2 hidden
});

test("Assassinate executes under 30% HP threshold with crit", () => {
    const attacker = { statuses: [] };
    const weak = mkFoe({ hp: 18, maxHp: 90 }); // 20% < 30%
    const c = conditionalPow(getSaoNode("H41"), attacker, weak, 44);
    assert.equal(c.crit, true);
    assert.ok(c.notes.some(n => /execute/.test(n)));
});

test("Savage Fulcrum gains +6 vs Large foes", () => {
    const large = mkFoe({ name: "Giant Bull Boar", sizeClass: "Large" });
    const c = conditionalPow(getSaoNode("S22"), {}, large, 20);
    assert.equal(c.pow, 26);
});

// ===================== ACTION PARSER EDGE CASES =====================

test("parser handles party defend, guard, potion, strike phrasing", () => {
    assert.equal(parseSaoAction("Guard against Sentinel B.").kind, "guard");
    assert.equal(parseSaoAction("Use a health potion.").kind, "potion");
    assert.equal(parseSaoAction("Have my party defend the entrance.").kind, "party_defend");
    assert.equal(parseSaoAction("Strike at the kobold").kind, "strike");
    assert.equal(parseSaoAction("What a lovely day").kind, "dialogue");
});

// 2.1.8: natural RP phrasings with a subject prefix must parse as strikes,
// and ordinary non-combat roleplay must stay dialogue (no round consumed).
test("parser accepts natural first-person attack phrasings", () => {
    assert.equal(parseSaoAction("I attack the kobold with my sword").kind, "strike");
    assert.equal(parseSaoAction("I swing my sword at the kobold").kind, "strike");
    assert.equal(parseSaoAction("I'll attack the sentinel now").kind, "strike");
    assert.equal(parseSaoAction("I charge toward the goblins").kind, "strike");
    assert.equal(parseSaoAction("I slash at the Ruin Kobold Sentinel A.").kind, "strike");
    assert.equal(parseSaoAction("I attack the kobold with my sword").target, "kobold");
    assert.equal(parseSaoAction("I swing my sword at the kobold").target, "kobold");
    assert.equal(parseSaoAction("I'll attack the sentinel now").target, "sentinel");
    assert.equal(parseSaoAction("I stab my dagger at the goblin").target, "goblin");
});

// ===================== v2.1.9 ATTACK ROLL LAYER =====================

test("crit chance is 10% for player attacks over 10k seeded rolls", () => {
    let seed = 42;
    const rng = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };

    let crits = 0;
    for (let i = 0; i < 10000; i++) if (rollAttackTier(rng, "player").crit) crits++;
    const pct = crits / 10000;
    assert.ok(pct > 0.09 && pct < 0.11, `crit rate ${pct} outside 9-11%`);
});

test("enemy attacks crit at 5%, miss at 15%, glance 6% window", () => {
    let seed = 7;
    const rng = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };

    let crits = 0, misses = 0, glances = 0;
    for (let i = 0; i < 10000; i++) {
        const r = rollAttackTier(rng, "enemy");
        if (r.crit) crits++;
        if (!r.hit) misses++;
        if (r.glance) glances++;
    }
    assert.ok(crits / 10000 > 0.04 && crits / 10000 < 0.06, "crit ~5%");
    assert.ok(misses / 10000 > 0.13 && misses / 10000 < 0.17, "miss ~15%");
    assert.ok(glances / 10000 > 0.04 && glances / 10000 < 0.08, "glance ~6%");
});

test("a glancing blow deals half damage (floor applies)", () => {
    const foe = { armor: 1 };
    const d = computeDamage(16, foe, { glance: true });
    assert.equal(d.dealt, Math.max(1, Math.round(16 * 0.5) - 1));
});

test("a crit doubles Pow before armor", () => {
    const foe = { armor: 1 };
    const d = computeDamage(16, foe, { crit: true });
    assert.equal(d.dealt, 31);
});

test("shared-HP group of N attacks N times per round", () => {
    const state = {
        player: { id: "p", name: "P", hp: 100, maxHp: 100, weaponPow: 16, statuses: [] },
        party: [],
        foes: [{ id: "f", name: "Group", hp: 40, maxHp: 40, armor: 1, dmg: 10, groupCount: 3, statuses: [] }],
        saoCampaign: {},
    };
    // deterministic rng: always hit, never crit/glance (roll > all thresholds)
    const r = resolveQuickRound(state, "Attack the group", { rng: () => 0.99 });
    const enemyAttacks = r.events.filter(e => e.action === "enemy").length;
    assert.equal(enemyAttacks, 3);
    assert.ok(r.events.filter(e => e.action === "enemy").every(e => e.actor.includes("#")));
});

test("card text attributes enemy attacks to the enemy with target", () => {
    const state = {
        player: { id: "p", name: "P", hp: 100, maxHp: 100, weaponPow: 16, statuses: [] },
        party: [],
        foes: [{ id: "f", name: "Group", hp: 40, maxHp: 40, armor: 1, dmg: 10, groupCount: 2, statuses: [] }],
        saoCampaign: {},
    };
    const r = resolveQuickRound(state, "Attack the group", { rng: () => 0.5 });
    const g = r.cards.groups[0];
    assert.ok(g.move.includes("Enemy attacks: 2"), g.move);
    const enemyChip = g.effects[0].items.find(it => it.who.includes("#"));
    assert.ok(enemyChip.text.includes("damage → P"), enemyChip.text);
});


// ===================== v2.2.0 SEPARATE FOES =====================

test("two individually named foes keep independent HP and both retaliate", () => {
    const state = {
        player: { id: "p", name: "P", hp: 100, maxHp: 100, weaponPow: 16, statuses: [] },
        party: [],
        foes: [
            { id: "f1", name: "Sentinels A", hp: 20, maxHp: 20, armor: 1, dmg: 10, statuses: [] },
            { id: "f2", name: "Sentinels B", hp: 20, maxHp: 20, armor: 1, dmg: 10, statuses: [] },
        ],
        saoCampaign: {},
    };
    const r = resolveQuickRound(state, "Attack Sentinels A", { rng: () => 0.5 });
    const hitA = r.events.find(e => e.targetId === "f1");
    assert.ok(hitA, "the named target took the hit");
    assert.equal(hitA.damage, 15);
    const hitB = r.events.find(e => e.targetId === "f2");
    assert.equal(hitB, undefined, "the other foe is untouched by the player's strike");
    const enemyAttacks = r.events.filter(e => e.action === "enemy");
    assert.equal(enemyAttacks.length, 2, "each live foe acts once");
    assert.ok(state.foes[0].hp < 20, "A's pool dropped");
    assert.equal(state.foes[1].hp, 20, "B's pool is untouched");
    assert.ok(enemyAttacks.some(e => e.actor === "Sentinels A") && enemyAttacks.some(e => e.actor === "Sentinels B"), "attacks attributed to each foe by name");
});

test("targeting by full name, short name, or letter suffix picks the individual", () => {
    const state = {
        player: { id: "p", name: "P", hp: 100, maxHp: 100, weaponPow: 16, statuses: [] },
        party: [],
        foes: [
            { id: "f1", name: "Ruin Kobold Sentinels A", hp: 20, maxHp: 20, armor: 1, dmg: 10, statuses: [] },
            { id: "f2", name: "Ruin Kobold Sentinels B", hp: 20, maxHp: 20, armor: 1, dmg: 10, statuses: [] },
        ],
        saoCampaign: {},
    };
    for (const t of ["Ruin Kobold Sentinels B", "Sentinels B", "sentinel b", "B"]) {
        const st2 = { ...state, foes: state.foes.map(f => ({ ...f })) };
        const r = resolveQuickRound(st2, `I attack ${t}`, { rng: () => 0.5 });
        const hit = r.events.find(e => e.action === "strike");
        assert.ok(hit && hit.targetId === "f2", `targeting "${t}" must hit foe B`);
        assert.equal(hit.damage, 15);
    }
});

test("parser keeps ordinary roleplay as dialogue (never consumes a round)", () => {
    assert.equal(parseSaoAction("I greet the shopkeeper warmly").kind, "dialogue");
    assert.equal(parseSaoAction("I head to the market to buy a new sword").kind, "dialogue");
    assert.equal(parseSaoAction("I say hello to the blacksmith").kind, "dialogue");
    assert.equal(parseSaoAction("We should rest here for the night").kind, "dialogue");
});
