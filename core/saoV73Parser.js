// Backward-compatible wrapper delegating all parsing and state synchronization
// to the authoritative SAO Living World v8.2.0 adapter in core/adapters/sao82/.
// Preserves legacy exports (`parseSaoV73Message`, `syncStateFromV73`) and legacy
// `v73_condition` / `v73_combat` source tags when invoked via `syncStateFromV73`.

import { parseSao82Message, syncStateFromSao82 } from "./adapters/sao82/index.js";

export function parseSaoV73Message(rawText) {
    return parseSao82Message(rawText);
}

export function syncStateFromV73(data, parsed, options = {}) {
    return syncStateFromSao82(data, parsed, {
        ...options,
        legacySourceTags: options.legacySourceTags ?? true,
    });
}
