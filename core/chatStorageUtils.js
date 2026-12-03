// Pure chat-metadata migration helpers. Kept separate from SillyTavern's
// getContext() dependency so namespace isolation can be unit-tested in Node.

export function cloneChatValue(value) {
    try {
        return structuredClone(value);
    } catch {
        return JSON.parse(JSON.stringify(value));
    }
}

export function migrateChatMetadataBucket(metadata, targetKey, legacyKeys = []) {
    if (!metadata || typeof metadata !== "object" || !targetKey) return null;
    const current = metadata[targetKey];
    if (current && typeof current === "object" && !Array.isArray(current)) return current;

    for (const key of legacyKeys) {
        const legacy = metadata[key];
        if (!legacy || typeof legacy !== "object" || Array.isArray(legacy)) continue;
        const migrated = cloneChatValue(legacy);
        migrated.migratedFrom = key;
        migrated.migratedAt = Date.now();
        metadata[targetKey] = migrated;
        return migrated;
    }
    return null;
}
