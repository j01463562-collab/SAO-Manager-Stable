/**
 * Native SillyTavern extension prompt slots used by Game Manager.
 *
 * Values mirror SillyTavern's public extension_prompt_types and
 * extension_prompt_roles enums in public/script.js. Keeping this helper pure
 * makes slot placement testable without booting the SillyTavern browser host.
 */
export const GM_NATIVE_PROMPT_KEYS = Object.freeze({
    campaign: "sao_game_manager_campaign_context",
    turn: "sao_game_manager_turn_context",
});

export const ST_PROMPT_POSITION = Object.freeze({
    NONE: -1,
    IN_PROMPT: 0,
    IN_CHAT: 1,
    BEFORE_PROMPT: 2,
});

export const ST_PROMPT_ROLE = Object.freeze({
    SYSTEM: 0,
    USER: 1,
    ASSISTANT: 2,
});

export function applyGameManagerPromptSlots(setExtensionPrompt, { campaign = "", turn = "", enabled = true } = {}) {
    if (typeof setExtensionPrompt !== "function") return false;

    const campaignText = enabled ? String(campaign || "") : "";
    const turnText = enabled ? String(turn || "") : "";

    // Stable campaign context sits farther back in chat history so it can be
    // cached by providers. Volatile turn state sits next to the current input.
    setExtensionPrompt(
        GM_NATIVE_PROMPT_KEYS.campaign,
        campaignText,
        campaignText ? ST_PROMPT_POSITION.IN_CHAT : ST_PROMPT_POSITION.NONE,
        8,
        false,
        ST_PROMPT_ROLE.SYSTEM,
    );
    setExtensionPrompt(
        GM_NATIVE_PROMPT_KEYS.turn,
        turnText,
        turnText ? ST_PROMPT_POSITION.IN_CHAT : ST_PROMPT_POSITION.NONE,
        0,
        false,
        ST_PROMPT_ROLE.SYSTEM,
    );
    return true;
}
