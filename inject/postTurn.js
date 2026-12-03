// Post-turn wiring: account the narrative exchange first, then reconcile the
// final SAO v8.2 HUD as the authoritative displayed state. The initial
// snapshot is taken BEFORE either pass so swipes/deletion restore the true
// pre-message baseline.

import { extension_settings, getContext } from "../../../../extensions.js";
import { extensionName } from "../core/constants.js";
import { getStEventTypes } from "../core/stCompat.js";
import { gmNotify, logDebug } from "../core/debug.js";
import { runAgentPass } from "../core/agentRunner.js";
import { captureSnapshot, captureSwipeState, restoreSnapshot } from "../core/snapshots.js";
import { parseSao82WithMetrics, syncStateFromSao82, saoRuntimeMetrics } from "../core/adapters/sao82/index.js";
import { stateManager, playerLabel } from "../core/stateManager.js";
import { genId } from "../core/schemas.js";
import { autoSelectSaoModeForActiveCard, isSaoChatMode } from "../core/features.js";
import { markSaoNarrationDone, saoPendingNarration } from "./saoQuickBattle.js";
import { consumeSaoQuickNarrationDelivery } from "../core/saoCombat/saoCombatNarration.js";

// Marks the pending SAO quick battle events narrated when the generation that
// carried the history block lands. The block was queued by
// narrateCompletedBattle (or the bolt-off turn) and drained by consumeHigh
// during THIS generation — after the reply, the duty is complete.
function markSaoNarratedFromQueue() {
    try {
        // Only when SillyTavern accepted the actual prompt payload (native
        // setter) or the legacy macro returned it. A disabled/failed injection
        // must leave the journal pending for the next normal generation.
        if (!consumeSaoQuickNarrationDelivery()) return [];
        const pending = saoPendingNarration();
        if (!pending) return [];
        return markSaoNarrationDone();
    } catch (e) {
        console.error("[SAO Game Manager] narration marking failed:", e);
        return [];
    }
}

const MIN_REPLY_CHARS = 100;

function resolveMessageIndex(eventValue, chat) {
    const values = [
        eventValue,
        eventValue?.messageId,
        eventValue?.message_id,
        eventValue?.mesId,
        eventValue?.index,
    ];
    for (const value of values) {
        const n = typeof value === "number" ? value : (typeof value === "string" && /^\d+$/.test(value) ? Number(value) : NaN);
        if (Number.isInteger(n) && n >= 0 && n < (chat?.length || 0)) return n;
    }
    return Math.max(0, (chat?.length || 1) - 1);
}

function currentChatKey(st) {
    return String(st?.getCurrentChatId?.() || st?.chatId || "default");
}

function reconcileHudMessage(message, messageId, { snapshot = false, notify = true, skipEvents = false } = {}) {
    if (!message || message.is_user) return { detected: false, changed: false, eventsAdded: [] };
    const st = getContext();
    const parsed = parseSao82WithMetrics(message.mes);
    if (!parsed.detected) return { detected: false, changed: false, eventsAdded: [] };
    if (snapshot) captureSnapshot(messageId);
    const swipeId = Number.isFinite(Number(message.swipe_id)) ? Number(message.swipe_id) : 0;
    const result = syncStateFromSao82(stateManager.getData(), parsed, {
        makeId: genId,
        playerName: playerLabel(),
        chatId: currentChatKey(st),
        mesId: messageId,
        swipeId,
        skipEvents,
    });
    if (result.changed) {
        stateManager.emitChange("sao_v82_sync");
        const noteSummary = result.eventsAdded?.length
            ? result.eventsAdded.slice(0, 2).map(e => e.summary).join(" · ")
            : `${parsed.kind || "HUD"} synchronized (${result.syncMs}ms)`;
        if (notify) gmNotify(`SAO Sync: ${noteSummary}`, "info");
        logDebug("postTurn: synchronized SAO v8.2 state", result);
    }
    captureSwipeState(messageId, swipeId);
    stateManager.flush();
    return { detected: true, ...result, parsed };
}

// Existing chats are hydrated from their latest committed HUDs when first
// opened. Only the latest WORLD, COMBAT, SKILL TREE, and CAMPAIGN SAVE
// blocks are replayed, oldest-to-newest; zero LLM calls run here.
export function syncRecentSaoHistory({ force = false, notify = true } = {}) {
    try {
        const st = getContext();
        if (!extension_settings[extensionName]?.enabled) return { changed: false, count: 0 };
        const data = stateManager.getData();
        const campaign = data.saoCampaign;
        const identityName = String(campaign?.identity?.name || "").trim();
        const isLegacyPlayerAlias = /^(?:you|yourself|your character|the player|player|player character)$/i.test(identityName);
        const personaName = String(playerLabel() || "Player").trim();
        const hasPlayerSheet = !!identityName && !isLegacyPlayerAlias
            ? (data.characters || []).some(char => String(char.name || "").toLowerCase() === identityName.toLowerCase())
            : (data.characters || []).some(char => String(char.name || "").toLowerCase() === personaName.toLowerCase());
        const hasCommittedHud = !!(campaign?.day?.raw || campaign?.dayLine || campaign?.combat?.party?.length);
        if (!force && campaign && hasPlayerSheet && hasCommittedHud) {
            return { changed: false, count: 0, alreadyHydrated: true };
        }
        const chat = Array.isArray(st?.chat) ? st.chat : [];
        if (!chat.length) return { changed: false, count: 0 };

        const latest = { world: null, combat: null, tree: null, save: null };
        const floor = Math.max(0, chat.length - 1600);
        for (let i = chat.length - 1; i >= floor; i--) {
            const message = chat[i];
            if (!message || message.is_user) continue;
            const parsed = parseSao82WithMetrics(message.mes);
            if (parsed.world && !latest.world) latest.world = { index: i, message, parsed };
            if (parsed.combat && !latest.combat) latest.combat = { index: i, message, parsed };
            if (parsed.tree && !latest.tree) latest.tree = { index: i, message, parsed };
            if (parsed.campaignSave && !latest.save) latest.save = { index: i, message, parsed };
            if (latest.world && latest.combat && latest.tree) break;
        }

        const selected = Object.values(latest).filter(Boolean).sort((a, b) => a.index - b.index);
        if (!selected.length) {
            logDebug("SAO history sync: no recognized WORLD STATE / COMBAT / SKILL TREE HUD found in recent chat.");
            return { changed: false, count: 0 };
        }
        let anyChanged = false;
        const chatId = currentChatKey(st);
        for (const entry of selected) {
            const swipeId = Number.isFinite(Number(entry.message?.swipe_id)) ? Number(entry.message.swipe_id) : 0;
            const result = syncStateFromSao82(data, entry.parsed, {
                makeId: genId,
                playerName: playerLabel(),
                chatId,
                mesId: entry.index,
                swipeId,
            });
            if (result.changed) anyChanged = true;
        }
        if (anyChanged) {
            stateManager.emitChange("sao_v82_history_hydrate");
            stateManager.flush();
            logDebug("SAO history sync: hydrated latest HUDs");
            if (notify) gmNotify(`SAO v8.2 state hydrated from ${selected.length} HUD block(s).`, "success");
        }
        return { changed: anyChanged, count: selected.length };
    } catch (e) {
        console.error("[Game Manager] SAO chat-history sync failed:", e);
        return { changed: false, count: 0, error: e?.message || String(e) };
    }
}

function scheduleSaoHistorySync() {
    setTimeout(() => {
        const modeApplied = autoSelectSaoModeForActiveCard();
        if (modeApplied) gmNotify("SAO Living World detected: SAO campaign features enabled for this chat.", "success");
        syncRecentSaoHistory({ notify: true });
    }, 220);
}

function updatesEnabled() {
    const settings = extension_settings[extensionName];
    return !!(settings?.enabled && settings?.auto_update);
}

function storyTextForTracker(raw) {
    return String(raw ?? "")
        .replace(/###\s*WORLD STATE\s*###[\s\S]*?(?:\r?\n\*\*\*|$)/gi, "")
        .replace(/###\s*⚔\s*COMBAT[^\n]*###[\s\S]*?(?:\r?\n\*\*\*|$)/gi, "")
        .replace(/🌳\s*SKILL TREE[^\n]*(?:\r?\n(?:(?!\*\*\*|###)[^\n]*)*)?/gi, "")
        .trim();
}

function isOocExchange(chat, messageId, replyText = "") {
    if (/^\s*(?:OOC:|\/ooc\b)/i.test(String(replyText || ""))) return true;
    const index = Number.isFinite(messageId) ? messageId : (chat?.length || 0) - 1;
    for (let i = index - 1; i >= 0; i--) {
        const prior = chat?.[i];
        if (!prior) continue;
        if (prior.is_user) return /^\s*(?:OOC:|\/ooc\b)/i.test(String(prior.mes || ""));
    }
    return false;
}

function shouldRunPostPass(chat, msg, messageId, parsed) {
    if (!updatesEnabled()) return false;
    if (!Array.isArray(chat) || chat.length < 2) {
        logDebug("postTurn: chat has fewer than 2 messages — tracker skipped");
        return false;
    }
    if (isOocExchange(chat, messageId, msg?.mes)) {
        logDebug("postTurn: OOC exchange — no campaign state changes");
        return false;
    }
    // SAO Living World state updates are JavaScript-only. The card's explicit
    // WORLD STATE / COMBAT / SKILL TREE blocks are parsed and reconciled below;
    // never launch the manager's supplementary tracker LLM in SAO mode.
    if (isSaoChatMode()) {
        saoRuntimeMetrics.llmCallsSkipped += 1;
        logDebug("postTurn: SAO JavaScript HUD sync active — all Game Manager LLM post-passes are disabled");
        return false;
    }
    if ((stateManager.getData().saoCampaign?.active || isSaoChatMode()) && !parsed?.detected) {
        saoRuntimeMetrics.llmCallsSkipped += 1;
        logDebug("postTurn: SAO reference/non-gameplay reply without HUD — tracker skipped");
        return false;
    }
    if (storyTextForTracker(msg?.mes).length < MIN_REPLY_CHARS) {
        logDebug(`postTurn: narrative reply under ${MIN_REPLY_CHARS} chars — tracker skipped`);
        return false;
    }
    return true;
}

// Manual run: re-run on the last AI message from its pre-message baseline,
// then synchronize the SAO v8.2 HUD.
export async function manualRun() {
    const st = getContext();
    const mesId = st.chat.length - 1;
    const msg = st.chat[mesId];
    if (!msg || msg.is_user) {
        logDebug("manual run skipped — no AI message found");
        return 0;
    }
    const parsed = parseSao82WithMetrics(msg.mes);
    if (parsed.detected) {
        reconcileHudMessage(msg, mesId, { snapshot: true, notify: true });
    }
    if (!shouldRunPostPass(st.chat, msg, mesId, parsed)) {
        return parsed.detected ? 1 : 0;
    }
    restoreSnapshot(mesId);
    saoRuntimeMetrics.llmCallsMade += 1;
    const applied = await runAgentPass("manual", mesId);
    if (parsed.detected) {
        reconcileHudMessage(msg, mesId, { snapshot: true, notify: false });
    }
    return applied;
}

export function initPostTurn() {
    const st = getContext();
    const eventTypes = getStEventTypes(st);
    if (!st?.eventSource || !eventTypes) {
        console.error("[Game Manager] SillyTavern event API unavailable; post-turn hooks not registered.");
        return;
    }

    st.eventSource.on(eventTypes.MESSAGE_RECEIVED, async (mesId) => {
        try {
            const settings = extension_settings[extensionName];
            if (!settings?.enabled) return;

            const id = resolveMessageIndex(mesId, st.chat);
            const msg = st.chat[id];
            if (!msg || msg.is_user) return;

            // Quick battle replies already committed their mechanical effects.
            if (msg.gm_quick && Number(msg.swipe_id ?? 0) === Number(msg.gm_quick.swipe ?? 0)) return;
            // SAO quick battle replies likewise carry no narration duty.
            if (msg.gm_sao_quick && Number(msg.swipe_id ?? 0) === Number(msg.gm_sao_quick.swipe ?? 0)) return;

            // SAO Quick Battle delayed narration (Part VI)
            const narratedIds = markSaoNarratedFromQueue();
            if (narratedIds.length) {
                gmNotify(`Quick battle history narrated (${narratedIds.length} encounter${narratedIds.length === 1 ? "" : "s"}).`, "success");
                stateManager.persist();
                stateManager.emitChange("sao_quick_narrated");
            }

            const parsed = parseSao82WithMetrics(msg.mes);
            if (parsed.detected) captureSnapshot(id);

            // Run supplementary post-pass LLM ONLY when enabled & needed (never on standard SAO v8.2 turns)
            if (shouldRunPostPass(st.chat, msg, id, parsed)) {
                try {
                    saoRuntimeMetrics.llmCallsMade += 1;
                    await runAgentPass("post_pass", id);
                } catch (e) {
                    console.error("[Game Manager] post-pass failed; continuing with deterministic HUD sync:", e);
                }
            }

            // Deterministic SAO HUD sync (sub-millisecond, zero LLM calls)
            if (parsed.detected) reconcileHudMessage(msg, id, { notify: true });
            else if (/^\s*(?:###\s*⚔\s*COMBAT|###\s*WORLD STATE|Foes:|Campaign Objective:|Identity:)/im.test(String(msg.mes || ""))) {
                logDebug("postTurn: SAO-like HUD found but header was not recognized; inspect the card's HUD format.");
            }
            // Also commit generic post-pass changes in this reply, even when
            // the response did not contain an SAO HUD block.
            stateManager.flush();
        } catch (e) {
            console.error("[Game Manager] post-turn tracker failed:", e);
        }
    });

    // On chat switches, stateManager's CHAT_CHANGED listener loads the chat
    // metadata first; defer hydration briefly so this listener sees that state.
    if (eventTypes.CHAT_CHANGED) {
        st.eventSource.on(eventTypes.CHAT_CHANGED, () => scheduleSaoHistorySync());
    }

    // If the extension is re-enabled while a campaign is already open, import
    // the last saved HUDs immediately instead of waiting for another response.
    scheduleSaoHistorySync();

    // SWIPED — the tracked state follows the selected swipe version.
    st.eventSource.on(eventTypes.SWIPED, async (mesId) => {
        try {
            const id = Number.isFinite(mesId) ? mesId : st.chat.length - 1;
            const msg = st.chat?.[id];
            if (!msg || msg.is_user) return;
            const swipeId = Number(msg.swipe_id);
            if (!Number.isFinite(swipeId)) return;
            if (restoreSwipeState(id, swipeId)) {
                logDebug(`postTurn: state restored for swipe #${swipeId} of message ${id}`);
            }
        } catch (e) {
            console.error("[Game Manager] swipe state restore failed:", e);
        }
    });

    logDebug("postTurn: tracker wired to MESSAGE_RECEIVED + SWIPED + chat-history hydration (SAO HUD reconciled independently of post-pass)");
}
