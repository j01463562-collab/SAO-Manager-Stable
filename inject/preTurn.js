// Event wiring for the PRE-TURN stage: pre-pass routing, specialists, and
// snapshot rollbacks. The agentic tracker pass lives in inject/postTurn.js
// (it runs AFTER the AI reply lands, per the post-pass contract).
//
// ORDERING MATTERS: everything the LLM should see for THIS turn runs inside
// the AWAITED GENERATION_AFTER_COMMANDS handler (SillyTavern's event emitter
// awaits its listeners, so prompt assembly waits for us):
//
//   player sends action / swipes
//     └─ GENERATION_AFTER_COMMANDS (awaited)
//          ├─ state/pre-turn handling (core/triggerWatcher.js)
//          ├─ SAO history handoff (when applicable)
//          └─ native SillyTavern prompt slots are refreshed
//     └─ prompt assembly — native slots (or legacy macros) provide current state
//     └─ story generation — sees fresh, relevant state only
//
// Snapshots: the pre-change state of each tracked generation is snapshotted
// (last 5 kept). Deleting the AI message, swiping it, or re-running the pass
// rolls the state back to that baseline.

import { extension_settings, getContext } from "../../../../extensions.js";
import { extensionName } from "../core/constants.js";
import { getStEventTypes } from "../core/stCompat.js";
import { logDebug, gmNotify } from "../core/debug.js";
import { stateManager } from "../core/stateManager.js";
import { skillTree } from "../core/skillTree.js";
import { restoreLastDeleted, noteChat } from "../core/snapshots.js";
import { handlePreTurn, setPendingAction } from "../core/triggerWatcher.js";
import { markSaoQuickAction, handleSaoQuickPreTurn, queueSaoHistoryForNarration } from "./saoQuickBattle.js";
import { clearHigh, clearLow } from "../core/injection.js";
import { autoSelectSaoModeForActiveCard } from "../core/features.js";
import { clearNativePromptInjection, syncNativePromptInjection } from "./nativePromptInjection.js";

export function initPreTurn() {
    const st = getContext();
    const eventTypes = getStEventTypes(st);
    if (!st?.eventSource || !eventTypes) {
        console.error("[Game Manager] SillyTavern event API unavailable; pre-turn hooks not registered.");
        return;
    }

    // CHAT_CHANGED — every chat owns its own game state.
    st.eventSource.on(eventTypes.CHAT_CHANGED, async () => {
        try {
            stateManager.loadForChat();
            clearNativePromptInjection(st); // no prompt from the previous chat may leak
            autoSelectSaoModeForActiveCard();
            clearHigh(); // pending one-shot results never cross chats
            clearLow();
        } catch (e) {
            console.error("[Game Manager] failed to load state for chat:", e);
        }
    });

    // MESSAGE_SENT — capture the player's action the moment it is created,
    // and process inline SAO skill-point spend commands ('spend 1 SP on [S11]').
    st.eventSource.on(eventTypes.MESSAGE_SENT, (mesId) => {
        try {
            const msg = st.chat?.[mesId];
            if (msg?.is_user) {
                const text = String(msg.mes ?? "");
                setPendingAction(text);
                // SAO Quick Battle (inject/saoQuickBattle.js): capture the
                // action for the dedicated SAO round resolver.
                markSaoQuickAction(mesId, text);
                const spent = skillTree.spendByCommand(text);
                if (spent) {
                    gmNotify(
                        spent.ok
                            ? `${spent.char.name}: [${spent.node.id}] ${spent.node.name} → Rank ${spent.rank}/${spent.maxRank}`
                            : spent.reason,
                        spent.ok ? "success" : "warning"
                    );
                }
            }
        } catch (e) {
            console.error("[Game Manager] MESSAGE_SENT capture failed:", e);
        }
    });

    // Pre-turn processing runs inside this awaited handler — before prompt
    // assembly — so state and journal context enter the SAME generation.
    st.eventSource.on(eventTypes.GENERATION_AFTER_COMMANDS, async (type, _opts, dryRun) => {
        try {
            console.info(`[GM DIAG] GENERATION_AFTER_COMMANDS fired: type=${type} dryRun=${!!dryRun}`);
            if (dryRun) return;
            const s = extension_settings[extensionName];
            if (!s.enabled) { console.info("[GM DIAG] skipped: extension disabled"); return; }
            if (!["normal", "swipe", "regenerate", "continue"].includes(String(type))) {
                console.info(`[GM DIAG] skipped: type "${type}" not handled`);
                return;
            }
            await handlePreTurn(String(type));
            // SAO Quick Battle pre-turn (inject/saoQuickBattle.js): when a
            // pending SAO action exists, the round resolves here (before
            // prompt assembly) and the interceptor cancels the story call.
            // A fresh action in SAO mode with the bolt OFF instead queues
            // any pending quick battle history for THIS generation (the
            // journal narrates alongside the player's new message).
            const saoQuickHandled = await handleSaoQuickPreTurn();
            if (saoQuickHandled) {
                // A local SAO quick action is already committed; it does not
                // generate a narrative prompt in this turn.
                clearNativePromptInjection(st);
            } else {
                if (String(type) === "normal") queueSaoHistoryForNarration();
                // Fully native SAO context injection: setExtensionPrompt is
                // called before SillyTavern assembles the current prompt.
                // Legacy macros remain available as a configurable fallback.
                syncNativePromptInjection(st);
            }
        } catch (e) {
            console.error("[Game Manager] pre-turn failed:", e);
        }
    });

    // The delete rollback compares the chat before and after (core/snapshots.js
    // #noteChat): remember it after every event that adds or changes messages.
    for (const name of ["CHAT_CHANGED", "MESSAGE_SENT", "MESSAGE_RECEIVED", "USER_MESSAGE_RENDERED", "CHARACTER_MESSAGE_RENDERED", "MESSAGE_SWIPED", "MESSAGE_SWIPE_DELETED", "GENERATION_ENDED", "MORE_MESSAGES_LOADED"]) {
        if (!eventTypes[name]) continue;
        st.eventSource.on(eventTypes[name], () => {
            try {
                noteChat();
            } catch (e) {
                console.error("[Game Manager] noteChat failed:", e);
            }
        });
    }

    // MESSAGE_DELETED — roll the state back to before the deleted messages'
    // changes and drop their snapshots.
    st.eventSource.on(eventTypes.MESSAGE_DELETED, async () => {
        try {
            if (restoreLastDeleted()) {
                logDebug("MESSAGE_DELETED: state rolled back to pre-message baseline");
            }
        } catch (e) {
            console.error("[Game Manager] snapshot restore on delete failed:", e);
        }
    });

    // NOTE: swipe/regenerate rollback does NOT use the SWIPED event — it does
    // not fire before a new-swipe generation (and may only fire after the
    // reply lands, too late). The rollback lives in handlePreTurn's
    // swipe/regenerate branch (core/triggerWatcher.js), inside the awaited
    // GENERATION_AFTER_COMMANDS handler, so it always runs before the new
    // generation and its tracker pass.

}