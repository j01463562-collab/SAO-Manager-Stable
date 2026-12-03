# Architecture — SAO Game Manager Definitive Edition (v2.1.5)

## 1. Layer Separation

SAO Game Manager is organized into three clean architectural boundaries:

1. **Pure Core & World Adapters (`core/`, `core/adapters/`)**
   - Zero SillyTavern or browser DOM dependencies (`node --test` runnable directly in Node.js).
   - `core/adapters/worldRegistry.js`: Inspects the active character card (`charCard` / `charCard.data`) and selects the matching world adapter (`sao_v82`) without touching unrelated non-SAO cards.
   - `core/adapters/sao82/`: Authoritative v8.2.0 subsystem:
     - `sao82Constants.js`: 18 canonical v8.2 Era codes (`SAO-AIN-01` .. `SAO-UR-02`, `GGOA-*`, `CR-*`, `SAO-OS`), currency resolver (`col`, `Yuril`, `credits`, `shia`, `mon`, `yen`, `barter`), 7 quest statuses, and generic alias filters.
     - `sao82HudParser.js`: Tolerates Markdown, compact headers (`### ⚔ COMBAT · R2`), and SillyTavern HTML regex-wrapped output via `normalizeSaoHudText()`.
     - `sao82CharacterSync.js`: Identity resolution (rejecting `you`/`Player` placeholders), Party roster promotion/demotion, 4-tier NPC tracking, skill loadout sync, and `SKILL TREE` rank reconciliation.
     - `sao82EnemySync.js`: Individual vs shared-pool (`saoSharedHp` + `saoSharedPool`) enemy sheets, strict `level_known` preservation (never inventing missing enemy levels), and peaceful encounter archival.
     - `sao82CampaignSync.js`: World state, UW clock, transit state, lane-isolated wallets inside `sharedResources`, quest board, divergence ledger, relationship stances, and portable `CAMPAIGN SAVE` blocks.
     - `sao82EventSync.js`: Swipe-idempotent event journaling (`chatId:mesId:swipeId`) + runtime parse/sync telemetry (`saoRuntimeMetrics`).
2. **State & Persistence (`core/stateManager.js`, `core/migrations.js`, `core/chatStorage.js`)**
   - Chat-scoped metadata saved inside `chatMetadata.game_manager_sao.data` (`schemaVersion: 2`) with debounced writes, generation-end flush, manual **Flush State**, and swipe/delete rollback.
   - Non-SAO chats stay completely isolated in standard Game Manager mode.
3. **SillyTavern Hooks & Modular UI (`inject/`, `ui/`)**
   - `inject/postTurn.js` & `ui/saoChatHook.js`: Deterministic HUD sync on every AI reply and initial chat load.
   - `inject/preTurn.js`: Skips redundant agentic pre-pass calls in SAO mode.
   - `core/injection.js`: Builds cache-friendly campaign context (`<sao_campaign_state>`) and live turn context (`<sao_turn_state>`).
   - `inject/nativePromptInjection.js`: Installs those blocks through `getContext().setExtensionPrompt()` before prompt assembly; the legacy macros are fallback-only.
   - `ui/`: Separate pure views (`saoCampaignView.js`, `saoInventoryView.js`, `saoQuestsView.js`, `saoRelationshipsView.js`, `saoHistoryView.js`, `saoSettingsDiagView.js`, `mainPanel.js`).

## 2. 4-Tier NPC Tracking

| Tier | Storage | Purpose |
| :--- | :--- | :--- |
| **1. Active Party** | `data.characters` + `saoCampaign.party` | Up to 4 active combatants rendered on the **Party** tab with full HP/MP/Skills/Gear. |
| **2. Scene Cast NPCs** | `saoCampaign.sceneNpcs` + `npcDirectory` | Present in `Scene Cast:` without bloating active Party slots or fabricating stats. |
| **3. Benched / Roster** | `data.roster` | Reassigned via one-click **Bench** / **Recall** while retaining levels and skill trees. |
| **4. Campaign Directory** | `saoCampaign.npcDirectory` | Cross-floor / cross-settlement persistent record of encountered NPCs, factions, and tiers. |

## 3. Prompt Caching & Cost Gating

- **No automatic SAO tracker LLM calls**: The SAO pre-turn fast path returns before the generic pre-pass router. The post-turn path always skips the generic agentic post-pass in SAO mode. `sao82HudParser` parses HP, MP, XP, SP, inventory, wallets, skills, quests, foes, statuses, and divergence deterministically. The legacy `sao_llm_postpass` preference is ignored for compatibility.
- **Cache-First Macro Split**:
  - `{{gamemaster-low-priority}}`: Stable character identities, progression, and lane wallet baseline.
  - `{{gamemaster-high-priority}}`: Changing turn-by-turn values (active foes, current HP/MP, cooldowns, Quick Battle narration cues).


## 4. Native SillyTavern prompt lifecycle

For detected SAO chats, the awaited `GENERATION_AFTER_COMMANDS` handler runs the pre-turn pipeline, queues any pending narration context, and then refreshes two native extension-prompt slots before SillyTavern builds the prompt:

- `sao_game_manager_campaign_context`: stable campaign baseline at `IN_CHAT` depth 8.
- `sao_game_manager_turn_context`: volatile current-turn state at `IN_CHAT` depth 0.

Both use the System role and disable World Info scanning. The slots are cleared when a chat changes, when SAO mode is no longer active, or when native injection is switched off. The two legacy macros stay registered for fallback use; they return empty in SAO mode when native injection is enabled, preventing duplicate context.

The initial card detection is performed immediately after settings and per-chat state load, not only after an AI reply. The same detection runs again on `CHAT_CHANGED`, preserving an explicit per-chat mode when one already exists.


## SillyTavern current-context compatibility

Current SillyTavern exposes event names through `getContext().eventTypes` (camelCase), along with `eventSource`, `setExtensionPrompt`, and chat metadata helpers. `core/stCompat.js` resolves `eventTypes` first and accepts the older `event_types` alias for compatibility. All chat lifecycle modules use this accessor so a naming difference does not silently prevent hook registration.

For SAO chats, `inject/nativePromptInjection.js` installs the persistent campaign and current-turn blocks through `getContext().setExtensionPrompt()`. It clears both owned slots on chat changes and mode switches. If the native setter is missing or throws, the native path fails closed and the legacy macros are allowed to provide context for that generation.


## 5. Two-mode SAO combat architecture

### JavaScript Quick Battle (bolt ON)

`inject/preTurn.js` captures the user's input and `inject/saoQuickBattle.js` builds the combatants from the persistent sheets. `core/saoCombat/saoQuickBattleDriver.js` calls the deterministic Cardinal engine and commits the results to `saoCampaign.quickBattleJournal`. HP/MP, cooldowns, foe defeat state, active party values, XP and other computed effects are synchronized back to the same per-chat manager state and persisted. The generate interceptor aborts the ordinary story request and posts a local result message. A successful quick round therefore consumes no character-model generation.

### Normal narrated combat (bolt OFF)

The next normal message queues any pending quick battle journal. `inject/nativePromptInjection.js` attaches it to the normal SillyTavern prompt (or the registered macro returns it as fallback). The character model narrates only the already-resolved events; the manager does not ask a second LLM to track them. The journal is marked narrated only after the prompt handoff is confirmed and the assistant reply arrives. The regular `postTurn` hook then parses the model's structured SAO HUD using JavaScript and synchronizes sheets/campaign state.

Quick battle history injection is a required narration handoff, so it remains available even when the user disables ordinary compact Game Manager context injection. It is still gated by the Game Manager master switch. See `docs/QUICK_BATTLE_WORKFLOW.md` for the end-user flow.

## 6. UI-first bootstrap and drag recovery (v2.1.5)

The extension entry point keeps only the host context, constants, UI-mount selector, UI lifecycle helper, and template-folder resolver in its static import graph. It then waits for `APP_INITIALIZED`, renders the template through `renderExtensionTemplateAsync()` when available (with a checked fetch fallback), validates required DOM nodes, and mounts the shell before dynamically importing the settings manager and other subsystems. Every optional import and initializer is isolated. A failure is recorded in the visible shell rather than aborting the entire interface. The missing `stageLabel` export has been added, a static named-import integrity test checks local module boundaries, and a native pointer-based drag fallback is installed before feature imports and removed after the main panel's regular drag handler initializes.
