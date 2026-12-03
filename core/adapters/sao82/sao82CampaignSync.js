// SAO Living World v8.2.0 Campaign, Wallet, Quest Board, Divergence & Relationship Sync
// Pure JS module — zero browser / SillyTavern DOM imports.

import {
    SAO82_CARD_VERSION,
    SAO82_ERA_CODES,
    SAO82_QUEST_STATUSES,
    currencyForEraOrLane,
    isGenericPlayerAlias,
    walletKeyForCampaign,
} from "./sao82Constants.js";
import { normalizeNameKey } from "./sao82CharacterSync.js";

function deepEqualJson(a, b) {
    return JSON.stringify(a) === JSON.stringify(b);
}

export function ensureSaoCampaignShape(data) {
    data.saoCampaign = data.saoCampaign && typeof data.saoCampaign === "object" ? data.saoCampaign : {};
    const sc = data.saoCampaign;
    sc.version = SAO82_CARD_VERSION;
    sc.active = sc.active ?? false;
    sc.day = sc.day || null;
    sc.location = sc.location || null;
    sc.era = sc.era || { code: "", lane: "", branch: "", phase: "", raw: "" };
    sc.campaignObjective = sc.campaignObjective || "";
    sc.modes = Array.isArray(sc.modes) ? sc.modes : [];
    sc.sceneCast = Array.isArray(sc.sceneCast) ? sc.sceneCast : [];
    sc.sceneNpcs = Array.isArray(sc.sceneNpcs) ? sc.sceneNpcs : [];
    sc.npcDirectory = sc.npcDirectory && typeof sc.npcDirectory === "object" ? sc.npcDirectory : {};
    sc.mirror = sc.mirror || "";
    sc.source = sc.source || "";
    sc.arc = sc.arc || "";
    sc.identity = sc.identity || null;
    sc.party = Array.isArray(sc.party) ? sc.party : [];
    sc.currentScene = sc.currentScene || "";
    sc.openThreads = Array.isArray(sc.openThreads) ? sc.openThreads : [];
    sc.pairInteraction = Array.isArray(sc.pairInteraction) ? sc.pairInteraction : [];
    sc.tracks = sc.tracks || "";
    sc.divergence = sc.divergence || "";
    sc.divergenceLedger = Array.isArray(sc.divergenceLedger) ? sc.divergenceLedger : [];
    sc.campaignSaves = Array.isArray(sc.campaignSaves) ? sc.campaignSaves : [];
    sc.combat = sc.combat || null;
    sc.currencyUnit = sc.currencyUnit || "col";
    sc.activeWalletKey = sc.activeWalletKey || "MAIN:SAO";
    if (!Array.isArray(sc.quickBattleJournal)) sc.quickBattleJournal = [];

    data.quests = Array.isArray(data.quests) ? data.quests : [];
    data.relationships = Array.isArray(data.relationships) ? data.relationships : [];
    data.eventJournal = Array.isArray(data.eventJournal) ? data.eventJournal : [];
    data.sharedResources = Array.isArray(data.sharedResources) ? data.sharedResources : [];
    return sc;
}

function syncLaneWallet(data, currencyAmount, era, location, makeId) {
    if (currencyAmount == null || !Number.isFinite(Number(currencyAmount))) return false;
    const unit = currencyForEraOrLane(era?.code, era?.lane, location?.world);
    const walletKey = walletKeyForCampaign(era, location);
    data.saoCampaign.currencyUnit = unit;
    data.saoCampaign.activeWalletKey = walletKey;

    const label = unit === "col" ? "Col"
        : unit === "Yuril" ? "Yuril"
        : unit === "credits" ? "Credits"
        : unit === "shia" ? "Shia"
        : unit === "mon" ? "Mon"
        : unit === "yen" ? "Yen"
        : "Materials";

    let wallet = data.sharedResources.find(r => r?.saoWalletKey === walletKey);
    if (!wallet) {
        wallet = {
            id: makeId(),
            name: `${label} (${walletKey})`,
            qty: Number(currencyAmount),
            unit,
            saoWalletKey: walletKey,
            description: `Lane-isolated wallet for ${walletKey}`,
        };
        data.sharedResources.push(wallet);
        return true;
    }
    let changed = false;
    if (wallet.qty !== Number(currencyAmount)) {
        wallet.qty = Number(currencyAmount);
        changed = true;
    }
    if (wallet.unit !== unit) {
        wallet.unit = unit;
        changed = true;
    }
    return changed;
}

function syncQuestsFromWorld(data, world, makeId) {
    let changed = false;
    const objective = String(world.campaignObjective || "").trim();
    if (objective) {
        let mainQuest = data.quests.find(q => q?.saoKind === "campaign_objective");
        if (!mainQuest) {
            mainQuest = {
                id: makeId(),
                title: objective,
                status: "accepted",
                saoKind: "campaign_objective",
                source: world.source || world.era?.code || "Campaign HUD",
                location: world.location?.raw || "",
                requester: "Campaign Directive",
                reward: "",
                notes: "",
                updatedAt: Date.now(),
            };
            data.quests.unshift(mainQuest);
            changed = true;
        } else if (mainQuest.title !== objective) {
            // Archive prior completed objective if changed cleanly, or update active directive
            mainQuest.previousTitle = mainQuest.title;
            mainQuest.title = objective;
            mainQuest.location = world.location?.raw || mainQuest.location;
            mainQuest.updatedAt = Date.now();
            changed = true;
        }
    }

    for (const thread of world.openThreads || []) {
        const clean = String(thread || "").trim();
        if (!clean) continue;
        const existing = data.quests.find(q => normalizeNameKey(q?.title) === normalizeNameKey(clean));
        if (!existing) {
            data.quests.push({
                id: makeId(),
                title: clean,
                status: "accepted",
                saoKind: "thread",
                source: world.source || "Open Threads",
                location: world.location?.raw || "",
                requester: "",
                reward: "",
                notes: "Tracked from HUD Threads — Open",
                updatedAt: Date.now(),
            });
            changed = true;
        } else if (!SAO82_QUEST_STATUSES.includes(existing.status)) {
            existing.status = "accepted";
            changed = true;
        }
    }

    return changed;
}

function syncRelationshipsFromWorld(data, world, playerName, makeId) {
    let changed = false;
    const locationStr = world.location?.raw || "";
    const dayNum = world.day?.day ?? null;
    const pairSet = new Set((world.pairInteraction || []).map(normalizeNameKey));

    const namesToTrack = new Set();
    for (const p of world.party || []) {
        if (p?.name && !isGenericPlayerAlias(p.name)) namesToTrack.add(p.name.trim());
    }
    for (const n of world.pairInteraction || []) {
        if (n && !isGenericPlayerAlias(n) && normalizeNameKey(n) !== normalizeNameKey(playerName)) {
            namesToTrack.add(n.trim());
        }
    }

    for (const npcName of namesToTrack) {
        const key = normalizeNameKey(npcName);
        let rel = data.relationships.find(r => normalizeNameKey(r?.name) === key);
        const partyInfo = (world.party || []).find(p => normalizeNameKey(p?.name) === key);
        const inActivePair = pairSet.has(key);

        if (!rel) {
            rel = {
                id: makeId(),
                name: npcName,
                role: partyInfo?.role || "",
                weapon: partyInfo?.weapon || "",
                stance: partyInfo ? "Party Ally" : "Scene Contact",
                lastLocation: locationStr,
                lastDay: dayNum,
                activePair: inActivePair,
                notes: "",
            };
            data.relationships.push(rel);
            changed = true;
        } else {
            if (partyInfo?.role && rel.role !== partyInfo.role) { rel.role = partyInfo.role; changed = true; }
            if (partyInfo?.weapon && rel.weapon !== partyInfo.weapon) { rel.weapon = partyInfo.weapon; changed = true; }
            if (locationStr && rel.lastLocation !== locationStr) { rel.lastLocation = locationStr; changed = true; }
            if (dayNum != null && rel.lastDay !== dayNum) { rel.lastDay = dayNum; changed = true; }
            if (rel.activePair !== inActivePair) { rel.activePair = inActivePair; changed = true; }
        }
    }

    return changed;
}

export function syncWorldCampaign(data, world, playerName, options = {}) {
    const makeId = options.makeId || (() => `sao_${Math.random().toString(36).slice(2, 9)}`);
    const sc = ensureSaoCampaignShape(data);
    let changed = false;

    const assign = (key, nextVal) => {
        if (nextVal == null || nextVal === "") return;
        if (!deepEqualJson(sc[key], nextVal)) {
            sc[key] = structuredClone(nextVal);
            changed = true;
        }
    };

    if (!sc.active) { sc.active = true; changed = true; }
    if (world.day) assign("day", world.day);
    if (world.location) assign("location", world.location);
    if (world.era) {
        const meta = SAO82_ERA_CODES[String(world.era.code || "").toUpperCase()];
        const mergedEra = {
            ...world.era,
            lane: world.era.lane || meta?.lane || sc.era?.lane || "",
            eraName: meta?.name || sc.era?.eraName || "",
        };
        assign("era", mergedEra);
    }
    if (world.campaignObjective) assign("campaignObjective", world.campaignObjective);
    if (Array.isArray(world.modes)) assign("modes", world.modes);
    if (Array.isArray(world.sceneCast)) assign("sceneCast", world.sceneCast);
    if (world.mirror) assign("mirror", world.mirror);
    if (world.source) assign("source", world.source);
    if (world.arc) assign("arc", world.arc);

    if (world.identity) {
        assign("identity", {
            ...world.identity,
            name: playerName || world.identity.name,
        });
    } else if (playerName && !sc.identity?.name) {
        assign("identity", { name: playerName });
    }

    if (Array.isArray(world.party)) assign("party", world.party);
    if (world.currentScene) assign("currentScene", world.currentScene);
    if (Array.isArray(world.openThreads)) assign("openThreads", world.openThreads);
    if (Array.isArray(world.pairInteraction)) assign("pairInteraction", world.pairInteraction);
    if (world.tracks) assign("tracks", world.tracks);
    if (world.divergence) {
        assign("divergence", world.divergence);
        const divKey = normalizeNameKey(world.divergence);
        if (divKey && !sc.divergenceLedger.some(d => normalizeNameKey(d?.summary) === divKey)) {
            sc.divergenceLedger.push({
                id: makeId(),
                summary: world.divergence,
                era: sc.era?.code || "",
                day: sc.day?.day ?? null,
                recordedAt: Date.now(),
            });
            changed = true;
        }
    }

    // Peaceful WORLD STATE signals combat has ended — close live combat banner
    if (sc.combat && sc.combat.active !== false) {
        sc.combat = { ...sc.combat, active: false, endedAt: Date.now() };
        changed = true;
    }

    if (world.condition?.currency != null) {
        changed = syncLaneWallet(data, world.condition.currency, sc.era, sc.location, makeId) || changed;
    } else {
        sc.currencyUnit = currencyForEraOrLane(sc.era?.code, sc.era?.lane, sc.location?.world);
        sc.activeWalletKey = walletKeyForCampaign(sc.era, sc.location);
    }

    changed = syncQuestsFromWorld(data, world, makeId) || changed;
    changed = syncRelationshipsFromWorld(data, world, playerName, makeId) || changed;

    sc.lastSyncAt = Date.now();
    return changed;
}

export function syncCombatCampaign(data, combat, mappedParty, playerName, options = {}) {
    const sc = ensureSaoCampaignShape(data);
    let changed = false;
    if (!sc.active) { sc.active = true; changed = true; }

    let nextTurnOrder = combat.turnOrder || "";
    if (playerName && !isGenericPlayerAlias(playerName) && nextTurnOrder) {
        nextTurnOrder = nextTurnOrder.replace(/\byou\b/gi, playerName);
    }

    const nextCombat = {
        active: true,
        round: combat.round || 1,
        turnOrder: nextTurnOrder,
        turnSequence: (combat.turnSequence || []).map(x => isGenericPlayerAlias(x) ? playerName : x),
        log: combat.log || "",
        commands: combat.commands || "",
        party: mappedParty || combat.party || [],
        foes: combat.foes || [],
        statuses: (combat.statuses || []).map(st => ({
            ...st,
            owner: isGenericPlayerAlias(st.owner) ? playerName : st.owner,
        })),
        updatedAt: Date.now(),
    };

    const prevComparable = sc.combat ? { ...sc.combat, updatedAt: 0 } : null;
    const nextComparable = { ...nextCombat, updatedAt: 0 };
    if (!deepEqualJson(prevComparable, nextComparable)) {
        sc.combat = nextCombat;
        changed = true;
    }

    if (!sc.identity?.name && playerName && !isGenericPlayerAlias(playerName)) {
        sc.identity = { ...(sc.identity || {}), name: playerName };
        changed = true;
    }
    sc.lastSyncAt = Date.now();
    return changed;
}

export function syncCampaignSaveBlock(data, saveBlock, options = {}) {
    if (!saveBlock?.raw) return false;
    const makeId = options.makeId || (() => `save_${Math.random().toString(36).slice(2, 9)}`);
    const sc = ensureSaoCampaignShape(data);
    const exists = sc.campaignSaves.some(s => s?.raw === saveBlock.raw);
    if (exists) return false;
    sc.campaignSaves.push({
        id: makeId(),
        raw: saveBlock.raw,
        savedAt: saveBlock.savedAt || Date.now(),
        era: sc.era?.code || "",
        day: sc.day?.day ?? null,
    });
    if (sc.campaignSaves.length > 20) sc.campaignSaves.shift();
    return true;
}
