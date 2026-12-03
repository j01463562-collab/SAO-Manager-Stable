// SAO Living World v8.2.0 Character, Party, Kit, Skill, Status & NPC Tier Sync
// Pure JS module — zero browser / SillyTavern DOM imports.

import {
    buildSaoTree,
    effectivePower,
    findSaoNodeByName,
    isSaoTree,
    saoMaxHpForLevel,
    saoMaxMpForLevel,
    syncPassivesFromTree,
} from "../../saoSkillCatalog.js";
import { isGenericPlayerAlias } from "./sao82Constants.js";
import { writeSaoQuickRuntime } from "../../saoCombat/saoQuickRuntime.js";

const CONDITION_TAG_RE = /^(?:v73|v82|sao)_condition$/i;
const COMBAT_TAG_RE = /^(?:v73|v82|sao)_combat$/i;

export function normalizeNameKey(name) {
    return String(name || "").trim().toLowerCase().replace(/\s+/g, " ");
}

export function resolvePlayerIdentity(parsed, data, playerNameOpt = "") {
    const worldIdentity = parsed?.world?.identity?.name || "";
    const treeName = parsed?.tree?.name || "";
    const candidates = [
        worldIdentity,
        treeName,
        playerNameOpt,
        data?.saoCampaign?.identity?.name,
        data?.characters?.find(c => c?.saoPlayer && !isGenericPlayerAlias(c.name))?.name,
    ];
    for (const c of candidates) {
        const trimmed = String(c || "").trim();
        if (trimmed && !isGenericPlayerAlias(trimmed)) return trimmed;
    }
    return "Player";
}

function findCharacterByName(list, name) {
    const key = normalizeNameKey(name);
    if (!key) return null;
    return (list || []).find(c =>
        normalizeNameKey(c?.name) === key
        || (Array.isArray(c?.aliases) && c.aliases.some(a => normalizeNameKey(a) === key))
    ) || null;
}

function ensureArrayFields(sheet) {
    sheet.aliases = Array.isArray(sheet.aliases) ? sheet.aliases : [];
    sheet.resources = Array.isArray(sheet.resources) ? sheet.resources : [];
    sheet.attributes = Array.isArray(sheet.attributes) ? sheet.attributes : [];
    sheet.traits = Array.isArray(sheet.traits) ? sheet.traits : [];
    sheet.inventory = Array.isArray(sheet.inventory) ? sheet.inventory : [];
    sheet.skills = Array.isArray(sheet.skills) ? sheet.skills : [];
    sheet.passives = Array.isArray(sheet.passives) ? sheet.passives : [];
    sheet.statuses = Array.isArray(sheet.statuses) ? sheet.statuses : [];
    sheet.progression = sheet.progression && typeof sheet.progression === "object"
        ? sheet.progression
        : { level: null, level_known: false, exp: 0, skill_points: 0 };
}

export function ensureResource(sheet, name, value, max, makeId, min = 0) {
    const res = sheet.resources.find(r => normalizeNameKey(r?.name) === normalizeNameKey(name));
    if (res) {
        let changed = false;
        if (value != null && Number.isFinite(Number(value)) && res.value !== Number(value)) {
            res.value = Number(value);
            changed = true;
        }
        if (max != null && Number.isFinite(Number(max)) && res.max !== Number(max)) {
            res.max = Number(max);
            changed = true;
        }
        if (res.min === undefined) res.min = min;
        return changed;
    }
    if (value == null && max == null) return false;
    const v = value != null ? Number(value) : Number(max);
    const m = max != null ? Number(max) : Number(v);
    sheet.resources.push({ id: makeId(), name, value: v, min, max: m });
    return true;
}

function upsertTrait(sheet, name, value, makeId) {
    const clean = String(value || "").trim();
    if (!clean) return false;
    const t = sheet.traits.find(x => normalizeNameKey(x?.name) === normalizeNameKey(name));
    if (t) {
        if (t.value !== clean) {
            t.value = clean;
            return true;
        }
        return false;
    }
    sheet.traits.push({ id: makeId(), name, value: clean });
    return true;
}

function ensureInventoryItem(sheet, itemName, qty, makeId, extra = {}) {
    const clean = String(itemName || "").trim();
    if (!clean) return false;
    const existing = sheet.inventory.find(i => normalizeNameKey(i?.name) === normalizeNameKey(clean));
    if (existing) {
        let changed = false;
        if (qty != null && Number.isFinite(Number(qty)) && existing.qty !== Number(qty)) {
            existing.qty = Number(qty);
            changed = true;
        }
        for (const [k, v] of Object.entries(extra)) {
            if (v !== undefined && existing[k] !== v) {
                existing[k] = v;
                changed = true;
            }
        }
        return changed;
    }
    sheet.inventory.push({
        id: makeId(),
        name: clean,
        qty: qty != null ? Number(qty) : 1,
        description: extra.description || "",
        ...extra,
    });
    return true;
}

function ensureSaoTree(sheet) {
    if (isSaoTree(sheet.skillTree)) return false;
    sheet.skillTree = buildSaoTree([]);
    return true;
}

function updateSkillEntry(sheet, token, makeId) {
    if (!token || token.kind !== "skill") return false;
    const catalogNode = findSaoNodeByName(token.name);
    let sk = sheet.skills.find(s => normalizeNameKey(s?.name) === normalizeNameKey(token.name));
    let changed = false;

    const cdMax = token.cooldown != null ? token.cooldown : (catalogNode?.cooldown ?? 0);
    const cdLeft = token.cooldownLeft != null ? token.cooldownLeft : 0;
    const costStr = token.mpCost != null ? `${token.mpCost} MP` : (catalogNode?.mpCost != null ? `${catalogNode.mpCost} MP` : "");
    const nodePow = catalogNode && sheet.skillTree?.nodes
        ? effectivePower(catalogNode, sheet.skillTree.nodes.find(n => n.id === catalogNode.id)?.rank || 1)
        : null;
    const powVal = token.pow ?? nodePow;
    const descBits = [];
    if (powVal != null) descBits.push(`Pow ${powVal}`);
    if (token.effect) descBits.push(token.effect);
    else if (catalogNode?.description) descBits.push(catalogNode.description);
    const desc = descBits.join(" — ");

    if (!sk) {
        sk = {
            id: makeId(),
            name: token.name,
            cost: costStr,
            cooldown: cdMax,
            cooldown_left: cdLeft,
            description: desc,
            saoNodeId: catalogNode?.id || undefined,
        };
        sheet.skills.push(sk);
        return true;
    }
    if (costStr && sk.cost !== costStr) { sk.cost = costStr; changed = true; }
    if (cdMax > 0 && sk.cooldown !== cdMax) { sk.cooldown = cdMax; changed = true; }
    if (sk.cooldown_left !== cdLeft) { sk.cooldown_left = cdLeft; changed = true; }
    if (desc && !sk.description) { sk.description = desc; changed = true; }
    if (catalogNode && sk.saoNodeId !== catalogNode.id) { sk.saoNodeId = catalogNode.id; changed = true; }
    return changed;
}

export function findOrCreatePlayerSheet(data, playerName, makeId) {
    data.characters = Array.isArray(data.characters) ? data.characters : [];
    let player = findCharacterByName(data.characters, playerName);

    if (!player) {
        // Check roster first — if player was accidentally benched, pull back
        if (Array.isArray(data.roster)) {
            const idx = data.roster.findIndex(c => normalizeNameKey(c?.name) === normalizeNameKey(playerName));
            if (idx !== -1) {
                player = data.roster.splice(idx, 1)[0];
                data.characters.unshift(player);
            }
        }
    }

    if (!player) {
        // Adopt legacy placeholder sheet ("you", "Player", etc.)
        const aliasSheet = data.characters.find(c => isGenericPlayerAlias(c?.name) || c?.saoPlayer);
        if (aliasSheet) {
            if (!isGenericPlayerAlias(playerName) && aliasSheet.name !== playerName) {
                if (!Array.isArray(aliasSheet.aliases)) aliasSheet.aliases = [];
                if (aliasSheet.name && !aliasSheet.aliases.includes(aliasSheet.name)) {
                    aliasSheet.aliases.push(aliasSheet.name);
                }
                aliasSheet.name = playerName;
            }
            player = aliasSheet;
        }
    }

    let created = false;
    if (!player) {
        player = {
            id: makeId(),
            name: playerName,
            saoPlayer: true,
            aliases: [],
            progression: { level: 1, level_known: true, exp: 0, skill_points: 1 },
            resources: [
                { id: makeId(), name: "Health", value: 100, min: 0, max: 100 },
                { id: makeId(), name: "Mana", value: 10, min: 0, max: 10 },
            ],
            attributes: [],
            traits: [],
            inventory: [],
            skills: [],
            passives: [],
            statuses: [],
            skillTree: buildSaoTree([]),
        };
        data.characters.unshift(player);
        created = true;
    }

    ensureArrayFields(player);
    player.saoPlayer = true;
    if (ensureSaoTree(player)) created = true;

    // Ensure clean-slate player defaults match v8.2 card rule (Lv 1, XP 0, SP 1) when unknown
    if (!player.progression.level_known && (player.progression.level == null || player.progression.level < 1)) {
        player.progression.level = 1;
        player.progression.level_known = true;
        if (player.progression.skill_points === 0 && (player.progression.exp || 0) === 0) {
            player.progression.skill_points = 1;
        }
        created = true;
    }

    return { player, changed: created };
}

export function syncTreeFromParsed(data, parsedTree, options = {}) {
    const makeId = options.makeId || (() => `sao_${Math.random().toString(36).slice(2, 9)}`);
    const playerName = resolvePlayerIdentity({ tree: parsedTree }, data, options.playerName);
    const { player, changed: created } = findOrCreatePlayerSheet(data, playerName, makeId);
    let changed = created;

    if (parsedTree.level != null && Number.isFinite(parsedTree.level)) {
        if (player.progression.level !== parsedTree.level) {
            player.progression.level = parsedTree.level;
            player.progression.level_known = true;
            changed = true;
        }
    }
    if (parsedTree.sp != null && Number.isFinite(parsedTree.sp)) {
        if (player.progression.skill_points !== parsedTree.sp) {
            player.progression.skill_points = parsedTree.sp;
            changed = true;
        }
    }

    for (const node of player.skillTree.nodes) {
        if (Object.prototype.hasOwnProperty.call(parsedTree.ranks || {}, node.id)) {
            const nextRank = Number(parsedTree.ranks[node.id]) || 0;
            if (node.rank !== nextRank || node.unlocked !== (nextRank > 0)) {
                node.rank = nextRank;
                node.unlocked = nextRank > 0;
                changed = true;
            }
        }
    }
    syncPassivesFromTree(player, player.skillTree, makeId);

    // Ensure HP/MP ceilings respect level + Mana Well if already created
    const lv = player.progression.level || 1;
    const expectedHpMax = saoMaxHpForLevel(lv);
    const expectedMpMax = saoMaxMpForLevel(lv, player.skillTree);
    if (!player.resources.some(r => normalizeNameKey(r.name) === "health")) {
        changed = ensureResource(player, "Health", expectedHpMax, expectedHpMax, makeId) || changed;
    }
    if (!player.resources.some(r => normalizeNameKey(r.name) === "mana")) {
        changed = ensureResource(player, "Mana", expectedMpMax, expectedMpMax, makeId) || changed;
    }
    return { changed, player };
}

export function syncWorldCharacters(data, world, options = {}) {
    const makeId = options.makeId || (() => `sao_${Math.random().toString(36).slice(2, 9)}`);
    const condSourceTag = options.legacySourceTags ? "v73_condition" : "sao_condition";
    const playerName = resolvePlayerIdentity({ world }, data, options.playerName);
    const { player, changed: created } = findOrCreatePlayerSheet(data, playerName, makeId);
    let changed = created;

    const id = world.identity || {};
    if (id.level != null) {
        if (player.progression.level !== id.level || !player.progression.level_known) {
            player.progression.level = id.level;
            player.progression.level_known = true;
            changed = true;
        }
    }
    if (id.exp != null && player.progression.exp !== id.exp) {
        player.progression.exp = id.exp;
        changed = true;
    }
    if (id.expNext != null && player.progression.exp_next !== id.expNext) {
        player.progression.exp_next = id.expNext;
        changed = true;
    }
    if (id.sp != null && player.progression.skill_points !== id.sp) {
        player.progression.skill_points = id.sp;
        changed = true;
    }
    if (id.role) changed = upsertTrait(player, "Role", id.role, makeId) || changed;
    if (id.weapon) {
        const wLabel = id.weaponPow != null ? `${id.weapon} (Pow ${id.weaponPow})` : id.weapon;
        changed = upsertTrait(player, "Weapon", wLabel, makeId) || changed;
        changed = ensureInventoryItem(player, id.weapon, 1, makeId, {
            equipped: true,
            slot: "weapon",
            pow: id.weaponPow ?? undefined,
            saoSource: "sao_kit",
        }) || changed;
    }
    if (Array.isArray(id.gear) && id.gear.length) {
        changed = upsertTrait(player, "Gear", id.gear.join(" · "), makeId) || changed;
        for (const gearName of id.gear) {
            changed = ensureInventoryItem(player, gearName, 1, makeId, {
                equipped: true,
                slot: "gear",
                saoSource: "sao_kit",
            }) || changed;
        }
    }

    const cond = world.condition || {};
    if (cond.hp != null || cond.hpMax != null) {
        changed = ensureResource(player, "Health", cond.hp, cond.hpMax, makeId) || changed;
    }
    if (cond.mp != null || cond.mpMax != null) {
        changed = ensureResource(player, "Mana", cond.mp, cond.mpMax, makeId) || changed;
    }

    // Condition status tags: synchronize active tags cleanly and clear stale HUD conditions
    // while keeping non-HUD statuses untouched.
    const activeCondKeys = new Set();
    for (const tagName of cond.tags || []) {
        const key = normalizeNameKey(tagName);
        if (!key) continue;
        activeCondKeys.add(key);
        const existing = player.statuses.find(s => normalizeNameKey(s?.name) === key);
        if (!existing) {
            player.statuses.push({
                id: makeId(),
                name: tagName,
                effect: "Condition synchronized from the SAO World State HUD.",
                saoSource: condSourceTag,
            });
            changed = true;
        } else if (existing.saoSource !== condSourceTag) {
            existing.saoSource = condSourceTag;
            changed = true;
        }
    }
    const beforeLen = player.statuses.length;
    player.statuses = player.statuses.filter(s => {
        // Peaceful HUD closes combat round statuses cleanly; keep only active World Condition tags + custom non-SAO statuses
        if (COMBAT_TAG_RE.test(String(s?.saoSource || ""))) return false;
        if (CONDITION_TAG_RE.test(String(s?.saoSource || ""))) return activeCondKeys.has(normalizeNameKey(s?.name));
        return true;
    });
    if (player.statuses.length !== beforeLen) changed = true;
    writeSaoQuickRuntime(player, { statuses: [] });

    // Also clear combat statuses on other party members when a peaceful WORLD STATE HUD arrives
    for (const ch of data.characters) {
        if (ch === player) continue;
        const len = (ch.statuses || []).length;
        ch.statuses = (ch.statuses || []).filter(s => !COMBAT_TAG_RE.test(String(s?.saoSource || "")));
        if (ch.statuses.length !== len) changed = true;
        writeSaoQuickRuntime(ch, { statuses: [] });
    }

    // Sync Loadout skills & cooldowns
    for (const tok of world.loadout || []) {
        if (tok.kind === "skill") {
            changed = updateSkillEntry(player, tok, makeId) || changed;
        }
    }

    // Sync Condition Resources items (Potion ×2 etc.) — never deletes omitted user items!
    for (const item of cond.items || []) {
        changed = ensureInventoryItem(player, item.name, item.qty, makeId, { saoSource: "sao_resources" }) || changed;
    }

    // Sync Party NPCs (Tier 1 Active Party + Tier 4 Directory) — never invent levels or HP!
    data.saoCampaign = data.saoCampaign || {};
    data.saoCampaign.npcDirectory = data.saoCampaign.npcDirectory || {};
    const dayNum = world.day?.day ?? null;
    const placeStr = world.location?.raw || "";

    for (const member of world.party || []) {
        if (!member?.name || isGenericPlayerAlias(member.name)) continue;
        if (normalizeNameKey(member.name) === normalizeNameKey(player.name)) continue;

        let npc = findCharacterByName(data.characters, member.name);
        if (!npc && Array.isArray(data.roster)) {
            const rIdx = data.roster.findIndex(c => normalizeNameKey(c?.name) === normalizeNameKey(member.name));
            if (rIdx !== -1) {
                npc = data.roster.splice(rIdx, 1)[0];
                data.characters.push(npc);
                changed = true;
            }
        }
        if (!npc) {
            npc = {
                id: makeId(),
                name: member.name,
                saoPlayer: false,
                saoNpc: true,
                progression: { level: null, level_known: false, exp: 0, skill_points: 0 },
                resources: [],
                attributes: [],
                traits: [],
                inventory: [],
                skills: [],
                passives: [],
                statuses: [],
            };
            data.characters.push(npc);
            changed = true;
        }
        ensureArrayFields(npc);
        if (member.weapon) changed = upsertTrait(npc, "Weapon", member.weapon, makeId) || changed;
        if (member.role) changed = upsertTrait(npc, "Role", member.role, makeId) || changed;

        const dirKey = normalizeNameKey(member.name);
        data.saoCampaign.npcDirectory[dirKey] = {
            ...(data.saoCampaign.npcDirectory[dirKey] || {}),
            name: member.name,
            tier: "activeParty",
            weapon: member.weapon || data.saoCampaign.npcDirectory[dirKey]?.weapon || "",
            role: member.role || data.saoCampaign.npcDirectory[dirKey]?.role || "",
            lastSeenDay: dayNum ?? data.saoCampaign.npcDirectory[dirKey]?.lastSeenDay ?? null,
            lastSeenPlace: placeStr || data.saoCampaign.npcDirectory[dirKey]?.lastSeenPlace || "",
        };
    }

    // Track Scene Cast / Pair interaction in Tier 2 Scene NPCs & Directory (without bloating active party)
    const sceneNames = [...(world.sceneCast || []), ...(world.pairInteraction || [])];
    data.saoCampaign.sceneNpcs = [];
    for (const sName of sceneNames) {
        const clean = String(sName || "").trim();
        if (!clean || isGenericPlayerAlias(clean)) continue;
        if (normalizeNameKey(clean) === normalizeNameKey(player.name)) continue;
        const inParty = findCharacterByName(data.characters, clean);
        const dirKey = normalizeNameKey(clean);
        if (!data.saoCampaign.sceneNpcs.some(x => normalizeNameKey(x) === dirKey)) {
            data.saoCampaign.sceneNpcs.push(clean);
        }
        data.saoCampaign.npcDirectory[dirKey] = {
            ...(data.saoCampaign.npcDirectory[dirKey] || {}),
            name: clean,
            tier: inParty ? "activeParty" : "sceneNpc",
            lastSeenDay: dayNum ?? data.saoCampaign.npcDirectory[dirKey]?.lastSeenDay ?? null,
            lastSeenPlace: placeStr || data.saoCampaign.npcDirectory[dirKey]?.lastSeenPlace || "",
        };
    }

    return { changed, player };
}

export function syncCombatCharacters(data, combat, options = {}) {
    const makeId = options.makeId || (() => `sao_${Math.random().toString(36).slice(2, 9)}`);
    const combatSourceTag = options.legacySourceTags ? "v73_combat" : "sao_combat";
    const playerName = resolvePlayerIdentity({ combat }, data, options.playerName);
    const { player, changed: created } = findOrCreatePlayerSheet(data, playerName, makeId);
    let changed = created;

    const mappedParty = [];
    for (const member of combat.party || []) {
        const resolvedMemberName = isGenericPlayerAlias(member.name) ? player.name : member.name;
        mappedParty.push({ ...member, name: resolvedMemberName });

        let target = normalizeNameKey(resolvedMemberName) === normalizeNameKey(player.name)
            ? player
            : findCharacterByName(data.characters, resolvedMemberName);

        if (!target) {
            target = {
                id: makeId(),
                name: resolvedMemberName,
                saoPlayer: false,
                saoNpc: true,
                progression: { level: null, level_known: false, exp: 0, skill_points: 0 },
                resources: [],
                attributes: [],
                traits: [],
                inventory: [],
                skills: [],
                passives: [],
                statuses: [],
            };
            data.characters.push(target);
            changed = true;
        }
        ensureArrayFields(target);
        if (member.hp != null || member.hpMax != null) {
            changed = ensureResource(target, "Health", member.hp, member.hpMax, makeId) || changed;
        }
        if (member.mp != null || member.mpMax != null) {
            changed = ensureResource(target, "Mana", member.mp, member.mpMax, makeId) || changed;
        }
    }

    // Sync Combat Skills line
    for (const skTok of combat.skills || []) {
        if (skTok.kind !== "skill") continue;
        const ownerName = isGenericPlayerAlias(skTok.owner) || !skTok.owner ? player.name : skTok.owner;
        const owner = normalizeNameKey(ownerName) === normalizeNameKey(player.name)
            ? player
            : findCharacterByName(data.characters, ownerName);
        if (owner) {
            changed = updateSkillEntry(owner, skTok, makeId) || changed;
        }
    }

    // Sync Combat Status line across characters (active targets only; leave non-SAO statuses intact)
    const activeByCharId = new Map();
    for (const st of combat.statuses || []) {
        const ownerName = isGenericPlayerAlias(st.owner) ? player.name : st.owner;
        const char = normalizeNameKey(ownerName) === normalizeNameKey(player.name)
            ? player
            : findCharacterByName(data.characters, ownerName);
        if (!char) continue;
        ensureArrayFields(char);
        const key = normalizeNameKey(st.name);
        if (!activeByCharId.has(char.id)) activeByCharId.set(char.id, new Set());
        activeByCharId.get(char.id).add(key);

        let cur = char.statuses.find(x => COMBAT_TAG_RE.test(String(x?.saoSource || "")) && normalizeNameKey(x?.name) === key);
        if (!cur) {
            cur = {
                id: makeId(),
                name: st.name,
                effect: st.duration != null
                    ? `SAO combat status; ${st.duration} round(s) remaining.`
                    : "SAO combat status active.",
                saoSource: combatSourceTag,
                saoDuration: st.duration,
            };
            char.statuses.push(cur);
            changed = true;
        } else {
            if (cur.saoDuration !== st.duration) { cur.saoDuration = st.duration; changed = true; }
            if (cur.saoSource !== combatSourceTag) { cur.saoSource = combatSourceTag; changed = true; }
        }
    }

    for (const char of data.characters) {
        const activeSet = activeByCharId.get(char.id) || new Set();
        const before = (char.statuses || []).length;
        char.statuses = (char.statuses || []).filter(s =>
            !COMBAT_TAG_RE.test(String(s?.saoSource || "")) || activeSet.has(normalizeNameKey(s?.name))
        );
        if (char.statuses.length !== before) changed = true;
        const quickStatuses = (combat.statuses || []).filter(st => {
            const ownerName = isGenericPlayerAlias(st.owner) ? player.name : st.owner;
            const owner = normalizeNameKey(ownerName) === normalizeNameKey(player.name)
                ? player
                : findCharacterByName(data.characters, ownerName);
            return owner?.id === char.id;
        }).map(st => ({
            name: st.name,
            rounds: st.duration == null ? 0 : Math.max(0, Math.trunc(Number(st.duration) || 0)),
            persistent: st.duration == null,
            note: `Synchronized from SAO COMBAT HUD${st.duration == null ? " (until cleared)" : ` (${st.duration} round(s))`}`,
        }));
        writeSaoQuickRuntime(char, { statuses: quickStatuses });
    }

    return { changed, player, mappedParty };
}
