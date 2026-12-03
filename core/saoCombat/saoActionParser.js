// SAO Quick Battle action parser — natural-language commands to structured
// intents. Pure regex matching over the canonical skill names loaded from
// saoSkillCatalog; no LLM call, no DOM. Recognizes:
//   "Use Sonic Leap against Ruin Kobold Sentinel A."
//   "Guard against Sentinel B."            (guard action)
//   "Use Healing Art on Asuna."            (heal ally)
//   "Use a health potion."                  (potion)
//   "Have my party defend the entrance."    (party defend)
//   "Attack Sentinel A with my sword."      (basic strike: weapon Pow)
// Unknown skills/actors produce explicit invalid intents (never silent
// substitution) that the UI surfaces as a rejection card.

import { SAO_NODES, getSaoNode } from "../saoSkillCatalog.js";

const NODE_NAME_INDEX = new Map();
for (const n of SAO_NODES) {
    const key = String(n.name || "").toLowerCase();
    if (!NODE_NAME_INDEX.has(key)) NODE_NAME_INDEX.set(key, n);
}

// Escape a literal name for regex embedding.
function escapeRe(s) {
    return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Longest-name-first alternation over canonical skill names, built once.
const SKILL_ALT = Array.from(NODE_NAME_INDEX.values())
    .map(n => n.name)
    .sort((a, b) => b.length - a.length)
    .map(escapeRe)
    .join("|");

const USE_RE = new RegExp(`(?:i\s+|i'll\s+|we\s+|let\s+me\s+)?(?:use|cast|fire|throw|unleash|perform|execute|hit|strike with)\\s+(?:the\\s+)?(?:skill\\s+)?\\[?(${SKILL_ALT})\\]?(?:\\s+\\([A-Z0-9]+\\))?\\s*(?:on|against|at|toward|versus|vs\\.?|->)?\\s*([^.!?\n]*)?`, "i");

const GUARD_RE = /^\s*(?:i\s+|i'm\s+|i'll\s+|we\s+)?(?:guard|defend|brace|block|parry|raise\s+(?:my|the)\s+(?:shield|guard))\b(?:\s+(?:against|from|vs\.?)\s+(.*))?/i;
const POTION_RE = /^\s*(?:i\s+)?(?:use|drink|take|pop|quaff|gulp)\s+(?:(?:a|an|the|my)\s+)?(?:health\s+|healing\s+)?(?:potion|crystal|medicine)\b/i;
const STRIKE_RE = new RegExp(`^\\s*(?:i(?:'m|\\s+will|\\s+am)?\\s+|i'll\\s+|we\\s+)?(?:strike|attack|hit|slash|shoot|swing|stab|chop|slice|cleave|bash|punch|kick|lunge|charge|basic attack|assault)\\s+(?:with\\s+(?:my\\s+)?(?:sword|blade|weapon|gun|rapier|spear|knife|dagger|staff|club|axe|bow|fists?)\\s*)?(?:at\\s+|against\\s+|toward\\s+)?(?:the\\s+|a\\s+|an\\s+|my\\s+)?([^.\\n!?]*)`, "i");
const PARTY_DEFEND_RE = /^\s*(?:have\s+|let\s+|order\s+)?(?:my\s+|the\s+)?party\b.*\b(?:defend|guard|protect|hold)\b/i;
const SWITCH_RE = /^\s*(?:switch|swap)\b/i;
// Natural RP lines: the attack verb can appear anywhere in the message
// ("I swing my sword at the kobold", "I'll attack the sentinel now").
const ATTACK_ANYWHERE_RE = /\b(?:attack|strike|slash|stab|shoot|slice|cleave|chop|bash|hit|swing|lunge|charge|assault)\b/i;
const TARGET_AFTER_PREP_RE = /\b(?:at|against|toward|towards|on|versus|vs\.?)\s+(?:the\s+|a\s+|an\s+|my\s+)?([A-Za-z0-9'’\-]+(?:\s+[A-Za-z0-9'’\-]+){0,4}?)(?=\s*[.,;:!?]|\s+(?:with|using|and|then|before|after|to|for)\b|\s*$)/i;

// A target token: strip trailing punctuation, keep qualifier letters
// ("Ruin Kobold Sentinel A", "Sentinel B", "Asuna").
function cleanTarget(raw) {
    return String(raw || "")
        // drop trailing junk and cut the phrase at verb-modifying conjunctions
        // ("kobold with my sword" -> "kobold", "sentinel now" -> "sentinel")
        .replace(/\s+(?:with|using|and|then|before|after|while|as)\s+.*$/i, "")
        .replace(/\s+(?:now|again|hard|quickly|swiftly|twice|once)\s*$/i, "")
        .replace(/^(?:the|a|an)\s+/i, "")
        .replace(/[.,;:!?\s]+$/g, "")
        .trim();
}

// "sword at the kobold" -> "kobold": when the strike capture begins with a
// weapon word, the real target is the noun phrase after the preposition.
function strikeTarget(raw) {
    const s = String(raw || "").trim();
    const m = /^(?:sword|blade|weapon|gun|rapier|spear|knife|dagger|staff|club|axe|bow|fists?)\s+(?:at|against|toward|towards)\s+(.+)$/i.exec(s);
    return m ? m[1] : s.replace(/^(?:the|a|an)\s+/i, "");
}

export function parseSaoAction(text, context = {}) {
    const input = String(text || "").trim();
    if (!input) return { kind: "empty" };
    const lower = input.toLowerCase();

    // 1. Guard
    if (GUARD_RE.test(input)) {
        const m = GUARD_RE.exec(input);
        return { kind: "guard", target: cleanTarget(m?.[1] || "") };
    }

    // 2. Potion
    if (POTION_RE.test(input)) return { kind: "potion" };

    // 3. Party defend order
    if (PARTY_DEFEND_RE.test(input)) return { kind: "party_defend" };

    // 4. Named skill use — must match a REAL catalog skill.
    const use = USE_RE.exec(input);
    if (use) {
        const node = NODE_NAME_INDEX.get(String(use[1]).toLowerCase());
        if (node) {
            return {
                kind: "skill",
                nodeId: node.id,
                skillName: node.name,
                target: cleanTarget(use[2] || ""),
            };
        }
    }

    // 5. Basic weapon strike (uses equipped weapon Pow, no MP/CD).
    const strike = STRIKE_RE.exec(input);
    if (strike && strike[1]) {
        return { kind: "strike", target: cleanTarget(strikeTarget(strike[1])) };
    }

    // 6. "Attack X" alone is also a strike.
    const bare = /^\s*(?:attack|kill|fight)\s+(.+?)\s*$/i.exec(input);
    if (bare) return { kind: "strike", target: cleanTarget(bare[1]) };

    // 7. Explicit spend command from the tree contract ("spend 1 SP on S11").
    const spend = /spend\s+(\d+)\s*sp\s+on\s+\[?([a-z0-9_-]+)\]?/i.exec(input);
    if (spend) return { kind: "spend", amount: Number(spend[1]), nodeId: spend[2].toUpperCase() };

    // 8. Open/close panel phrases are NOT combat actions.
    if (/^(?:open|show|view|close)\b.*(?:skill tree|matrix|panel|menu|inventory)/i.test(input) || SWITCH_RE.test(input)) {
        return { kind: "noncombat" };
    }

    // 8.5 Natural RP fallback: the attack verb appears mid-sentence
    // ("I swing my sword at the kobold", "I'll attack the sentinels!").
    // The target comes from the prepositional phrase when present; otherwise
    // the driver defaults to the first live foe.
    if (ATTACK_ANYWHERE_RE.test(input)) {
        const t = TARGET_AFTER_PREP_RE.exec(input);
        return { kind: "strike", target: cleanTarget(t?.[1] || ""), natural: true };
    }

    // 9. Anything else: not a quick-battle action — ordinary dialogue. The
    // quick-battle pipeline must NOT consume a round for it.
    return { kind: "dialogue", raw: input.slice(0, 200) };
}

// Resolve an intent's skill against the player's learned loadout. Returns
// { ok, node, rank, error, reason } — reason codes drive rejection cards.
export function validateSkillUse(player, intent) {
    if (intent?.kind !== "skill") return { ok: false, reason: "not_skill" };
    const node = getSaoNode(intent.nodeId);
    if (!node) return { ok: false, reason: "unknown_skill", error: `Skill "${intent.skillName}" does not exist in the Cardinal catalog.` };

    const treeNodes = player?.skillTree?.nodes || [];
    const learned = treeNodes.find(n => n.id === node.id);
    const rank = Math.max(0, Math.trunc(Number(learned?.rank) || 0));
    if (!learned || rank <= 0) {
        return {
            ok: false, reason: "not_learned", node,
            error: `${node.name} is not learned yet (rank 0). Spend SP on [${node.id}] in the Skill Tree first.`,
        };
    }
    if (node.type === "passive") {
        return { ok: false, reason: "passive", node, error: `${node.name} is a passive — always on, not cast.` };
    }
    // MP
    const mp = Math.max(0, Math.trunc(Number(player?.mp) || 0));
    if (mp < node.mpCost) {
        return { ok: false, reason: "no_mp", node, rank, error: `${node.name} needs ${node.mpCost} MP (you have ${mp}). MP regenerates +3 each round end.` };
    }
    // Cooldown
    const cds = player?.cooldowns || {};
    const left = Math.max(0, Math.trunc(Number(cds[node.id]) || 0));
    if (left > 0) {
        return { ok: false, reason: "cooldown", node, rank, error: `${node.name} is cooling down (${left} round${left === 1 ? "" : "s"} left).` };
    }
    return { ok: true, node, rank, mpCost: node.mpCost, cooldown: node.cooldown };
}
