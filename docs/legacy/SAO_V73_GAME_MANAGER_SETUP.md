# SAO Living World v7.3.2 + SAO Game Manager 1.76.3

This is the matching setup for:

- `Game_Manager_SAO_v7.3_Integrated_1.76.3.zip` — the SAO-specific SillyTavern extension.
- `SAO_Living_World_v7.3.2_Game_Manager_Integrated.json` — the updated SAO character card.

The card retains its 2,788 World Info entries and 17 embedded Regex scripts. The extension is a mechanical state manager; the SAO card remains the narrative, canon, chronology, NPC, divergence, and combat authority.

## 1. Update the existing GitHub installation

1. Back up the current `SAO-Game-Manager` repository folder and your active SAO chat.
2. Extract the 1.76.3 ZIP to a temporary folder.
3. Open the cloned `SAO-Game-Manager` folder using GitHub Desktop → Repository → Show in Explorer.
4. Copy the **contents** of the extracted extension folder into the cloned repository root, replacing older files. Keep the cloned repository's `.git` folder and `.gitattributes`.
5. In GitHub Desktop, commit the changes and click **Push origin**.
6. In SillyTavern, update the extension from its GitHub source (or reinstall from `https://github.com/j01463562-collab/SAO-Game-Manager`) and restart/refresh SillyTavern.

The repository root must contain `manifest.json`, `index.js`, `index.html`, `style.css`, and the `core/`, `inject/`, `settings/`, `ui/`, and `util/` folders directly. Do not nest everything inside another folder.

## 2. Update the SAO card

Import `SAO_Living_World_v7.3.2_Game_Manager_Integrated.json` as an update to your existing SAO character, or use a duplicate for testing first. Preserve a backup of the previous card and chat. The new version adds a clearer Game Manager state contract; it does not replace your campaign history.

## 3. Prompt Manager

Add both macros to the prompt preset used by this SAO character:

```text
{{gamemaster-high-priority}}
```

Place it near the top-level story instructions / author's note area.

```text
{{gamemaster-low-priority}}
```

Place it in the lower-priority context area before chat history or summary. Then inspect the Prompt itemization/preview and confirm the macros expand. If they remain literal text, the extension's context is not being injected into the active prompt.

## 4. Recommended SAO settings

- Game Manager extension enabled: ON.
- Auto update: ON.
- Context injection: ON.
- Deep context: ON.
- Maximum party size: 4 if using the Scenario Wizard.
- SAO Living World chat mode: automatically selected for a fresh chat with this SAO character; a manually chosen chat mode is not overwritten.
- Generic Game Manager combat resolver: OFF (the SAO card resolves each battle round).
- Generic Ally AI: OFF.
- Generic Chronogram: OFF (SAO uses its own world clocks).

The optional Agentic post-pass uses an additional model call to interpret narrative changes. The deterministic SAO HUD reconciliation runs independently and still applies even if that Agentic call is disabled or fails. Use an inexpensive, reliable model profile for the Agentic pass; keep your preferred story model as the primary narrator.

## 5. What the screenshot fixes address

The supplied older-version screenshots showed that synchronization already worked after a reply was sent:

- Campaign view imported Round 3 and the grouped `Ruin Kobold Sentinels ×2` at shared HP `50/60`.
- Campaign view showed the player's combat HP as `77/100`, while the Party sheet was still labeled `you` and displayed `80/100`.
- The enemy sheet displayed a generic player-style EXP bar (`0/150`), which is not an SAO monster progression track.
- The Cardinal Matrix displayed the old generic player label and zero starting SP.

The 1.76.3 regression tests now cover: adopting a legacy `you` sheet under the active persona, clean-slate player defaults (Lv 1 / XP 0 / 1 SP), synchronizing a later combat HUD from `87/100` to `77/100`, treating grouped shared HP as one resource, and preventing SAO enemy XP awards/bars. A normal SAO HUD remains the final source of absolute values; the extension does not invent omitted information.

## 6. Automatic saving and restoring

The extension stores its campaign data inside the current SillyTavern chat metadata:

```text
game_manager_sao
  data              character / enemy sheets, resources, inventory, statuses,
                    SAO campaign record, progression and skill tree
  features          per-chat mode overrides
  snapshots         swipe/delete rollback baselines
  wizard            recoverable in-progress setup session
```

State is written after manager changes, debounced during normal interaction, force-flushed after generation completes, and flushed on tab hide/close as a best-effort safety net. The Campaign tab also has **Save now**. Reopen the same SillyTavern chat to restore the same manager data. A different chat has a different save bucket; use the card's `Save` / `Restore` CAMPAIGN SAVE block to move a run to another chat.

On first upgrade, an old `chatMetadata.game_manager` bucket is copied to `chatMetadata.game_manager_sao`; the old bucket is not deleted. Global settings migrate from `GameManager` to `GameManagerSAO`, while UI settings remain global.

## 7. Verify with the existing combat test

1. Open the same SAO chat and generate at least one normal gameplay reply that ends with the card's canonical HUD.
2. Open Cardinal System → Campaign, Party, and Enemies.
3. Confirm the player's sheet uses the persona/in-fiction identity rather than the literal name `you`.
4. Confirm the Party sheet HP equals the newest COMBAT HUD, not a prior round.
5. Confirm the grouped enemy retains one shared HP resource and no generic EXP bar.
6. Click **Save now**. Close/restart SillyTavern, reopen the **same chat**, and verify the sheets and campaign record remain.

If the prompt is still running an earlier chat, send one normal gameplay message after the update; the chat-history importer also scans recent HUDs on reopen, but a current HUD is the best confirmation. If a save does not return, inspect the browser console for `[Game Manager SAO]` messages and check that the active chat has a valid current chat ID.

## 8. Future separate world managers

This package is the SAO-only manager. A future world-specific build must have its own extension folder/repository and unique values in `core/constants.js`:

- `managerProfileId` (e.g. `rezero`)
- `chatStorageKey` (e.g. `game_manager_rezero`)
- `extensionName` (e.g. `GameManagerReZero`)

For a new world profile, set `legacyChatStorageKeys = []` unless deliberately importing a known prior bucket. Each profile then stores its own data inside the same active SillyTavern chat without colliding with the others.

## Verification status

The source build and local automated tests are run before packaging. The package has not been installed in the user's local SillyTavern runtime in this session; the final restart/save check must still be performed there.
