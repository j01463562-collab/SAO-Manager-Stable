// Unified SAO Living World v8.2.0 Adapter
// Orchestrates parsing, character/party/NPC-tier sync, enemy sync, campaign/wallet/quest
// sync, idempotent event journaling, portable CAMPAIGN SAVE export/import, and timing metrics.

import { parseSao82Message } from "./sao82HudParser.js";
import {
    resolvePlayerIdentity,
    syncTreeFromParsed,
    syncWorldCharacters,
    syncCombatCharacters,
} from "./sao82CharacterSync.js";
import { archiveActiveEnemies, syncCombatEnemies } from "./sao82EnemySync.js";
import {
    ensureSaoCampaignShape,
    syncWorldCampaign,
    syncCombatCampaign,
    syncCampaignSaveBlock,
} from "./sao82CampaignSync.js";
import { captureSyncSnapshot, recordSyncEvents } from "./sao82EventSync.js";
import {
    SAO82_CARD_VERSION,
    SAO82_ERA_CODES,
    SAO82_LANES,
    SAO82_MODE_DIALS,
    SAO82_QUEST_STATUSES,
    currencyForEraOrLane,
    isGenericPlayerAlias,
    walletKeyForCampaign,
} from "./sao82Constants.js";

const nowMs = () => (typeof performance !== "undefined" && typeof performance.now === "function")
    ? performance.now()
    : Date.now();

export const saoRuntimeMetrics = {
    parses: 0,
    syncs: 0,
    dedupedEventsSkipped: 0,
    llmCallsMade: 0,
    llmCallsSkipped: 0,
    lastParseMs: 0,
    lastSyncMs: 0,
    lastInjectionChars: 0,
    lastSyncKind: "",
    lastSyncAt: 0,
};

export function parseSao82WithMetrics(rawMessage) {
    const t0 = nowMs();
    const parsed = parseSao82Message(rawMessage);
    saoRuntimeMetrics.parses += 1;
    saoRuntimeMetrics.lastParseMs = Number((nowMs() - t0).toFixed(3));
    return parsed;
}

export function syncStateFromSao82(data, parsed, options = {}) {
    if (!data || !parsed?.detected) {
        return { changed: false, eventsAdded: [], parseMs: saoRuntimeMetrics.lastParseMs, syncMs: 0 };
    }

    const t0 = nowMs();
    const makeId = options.makeId || (() => `sao_${Math.random().toString(36).slice(2, 9)}`);
    const beforeSnap = captureSyncSnapshot(data);
    let changed = false;

    ensureSaoCampaignShape(data);

    if (parsed.tree) {
        const treeRes = syncTreeFromParsed(data, parsed.tree, { ...options, makeId });
        if (treeRes.changed) changed = true;
    }

    if (parsed.world) {
        const playerName = resolvePlayerIdentity(parsed, data, options.playerName);
        if (archiveActiveEnemies(data, { reason: "peaceful_world_state" })) changed = true;
        const charRes = syncWorldCharacters(data, parsed.world, { ...options, makeId, playerName });
        if (charRes.changed) changed = true;
        if (syncWorldCampaign(data, parsed.world, playerName, { ...options, makeId })) changed = true;
    }

    if (parsed.combat) {
        const playerName = resolvePlayerIdentity(parsed, data, options.playerName);
        const cCharRes = syncCombatCharacters(data, parsed.combat, { ...options, makeId, playerName });
        if (cCharRes.changed) changed = true;
        const cEnemyRes = syncCombatEnemies(data, parsed.combat, { ...options, makeId });
        if (cEnemyRes.changed) changed = true;
        if (syncCombatCampaign(data, parsed.combat, cCharRes.mappedParty, playerName, { ...options, makeId })) {
            changed = true;
        }
    }

    if (parsed.campaignSave) {
        if (syncCampaignSaveBlock(data, parsed.campaignSave, { ...options, makeId })) changed = true;
    }

    const eventsAdded = options.skipEvents
        ? []
        : recordSyncEvents(data, beforeSnap, {
            makeId,
            chatId: options.chatId,
            mesId: options.mesId,
            swipeId: options.swipeId,
        });

    const syncMs = Number((nowMs() - t0).toFixed(3));
    saoRuntimeMetrics.syncs += 1;
    saoRuntimeMetrics.lastSyncMs = syncMs;
    saoRuntimeMetrics.lastSyncKind = parsed.kind || "";
    saoRuntimeMetrics.lastSyncAt = Date.now();

    return { changed: changed || eventsAdded.length > 0, eventsAdded, syncMs };
}

/**
 * Generates a portable CAMPAIGN SAVE text block from the current Game Manager
 * state (conforming to v8.2.0 entry id=1 format so it can be pasted into a fresh chat).
 */
export function buildPortableCampaignSave(data) {
    const sc = ensureSaoCampaignShape(data || {});
    const player = (data?.characters || []).find(c => c?.saoPlayer) || data?.characters?.[0];
    const hp = player?.resources?.find(r => /health/i.test(r.name));
    const mp = player?.resources?.find(r => /mana/i.test(r.name));
    const wallet = (data?.sharedResources || []).find(r => r?.saoWalletKey === sc.activeWalletKey);
    const activeQuests = (data?.quests || []).filter(q => ["accepted", "attempted", "partial"].includes(q.status));
    const learnedNodes = ((player?.skillTree?.nodes) || []).filter(n => (n.rank || 0) > 0)
        .map(n => `[${n.id}] ${n.name} r${n.rank}`);
    const partyNames = (data?.characters || [])
        .filter(c => c !== player)
        .map(c => c.name);
    const recentEvents = (data?.eventJournal || []).slice(-6).map(e => `- ${e.summary}`);

    const lines = [
        "CAMPAIGN SAVE",
        `Exported: ${new Date().toISOString()}`,
        `Era: ${sc.era?.code || "Unknown"} — Lane: ${sc.era?.lane || "MAIN"} — Branch: ${sc.era?.branch || "canon baseline"}`,
        sc.day ? `Clock: Day ${sc.day.day ?? "?"}${sc.day.date ? ` · ${sc.day.date}` : ""}${sc.day.time ? ` | ${sc.day.time} ${sc.day.clock || ""}` : ""}` : "Clock: Unrecorded",
        `Location: ${sc.location?.raw || "Unknown"}`,
        `Modes: ${sc.modes?.length ? sc.modes.join(" · ") : "Standard"}`,
        player
            ? `Player: ${player.name} | Lv ${player.progression?.level ?? 1} · XP ${player.progression?.exp ?? 0} · SP ${player.progression?.skill_points ?? 0} | HP ${hp ? `${hp.value}/${hp.max}` : "?"} · MP ${mp ? `${mp.value}/${mp.max}` : "?"}`
            : "Player: None tracked",
        `Learned Nodes: ${learnedNodes.length ? learnedNodes.join(", ") : "None"}`,
        `Wallet (${sc.currencyUnit || "col"}): ${wallet ? wallet.qty : 0}`,
        `Party: ${partyNames.length ? partyNames.join(", ") : "Solo"}`,
        `Active Objectives: ${activeQuests.length ? activeQuests.map(q => q.title).join(" ; ") : (sc.campaignObjective || "None")}`,
        sc.divergence ? `Divergence: ${sc.divergence}` : null,
        sc.currentScene ? `Current Scene: ${sc.currentScene}` : null,
        recentEvents.length ? "Recent Chronology:\n" + recentEvents.join("\n") : null,
    ].filter(Boolean);

    return lines.join("\n");
}

export {
    parseSao82Message,
    captureSyncSnapshot,
    recordSyncEvents,
    ensureSaoCampaignShape,
    resolvePlayerIdentity,
    SAO82_CARD_VERSION,
    SAO82_ERA_CODES,
    SAO82_LANES,
    SAO82_MODE_DIALS,
    SAO82_QUEST_STATUSES,
    currencyForEraOrLane,
    isGenericPlayerAlias,
    walletKeyForCampaign,
};
