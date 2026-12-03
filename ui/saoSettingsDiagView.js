// SAO Definitive Edition System, Diagnostics & Integration Settings View.
// Exposes adapter detection, runtime parse/sync/injection telemetry, JavaScript-only
// combat/narration handoff status, manual history re-sync, and state integrity.

import { extension_settings, getContext } from "../../../../extensions.js";
import { saveSettingsDebounced } from "../../../../../script.js";
import { extensionName, extensionVersion, schemaVersion } from "../core/constants.js";
import { stateManager } from "../core/stateManager.js";
import { detectActiveWorldAdapter } from "../core/adapters/worldRegistry.js";
import { saoRuntimeMetrics, isGenericPlayerAlias } from "../core/adapters/sao82/index.js";
import { isSaoChatMode } from "../core/features.js";
import { nativeSaoPromptInjectionEnabled } from "../inject/nativePromptInjection.js";
import { syncRecentSaoHistory } from "../inject/postTurn.js";
import { gmNotify } from "../core/debug.js";

function runIntegrityAudit() {
    const data = stateManager.getData();
    const sc = data.saoCampaign || {};
    const issues = [];
    const checks = [];

    const player = (data.characters || []).find(c => c.saoPlayer);
    if (!player) issues.push("No active player sheet marked (saoPlayer). Send or re-sync a WORLD STATE HUD.");
    else if (isGenericPlayerAlias(player.name)) issues.push(`Player sheet uses generic alias "${player.name}" instead of a real character name.`);
    else checks.push(`Player identity: ${player.name} (Lv ${player.progression?.level ?? "?"})`);

    const activeWallet = (data.sharedResources || []).find(r => r?.saoWalletKey === sc.activeWalletKey);
    if (sc.active && !activeWallet) issues.push(`Active lane wallet "${sc.activeWalletKey}" not yet funded in sharedResources.`);
    else if (activeWallet) checks.push(`Lane wallet: ${activeWallet.name} = ${activeWallet.qty} ${activeWallet.unit || ""}`);

    const duplicateNames = [];
    const seen = new Set();
    for (const c of data.characters || []) {
        const key = String(c.name || "").trim().toLowerCase();
        if (seen.has(key)) duplicateNames.push(c.name);
        seen.add(key);
    }
    if (duplicateNames.length) issues.push(`Duplicate party sheets: ${duplicateNames.join(", ")}`);
    else checks.push(`Party sheets unique (${(data.characters || []).length} tracked)`);

    checks.push(`Schema v${data.schemaVersion ?? 1} · Card adapter ${sc.version || "uninitialized"}`);
    checks.push(`Quests: ${(data.quests || []).length} · Relationships: ${(data.relationships || []).length} · Events: ${(data.eventJournal || []).length}`);
    return { issues, checks };
}

let _lastAudit = null;

export function renderSaoSettingsDiag(container) {
    const st = getContext();
    const s = extension_settings[extensionName] || {};
    const adapter = detectActiveWorldAdapter(st?.characters?.[st?.characterId]);
    const saoActive = isSaoChatMode();

    const wrap = $("<div>").addClass("gm_list gm_sao_diag");
    wrap.append($("<div>").addClass("gm_section_header").append(
        $("<b>").text("Cardinal System Diagnostics & Controls"),
        $("<span>").addClass("gm_section_hint").text(`SAO Game Manager ${extensionVersion} · Schema v${schemaVersion}`),
    ));

    // Adapter & Runtime Summary
    const statusBox = $("<section>").addClass("gm_sao_campaign_section");
    statusBox.append($("<div>").addClass("gm_section_header").append($("<b>").text("Active Adapter & Performance")));
    const metricsGrid = $("<div>").addClass("gm_sao_diag_grid");
    const metricCard = (label, val) => $("<div>").addClass("gm_sao_diag_card").append(
        $("<span>").addClass("gm_sao_campaign_label").text(label),
        $("<b>").addClass("gm_sao_diag_val").text(val),
    );
    metricsGrid.append(
        metricCard("Detected World", adapter ? `${adapter.name} v${adapter.version}` : "Generic / Manual"),
        metricCard("Chat Mode", saoActive ? "SAO Deterministic" : "Standard GM"),
        metricCard("Last Parse", `${saoRuntimeMetrics.lastParseMs} ms (${saoRuntimeMetrics.parses} total)`),
        metricCard("Last State Sync", `${saoRuntimeMetrics.lastSyncMs} ms (${saoRuntimeMetrics.syncs} total)`),
        metricCard("Injection Size", `${saoRuntimeMetrics.lastInjectionChars} chars`),
        metricCard("Prompt Delivery", nativeSaoPromptInjectionEnabled() ? "Native SillyTavern API" : (s.sao_native_prompt_injection === false ? "Legacy macro fallback" : "Unavailable / disabled")),
        metricCard("LLM Calls Saved", `${saoRuntimeMetrics.llmCallsSkipped} skipped / ${saoRuntimeMetrics.llmCallsMade} run`),
    );
    statusBox.append(metricsGrid);
    wrap.append(statusBox);

    // SAO Runtime Switches
    const toggleBox = $("<section>").addClass("gm_sao_campaign_section");
    toggleBox.append($("<div>").addClass("gm_section_header").append($("<b>").text("SAO Engine Behavior")));
    const toggles = $("<div>").addClass("gm_sao_campaign_section_body");
    toggles.append($("<div>").addClass("gm_entry_meta").text(
        "Combat, HP/MP, cooldowns, journal persistence, and HUD synchronization run in JavaScript. The Game Manager does not call an LLM for SAO pre-pass or post-pass tracking. The only model generation during ordinary play is SillyTavern's normal story response when you send a message or request battle narration."
    ));

    const makeToggle = (key, label, hint, fallback = false) => {
        const cb = $("<input>").attr("type", "checkbox").prop("checked", s[key] ?? fallback);
        cb.on("change", () => {
            s[key] = cb.prop("checked");
            saveSettingsDebounced();
            const domMap = {
                feature_sao_quick_battle: "#gm_setting_feat_sao_quick",
                cache_first: "#gm_setting_cache_first",
                feature_injection: "#gm_setting_feat_injection",
            };
            if (domMap[key]) $(domMap[key]).prop("checked", s[key]);
            stateManager.emitChange("settings_updated");
        });
        return $("<label>").addClass("checkbox_label").attr("title", hint).append(cb, $("<span>").text(label));
    };

    toggles.append(
        makeToggle("feature_sao_quick_battle", "SAO Quick Battle bolt (JavaScript Cardinal combat)", "Enables the lightning bolt button for deterministic Quick Battle rounds.", true),
        makeToggle("feature_injection", "Compact State Injection", "Injects compact campaign/turn state. A queued Quick Battle history is still delivered for narration even when ordinary context injection is off.", true),
        makeToggle("sao_native_prompt_injection", "Native SillyTavern Prompt Injection (recommended)", "Uses SillyTavern's setExtensionPrompt API automatically; no Prompt Manager macros are required. Turn this off only when using the two legacy macros in your preset.", true),
        makeToggle("cache_first", "Cache-First Prompt Split", "Keeps stable campaign baseline in low-priority and live turn state in high-priority.", true),
    );
    toggleBox.append(toggles);
    wrap.append(toggleBox);

    // Maintenance Actions
    const actBox = $("<section>").addClass("gm_sao_campaign_section");
    actBox.append($("<div>").addClass("gm_section_header").append($("<b>").text("Maintenance & Recovery")));
    const btnRow = $("<div>").addClass("gm_sao_qb_buttons");

    const resyncBtn = $("<button>").attr("type", "button").addClass("menu_button gm_small_btn")
        .append($("<i>").addClass("fa-solid fa-rotate"), $("<span>").text(" Re-Sync Chat History"));
    resyncBtn.on("click", async () => {
        const ok = await syncRecentSaoHistory({ force: true, notify: true });
        if (!ok) gmNotify("No SAO HUD blocks found in recent chat messages.", "info");
        stateManager.emitChange("ui_refresh");
    });

    const saveBtn = $("<button>").attr("type", "button").addClass("menu_button gm_small_btn")
        .append($("<i>").addClass("fa-solid fa-floppy-disk"), $("<span>").text(" Flush State to Chat"));
    saveBtn.on("click", async () => {
        const ok = await stateManager.flush();
        gmNotify(ok ? "Chat metadata saved." : "Could not flush chat metadata.", ok ? "success" : "warning");
    });

    const auditBtn = $("<button>").attr("type", "button").addClass("menu_button gm_small_btn")
        .append($("<i>").addClass("fa-solid fa-stethoscope"), $("<span>").text(" Validate State Integrity"));
    auditBtn.on("click", () => {
        _lastAudit = runIntegrityAudit();
        stateManager.emitChange("ui_refresh");
    });

    const zipBtn = $("<button>").attr("type", "button").addClass("menu_button gm_small_btn")
        .append($("<i>").addClass("fa-solid fa-file-zipper"), $("<span>").text(" Download Definitive ZIP"));
    zipBtn.on("click", async () => {
        try {
            const res = await fetch("/download/SAO-Game-Manager-Definitive-Edition.zip");
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const blob = await res.blob();
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = "SAO-Game-Manager-Definitive-Edition.zip";
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 4000);
            gmNotify("Downloading SAO-Game-Manager-Definitive-Edition.zip", "success");
        } catch {
            gmNotify("Direct ZIP route is available when running the standalone host server (or extract from the repo).", "info");
        }
    });

    btnRow.append(resyncBtn, saveBtn, auditBtn, zipBtn);
    actBox.append(btnRow);

    if (_lastAudit) {
        const resDiv = $("<div>").addClass("gm_sao_audit_report");
        if (_lastAudit.issues.length) {
            for (const iss of _lastAudit.issues) {
                resDiv.append($("<div>").addClass("gm_sao_audit_warn").text(`⚠ ${iss}`));
            }
        } else {
            resDiv.append($("<div>").addClass("gm_sao_audit_ok").text("✓ All integrity checks passed."));
        }
        for (const ck of _lastAudit.checks) {
            resDiv.append($("<div>").addClass("gm_entry_meta").text(`• ${ck}`));
        }
        actBox.append(resDiv);
    }

    wrap.append(actBox);
    container.append(wrap);
}
