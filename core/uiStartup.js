/**
 * Register the one-time UI bootstrap at SillyTavern's application lifecycle.
 * APP_INITIALIZED runs after ST has created extension settings hosts and is
 * documented to fire immediately for listeners attached after initialization.
 * Older/standalone hosts retain a DOM-ready fallback.
 */
export function registerUiStartup(context, initialize, domReadyFallback) {
    if (typeof initialize !== "function") throw new TypeError("initialize must be a function");
    let started = false;
    let result;

    const runOnce = (...args) => {
        if (started) return result;
        started = true;
        result = Promise.resolve().then(() => initialize(...args));
        return result;
    };

    const eventTypes = context?.event_types || context?.eventTypes || null;
    const eventSource = context?.eventSource;
    const eventName = eventTypes?.APP_INITIALIZED || eventTypes?.APP_READY;

    if (eventSource && eventName) {
        eventSource.on(eventName, runOnce);
        // Safety net: if the host never emits APP_INITIALIZED/APP_READY for a
        // late listener (older SillyTavern builds), fall back to a timer so
        // the extension — and with it the Quick Battle hooks — still boots.
        setTimeout(() => {
            if (!started) {
                console.warn(`[Game Manager] ${eventName} never fired; starting via timeout fallback.`);
                runOnce();
            }
        }, 8000);
        return { mode: eventName === eventTypes.APP_INITIALIZED ? "APP_INITIALIZED" : "APP_READY", runOnce };
    }

    if (typeof domReadyFallback === "function") {
        domReadyFallback(runOnce);
        return { mode: "DOM_READY_FALLBACK", runOnce };
    }

    throw new Error("SillyTavern exposes neither APP_INITIALIZED/APP_READY nor a DOM-ready fallback.");
}
