# GitHub update instructions — SAO Game Manager Definitive Edition 2.1.5

This update is based on the uploaded `SAO_Game_Manager_Definitive_Edition_v2.1.4_UI_Resilience.zip` (its embedded version is 2.1.4). The resulting build is version 2.1.5.

1. Back up your current GitHub clone.
2. Extract the GitHub patch ZIP into the root of your existing `SAO-Game-Manager` repository, allowing files to overwrite. Do not create a nested folder.
3. Verify `manifest.json`, `package.json`, `core/constants.js`, and the bootstrap log all report `2.1.5`.
4. Run `npm test`, `npm run build`, and `npm run lint`.
5. Commit and push to the branch SillyTavern installs (usually `main`).
6. In SillyTavern → Extensions → Manage Extensions, update the GitHub extension, then refresh the page.

The fix repairs the missing `stageLabel` import, adds a bootstrap-level drag fallback, and makes the SAO Quick Battle → story narration handoff reliable. SAO automatic combat/state handling does not call a separate Game Manager LLM; the only normal generation is the character's story reply when you send a message or request narration. Combat statuses, enemy telegraphs, XP, and explicitly listed drops are committed through JavaScript. See `docs/QUICK_BATTLE_WORKFLOW.md`.

On startup, the browser console should show:
- `[SAO Game Manager] UI startup registered via APP_INITIALIZED`
- `[SAO Game Manager] Starting UI bootstrap`
- `[SAO Game Manager] UI template loaded and mounted`
- `[SAO Game Manager] Floating panel initialized`
- `[SAO Game Manager] Initialization complete`

The patch changes source files locally; it does not push to GitHub automatically. A real browser smoke test inside SillyTavern is still required.
