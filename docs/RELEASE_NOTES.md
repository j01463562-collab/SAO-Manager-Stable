# Release Notes — SAO Game Manager Definitive Edition 2.1.5

## JavaScript-only SAO combat and state handling

- SAO Quick Battle remains a deterministic JavaScript-only combat loop. A successful bolt-ON round is intercepted before SillyTavern story generation, mechanically resolved, written to the per-chat sheets/journal, and displayed as a local result message.
- Bolt-OFF normal messages hand the un-narrated battle journal to the ordinary SillyTavern story response. The model narrates the committed events; the manager does not make a separate pre-pass or post-pass LLM call in SAO mode.
- **Narrate Battle So Far** can request the normal story generation without requiring a new user message.
- The journal is marked narrated only after native prompt injection succeeds or the legacy macro returns the history block. A disabled/failed injection no longer silently consumes the narration duty.
- The Quick Battle history handoff remains available even if ordinary compact Game Manager context injection is disabled.
- The diagnostics and campaign UI now explain the two-mode flow.
- Round statuses and enemy telegraphs now persist in a separate `saoQuickRuntime` sheet field between lightning-bolt rounds; normal COMBAT HUD parsing seeds that runtime and peaceful WORLD STATE clears it.
- JavaScript applies victory XP once through the local progression system when progression is enabled and level data is known. Only explicitly listed enemy drops are granted; the manager does not invent random loot or currency rewards.

## UI import and drag repair

- Fixed the missing `stageLabel` named export imported by `ui/saoRelationshipsView.js`. This single broken import prevented both the main panel and bubble button modules from loading.
- Added a static named-import integrity test so another missing local export is caught before packaging.
- Added a native pointer-based drag fallback at bootstrap. The window remains movable even if the normal panel module fails, and the fallback is removed after `mainPanel.init()` installs its own drag handler.
- Added drag-coordinate clamping tests and retained the regular draggable/resizable panel behavior.

## Source and version

Built from the uploaded `SAO_Game_Manager_Definitive_Edition_v2.1.4_UI_Resilience.zip` archive. The uploaded archive's manifest/package version is **2.1.4**; this release is version **2.1.5**. No claim is made that the archive was v2.4.1.

## Verification boundary

Automated tests, build/lint checks, all-file JavaScript syntax checks, package structure, and the attached SAO v8.2 card validator are run for this release. No live SillyTavern browser instance was available in this environment, so runtime rendering and dragging still require the final check in the user's ST installation.
