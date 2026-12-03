# SAO Game Manager — Definitive Edition (v2.1.5)

A persistent world-state ledger, deterministic HUD synchronizer, Quest/Inventory/Cast/History suite, and Cardinal Quick Battle engine for **SillyTavern**, built and validated against **Sword Art Online RPG — The Living World (v8.2.0)**. The generic Game Manager systems remain available in non-SAO chats; legacy v7.3 parsing paths are retained for migration/reference but are not certified by the v8.2 validation report.

---

## Key Capabilities

- **SAO Living World v8.2.0 World Adapter (`core/adapters/sao82/`)**:
  - Automatically detects the `Sword Art Online RPG - The Living World` v8.2.0 character card via `core/adapters/worldRegistry.js`.
  - Parses the v8.2 `### WORLD STATE ###`, `### ⚔ COMBAT ###`, `🌳 SKILL TREE`, and `CAMPAIGN SAVE` blocks—including the card’s embedded Regex-rendered HTML—with deterministic JavaScript and no extra LLM call for HUD parsing. The uploaded v8.2.0 card passed the included read-only smoke validator.
  - Supports dual-clock Underworld (`UW:`) timestamps, `[In Transit]` routes, lane-isolated wallets (`col`, `Yuril`, `credits`, `shia`, `mon`, `yen`, `barter`), shared-pool enemy groups (`saoSharedHp` / `saoSharedPool`), exact `level_known` preservation, and real player identity resolution (rejecting generic `you`/`Player` placeholders).
- **4-Tier NPC Tracking**:
  - **Active Party**: Full combat sheets in the **Party** tab (up to 4 slots, with one-click Bench / Recall).
  - **Scene Cast NPCs**: Tracked on the scene/directory ledger without bloating Party slots or inventing fake levels.
  - **Roster / Benched**: Staged party reserves ready for instant recall.
  - **Campaign Directory**: Persistent encounter history across settlements and floors.
- **Dedicated SAO Definitive UI Tabs** (shown automatically when SAO mode is active; hidden in generic chats):
  - **Campaign** (`ui/saoCampaignView.js`): Route, Era/Lane/Branch, dual AST/UW clock, Transit status, active Wallet, clickable Party strip, Threads, Divergence, and `CAMPAIGN SAVE` Export/Import modal.
  - **Party** (`ui/mainPanel.js`): Active Party with Bench actions + Bench/Roster and Scene NPCs directory.
  - **Enemies** (`ui/mainPanel.js`): Active encounter foes with `SHARED POOL` and `×N` badges, Defeated / Archived toggle, and Clear Inactive cleanup.
  - **Inventory** (`ui/saoInventoryView.js`): Lane-isolated Wallets grid, Equipped Weapon/Armor toggles, and per-character Consumables (`+1` / `-1` / `Use` / `Add`).
  - **Quests** (`ui/saoQuestsView.js`): Persistent 7-status SAO v8.2 quest board (`available`, `offered`, `accepted`, `in_progress`, `completed`, `failed`, `expired`) with status filters and inline editing.
  - **Relationships** (`ui/saoRelationshipsView.js`): `pairInteraction` highlights, stances, trust/bond notes, and full Scene NPC directory.
  - **History** (`ui/saoHistoryView.js`): Filterable, swipe-idempotent `eventJournal`, Divergence Ledger, Quick Battle rounds, and portable `CAMPAIGN SAVE` import/export.
  - **Diagnostics** (`ui/saoSettingsDiagView.js`): Live card detection, parse/sync/injection/LLM-saved telemetry, JavaScript-only SAO engine behavior, **Re-Sync Chat History**, **Flush State**, and **Validate State Integrity**.
- **Native SillyTavern Prompt Integration**:
  - SAO chats automatically install Game Manager's stable campaign context and current-turn state through SillyTavern's `getContext().setExtensionPrompt()` API before prompt assembly.
  - No Prompt Manager macros are required by default. The legacy `{{gamemaster-low-priority}}` and `{{gamemaster-high-priority}}` macros remain available as a fallback when native injection is disabled.
  - The stable campaign block is inserted at an earlier chat depth; volatile turn context is placed near the current input. Both are removed on chat switches to prevent cross-chat leakage.
  - In `SAO Living World` mode, automatic Game Manager pre-pass and post-pass LLM calls are always bypassed. The v8.2 HUD adapter performs deterministic JavaScript reconciliation. The only routine model call is SillyTavern's ordinary story response after you send a message or request battle narration.
- **Deterministic Cardinal Quick Battle (`inject/saoQuickBattle.js`)**:
  - Lightning bolt ON intercepts combat turns before story generation and resolves supported attacks, Sword Skills, guard, items, ally/enemy turns, HP/MP, cooldowns, status effects, defeats, and rewards in JavaScript (0 LLM calls for a successful quick round).
  - Each result is persisted in the per-chat battle journal. Turn the bolt OFF and send a normal message, or press **Narrate Battle So Far**, to have the character model turn the stored results into prose. The model is instructed not to reroll or invent actions; JavaScript parses the resulting SAO HUD and updates the sheets.

---

## Installation

### Method 1 — SillyTavern Extension Installer (Recommended)
1. Open SillyTavern → **Extensions** (boxes icon) → **Install Extension**.
2. Paste:
   ```text
   https://github.com/j01463562-collab/SAO-Manager-Stable.git
   ```
3. Click **Install for me** and reload SillyTavern.

## UI startup repair and drag recovery (v2.1.5)

The extension now waits for SillyTavern `APP_INITIALIZED`, mounts a minimal floating window and settings drawer before importing the full feature set, and uses `renderExtensionTemplateAsync()` with an HTTP-checked fetch fallback. The broken `stageLabel` import that prevented the main panel from loading is fixed, all local named imports are checked, and a native bootstrap drag handler keeps the window movable even if a later UI module fails. See [`docs/QUICK_BATTLE_WORKFLOW.md`](docs/QUICK_BATTLE_WORKFLOW.md) for the JavaScript combat/story handoff, and [`docs/TEST_REPORT.md`](docs/TEST_REPORT.md) for the exact test scope and live-host verification boundary.

---

### Method 2 — Manual Install from `SAO-Game-Manager-Definitive-Edition.zip`
Extract the contents of `SAO-Game-Manager-Definitive-Edition.zip` directly into:
```text
SillyTavern/public/scripts/extensions/third-party/SAO-Game-Manager/
```
Verify that `manifest.json` and `index.js` sit directly inside `SAO-Game-Manager/` (not nested in a duplicate subfolder).

For Windows details, automatic prompt integration, optional macro fallback, card validation, and standalone local preview (`npm start`), see [`docs/INSTALLATION_GUIDE.md`](docs/INSTALLATION_GUIDE.md). A live browser-host smoke test is still required in your own SillyTavern installation.

---

## Prompt Injection

**Default: automatic.** When the v8.2 SAO card is active, the extension inserts its two context blocks through SillyTavern's native extension-prompt API. You do not need to add anything to the Prompt Manager preset.

The legacy macros remain available for manual fallback:
- `{{gamemaster-high-priority}}` — live turn context and one-shot results.
- `{{gamemaster-low-priority}}` — stable campaign baseline.

To use the fallback, turn **Native SillyTavern Prompt Injection** off in the SAO Diagnostics tab and add both macros to your preset. Do not use both paths at once.

### Validate the v8.2 card

The uploaded v8.2 card remains a separate SillyTavern character file; it is not rewritten or bundled into this extension. To run the adapter smoke test against a local card file:

```bash
node tools/validate-sao82-card.js /path/to/SAO_Living_World_v8.2.0.json
```

---

## Documentation Index

- [`docs/INSTALLATION_GUIDE.md`](docs/INSTALLATION_GUIDE.md) — SillyTavern, Windows, manual ZIP, and standalone host setup
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — Adapter registry, Schema v2, 4-tier NPCs, caching & LLM gating
- [`docs/SAO_V82_INTEGRATION_REPORT.md`](docs/SAO_V82_INTEGRATION_REPORT.md) — Compatibility audit with `SAO Living World v8.2.0`
- [`docs/MIGRATION_GUIDE.md`](docs/MIGRATION_GUIDE.md) — Safe upgrade from `v1.76` / `v1.77` (`schemaVersion: 1`) to `2.1.4` (`schemaVersion: 2`)
- [`docs/CHANGELOG_DEFINITIVE.md`](docs/CHANGELOG_DEFINITIVE.md) — Full `2.1.4` changelog
- [`docs/RELEASE_NOTES.md`](docs/RELEASE_NOTES.md) — Definitive Edition release highlights
- [`docs/TEST_REPORT.md`](docs/TEST_REPORT.md) — Verified automated tests, benchmarks, and explicit live-LLM caveats

---

## License

AGPL-3.0 — see [`LICENSE`](LICENSE).
