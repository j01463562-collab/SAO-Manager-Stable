// Persistent, JavaScript-owned transient combat state for SAO Quick Battle.
// This is deliberately separate from the story/HUD `statuses` array: the
// parser may replace HUD statuses after a narrated turn, while these values
// must survive every bolt-on round until their engine duration expires.

function cleanStatus(status) {
    if (!status || typeof status !== "object") return null;
    const name = String(status.name || "").trim().toUpperCase();
    const rawRounds = status.rounds ?? status.duration ?? status.saoDuration;
    const rounds = Math.max(0, Math.trunc(Number(rawRounds) || 0));
    const persistent = status.persistent === true || (rawRounds == null && /^(?:v73|v82|sao)_combat$/i.test(String(status.saoSource || "")));
    if (!name || (!persistent && rounds <= 0)) return null;
    return { name, rounds, note: String(status.note || status.effect || ""), ...(persistent ? { persistent: true } : {}) };
}

export function readSaoQuickRuntime(sheet) {
    const runtime = sheet?.saoQuickRuntime && typeof sheet.saoQuickRuntime === "object"
        ? sheet.saoQuickRuntime
        : {};
    const sheetCombatStatuses = Array.isArray(sheet?.statuses)
        ? sheet.statuses.filter(status => /^(?:v73|v82|sao)_combat$/i.test(String(status?.saoSource || "")))
        : [];
    const sourceStatuses = runtime.initialized === true
        ? (Array.isArray(runtime.statuses) ? runtime.statuses : [])
        : (Array.isArray(runtime.statuses) && runtime.statuses.length ? runtime.statuses : sheetCombatStatuses);
    const statuses = sourceStatuses.map(cleanStatus).filter(Boolean);
    const telegraph = runtime.telegraph && typeof runtime.telegraph === "object"
        && String(runtime.telegraph.name || "").trim()
        ? {
            name: String(runtime.telegraph.name).trim(),
            pow: Math.max(0, Math.trunc(Number(runtime.telegraph.pow) || 0)),
        }
        : null;
    return {
        statuses,
        telegraph,
        defeatRecorded: !!runtime.defeatRecorded,
    };
}

export function writeSaoQuickRuntime(sheet, combatant, { includeTelegraph = false } = {}) {
    if (!sheet || typeof sheet !== "object" || !combatant || typeof combatant !== "object") return null;
    const previous = readSaoQuickRuntime(sheet);
    const statuses = Array.isArray(combatant.statuses)
        ? combatant.statuses.map(cleanStatus).filter(Boolean)
        : [];
    const telegraphSource = includeTelegraph ? combatant.telegraph : previous.telegraph;
    const telegraph = telegraphSource && typeof telegraphSource === "object"
        && String(telegraphSource.name || "").trim()
        ? {
            name: String(telegraphSource.name).trim(),
            pow: Math.max(0, Math.trunc(Number(telegraphSource.pow) || 0)),
        }
        : null;
    sheet.saoQuickRuntime = {
        statuses,
        telegraph,
        defeatRecorded: combatant.defeatRecorded !== undefined ? !!combatant.defeatRecorded : previous.defeatRecorded,
        initialized: true,
    };
    return sheet.saoQuickRuntime;
}
