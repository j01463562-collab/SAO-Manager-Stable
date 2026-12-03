// SAO Living World v8.2.0 canonical constants, eras, lanes, clocks,
// currencies, mode dials, and identity helpers.
// Grounded strictly in SAO_Living_World_v8.2.0.json (Level 1 authority).

export const SAO82_CARD_VERSION = "8.2.0";

export const SAO82_LANES = {
    MAIN: { id: "MAIN", label: "Main Spine (2022–2026)", defaultWorld: "Aincrad", currency: "col", clock: "AST" },
    PROG: { id: "PROG", label: "Progressive (Floor-by-Floor)", defaultWorld: "Aincrad", currency: "col", clock: "AST" },
    GGOA: { id: "GGOA", label: "GGO Alternative (Squad Jam)", defaultWorld: "Gun Gale Online", currency: "credits", clock: "JST" },
    CR: { id: "CR", label: "Clover's Regret (Asuka Empire)", defaultWorld: "Asuka Empire", currency: "mon", clock: "JST" },
    OS: { id: "OS", label: "Ordinal Scale (Augmented Reality)", defaultWorld: "Tokyo / Augma AR", currency: "yen", clock: "JST" },
    SUPP: { id: "SUPP", label: "Supplementary / Side Stories", defaultWorld: "Aincrad", currency: "col", clock: "AST" },
};

export const SAO82_ERA_CODES = {
    "SAO-00": { code: "SAO-00", name: "Beta & Launch Day", lane: "MAIN", world: "Aincrad", currency: "col", clock: "AST" },
    "SAO-AIN-01": { code: "SAO-AIN-01", name: "Early Aincrad (F1–F25)", lane: "PROG", world: "Aincrad", currency: "col", clock: "AST" },
    "SAO-AIN-02": { code: "SAO-AIN-02", name: "Mid Aincrad (F26–F60)", lane: "MAIN", world: "Aincrad", currency: "col", clock: "AST" },
    "SAO-AIN-03": { code: "SAO-AIN-03", name: "Late Aincrad & Clear (F61–F75)", lane: "MAIN", world: "Aincrad", currency: "col", clock: "AST" },
    "SAO-ALO-01": { code: "SAO-ALO-01", name: "Fairy Dance", lane: "MAIN", world: "ALfheim Online", currency: "Yuril", clock: "JST" },
    "SAO-ALO-02": { code: "SAO-ALO-02", name: "New Aincrad & Calibur", lane: "MAIN", world: "ALfheim Online", currency: "Yuril", clock: "JST" },
    "SAO-PB": { code: "SAO-PB", name: "Phantom Bullet", lane: "MAIN", world: "Gun Gale Online", currency: "credits", clock: "JST" },
    "SAO-MR": { code: "SAO-MR", name: "Mother's Rosario", lane: "MAIN", world: "ALfheim Online", currency: "Yuril", clock: "JST" },
    "SAO-OS": { code: "SAO-OS", name: "Ordinal Scale", lane: "OS", world: "Tokyo / Augma AR", currency: "yen", clock: "JST" },
    "SAO-ALC-01": { code: "SAO-ALC-01", name: "Alicization — Rulid & Academy", lane: "MAIN", world: "Underworld", currency: "shia", clock: "HEC" },
    "SAO-ALC-02": { code: "SAO-ALC-02", name: "Alicization — Central Cathedral", lane: "MAIN", world: "Underworld", currency: "shia", clock: "HEC" },
    "SAO-ALC-03": { code: "SAO-ALC-03", name: "Alicization — War of Underworld", lane: "MAIN", world: "Underworld", currency: "shia", clock: "HEC" },
    "SAO-ALC-04": { code: "SAO-ALC-04", name: "Moon Cradle", lane: "MAIN", world: "Underworld", currency: "shia", clock: "HEC" },
    "SAO-UR-01": { code: "SAO-UR-01", name: "Unital Ring — Convergence", lane: "MAIN", world: "Unital Ring", currency: "barter", clock: "JST" },
    "SAO-UR-02": { code: "SAO-UR-02", name: "Unital Ring — Expansion", lane: "MAIN", world: "Unital Ring", currency: "barter", clock: "JST" },
    "GGOA-01": { code: "GGOA-01", name: "Squad Jam 1", lane: "GGOA", world: "Gun Gale Online", currency: "credits", clock: "JST" },
    "GGOA-02": { code: "GGOA-02", name: "Squad Jam 2", lane: "GGOA", world: "Gun Gale Online", currency: "credits", clock: "JST" },
    "GGOA-03": { code: "GGOA-03", name: "Squad Jam 3", lane: "GGOA", world: "Gun Gale Online", currency: "credits", clock: "JST" },
    "GGOA-04": { code: "GGOA-04", name: "Squad Jam 4", lane: "GGOA", world: "Gun Gale Online", currency: "credits", clock: "JST" },
    "GGOA-05": { code: "GGOA-05", name: "Squad Jam 5+", lane: "GGOA", world: "Gun Gale Online", currency: "credits", clock: "JST" },
    "CR-01": { code: "CR-01", name: "Clover's Regret I", lane: "CR", world: "Asuka Empire", currency: "mon", clock: "JST" },
    "CR-02": { code: "CR-02", name: "Clover's Regret II", lane: "CR", world: "Asuka Empire", currency: "mon", clock: "JST" },
    "CR-03": { code: "CR-03", name: "Clover's Regret III", lane: "CR", world: "Asuka Empire", currency: "mon", clock: "JST" },
};

export const SAO82_QUEST_STATUSES = [
    "accepted",
    "attempted",
    "partial",
    "complete",
    "failed",
    "abandoned",
    "disputed",
];

export const SAO82_MODE_DIALS = {
    difficulty: ["Standard", "Hard", "HELL"],
    agency: ["Standard", "Co-Pilot", "Strict Agency"],
    voice: ["Standard", "First Person", "Storyteller"],
    naming: ["Standard", "Eco"],
    track: ["Isolated", "Linked", "Custom"],
};

const GENERIC_PLAYER_ALIAS_RE = /^(?:you|yourself|the\s+player|player|protagonist|mc|unnamed\s+player)$/i;

export function isGenericPlayerAlias(name) {
    const raw = String(name || "").trim();
    return !raw || GENERIC_PLAYER_ALIAS_RE.test(raw);
}

/**
 * Resolves the authoritative coin unit for the given era/lane/world without
 * ever converting currencies across worlds (per card entry [SOC] id=2725).
 */
export function currencyForEraOrLane(eraCode = "", lane = "", world = "") {
    const cleanCode = String(eraCode || "").trim().toUpperCase();
    if (SAO82_ERA_CODES[cleanCode]) return SAO82_ERA_CODES[cleanCode].currency;

    const cleanWorld = String(world || "").trim().toLowerCase();
    if (/unital\s*ring|\bur\b/.test(cleanWorld)) return "barter";
    if (/underworld|centoria|rulid|dark territory/.test(cleanWorld)) return "shia";
    if (/alfheim|alo|svart|jotunheimr/.test(cleanWorld)) return "Yuril";
    if (/gun gale|ggo|sbc glocken/.test(cleanWorld)) return "credits";
    if (/asuka|clover/.test(cleanWorld)) return "mon";
    if (/real\s*world|tokyo|japan|hospital|kanda|dicey|augma/.test(cleanWorld)) return "yen";
    if (/aincrad|sao/.test(cleanWorld)) return "col";

    const cleanLane = String(lane || "").trim().toUpperCase();
    if (SAO82_LANES[cleanLane]) return SAO82_LANES[cleanLane].currency;

    if (/^SAO-ALO|^SAO-MR/.test(cleanCode)) return "Yuril";
    if (/^SAO-PB|^GGOA/.test(cleanCode)) return "credits";
    if (/^SAO-ALC/.test(cleanCode)) return "shia";
    if (/^SAO-UR/.test(cleanCode)) return "barter";
    if (/^CR-/.test(cleanCode)) return "mon";
    if (/^SAO-OS/.test(cleanCode)) return "yen";
    return "col";
}

export function walletKeyForCampaign(era = {}, location = {}) {
    const lane = String(era?.lane || "").trim().toUpperCase() || "MAIN";
    const code = String(era?.code || "").trim() || String(location?.world || "SAO").trim();
    return `${lane}:${code}`;
}

export function isRealWorldLocation(world = "") {
    return /real\s*world|tokyo|japan|hospital|augma/i.test(String(world || ""));
}
