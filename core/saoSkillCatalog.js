// Pure Sword Art Online Living World v7.3 Cardinal System skill catalog,
// multi-rank math, prerequisite checks (r2/r3 gating), and SAO HP gauge band math.
// Zero DOM or SillyTavern dependencies so it runs directly under node:test.

export const SAO_BRANCHES = [
    // Canonical 5 Paths from SAO Living World v7.3 (40 nodes: S, M, G, H, A)
    { id: "sword", label: "Sword Path", shortLabel: "Sword", code: "S", icon: "fa-solid fa-bolt", accent: "#5aa9ff", role: "One-Handed & Dual Finishers", extended: false },
    { id: "magic", label: "Magic Path", shortLabel: "Magic", code: "M", icon: "fa-solid fa-wand-sparkles", accent: "#c07bff", role: "Elemental & Barrier Arts", extended: false },
    { id: "gun", label: "Gun Path", shortLabel: "Gun", code: "G", icon: "fa-solid fa-crosshairs", accent: "#ffb84d", role: "GGO Marksmanship & Heavy Arms", extended: false },
    { id: "stealth", label: "Stealth Path", shortLabel: "Stealth", code: "H", icon: "fa-solid fa-user-ninja", accent: "#a78bfa", role: "Concealment & Precision Strikes", extended: false },
    { id: "healer", label: "Healer Path", shortLabel: "Healer", code: "A", icon: "fa-solid fa-heart-pulse", accent: "#58d68d", role: "Battle Healing & Alchemy", extended: false },

    // Extended Aincrad Weapon & Guard Branches (optional toggle in Skill Matrix)
    { id: "rapier", label: "Rapier", shortLabel: "Rapier", code: "R", icon: "fa-solid fa-wand-sparkles", accent: "#f59e0b", role: "Precision & Flurry", extended: true },
    { id: "dual", label: "Dual Blades", shortLabel: "Dual Blades", code: "D", icon: "fa-solid fa-khanda", accent: "#e879f9", role: "Unique Skill · Twin Edge", extended: true },
    { id: "heavy", label: "Two-Handed & Spear", shortLabel: "Heavy/Spear", code: "W", icon: "fa-solid fa-gavel", accent: "#ff6a3d", role: "Cleave & Reach", extended: true },
    { id: "defense", label: "Shield & Parry", shortLabel: "Defense", code: "B", icon: "fa-solid fa-shield-halved", accent: "#6fe0c8", role: "Vanguard & Counter", extended: true },
];

export const SAO_NODES = [
    // =========================================================================
    // 1. SWORD PATH (S) — SAO Living World v7.3 exact stats
    // =========================================================================
    {
        id: "S11", branch: "sword", lane: 0, tier: 1, type: "passive", maxRank: 3, cost: 1, requires: [], reqRank: 0,
        name: "Sword Mastery", powRanks: [3, 6, 9], cooldown: 0, mpCost: 0,
        summary: "Passive · +3/+6/+9 Sword Pow",
        description: "Cardinal sword-skill proficiency. +3 Pow per rank to Sword skills and weapon attacks.",
    },
    {
        id: "S21", branch: "sword", lane: 0, tier: 2, type: "active", maxRank: 3, cost: 2, requires: ["S11"], reqRank: 2,
        name: "Sonic Leap", powRanks: [16, 24, 32], cooldown: 2, mpCost: 2,
        summary: "Pow 16/24/32 · MP 2 · CD 2",
        description: "Leaping lunge; closes 3 m instantly. Requires [S11] r2. Cooldown: 2 turns.",
    },
    {
        id: "S31", branch: "sword", lane: 0, tier: 3, type: "active", maxRank: 3, cost: 3, requires: ["S21"], reqRank: 2,
        name: "Vorpal Strike", powRanks: [28, 38, 48], cooldown: 3, mpCost: 4,
        summary: "Pow 28/38/48 · MP 4 · CD 3",
        description: "Long piercing thrust; a second enemy in line takes half damage. Requires [S21] r2. Cooldown: 3 turns.",
    },
    {
        id: "S41", branch: "sword", lane: 0, tier: 4, type: "active", maxRank: 3, cost: 4, requires: ["S31"], reqRank: 3,
        name: "Nova Ascension", powRanks: [44, 56, 68], cooldown: 4, mpCost: 6,
        summary: "Pow 44/56/68 · MP 6 · CD 4",
        description: "Ten-part ultimate combo; leaves you OPEN 1 round. Requires [S31] r3. Cooldown: 4 turns.",
    },
    {
        id: "S12", branch: "sword", lane: 1, tier: 1, type: "active", maxRank: 3, cost: 1, requires: [], reqRank: 0,
        name: "Rage Spike", powRanks: [12, 18, 24], cooldown: 1, mpCost: 0,
        summary: "Pow 12/18/24 · MP 0 · CD 1",
        description: "Short Sword-Skill charge from 6 m away. Cooldown: 1 turn.",
    },
    {
        id: "S22", branch: "sword", lane: 1, tier: 2, type: "active", maxRank: 3, cost: 2, requires: ["S12"], reqRank: 2,
        name: "Savage Fulcrum", powRanks: [20, 28, 36], cooldown: 2, mpCost: 3,
        summary: "Pow 20/28/36 · MP 3 · CD 2",
        description: "Three-part sweep; +6 Pow vs Large foes. Requires [S12] r2. Cooldown: 2 turns.",
    },
    {
        id: "S32", branch: "sword", lane: 1, tier: 3, type: "active", maxRank: 3, cost: 3, requires: ["S22"], reqRank: 2,
        name: "Avalanche", powRanks: [30, 40, 50], cooldown: 3, mpCost: 5,
        summary: "Pow 30/40/50 · MP 5 · CD 3",
        description: "Two-handed downward smash; needs both hands free. Requires [S22] r2. Cooldown: 3 turns.",
    },
    {
        id: "S42", branch: "sword", lane: 1, tier: 4, type: "active", maxRank: 3, cost: 4, requires: ["S32"], reqRank: 3,
        name: "Starburst Stream", powRanks: [50, 64, 78], cooldown: 5, mpCost: 8,
        summary: "Pow 50/64/78 · MP 8 · CD 5",
        description: "Sixteen-part dual-blade dance; needs a weapon in each hand. Requires [S32] r3. Cooldown: 5 turns.",
    },

    // =========================================================================
    // 2. MAGIC PATH (M) — SAO Living World v7.3 exact stats
    // =========================================================================
    {
        id: "M11", branch: "magic", lane: 0, tier: 1, type: "passive", maxRank: 3, cost: 1, requires: [], reqRank: 0,
        name: "Mana Well", powRanks: [10, 20, 30], cooldown: 0, mpCost: 0,
        summary: "Passive · +10/+20/+30 Max MP",
        description: "Passive arcane reserve expansion: +10 max MP per rank.",
    },
    {
        id: "M21", branch: "magic", lane: 0, tier: 2, type: "active", maxRank: 3, cost: 2, requires: ["M11"], reqRank: 2,
        name: "Flame Arrow", powRanks: [16, 24, 32], cooldown: 2, mpCost: 4,
        summary: "Pow 16/24/32 · MP 4 · CD 2",
        description: "Chant: fire bolt at one target. Requires [M11] r2. Cooldown: 2 turns.",
    },
    {
        id: "M31", branch: "magic", lane: 0, tier: 3, type: "active", maxRank: 3, cost: 3, requires: ["M21"], reqRank: 2,
        name: "Burst Element", powRanks: [22, 30, 38], cooldown: 3, mpCost: 7,
        summary: "Pow 22/30/38 · AoE(4) · MP 7 · CD 3",
        description: "AoE: generated element bursts, hitting up to 4 foes at listed Pow. Requires [M21] r2. Cooldown: 3 turns.",
    },
    {
        id: "M41", branch: "magic", lane: 0, tier: 4, type: "active", maxRank: 3, cost: 4, requires: ["M31"], reqRank: 3,
        name: "Luminous Lance", powRanks: [48, 60, 72], cooldown: 4, mpCost: 9,
        summary: "Pow 48/60/72 · Pierce · MP 9 · CD 4",
        description: "Spear of sacred light; ignores Armor. Requires [M31] r3. Cooldown: 4 turns.",
    },
    {
        id: "M12", branch: "magic", lane: 1, tier: 1, type: "active", maxRank: 3, cost: 1, requires: [], reqRank: 0,
        name: "Aqua Bind", powRanks: [10, 14, 18], cooldown: 3, mpCost: 4,
        summary: "Pow 10/14/18 · Bind · MP 4 · CD 3",
        description: "Water coils BIND one foe 1 round (Pow = chip damage). Cooldown: 3 turns.",
    },
    {
        id: "M22", branch: "magic", lane: 1, tier: 2, type: "active", maxRank: 3, cost: 2, requires: ["M12"], reqRank: 2,
        name: "Ice Arrow", powRanks: [18, 26, 34], cooldown: 2, mpCost: 5,
        summary: "Pow 18/26/34 · Slow · MP 5 · CD 2",
        description: "Chill bolt: target is SLOWED 1 round. Requires [M12] r2. Cooldown: 2 turns.",
    },
    {
        id: "M32", branch: "magic", lane: 1, tier: 3, type: "stance", maxRank: 3, cost: 3, requires: ["M22"], reqRank: 2,
        name: "Moonlight Mirror", powRanks: [0, 0, 0], cooldown: 4, mpCost: 8,
        summary: "Party 50% Dmg Ward · MP 8 · CD 4",
        description: "Barrier: a mirror hangs in the air and all allies take half damage for 1 round. Requires [M22] r2. Cooldown: 4 turns.",
    },
    {
        id: "M42", branch: "magic", lane: 1, tier: 4, type: "active", maxRank: 3, cost: 4, requires: ["M32"], reqRank: 3,
        name: "Rain of Arrows", powRanks: [26, 34, 42], cooldown: 4, mpCost: 8,
        summary: "Pow 26/34/42 · AoE(4) · MP 8 · CD 4",
        description: "AoE: arrow-rain hits up to 4 foes at listed Pow. Requires [M32] r3. Cooldown: 4 turns.",
    },

    // =========================================================================
    // 3. GUN PATH (G) — SAO Living World v7.3 exact stats
    // =========================================================================
    {
        id: "G11", branch: "gun", lane: 0, tier: 1, type: "passive", maxRank: 3, cost: 1, requires: [], reqRank: 0,
        name: "Gun Mastery", powRanks: [3, 6, 9], cooldown: 0, mpCost: 0,
        summary: "Passive · +3/+6/+9 Gun Pow",
        description: "Passive: +3 Pow to Gun skills and standard gun shots per rank.",
    },
    {
        id: "G21", branch: "gun", lane: 0, tier: 2, type: "active", maxRank: 3, cost: 2, requires: ["G11"], reqRank: 2,
        name: "Aimed Shot", powRanks: [18, 26, 34], cooldown: 1, mpCost: 2,
        summary: "Pow 18/26/34 · MP 2 · CD 1",
        description: "Takes aim via prediction line for one clean hit. Requires [G11] r2. Cooldown: 1 turn.",
    },
    {
        id: "G31", branch: "gun", lane: 0, tier: 3, type: "active", maxRank: 3, cost: 3, requires: ["G21"], reqRank: 2,
        name: "Piercing Round", powRanks: [30, 40, 50], cooldown: 3, mpCost: 5,
        summary: "Pow 30/40/50 · Pierce · MP 5 · CD 3",
        description: "Anti-materiel round; ignores Armor. Requires [G21] r2. Cooldown: 3 turns.",
    },
    {
        id: "G41", branch: "gun", lane: 0, tier: 4, type: "active", maxRank: 3, cost: 4, requires: ["G31"], reqRank: 3,
        name: "Sniper's Eye", powRanks: [52, 66, 80], cooldown: 5, mpCost: 8,
        summary: "Pow 52/66/80 · Crit Open · MP 8 · CD 5",
        description: "One perfect shot; ignores Armor and crits on OPEN targets. Requires [G31] r3. Cooldown: 5 turns.",
    },
    {
        id: "G12", branch: "gun", lane: 1, tier: 1, type: "active", maxRank: 3, cost: 1, requires: [], reqRank: 0,
        name: "Burst Fire", powRanks: [10, 15, 20], cooldown: 0, mpCost: 1,
        summary: "Pow 10/15/20 ×2 · MP 1 · CD 0",
        description: "Two quick shots at the listed Pow each. Cooldown: 0 turns.",
    },
    {
        id: "G22", branch: "gun", lane: 1, tier: 2, type: "active", maxRank: 3, cost: 2, requires: ["G12"], reqRank: 2,
        name: "Grenade", powRanks: [18, 24, 30], cooldown: 3, mpCost: 4,
        summary: "Pow 18/24/30 · AoE(3) · MP 4 · CD 3",
        description: "AoE lob; hits up to 3 foes at listed Pow. Requires [G12] r2. Cooldown: 3 turns.",
    },
    {
        id: "G32", branch: "gun", lane: 1, tier: 3, type: "active", maxRank: 3, cost: 3, requires: ["G22"], reqRank: 2,
        name: "Suppressive Fire", powRanks: [14, 18, 22], cooldown: 3, mpCost: 6,
        summary: "Pow 14/18/22 · Cone(4) · MP 6 · CD 3",
        description: "Cone: up to 4 foes take listed Pow and casts are interrupted. Requires [G22] r2. Cooldown: 3 turns.",
    },
    {
        id: "G42", branch: "gun", lane: 1, tier: 4, type: "active", maxRank: 3, cost: 4, requires: ["G32"], reqRank: 3,
        name: "Hecate Shot", powRanks: [56, 72, 88], cooldown: 5, mpCost: 10,
        summary: "Pow 56/72/88 · Pierce · MP 10 · CD 5",
        description: "The PGM Hecate II speaks once; ignores Armor. Requires [G32] r3. Cooldown: 5 turns.",
    },

    // =========================================================================
    // 4. STEALTH PATH (H) — SAO Living World v7.3 exact stats
    // =========================================================================
    {
        id: "H11", branch: "stealth", lane: 0, tier: 1, type: "stance", maxRank: 3, cost: 1, requires: [], reqRank: 0,
        name: "Hiding", powRanks: [0, 0, 0], cooldown: 2, mpCost: 2,
        summary: "Next Atk CRITS · MP 2 · CD 2",
        description: "Stance: next attack CRITS; r2 enemies cannot target you by tell; r3 +4 Pow while hidden. Cooldown: 2 turns.",
    },
    {
        id: "H21", branch: "stealth", lane: 0, tier: 2, type: "active", maxRank: 3, cost: 2, requires: ["H11"], reqRank: 2,
        name: "Sneak Attack", powRanks: [16, 22, 28], cooldown: 2, mpCost: 3,
        summary: "Pow 16/22/28 (×2 Hidden) · MP 3 · CD 2",
        description: "Strike from concealment; Pow x2 if hidden. Requires [H11] r2. Cooldown: 2 turns.",
    },
    {
        id: "H31", branch: "stealth", lane: 0, tier: 3, type: "active", maxRank: 3, cost: 3, requires: ["H21"], reqRank: 2,
        name: "Shadow Step", powRanks: [24, 32, 40], cooldown: 3, mpCost: 5,
        summary: "Pow 24/32/40 · Flank · MP 5 · CD 3",
        description: "Blink step reappearing behind the target. Requires [H21] r2. Cooldown: 3 turns.",
    },
    {
        id: "H41", branch: "stealth", lane: 0, tier: 4, type: "active", maxRank: 3, cost: 4, requires: ["H31"], reqRank: 3,
        name: "Assassinate", powRanks: [44, 56, 68], cooldown: 5, mpCost: 8,
        summary: "Pow 44/56/68 · Execute · MP 8 · CD 5",
        description: "CRIT x2 (x4 total) if target is under 30% HP. Requires [H31] r3. Cooldown: 5 turns.",
    },
    {
        id: "H12", branch: "stealth", lane: 1, tier: 1, type: "active", maxRank: 3, cost: 1, requires: [], reqRank: 0,
        name: "Throwing Blades", powRanks: [10, 15, 20], cooldown: 0, mpCost: 1,
        summary: "Pow 10/15/20 · Ranged · MP 1 · CD 0",
        description: "Thrown throwing pick / knife at range. Cooldown: 0 turns.",
    },
    {
        id: "H22", branch: "stealth", lane: 1, tier: 2, type: "stance", maxRank: 3, cost: 2, requires: ["H12"], reqRank: 2,
        name: "Smoke Screen", powRanks: [0, 0, 0], cooldown: 3, mpCost: 4,
        summary: "BLIND Foes 1 Rd · MP 4 · CD 3",
        description: "Support screen: BLIND every foe for 1 round. Requires [H12] r2. Cooldown: 3 turns.",
    },
    {
        id: "H32", branch: "stealth", lane: 1, tier: 3, type: "active", maxRank: 3, cost: 3, requires: ["H22"], reqRank: 2,
        name: "Stun Needle", powRanks: [18, 24, 30], cooldown: 3, mpCost: 5,
        summary: "Pow 18/24/30 · Stun · MP 5 · CD 3",
        description: "Precise nerve stab; target is STUNNED 1 round. Requires [H22] r2. Cooldown: 3 turns.",
    },
    {
        id: "H42", branch: "stealth", lane: 1, tier: 4, type: "active", maxRank: 3, cost: 4, requires: ["H32"], reqRank: 3,
        name: "Shadow Dance", powRanks: [24, 30, 36], cooldown: 5, mpCost: 8,
        summary: "Pow 24/30/36 · AoE(3) · MP 8 · CD 5",
        description: "AoE: flit between up to 3 foes for listed Pow each. Requires [H32] r3. Cooldown: 5 turns.",
    },

    // =========================================================================
    // 5. HEALER PATH (A) — SAO Living World v7.3 exact stats
    // =========================================================================
    {
        id: "A11", branch: "healer", lane: 0, tier: 1, type: "passive", maxRank: 3, cost: 1, requires: [], reqRank: 0,
        name: "Battle Healing", powRanks: [10, 18, 26], cooldown: 0, mpCost: 0,
        summary: "Passive · Regen 10/18/26 HP/rd",
        description: "Passive: heal listed HP at each round end if you took damage this fight.",
    },
    {
        id: "A21", branch: "healer", lane: 0, tier: 2, type: "active", maxRank: 3, cost: 2, requires: ["A11"], reqRank: 2,
        name: "Healing Art", powRanks: [30, 45, 60], cooldown: 1, mpCost: 5,
        summary: "Heal 30/45/60 · MP 5 · CD 1",
        description: "Restore listed HP to one ally. Requires [A11] r2. Cooldown: 1 turn.",
    },
    {
        id: "A31", branch: "healer", lane: 0, tier: 3, type: "active", maxRank: 3, cost: 3, requires: ["A21"], reqRank: 2,
        name: "Circle of Healing", powRanks: [20, 30, 40], cooldown: 3, mpCost: 9,
        summary: "Party Heal 20/30/40 · MP 9 · CD 3",
        description: "Restore listed HP to every ally in the party. Requires [A21] r2. Cooldown: 3 turns.",
    },
    {
        id: "A41", branch: "healer", lane: 0, tier: 4, type: "active", maxRank: 3, cost: 4, requires: ["A31"], reqRank: 3,
        name: "Sanctuary", powRanks: [60, 80, 100], cooldown: 5, mpCost: 14,
        summary: "Party Heal 60/80/100 + Cleanse · MP 14 · CD 5",
        description: "Every ally heals listed HP and is cleansed of all statuses. Requires [A31] r3. Cooldown: 5 turns.",
    },
    {
        id: "A12", branch: "healer", lane: 1, tier: 1, type: "active", maxRank: 3, cost: 1, requires: [], reqRank: 0,
        name: "Acid Flask", powRanks: [14, 20, 26], cooldown: 2, mpCost: 2,
        summary: "Pow 14/20/26 · AoE(3) · MP 2 · CD 2",
        description: "AoE alchemical splash hitting up to 3 foes at listed Pow. Cooldown: 2 turns.",
    },
    {
        id: "A22", branch: "healer", lane: 1, tier: 2, type: "active", maxRank: 3, cost: 2, requires: ["A12"], reqRank: 2,
        name: "Sharpen", powRanks: [8, 8, 8], cooldown: 3, mpCost: 4,
        summary: "+8 Ally Pow/3 rds · MP 4 · CD 3",
        description: "Whetstone & oil buff: an ally gains +8 Pow for 3 rounds. Requires [A12] r2. Cooldown: 3 turns.",
    },
    {
        id: "A32", branch: "healer", lane: 1, tier: 3, type: "active", maxRank: 3, cost: 3, requires: ["A22"], reqRank: 2,
        name: "Antidote Arts", powRanks: [30, 30, 30], cooldown: 2, mpCost: 4,
        summary: "Cleanse + Heal 30 · MP 4 · CD 2",
        description: "Cleanse one ally of statuses, then restore 30 HP. Requires [A22] r2. Cooldown: 2 turns.",
    },
    {
        id: "A42", branch: "healer", lane: 1, tier: 4, type: "active", maxRank: 3, cost: 4, requires: ["A32"], reqRank: 3,
        name: "Panacea Field", powRanks: [40, 40, 40], cooldown: 5, mpCost: 12,
        summary: "Party Cleanse + 40 HP + Ward · MP 12 · CD 5",
        description: "Cleanse every ally, heal 40 HP, and halve incoming damage for 1 round. Requires [A32] r3. Cooldown: 5 turns.",
    },

    // =========================================================================
    // EXTENDED AINCRAD BRANCHES (RAPIER, DUAL BLADES, HEAVY/SPEAR, DEFENSE)
    // =========================================================================
    {
        id: "R11", branch: "rapier", lane: 0, tier: 1, type: "passive", maxRank: 3, cost: 1, requires: [], reqRank: 0,
        name: "Rapier Mastery", powRanks: [3, 6, 9], cooldown: 0, mpCost: 0,
        summary: "Passive · +3/+6/+9 Rapier Pow",
        description: "Refines pinpoint thrust speed and lowers post-motion delay on Rapier Sword Skills.",
    },
    {
        id: "R21", branch: "rapier", lane: 0, tier: 2, type: "active", maxRank: 3, cost: 2, requires: ["R11"], reqRank: 2,
        name: "Linear", powRanks: [16, 22, 28], cooldown: 1, mpCost: 1,
        summary: "Pow 16/22/28 · MP 1 · CD 1",
        description: "Signature single-point supersonic thrust leaving a pale-blue light trail. Requires [R11] r2. Cooldown: 1 turn.",
    },
    {
        id: "R31", branch: "rapier", lane: 0, tier: 3, type: "active", maxRank: 3, cost: 3, requires: ["R21"], reqRank: 2,
        name: "Parallel Sting", powRanks: [26, 36, 46], cooldown: 2, mpCost: 3,
        summary: "Pow 26/36/46 · MP 3 · CD 2",
        description: "Two blinding thrusts delivered simultaneously along parallel trajectories. Requires [R21] r2. Cooldown: 2 turns.",
    },
    {
        id: "R41", branch: "rapier", lane: 0, tier: 4, type: "active", maxRank: 3, cost: 4, requires: ["R31"], reqRank: 3,
        name: "Flashing Penetrator", powRanks: [44, 56, 68], cooldown: 4, mpCost: 6,
        summary: "Pow 44/56/68 · Pierce · MP 6 · CD 4",
        description: "Sonic-boom lunge that pierces heavy shields cleanly. Requires [R31] r3. Cooldown: 4 turns.",
    },
    {
        id: "R12", branch: "rapier", lane: 1, tier: 1, type: "active", maxRank: 3, cost: 1, requires: [], reqRank: 0,
        name: "Quadruple Pain", powRanks: [14, 20, 26], cooldown: 2, mpCost: 1,
        summary: "Pow 14/20/26 · 4-Hit · MP 1 · CD 2",
        description: "Four rapid diamond-pattern thrusts striking weak points. Cooldown: 2 turns.",
    },
    {
        id: "R22", branch: "rapier", lane: 1, tier: 2, type: "active", maxRank: 3, cost: 2, requires: ["R12"], reqRank: 2,
        name: "Star Splash", powRanks: [22, 30, 38], cooldown: 3, mpCost: 3,
        summary: "Pow 22/30/38 · 8-Hit · MP 3 · CD 3",
        description: "Eight-strike dazzling rapier flurry tracing a constellation of sparks. Requires [R12] r2. Cooldown: 3 turns.",
    },
    {
        id: "R32", branch: "rapier", lane: 1, tier: 3, type: "active", maxRank: 3, cost: 3, requires: ["R22"], reqRank: 2,
        name: "Crucifixion", powRanks: [30, 40, 50], cooldown: 3, mpCost: 5,
        summary: "Pow 30/40/50 · 6-Hit · MP 5 · CD 3",
        description: "Cross-shaped six-hit barrage pinning the target's guard open. Requires [R22] r2. Cooldown: 3 turns.",
    },
    {
        id: "R42", branch: "rapier", lane: 1, tier: 4, type: "active", maxRank: 3, cost: 4, requires: ["R32"], reqRank: 3,
        name: "Mother's Rosario", powRanks: [52, 66, 80], cooldown: 5, mpCost: 8,
        summary: "Pow 52/66/80 · 11-Hit OSS · MP 8 · CD 5",
        description: "Legendary 11-hit Original Sword Skill finishing with an unstoppable center thrust. Requires [R32] r3. Cooldown: 5 turns.",
    },

    {
        id: "D11", branch: "dual", lane: 0, tier: 1, type: "passive", maxRank: 3, cost: 1, requires: [], reqRank: 0,
        name: "Ambidexterity", powRanks: [4, 8, 12], cooldown: 0, mpCost: 0,
        summary: "Passive · +4/+8/+12 Dual Pow",
        description: "Unique Skill foundation allowing synchronized twin-blade combos.",
    },
    {
        id: "D21", branch: "dual", lane: 0, tier: 2, type: "active", maxRank: 3, cost: 2, requires: ["D11"], reqRank: 2,
        name: "Double Circular", powRanks: [20, 28, 36], cooldown: 2, mpCost: 3,
        summary: "Pow 20/28/36 · MP 3 · CD 2",
        description: "Charging horizontal scissor slash with both blades spinning outward. Requires [D11] r2. Cooldown: 2 turns.",
    },
    {
        id: "D31", branch: "dual", lane: 0, tier: 3, type: "stance", maxRank: 3, cost: 3, requires: ["D21"], reqRank: 2,
        name: "Cross Block", powRanks: [24, 34, 44], cooldown: 3, mpCost: 4,
        summary: "Counter Pow 24/34/44 · MP 4 · CD 3",
        description: "Lock both swords in an X-guard to deflect an incoming strike and counter. Requires [D21] r2. Cooldown: 3 turns.",
    },
    {
        id: "D41", branch: "dual", lane: 0, tier: 4, type: "active", maxRank: 3, cost: 4, requires: ["D31"], reqRank: 3,
        name: "The Eclipse", powRanks: [58, 74, 90], cooldown: 6, mpCost: 9,
        summary: "Pow 58/74/90 · 27-Hit · MP 9 · CD 6",
        description: "Ultimate 27-hit Dual Blades Sword Skill. Requires [D31] r3. Cooldown: 6 turns.",
    },
    {
        id: "D12", branch: "dual", lane: 1, tier: 1, type: "active", maxRank: 3, cost: 1, requires: [], reqRank: 0,
        name: "Dual Edge", powRanks: [16, 22, 28], cooldown: 1, mpCost: 1,
        summary: "Pow 16/22/28 · MP 1 · CD 1",
        description: "Twin-blade cross slash chaining seamlessly into a follow-up strike. Cooldown: 1 turn.",
    },
    {
        id: "D22", branch: "dual", lane: 1, tier: 2, type: "active", maxRank: 3, cost: 2, requires: ["D12"], reqRank: 2,
        name: "Blade Tempest", powRanks: [24, 32, 40], cooldown: 3, mpCost: 4,
        summary: "Pow 24/32/40 · AoE · MP 4 · CD 3",
        description: "Whirling twin-sword tempest striking clustered enemies. Requires [D12] r2. Cooldown: 3 turns.",
    },
    {
        id: "D32", branch: "dual", lane: 1, tier: 3, type: "active", maxRank: 3, cost: 3, requires: ["D22"], reqRank: 2,
        name: "Nightmare Rain", powRanks: [34, 44, 54], cooldown: 4, mpCost: 6,
        summary: "Pow 34/44/54 · 12-Hit · MP 6 · CD 4",
        description: "Twelve alternating high-speed thrusts overwhelming a single foe. Requires [D22] r2. Cooldown: 4 turns.",
    },
    {
        id: "D42", branch: "dual", lane: 1, tier: 4, type: "active", maxRank: 3, cost: 4, requires: ["D32"], reqRank: 3,
        name: "Final Switch", powRanks: [48, 62, 76], cooldown: 5, mpCost: 7,
        summary: "Pow 48/62/76 · Guard Break · MP 7 · CD 5",
        description: "Instant Switch stagger window with a twin downward cleave. Requires [D32] r3. Cooldown: 5 turns.",
    },

    {
        id: "W11", branch: "heavy", lane: 0, tier: 1, type: "passive", maxRank: 3, cost: 1, requires: [], reqRank: 0,
        name: "Heavy Blade Mastery", powRanks: [4, 8, 12], cooldown: 0, mpCost: 0,
        summary: "Passive · +4/+8/+12 Heavy Pow",
        description: "Mastery of two-handed greatswords, axes, and polearms.",
    },
    {
        id: "W21", branch: "heavy", lane: 0, tier: 2, type: "active", maxRank: 3, cost: 2, requires: ["W11"], reqRank: 2,
        name: "Whirlwind", powRanks: [18, 26, 34], cooldown: 2, mpCost: 2,
        summary: "Pow 18/26/34 · Cleave · MP 2 · CD 2",
        description: "Wide 360-degree heavy sweep knocking back clustered foes. Requires [W11] r2. Cooldown: 2 turns.",
    },
    {
        id: "W31", branch: "heavy", lane: 0, tier: 3, type: "active", maxRank: 3, cost: 3, requires: ["W21"], reqRank: 2,
        name: "Cyclone", powRanks: [28, 38, 48], cooldown: 3, mpCost: 4,
        summary: "Pow 28/38/48 · MP 4 · CD 3",
        description: "Momentum-driven spinning slash that shreds shields. Requires [W21] r2. Cooldown: 3 turns.",
    },
    {
        id: "W41", branch: "heavy", lane: 0, tier: 4, type: "active", maxRank: 3, cost: 4, requires: ["W31"], reqRank: 3,
        name: "Reaver", powRanks: [46, 60, 74], cooldown: 5, mpCost: 7,
        summary: "Pow 46/60/74 · MP 7 · CD 5",
        description: "Overhead greatsword slam unleashing a crimson fracture wave. Requires [W31] r3. Cooldown: 5 turns.",
    },
    {
        id: "W12", branch: "heavy", lane: 1, tier: 1, type: "active", maxRank: 3, cost: 1, requires: [], reqRank: 0,
        name: "Gale Thrust", powRanks: [14, 20, 26], cooldown: 1, mpCost: 0,
        summary: "Pow 14/20/26 · Reach · MP 0 · CD 1",
        description: "Extended-reach spear lunge keeping melee attackers at bay. Cooldown: 1 turn.",
    },
    {
        id: "W22", branch: "heavy", lane: 1, tier: 2, type: "active", maxRank: 3, cost: 2, requires: ["W12"], reqRank: 2,
        name: "Spiral Strike", powRanks: [22, 30, 38], cooldown: 2, mpCost: 3,
        summary: "Pow 22/30/38 · MP 3 · CD 2",
        description: "Rotational polearm thrust piercing tough hides. Requires [W12] r2. Cooldown: 2 turns.",
    },
    {
        id: "W32", branch: "heavy", lane: 1, tier: 3, type: "active", maxRank: 3, cost: 3, requires: ["W22"], reqRank: 2,
        name: "Piercing Lance", powRanks: [32, 42, 52], cooldown: 3, mpCost: 4,
        summary: "Pow 32/42/52 · Pierce · MP 4 · CD 3",
        description: "Concentrated lance surge ignoring half physical Armor. Requires [W22] r2. Cooldown: 3 turns.",
    },
    {
        id: "W42", branch: "heavy", lane: 1, tier: 4, type: "active", maxRank: 3, cost: 4, requires: ["W32"], reqRank: 3,
        name: "Lightning Flash", powRanks: [44, 58, 72], cooldown: 5, mpCost: 6,
        summary: "Pow 44/58/72 · MP 6 · CD 5",
        description: "Hypersonic spear charge crossing the battlefield in a streak of light. Requires [W32] r3. Cooldown: 5 turns.",
    },

    {
        id: "B11", branch: "defense", lane: 0, tier: 1, type: "passive", maxRank: 3, cost: 1, requires: [], reqRank: 0,
        name: "Weapon Defense", powRanks: [10, 20, 30], cooldown: 0, mpCost: 0,
        summary: "Passive · +10%/20%/30% Block",
        description: "Increases block mitigation by +10% per rank and steadies footing.",
    },
    {
        id: "B21", branch: "defense", lane: 0, tier: 2, type: "stance", maxRank: 3, cost: 2, requires: ["B11"], reqRank: 2,
        name: "Parry Timing", powRanks: [14, 20, 26], cooldown: 2, mpCost: 1,
        summary: "Deflect + Stagger · MP 1 · CD 2",
        description: "Timed parry negating an attack and forcing a 1-turn stagger window. Requires [B11] r2. Cooldown: 2 turns.",
    },
    {
        id: "B31", branch: "defense", lane: 0, tier: 3, type: "stance", maxRank: 3, cost: 3, requires: ["B21"], reqRank: 2,
        name: "Iron Guard", powRanks: [50, 60, 70], cooldown: 3, mpCost: 3,
        summary: "Halve Damage · MP 3 · CD 3",
        description: "Braces shield and weapon to halve incoming damage for 1 turn. Requires [B21] r2. Cooldown: 3 turns.",
    },
    {
        id: "B41", branch: "defense", lane: 0, tier: 4, type: "active", maxRank: 3, cost: 4, requires: ["B31"], reqRank: 3,
        name: "Immortal Object", powRanks: [100, 100, 100], cooldown: 6, mpCost: 6,
        summary: "Negate Lethal Hit · MP 6 · CD 6",
        description: "Cardinal-grade guard that completely nullifies one lethal attack. Requires [B31] r3. Cooldown: 6 turns.",
    },
    {
        id: "B12", branch: "defense", lane: 1, tier: 1, type: "active", maxRank: 3, cost: 1, requires: [], reqRank: 0,
        name: "Shield Bash", powRanks: [12, 18, 24], cooldown: 2, mpCost: 0,
        summary: "Pow 12/18/24 · Stun · MP 0 · CD 2",
        description: "Heavy shield slam interrupting enemy Sword Skills. Cooldown: 2 turns.",
    },
    {
        id: "B22", branch: "defense", lane: 1, tier: 2, type: "active", maxRank: 3, cost: 2, requires: ["B12"], reqRank: 2,
        name: "Provoke", powRanks: [0, 0, 0], cooldown: 2, mpCost: 1,
        summary: "Aggro Lock · MP 1 · CD 2",
        description: "Draws enemy focus away from low-HP allies. Requires [B12] r2. Cooldown: 2 turns.",
    },
    {
        id: "B32", branch: "defense", lane: 1, tier: 3, type: "active", maxRank: 3, cost: 3, requires: ["B22"], reqRank: 2,
        name: "Bastion Counter", powRanks: [24, 34, 44], cooldown: 3, mpCost: 3,
        summary: "Pow 24/34/44 · MP 3 · CD 3",
        description: "Absorbs impact with the tower shield and drives a shockwave bash back. Requires [B22] r2. Cooldown: 3 turns.",
    },
    {
        id: "B42", branch: "defense", lane: 1, tier: 4, type: "active", maxRank: 3, cost: 4, requires: ["B32"], reqRank: 3,
        name: "Aegis Wall", powRanks: [0, 0, 0], cooldown: 5, mpCost: 6,
        summary: "Party Barrier · MP 6 · CD 5",
        description: "Projects a hexagonal Cardinal shield shielding the entire party for 1 turn. Requires [B32] r3. Cooldown: 5 turns.",
    },
];

const NODE_BY_ID = new Map(SAO_NODES.map(n => [n.id, n]));
const NODE_BY_NAME = new Map(SAO_NODES.map(n => [n.name.toLowerCase(), n]));

export function getSaoNode(id) {
    return NODE_BY_ID.get(String(id || "").toUpperCase()) || null;
}

export function findSaoNodeByName(name) {
    const key = String(name || "").trim().toLowerCase();
    return key ? (NODE_BY_NAME.get(key) || null) : null;
}

export function getSaoBranch(branchId) {
    return SAO_BRANCHES.find(b => b.id === branchId) || SAO_BRANCHES[0];
}

// Required rank on each prerequisite node (`reqRank`: T2/T3 = 2, T4 = 3 in v7.3/v8.2).
export function requiredPrereqRank(node) {
    if (Number.isFinite(Number(node?.reqRank)) && Number(node.reqRank) > 0) {
        return Math.trunc(Number(node.reqRank));
    }
    if ((node?.requires || []).length > 0) {
        return Number(node?.tier) >= 4 ? 3 : 2;
    }
    return 0;
}

// Returns array of unmet prerequisites with current & required ranks.
export function missingRequirements(node, allNodes) {
    const reqIds = node?.requires || [];
    if (!reqIds.length) return [];
    const needRank = Math.max(1, requiredPrereqRank(node));
    const byId = new Map((allNodes || []).map(n => [n.id, n]));
    const unmet = [];
    for (const rid of reqIds) {
        const req = byId.get(rid);
        if (!req) continue;
        const reqRank = Math.max(0, Math.trunc(Number(req.rank) || (req.unlocked ? 1 : 0)));
        if (reqRank < needRank) {
            unmet.push({ id: req.id, name: req.name, curRank: reqRank, needRank });
        }
    }
    return unmet;
}

// Effective power of a multi-rank SAO node at `rank` (1-indexed; defaults to 1 preview when rank === 0).
export function effectivePower(node, rank = null) {
    const r = rank === null ? Math.max(1, Number(node?.rank) || 0) : Math.max(1, Number(rank) || 1);
    if (Array.isArray(node?.powRanks) && node.powRanks.length) {
        const idx = Math.min(node.powRanks.length - 1, Math.max(0, r - 1));
        return Number(node.powRanks[idx]) || 0;
    }
    const base = Number(node?.basePow) || 0;
    const step = Number(node?.powPerRank) || 0;
    return base + Math.max(0, r - 1) * step;
}

export function formatPowLadder(node) {
    if (Array.isArray(node?.powRanks) && node.powRanks.length) {
        return node.powRanks.join("/");
    }
    const maxR = Math.max(1, Math.trunc(Number(node?.maxRank) || 1));
    return Array.from({ length: maxR }, (_, i) => effectivePower(node, i + 1)).join("/");
}

// Computes node state ("mastered" | "unlocked" | "available" | "locked")
export function getNodeRankState(node, allNodes, skillPoints = 0) {
    const rank = Math.max(0, Math.trunc(Number(node?.rank) || (node?.unlocked ? 1 : 0)));
    const maxRank = Math.max(1, Math.trunc(Number(node?.maxRank) || 1));
    const cost = Math.max(1, Math.trunc(Number(node?.cost) || Number(node?.tier) || 1));

    if (rank >= maxRank) return "mastered";

    if (missingRequirements(node, allNodes).length > 0) return "locked";
    if (rank > 0) return skillPoints >= cost ? "available" : "unlocked";
    return skillPoints >= cost ? "available" : "locked";
}

// SAO Living World v7.3 / v8.2 formulas:
// max HP = 100 + 20*(Lv - 1), max MP = 10 + 2*(Lv - 1) (+ 10 * Mana Well rank), XP to next = 100 + 50*(Lv - 1)
export function saoMaxHpForLevel(level) {
    const lv = Math.max(1, Math.trunc(Number(level) || 1));
    return 100 + 20 * (lv - 1);
}

export function saoMaxMpForLevel(level, skillTree = null) {
    const lv = Math.max(1, Math.trunc(Number(level) || 1));
    const manaWell = skillTree?.nodes?.find(n => n.id === "M11");
    const bonus = manaWell ? Math.max(0, Math.trunc(Number(manaWell.rank) || 0)) * 10 : 0;
    return 10 + 2 * (lv - 1) + bonus;
}

export function saoXpToNext(level) {
    const lv = Math.max(1, Math.trunc(Number(level) || 1));
    return 100 + 50 * (lv - 1);
}

export function syncPassivesFromTree(sheet, skillTree, makeId = () => `pas_${Math.random().toString(36).slice(2, 9)}`) {
    if (!sheet || !Array.isArray(skillTree?.nodes)) return false;
    sheet.passives = Array.isArray(sheet.passives) ? sheet.passives : [];
    let changed = false;
    for (const n of skillTree.nodes) {
        if (n.type !== "passive") continue;
        const rank = Math.max(0, Math.trunc(Number(n.rank) || 0));
        const idx = sheet.passives.findIndex(p => p?.saoNodeId === n.id || String(p?.name || "").toLowerCase() === n.name.toLowerCase());
        if (rank > 0) {
            const desc = `Rank ${rank}/${n.maxRank} — ${n.description}`;
            if (idx === -1) {
                sheet.passives.push({ id: makeId(), name: n.name, description: desc, saoNodeId: n.id, saoRank: rank });
                changed = true;
            } else if (sheet.passives[idx].saoRank !== rank || sheet.passives[idx].description !== desc) {
                sheet.passives[idx].saoNodeId = n.id;
                sheet.passives[idx].saoRank = rank;
                sheet.passives[idx].description = desc;
                changed = true;
            }
        } else if (idx !== -1 && sheet.passives[idx].saoNodeId === n.id) {
            sheet.passives.splice(idx, 1);
            changed = true;
        }
    }
    return changed;
}

// Builds a fresh SAO Aincrad skill tree object for a character.
// `starterUnlocked` accepts node IDs (multiple occurrences increment rank up to maxRank).
export function buildSaoTree(starterUnlocked = []) {
    const rankCounts = new Map();
    for (const item of starterUnlocked) {
        if (item && typeof item === "object") {
            const id = String(item.id || "").toUpperCase();
            if (!id) continue;
            const r = item.rank != null ? Math.max(0, Math.trunc(Number(item.rank) || 0)) : (item.unlocked ? 1 : 0);
            rankCounts.set(id, Math.max(rankCounts.get(id) || 0, r));
        } else {
            const id = String(item || "").toUpperCase();
            if (!id) continue;
            rankCounts.set(id, (rankCounts.get(id) || 0) + 1);
        }
    }

    const nodes = SAO_NODES.map(n => {
        const rank = Math.min(n.maxRank, rankCounts.get(n.id) || 0);
        return {
            id: n.id,
            branch: n.branch,
            lane: n.lane,
            tier: n.tier,
            type: n.type,
            name: n.name,
            cost: n.cost,
            maxRank: n.maxRank,
            rank,
            unlocked: rank > 0,
            requires: [...n.requires],
            reqRank: n.reqRank,
            powRanks: [...n.powRanks],
            cooldown: n.cooldown,
            mpCost: n.mpCost,
            summary: n.summary,
            description: n.description,
        };
    });
    return {
        mode: "sao",
        generated_tiers: 4,
        nodes,
    };
}

// True when a tree uses the structured SAO Aincrad layout.
export function isSaoTree(tree) {
    return tree?.mode === "sao" || (Array.isArray(tree?.nodes) && tree.nodes.some(n => !!n.branch));
}

// SAO HP bar color band:
// Green (> 50%), Amber/Yellow (21%..50%), Crimson Red (<= 20%).
export function saoHpBand(value, max) {
    const m = Number(max);
    const v = Number(value);
    if (!Number.isFinite(m) || m <= 0 || !Number.isFinite(v)) return "green";
    const pct = (v / m) * 100;
    if (pct <= 20) return "red";
    if (pct <= 50) return "yellow";
    return "green";
}

// Format rank pips as "●○○" for compact display or tooltips.
export function formatRankPips(rank, maxRank) {
    const m = Math.max(1, Math.trunc(Number(maxRank) || 1));
    const r = Math.max(0, Math.min(m, Math.trunc(Number(rank) || 0)));
    return "●".repeat(r) + "○".repeat(m - r);
}

// Parse text spend command like: 'spend 1 SP on S11' or 'spend 2 sp on [S21]'
export function parseSpendCommand(text) {
    const m = String(text || "").match(/spend\s+(\d+)\s*sp\s+on\s+\[?([a-z0-9_-]+)\]?/i);
    if (!m) return null;
    return {
        amount: Math.max(1, Math.trunc(Number(m[1]) || 1)),
        nodeId: m[2].toUpperCase(),
    };
}
