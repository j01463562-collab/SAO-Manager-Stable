// SAO Living World v8.2.0 Chronology, Event Journal, Divergence & Quick Battle History View.
// Shows idempotent eventJournal timeline, Divergence Ledger, Quick Battle rounds, and CAMPAIGN SAVE snapshots.

import { stateManager } from "../core/stateManager.js";
import { confirmAction } from "./confirmModal.js";
import { gmNotify } from "../core/debug.js";
import { fadeOutRemove } from "../util/fx.js";

let _histCategory = "all";
let _histQuery = "";

function openSaveSnapshotModal(save) {
    const overlay = $("<div>").addClass("gm_modal_overlay");
    const dialog = $("<div>").addClass("gm_modal");
    const close = () => fadeOutRemove(overlay);
    const pre = $("<textarea>").addClass("gm_modal_textarea").prop("readonly", true).val(save.raw || "");
    const copyBtn = $("<button>").attr("type", "button").addClass("menu_button gm_modal_save").text("Copy CAMPAIGN SAVE");
    copyBtn.on("click", async () => {
        try {
            await navigator.clipboard?.writeText(save.raw || "");
            gmNotify("Copied CAMPAIGN SAVE to clipboard.", "success");
        } catch {
            gmNotify("Select the text and copy manually.", "info");
        }
    });
    dialog.append(
        $("<b>").text(`CAMPAIGN SAVE · ${save.era || "SAO"}${save.day != null ? ` · Day ${save.day}` : ""}`),
        pre,
        $("<div>").addClass("gm_modal_actions").append(
            $("<button>").attr("type", "button").addClass("menu_button").text("Close").on("click", close),
            copyBtn,
        ),
    );
    overlay.append(dialog).appendTo("body");
    overlay.on("mousedown", e => { if (e.target === overlay[0]) close(); });
}

export function renderSaoHistory(container) {
    const data = stateManager.getData();
    const sc = data.saoCampaign || {};
    const events = Array.isArray(data.eventJournal) ? data.eventJournal : [];
    const qbJournal = Array.isArray(sc.quickBattleJournal) ? sc.quickBattleJournal : [];
    const divergence = Array.isArray(sc.divergenceLedger) ? sc.divergenceLedger : [];
    const saves = Array.isArray(sc.campaignSaves) ? sc.campaignSaves : [];

    const wrap = $("<div>").addClass("gm_list gm_sao_history");
    const header = $("<div>").addClass("gm_section_header").append(
        $("<b>").text(`Campaign Chronology & History (${events.length})`),
        $("<span>").addClass("gm_section_hint").text("Idempotent HUD event log, divergence ledger, Quick Battle rounds, and CAMPAIGN SAVE snapshots."),
    );
    if (events.length) {
        const clearBtn = $("<button>").attr("type", "button").addClass("menu_button gm_small_btn")
            .append($("<i>").addClass("fa-solid fa-broom"), $("<span>").text(" Clear Log"));
        clearBtn.on("click", async () => {
            const ok = await confirmAction({
                title: "Clear Event Journal?",
                message: "Removes recorded timeline delta entries for this chat. Character sheets, quests, and saves are kept.",
                confirmLabel: "Clear Journal",
            });
            if (ok) stateManager.clearEventJournal();
        });
        header.append(clearBtn);
    }
    wrap.append(header);

    // Search + Category Filter Bar
    const searchRow = $("<div>").addClass("gm_sao_hist_controls");
    const searchInput = $("<input>").attr({ type: "search", placeholder: "Filter events..." })
        .addClass("gm_input gm_sao_hist_search")
        .val(_histQuery);
    searchInput.on("input", () => {
        _histQuery = String(searchInput.val() || "");
        stateManager.emitChange("ui_refresh");
    });
    searchRow.append(searchInput);

    const categories = ["all", "combat", "progression", "loot", "quest", "world", "relationship", "divergence", "save"];
    const pills = $("<div>").addClass("gm_sao_filter_pills");
    for (const cat of categories) {
        const count = cat === "all" ? events.length : events.filter(e => e.category === cat).length;
        if (cat !== "all" && count === 0) continue;
        const btn = $("<button>").attr("type", "button")
            .addClass("gm_sao_filter_pill")
            .toggleClass("active", _histCategory === cat)
            .text(`${cat} (${count})`);
        btn.on("click", () => {
            _histCategory = cat;
            stateManager.emitChange("ui_refresh");
        });
        pills.append(btn);
    }
    wrap.append(searchRow, pills);

    // 1. Chronological Event Journal (newest first)
    const needle = _histQuery.trim().toLowerCase();
    const filteredEvents = [...events].reverse().filter(ev => {
        if (_histCategory !== "all" && ev.category !== _histCategory) return false;
        if (needle && !String(ev.summary || "").toLowerCase().includes(needle) && !String(ev.subject || "").toLowerCase().includes(needle)) {
            return false;
        }
        return true;
    });

    const timeline = $("<section>").addClass("gm_sao_campaign_section");
    timeline.append($("<div>").addClass("gm_section_header").append($("<b>").text(`Event Timeline (${filteredEvents.length})`)));
    const evList = $("<div>").addClass("gm_entry_list");
    for (const ev of filteredEvents.slice(0, 100)) {
        const row = $("<div>").addClass("gm_entry_row gm_sao_hist_row");
        const top = $("<div>").addClass("gm_entry_top");
        const main = $("<div>").addClass("gm_entry_main");
        main.append(
            $("<span>").addClass("gm_sao_campaign_chip").text(String(ev.category || "world").toUpperCase()),
            $("<span>").addClass("gm_sao_hist_summary").text(ev.summary),
        );
        const timeText = ev.day != null ? `Day ${ev.day}` : (ev.ts ? new Date(ev.ts).toLocaleTimeString() : "");
        top.append(main, $("<span>").addClass("gm_entry_meta").text(timeText));
        row.append(top);
        evList.append(row);
    }
    if (!filteredEvents.length) {
        evList.append($("<div>").addClass("gm_empty").text("No timeline events match the current filter."));
    }
    timeline.append(evList);
    wrap.append(timeline);

    // 2. Divergence Ledger
    if (divergence.length || sc.divergence) {
        const divBox = $("<section>").addClass("gm_sao_campaign_section");
        divBox.append($("<div>").addClass("gm_section_header").append($("<b>").text(`Canon Divergence Ledger (${divergence.length || 1})`)));
        const body = $("<div>").addClass("gm_sao_campaign_section_body");
        if (divergence.length) {
            for (const d of [...divergence].reverse()) {
                body.append($("<div>").addClass("gm_sao_campaign_line").append(
                    $("<span>").addClass("gm_sao_campaign_label").text([d.era, d.day != null ? `Day ${d.day}` : ""].filter(Boolean).join(" · ") || "Divergence"),
                    $("<span>").addClass("gm_sao_campaign_value").text(d.summary),
                ));
            }
        } else {
            body.append($("<div>").addClass("gm_sao_campaign_value").text(sc.divergence));
        }
        divBox.append(body);
        wrap.append(divBox);
    }

    // 3. Quick Battle Encounters
    if (qbJournal.length) {
        const qbBox = $("<section>").addClass("gm_sao_campaign_section");
        qbBox.append($("<div>").addClass("gm_section_header").append($("<b>").text(`SAO Quick Battle Encounters (${qbJournal.length})`)));
        const list = $("<div>").addClass("gm_entry_list");
        for (const enc of [...qbJournal].reverse()) {
            const det = $("<details>").addClass("gm_contest_log_round");
            det.append($("<summary>").text(
                `${enc.encounterId} · ${enc.location || enc.era || "Battle"} · ${enc.rounds} rd(s) · ${enc.status} · ${enc.narrationStatus}`
            ));
            for (const ev of enc.events || []) {
                det.append($("<div>").addClass("gm_entry_meta").text(
                    `R${ev.round}: ${ev.actor || "?"}${ev.skillName ? ` [${ev.skillName}]` : ""}${ev.targetName ? ` → ${ev.targetName}` : ""}${Number.isFinite(ev.damage) ? ` · ${ev.damage} dmg` : ""}${ev.defeated ? " (DEFEATED)" : ""}`
                ));
            }
            list.append(det);
        }
        qbBox.append(list);
        wrap.append(qbBox);
    }

    // 4. Captured CAMPAIGN SAVE Blocks
    if (saves.length) {
        const saveBox = $("<section>").addClass("gm_sao_campaign_section");
        saveBox.append($("<div>").addClass("gm_section_header").append($("<b>").text(`Captured CAMPAIGN SAVE Snapshots (${saves.length})`)));
        const list = $("<div>").addClass("gm_entry_list");
        for (const sv of [...saves].reverse()) {
            const row = $("<div>").addClass("gm_entry_row");
            const top = $("<div>").addClass("gm_entry_top");
            top.append(
                $("<span>").addClass("gm_entry_name").text(`CAMPAIGN SAVE · ${sv.era || "SAO"}${sv.day != null ? ` · Day ${sv.day}` : ""}`),
                $("<button>").attr("type", "button").addClass("menu_button gm_small_btn").text("Inspect").on("click", () => openSaveSnapshotModal(sv)),
            );
            row.append(top);
            list.append(row);
        }
        saveBox.append(list);
        wrap.append(saveBox);
    }

    container.append(wrap);
}
