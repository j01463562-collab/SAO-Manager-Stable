// The extension's one generate interceptor (manifest.json generate_interceptor
// names a single global). Order: SAO quick battle first (its rounds are fully
// deterministic and cancel the story call), then the generic contest quick
// battle, then bonds. When SAO quick battle cancels the call, nothing else
// needs the prompt.

import { quickInterceptor } from "./quickBattle.js";
import { saoQuickInterceptor } from "./saoQuickBattle.js";
import { bondsInterceptor } from "./bondLine.js";

const INTERCEPTOR = "gmInterceptor"; // must match manifest.json

async function interceptor(chat, contextSize, abort, type) {
    try {
        if (await saoQuickInterceptor(chat, contextSize, abort, type)) return;
    } catch (e) {
        console.error("[SAO Game Manager] SAO quick battle interceptor failed:", e);
    }
    try {
        if (await quickInterceptor(chat, contextSize, abort, type)) return;
    } catch (e) {
        console.error("[Game Manager] quick battle interceptor failed:", e);
    }
    await bondsInterceptor(chat, contextSize, abort, type);
}

export function initInterceptor() {
    globalThis[INTERCEPTOR] = interceptor;
    // The manifest's old name, for a page whose cached manifest still has it.
    globalThis.gmBondsInterceptor = interceptor;
    // Diagnostic beacon: run "window.__gmInterceptorCheck()" in the browser
    // console to confirm the combat interception chain is armed.
    globalThis.__gmInterceptorCheck = () => ({
        armed: typeof globalThis[INTERCEPTOR] === "function",
        globalName: INTERCEPTOR,
        manifestName: document.querySelector('link[href*="SAO"]') ? "extension loaded" : "see manifest",
        hint: typeof globalThis[INTERCEPTOR] === "function"
            ? "gmInterceptor is registered — bolt-ON turns should resolve in JS."
            : "gmInterceptor missing — reinstall this zip with a hard browser refresh (Ctrl+F5).",
    });
    console.info("[Game Manager] generate interceptor registered as globalThis.gmInterceptor");
}
