# Installation Guide — SAO Game Manager Definitive Edition (v2.1.4)

## Option A — SillyTavern Built-In Installer (Recommended)

1. Launch **SillyTavern** (1.12+ recommended).
2. Open the **Extensions** panel (top bar boxes icon).
3. Click **Install Extension** at the top right.
4. Enter the repository URL:
   ```text
   https://github.com/j01463562-collab/SAO-Game-Manager
   ```
5. Click **Install for me** and refresh/reload SillyTavern.

---

## Option B — Manual Installation via `SAO-Game-Manager-Definitive-Edition.zip`

### Windows (PowerShell / File Explorer)
1. Locate your SillyTavern third-party extensions folder, typically:
   ```powershell
   C:\SillyTavern\public\scripts\extensions\third-party\
   ```
2. Create (or replace) the subfolder named `SAO-Game-Manager` inside `third-party\`.
3. Extract `SAO-Game-Manager-Definitive-Edition.zip` **directly into** `third-party\SAO-Game-Manager\` so that:
   - `SAO-Game-Manager\manifest.json` exists
   - `SAO-Game-Manager\index.js` exists
   - (Do **not** create an extra nested `SAO-Game-Manager\SAO-Game-Manager\` directory.)
4. Restart SillyTavern and verify **SAO Game Manager — Definitive Edition** appears under Extensions.

### Linux / macOS
```bash
mkdir -p /path/to/SillyTavern/public/scripts/extensions/third-party/SAO-Game-Manager
unzip -o SAO-Game-Manager-Definitive-Edition.zip -d /path/to/SillyTavern/public/scripts/extensions/third-party/SAO-Game-Manager
```

---

## Recommended SillyTavern Setup for SAO Living World v8.2.0

1. Load the supplied **Sword Art Online RPG — The Living World (v8.2.0)** character card (`SAO_Living_World_v8.2.0.json`). Game Manager does not edit or replace the card.
2. Open the chat. Game Manager detects the card and selects **SAO Living World** mode on extension startup or chat change, before the first normal generation.
3. In the SAO Diagnostics tab, confirm **Native SillyTavern Prompt Injection** is enabled. This uses SillyTavern's supported `setExtensionPrompt()` API; no Prompt Manager macros are needed.
4. Leave **Supplementary LLM Post-Pass in SAO Mode** OFF unless you deliberately want an additional LLM pass.
5. If native injection is unavailable in an older SillyTavern build, turn the native toggle OFF and use the legacy macro fallback below. Do not enable both injection paths at once.

### Optional legacy macro fallback

Add `{{gamemaster-high-priority}}` near the top of Author's Note / Post-History instructions and `{{gamemaster-low-priority}}` before Chat History / Summary. The macros return empty strings when native injection is active, but the recommended setup is to use only one path.

### Validate the supplied card

From the extension folder, run:

```bash
node tools/validate-sao82-card.js /path/to/SAO_Living_World_v8.2.0.json
```

The validator checks card identity/version, embedded Regex count, adapter recognition, and parsing/synchronization of the canonical HUD examples embedded in the card. It reads the card without modifying it.

---

## Standalone Local Development / UI Host Preview (Optional)

You can run the included lightweight Express harness (no SillyTavern installation required) to inspect UI tabs, Skill Trees, and deterministic Quick Battle:

```bash
npm install
npm start
```
Then open `http://localhost:3000` in your browser. To run the automated test suite:
```bash
npm test
```




## v2.1.4 UI startup and recovery

The extension now registers its UI bootstrap on SillyTavern's `APP_INITIALIZED` lifecycle event. This event occurs after the app and extension UI elements have been created. A native DOM-ready fallback is retained for older/standalone hosts.

The loader first asks SillyTavern's `renderExtensionTemplateAsync()` API to render `index.html`, using the actual extension folder derived from the installed module URL. If that helper is missing or throws, it falls back to a URL-relative `fetch()` with HTTP-status checks.

The floating window and settings drawer are mounted before the settings manager, main panel, and optional integrations are imported. Emergency open/close controls are wired before those modules load. If an individual module fails, the visible panel displays the failing stage and error rather than hiding the entire UI.

After updating from v2.1.2, the `2.1.4` UI migration opens the panel once after `mainPanel.init()` succeeds. Later user close/open preferences are retained.

### Browser-console confirmation

After updating, check for these log messages:

```text
[SAO Game Manager] UI startup registered via APP_INITIALIZED
[SAO Game Manager] Starting UI bootstrap
[SAO Game Manager] Settings block mounted
[SAO Game Manager] UI template loaded and mounted
[SAO Game Manager] Main panel UI loaded
[SAO Game Manager] Floating panel initialized
[SAO Game Manager] Initialization complete
```

The exact module name may differ if an optional subsystem fails. In that case the floating panel remains available and should show an initialization warning. Copy that warning and the matching console stack trace for diagnosis.

A live SillyTavern browser session was not available during this build, so confirm the panel in your own installation after pushing the repository update.
