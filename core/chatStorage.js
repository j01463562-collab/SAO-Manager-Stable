// Manager-profile-specific SillyTavern chat storage.
// Each living-world derivative gets an isolated chatMetadata namespace. The
// SAO build migrates the former generic `game_manager` bucket once, without
// deleting it, so existing campaigns survive the upgrade.

import { getContext } from "../../../../extensions.js";
import { chatStorageKey, legacyChatStorageKeys, managerProfileId } from "./constants.js";
import { migrateChatMetadataBucket } from "./chatStorageUtils.js";

export function getManagerChatStore({ create = true, migrate = true } = {}) {
    const st = getContext();
    // SillyTavern exposes one chatMetadata object for the currently active chat.
    // Do not accidentally create a campaign bucket while no chat is selected.
    if (typeof st?.getCurrentChatId === "function" && !st.getCurrentChatId()) return null;
    const metadata = st?.chatMetadata;
    if (!metadata || typeof metadata !== "object") return null;

    let store = metadata[chatStorageKey];
    if ((!store || typeof store !== "object" || Array.isArray(store)) && migrate) {
        for (const legacyKey of legacyChatStorageKeys) {
            const legacy = metadata[legacyKey];
            if (!legacy || typeof legacy !== "object" || Array.isArray(legacy)) continue;
            store = migrateChatMetadataBucket(metadata, chatStorageKey, [legacyKey]);
            store.managerProfile = managerProfileId;
            saveManagerChatMetadata({ immediate: false });
            console.info(`[Game Manager SAO] Migrated chat state from ${legacyKey} to ${chatStorageKey}.`);
            break;
        }
    }

    if ((!store || typeof store !== "object" || Array.isArray(store)) && create) {
        store = { managerProfile: managerProfileId, schemaVersion: 1 };
        metadata[chatStorageKey] = store;
    }
    return store && typeof store === "object" && !Array.isArray(store) ? store : null;
}

export async function saveManagerChatMetadata({ immediate = false } = {}) {
    const st = getContext();
    if (typeof st?.getCurrentChatId === "function" && !st.getCurrentChatId()) return false;
    if (!st?.chatMetadata) return false;
    try {
        // The documented SillyTavern chat-metadata API is saveMetadata().
        // Await it on explicit/durable flushes so UI actions can report success.
        if (immediate && typeof st.saveMetadata === "function") {
            await st.saveMetadata();
            return true;
        }
        if (typeof st.saveMetadataDebounced === "function") {
            st.saveMetadataDebounced();
            return true;
        }
        if (typeof st.saveMetadata === "function") {
            await st.saveMetadata();
            return true;
        }
    } catch (error) {
        console.error("[Game Manager SAO] chat metadata save failed:", error);
    }
    return false;
}

export { migrateChatMetadataBucket } from "./chatStorageUtils.js";
