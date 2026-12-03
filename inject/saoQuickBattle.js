// SAO Quick Battle — the SAO-mode lightning-bolt flow. Completely separate
// from the generic contest Quick Battle (inject/quickBattle.js): SAO mode
// keeps feature_combat OFF (the card owns narrated combat) while this module
// resolves quick rounds with the dedicated SAO engine (core/saoCombat/).
//
// FLOW (mirrors the generic flow's message rhythm so swipes/rollbacks work):
//   1. The user sends a combat action with the SAO bolt ON.
//   2. MESSAGE_SENT captures the action text.
//   3. GENERATION_AFTER_COMMANDS resolves the round BEFORE the story call and
//      marks the turn intercepted; the interceptor cancels the story call.
//   4. postQuickReply writes a character message holding the round cards
//      (gm_sao_quick metadata) and the committed journal.
//   5. The story LLM is never called for a quick round — deterministic math
//      only (Part XI: zero LLM calls per quick round).
//
// DELAYED NARRATION: with the bolt OFF again (or via the Narrate Completed
// Battle button), the pending journal injects as
// [SAO QUICK BATTLE HISTORY — ALREADY RESOLVED] and the normal story
// generation narrates it; postTurn then marks those events narrated.

import { getContext } from "../../../../extensions.js";
import { getStEventTypes } from "../core/stCompat.js";
import * as __stScript from "../../../../../script.js";
// Hardened: saveChatConditional is missing on some SillyTavern builds; a
// failed named import here would kill the entire SAO Quick Battle module
// (the bolt would toggle but never intercept). Resolve it lazily instead.
const saveChatConditional = __stScript.saveChatConditional
    ?? (async () => { /* best-effort no-op fallback */ });
import { getMessageTimeStamp } from "../../../../RossAscends-mods.js";
import { gmSettings, getQuickBattle, setQuickBattle, getChatMode } from "../core/features.js";
import { stateManager, playerLabel } from "../core/stateManager.js";
import { logDebug, gmNotify } from "../core/debug.js";
import { captureSnapshot } from "../core/snapshots.js";
import { registerAttachmentRestorer } from "../util/messageDom.js";
import { resolveQuickRound } from "../core/saoCombat/saoQuickBattleDriver.js";
import { progression } from "../core/progression.js";
import { readSaoQuickRuntime, writeSaoQuickRuntime } from "../core/saoCombat/saoQuickRuntime.js";
import { roundCardsFor, buildNarrationBlock, pendingNarration, markNarrated, ensureJournal } from "../core/saoCombat/saoQuickBattleJournal.js";
import { queueSaoQuickNarration, drainSaoQuickHistory } from "../core/saoCombat/saoCombatNarration.js";
import { roundCardsEl } from "../ui/roundCard.js";
import { combatantHp } from "../core/saoCombat/saoCombatMath.js";

// SAO quick battle is on when: the extension is enabled, the chat runs the
// SAO Living World mode, the feature flag is on, and the chat's bolt is on.
// feature_combat stays OFF for generic contest — this is a separate engine.
export function saoQuickBattleOn() {
    const s = gmSettings();
    return !!(s.enabled && s.feature_sao_quick_battle && getChatMode() === "sao_living_world" && getQuickBattle());
}

// The pending SAO quick action captured on MESSAGE_SENT; consumed by the
// interceptor once. Never survives a turn.
let _pendingSao = null;

// ---------- GM sheet <-> combat state bridging ----------

// The SAO player sheet (created by saoV73Parser on the first HUD) mapped to
// the pure driver's combatant shape. HP/MP live as resources on the sheet.
function sheetResource(sheet, re) {
    return (sheet?.resources || []).find(r => re.test(String(r.name || "")));
}

function playerLevel(sheet) {
    return Math.max(1, Math.trunc(Number(sheet?.progression?.level) || 1));
}

function buildCombatState(data) {
    const chars = data.characters || [];
    const campaign = data.saoCampaign || {};
    const identityName = String(campaign.identity?.name || playerLabel() || "Player").toLowerCase();
    let player = chars.find(c => String(c.name || "").toLowerCase() === identityName) || chars.find(c => c.saoPlayerInitialized) || chars[0];
    if (!player) return null;

    const hpRes = sheetResource(player, /^(hp|health)/i);
    const mpRes = sheetResource(player, /^(mp|mana)/i);
    const combatant = {
        id: player.id, name: player.name,
        hp: Number(hpRes?.value ?? 100), maxHp: Number(hpRes?.max ?? 100),
        mp: Number(mpRes?.value ?? 10), maxMp: Number(mpRes?.max ?? 10),
        level: playerLevel(player), armor: 2, // player armor: HUD never tracks it; card armor column is for foes.
        weapon: { name: kitWeaponName(player), pow: kitWeaponPow(player) },
        weaponPow: kitWeaponPow(player),
        skillTree: player.skillTree || { nodes: [] },
        cooldowns: liveCooldowns(player),
        statuses: readSaoQuickRuntime(player).statuses,
        inventory: (player.inventory || []).filter(i => Number(i.qty ?? 1) > 0),
        tookDamage: Number(hpRes?.value ?? 100) < Number(hpRes?.max ?? 100),
    };

    // Party allies from the campaign's active party line with their own sheets.
    const party = (campaign.activeParty || []).map(member => {
        const sheet = chars.find(c => String(c.name || "").toLowerCase() === String(member.name || "").toLowerCase());
        const r = sheet ? sheetResource(sheet, /^(hp|health)/i) : null;
        return sheet ? {
            id: sheet.id, name: sheet.name,
            hp: Number(r?.value ?? 100), maxHp: Number(r?.max ?? 100),
            armor: 2, weapon: { name: member.weapon || "weapon", pow: 16 },
            weaponPow: 16, statuses: readSaoQuickRuntime(sheet).statuses,
        } : null;
    }).filter(Boolean);

    // Enemies: saoActive sheets are the live foes; the HUD's Foes line holds
    // current HP. Armor/dmg/kit come from the sheet's synced [STAT] traits
    // when present, else the card's monster-tier defaults for its level.
    const foes = (data.enemies || []).filter(e => e.saoActive !== false).map(e => {
        const hp = sheetResource(e, /^(hp|health)/i);
        const lvl = Math.max(1, Math.trunc(Number(e.progression?.level) || combatant.level || 1));
        const statTraits = traitsToStats(e);
        return {
            id: e.id, name: e.name,
            hp: Number(hp?.value ?? statTraits.hp ?? 60), maxHp: Number(hp?.max ?? statTraits.hp ?? 60),
            level: lvl,
            armor: statTraits.armor ?? tierArmor(lvl),
            dmg: statTraits.dmg ?? tierDmg(lvl),
            dmgMin: statTraits.dmgMin, dmgMax: statTraits.dmgMax,
            kit: statTraits.kit || [],
            sizeClass: statTraits.sizeClass,
            xpReward: statTraits.xp,
            drops: Array.isArray(e.drops) ? e.drops : (statTraits.drops || []),
            // v2.2.0: foes are never merged anymore; legacy merged sheets
            // from old chats still carry saoGroupCount and act per member.
            shared: !!e.saoSharedHp,
            groupCount: Math.max(1, Math.trunc(Number(e.saoGroupCount ?? e.groupCount) || 1)),
            statuses: readSaoQuickRuntime(e).statuses,
            telegraph: readSaoQuickRuntime(e).telegraph,
            defeatRecorded: !!e.saoDefeated || readSaoQuickRuntime(e).defeatRecorded,
            _sheet: e,
        };
    });

    return { player: combatant, party, foes, saoCampaign: campaign, _gmData: data, _gmPlayerSheet: player };
}

// [STAT]-style traits synced by the parser onto enemy sheets become the
// combat engine's numbers. Accepts "Armor 2", "DMG 24-30", "XP 120".
function traitsToStats(enemy) {
    const out = {};
    for (const t of enemy?.traits || []) {
        const name = String(t?.name || "").toLowerCase();
        const value = String(t?.value ?? "");
        if (name === "armor") out.armor = Math.trunc(Number(value) || 0);
        else if (name === "dmg" || name === "damage") {
            const range = /(\d+)\s*-\s*(\d+)/.exec(value);
            if (range) { out.dmgMin = Number(range[1]); out.dmgMax = Number(range[2]); out.dmg = Math.round((Number(range[1]) + Number(range[2])) / 2); }
            else out.dmg = Math.trunc(Number(value) || 8);
        }
        else if (name === "xp") out.xp = Math.trunc(Number(value) || 0);
        else if (name === "size" || name === "size class") out.sizeClass = value;
        else if (name === "kit" || name === "moves") out.kit = parseKitLine(value);
        else if (name === "hp" && !out.hp) out.hp = Math.trunc(Number(value) || 0);
        else if (name === "drop" || name === "drops" || name === "loot") out.drops = parseDropLine(value);
    }
    return out;
}

function parseKitLine(value) {
    // "Nodachi sweep Pow 40 · Leap slam Pow 52" → [{name, pow}]
    return String(value || "").split(/[·,;]|\band\b/i).map(part => {
        const m = /^(.+?)\s+Pow\s*(\d+)$/i.exec(part.trim());
        if (!m) return null;
        return { name: m[1].trim(), pow: Number(m[2]) };
    }).filter(Boolean);
}

function parseDropLine(value) {
    // Only explicitly listed enemy-sheet rewards are granted. No random or
    // lore-inferred loot is invented by the quick engine.
    return String(value || "").split(/[·,;]+/).map(part => {
        const clean = part.trim();
        if (!clean) return null;
        const qty = /\s*[×x]\s*(\d+)\s*$/i.exec(clean);
        const name = qty ? clean.slice(0, qty.index).trim() : clean;
        return name ? { name, qty: qty ? Math.max(1, Number(qty[1])) : 1 } : null;
    }).filter(Boolean);
}

// Card monster-tier defaults (v5 engine table) when no [STAT] override.
function tierArmor(lv) {
    if (lv <= 9) return 1;
    if (lv <= 19) return 2;
    if (lv <= 39) return 3;
    if (lv <= 54) return 4;
    return 5;
}
function tierDmg(lv) {
    const table = [[1, 4, 8, 12], [5, 9, 24, 30], [10, 14, 34, 42], [15, 19, 44, 52], [20, 29, 62, 76], [30, 39, 82, 98], [40, 54, 110, 132], [55, 74, 150, 180], [75, 100, 200, 240]];
    const row = table.find(r => lv >= r[0] && lv <= r[1]) || table[table.length - 1];
    return Math.round((row[2] + row[3]) / 2);
}

function kitWeaponName(player) {
    const kitTrait = (player?.traits || []).find(t => /loadout|weapon/i.test(String(t?.name || "")));
    return kitTrait?.value || "Starter one-handed sword";
}
function kitWeaponPow(player) {
    // Weapon tier Pow 10+6t; a named "tier" trait wins, else tier 1 (16).
    const tierTrait = (player?.traits || []).find(t => /tier/i.test(String(t?.name || "")));
    const t = Math.trunc(Number(tierTrait?.value) || 1);
    return 10 + 6 * Math.max(0, Math.min(6, t));
}

function liveCooldowns(player) {
    const out = {};
    for (const s of player?.skills || []) {
        if (Number(s.cooldown_left) > 0) {
            const node = skillByName(s.name);
            if (node) out[node.id] = Math.trunc(Number(s.cooldown_left));
        }
    }
    return out;
}
import { SAO_NODES } from "../core/saoSkillCatalog.js";
function skillByName(name) {
    const n = String(name || "").toLowerCase();
    return SAO_NODES.find(x => String(x.name).toLowerCase() === n) || null;
}

// Writes the resolved combatant values back onto GM sheets (the shared
// campaign state — Part VIII: both modes write the same store once).
function syncBack(combatState, data, result = null) {
    const { player, _gmPlayerSheet: sheet } = combatState;
    const hpRes = sheetResource(sheet, /^(hp|health)/i);
    const mpRes = sheetResource(sheet, /^(mp|mana)/i);
    if (hpRes) { hpRes.value = Math.max(0, player.hp); if (player.maxHp && Number(hpRes.max) < player.maxHp) hpRes.max = player.maxHp; }
    if (mpRes) mpRes.value = Math.max(0, player.mp);
    writeSaoQuickRuntime(sheet, player);

    // Cooldowns are part of the same JavaScript-owned runtime transaction.
    for (const s of sheet?.skills || []) {
        const node = skillByName(s.name);
        if (node) s.cooldown_left = Math.max(0, Math.trunc(Number(player.cooldowns?.[node.id]) || 0));
    }

    // Foe HP, defeated/active state, transient statuses and next-round
    // telegraphs all persist. A defeated foe is removed from the active quick
    // battle roster so its XP can never be counted again on a later round.
    for (const f of combatState.foes) {
        const enemySheet = f._sheet;
        if (!enemySheet) continue;
        const resource = sheetResource(enemySheet, /^(hp|health)/i);
        if (resource) resource.value = Math.max(0, f.hp);
        const defeated = f.hp <= 0;
        enemySheet.saoDefeated = defeated;
        if (defeated) enemySheet.saoActive = false;
        writeSaoQuickRuntime(enemySheet, f, { includeTelegraph: true });
    }

    // Party ally HP/status state is stored on their own sheet records.
    for (const ally of combatState.party) {
        const allySheet = (data.characters || []).find(c => c.id === ally.id);
        const resource = allySheet ? sheetResource(allySheet, /^(hp|health)/i) : null;
        if (resource) resource.value = Math.max(0, ally.hp);
        if (allySheet) writeSaoQuickRuntime(allySheet, ally);
    }

    // SAO XP and level growth are applied by the manager's deterministic
    // progression code at victory time, never delegated to the story model.
    const xp = Math.max(0, Math.trunc(Number(result?.outcome?.xp) || 0));
    if (xp > 0 && sheet?.id) {
        const award = progression.grantExp(sheet.id, xp);
        const track = progression.trackOf(sheet);
        result.outcome.xpApplied = !!award.applied;
        result.outcome.levelsGained = Math.max(0, Math.trunc(Number(award.levels) || 0));
        result.outcome.newLevel = track.level;
        const journal = ensureJournal(data.saoCampaign);
        const encounter = journal.find(entry => entry.encounterId === result.encounterId);
        if (encounter?.summary) {
            encounter.summary.xpApplied = !!award.applied;
            encounter.summary.levelsGained = result.outcome.levelsGained;
            encounter.summary.newLevel = track.level;
        }
        // The same quick-state object is now levelled for any following code
        // in this turn; the next round will rebuild from the updated sheet.
        player.level = track.level;
    }
    const drops = Array.isArray(result?.outcome?.drops) ? result.outcome.drops : [];
    let appliedDropCount = 0;
    for (const drop of drops) {
        const name = typeof drop === "string" ? drop.trim() : String(drop?.name || "").trim();
        const qty = typeof drop === "string" ? 1 : Math.max(1, Math.trunc(Number(drop?.qty) || 1));
        if (!name) continue;
        if (stateManager.addItem(sheet.id, { name, qty, description: String(drop?.description || "") })) appliedDropCount += qty;
    }
    if (result?.outcome) result.outcome.dropsApplied = appliedDropCount;
}

// ---------- the round flow ----------

export function markSaoQuickAction(userMsgId, actionText) {
    if (!saoQuickBattleOn()) return;
    _pendingSao = { userMsgId: Number(userMsgId), actionText: String(actionText || "") };
}

// Called inside GENERATION_AFTER_COMMANDS (before the story call): resolve
// the round deterministically. Returns true when the turn is intercepted.
export async function handleSaoQuickPreTurn() {
    if (!_pendingSao) return false;
    const data = stateManager.getData();
    const combatState = buildCombatState(data);
    if (!combatState || !combatState.foes.length) {
        logDebug("saoQuickBattle: no player sheet or no live foes — standing aside");
        _pendingSao = null;
        return false;
    }
    lastCombatState = combatState;
    // Snapshot BEFORE the round: swipe/delete of the quick reply rolls back
    // to the pre-round state and drops the un-narrated journal events.
    captureSnapshot(_pendingSao.userMsgId);
    const result = resolveQuickRound(combatState, _pendingSao.actionText, {});
    if (result.ok) {
        // Sync the resolved values onto the shared GM sheets immediately so
        // the journal, the sheets and any later HUD readout agree (Part VIII:
        // quick battle updates the same campaign state exactly once).
        syncBack(combatState, data, result);
        stateManager.persist();
    }
    _pendingSao = { ..._pendingSao, result };
    return true;
}

// BOLT-OFF TURN (Part VI.3): when the user switches the bolt OFF, the pending
// journal rides the NEXT normal generation alongside their new message.
// Called from handlePreTurn's path for fresh player actions in SAO chats.
export function queueSaoHistoryForNarration() {
    if (!gmSettings().feature_sao_quick_battle) return false;
    const block = saoPendingNarration();
    if (!block) return false;
    queueSaoQuickNarration(block);
    return true;
}

// The interceptor's SAO branch: only a fresh send with a resolved round.
// SillyTavern's Generate() fires GENERATION_AFTER_COMMANDS BEFORE the user
// message is added (MESSAGE_SENT) — so handleSaoQuickPreTurn often finds
// _pendingSao still null and the round is not resolved by the time this
// interceptor runs. The interceptor therefore resolves the round itself
// when it finds a pending action without a result (the user message is
// already in the chat here). This is what makes bolt-ON turns resolve
// fully in JavaScript with zero LLM calls.
export async function saoQuickInterceptor(_chat, _contextSize, abort, type) {
    const pending = _pendingSao;
    _pendingSao = null;
    if (!pending || (type && type !== "normal")) return false;
    const chat = getContext()?.chat || [];
    const msg = chat[pending.userMsgId];
    if (pending.userMsgId !== chat.length - 1 || !msg?.is_user) return false;
    let result = pending.result;
    if (!result) {
        // Pre-turn stood aside (normal-send event order on current ST).
        // Resolve the round NOW, before deciding whether to abort.
        result = await resolvePendingRoundNow(pending);
    }
    if (!result) return false; // no player sheet / no live foes: stand aside
    if (!result.ok) {
        // A rejected action does NOT consume a round: let the story generate
        // normally so the model can respond to the player's attempt in prose.
        gmNotify(`Quick Battle: ${result.error}`, "info");
        logDebug(`saoQuickBattle rejected (${result.reason}): ${result.error}`);
        return false;
    }
    abort(true);
    setTimeout(() => postSaoQuickReply(pending.userMsgId, result).catch(e => console.error("[SAO Game Manager] quick reply failed:", e)), 0);
    return true;
}

// Late resolution path used by saoQuickInterceptor when the pre-turn hook
// could not run (ST adds the user message after GENERATION_AFTER_COMMANDS).
async function resolvePendingRoundNow(pending) {
    try {
        const data = stateManager.getData();
        const combatState = buildCombatState(data);
        if (!combatState || !combatState.foes.length) {
            logDebug("saoQuickBattle interceptor: no player sheet or no live foes — standing aside");
            return null;
        }
        lastCombatState = combatState;
        captureSnapshot(pending.userMsgId);
        const result = resolveQuickRound(combatState, pending.actionText, {});
        if (result.ok) {
            syncBack(combatState, data, result);
            stateManager.persist();
        }
        return result;
    } catch (e) {
        console.error("[SAO Game Manager] late round resolution failed:", e);
        return null;
    }
}

async function postSaoQuickReply(userMsgId, result) {
    const st = getContext();
    const chat = st.chat;
    const data = stateManager.getData();
    stateManager.persist();
    stateManager.emitChange("sao_quick_round");

    const encounter = activeEncounterOf(data);
    const cards = encounter ? roundCardsFor(ensureJournal(data.saoCampaign), encounter) : [];
    const text = saoQuickReplyText(result, cards);
    const extra = { api: "manual", model: "SAO quick battle", gen_id: Date.now() };
    const message = {
        name: st.name2 || "Game Master",
        is_user: false, is_system: false,
        send_date: getMessageTimeStamp(),
        mes: text,
        extra: { ...extra },
        swipe_id: 0, swipes: [text],
        swipe_info: [{ send_date: getMessageTimeStamp(), gen_started: null, gen_finished: null, extra: { ...extra } }],
        gm_sao_quick: { swipe: 0, round: result.round, encounterId: result.encounterId, narrated: false },
    };
    chat.push(message);
    const id = chat.length - 1;
    const eventTypes = getStEventTypes(st);
    captureSwipeStateFor(id, 0);
    if (eventTypes?.MESSAGE_RECEIVED) await st.eventSource.emit(eventTypes.MESSAGE_RECEIVED, id, "extension");
    try { st.addOneMessage(message); } catch (e) { /* host may not expose addOneMessage; message is already in the chat */ }
    if (eventTypes?.CHARACTER_MESSAGE_RENDERED) await st.eventSource.emit(eventTypes.CHARACTER_MESSAGE_RENDERED, id, "extension");
    await saveChatConditional();
    logDebug(`saoQuickBattle: round ${result.round} posted as message ${id}`);
}

let lastCombatState = null;
function activeEncounterOf(data) {
    if (!data?.saoCampaign) data.saoCampaign = {}; // defensive: round before any HUD sync
    const j = ensureJournal(data.saoCampaign);
    return j[j.length - 1] || null;
}

import { captureSwipeState } from "../core/snapshots.js";
function captureSwipeStateFor(id, swipe) {
    try { captureSwipeState(id, swipe); } catch (e) { logDebug(`saoQuickBattle: swipe state capture skipped (${e.message})`); }
}

// Plain-text fallback the story model reads on later narrated turns.
function saoQuickReplyText(result, cards) {
    const lines = [`⚔ SAO QUICK BATTLE — ROUND ${result.round} (resolved mechanically)`];
    for (const g of cards?.groups || []) {
        lines.push(`${g.result} (${g.move}):`);
        for (const fx of g.effects || []) for (const it of fx.items || []) lines.push(`  ${it.who} — ${it.text}`);
    }
    if (result.outcome?.xp) {
        const xpText = result.outcome.xpApplied === false ? `+${result.outcome.xp} XP recorded (progression disabled)` : `+${result.outcome.xp} XP applied`;
        const levelText = result.outcome.levelsGained ? `; reached Lv ${result.outcome.newLevel}` : "";
        const lootText = result.outcome.drops?.length ? `; loot: ${result.outcome.drops.map(drop => typeof drop === "string" ? drop : `${drop.qty || 1}× ${drop.name}`).join(", ")}` : "";
        lines.push(`Victory: ${xpText}${levelText}${lootText}${result.outcome.defeated?.length ? ` — defeated: ${result.outcome.defeated.join(", ")}` : ""}.`);
    }
    if (result.outcome?.defeat) lines.push("Defeat: the party is down.");
    lines.push("(Narrate this history when the bolt is turned off — the actions above are already resolved.)");
    return lines.join("\n");
}

// ---------- delayed narration ----------

// The pending narration block for the next NORMAL generation. Injected by
// inject/macro.js as the high-priority payload (same channel the generic
// engine uses) so the story model receives it once.
export function saoPendingNarration() {
    if (!gmSettings().feature_sao_quick_battle) return "";
    const data = stateManager.getData();
    const j = data?.saoCampaign ? ensureJournal(data.saoCampaign) : null;
    if (!j || !pendingNarration(j).length) return "";
    return buildNarrationBlock(j);
}

// After a normal generation that carried the block, postTurn calls this.
export function markSaoNarrationDone() {
    const data = stateManager.getData();
    const j = data?.saoCampaign ? ensureJournal(data.saoCampaign) : null;
    if (!j) return [];
    return markNarrated(j);
}

// "Narrate Completed Battle" — triggers a normal story generation with the
// journal injected, WITHOUT inserting a fake user message. SillyTavern's
// Generate() flow runs on the last message when asked to continue; the
// verified API path is `st.generate` with type "normal" against the existing
// chat (no user message insertion). Falls back to a guidance note when the
// API is unavailable.
export async function narrateCompletedBattle() {
    const st = getContext();
    const data = stateManager.getData();
    const j = data?.saoCampaign ? ensureJournal(data.saoCampaign) : null;
    if (!j || !pendingNarration(j).length) {
        gmNotify("No completed quick battle is waiting for narration.", "info");
        return false;
    }
    const text = buildNarrationBlock(j);
    // The block rides the standard injection channel: the next generate
    // (triggered below) picks it up through the macro payload.
    queueNarrationForNextGenerate(text);
    try {
        if (typeof st.generate === "function" && st.chat?.length) {
            await st.generate({ trigger: "normal" });
            return true;
        }
    } catch (e) {
        console.error("[SAO Game Manager] narrate trigger failed:", e);
    }
    gmNotify("Narration queued — send any message to narrate the completed battle.", "info");
    return false;
}

// Simple queue the macro drains on the next prompt build (backed by the
// shared core/saoCombat/saoCombatNarration.js queue so consumeHigh sees it).
export function queueNarrationForNextGenerate(text) {
    queueSaoQuickNarration(text);
}
export function drainQueuedNarration() {
    return drainSaoQuickHistory();
}

// ---------- input bar ----------

function renderSaoButton() {
    let btn = document.getElementById("gm_sao_quick_battle");
    const s = gmSettings();
    const saoChat = getChatMode() === "sao_living_world";
    const show = !!(s.enabled && s.feature_sao_quick_battle && saoChat && s.ui_quick_button !== false);
    if (!btn) {
        const send = document.getElementById("send_but");
        if (!send) return;
        btn = document.createElement("div");
        btn.id = "gm_sao_quick_battle";
        btn.className = "fa-solid fa-bolt interactable";
        btn.tabIndex = 0;
        btn.addEventListener("click", () => {
            try {
                const on = !getQuickBattle();
                if (!setQuickBattle(on)) return;
                renderSaoButton();
                gmNotify(on
                    ? "SAO Quick Battle ON: rounds resolve mechanically; turn off to narrate the history."
                    : "SAO Quick Battle OFF: the next message narrates the battle history, then normal combat resumes.", "info");
            } catch (e) {
                console.error("[SAO Game Manager] bolt toggle failed:", e);
            }
        });
        send.before(btn);
    }
    const on = show && getQuickBattle();
    btn.style.display = show ? "" : "none";
    btn.classList.toggle("gm_quick_on", on);
    btn.title = on
        ? "SAO QUICK BATTLE ON — your action resolves with the Cardinal engine (no story reply). Click to switch to Normal Narrated Combat."
        : "Normal Narrated Combat — the story model resolves SAO combat. Click to enable SAO Quick Battle.";
}

export function initSaoQuickBattle() {
    const st = getContext();
    registerAttachmentRestorer((mesEl, msg) => {
        if (!msg?.gm_sao_quick) return;
        renderSaoQuickCards(mesEl, msg);
    });
    const eventTypes = getStEventTypes(st);
    if (eventTypes?.CHAT_CHANGED) st.eventSource.on(eventTypes.CHAT_CHANGED, () => {
        _pendingSao = null;
        renderSaoButton();
        renderSaoTargetButton();
    });
    stateManager.onChange(() => { renderSaoButton(); renderSaoTargetButton(); });
    document.addEventListener("gm:inputbar", () => { renderSaoButton(); renderSaoTargetButton(); });
    renderSaoButton();
    renderSaoTargetButton();
    console.info("[SAO Game Manager] SAO Quick Battle hook initialized (bolt will resolve rounds in JS when armed).");
}

function renderSaoQuickCards(mesEl, msg) {
    const showing = Number(msg.swipe_id ?? 0) === Number(msg.gm_sao_quick?.swipe ?? 0);
    mesEl.classList.toggle("gm_quick_mes", showing);
    const textEl = mesEl.querySelector(".mes_text");
    if (textEl) textEl.style.display = showing ? "none" : "";
    const existing = mesEl.querySelector(".gm_quick_reply");
    if (!showing) { existing?.remove(); return; }
    if (existing) return;
    const id = Number(mesEl.getAttribute("mesid"));
    const st = getContext();
    const data = stateManager.getData();
    const j = data?.saoCampaign ? ensureJournal(data.saoCampaign) : null;
    const enc = j?.find(e => e.encounterId === msg.gm_sao_quick?.encounterId) || j?.[j.length - 1];
    if (!enc) return;
    const box = $("<div>").addClass("gm_quick_reply gm_sao_quick_reply");
    box.append(roundCardsEl(roundCardsFor(j, enc), { icon: "fa-solid fa-bolt" }));
    if (enc.status !== "active") {
        box.append($("<div>").addClass("gm_quick_over").text(
            enc.narrationStatus === "narrated" ? "The fight is over — narrated." : "The fight is over — turn the bolt off to narrate it."));
    }
    $(mesEl.querySelector(".mes_text")).after(box);
}

// Exported for tests of the bridging layer.
export const __internals = { buildCombatState, syncBack, tierArmor, tierDmg, parseKitLine, traitsToStats };

// ---------- TARGET BUTTON (enemy picker by the send bar) ----------
// A crosshair next to the bolt: lists the Game Manager's live enemies
// (the same sheets the quick-battle engine fights). Clicking a foe
// completes the pending command in the send bar — if the bar holds a
// skill command ("Use Sonic Leap [S21] — ") it appends the target;
// if it's empty it writes "Strike against <foe>"; if it already ends
// with a target clause, the new target replaces it.
function liveEnemyList() {
    const d = stateManager.getData();
    return (d.enemies || [])
        .filter(e => e.saoActive !== false && combatantHp(e) > 0)
        .map(e => ({ id: e.id, name: String(e.name || "Unnamed").trim() }));
}

function renderSaoTargetButton() {
    let btn = document.getElementById("gm_sao_target_pick");
    const s = gmSettings();
    const saoChat = getChatMode() === "sao_living_world";
    const show = !!(s.enabled && s.feature_sao_quick_battle && saoChat && s.ui_quick_button !== false);
    const foes = liveEnemyList();
    if (!btn) {
        const send = document.getElementById("send_but");
        if (!send) return;
        const bolt = document.getElementById("gm_sao_quick_battle");
        btn = document.createElement("div");
        btn.id = "gm_sao_target_pick";
        btn.className = "fa-solid fa-crosshairs interactable";
        btn.tabIndex = 0;
        btn.addEventListener("click", (ev) => {
            ev.stopPropagation();
            toggleSaoTargetMenu();
        });
        // insert right after the bolt so the pair reads [bolt][crosshair]
        if (bolt && bolt.nextSibling) send.parentNode.insertBefore(btn, bolt.nextSibling);
        else if (bolt) send.parentNode.insertBefore(btn, bolt.nextSibling);
        else send.before(btn);
    }
    const useful = show && foes.length > 0;
    btn.style.display = useful ? "" : "none";
    btn.title = foes.length
        ? `Pick a target (${foes.length} live foe${foes.length === 1 ? "" : "s"}) — appends it to the command in the send bar`
        : "No live enemies — the HUD Foes line is empty";
}

function toggleSaoTargetMenu() {
    const existing = document.getElementById("gm_sao_target_menu");
    if (existing) { existing.remove(); return; }
    const foes = liveEnemyList();
    if (!foes.length) { gmNotify("Quick Battle: no live enemies to target.", "warning"); return; }
    const btn = document.getElementById("gm_sao_target_pick");
    if (!btn) return;
    const menu = document.createElement("div");
    menu.id = "gm_sao_target_menu";
    menu.className = "gm_sao_target_menu";
    const title = document.createElement("div");
    title.className = "gm_sao_target_menu_title";
    title.textContent = "Choose target";
    menu.appendChild(title);
    for (const f of foes) {
        const row = document.createElement("div");
        row.className = "gm_sao_target_item";
        const nameSpan = document.createElement("span");
        nameSpan.textContent = f.name;
        row.appendChild(nameSpan);
        row.addEventListener("click", () => {
            appendSaoTargetToInput(f.name);
            menu.remove();
        });
        menu.appendChild(row);
    }
    const st = getContext();
    const rect = btn.getBoundingClientRect();
    document.body.appendChild(menu);
    // position under the button, aligned right like other ST poppers
    const w = menu.offsetWidth || 220;
    menu.style.left = `${Math.max(8, rect.right - w + window.scrollX)}px`;
    menu.style.top = `${rect.bottom + 6 + window.scrollY}px`;
    // close on outside click
    setTimeout(() => {
        const closer = (ev) => {
            if (!menu.contains(ev.target) && ev.target !== btn) {
                menu.remove();
                document.removeEventListener("click", closer);
            }
        };
        document.addEventListener("click", closer);
    }, 0);
}

// Completes the pending command in the send bar with the chosen foe.
//  "Use Sonic Leap [S21] — "  -> "Use Sonic Leap [S21] — Ruin Kobold Sentinel A"
//  ""                          -> "Strike against Ruin Kobold Sentinel A"
//  "I attack the kobold"       -> "I attack the Ruin Kobold Sentinel A" (replace clause)
function appendSaoTargetToInput(name) {
    const ta = document.getElementById("send_textarea");
    if (!ta) return;
    let v = String(ta.value ?? "");
    if (!v.trim()) {
        v = `Strike against ${name}`;
    } else if (/^(?:use|cast|—|-)\s*\S*\s*$/i.test(v.trim()) || /—\s*$|-\s*$/.test(v)) {
        v = `${v.replace(/[\s—-]+$/, "")} ${name}`;
    } else if (/\b(?:at|against|toward|on|vs\.?)\s+\S+\s*$/i.test(v)) {
        v = v.replace(/\b(?:at|against|toward|on|vs\.?)\s+\S+\s*$/i, ` against ${name}`);
    } else {
        v = `${v.replace(/[\s.,;:]+$/, "")} against ${name}`;
    }
    ta.value = v;
    ta.setSelectionRange(ta.value.length, ta.value.length);
    ta.dispatchEvent(new Event("input", { bubbles: true }));
    ta.focus();
    gmNotify(`Target: ${name}`, "info");
}
