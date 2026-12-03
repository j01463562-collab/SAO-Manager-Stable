// Persistence + rollback semantics for the SAO Quick Battle journal and the
// shared campaign state — the Part IX / Part XII state tests. Pure data-shape
// tests replicating what SillyTavern's chat metadata does (the store layer
// itself is covered by chatStorageUtils.test.js for the namespace rules).

import test from "node:test";
import assert from "node:assert/strict";
import { migrateChatMetadataBucket, cloneChatValue } from "../chatStorageUtils.js";
import { ensureJournal, beginEncounter, commitRound, completeEncounter, pendingNarration, markNarrated } from "./saoQuickBattleJournal.js";
import { resolveQuickRound } from "./saoQuickBattleDriver.js";

function mkPlayer(nodes = { S21: 2 }) {
    return {
        id: "p1", name: "Kirito", hp: 120, maxHp: 120, mp: 30, maxMp: 30, level: 8, armor: 2,
        weaponPow: 22, skillTree: { nodes: Object.entries(nodes).map(([id, rank]) => ({ id, rank })) },
        cooldowns: {}, statuses: [], inventory: [{ name: "Potion", qty: 1 }],
    };
}
function mkFoe(over = {}) {
    return { id: "f1", name: "Ruin Kobold Sentinel A", hp: 90, maxHp: 90, armor: 2, level: 8, dmg: 12, kit: [], statuses: [], ...over };
}
function mkState(over = {}) {
    return { player: mkPlayer(), party: [], foes: [mkFoe()], saoCampaign: {}, ...over };
}
const R = () => 0.5;

// --- chat reload simulation: serialize -> deserialize -> run ---

test("journal survives a chat reload (JSON round-trip)", () => {
    const st = mkState();
    resolveQuickRound(st, "Use Sonic Leap against Ruin Kobold Sentinel A.", { rng: R });
    const saved = JSON.parse(JSON.stringify(st.saoCampaign)); // what chat metadata persists
    // reload: a fresh state reads the saved journal
    const st2 = mkState({ saoCampaign: saved });
    const j = ensureJournal(st2.saoCampaign);
    assert.equal(j.length, 1);
    assert.equal(j[0].rounds, 1);
    assert.equal(j[0].events.length > 0, true);
    assert.equal(j[0].events[0].narrated, false);
    // a new round continues the SAME encounter — no duplicate execution
    const r2 = resolveQuickRound(st2, "Attack the sentinel.", { rng: R });
    assert.equal(r2.ok, true);
    assert.equal(j[0].rounds, 2);
});

test("cooldowns and HP survive reload; the skill is correctly on cooldown after", () => {
    const st = mkState();
    resolveQuickRound(st, "Use Sonic Leap against Ruin Kobold Sentinel A.", { rng: R });
    const saved = JSON.parse(JSON.stringify({ player: st.player }));
    const st2 = mkState({ player: saved.player });
    const r2 = resolveQuickRound(st2, "Use Sonic Leap against Ruin Kobold Sentinel A.", { rng: R });
    assert.equal(r2.reason, "cooldown"); // never re-executes after reload
});

test("narration markers survive reload; narrated events never re-inject", () => {
    const st = mkState();
    resolveQuickRound(st, "Use Sonic Leap against Ruin Kobold Sentinel A.", { rng: R });
    const j = ensureJournal(st.saoCampaign);
    markNarrated(j);
    const saved = JSON.parse(JSON.stringify(st.saoCampaign));
    const j2 = ensureJournal(saved);
    assert.equal(pendingNarration(j2).length, 0);
    assert.equal(j2[0].narrationStatus, "narrated");
    assert.equal(j2[0].events.every(e => e.narrated), true);
});

// --- namespace isolation (game_manager_sao vs generic game_manager) ---

test("SAO chat metadata bucket never overwrites the generic bucket", () => {
    const metadata = {
        game_manager: { data: { characters: [{ name: "GenericHero" }] } },
    };
    const before = JSON.stringify(metadata.game_manager);
    const migrated = migrateChatMetadataBucket(metadata, "game_manager_sao", ["game_manager"]);
    assert.ok(migrated);
    assert.equal(metadata.game_manager_sao.data.characters[0].name, "GenericHero"); // migrated copy
    assert.equal(JSON.stringify(metadata.game_manager), before); // original untouched
    // writing SAO state into its own bucket leaves the generic one alone
    metadata.game_manager_sao.data.saoCampaign = { quickBattleJournal: [{ encounterId: "enc_x" }] };
    assert.equal(JSON.stringify(metadata.game_manager), before);
});

test("two different SAO chats keep separate journals (no cross-talk)", () => {
    const stA = mkState();
    const stB = mkState();
    resolveQuickRound(stA, "Use Sonic Leap against Ruin Kobold Sentinel A.", { rng: R });
    assert.equal(ensureJournal(stB.saoCampaign).length, 0); // chat B untouched
    assert.equal(ensureJournal(stA.saoCampaign).length, 1);
});

// --- swipe / regeneration semantics ---

test("swipe rollback baseline drops the un-narrated quick round (snapshot shape)", () => {
    // The pre-round snapshot in SillyTavern stores a structuredClone of the
    // whole data object. Rollback = replace state with the clone. Here: the
    // journal existed empty before the round; restoring the clone must yield
    // an empty journal again — the round never happened.
    const st = mkState();
    st.saoCampaign.quickBattleJournal = [];
    const baseline = cloneChatValue(st.saoCampaign); // pre-round snapshot
    resolveQuickRound(st, "Use Sonic Leap against Ruin Kobold Sentinel A.", { rng: R });
    assert.equal(ensureJournal(st.saoCampaign).length, 1);
    // rollback: swap in the snapshot's journal
    const rolledBack = cloneChatValue(baseline);
    assert.equal(ensureJournal(rolledBack).length, 0);
    // the round is genuinely gone: the skill is available again
    const st2 = mkState({ saoCampaign: rolledBack });
    const r = resolveQuickRound(st2, "Use Sonic Leap against Ruin Kobold Sentinel A.", { rng: R });
    assert.equal(r.ok, true);
});

test("regeneration never duplicates a committed action (idempotent commit)", () => {
    const st = mkState();
    const r = resolveQuickRound(st, "Use Sonic Leap against Ruin Kobold Sentinel A.", { rng: R });
    const enc = ensureJournal(st.saoCampaign)[0];
    // a naive replay of the same round number (what a double-fire would do):
    const dup = commitRound(enc, r.round, r.events.map(e => ({ ...e })));
    assert.equal(dup.ok, false);
    assert.equal(dup.reason, "duplicate_round");
    assert.equal(enc.events.filter(e => e.round === 1).length, 4); // exactly the 4 events of round 1 — the duplicate was rejected
});

test("defeat and victory rewards commit exactly once", () => {
    const st = mkState();
    st.foes = [mkFoe({ hp: 1, level: 8, xpReward: 150 })];
    const r = resolveQuickRound(st, "Use Sonic Leap against Ruin Kobold Sentinel A.", { rng: R });
    const enc = ensureJournal(st.saoCampaign)[0];
    assert.equal(enc.summary.xpGained, 150);
    // a second resolution attempt on the same (now complete) encounter:
    // no foes remain live, so the driver refuses a new round — no double XP.
    const again = resolveQuickRound(st, "Use Sonic Leap against Ruin Kobold Sentinel A.", { rng: R });
    assert.equal(again.ok, false);
    assert.equal(enc.summary.xpGained, 150);
});

test("encounter history is append-only across multiple encounters", () => {
    const st = mkState();
    st.foes = [mkFoe({ hp: 1 })];
    resolveQuickRound(st, "Use Sonic Leap against Ruin Kobold Sentinel A.", { rng: R }); // enc 1 complete
    st.foes = [mkFoe({ id: "f2", name: "Dire Wolf" })];
    resolveQuickRound(st, "Attack the Dire Wolf.", { rng: R }); // enc 2 active
    const j = ensureJournal(st.saoCampaign);
    assert.equal(j.length, 2);
    assert.equal(j[0].status, "complete");
    assert.equal(j[1].status, "active");
    // narrate only pending; encounter 1's history stays reviewable
    const ids = markNarrated(j, { encounterIds: [j[0].encounterId] });
    assert.deepEqual(ids, [j[0].encounterId]);
    assert.equal(j[1].narrationStatus, "pending");
});
