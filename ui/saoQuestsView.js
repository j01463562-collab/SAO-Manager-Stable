// SAO Living World v8.2.0 Quests, Open Threads & Request Board View.
// Persists all changes via stateManager CRUD helpers to SillyTavern chatMetadata.

import { stateManager } from "../core/stateManager.js";
import { SAO82_QUEST_STATUSES } from "../core/adapters/sao82/sao82Constants.js";
import { gmNotify } from "../core/debug.js";

const STATUS_LABELS = {
    accepted: "Accepted",
    attempted: "Attempted",
    partial: "Partial",
    complete: "Complete",
    failed: "Failed",
    abandoned: "Abandoned",
    disputed: "Disputed",
};

let _filterStatus = "all";
let _showAddForm = false;

export function renderSaoQuests(container, edit = false) {
    const data = stateManager.getData();
    const sc = data.saoCampaign || {};
    const quests = Array.isArray(data.quests) ? data.quests : [];
    const wrap = $("<div>").addClass("gm_list gm_sao_quests");

    const header = $("<div>").addClass("gm_section_header").append(
        $("<b>").text(`Quests & Objectives (${quests.length})`),
        $("<span>").addClass("gm_section_hint").text("SAO v8.2 objective directive, open threads, and request board ledger."),
    );
    const addToggle = $("<button>").attr("type", "button").addClass("menu_button gm_small_btn gm_add_btn")
        .append($("<i>").addClass("fa-solid fa-plus"), $("<span>").text(_showAddForm ? " Close" : " Add Quest"));
    addToggle.on("click", () => {
        _showAddForm = !_showAddForm;
        stateManager.emitChange("ui_refresh");
    });
    header.append(addToggle);
    wrap.append(header);

    // Campaign Directive Banner
    if (sc.campaignObjective) {
        wrap.append(
            $("<div>").addClass("gm_sao_objective_banner").append(
                $("<div>").addClass("gm_sao_campaign_kicker").text("CAMPAIGN OBJECTIVE DIRECTIVE"),
                $("<div>").addClass("gm_sao_objective_text").text(sc.campaignObjective),
            ),
        );
    }

    // Inline Add Quest Form
    if (_showAddForm) {
        const form = $("<div>").addClass("gm_sao_inline_form");
        const titleIn = $("<input>").attr({ type: "text", placeholder: "Quest or request title..." }).addClass("gm_input");
        const reqIn = $("<input>").attr({ type: "text", placeholder: "Requester / NPC (optional)" }).addClass("gm_input");
        const locIn = $("<input>").attr({ type: "text", placeholder: "Floor / Location (optional)" }).addClass("gm_input");
        const rewIn = $("<input>").attr({ type: "text", placeholder: "Reward (e.g. 1,200 col · Potion ×2)" }).addClass("gm_input");
        const statusSel = $("<select>").addClass("gm_input");
        for (const st of SAO82_QUEST_STATUSES) {
            statusSel.append($("<option>").val(st).text(STATUS_LABELS[st] || st));
        }
        const notesIn = $("<textarea>").attr({ placeholder: "Notes or completion requirements..." }).addClass("gm_input");

        const saveBtn = $("<button>").attr("type", "button").addClass("menu_button gm_small_btn gm_modal_save")
            .append($("<i>").addClass("fa-solid fa-check"), $("<span>").text(" Save Quest"));
        saveBtn.on("click", () => {
            const title = String(titleIn.val() || "").trim();
            if (!title) {
                gmNotify("Enter a quest title first.", "warning");
                return;
            }
            stateManager.addQuest({
                title,
                status: String(statusSel.val() || "accepted"),
                requester: String(reqIn.val() || ""),
                location: String(locIn.val() || sc.location?.raw || ""),
                reward: String(rewIn.val() || ""),
                notes: String(notesIn.val() || ""),
                saoKind: "request",
            });
            _showAddForm = false;
            gmNotify(`Added quest "${title}".`, "success");
        });

        form.append(
            $("<div>").addClass("gm_sao_form_grid").append(titleIn, statusSel, reqIn, locIn, rewIn),
            notesIn,
            $("<div>").addClass("gm_sao_form_actions").append(saveBtn),
        );
        wrap.append(form);
    }

    // Status Filter Strip
    const counts = { all: quests.length };
    for (const st of SAO82_QUEST_STATUSES) counts[st] = 0;
    for (const q of quests) counts[q.status] = (counts[q.status] || 0) + 1;

    const filters = $("<div>").addClass("gm_sao_filter_pills");
    const addFilterBtn = (key, label) => {
        if (key !== "all" && !counts[key]) return;
        const btn = $("<button>").attr("type", "button")
            .addClass("gm_sao_filter_pill")
            .toggleClass("active", _filterStatus === key)
            .text(`${label} (${counts[key] || 0})`);
        btn.on("click", () => {
            _filterStatus = key;
            stateManager.emitChange("ui_refresh");
        });
        filters.append(btn);
    };
    addFilterBtn("all", "All");
    for (const st of SAO82_QUEST_STATUSES) addFilterBtn(st, STATUS_LABELS[st] || st);
    wrap.append(filters);

    // Filtered Quest Cards
    const filtered = _filterStatus === "all"
        ? quests
        : quests.filter(q => q.status === _filterStatus);

    const list = $("<div>").addClass("gm_entry_list");
    for (const q of filtered) {
        const card = $("<div>").addClass(`gm_entry_row gm_sao_quest_card gm_quest_status_${q.status || "accepted"}`);
        const top = $("<div>").addClass("gm_entry_top");

        const titleWrap = $("<div>").addClass("gm_entry_main");
        const kindBadge = $("<span>").addClass("gm_sao_campaign_chip")
            .text(q.saoKind === "campaign_objective" ? "MAIN" : q.saoKind === "thread" ? "THREAD" : "QUEST");
        titleWrap.append(kindBadge, $("<span>").addClass("gm_entry_name").text(q.title));

        const actions = $("<div>").addClass("gm_entry_actions");
        const statusSel = $("<select>").addClass("gm_sao_status_select").attr("title", "Quest status");
        for (const st of SAO82_QUEST_STATUSES) {
            statusSel.append($("<option>").val(st).text(STATUS_LABELS[st] || st));
        }
        statusSel.val(SAO82_QUEST_STATUSES.includes(q.status) ? q.status : "accepted");
        statusSel.on("change", () => {
            stateManager.updateQuest(q.id, { status: statusSel.val() });
        });
        actions.append(statusSel);

        if (q.status !== "complete") {
            const doneBtn = $("<button>").attr({ type: "button", title: "Mark Complete" })
                .addClass("gm_icon_btn")
                .append($("<i>").addClass("fa-solid fa-check"));
            doneBtn.on("click", () => stateManager.updateQuest(q.id, { status: "complete" }));
            actions.append(doneBtn);
        }
        if (edit || q.saoKind !== "campaign_objective") {
            const delBtn = $("<button>").attr({ type: "button", title: "Remove quest" })
                .addClass("gm_icon_btn")
                .append($("<i>").addClass("fa-solid fa-trash"));
            delBtn.on("click", () => stateManager.removeQuest(q.id));
            actions.append(delBtn);
        }

        top.append(titleWrap, actions);
        card.append(top);

        const metaBits = [
            q.requester ? `From: ${q.requester}` : "",
            q.location ? `At: ${q.location}` : "",
            q.reward ? `Reward: ${q.reward}` : "",
        ].filter(Boolean);
        if (metaBits.length) {
            card.append($("<div>").addClass("gm_entry_meta").text(metaBits.join(" · ")));
        }
        if (q.notes) {
            card.append($("<div>").addClass("gm_entry_desc").text(q.notes));
        }
        list.append(card);
    }

    if (!filtered.length) {
        list.append($("<div>").addClass("gm_empty").text(
            quests.length
                ? `No quests with status "${STATUS_LABELS[_filterStatus] || _filterStatus}".`
                : "No quests or open threads tracked yet. They populate automatically from the v8.2 HUD or via Add Quest."
        ));
    }

    wrap.append(list);
    container.append(wrap);
}
