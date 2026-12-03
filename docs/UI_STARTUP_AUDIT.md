# UI Startup Audit — SAO Game Manager 2.1.4

## Confirmed risks in the uploaded v2.1.2 source

1. **Large static import graph before UI mount.** The entry point statically imported the settings manager, state manager, main panel, and many integrations before the startup callback could run. A single missing module or unavailable host export in that graph could prevent the entry module from evaluating; no Game Manager UI could then appear.
2. **Single all-or-nothing initialization sequence.** One exception during template/settings/UI initialization stopped all later UI setup. The user saw only the generic SillyTavern load error, without an extension-owned diagnostic surface.
3. **Document-ready timing was insufficient.** The original startup was attached to jQuery DOM-ready. Current SillyTavern documents `APP_INITIALIZED` for UI modifications after extension and UI setup.
4. **Template loading had limited failure detail.** A template request failure could stop initialization without reliably distinguishing HTTP failure, empty content, or missing required DOM elements.
5. **Saved settings could be malformed.** Old or partially written values such as a null preset array or invalid geometry object could throw while UI code accessed nested properties.
6. **No emergency controls before main-panel initialization.** If `mainPanel.js` failed during import or initialization, the normal open/close controls were never installed.
7. **No complete validation of dynamically imported feature paths.** Relative-import tests alone did not verify every path held in the dynamic-initializer registry.

## v2.1.4 changes

- Four small static imports remain in `index.js`; the rest of the manager is dynamically loaded after the shell is mounted.
- Startup waits for `APP_INITIALIZED`, with a native DOM-ready fallback that does not depend on jQuery.
- Uses `renderExtensionTemplateAsync()` when available, deriving the `third-party/<folder>` namespace from the installed module URL. If rendering fails or is unavailable, a checked URL-relative fetch is attempted.
- Validates the floating window, settings drawer, header, body, close control and open control before continuing.
- Mounts the floating window and settings drawer before feature imports.
- Installs native emergency open/close controls before loading `mainPanel.js`.
- Loads the settings manager, main panel, and optional feature modules separately, recording and rendering errors without tearing down the mounted shell.
- Sanitizes malformed global settings before settings initialization.
- Marks the UI migration complete only after successful `mainPanel.init()`.
- Tests the dynamic initializer module paths, local imports, SillyTavern host imports, template namespace resolution, UI selectors, lifecycle registration and fallback controls.

## Remaining boundary

Automated checks and the bundled host harness do not replace a live browser test. The user still needs to push the patch to the GitHub branch SillyTavern installs, update the extension, and verify the UI in their own running SillyTavern session. If a feature module fails, the new UI should remain visible and show the failed stage.
