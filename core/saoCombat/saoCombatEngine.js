// SAO Quick Battle combat engine — one deterministic round resolver.
//
// ROUND SHAPE (mirrors the card's ⚔ COMBAT contract):
//   1. Player action resolves (skill/strike/guard/potion/heal).
//   2. Ally simple attacks (basic strikes only — never invented kits).
//   3. Enemy actions from their recorded kit/stats (telegraphed attacks:
//      the card's engine telegraphs round 1 and every round after; a
//      telegraph resolves on the NEXT round, matching "Telegraph every
//      round (round 1 only if it is an ambush)").
//   4. Round end: cooldown ticks, MP regen (+3, +3 guarded), Battle
//      Healing, status ticks, defeat checks, last-attack XP.
//
// All arithmetic is local; no LLM call anywhere in this module.

import {
    SAO_DAMAGE_RULES, clampInt, combatantHp, isDefeated, hasStatus,
    computeDamage, applyDamage, computeMultiHitDamage, capAoeTargets,
    applyStatus, removeStatus, tickStatuses, applyHeal, potionHeal,
    rollAttackTier } from "./saoCombatMath.js";
import { getSaoNode, effectivePower } from "../saoSkillCatalog.js";

// The v5 engine's monster-tier XP bands (Normal rows; the resolver reads the
// enemy's own recorded xpReward when the tracker synced a [STAT] block).
export function xpForDefeat(enemy, playerLevel) {
    if (Number.isFinite(Number(enemy?.xpReward))) return clampInt(enemy.xpReward, 0, 999999);
    const lv = clampInt(enemy?.level ?? playerLevel, 1, 100);
    // Interpolated Normal-band XP (documented assumption: linear midpoint of
    // the card's Normal rows when no [STAT] override exists).
    const table = [[1, 4, 15, 25], [5, 9, 80, 120], [10, 14, 120, 180], [15, 19, 160, 240],
        [20, 29, 240, 360], [30, 39, 320, 480], [40, 54, 440, 660], [55, 74, 600, 900], [75, 100, 820, 1230]];
    const row = table.find(r => lv >= r[0] && lv <= r[1]) || table[table.length - 1];
    return Math.round((row[2] + row[3]) / 2);
}

// Mastery passive bonus: S11/G11 (+3/rank) and D11/W11 (+4/rank) add to their
// branch's active skills; never to a passive itself.
export function masteryBonus(player, node) {
    if (!node || node.type === "passive") return 0;
    const branch = String(node.branch || "");
    const masteryBy = { sword: "S11", gun: "G11", dual: "D11", heavy: "W11", rapier: "R11" };
    const mid = masteryBy[branch];
    if (!mid) return 0;
    const m = (player?.skillTree?.nodes || []).find(n => n.id === mid);
    const rank = Math.max(0, Math.trunc(Number(m?.rank) || 0));
    if (!rank) return 0;
    const per = [3, 6, 9];
    return branch === "dual" || branch === "heavy" ? [4, 8, 12][Math.min(2, rank - 1)] : per[Math.min(2, rank - 1)];
}

// Hidden/execute/conditional Pow effects, resolved BEFORE the raw multiplier:
//   Hiding stance (H11): next attack CRITS.
//   Sneak Attack (H21): Pow x2 if attacker hidden.
//   Assassinate (H41): CRIT x2 if target under 30% HP (x4 total).
//   Savage Fulcrum (S22): +6 Pow vs Large foes.
export function conditionalPow(node, attacker, target, basePow) {
    const out = { pow: basePow, crit: false, multiplier: 1, notes: [] };
    const hidden = hasStatus(attacker, "HIDDEN") || hasStatus(attacker, "HIDING");
    if (node?.id === "H21" && hidden) { out.multiplier *= 2; out.notes.push("×2 hidden strike"); }
    if (hidden && node?.type !== "passive") { out.crit = true; out.notes.push("CRIT from concealment"); }
    if (node?.id === "H41" && target) {
        const max = Math.max(1, clampInt(target.maxHp ?? target.hpMax ?? 1, 1, Number.MAX_SAFE_INTEGER));
        if (combatantHp(target) / max * 100 <= SAO_DAMAGE_RULES.executeThresholdPct) {
            out.crit = true; out.notes.push("execute threshold crit");
        }
    }
    if (node?.id === "S22" && /large|giant|colossal/i.test(String(target?.sizeClass || target?.name || ""))) {
        out.pow += 6; out.notes.push("+6 vs Large");
    }
    if (node?.id === "G41" && hasStatus(target, "OPEN")) { out.crit = true; out.notes.push("crit on OPEN"); }
    if (hasStatus(attacker, "SHARPEN")) { out.pow += 8; out.notes.push("+8 Sharpen"); }
    if (hidden && attacker?.hiddenPowRank === 3) { out.pow += 4; out.notes.push("+4 r3 hidden"); }
    out.pow = Math.round(out.pow * out.multiplier);
    return out;
}

// Skill pierce/armor-ignoring set (Luminous Lance, Piercing Round, Sniper's
// Eye, Hecate Shot, Flashing Penetrator...).
export function skillIgnoresArmor(node) {
    return /Pierce|ignores armor/i.test(String(node?.summary || "")) || /ignores armor/i.test(String(node?.description || ""));
}

// Full player skill resolution against validated targets. Returns the events
// to journal (one per target hit) and mutates combatants.
export function resolveSkillUse(state, player, intent, targets) {
    const node = getSaoNode(intent.nodeId);
    const rank = Math.max(1, Math.trunc(Number(intent.rank) || 1));
    let basePow = effectivePower(node, rank) + masteryBonus(player, node);
    const events = [];

    // Heal/support skills never go through the damage path: their targets are
    // allies (or the whole party), not foes. Pay MP/CD, then resolve support.
    if (node.type === "heal" || ["A21", "A31", "A41", "A32", "A42", "A22", "H11", "H22", "M32"].includes(node.id)) {
        player.mp = Math.max(0, (player.mp ?? 0) - node.mpCost);
        if (node.cooldown > 0) player.cooldowns = { ...(player.cooldowns || {}), [node.id]: node.cooldown };
        resolveSupportNode(state, player, node, events, intent);
        if (!events.length) return { events, error: `${node.name} has no valid target here.` };
        return { events };
    }

    const scope = capAoeTargets(targets, node.maxTargets || 1);
    if (!scope.length) return { events, error: "No live target in range." };

    // MP and cooldown are paid EXACTLY once per action, before any hit.
    player.mp = Math.max(0, (player.mp ?? 0) - node.mpCost);
    if (node.cooldown > 0) player.cooldowns = { ...(player.cooldowns || {}), [node.id]: node.cooldown };

    const multiHit = { S31: 1, G12: 2, R12: 4, R22: 8, R32: 6, R42: 11, D32: 12, D41: 27 }[node.id] || 1;
    const aoe = (node.maxTargets || 1) > 1;

    for (const target of scope) {
        const cond = conditionalPow(node, player, target, basePow);
        const pierce = skillIgnoresArmor(node);
        const hpBefore = combatantHp(target);
        let dealtTotal = 0;
        const hitDetails = [];
        if (multiHit > 1) {
            const mh = computeMultiHitDamage(cond.pow, target, { hits: multiHit, crit: cond.crit, pierce });
            dealtTotal = mh.total;
            hitDetails.push(`${mh.hits} hits: ${mh.per.join("+")}`);
        } else {
            const d = computeDamage(cond.pow, target, { crit: cond.crit, pierce });
            dealtTotal = d.dealt;
            hitDetails.push(`Pow ${cond.pow}${cond.crit ? " (CRIT)" : ""}${pierce ? " · pierce" : ""} − Armor ${d.armor} → ${d.dealt}`);
        }
        const applied = applyDamage(target, dealtTotal);
        events.push({
            actor: player.name, action: "skill", nodeId: node.id, skillName: node.name, rank,
            targetId: target.id, targetName: target.name,
            hpBefore, hpAfter: applied.after, damage: applied.amount,
            pow: cond.pow, crit: cond.crit, notes: cond.notes, detail: hitDetails.join(" · "),
            defeated: applied.after <= 0,
        });
        // On-hit status riders (documented per-skill).
        const rider = {
            M12: ["BIND", 1], M22: ["SLOW", 1], H32: ["STUN", 1], H22: ["BLIND", 1], G32: ["INTERRUPT", 1],
        }[node.id];
        if (rider && !isDefeated(target)) {
            applyStatus(target, rider[0], rider[1], `${node.name} rider`);
            events[events.length - 1].statusApplied = `${rider[0]} ${rider[1]}rd`;
        }
        basePow = effectivePower(node, rank) + masteryBonus(player, node); // same Pow per AoE target
    }
    // Stances/party-wide supports resolve without damage numbers.
    resolveSupportNode(state, player, node, events, intent);
    return { events };
}

// Support/stance/heal nodes with no damage roll.
export function resolveSupportNode(state, player, node, events, intent) {
    const allies = (state?.party || []).filter(a => a.id !== player.id);
    const push = (ev) => events.push(ev);
    switch (node?.id) {
        case "H11": applyStatus(player, "HIDDEN", 2, "Hiding stance"); push({ actor: player.name, action: "stance", skillName: node.name, detail: "Hiding: next attack CRITS" }); break;
        case "H22": for (const f of liveFoes(state)) applyStatus(f, "BLIND", 1, "Smoke Screen"); push({ actor: player.name, action: "skill", skillName: node.name, detail: "BLIND every foe 1 round" }); break;
        case "M32": for (const a of [player, ...allies]) applyStatus(a, "MIRROR", 1, "Moonlight Mirror ward"); push({ actor: player.name, action: "skill", skillName: node.name, detail: "Allies take half damage 1 round" }); break;
        case "A22": if (intent.allyTarget) { applyStatus(intent.allyTarget, "SHARPEN", 3, "+8 Pow"); push({ actor: player.name, action: "skill", skillName: node.name, targetName: intent.allyTarget.name, statusApplied: "SHARPEN 3rd", detail: "+8 Pow for 3 rounds" }); } break;
        case "A42": for (const a of [player, ...allies]) { const r = applyHeal(a, 40, { cleanse: true }); applyStatus(a, "PANACEA", 1, "halve damage"); push({ actor: player.name, action: "heal", skillName: node.name, targetId: a.id, targetName: a.name, hpBefore: r.before, hpAfter: r.after, healing: r.healed }); } break;
        case "A32": if (intent.allyTarget) { const r = applyHeal(intent.allyTarget, 30, { cleanse: true }); push({ actor: player.name, action: "heal", skillName: node.name, targetId: intent.allyTarget.id, targetName: intent.allyTarget.name, hpBefore: r.before, hpAfter: r.after, healing: r.healed }); } break;
        case "A21": case "A31": case "A41": {
            const healTargets = node.id === "A21" ? (intent.allyTarget ? [intent.allyTarget] : []) : [player, ...allies];
            const pow = effectivePower(node, Math.max(1, Math.trunc(Number(intent.rank) || 1)));
            for (const t of healTargets) {
                const r = applyHeal(t, pow, { cleanse: node.id === "A41" });
                push({ actor: player.name, action: "heal", nodeId: node.id, skillName: node.name, targetId: t.id, targetName: t.name, hpBefore: r.before, hpAfter: r.after, healing: r.healed });
            }
            break;
        }
        default: break;
    }
}

function liveFoes(state) {
    return (state?.foes || []).filter(f => !isDefeated(f));
}

// Basic weapon strike: Pow = weapon Pow (+mastery if sword/gun family).
export function resolveStrike(state, player, target, rng = Math.random) {
    if (!target || isDefeated(target)) return { events: [], error: "No live target." };
    let pow = clampInt(player?.weaponPow ?? player?.weapon?.pow ?? 10, 1, 999);
    const w = String(player?.weapon?.name || player?.weaponName || "").toLowerCase();
    if (/sword|blade|rapier/.test(w)) pow += masteryBonus(player, { branch: "sword", type: "active" });
    if (/gun|rifle|pistol/.test(w)) pow += masteryBonus(player, { branch: "gun", type: "active" });
    // Attack roll (v2.1.9): crit chance / accuracy / glancing blows.
    // A HIDDEN attacker auto-crits (sneak attack); crt points add +1% each.
    const hidden = hasStatus(player, "HIDDEN");
    const crt = clampInt(player?.crt, 0, 90);
    const roll = hidden ? { tier: "crit", crit: true, glance: false, hit: true }
        : rollAttackTier(rng, "player", { crit: crt / 100 });
    if (!roll.hit) {
        return {
            events: [{
                actor: player.name, action: "strike", skillName: `Weapon strike (${player?.weapon?.name || player?.weaponName || "weapon"})`,
                targetId: target.id, targetName: target.name, hpBefore: combatantHp(target), hpAfter: combatantHp(target),
                damage: 0, pow, miss: true, crit: false, detail: `Pow ${pow} — the strike misses ${target.name}!`,
                defeated: false,
            }],
        };
    }
    const d = computeDamage(pow, target, { crit: roll.crit, glance: roll.glance });
    const applied = applyDamage(target, d.dealt);
    const tag = roll.crit ? "CRIT ×2! " : roll.glance ? "glancing (half) · " : "";
    const why = roll.crit ? `Pow ${pow} ×2 crit − Armor ${d.armor} → ${d.dealt}` : roll.glance ? `Pow ${pow} halved (glance) − Armor ${d.armor} → ${d.dealt}` : `Pow ${pow} − Armor ${d.armor} → ${d.dealt}`;
    return {
        events: [{
            actor: player.name, action: "strike", skillName: `Weapon strike (${player?.weapon?.name || player?.weaponName || "weapon"})`,
            targetId: target.id, targetName: target.name, hpBefore: applied.before, hpAfter: applied.after,
            damage: applied.amount, pow, crit: roll.crit, glance: roll.glance, detail: `${tag}${why}`,
            defeated: applied.after <= 0,
        }],
    };
}

// ---- enemy turn ----
// Deterministic kit-driven behavior. An enemy record carries:
//   { id, name, level, hp, maxHp, dmgMin/dmgMax (or dmg), armor, kit:[{name,pow,note}] }
// Precedence: recorded kit entry > plain dmg roll > fallback 8.
// A STUNNED/BIND enemy skips its turn; a BLIND one targets randomly.
export function resolveEnemyTurn(state, enemy, rng = Math.random) {
    if (isDefeated(enemy)) return { events: [], skipped: "defeated" };
    if (hasStatus(enemy, "STUN")) return { events: [], skipped: "stunned" };
    if (hasStatus(enemy, "BIND")) return { events: [], skipped: "bound" };

    // Telegraphed attack: the card's pacing rule ("telegraph every round")
    // resolves the previous round's telegraph now; a new tell is set after.
    const telegraph = enemy.telegraph ? { ...enemy.telegraph } : null;

    const pickTarget = () => {
        const pool = [state.player, ...(state.party || [])].filter(c => c && !isDefeated(c));
        if (!pool.length) return null;
        if (hasStatus(enemy, "BLIND")) return pool[Math.floor(rng() * pool.length)];
        // Documented tendency: strike the lowest-HP live target unless a
        // PROVOKE/taunt holds aggro (B22-style tanking).
        const provoked = pool.find(c => hasStatus(c, "PROVOKE"));
        if (provoked) return provoked;
        return pool.reduce((low, c) => combatantHp(c) < combatantHp(low) ? c : low, pool[0]);
    };
    const target = pickTarget();
    if (!target) return { events: [], skipped: "no-target" };

    let pow = 0;
    let move = "attack";
    if (telegraph) {
        pow = clampInt(telegraph.pow ?? enemy.dmg ?? 8, 0, 999);
        move = telegraph.name || "telegraphed strike";
        enemy.telegraph = null;
    } else if (Array.isArray(enemy.kit) && enemy.kit.length && rng() < 0.5) {
        const k = enemy.kit[Math.floor(rng() * enemy.kit.length)];
        pow = clampInt(k.pow ?? enemy.dmg ?? 8, 0, 999);
        move = k.name || "kit attack";
    } else {
        const min = clampInt(enemy.dmgMin ?? enemy.dmg ?? 8, 0, 999);
        const max = clampInt(enemy.dmgMax ?? enemy.dmg ?? min, min, 999);
        pow = min + Math.floor(rng() * (max - min + 1));
        move = "attack";
    }
    const guard = hasStatus(target, "GUARD");
    const crt = clampInt(enemy?.crt, 0, 90);
    const roll = rollAttackTier(rng, "enemy", { crit: crt / 100 });
    if (!roll.hit) {
        return {
            events: [{
                actor: enemy.name, action: "enemy", move, targetId: target.id, targetName: target.name,
                hpBefore: combatantHp(target), hpAfter: combatantHp(target), damage: 0, pow,
                miss: true, crit: false, glance: false,
                detail: `${move} on ${target.name} — ${target.name} dodges!`,
                defeated: false,
            }],
            telegraphed: telegraph ? telegraph.name : null,
        };
    }
    const d = computeDamage(pow, target, { guard, crit: roll.crit, glance: roll.glance });
    const applied = applyDamage(target, d.dealt);
    const tag = roll.crit ? "CRIT ×2! " : roll.glance ? "glancing (half) · " : "";
    return {
        events: [{
            actor: enemy.name, action: "enemy", move, targetId: target.id, targetName: target.name,
            hpBefore: applied.before, hpAfter: applied.after, damage: applied.amount, pow,
            crit: roll.crit, glance: roll.glance,
            detail: `${move} on ${target.name}: ${tag}Pow ${pow}${roll.crit ? " ×2 crit" : roll.glance ? " halved (glance)" : ""} − ${d.armor} Armor${guard ? " · guarded (halved)" : ""} → ${d.dealt}`,
            defeated: applied.after <= 0,
        }],
        telegraphed: telegraph ? telegraph.name : null,
    };
}

// After every enemy turn, a fresh tell is chosen for the next round
// (documented deterministic rule: strongest kit entry, else dmg roll).
export function setNextTelegraph(enemy, rng = Math.random) {
    if (isDefeated(enemy)) { enemy.telegraph = null; return null; }
    const kit = Array.isArray(enemy.kit) ? enemy.kit : [];
    if (kit.length) {
        const best = kit.reduce((a, b) => (b.pow ?? 0) > (a.pow ?? 0) ? b : a);
        enemy.telegraph = { name: best.name || "heavy strike", pow: clampInt(best.pow, 0, 999) };
    } else {
        const min = clampInt(enemy.dmgMin ?? enemy.dmg ?? 8, 0, 999);
        const max = clampInt(enemy.dmgMax ?? enemy.dmg ?? min, min, 999);
        enemy.telegraph = { name: "wind-up", pow: min + Math.floor(rng() * (max - min + 1)) };
    }
    return enemy.telegraph;
}

// ---- round end upkeep ----
export function roundEndUpkeep(state, { guarded = false } = {}) {
    const player = state.player;
    const events = [];
    // cooldowns
    for (const key of Object.keys(player.cooldowns || {})) {
        player.cooldowns[key] = Math.max(0, player.cooldowns[key] - 1);
        if (player.cooldowns[key] === 0) delete player.cooldowns[key];
    }
    // MP regen +3 (+3 guarded); Battle Healing passive fires if damaged.
    const maxMp = Math.max(1, clampInt(player.maxMp, 1, Number.MAX_SAFE_INTEGER));
    const regen = 3 + (guarded ? 3 : 0);
    const mpBefore = player.mp;
    player.mp = Math.min(maxMp, (player.mp ?? 0) + regen);
    // Battle Healing (A11): 10/18/26 by rank when damaged this fight.
    const a11 = (player.skillTree?.nodes || []).find(n => n.id === "A11");
    const a11Rank = Math.max(0, Math.trunc(Number(a11?.rank) || 0));
    if (a11Rank > 0 && player.tookDamage) {
        const healPow = [10, 18, 26][Math.min(2, a11Rank - 1)];
        const r = applyHeal(player, healPow);
        events.push({ actor: player.name, action: "passive", skillName: "Battle Healing", healing: r.healed, hpAfter: r.after });
    }
    // statuses tick on everyone; HIDDEN wears after the attack landed.
    tickStatuses(player);
    for (const a of state.party || []) tickStatuses(a);
    for (const f of state.foes || []) tickStatuses(f);
    if (player.guardThisRound) { delete player.guardThisRound; removeStatus(player, "GUARD"); }
    events.push({ action: "upkeep", mpBefore, mpAfter: player.mp, mpRegen: regen, guarded });
    return events;
}
