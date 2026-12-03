// Skill trees — SAO Aincrad Cardinal multi-rank skill graphs + custom LLM segments.
// The code owns all point spending, multi-rank progression, prerequisite checks,
// and reward syncing into character sheets / action hotbars.
// Unlocked rewards are synced into the sheet as normal entries tagged with
// `from_tree`, so they surface everywhere (injection, skills tab, hotbar).

import { getContext } from "../../../../extensions.js";
import { gmSettings } from "./features.js";
import { logDebug } from "./debug.js";
import { stateManager } from "./stateManager.js";
import { progression } from "./progression.js";
import { genId } from "./schemas.js";
import { skillGuidelines } from "./skillGuidelines.js";
import { skillXml, passiveXml } from "./sheetXml.js";
import { sendRequestViaProfile, resolveWizardProfile } from "../util/connectionService.js";
import { buildDeepContext } from "../util/loreContext.js";
import { scenarioBriefBlock } from "./scenarioBrief.js";
import {
    buildSaoTree,
    isSaoTree,
    effectivePower,
    getNodeRankState,
    parseSpendCommand,
    formatRankPips,
    requiredPrereqRank,
    missingRequirements,
} from "./saoSkillCatalog.js";

const SEGMENT_TIERS = 6;
const NODE_TYPES = ["active", "passive", "stat", "upgrade", "stance"];

function settings() {
    return gmSettings();
}

function escAttr(v) {
    return String(v ?? "")
        .replace(/&/g, "&" + "amp;")
        .replace(/</g, "&" + "lt;")
        .replace(/>/g, "&" + "gt;")
        .replace(/"/g, "&" + "quot;");
}

function charSummary(char) {
    const track = progression.trackOf(char);
    const lines = [
        `<char name="${escAttr(char.name)}" level="${track.level}" skill_points="${track.skill_points}">`,
        `<attributes>${(char.attributes || []).map(a => `${a.name} ${a.value}`).join(", ")}</attributes>`,
        `<skills>${(char.skills || []).map(s => skillXml(s)).join("") || "none"}</skills>`,
        `<passives>${(char.passives || []).map(p => passiveXml(p)).join("") || "none"}</passives>`,
        "</char>",
    ];
    return lines.join("\n");
}

function nodeRank(node) {
    if (!node) return 0;
    return Math.max(0, Math.trunc(Number(node.rank) || (node.unlocked ? 1 : 0)));
}

function nodeMaxRank(node) {
    return Math.max(1, Math.trunc(Number(node?.maxRank) || 1));
}

function buildSaoNodeDescription(node, rank) {
    const maxR = nodeMaxRank(node);
    const r = Math.max(1, Math.min(maxR, rank));
    const pow = effectivePower(node, r);
    const parts = [];
    if (maxR > 1) parts.push(`[${node.id} · Rank ${r}/${maxR} ${formatRankPips(r, maxR)}]`);
    else parts.push(`[${node.id} · Mastered]`);

    const stats = [];
    if (pow > 0 && node.type !== "passive") stats.push(`Pow ${pow}`);
    else if (pow > 0 && node.type === "passive") stats.push(`Bonus +${pow}`);
    if (Number(node.mpCost) > 0) stats.push(`${node.mpCost} MP`);
    if (Number(node.cooldown) > 0) stats.push(`Cooldown: ${node.cooldown} turn${node.cooldown === 1 ? "" : "s"}`);
    if (stats.length) parts.push(stats.join(" · "));

    const body = String(node.description || "").trim();
    return body ? `${parts.join(" ")}\n${body}` : parts.join(" ");
}

export const skillTree = {
    SEGMENT_TIERS,

    isEnabled() {
        return !!settings().feature_skill_tree && progression.isEnabled();
    },

    // Lazily ensures a skill tree on a party character, auto-seeding the
    // Sword Art Online Cardinal skill tree when empty.
    ensureTree(charId) {
        const char = stateManager.getCharacter(charId);
        if (!char) return null;
        if (!char.skillTree || typeof char.skillTree !== "object" || !Array.isArray(char.skillTree.nodes) || char.skillTree.nodes.length === 0) {
            char.skillTree = buildSaoTree([]);
        }
        return char.skillTree;
    },

    // Loads/resets a character onto a fresh SAO Cardinal tree, optionally
    // pre-unlocking starter nodes without charging SP.
    seedSaoTree(charId, starterUnlocked = []) {
        const char = stateManager.getCharacter(charId);
        if (!char) return null;
        if (char.skillTree?.nodes?.length) {
            for (const n of char.skillTree.nodes) {
                if (nodeRank(n) > 0 || n.unlocked) this._unsyncReward(char, n);
            }
        }
        char.skillTree = buildSaoTree(starterUnlocked);
        for (const n of char.skillTree.nodes) {
            if (nodeRank(n) > 0) this._syncReward(char, n);
        }
        stateManager.emitChange("skill_tree_seeded");
        return char.skillTree;
    },

    // ---------- generation (LLM extension / custom trees) ----------

    async generateSegment(charId, userWish = "", previousSegment = null) {
        if (!this.isEnabled()) return null;
        const char = stateManager.getCharacter(charId);
        const tree = this.ensureTree(charId);
        if (!char || !tree) return null;

        const cfg = progression.getConfig();
        const frontier = tree.nodes.filter(n => Math.trunc(Number(n.tier) || 0) === tree.generated_tiers);
        const refining = Array.isArray(previousSegment) && previousSegment.length > 0;
        const systemPrompt = [
            refining
                ? "You are the skill-tree architect for a tabletop-style roleplay manager. REFINE the existing segment of a character's skill tree listed in CURRENT SEGMENT below."
                : "You are the skill-tree architect for a tabletop-style roleplay manager. Design the NEXT segment of a character's skill tree.",
            "",
            ...(refining ? [
                "REFINEMENT PASS — the current segment is listed below. Improve it, don't mindlessly rebuild it:",
                "- Keep surviving nodes' ids, tiers and tree position stable so the structure stays anchored.",
                "- Follow the player's feedback — and when it asks for a better design, you may rebalance, reword, repurpose, drop or add nodes freely; ids and tiers may shift only for nodes you actually change.",
                "- Emphasis on DETAIL: sharper branch identities, real trade-offs and signature moments over generic bonuses.",
                "",
            ] : []),
            "Output ONLY a <skilltree> block, one <node/> per skill tree node:",
            '<skilltree><node id="n1" tier="4" cost="1" requires="n0" type="upgrade" target="Fireball" name="Greater Fireball" description="+1 target, halved cost"/></skilltree>',
            "",
            "Rules:",
            '- type is one of: "upgrade" (improves an EXISTING skill — set target="<exact skill name>"), "active", "passive", "stat".',
            "- tier: integers continuing from the frontier given below.",
            "- cost: skill points, integer >= 1.",
            "- requires: space-separated node ids that must be unlocked first.",
            "- ACTIVE SKILL USAGE: end active descriptions with \"Cooldown: N turns\".",
            "",
            skillGuidelines(),
        ].join("\n");

        const userParts = [];
        const s = settings();
        const brief = scenarioBriefBlock();
        if (brief) userParts.push(brief);
        if (s.deep_context) {
            const deep = await buildDeepContext(String(userWish || ""));
            if (deep) userParts.push("<deep_context>", deep, "</deep_context>");
        }
        userParts.push(`CHARACTER SHEET:\n${charSummary(char)}`);
        const cap = Math.max(1, Math.trunc(Number(cfg.max_level) || 99));
        const tierAnchors = String(cfg.exp_guidelines || "").trim();
        userParts.push(`EXP CURVE: exp_base=${cfg.exp_base}, exp_growth=${cfg.exp_growth}, max_level=${cap}, skill_points_per_level=${cfg.skill_points_per_level}, bonus_every=${cfg.bonus_every}`);
        if (tierAnchors) userParts.push(`TIER ANCHORS: ${tierAnchors}`);
        userParts.push(tree.generated_tiers > 0
            ? `FRONTIER (tier ${tree.generated_tiers}):\n${frontier.map(n => `<node id="${escAttr(n.id)}" tier="${n.tier}" type="${escAttr(n.type)}" name="${escAttr(n.name)}" unlocked="${!!n.unlocked}">${escAttr(n.description)}</node>`).join("\n")}`
            : `This is the FIRST segment: tiers 1-${SEGMENT_TIERS}.`);

        if (refining) {
            userParts.push(`CURRENT SEGMENT:\n${previousSegment.map(n => `<node id="${escAttr(n.id)}" tier="${n.tier}" cost="${n.cost}" type="${escAttr(n.type)}"${n.target ? ` target="${escAttr(n.target)}"` : ""} name="${escAttr(n.name)}"${(n.requires || []).length ? ` requires="${escAttr(n.requires.join(" "))}"` : ""}>${escAttr(n.description)}</node>`).join("\n")}`);
        }
        const wish = String(userWish || "").trim();
        if (wish) userParts.push(`${refining ? "REFINEMENT FEEDBACK" : "PLAYER WISH"}:\n${wish}`);
        userParts.push("Reminder: deliver the nodes inside <skilltree>...</skilltree>.");

        try {
            const st = getContext();
            const profileId = resolveWizardProfile(st, s.wizard_profile, s.premaster_profile, s.connection_profile);
            const reply = await sendRequestViaProfile(profileId, [
                { role: "system", content: systemPrompt },
                { role: "user", content: userParts.join("\n\n") },
            ]);
            const nodes = this._parseTreeXml(String(reply || ""), tree, char);
            if (!nodes.length) {
                logDebug("skillTree: no usable <skilltree> nodes in reply");
                return null;
            }
            tree.nodes.push(...nodes);
            tree.generated_tiers += SEGMENT_TIERS;
            if (tree.mode === "sao") delete tree.mode;
            stateManager.emitChange("skill_tree_generated");
            return nodes;
        } catch (e) {
            console.error("[Game Manager] skill tree generation failed:", e);
            return null;
        }
    },

    _parseTreeXml(reply, tree, char) {
        const blockMatch = /<skilltree>([\s\S]*?)<\/skilltree>/i.exec(reply) || /<tree>([\s\S]*?)<\/tree>/i.exec(reply);
        const body = blockMatch ? blockMatch[1] : reply;
        const existing = new Set(tree.nodes.map(n => n.id));
        const baseTier = tree.generated_tiers;
        const out = [];
        const idMap = new Map();

        const nodeRe = /<node\b([^>]*?)(?:\/>|>([\s\S]*?)<\/node>)/gi;
        let m;
        while ((m = nodeRe.exec(body)) !== null) {
            const attrs = {};
            const attrRe = /([a-zA-Z_]+)\s*=\s*"([^"]*)"/g;
            let a;
            while ((a = attrRe.exec(m[1] || "")) !== null) attrs[a[1].toLowerCase()] = a[2];
            const bodyText = String(m[2] ?? "").trim();

            let type = NODE_TYPES.includes(String(attrs.type || "").toLowerCase())
                ? String(attrs.type).toLowerCase() : "passive";
            if (attrs.type === "skill") type = "active";
            let target = String(attrs.target || "").trim();
            if (type === "upgrade") {
                const known = (char?.skills || []).some(sk => String(sk.name).toLowerCase() === target.toLowerCase());
                if (!known) {
                    type = "passive";
                    target = "";
                }
            } else {
                target = "";
            }
            let tier = Math.trunc(Number(attrs.tier));
            if (!Number.isFinite(tier)) tier = baseTier + out.length + 1;
            tier = Math.min(baseTier + SEGMENT_TIERS, Math.max(baseTier + 1, tier));
            const cost = Math.max(1, Math.trunc(Number(attrs.cost) || 1));
            const name = String(attrs.name || "").trim() || "New Node";
            const description = String(attrs.description ?? attrs.desc ?? bodyText ?? "").trim();

            let id = String(attrs.id || "").trim();
            if (!id || existing.has(id)) {
                const minted = genId();
                if (id) idMap.set(id, minted);
                id = minted;
            }
            existing.add(id);

            const reqAttr = attrs.requires || attrs.parent || "";
            out.push({
                id,
                name,
                tier,
                cost,
                maxRank: Math.max(1, Math.trunc(Number(attrs.maxrank || attrs.max_rank) || 1)),
                rank: 0,
                requiresRaw: String(reqAttr),
                type,
                target,
                description,
                unlocked: false,
            });
        }

        for (const node of out) {
            const raw = node.requiresRaw;
            delete node.requiresRaw;
            node.requires = raw.split(/\s+/)
                .map(r => idMap.get(r) ?? r)
                .filter(r => r && r !== node.id && existing.has(r) && (tree.nodes.some(n => n.id === r) || out.some(n => n.id === r)));
        }
        return out;
    },

    // ---------- unlocking & multi-rank ----------

    unlock(charId, nodeId) {
        if (!this.isEnabled()) return { ok: false, reason: "Skill trees are disabled." };
        const char = stateManager.getCharacter(charId);
        const tree = char?.skillTree;
        const lookup = String(nodeId || "").trim();
        const node = tree?.nodes?.find(n => n.id === lookup || n.id.toUpperCase() === lookup.toUpperCase());
        if (!node) return { ok: false, reason: `Unknown skill node "${lookup}".` };

        const curRank = nodeRank(node);
        const maxR = nodeMaxRank(node);
        if (curRank >= maxR) {
            return { ok: false, reason: `"${node.name}" is already mastered (Rank ${maxR}/${maxR}).` };
        }

        const unmet = missingRequirements(node, tree.nodes);
        if (unmet.length) {
            const m = unmet[0];
            return {
                ok: false,
                reason: m.needRank > 1
                    ? `Requires "${m.name}" [${m.id}] Rank ${m.needRank}+ (currently ${m.curRank}/${Math.max(m.needRank, 3)}).`
                    : `Requires "${m.name}" [${m.id}] first.`,
            };
        }

        const track = progression.trackOf(char);
        const cost = Math.max(1, Math.trunc(Number(node.cost) || Number(node.tier) || 1));
        if (track.skill_points < cost) {
            return { ok: false, reason: `Needs ${cost} SP — ${char.name} has ${track.skill_points} SP.` };
        }
        if (!progression.spendPoints(charId, cost)) {
            return { ok: false, reason: "Could not spend skill points." };
        }

        node.rank = curRank + 1;
        node.unlocked = node.rank > 0;
        this._syncReward(char, node);
        stateManager.emitChange("skill_tree_unlock");
        return { ok: true, rank: node.rank, maxRank: maxR, cost };
    },

    // Parses text command like 'spend 1 SP on [S11]' and applies it to the character.
    spendByCommand(text, charId = null) {
        const cmd = parseSpendCommand(text);
        if (!cmd) return null;
        const chars = stateManager.getCharacters();
        const char = charId
            ? stateManager.getCharacter(charId)
            : (chars.find(c => this.ensureTree(c.id)?.nodes?.some(n => n.id === cmd.nodeId)) || chars[0]);
        if (!char) return { ok: false, reason: "No party character found." };

        this.ensureTree(char.id);
        const node = char.skillTree?.nodes?.find(n => n.id.toUpperCase() === cmd.nodeId);
        if (!node) return { ok: false, reason: `Unknown node [${cmd.nodeId}].` };

        const cost = Math.max(1, Math.trunc(Number(node.cost) || Number(node.tier) || 1));
        let budget = cmd.amount;
        let ranksAdded = 0;
        let lastErr = "";

        while (budget >= cost) {
            const res = this.unlock(char.id, node.id);
            if (!res.ok) {
                lastErr = res.reason;
                break;
            }
            budget -= cost;
            ranksAdded++;
        }

        if (ranksAdded === 0) {
            return { ok: false, reason: lastErr || `Need ${cost} SP to unlock [${node.id}].`, char, node };
        }
        return {
            ok: true,
            char,
            node,
            ranksAdded,
            rank: node.rank,
            maxRank: nodeMaxRank(node),
        };
    },

    // Syncs or updates a node's reward into the character sheet (`from_tree`).
    _syncReward(char, node) {
        const rank = Math.max(1, nodeRank(node));
        const tag = { from_tree: node.id };
        const isSao = isSaoTree(char.skillTree) || !!node.branch;
        const descText = isSao ? buildSaoNodeDescription(node, rank) : String(node.description || "").trim();

        if (node.type === "active" || node.type === "stance") {
            const cdAttr = Number(node.cooldown);
            const cdMatch = /cooldown:\s*(\d+)/i.exec(String(node.description || ""));
            const cooldown = Number.isFinite(cdAttr)
                ? Math.max(0, Math.trunc(cdAttr))
                : Math.max(2, Math.trunc(Number(cdMatch?.[1]) || 0));
            const costStr = Number(node.mpCost) > 0 ? `${Math.trunc(Number(node.mpCost))} MP` : "";

            // Update existing synced entry when ranking up instead of duplicating.
            const existing = node.applied?.entryId
                ? (char.skills || []).find(s => s.id === node.applied.entryId)
                : (char.skills || []).find(s => s.from_tree === node.id);
            if (existing) {
                existing.name = node.name;
                existing.cost = costStr;
                existing.cooldown = cooldown;
                existing.description = descText;
                node.applied = { kind: "entry", type: "skill", entryId: existing.id };
                return;
            }

            const entry = stateManager.addEntry(char.id, "skill", {
                name: node.name,
                cost: costStr,
                description: descText,
                cooldown,
                silent: true,
                ...tag,
            });
            node.applied = { kind: "entry", type: "skill", entryId: entry?.id };
        } else if (node.type === "passive") {
            const existing = node.applied?.entryId
                ? (char.passives || []).find(p => p.id === node.applied.entryId)
                : (char.passives || []).find(p => p.from_tree === node.id);
            if (existing) {
                existing.name = node.name;
                existing.description = descText;
                node.applied = { kind: "entry", type: "passive", entryId: existing.id };
                return;
            }

            const entry = stateManager.addEntry(char.id, "passive", {
                name: node.name,
                ptype: "special",
                description: descText,
                silent: true,
                ...tag,
            });
            node.applied = { kind: "entry", type: "passive", entryId: entry?.id };
        } else if (node.type === "upgrade") {
            const skill = (char.skills || []).find(sk => String(sk.name).toLowerCase() === String(node.target || "").toLowerCase());
            if (skill) {
                if (!node.applied) {
                    node.applied = { kind: "upgrade", entryId: skill.id, previousDescription: skill.description ?? "" };
                }
                skill.description = [String(node.applied.previousDescription || "").trim(), `[${node.name}] ${descText}`].filter(Boolean).join("\n");
            } else {
                const entry = stateManager.addEntry(char.id, "skill", { name: node.name, description: descText, silent: true, ...tag });
                node.applied = { kind: "entry", type: "skill", entryId: entry?.id };
            }
        } else if (node.type === "stat") {
            const m = /^(.+?)\s*([+-]?\d+)$/.exec(String(node.description || "").trim());
            const attrName = (m ? m[1] : node.description || node.name).trim();
            const delta = m ? Math.trunc(Number(m[2]) || 0) : 1;
            if (delta !== 0 && stateManager.applyDelta(char.id, "attribute", attrName, { delta, silent: true })) {
                node.applied = { kind: "delta", attrName, delta: (node.applied?.delta || 0) + delta };
            } else {
                const entry = stateManager.addEntry(char.id, "attribute", {
                    name: attrName,
                    value: Math.max(0, delta),
                    description: `Granted by skill tree node "${node.name}"`,
                    ...tag,
                });
                node.applied = { kind: "entry", type: "attribute", entryId: entry?.id };
            }
        }
    },

    _unsyncReward(char, node) {
        const applied = node.applied;
        if (!applied) return;
        if (applied.kind === "entry" && applied.entryId) {
            const container = { skill: "skills", passive: "passives", attribute: "attributes" }[applied.type];
            const entry = (char[container] || []).find(e => e.id === applied.entryId);
            if (entry && entry.from_tree === node.id) {
                stateManager.removeEntry(char.id, applied.type, applied.entryId);
            }
        } else if (applied.kind === "upgrade" && applied.entryId) {
            const skill = (char.skills || []).find(e => e.id === applied.entryId);
            if (skill) {
                if (skill.from_tree === node.id) {
                    stateManager.removeEntry(char.id, "skill", skill.id);
                } else {
                    skill.description = applied.previousDescription;
                }
            }
        } else if (applied.kind === "delta") {
            stateManager.applyDelta(char.id, "attribute", applied.attrName, { delta: -applied.delta, silent: true });
        }
        delete node.applied;
    },

    // Edit mode: refunds 1 rank of a node. Blocks lowering to 0 if an
    // unlocked downstream node still requires it.
    refund(charId, nodeId) {
        const char = stateManager.getCharacter(charId);
        const tree = char?.skillTree;
        const node = tree?.nodes?.find(n => n.id === nodeId);
        const curRank = nodeRank(node);
        if (!node || curRank < 1) return false;

        const dependent = tree.nodes.find(other => {
            if (nodeRank(other) <= 0 || !(other.requires || []).includes(node.id)) return false;
            return (curRank - 1) < requiredPrereqRank(other);
        });
        if (dependent) {
            return false;
        }

        const cost = Math.max(1, Math.trunc(Number(node.cost) || Number(node.tier) || 1));
        node.rank = curRank - 1;
        node.unlocked = node.rank > 0;
        if (node.rank === 0) {
            this._unsyncReward(char, node);
        } else {
            this._syncReward(char, node);
        }
        progression.refundPoints(charId, cost);
        stateManager.emitChange("skill_tree_refund");
        return true;
    },

    // Edit mode: refunds all ranks across all unlocked nodes, keeping the tree structure.
    resetTree(charId) {
        const char = stateManager.getCharacter(charId);
        const tree = char?.skillTree;
        if (!char || !tree) return false;
        let total = 0;
        for (const node of tree.nodes) {
            const r = nodeRank(node);
            if (r <= 0 && !node.unlocked) continue;
            const effectiveRanks = Math.max(1, r);
            this._unsyncReward(char, node);
            node.rank = 0;
            node.unlocked = false;
            total += Math.max(1, Math.trunc(Number(node.cost) || Number(node.tier) || 1)) * effectiveRanks;
        }
        if (total > 0) progression.refundPoints(charId, total);
        stateManager.emitChange("skill_tree_reset");
        return total > 0;
    },

    // Custom LLM trees extend past tier 4/6; SAO preset trees are complete 4-tier matrices.
    shouldExtend(charId) {
        const char = stateManager.getCharacter(charId);
        const tree = char?.skillTree;
        if (!tree || isSaoTree(tree) || !tree.generated_tiers || !tree.nodes?.length) return false;
        return tree.nodes.some(n => nodeRank(n) > 0 && Math.trunc(Number(n.tier) || 0) >= tree.generated_tiers);
    },

    stateOf(char, tree, node) {
        const track = progression.trackOf(char);
        return getNodeRankState(node, tree?.nodes || [], track.skill_points);
    },
};
