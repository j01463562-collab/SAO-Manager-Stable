/**
 * Resolve the SillyTavern template namespace from the actual extension module
 * URL. For third-party installs this yields e.g. `third-party/SAO-Game-Manager`.
 */
export function getExtensionTemplateFolder(moduleUrl) {
    try {
        const url = new URL(moduleUrl);
        const segments = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
        const thirdPartyIndex = segments.lastIndexOf("third-party");
        if (thirdPartyIndex >= 0 && segments[thirdPartyIndex + 1]) {
            return `third-party/${segments[thirdPartyIndex + 1]}`;
        }
        const extensionsIndex = segments.lastIndexOf("extensions");
        if (extensionsIndex >= 0 && segments[extensionsIndex + 1]) {
            return `extensions/${segments[extensionsIndex + 1]}`;
        }
    } catch {
        // Let the caller use its URL-relative fetch fallback.
    }
    return null;
}
