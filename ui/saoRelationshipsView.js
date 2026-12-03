// SAO Living World v8.2.0 Relationships, Pair Interactions & NPC Directory View.
// Displays Pair Interaction focus, tracked relationships, and persistent NPC metadata.

import { stateManager } from "../core/stateManager.js";
import { gmNotify } from "../core/debug.js";
import { bondsVisible } from "./bondsView.js";
import { stageLabel } from "../core/bonds.js";

const STANCE_OPTIONS = [
    "Party Ally",
    "Trusted Partner",
    "Close Friend",
    "Guildmate",
    "Acquaintance",
    "Scene Contact",
    "Rival",
    "Neutral",
    "Suspicious",
    "Hostile",
];

let _showAddRel = false;

export function renderSaoRelationships(container, edit = false) {
    const data = stateManager.getData();
    const sc = data.saoCampaign || {};
    const rels = Array.isArray(data.relationships) ? data.relationships : [];
    const chars = Array.isArray(data.characters) ? data.characters : [];
    const wrap = $("<div>").addClass("gm_list gm_sao_relationships");

    const header = $("<div>").addClass("gm_section_header").append(
        $("<b>").text(`Relationships & Scene Cast (${rels.length})`),
        $("<span>").addClass("gm_section_hint").text("Pair interactions, ally standings, stances, and last-seen provenance."),
    );
    const addBtn = $("<button>").attr("type", "button").addClass("menu_button gm_small_btn gm_add_btn")
        .append($("<i>").addClass("fa-solid fa-plus"), $("<span>").text(_showAddRel ? " Close" : " Add Contact"));
    addBtn.on("click", () => {
        _showAddRel = !_showAddRel;
        stateManager.emitChange("ui_refresh");
    });
    header.append(addBtn);
    wrap.append(header);

    // Active Pair Interaction Highlight (v8.2 Pair interaction line)
    if (Array.isArray(sc.pairInteraction) && sc.pairInteraction.length) {
        wrap.append(
            $("<div>").addClass("gm_sao_pair_banner").append(
                $("<div>").addClass("gm_sao_campaign_kicker").text("ACTIVE PAIR INTERACTION"),
                $("<div>").addClass("gm_sao_pair_names").text(sc.pairInteraction.join(" ↔ ")),
                sc.tracks ? $("<div>").addClass("gm_entry_meta").text(`Tracks: ${sc.tracks}`) : null,
            ),
        );
    }

    // Inline Add Relationship Form
    if (_showAddRel) {
        const form = $("<div>").addClass("gm_sao_inline_form");
        const nameIn = $("<input>").attr({ type: "text", placeholder: "Character / NPC name..." }).addClass("gm_input");
        const roleIn = $("<input>").attr({ type: "text", placeholder: "Role (e.g. Vanguard, Blacksmith)" }).addClass("gm_input");
        const weaponIn = $("<input>").attr({ type: "text", placeholder: "Weapon / Class (optional)" }).addClass("gm_input");
        const stanceSel = $("<select>").addClass("gm_input");
        for (const st of STANCE_OPTIONS) stanceSel.append($("<option>").val(st).text(st));
        const notesIn = $("<textarea>").attr({ placeholder: "Standing notes, vows, debts, or shared history..." }).addClass("gm_input");

        const saveBtn = $("<button>").attr("type", "button").addClass("menu_button gm_small_btn gm_modal_save")
            .append($("<i>").addClass("fa-solid fa-check"), $("<span>").text(" Save Contact"));
        saveBtn.on("click", () => {
            const name = String(nameIn.val() || "").trim();
            if (!name) {
                gmNotify("Enter a character name.", "warning");
                return;
            }
            stateManager.addRelationship({
                name,
                role: String(roleIn.val() || ""),
                weapon: String(weaponIn.val() || ""),
                stance: String(stanceSel.val() || "Acquaintance"),
                notes: String(notesIn.val() || ""),
            });
            _showAddRel = false;
            gmNotify(`Added relationship for ${name}.`, "success");
        });
        form.append(
            $("<div>").addClass("gm_sao_form_grid").append(nameIn, stanceSel, roleIn, weaponIn),
            notesIn,
            $("<div>").addClass("gm_sao_form_actions").append(saveBtn),
        );
        wrap.append(form);
    }

    const list = $("<div>").addClass("gm_entry_list");
    for (const rel of rels) {
        const sheet = chars.find(c => String(c.name || "").toLowerCase() === String(rel.name || "").toLowerCase());
        const card = $("<div>").addClass("gm_entry_row gm_sao_rel_card").toggleClass("gm_rel_pair_active", !!rel.activePair);
        const top = $("<div>").addClass("gm_entry_top");

        const main = $("<div>").addClass("gm_entry_main");
        main.append($("<span>").addClass("gm_entry_name").text(rel.name));
        if (rel.activePair) main.append($("<span>").addClass("gm_sao_campaign_chip mode").text("IN PAIR"));
        if (sheet) main.append($("<span>").addClass("gm_sao_campaign_chip").text("IN PARTY"));
        if (bondsVisible() && sheet?.bond?.stage) {
            main.append($("<span>").addClass("gm_sao_campaign_chip branch").text(stageLabel(sheet.bond.stage)));
        }

        const actions = $("<div>").addClass("gm_entry_actions");
        const stanceSel = $("<select>").addClass("gm_sao_status_select").attr("title", "Relationship stance");
        const options = STANCE_OPTIONS.includes(rel.stance) ? STANCE_OPTIONS : [rel.stance, ...STANCE_OPTIONS].filter(Boolean);
        for (const opt of options) stanceSel.append($("<option>").val(opt).text(opt));
        stanceSel.val(rel.stance || "Acquaintance");
        stanceSel.on("change", () => {
            stateManager.updateRelationship(rel.id, { stance: stanceSel.val() });
        });
        actions.append(stanceSel);

        if (edit) {
            const pairBtn = $("<button>").attr({ type: "button", title: "Toggle Active Pair highlight" })
                .addClass("gm_icon_btn")
                .append($("<i>").addClass(rel.activePair ? "fa-solid fa-heart" : "fa-regular fa-heart"));
            pairBtn.on("click", () => stateManager.updateRelationship(rel.id, { activePair: !rel.activePair }));
            const delBtn = $("<button>").attr({ type: "button", title: "Remove relationship" })
                .addClass("gm_icon_btn")
                .append($("<i>").addClass("fa-solid fa-trash"));
            delBtn.on("click", () => stateManager.removeRelationship(rel.id));
            actions.append(pairBtn, delBtn);
        }

        top.append(main, actions);
        card.append(top);

        const meta = [
            rel.role,
            rel.weapon,
            rel.lastDay != null ? `Day ${rel.lastDay}` : "",
            rel.lastLocation,
        ].filter(Boolean).join(" · ");
        if (meta) card.append($("<div>").addClass("gm_entry_meta").text(meta));

        const notesRow = $("<div>").addClass("gm_sao_rel_notes_row");
        const noteInput = $("<input>")
            .attr({ type: "text", placeholder: "Add relationship notes..." })
            .addClass("gm_input gm_sao_rel_note_input")
            .val(rel.notes || "");
        noteInput.on("change", () => {
            stateManager.updateRelationship(rel.id, { notes: String(noteInput.val() || "").trim() });
        });
        notesRow.append(noteInput);
        card.append(notesRow);
        list.append(card);
    }

    if (!rels.length) {
        list.append($("<div>").addClass("gm_empty").text("No relationships tracked yet. Party allies and Pair interaction partners sync automatically from the HUD."));
    }
    wrap.append(list);

    // Directory Overview for Non-Party Scene NPCs
    const dirEntries = Object.values(sc.npcDirectory || {}).filter(e =>
        e?.name && !rels.some(r => String(r.name || "").toLowerCase() === String(e.name).toLowerCase())
    );
    if (dirEntries.length) {
        const dirWrap = $("<div>").addClass("gm_sao_campaign_section");
        dirWrap.append($("<div>").addClass("gm_section_header").append($("<b>").text(`Scene & Historical NPCs (${dirEntries.length})`)));
        const chips = $("<div>").addClass("gm_roster_chips");
        for (const npc of dirEntries) {
            const label = [npc.name, npc.lastSeenDay != null ? `Day ${npc.lastSeenDay}` : ""].filter(Boolean).join(" · ");
            const chip = $("<div>").addClass("gm_roster_chip")
                .attr("title", [npc.role, npc.weapon, npc.lastSeenPlace, "Click + to promote to Relationships"].filter(Boolean).join(" · "))
                .append($("<span>").text(label));
            const promoteRel = $("<button>").attr({ type: "button", title: "Track in Relationships" })
                .addClass("gm_icon_btn")
                .append($("<i>").addClass("fa-solid fa-plus"));
            promoteRel.on("click", () => {
                stateManager.addRelationship({
                    name: npc.name,
                    role: npc.role || "",
                    weapon: npc.weapon || "",
                    stance: "Scene Contact",
                });
            });
            chip.append(promoteRel);
            chips.append(chip);
        }
        dirWrap.append(chips);
        wrap.append(dirWrap);
    }

    container.append(wrap);
}
