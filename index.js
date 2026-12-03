import { extension_settings, getContext } from "../../../extensions.js";
import { extensionName, extensionVersion } from "./core/constants.js";
import { resolveExtensionSettingsHost } from "./core/uiMount.js";
import { registerUiStartup } from "./core/uiStartup.js";
import { getExtensionTemplateFolder } from "./core/uiTemplate.js";
import { installNativeWindowDrag } from "./core/uiDragFallback.js";

const BOOTSTRAP_VERSION = "2.2.0";
const BOOT_LOG = "[SAO Game Manager]";
let startupPromise = null;
let mountedWindow = null;
let mountedSettingsBlock = null;
let mountedUiHandlers = null;
let persistSettingsDebounced = null;
let startupErrors = [];

function logStage(name, details = undefined) {
    if (details === undefined) console.info(`${BOOT_LOG} ${name}`);
    else console.info(`${BOOT_LOG} ${name}`, details);
}

function errorDetails(error) {
    if (error instanceof Error) {
        return { name: error.name, message: error.message, stack: error.stack };
    }
    return { value: String(error), type: error?.constructor?.name || typeof error };
}

function recordStartupError(stage, error) {
    const details = errorDetails(error);
    startupErrors.push({ stage, ...details });
    console.error(`${BOOT_LOG} Startup stage failed: ${stage}`, details, error);
    renderStartupDiagnostics();
    return null;
}

function renderStartupDiagnostics() {
    if (!mountedWindow && !mountedSettingsBlock) return;
    const message = startupErrors.map(item => `${item.stage}: ${item.message || item.value}`).join("\n");
    if (!message) return;

    const root = mountedWindow || mountedSettingsBlock;
    let panel = root.querySelector?.("#gm_startup_diagnostic");
    if (!panel) {
        panel = document.createElement("section");
        panel.id = "gm_startup_diagnostic";
        panel.setAttribute("role", "alert");
        panel.style.cssText = [
            "margin:8px", "padding:10px", "border:1px solid rgba(220,90,90,.8)",
            "border-radius:6px", "background:rgba(100,20,20,.25)",
            "color:var(--SmartThemeBodyColor,#eee)", "white-space:pre-wrap",
            "font-size:12px", "max-height:180px", "overflow:auto",
        ].join(";");
        const heading = document.createElement("b");
        heading.textContent = "Game Manager initialization warning";
        const pre = document.createElement("pre");
        pre.style.cssText = "white-space:pre-wrap;margin:6px 0 0";
        panel.append(heading, pre);
        const body = mountedWindow?.querySelector("#gm_window_body");
        (body || root).prepend(panel);
    }
    const pre = panel.querySelector("pre");
    if (pre) pre.textContent = message;
    if (mountedWindow) {
        mountedWindow.style.display = "flex";
        mountedWindow.style.visibility = "visible";
        mountedWindow.style.opacity = "1";
    }
}

async function loadUiTemplate() {
    const templateUrl = new URL("./index.html", import.meta.url);
    let html = "";
    let source = templateUrl.href;
    const templateFolder = getExtensionTemplateFolder(import.meta.url);
    const templateRenderer = getContext()?.renderExtensionTemplateAsync;

    // SillyTavern's supported renderer handles template-path routing,
    // sanitization, and localization. Use it whenever the host provides it.
    let rendererError = null;
    if (typeof templateRenderer === "function" && templateFolder) {
        try {
            html = await templateRenderer(templateFolder, "index");
            source = `${templateFolder}/index`;
        } catch (error) {
            rendererError = error;
            console.warn(`${BOOT_LOG} Native template renderer failed; trying URL-relative fetch fallback.`, error);
        }
    }

    // Fallback for older/standalone hosts, or if SillyTavern's template
    // renderer cannot locate/sanitize the template for this install path.
    if (typeof html !== "string" || !html.trim()) {
        const response = await fetch(templateUrl.href, { cache: "no-cache", credentials: "same-origin" });
        if (!response.ok) {
            const rendererMessage = rendererError?.message ? `; native renderer error: ${rendererError.message}` : "";
            throw new Error(`Could not load index.html: HTTP ${response.status} ${response.statusText} at ${templateUrl.href}${rendererMessage}`);
        }
        html = await response.text();
        source = templateUrl.href;
    }
    if (typeof html !== "string" || !html.trim()) throw new Error(`index.html was empty or not rendered from ${source}`);

    const template = document.createElement("template");
    template.innerHTML = html;
    const floatingWindow = template.content.querySelector("#gm_floating_window");
    const settingsBlock = template.content.querySelector("#gm_settings_block");
    if (!floatingWindow) throw new Error(`UI template is missing #gm_floating_window (${source})`);
    if (!settingsBlock) throw new Error(`UI template is missing #gm_settings_block (${source})`);
    if (!floatingWindow.querySelector("#gm_window_header")) throw new Error("UI template is missing #gm_window_header inside the floating window.");
    if (!floatingWindow.querySelector("#gm_window_body")) throw new Error("UI template is missing #gm_window_body inside the floating window.");
    if (!floatingWindow.querySelector("#gm_btn_close")) throw new Error("UI template is missing #gm_btn_close inside the floating window.");
    if (!settingsBlock.querySelector("#gm_open_panel")) throw new Error("UI settings block is missing #gm_open_panel.");

    document.querySelectorAll("#gm_floating_window, #gm_settings_block, #gm_startup_diagnostic_global").forEach(el => el.remove());
    document.body.appendChild(floatingWindow);
    mountedWindow = floatingWindow;
    mountedSettingsBlock = settingsBlock;

    const hostSelector = resolveExtensionSettingsHost(selector => !!document.querySelector(selector));
    if (hostSelector) {
        document.querySelector(hostSelector).appendChild(settingsBlock);
        logStage("Settings block mounted", { host: hostSelector });
    } else {
        // Keep the UI discoverable even if SillyTavern changes its settings
        // container ID. The page-level shell still remains functional.
        const fallbackHost = document.querySelector("#extensions_settings, #extensions_settings2, #extensions_settings_container, #extensions_container") || document.body;
        fallbackHost.appendChild(settingsBlock);
        startupErrors.push({ stage: "settings host", message: "Neither #extensions_settings2 nor #extensions_settings exists; mounted the settings block in a fallback container." });
        logStage("Settings block mounted in fallback host", { tag: fallbackHost.tagName, id: fallbackHost.id || "(none)" });
    }

    // The extension shell must stay visible even if a feature import or saved
    // preference later fails. These temporary handlers are removed after the
    // real main-panel module initializes successfully.
    floatingWindow.style.cssText += ";display:flex;visibility:visible;opacity:1;z-index:9999;pointer-events:auto";
    floatingWindow.querySelector("#gm_window_body").prepend(Object.assign(document.createElement("div"), {
        id: "gm_bootstrap_status",
        textContent: "Loading SAO Game Manager…",
    }));
    const status = floatingWindow.querySelector("#gm_bootstrap_status");
    status.style.cssText = "padding:12px;color:var(--SmartThemeBodyColor,#ddd);font-size:13px";

    const openWindow = () => {
        floatingWindow.style.display = "flex";
        floatingWindow.style.visibility = "visible";
        floatingWindow.style.opacity = "1";
        floatingWindow.classList.remove("gm_panel_out");
    };
    const closeWindow = () => { floatingWindow.style.display = "none"; };
    const openButton = settingsBlock.querySelector("#gm_open_panel");
    const closeButton = floatingWindow.querySelector("#gm_btn_close");
    openButton.addEventListener("click", openWindow);
    closeButton.addEventListener("click", closeWindow);
    floatingWindow.dataset.gmBootstrapFallbackControls = "true";
    const removeFallbackDrag = installNativeWindowDrag(floatingWindow, {
        onCommit: geometry => {
            const settings = extension_settings[extensionName] ||= {};
            settings.window_state ||= {};
            Object.assign(settings.window_state, geometry);
            try { persistSettingsDebounced?.(); } catch (error) {
                console.warn(`${BOOT_LOG} Could not persist fallback drag geometry.`, error);
            }
        },
    });
    mountedUiHandlers = { openButton, closeButton, openWindow, closeWindow, removeFallbackDrag };

    return { floatingWindow, settingsBlock, source, templateUrl: templateUrl.href, openWindow, closeWindow };
}

async function loadModule(path, stage) {
    try {
        const module = await import(path);
        logStage(`${stage} loaded`);
        return module;
    } catch (error) {
        recordStartupError(stage, error);
        return null;
    }
}

async function initializeGameManager() {
    if (startupPromise) return startupPromise;
    startupPromise = (async () => {
        startupErrors = [];
        logStage("Starting UI bootstrap", { version: BOOTSTRAP_VERSION, module: import.meta.url });

        try {
            const uiTemplate = await loadUiTemplate();
            logStage("UI template loaded and mounted", { templateUrl: uiTemplate.templateUrl });
        } catch (error) {
            recordStartupError("UI template loading/mounting", error);
            // There is no reliable way to initialize the rest of the UI without
            // its template, but keep the error visible in the host page.
            const banner = document.createElement("pre");
            banner.id = "gm_startup_diagnostic_global";
            banner.style.cssText = "position:fixed;z-index:999999;top:10px;left:10px;right:10px;padding:12px;background:#3a1515;color:#fff;white-space:pre-wrap;max-height:40vh;overflow:auto";
            banner.textContent = `SAO Game Manager could not mount its UI.\n${errorDetails(error).message || String(error)}`;
            (document.body || document.documentElement).appendChild(banner);
            return { ok: false, stage: "template" };
        }

        // Normalize malformed/old global settings before settingsManager reads
        // nested arrays and UI geometry. Preserve every valid saved value.
        const saved = extension_settings[extensionName] ||= {};
        if (!Array.isArray(saved.presets)) saved.presets = [];
        if (!saved.window_state || typeof saved.window_state !== "object" || Array.isArray(saved.window_state)) saved.window_state = {};
        if (typeof saved.enabled !== "boolean") saved.enabled = true;
        if (typeof saved.open_panel_on_start !== "boolean") saved.open_panel_on_start = true;

        const settingsModule = await loadModule("./settings/settingsManager.js", "Settings manager");
        if (settingsModule) {
            try {
                await settingsModule.loadSettings();
                settingsModule.initSettingsListeners();
                persistSettingsDebounced = settingsModule.persistSettingsDebounced;
                logStage("Settings loaded");
            } catch (error) {
                recordStartupError("Settings initialization", error);
            }
        }

        // A one-time migration reopens the panel after this UI repair. The
        // marker is written only after mainPanel.init succeeds, so failures retry.
        const settings = extension_settings[extensionName];
        const needsUiRecovery = settings.ui_bootstrap_version !== BOOTSTRAP_VERSION;
        if (needsUiRecovery) {
            settings.window_state ||= {};
            settings.window_state.open = true;
            settings.open_panel_on_start = true;
        }

        const featuresModule = await loadModule("./core/features.js", "Feature settings");
        if (featuresModule) {
            try {
                const applied = featuresModule.autoSelectSaoModeForActiveCard();
                if (applied) logStage("SAO Living World adapter selected");
            } catch (error) {
                recordStartupError("SAO card detection", error);
            }
        }

        const stateModule = await loadModule("./core/stateManager.js", "State manager");
        if (stateModule) {
            await attempt("Chat persistence hooks", () => stateModule.stateManager.initPersistenceHooks());
        }

        const settingsUiModule = await loadModule("./ui/settingsUI.js", "Settings UI");
        if (settingsUiModule) await attempt("Settings UI initialization", () => settingsUiModule.settingsUI.init());

        const notificationsModule = await loadModule("./ui/notifications.js", "Notifications UI");
        if (notificationsModule) await attempt("Notifications initialization", () => notificationsModule.notifications.init());

        const mainPanelModule = await loadModule("./ui/mainPanel.js", "Main panel UI");
        let mainPanelReady = false;
        if (mainPanelModule) {
            const result = await attempt("Main panel initialization", () => mainPanelModule.mainPanel.init());
            mainPanelReady = result !== null;
            if (mainPanelReady) {
                mountedWindow?.querySelector("#gm_bootstrap_status")?.remove();
                // Remove only our fallback listeners; preserve the jQuery
                // handlers that mainPanel.init() has installed on these nodes.
                mountedUiHandlers?.openButton?.removeEventListener("click", mountedUiHandlers.openWindow);
                mountedUiHandlers?.closeButton?.removeEventListener("click", mountedUiHandlers.closeWindow);
                mountedUiHandlers?.removeFallbackDrag?.();
                mountedUiHandlers = null;
                if (mountedWindow) delete mountedWindow.dataset.gmBootstrapFallbackControls;
            }
            if (mainPanelReady && needsUiRecovery) {
                try {
                    mainPanelModule.mainPanel.open(false);
                    settings.ui_bootstrap_version = BOOTSTRAP_VERSION;
                    try {
                        settingsModule?.persistSettingsDebounced?.();
                    } catch (saveError) {
                        recordStartupError("Saving UI recovery preference", saveError);
                    }
                    logStage("Panel visibility restored after UI upgrade");
                } catch (error) {
                    recordStartupError("Panel visibility recovery", error);
                }
            }
        }

        // Remaining modules are independent add-ons. A failure in one should
        // never tear down a successfully mounted and initialized main panel.
        const optionalInitializers = [
            ["Bubble button", "./ui/bubbleButton.js", "bubbleButton", "init"],
            ["Action hotbar", "./ui/hotbar.js", "hotbar", "init"],
            ["Prompt macros", "./inject/macro.js", null, "initMacros"],
            ["Pre-turn hooks", "./inject/preTurn.js", null, "initPreTurn"],
            ["Post-turn hooks", "./inject/postTurn.js", null, "initPostTurn"],
            ["Bond line hooks", "./inject/bondLine.js", null, "initBondLines"],
            ["Generation interceptor", "./inject/interceptor.js", null, "initInterceptor"],
            ["Generic quick action hook", "./inject/quickBattle.js", null, "initQuickBattle"],
            ["SAO quick action hook", "./inject/saoQuickBattle.js", null, "initSaoQuickBattle"],
            ["Router heat button", "./inject/routerHeat.js", null, "initRouterHeat"],
            ["World Info ordering", "./inject/wiOrdering.js", null, "initWiOrdering"],
            ["Attachment restore", "./util/messageDom.js", null, "initAttachmentRestore"],
            ["SAO chat display hook", "./ui/saoChatHook.js", null, "initSaoChatHook"],
        ];

        for (const [label, path, objectName, methodName] of optionalInitializers) {
            const mod = await loadModule(path, label);
            if (!mod) continue;
            const fn = objectName ? mod[objectName]?.[methodName] : mod[methodName];
            if (typeof fn === "function") await attempt(`${label} initialization`, () => fn.call(objectName ? mod[objectName] : mod));
            else recordStartupError(`${label} initialization`, new Error(`Expected ${objectName ? `${objectName}.` : ""}${methodName} export was not found.`));
        }

        // Retry SAO detection on chat changes in the normal pre-turn hook; all
        // app-level UI can still operate if that optional hook failed.
        if (mainPanelReady) logStage("Floating panel initialized", { visible: $("#gm_floating_window").is(":visible") });
        renderStartupDiagnostics();
        logStage(startupErrors.length ? "Initialization completed with warnings" : "Initialization complete", { warnings: startupErrors.length });
        return { ok: mainPanelReady, warnings: startupErrors.length };
    })();
    return startupPromise;
}

async function attempt(stage, callback) {
    try {
        return await callback();
    } catch (error) {
        recordStartupError(stage, error);
        return null;
    }
}

// Register before SillyTavern emits APP_INITIALIZED. Current ST also auto-fires
// this event for late listeners; the fallback supports older/standalone hosts.
const context = getContext();
const startupRegistration = registerUiStartup(context, initializeGameManager, callback => {
    // The emergency bootstrap must not depend on jQuery being present. The
    // normal SillyTavern path uses APP_INITIALIZED; this fallback is for older
    // or standalone hosts only.
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", callback, { once: true });
    } else {
        queueMicrotask(callback);
    }
});
logStage(`UI startup registered via ${startupRegistration.mode}`, { version: extensionVersion });
