// SAO Quick Battle action journal — the persistent chronological combat
// history. One journal per campaign (data.saoCampaign.quickBattleJournal):
// encounters[] each hold ordered, immutable events; narration consumes them.
//
// THE CONTRACT (Part V of the directive):
// - Every quick round appends real computed results (damage dealt, HP before/
//   after, MP spent, cooldown applied, statuses, defeats, XP).
// - Events are immutable once committed (append-only; rollback is the only
//   path that removes them, via the pre-round snapshot).
// - Un-narrated events inject into the next NORMAL generation as
//   [SAO QUICK BATTLE HISTORY — ALREADY RESOLVED]; after that generation the
//   events are marked narrated and never re-injected or re-executed.
// - Unique event ids + round numbers give idempotency: a duplicate commit
//   request for the same round is rejected, so a repeated generation or a
//   reopened chat can never double-execute an action.

let _seq = 0;
function nextEventId() {
    _seq += 1;
    return `qb_${Date.now().toString(36)}_${_seq.toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function newEncounterId() {
    return `enc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

// The journal accessor — attaches to the SAO campaign record.
export function ensureJournal(saoCampaign) {
    if (!saoCampaign || typeof saoCampaign !== "object") return null;
    if (!Array.isArray(saoCampaign.quickBattleJournal)) saoCampaign.quickBattleJournal = [];
    return saoCampaign.quickBattleJournal;
}

export function activeEncounter(journal) {
    if (!Array.isArray(journal)) return null;
    return journal.find(e => e.status === "active") || null;
}

export function encounterById(journal, id) {
    if (!Array.isArray(journal)) return null;
    return journal.find(e => e.encounterId === id) || null;
}

// Begin (or resume) an encounter. Idempotent: a resumed encounter keeps its
// id, round count and events.
export function beginEncounter(journal, { location = "", era = "", lane = "" } = {}) {
    const existing = activeEncounter(journal);
    if (existing) return existing;
    const enc = {
        encounterId: newEncounterId(),
        location, era, lane,
        startedAt: Date.now(),
        completedAt: null,
        rounds: 0,
        status: "active",        // active | complete | defeated
        events: [],
        narrationStatus: "pending", // pending | narrated
        narratedAt: null,
        summary: { xpGained: 0, colGained: 0, drops: [] },
    };
    journal.push(enc);
    return enc;
}

// Commit one ROUND of events (player + allies + enemies + upkeep, already
// resolved by the engine). Idempotency: a round number already present in
// this encounter is rejected — an action resolves exactly once.
export function commitRound(encounter, roundNumber, events) {
    if (!encounter || !Array.isArray(events)) return { ok: false, reason: "bad_args" };
    if (encounter.rounds >= roundNumber) {
        return { ok: false, reason: "duplicate_round", have: encounter.rounds };
    }
    for (const ev of events) {
        encounter.events.push({
            eventId: nextEventId(),
            round: Math.max(0, Math.trunc(Number(roundNumber) || 0)),
            narrated: false,
            ...ev,
        });
    }
    encounter.rounds = Math.max(encounter.rounds, Math.trunc(Number(roundNumber) || 0));
    return { ok: true, committed: events.length };
}

// Close an encounter (all foes defeated / party wiped / user ended it).
export function completeEncounter(encounter, { outcome = "complete", xp = 0, col = 0, drops = [] } = {}) {
    if (!encounter) return { ok: false };
    encounter.status = outcome === "defeated" ? "defeated" : "complete";
    encounter.completedAt = Date.now();
    encounter.summary.xpGained = clamp(encounter.summary.xpGained + xp);
    encounter.summary.colGained = clamp(encounter.summary.colGained + col);
    encounter.summary.drops = encounter.summary.drops.concat(drops || []);
    return { ok: true };
}

function clamp(n) { return Math.max(0, Math.trunc(Number(n) || 0)); }

// Events not yet narrated across all encounters (oldest first).
export function pendingNarration(journal) {
    if (!Array.isArray(journal)) return [];
    return journal.filter(e => e.narrationStatus === "pending");
}

export function pendingEvents(journal) {
    const out = [];
    for (const enc of pendingNarration(journal)) {
        for (const ev of enc.events) out.push({ encounter: enc, event: ev });
    }
    return out;
}

export function markNarrated(journal, { encounterIds = null } = {}) {
    const targets = encounterIds ? journal.filter(e => encounterIds.includes(e.encounterId)) : pendingNarration(journal);
    const ids = [];
    for (const enc of targets) {
        enc.narrationStatus = "narrated";
        enc.narratedAt = Date.now();
        for (const ev of enc.events) ev.narrated = true;
        ids.push(enc.encounterId);
    }
    return ids;
}

// The injection block for delayed narration (Part VI). Chronological, compact,
// with the hard rules the narrator must obey.
export function buildNarrationBlock(journal, { limit = 0 } = {}) {
    const pend = pendingNarration(journal);
    if (!pend.length) return "";
    const lines = [];
    lines.push("[SAO QUICK BATTLE HISTORY — ALREADY RESOLVED]");
    lines.push("The following quick battle actions were already mechanically resolved by Game Manager. They are recorded history, not pending attacks.");
    lines.push("NARRATE THEM IN ORDER as a coherent SAO scene: stage each action physically, keep character voices, show enemy reactions and momentum shifts, and end at the recorded outcome.");
    lines.push("DO NOT: reroll or recalculate damage; add actions that never occurred; heal/revive anyone the record shows damaged or defeated; skip ally or enemy turns; describe a skill as missing when the record shows it landed.");
    for (const enc of pend) {
        lines.push("");
        lines.push(`— Encounter ${enc.encounterId}${enc.location ? ` at ${enc.location}` : ""} · ${enc.rounds} round(s) · ${enc.status}${enc.completedAt ? "" : " (still open)"}`);
        let lastRound = -1;
        const events = limit > 0 ? enc.events.slice(-limit) : enc.events;
        for (const ev of events) {
            if (ev.round !== lastRound) { lines.push(`Round ${ev.round}:`); lastRound = ev.round; }
            lines.push(`  ${eventLine(ev)}`);
        }
        if (enc.status !== "active" && enc.summary) {
            const bits = [];
            if (enc.summary.xpGained) {
                bits.push(`+${enc.summary.xpGained} XP${enc.summary.xpApplied === false ? " recorded (progression disabled)" : " applied"}`);
                if (enc.summary.levelsGained) bits.push(`level +${enc.summary.levelsGained} → Lv ${enc.summary.newLevel}`);
            }
            if (enc.summary.colGained) bits.push(`¤ ${enc.summary.colGained}`);
            if (enc.summary.drops?.length) bits.push(`drops: ${enc.summary.drops.map(drop => typeof drop === "string" ? drop : `${drop.qty || 1}× ${drop.name || "item"}`).join(", ")}`);
            if (bits.length) lines.push(`  Outcome: ${enc.status} — ${bits.join(" · ")}`);
        }
    }
    lines.push("");
    lines.push("After narrating the history above, continue with the user's newest instruction at the correct chronological point. The final HUD you print must reflect this committed state.");
    return lines.join("\n");
}

function eventLine(ev) {
    const who = ev.actor || ev.who || "?";
    if (ev.action === "upkeep") {
        const mpChange = Number.isFinite(ev.mpBefore) && Number.isFinite(ev.mpAfter)
            ? ` · MP ${ev.mpBefore}→${ev.mpAfter}`
            : "";
        return `· End-of-round upkeep${mpChange}${ev.mpRegen ? ` · regen +${ev.mpRegen}${ev.guarded ? " (guarded)" : ""}` : ""}`;
    }
    const skill = ev.skillName ? ` uses ${ev.skillName}${ev.rank ? ` r${ev.rank}` : ""}` : "";
    const tgt = ev.targetName ? ` → ${ev.targetName}` : "";
    const num = Number.isFinite(ev.damage) ? ` · ${ev.damage} dmg (${ev.hpBefore}→${ev.hpAfter} HP)` : "";
    const heal = Number.isFinite(ev.healing) ? ` · heals ${ev.healing} (${ev.hpBefore}→${ev.hpAfter})` : "";
    const pow = Number.isFinite(ev.pow) ? ` · Pow ${ev.pow}` : "";
    const cd = ev.cooldownApplied ? ` · CD ${ev.cooldownApplied}` : "";
    const mp = Number.isFinite(ev.mpSpent) ? ` · ${ev.mpSpent} MP` : "";
    const st = ev.statusApplied ? ` · status ${ev.statusApplied}` : "";
    const move = ev.move ? ` · ${ev.move}` : "";
    const note = ev.notes?.length ? ` (${ev.notes.join(", ")})` : "";
    const detail = ev.detail ? ` · ${ev.detail}` : "";
    const def = ev.defeated ? ` — ${ev.targetName || ev.actor} DEFEATED` : "";
    return `· ${who}${skill}${tgt}${move}${pow}${num}${heal}${mp}${cd}${st}${note}${detail}${def}`;
}

// Round card model (ui/roundCard.js shape) for a quick round, so the DOM
// reuses the generic card renderer.
export function roundCardsFor(journal, encounter) {
    const groups = [];
    for (let r = 1; r <= encounter.rounds; r++) {
        const evs = encounter.events.filter(e => e.round === r);
        if (!evs.length) continue;
        const items = [];
        for (const ev of evs) {
            if (ev.action === "upkeep") continue;
            items.push({ who: ev.actor, text: eventChipText(ev), tone: eventTone(ev), hint: ev.detail });
        }
        const playerActions = evs.filter(e => !["enemy", "enemy_skip", "tell", "upkeep"].includes(e.action)).length;
        const enemyActions = evs.filter(e => e.action === "enemy").length;
        groups.push({
            result: `Round ${r}`,
            who: encounter.location || "SAO Quick Battle",
            move: playerActions + enemyActions > 0
                ? `Your actions: ${playerActions} · Enemy attacks: ${enemyActions}`
                : `${evs.length} events`,
            story: eventLine(evs.find(e => e.action !== "upkeep") && evs.find(e => e.action !== "tell" && e.action !== "upkeep") || evs[0]),
            effects: [{ who: "Round", items }],
        });
    }
    return { groups, over: encounter.status !== "active", round: encounter.rounds };
}

// One chip's text: what happened, to whom, with which roll outcome.
function eventChipText(ev) {
    if (ev.action === "tell") return String(ev.detail || "telegraphs next round").replace(/^[^:]*:\s*/, "");
    if (ev.action === "enemy_skip") return `cannot act (${ev.detail || ""})`;
    if (ev.miss) return `MISS — ${ev.targetName || "target"} dodges`;
    if (ev.defeated) return `${ev.damage} damage — ${ev.targetName} DEFEATED`;
    if (Number.isFinite(ev.damage)) {
        const tag = ev.crit ? " (CRIT ×2!)" : ev.glance ? " (glancing, half damage)" : "";
        return `${ev.damage} damage → ${ev.targetName || ""}${tag}`;
    }
    if (Number.isFinite(ev.healing)) return `heals ${ev.healing} HP`;
    return `${ev.skillName || ev.move || "action"}`;
}

function eventTone(ev) {
    if (ev.action === "enemy" || ev.action === "enemy_skip") return "bad";
    if (ev.action === "tell") return "info";
    if (ev.miss) return "bad";
    if (ev.defeated || ev.crit) return "good";
    return ev.action === "skill" ? "good" : "info";
}

// Compact status line for the HUD injection (current encounter state).
export function journalStatusLine(journal) {
    const enc = activeEncounter(journal);
    const pend = pendingNarration(journal).length;
    if (!enc && !pend) return "";
    const parts = [];
    if (enc) parts.push(`active encounter ${enc.encounterId} · round ${enc.rounds + 1}`);
    if (pend) parts.push(`${pend} completed encounter(s) awaiting narration`);
    return `Quick Battle: ${parts.join(" · ")}`;
}
