# SAO Living World v8.2.0 Integration Report

## 1. Compatibility Assessment (`SAO_Living_World_v8.2.0.json`)

**Result: The uploaded card passes adapter detection and canonical HUD smoke tests. ZERO edits were made to `SAO_Living_World_v8.2.0.json`.**

Inspection of the authoritative `Sword Art Online RPG - The Living World` v8.2.0 character card confirms that the card already embeds:
- `GAME MANAGER V1.76 INTEGRATION CONTRACT`
- `GAME MANAGER SAO INTEROP`
- `SAO QUICK BATTLE INTEGRATION CONTRACT (v8.2.0 — Game Manager 1.77)`
- Canonical `### WORLD STATE ###`, `### ⚔ COMBAT ###`, `🌳 SKILL TREE`, and `CAMPAIGN SAVE` blocks

The adapter recognizes the card and successfully parses the canonical HUD examples tested below. This smoke test does not certify every world rule, every optional feature, or live browser behavior.

---

## 2. Verified v8.2.0 Protocol Mappings

| v8.2 Card Element | Definitive Edition Handling |
| :--- | :--- |
| **Card Detection** | `worldRegistry.js` scans `name`, `character_version`, `description`, `system_prompt`, `first_mes` against v8.2 markers and auto-selects `sao_living_world` mode only when user hasn't set an explicit mode. |
| **Player Identity** | Extracts `Identity: <Name> · Lv ... · XP ... · SP ... \| <Role> · Kit: ...` (or `— Kit: ...`). Rejects `"you"` / `"Player"` placeholders and adopts legacy `"you"` sheets onto the real character name. |
| **Dual Clocks & Transit** | Parses `AST`, `HEC`, and `UW: <Underworld clock>` in `Day:` lines plus `[In Transit: ...]` location banners. |
| **Era & Lane Currencies** | Maps all 18 v8.2 era codes (`SAO-AIN-01..03`, `SAO-ALO-01..02`, `GGO-*`, `GGOA-*`, `SAO-OS`, `SAO-ALC-01..03`, `CR-01`, `SAO-UR-01..02`) to lane-isolated wallets (`col`, `Yuril`, `credits`, `shia`, `mon`, `yen`, `barter`). |
| **NPC Level Integrity** | Party members without an explicit level preserve `progression.level_known = false` rather than inventing fake levels. `Scene Cast` NPCs stay in `npcDirectory` & Scene Cast instead of crowding active Party cards. |
| **Enemies & Shared Pools** | Recognizes `×N` groups and `(shared ...)` HP pools, flagging both `saoSharedHp` and `saoSharedPool`, and archiving defeated/ended encounters peacefully on the next `WORLD STATE`. |
| **Skill Tree & Mana Well** | Synchronizes 5-path SAO tree ranks and honors `M11` **Mana Well** (`+10 max MP per rank`) on top of `10 + 2*(Lv - 1)`. |
| **Statuses & Blank Dashes** | Ignores `—` / `— —` placeholders in `Condition:` and `Status:` lines; parses `Owner — Status (2t)` cleanly. |
| **Quest, Divergence, CAMPAIGN SAVE** | Persists 7-state Quests, `pairInteraction` & stances, Divergence ledger, and portable `CAMPAIGN SAVE` round-trips. |

---

## 3. Canon Authority Notes

Canon baseline verification against the reference volume-text corpus enforces:
- No copyrighted prose or excerpt text is bundled in the extension.
- Provenance boundaries between Main LN Aincrad/Progressive, ALO/GGO/Alicization/Unital Ring eras, and alternative lanes (`GGOA`, `CR`, `Canon Divergence`) stay isolated via `era.code`, `era.lane`, and `mirror` fields.


## 4. Exact uploaded card smoke test

The actual uploaded `SAO_Living_World_v8.2.0.json` was opened and validated read-only. It identifies as `chara_card_v3`, character version `8.2.0`, and the exact title expected by `worldRegistry.js`. It contains 2,895 lorebook entries and 17 embedded Regex scripts (15 enabled, 2 disabled). The adapter detected it as `sao_v82` with high confidence.

The validator extracted the canonical `WORLD STATE` and `COMBAT HUD` examples from the card's own `personality` field, parsed them through `sao82HudParser.js`, and ran the results through `syncStateFromSao82()`. Both paths passed. The supplied JSON was not rewritten.

Run the same validation against a local copy with:

```bash
node tools/validate-sao82-card.js /path/to/SAO_Living_World_v8.2.0.json
```

## 5. SillyTavern-native prompt delivery

Version 2.1.4 retains native prompt delivery for SAO chats using `getContext().setExtensionPrompt()`:

- Stable campaign context uses the SillyTavern `IN_CHAT` position at depth 8.
- Current-turn context uses the `IN_CHAT` position at depth 0.
- Both prompts use the System role and do not request World Info scanning.
- Both slots are cleared on chat changes, when the extension is disabled, and when the current chat is not using the SAO adapter.
- The two legacy macros remain as a fallback and are suppressed when native delivery is active, so the same context is not sent twice.

The first chat-mode detection now runs after the state store is loaded at extension startup; chat changes re-run card detection before the next generation. This closes the prior gap where the first response could run before SAO mode had been selected.

## 6. Scope of this integration patch

This patch focuses on SillyTavern lifecycle wiring, prompt injection, diagnostics, documentation, and validation against v8.2.0. Existing gameplay/combat modules were left untouched. A live SillyTavern host session is still required to verify browser event ordering, the displayed UI, and actual persistence after a server restart.

## 7. Current SillyTavern context API audit

The current public `getContext()` object exposes `eventTypes` (camelCase), `eventSource`, and `setExtensionPrompt`. The extension previously read only `event_types`, which is not present in the current context object and could leave chat lifecycle listeners unregistered. The current integration resolves `eventTypes` first and accepts `event_types` as a legacy alias. It also uses the public `setExtensionPrompt` method for native prompt injection and retains macro fallback for unavailable/failed native injection.

This source-level API check does not replace a real SillyTavern browser smoke test. The final host check remains explicitly unverified in this environment.


## 8. v2.1.4 startup/UI resilience

The v2.1.4 package was built from the exact uploaded v2.1.2 UI Fix ZIP. Its startup entry point was redesigned to mount the interface before loading the large dependency graph. It uses SillyTavern's `APP_INITIALIZED` event, prefers `renderExtensionTemplateAsync()` for the `index.html` fragment, retains an HTTP-checked fetch fallback, installs emergency open/close controls, and isolates optional module imports/initializers. The SAO v8.2 adapter and supplied card are unchanged.
