// SAO Living World v8.2.0 Idempotent Event Journal Sync
// Captures deterministic before/after deltas from synchronized HUD state without LLM calls.
// Keyed strictly by (chatId, mesId, swipeId, category, subject, sig) to prevent duplicates.

import { normalizeNameKey } from "./sao82CharacterSync.js";

const MAX_JOURNAL_ENTRIES = 400;

function readHpMp(char) {
    const res = char?.resources || [];
    const hp = res.find(r => normalizeNameKey(r?.name) === "health");
    const mp = res.find(r => normalizeNameKey(r?.name) === "mana");
    return {
        hp: hp ? hp.value : null,
        hpMax: hp ? hp.max : null,
        mp: mp ? mp.value : null,
        mpMax: mp ? mp.max : null,
    };
}

export function captureSyncSnapshot(data) {
    const player = (data?.characters || []).find(c => c?.saoPlayer) || data?.characters?.[0] || null;
    const sc = data?.saoCampaign || {};
    const walletKey = sc.activeWalletKey || "";
    const wallet = (data?.sharedResources || []).find(r => r?.saoWalletKey === walletKey);

    const charStats = new Map();
    for (const c of data?.characters || []) {
        charStats.set(c.id || normalizeNameKey(c.name), {
            name: c.name,
            ...readHpMp(c),
            level: c.progression?.level ?? null,
            exp: c.progression?.exp ?? null,
            sp: c.progression?.skill_points ?? null,
            statuses: new Set((c.statuses || []).map(s => normalizeNameKey(s?.name)).filter(Boolean)),
            items: new Map((c.inventory || []).map(i => [normalizeNameKey(i?.name), { name: i?.name, qty: Number(i?.qty) || 0 }])),
            treeRanks: new Map(((c.skillTree?.nodes) || []).filter(n => (n.rank || 0) > 0).map(n => [n.id, n.rank])),
        });
    }

    const foeMap = new Map();
    for (const e of data?.enemies || []) {
        const hp = (e.resources || []).find(r => normalizeNameKey(r?.name) === "health");
        foeMap.set(e.id || normalizeNameKey(e.name), {
            name: e.name,
            hp: hp ? hp.value : null,
            hpMax: hp ? hp.max : null,
            defeated: !!e.saoDefeated,
        });
    }

    return {
        playerKey: player ? (player.id || normalizeNameKey(player.name)) : null,
        charStats,
        foeMap,
        day: sc.day?.day ?? null,
        time: sc.day?.time ?? "",
        location: sc.location?.raw || "",
        objective: sc.campaignObjective || "",
        divergence: sc.divergence || "",
        walletQty: wallet ? wallet.qty : null,
        walletUnit: sc.currencyUnit || "col",
        combatActive: !!sc.combat?.active,
        combatRound: sc.combat?.round ?? null,
        saveCount: (sc.campaignSaves || []).length,
    };
}

export function recordSyncEvents(data, beforeSnap, meta = {}) {
    if (!beforeSnap || !data) return [];
    data.eventJournal = Array.isArray(data.eventJournal) ? data.eventJournal : [];

    const makeId = meta.makeId || (() => `evt_${Math.random().toString(36).slice(2, 9)}`);
    const chatId = String(meta.chatId || "default");
    const mesId = meta.mesId != null ? String(meta.mesId) : "live";
    const swipeId = meta.swipeId != null ? String(meta.swipeId) : "0";
    const sc = data.saoCampaign || {};
    const contextStamp = {
        day: sc.day?.day ?? beforeSnap.day ?? null,
        time: sc.day?.time || beforeSnap.time || "",
        location: sc.location?.raw || beforeSnap.location || "",
        era: sc.era?.code || "",
    };

    const existingKeys = new Set(data.eventJournal.map(e => e?.dedupeKey).filter(Boolean));
    const added = [];

    const pushEvent = (category, subject, summary, sig = "") => {
        const dedupeKey = `${chatId}:${mesId}:${swipeId}:${category}:${normalizeNameKey(subject)}:${sig}`;
        if (existingKeys.has(dedupeKey)) return;
        existingKeys.add(dedupeKey);
        const evt = {
            id: makeId(),
            dedupeKey,
            category,
            subject,
            summary,
            mesId,
            swipeId,
            ...contextStamp,
            timestamp: Date.now(),
        };
        data.eventJournal.push(evt);
        added.push(evt);
    };

    // Location & Time advances
    const nextLoc = sc.location?.raw || "";
    if (nextLoc && beforeSnap.location && nextLoc !== beforeSnap.location) {
        pushEvent("location_change", "Party", `Moved from "${beforeSnap.location}" to "${nextLoc}".`, nextLoc);
    } else if (nextLoc && !beforeSnap.location) {
        pushEvent("location_change", "Party", `Entered "${nextLoc}".`, nextLoc);
    }

    const nextDay = sc.day?.day ?? null;
    const nextTime = sc.day?.time || "";
    if ((nextDay != null && beforeSnap.day != null && nextDay !== beforeSnap.day)
        || (nextTime && beforeSnap.time && nextTime !== beforeSnap.time)) {
        pushEvent("time_advance", "World Clock", `Day ${nextDay ?? "?"} · ${nextTime || "?"}`, `${nextDay}:${nextTime}`);
    }

    // Quest / Campaign Objective change
    if (sc.campaignObjective && sc.campaignObjective !== beforeSnap.objective) {
        pushEvent("quest_update", "Campaign Objective", `Objective updated: ${sc.campaignObjective}`, sc.campaignObjective);
    }

    // Divergence
    if (sc.divergence && sc.divergence !== beforeSnap.divergence) {
        pushEvent("divergence", "Divergence Ledger", sc.divergence, sc.divergence);
    }

    // Campaign Save checkpoint recorded
    if ((sc.campaignSaves || []).length > beforeSnap.saveCount) {
        pushEvent("campaign_save", "Checkpoint", `CAMPAIGN SAVE checkpoint exported (${sc.era?.code || "SAO"}).`, String(sc.campaignSaves.length));
    }

    // Wallet delta
    const walletKey = sc.activeWalletKey || "";
    const nextWallet = (data.sharedResources || []).find(r => r?.saoWalletKey === walletKey);
    if (nextWallet && beforeSnap.walletQty != null && nextWallet.qty !== beforeSnap.walletQty) {
        const delta = nextWallet.qty - beforeSnap.walletQty;
        const unit = sc.currencyUnit || beforeSnap.walletUnit || "col";
        pushEvent(
            "currency",
            unit,
            `${delta >= 0 ? "+" : ""}${delta} ${unit} (Balance: ${nextWallet.qty} ${unit})`,
            `${beforeSnap.walletQty}->${nextWallet.qty}`,
        );
    }

    // Character HP/MP, Level/SP, Skill Tree Ranks, Inventory, Statuses
    for (const c of data.characters || []) {
        const key = c.id || normalizeNameKey(c.name);
        const prev = beforeSnap.charStats.get(key);
        const nextHpMp = readHpMp(c);

        if (!prev) {
            if (!c.saoPlayer) {
                pushEvent("party_change", c.name, `${c.name} joined the tracked party.`, "joined");
            }
            continue;
        }

        if (prev.hp != null && nextHpMp.hp != null && nextHpMp.hp !== prev.hp) {
            const delta = nextHpMp.hp - prev.hp;
            pushEvent(
                delta < 0 ? "damage" : "healing",
                c.name,
                `${c.name} HP ${prev.hp} → ${nextHpMp.hp}/${nextHpMp.hpMax} (${delta >= 0 ? "+" : ""}${delta})`,
                `${prev.hp}->${nextHpMp.hp}`,
            );
        }

        const nextLv = c.progression?.level ?? null;
        if (prev.level != null && nextLv != null && nextLv > prev.level) {
            pushEvent("level_up", c.name, `${c.name} reached Level ${nextLv}!`, `${prev.level}->${nextLv}`);
        }

        const nextNodes = (c.skillTree?.nodes) || [];
        for (const n of nextNodes) {
            const prevRank = prev.treeRanks.get(n.id) || 0;
            if ((n.rank || 0) > prevRank) {
                pushEvent("skill_unlock", n.name, `${c.name} trained [${n.id}] ${n.name} to Rank ${n.rank}.`, `${n.id}:r${n.rank}`);
            }
        }

        for (const item of c.inventory || []) {
            const iKey = normalizeNameKey(item?.name);
            const prevItem = prev.items.get(iKey);
            const nextQty = Number(item?.qty) || 0;
            if (!prevItem && nextQty > 0 && item.saoSource !== "sao_kit") {
                pushEvent("loot", item.name, `${c.name} acquired ${item.name} ×${nextQty}.`, `+${nextQty}`);
            } else if (prevItem && nextQty !== prevItem.qty) {
                const delta = nextQty - prevItem.qty;
                pushEvent(
                    delta < 0 ? "item_consumed" : "loot",
                    item.name,
                    `${c.name} ${delta < 0 ? "used" : "gained"} ${item.name} (${delta >= 0 ? "+" : ""}${delta}, now ×${nextQty}).`,
                    `${prevItem.qty}->${nextQty}`,
                );
            }
        }

        const nextStatuses = new Set((c.statuses || []).map(s => normalizeNameKey(s?.name)).filter(Boolean));
        for (const stName of nextStatuses) {
            if (!prev.statuses.has(stName)) {
                pushEvent("status_change", c.name, `${c.name} gained status: ${stName}.`, `+${stName}`);
            }
        }
        for (const prevSt of prev.statuses) {
            if (!nextStatuses.has(prevSt)) {
                pushEvent("status_change", c.name, `${c.name} cleared status: ${prevSt}.`, `-${prevSt}`);
            }
        }
    }

    // Combat round & enemy transitions
    if (sc.combat?.active && (!beforeSnap.combatActive || sc.combat.round !== beforeSnap.combatRound)) {
        const foeNames = (sc.combat.foes || []).map(f => f.name).join(", ");
        pushEvent(
            "combat",
            `Round ${sc.combat.round}`,
            `Combat Round ${sc.combat.round}${foeNames ? ` vs ${foeNames}` : ""}.`,
            `r${sc.combat.round}`,
        );
    } else if (!sc.combat?.active && beforeSnap.combatActive) {
        pushEvent("combat", "Encounter Ended", "Returned to World State (combat concluded).", "ended");
    }

    for (const e of data.enemies || []) {
        const key = e.id || normalizeNameKey(e.name);
        const prev = beforeSnap.foeMap.get(key);
        const hp = (e.resources || []).find(r => normalizeNameKey(r?.name) === "health")?.value ?? null;
        if (prev && prev.hp != null && hp != null && hp !== prev.hp) {
            const delta = hp - prev.hp;
            pushEvent(
                "damage",
                e.name,
                `${e.name} HP ${prev.hp} → ${hp} (${delta >= 0 ? "+" : ""}${delta})`,
                `${prev.hp}->${hp}`,
            );
        }
        if (e.saoDefeated && (!prev || !prev.defeated)) {
            pushEvent("combat", e.name, `${e.name} was defeated!`, "defeated");
        }
    }

    if (data.eventJournal.length > MAX_JOURNAL_ENTRIES) {
        data.eventJournal = data.eventJournal.slice(data.eventJournal.length - MAX_JOURNAL_ENTRIES);
    }

    return added;
}
