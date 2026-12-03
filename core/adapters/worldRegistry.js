// World Adapter Registry
// Separates SAO Living World v8.2.0 / v7.3 detection from generic RPG tracking so
// future world cards can plug in cleanly without rewriting core stateManager.

import { parseSao82WithMetrics, syncStateFromSao82 } from "./sao82/index.js";

const SAO_V82_MARKERS = [
    /Sword Art Online RPG\s*-\s*The Living World/i,
    /GAME MANAGER V1\.76 INTEGRATION CONTRACT/i,
    /GAME MANAGER SAO INTEROP/i,
    /SAO QUICK BATTLE INTEGRATION CONTRACT/i,
    /###\s*WORLD STATE\s*###/i,
];

const SAO_V73_MARKERS = [
    /GAME MANAGER HUD COMPATIBILITY/i,
    /SAO LIVING WORLD V7\.3/i,
];

export const WORLD_ADAPTERS = {
    sao_v82: {
        id: "sao_v82",
        name: "SAO Living World",
        label: "SAO Living World (v8.2.0)",
        chatModeId: "sao_living_world",
        parseMessage: parseSao82WithMetrics,
        syncState: syncStateFromSao82,
    },
};

export function detectActiveWorldAdapter(charCard) {
    if (!charCard || typeof charCard !== "object") return null;
    const data = charCard.data && typeof charCard.data === "object" ? charCard.data : charCard;
    const haystack = [
        charCard.name,
        data.name,
        charCard.character_version,
        data.character_version,
        charCard.description,
        data.description,
        charCard.personality,
        data.personality,
        charCard.scenario,
        data.scenario,
        data.system_prompt,
        data.post_history_instructions,
        charCard.first_mes,
        data.first_mes,
    ].map(x => String(x || "")).join("\n");

    const v82Matches = SAO_V82_MARKERS.filter(re => re.test(haystack)).length;
    const v73Matches = SAO_V73_MARKERS.filter(re => re.test(haystack)).length;
    const cardVer = String(data.character_version || charCard.character_version || "").trim();

    if (v82Matches >= 1 || /^8\./.test(cardVer) || v73Matches >= 1) {
        const version = cardVer || (v82Matches >= 1 ? "8.2.0" : "7.3");
        return {
            ...WORLD_ADAPTERS.sao_v82,
            version,
            detectedCardVersion: version,
            confidence: v82Matches >= 2 ? "high" : "medium",
        };
    }
    return null;
}

export function getWorldAdapter(id = "sao_v82") {
    return WORLD_ADAPTERS[id] || null;
}
