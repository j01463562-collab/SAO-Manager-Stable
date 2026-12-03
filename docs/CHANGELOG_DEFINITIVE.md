# Changelog — SAO Game Manager Definitive Edition

## 2.1.4 — UI Bootstrap Isolation and Deep Error Scan

- Built from the exact uploaded v2.1.2 UI Fix ZIP baseline.
- Reduced the root entry point to four essential static imports.
- Mounts the floating window and settings drawer before dynamically importing the rest of the extension.
- Waits for SillyTavern APP_INITIALIZED; native DOM-ready fallback no longer requires jQuery.
- Adds HTTP-aware template loading and required-element checks.
- Adds emergency open/close controls so the user can access the panel if the main UI module fails.
- Isolates each module import and initialization step; reports the exact failure in the mounted UI and console.
- Normalizes malformed legacy settings before the settings UI reads them.
- Adds checks for every dynamic import path and every extension-local or SillyTavern host-relative import.
- Adds package tests for UI lifecycle, mount selectors, template structure, and fail-safe controls.
- Leaves the supplied v8.2 card and existing gameplay modules unchanged.

## 2.1.6 — Quick Battle interception hardening

- Hardened every host-script named import on the interception path (`saveChatConditional` in inject/quickBattle.js + inject/saoQuickBattle.js, `system_message_types` in inject/bondLine.js): a missing export on older SillyTavern builds previously failed the module import — and with it the WHOLE generate-interceptor chain, so bolt-ON turns silently fell through to the story LLM. All three now resolve lazily with safe fallbacks.
- `core/uiStartup.js` now starts via an 8-second timeout fallback when the host never emits APP_INITIALIZED/APP_READY to a late listener, so the Quick Battle hooks always register.
- `initInterceptor()` logs registration to the console and exposes `window.__gmInterceptorCheck()` for a one-call armed/missing report.
- `initSaoQuickBattle()` logs initialization so the hook chain is visible in the browser console.
- Added `download/sao_gm_fix/quickbattle-diagnostic.js` — a paste-into-console script that checks every link the bolt needs (module load, gmInterceptor global, event API, settings flags, chat mode, bolt state, live enemies, player sheet) and prints a ✔/✘ report.
- npm test: 117/117 pass; npm run build: PASS (unchanged behavior for healthy installs).

## 2.1.7 — THE bolt fix (root cause found and corrected)

**Bug:** with the SAO Quick Battle bolt ON, sending a combat action still went to the
story LLM instead of resolving mechanically.

**Root cause (verified against SillyTavern's own script.js):** inside `Generate()`,
SillyTavern emits `GENERATION_AFTER_COMMANDS` **before** the user message is added to
the chat (`sendMessageAsUser` → `MESSAGE_SENT`), and runs the generate interceptors
only after both. The extension resolved quick rounds in the `GENERATION_AFTER_COMMANDS`
handler — at which point `_pendingSao` was still null (the user's action had not been
captured yet, because `MESSAGE_SENT` had not fired). So the round was never resolved,
the interceptor found no result, never aborted, and the story model was called. The
same ordering exists in ST 1.12.6 and the current release branch — the feature could
never work for normal sends as wired.

**Fix:** `saoQuickInterceptor` now resolves the round itself when it finds a pending
action without a result (by then the user message exists in the chat, which is exactly
what its `userMsgId === chat.length - 1` guard checks). Rejected actions still fall
through to the story model; no-sheet/no-live-foes turns still stand aside (e.g. after
the fight is over, the model narrates the aftermath).

Also hardened the reply path: initialize `data.saoCampaign` defensively, guard
`roundCardsFor` against a missing encounter, and tolerate hosts that don't expose
`addOneMessage`.

Proven in a SillyTavern replica harness (same event names, awaited emitter, exact
`Generate()` order): bolt ON → send → generation aborted, no LLM call, HP applied to
sheets, quick reply posted; a 3-round fight resolves entirely in JS with +XP on
victory and zero LLM calls until the fight ends.

## 2.1.8 — natural attack text + the target button

**Why typed attacks still said "Not a quick battle action":** the action parser
only accepted verb-first commands ("Strike X", "Attack X", "Use [skill] on X").
Anything a person actually types in roleplay — "I attack the kobold with my
sword", "I swing my sword at the sentinel", "I'll attack now" — parsed as
dialogue, and the quick battle stood aside for the LLM. The skill button worked
because it writes an exactly-formatted command into the send bar.

**Parser widening (core/saoCombat/saoActionParser.js):** subject prefixes
("I", "I'll", "we"), first-person verb forms, more attack verbs (slash, stab,
chop, slice, cleave, bash, punch, kick, lunge, charge, assault), weapon-then-
target forms ("I stab my dagger at the goblin" -> target "goblin"), and a
natural-language fallback that finds an attack verb anywhere in the message and
extracts the target from the prepositional phrase. Ordinary roleplay ("I greet
the shopkeeper", "I head to the market") stays dialogue — it never consumes a
round and still goes to the story model.

**Target button (new, inject/saoQuickBattle.js + style.css):** a crosshair next
to the bolt by the send bar. It lists the Game Manager's live enemies — the same
sheets the quick-battle engine fights (saoActive, HP > 0). Clicking a foe
completes the pending command in the send bar: an empty bar becomes "Strike
against <foe>", a skill command ("Use Sonic Leap [S21] — ") gains the target,
and an existing target clause is replaced. The list refreshes on chat change,
state change, and inputbar mount.

Proven in the SillyTavern replica harness: typed natural attack, skill-button
phrase, and target-button phrase all abort the generation with zero LLM calls;
plain dialogue still falls through to the model (1 call). Suite: 119/119.

## 2.1.9 — enemy turns, crits, misses, and the card that reads like a battle

**Why it felt like the enemies never fought:** they did — the engine resolved
their attacks and your HP dropped — but the round card printed them as bare
"8 damage" chips with no attacker, no target, no move name. The same fight that
the engine was running read as if only you acted. Alongside that: nothing in
the code ever rolled a critical hit (the ×2 multiplier existed in the math but
no one called it), every attack landed 100% of the time, and a ×2 shared-HP
group sheet attacked only once per round instead of once per member.

**Attack roll layer (saoCombatMath.rollAttackTier):** every attack now rolls
once. Player attacks: 10% CRIT (Pow ×2 before armor), 84% hit, 6% glancing
blow (half damage), 10% miss ("X dodges!"). Enemy attacks: 5% CRIT, 79% hit,
6% glance, 15% miss. A HIDDEN attacker auto-crits (sneak attack), and a
combatant's `crt` points add +1% crit each. The roll is seeded-rng testable:
10k-roll statistical tests pin 10%/5% crit and 15% enemy miss rates.

**Group foes act per member:** a shared-HP group sheet with saoGroupCount N
attacks N times per round, each labeled "Ruin Kobold Sentinels (#1)", "(#2)" —
both attacks in your card, both subtracting from your HP. The telegraph row
reads "winds up: <move> (Pow N) next round".

**The card now reads like a battle log:** every row is "<attacker> — <result>
→ <target>" with CRIT ×2!, glancing, MISS tags, and the round header shows
"Your actions: N · Enemy attacks: M" so enemy attacks no longer count as your
actions.

**Turn discipline (unchanged, now visible):** one player message = one player
action = one round (your action, allies' basic strikes, N enemy attacks,
upkeep). You cannot act twice in a round because each message resolves
exactly one intent; the enemy phase runs after your action every round.

Verified in the SillyTavern replica harness: a 4-round fight against a ×2
group — player HP 64→48→40→40 (enemies hitting every round), enemy pool
38→23→8→0, victory +XP on the killing blow, the next message standing aside
once the field is clear. Suite: 125/125 (6 new tests: statistical crit/miss,
glance damage, group ×N, card attribution).

## 2.2.0 — enemies are never merged: ×N expands into individually targetable foes

**The change:** "Ruin Kobold Sentinels ×2" on the story HUD used to become ONE
enemy sheet with a shared HP pool — you could not choose which target to
attack, because there was only one target. Now ×N expands at parse time into
N separate sheets — "Ruin Kobold Sentinels A" and "Ruin Kobold Sentinels B" —
each with its own HP bar, each targetable by name ("attack Sentinel B"), by
letter ("attack B"), or via the crosshair pick list. Never merged again.

- **Parser** (sao82HudParser.parseCombatFoesLine): a "Name ×N" foes entry
  expands into N foe objects, letter-suffixed A, B, C … (AA after Z), all
  carrying the same listed stats. The "shared" keyword is now ignored — the
  pool semantic is gone.
- **Enemy sync** (sao82EnemySync): the shared-pool merge lookup and HP Pool
  trait are removed; legacy merged sheets from old chats are normalized back
  into individuals (pool flags cleared, ×N chip gone) on their next resync.
- **Targeting** (driver.findTarget): full name, short name ("Sentinels B"),
  or bare letter suffix ("B") all pick that exact foe. Attacking a dead foe
  is rejected with "No live target matches … — pick a live foe" instead of
  silently striking a different enemy.
- **Per-foe turn order:** each live foe sheet acts once per round, its row
  attributed by name. With two sentinels you see two attack rows.
- **Victory accounting:** the victory card lists every foe defeated during
  the encounter, and XP already earned from kills carries through a party
  defeat (paid out at the next victory, then cleared — never granted twice).

Old chats with an already-merged sheet: it keeps working (it still acts per
member) until the story HUD next syncs, at which point the sheet splits into
individuals.

Suite: 127/127. New tests: two individually named foes keep independent HP;
targeting by full name / short name / letter picks the individual; the ×2
Foes line expands into two sheets (previously asserted the merged pool).
