// Native SillyTavern prompt integration for SAO Living World chats.
// This replaces the need to manually place Game Manager macros in a preset.
// The legacy macros remain available as a fallback when native injection is
// disabled, unavailable, or a host setter call fails.

import { getContext } from "../../../../extensions.js";
import { gmSettings, isSaoChatMode } from "../core/features.js";
import { buildLowPriority, consumeHigh, queueHigh, queueLowOnce } from "../core/injection.js";
import { saoRuntimeMetrics } from "../core/adapters/sao82/index.js";
import { applyGameManagerPromptSlots } from "../core/prompt/nativePromptSlots.js";
import { hasQueuedNarration } from "../core/saoCombat/saoCombatNarration.js";
import { confirmSaoQuickNarrationDelivery } from "../core/saoCombat/saoCombatNarration.js";

let _nativeSetterFailed = false;

export function nativeSaoPromptInjectionEnabled() {
    const settings = gmSettings();
    return !!(
        !_nativeSetterFailed &&
        settings.enabled &&
        (settings.feature_injection || hasQueuedNarration()) &&
        settings.sao_native_prompt_injection !== false &&
        typeof getContext()?.setExtensionPrompt === "function" &&
        isSaoChatMode()
    );
}

/**
 * Clear both owned prompt slots. A failed native setter switches this session
 * to the legacy macro fallback instead of silently dropping Game Manager data.
 */
export function clearNativePromptInjection(context = getContext()) {
    if (typeof context?.setExtensionPrompt !== "function") return false;
    try {
        const cleared = applyGameManagerPromptSlots(context.setExtensionPrompt, { enabled: false });
        if (cleared) _nativeSetterFailed = false;
        return cleared;
    } catch (error) {
        _nativeSetterFailed = true;
        console.warn("[Game Manager] Could not clear native prompt slots; using legacy macro fallback.", error);
        return false;
    }
}

/**
 * Rebuilds and installs the two Game Manager context blocks using the
 * supported SillyTavern getContext().setExtensionPrompt API. Call from the
 * awaited GENERATION_AFTER_COMMANDS handler, before prompt assembly.
 */
export function syncNativePromptInjection(context = getContext()) {
    if (!nativeSaoPromptInjectionEnabled()) {
        // If the native setter failed earlier this generation/session, leave
        // the failure latch set so legacy macros can provide this prompt.
        // A later CHAT_CHANGED clear will retry and may restore native mode.
        if (!_nativeSetterFailed) clearNativePromptInjection(context);
        return { applied: false, reason: _nativeSetterFailed ? "native_setter_failed_macro_fallback" : "disabled_or_non_sao" };
    }
    if (typeof context?.setExtensionPrompt !== "function") {
        clearNativePromptInjection(context);
        return { applied: false, reason: "setExtensionPrompt_unavailable" };
    }

    let campaign = "";
    let turn = "";
    const restoreForMacroFallback = () => {
        // `consumeHigh()` is one-shot. If a host setter unexpectedly throws,
        // put the already-built volatile payload back so the registered macro
        // can consume it later in this same prompt assembly. In non-cache-first
        // mode, buildLowPriority also drains one-shot low lines, so restore its
        // block as a one-shot line as well.
        if (turn) queueHigh(turn);
        if (campaign && gmSettings().cache_first === false) queueLowOnce(campaign);
    };

    try {
        campaign = buildLowPriority();
        turn = consumeHigh({ deferSaoNarrationDelivery: true });
        const applied = applyGameManagerPromptSlots(context.setExtensionPrompt, {
            campaign,
            turn,
            enabled: true,
        });
        saoRuntimeMetrics.lastInjectionChars = campaign.length + turn.length;
        if (!applied) {
            _nativeSetterFailed = true;
            try { applyGameManagerPromptSlots(context.setExtensionPrompt, { enabled: false }); } catch { /* preserve macro fallback */ }
            restoreForMacroFallback();
            return { applied: false, reason: "setExtensionPrompt_rejected" };
        }
        _nativeSetterFailed = false;
        if (turn.includes("[SAO QUICK BATTLE HISTORY")) confirmSaoQuickNarrationDelivery();
        return {
            applied: true,
            campaignChars: campaign.length,
            turnChars: turn.length,
            totalChars: campaign.length + turn.length,
        };
    } catch (error) {
        _nativeSetterFailed = true;
        try { applyGameManagerPromptSlots(context.setExtensionPrompt, { enabled: false }); } catch { /* preserve macro fallback */ }
        restoreForMacroFallback();
        console.warn("[Game Manager] Native prompt injection failed; legacy macros will be used for this session.", error);
        return { applied: false, reason: "setExtensionPrompt_failed", error: error?.message || String(error) };
    }
}
