/** Resolve the visible SillyTavern extension settings host.
 * Current SillyTavern uses #extensions_settings2 for third-party settings;
 * older builds may expose only #extensions_settings.
 */
export function resolveExtensionSettingsHost(hasElement) {
    if (typeof hasElement !== "function") return null;
    if (hasElement("#extensions_settings2")) return "#extensions_settings2";
    if (hasElement("#extensions_settings")) return "#extensions_settings";
    return null;
}
