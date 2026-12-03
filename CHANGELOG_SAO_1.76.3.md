# SAO Game Manager 1.76.3 — Changelog

## Learned from the supplied SillyTavern screenshots

- The old integration already imported a grouped foe and live combat values after the user sent a message; this release preserves that path rather than replacing it.
- The screenshots exposed a stale Party sheet (player `you`, HP 80/100) beside Campaign's newer combat snapshot (77/100). Regression tests now replay successive HUDs and verify the Party resource moves to the newest absolute value.
- Legacy player aliases such as `you` are adopted under the active SillyTavern persona, avoiding duplicate/placeholder player sheets.
- Clean-slate player sheets seed Lv 1 / XP 0 / 1 SP when no existing committed progression exists. Existing established progression is preserved.
- SAO enemy sheets retain level and resource bars but no generic player EXP bar or XP award.

## Persistent state

- SAO campaign state is saved in the active chat's `chatMetadata.game_manager_sao` bucket and restored when that same chat is reopened.
- `saveMetadata()` is awaited on explicit flushes and generation end; ordinary updates also use SillyTavern's debounced chat-metadata save.
- A **Save now** action is available from the SAO Campaign view.
- Unknown-level markers survive character-sheet normalization/reload.
- Old generic `game_manager` chat state is copied to `game_manager_sao` without deleting the legacy bucket.

## World-specific isolation

- Settings key: `GameManagerSAO`.
- Chat metadata key: `game_manager_sao`.
- Future world profiles should use distinct extension/settings/chat metadata keys.

## Verification

- 22 automated unit tests (parser, progression normalization, SAO skill catalog, metadata migration/isolation).
- `npm run build` syntax checks pass.
- The package still requires a live test in the user's SillyTavern instance.
