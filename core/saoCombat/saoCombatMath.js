// SAO Cardinal combat arithmetic — the deterministic damage/status math for
// SAO Quick Battle. Pure functions over plain combatant records; zero DOM or
// SillyTavern dependencies so everything runs under node:test.
//
// DAMAGE RULE (documented original assumption): the card's combat engine
// treats a skill's listed Pow as its complete damage value against Armor:
//   dealt = max(1, Pow + Pow bonuses − Armor)   [armor pierce skips Armor]
// The card never prints a stricter formula, so this transparent Pow-vs-Armor
// derivation is the configured default; every constant below can be tuned by
// the caller without touching the resolver.

export const SAO_DAMAGE_RULES = {
    // Minimum damage after Armor on a successful hit (the card's "Armor"
    // column never fully negates a hit; floors keep trash fights killable).
    damageFloor: 1,
    // Multiplicative crit bonus. Canon: a CRIT doubles the skill's Pow before
    // Armor ("next attack CRITS" / Assassinate "CRIT x2 so x4" implies base
    // crit = x2 stacked multiplicatively with the skill's own multiplier).
    critMultiplier: 2,
    // Damage taken while Guarding is halved (v5 engine "MP economy: +3 more
    // if the character Guarded that round" implies the defensive stance).
    guardFactor: 0.5,
    // Multi-hit skills list one Pow per hit instance in hitCount.
    // Execute threshold for Assassinate-class finishers.
    executeThresholdPct: 30,
    // ---- v2.1.9 attack roll layer ----
    // Base CRIT chance per attack. Player attacks roll 10%, enemy attacks 5%.
    // A combatant may carry crt (crit bonus points: 1 point = +1%).
    critChancePlayer: 0.10,
    critChanceEnemy: 0.05,
    // Base hit chance. Below accChance a attack misses outright (0 damage);
    // within glanceWindow of accChance it lands as a GLANCING blow (50% dmg).
    accChancePlayer: 0.90,
    accChanceEnemy: 0.85,
    glanceWindow: 0.06,
    glanceFactor: 0.5,
};

// Roll one attack's outcome tier: miss / glance / hit / crit.
// chance overrides: { crit, hit } let callers apply combatant crt/eva stats.
export function rollAttackTier(rng, side, bonuses = {}) {
    const crit = clamp01((side === "player" ? SAO_DAMAGE_RULES.critChancePlayer : SAO_DAMAGE_RULES.critChanceEnemy)
        + (Number(bonuses.crit) || 0));
    const acc = clamp01((side === "player" ? SAO_DAMAGE_RULES.accChancePlayer : SAO_DAMAGE_RULES.accChanceEnemy)
        + (Number(bonuses.acc) || 0));
    const roll = rng();
    if (roll < crit) return { tier: "crit", crit: true, glance: false, hit: true };
    const glance = clamp01(acc - SAO_DAMAGE_RULES.glanceWindow);
    if (roll < glance) return { tier: "hit", crit: false, glance: false, hit: true };
    if (roll < acc) return { tier: "glance", crit: false, glance: true, hit: true };
    return { tier: "miss", crit: false, glance: false, hit: false };
}

function clamp01(v) { return Math.max(0, Math.min(1, Number(v) || 0)); }

export function clampInt(value, min, max) {
    const n = Math.trunc(Number(value) || 0);
    return Math.max(min, Math.min(max, n));
}

// ---- combatant helpers (pure; records come from engine/observer bridging) ----

export function combatantHp(c) {
    return Math.max(0, clampInt(c?.hp, 0, Number.MAX_SAFE_INTEGER));
}

export function isDefeated(c) {
    return combatantHp(c) <= 0;
}

export function activeStatuses(c) {
    return (c?.statuses || []).filter(s => s?.persistent === true || Number(s.rounds ?? s.duration ?? 0) > 0);
}

export function hasStatus(c, name) {
    const needle = String(name || "").toUpperCase();
    return activeStatuses(c).some(s => String(s.name || "").toUpperCase().includes(needle));
}

// ---- the damage core ----
// attack(pow, target, opts) -> { dealt, pow, crit, armorApplied, breakdown }
// pow: the FINAL incoming power (skill Pow + rank/mastery/hidden bonuses,
//      already multiplied by hidden/execute effects by the resolver).
// opts: { pierce: bool, crit: bool, guard: bool, powerTag: string }
export function computeDamage(incomingPow, target, opts = {}) {
    const rules = { ...SAO_DAMAGE_RULES, ...(opts.rules || {}) };
    const pow = Math.max(0, Math.trunc(Number(incomingPow) || 0));
    const armor = clampInt(target?.armor, 0, 99);
    const pierce = !!opts.pierce;
    let crit = !!opts.crit;
    // SNEAK/crit interactions are decided by the resolver (it knows hidden
    // state and execute thresholds); here we only apply the multiplier once.
    let work = pow;
    if (crit) work = Math.round(work * rules.critMultiplier);
    if (opts.glance) work = Math.round(work * rules.glanceFactor);
    const armorApplied = pierce ? 0 : armor;
    let dealt = work - armorApplied;
    if (dealt < rules.damageFloor) dealt = rules.damageFloor;
    if (opts.guard) dealt = Math.max(rules.damageFloor, Math.round(dealt * rules.guardFactor));
    return {
        pow,
        crit,
        pierce,
        armor: armorApplied,
        dealt,
        incoming: pow,
    };
}

// Applies dealt damage to a target record; returns the same record plus the
// recorded delta (caller journals it). Honors ward/halved statuses.
export function applyDamage(target, dealt, { ward = false } = {}) {
    const before = combatantHp(target);
    let amount = Math.max(0, Math.trunc(Number(dealt) || 0));
    if (ward || hasStatus(target, "WARD") || hasStatus(target, "MIRROR") || hasStatus(target, "PANACEA")) {
        amount = Math.round(amount / 2);
    }
    const after = Math.max(0, before - amount);
    target.hp = after;
    if (after === 0 && !target.defeatedAt) target.defeatedAt = Date.now();
    return { before, after, amount };
}

// Multi-hit resolution: `pow` is the per-hit Pow; hitCount from the skill
// (e.g. Burst Fire 2, Quadruple Pain 4). Each hit pays Armor separately —
// canon multi-hits "at listed Pow each" — then totals sum.
export function computeMultiHitDamage(pow, target, { hits = 1, ...opts } = {}) {
    const n = Math.max(1, Math.trunc(Number(hits) || 1));
    const per = [];
    let total = 0;
    for (let i = 0; i < n; i++) {
        const r = computeDamage(pow, target, opts);
        per.push(r.dealt);
        total += r.dealt;
    }
    return { per, total, hits: n };
}

// AoE scope check: which live targets fall inside the skill's target cap.
// The resolver passes the ordered target list (already validated live);
// this only enforces the documented cap (Burst Element 4, Grenade 3...).
export function capAoeTargets(targets, cap) {
    const live = (targets || []).filter(t => !isDefeated(t));
    const max = Math.max(1, Math.trunc(Number(cap) || 1));
    return live.slice(0, max);
}

// ---- status effects ----
// Applies a status with a round duration; re-application refreshes duration
// (BIND 1 round, SLOW 1 round, STUN 1 round, BLIND every foe...).
export function applyStatus(target, name, rounds, note = "") {
    const clean = String(name || "").trim().toUpperCase();
    if (!clean) return null;
    target.statuses ||= [];
    let entry = target.statuses.find(s => String(s.name || "").toUpperCase() === clean);
    if (!entry) {
        entry = { name: clean, rounds: 0, note: "" };
        target.statuses.push(entry);
    }
    entry.rounds = Math.max(0, Math.trunc(Number(rounds) || 0));
    delete entry.persistent;
    entry.note = note || entry.note || "";
    return entry;
}

export function removeStatus(target, name) {
    const clean = String(name || "").trim().toUpperCase();
    target.statuses = (target.statuses || []).filter(s => String(s.name || "").toUpperCase() !== clean);
}

// Round-end upkeep for one combatant: tick status durations, clear expired.
export function tickStatuses(c) {
    for (const s of (c?.statuses || [])) {
        if (s.persistent === true) continue;
        if (Number.isFinite(Number(s.rounds))) s.rounds = Math.max(0, Math.trunc(Number(s.rounds) || 0) - 1);
    }
    c.statuses = (c.statuses || []).filter(s => s.persistent === true || Number(s.rounds ?? 0) > 0);
    return c;
}

// ---- healing ----
export function applyHeal(target, amount, { cleanse = false } = {}) {
    const max = Math.max(1, clampInt(target?.maxHp ?? target?.hpMax ?? 1, 1, Number.MAX_SAFE_INTEGER));
    const before = combatantHp(target);
    const healed = Math.max(0, Math.trunc(Number(amount) || 0));
    target.hp = Math.min(max, before + healed);
    if (cleanse) target.statuses = [];
    return { before, after: target.hp, healed };
}

// Potion: 60% of max HP (v5 engine rule).
export function potionHeal(target) {
    const max = Math.max(1, clampInt(target?.maxHp ?? target?.hpMax ?? 1, 1, Number.MAX_SAFE_INTEGER));
    return { heal: Math.round(max * 0.6), max };
}
