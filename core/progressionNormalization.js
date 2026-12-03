// Canonical shape for persisted character progression. SAO NPC sheets may
// intentionally have unknown levels; preserve that fact across chat reloads.
export function normalizeProgressionRecord(value) {
    const p = value && typeof value === "object" && !Array.isArray(value) ? value : {};
    const unknownLevel = p.level_known === false && (p.level === null || p.level === undefined);
    return {
        level: unknownLevel ? null : Math.max(1, Math.trunc(Number(p.level) || 1)),
        ...(p.level_known !== undefined ? { level_known: !!p.level_known } : {}),
        exp: Math.max(0, Math.trunc(Number(p.exp) || 0)),
        skill_points: Math.max(0, Math.trunc(Number(p.skill_points) || 0)),
        ...(p.attr_points !== undefined ? { attr_points: Math.max(0, Math.trunc(Number(p.attr_points) || 0)) } : {}),
    };
}
