// SAO Living World v8.2.0 Campaign Dashboard (Definitive Edition).
// Displays synchronized v8.2 World State, Era/Lane/Branch, Clock/UW Clock,
// Location hierarchy, Player identity/wallet, Party/Scene NPCs, Live Combat,
// Quick Battle controls, and portable CAMPAIGN SAVE Export / Import.

import { stateManager } from "../core/stateManager.js";
import { progression } from "../core/progression.js";
import { isSaoTree, saoXpToNext } from "../core/saoSkillCatalog.js";
import { getManagerChatStore } from "../core/chatStorage.js";
import { gmSettings, getQuickBattle, setQuickBattle } from "../core/features.js";
import {
    ensureJournal, activeEncounter, pendingNarration, journalStatusLine,
} from "../core/saoCombat/saoQuickBattleJournal.js";
import { narrateCompletedBattle } from "../inject/saoQuickBattle.js";
import {
    buildPortableCampaignSave,
    parseSao82WithMetrics,
    syncStateFromSao82,
} from "../core/adapters/sao82/index.js";
import { gmNotify } from "../core/debug.js";
import { fadeOutRemove } from "../util/fx.js";

function line(label, value) {
    if (value === null || value === undefined || String(value).trim() === "") return null;
    return $("<div>").addClass("gm_sao_campaign_line").append(
        $("<span>").addClass("gm_sao_campaign_label").text(label),
        $("<span>").addClass("gm_sao_campaign_value").text(String(value)),
    );
}

function section(title, content) {
    if (!content?.length) return null;
    const box = $("<section>").addClass("gm_sao_campaign_section");
    box.append($("<div>").addClass("gm_section_header").append($("<b>").text(title)));
    const body = $("<div>").addClass("gm_sao_campaign_section_body");
    for (const item of content) if (item) body.append(item);
    if (!body.children().length) return null;
    box.append(body);
    return box;
}

function chip(text, kind = "") {
    return $("<span>").addClass(`gm_sao_campaign_chip ${kind}`.trim()).text(text);
}

function sheetSummary(sheet, fallbackName = "") {
    if (!sheet) return fallbackName;
    const hp = (sheet.resources || []).find(r => /^(?:hp|health)$/i.test(String(r.name || "")));
    const mp = (sheet.resources || []).find(r => /^(?:mp|mana)$/i.test(String(r.name || "")));
    const p = progression.trackOf(sheet);
    const knownLevel = sheet.progression?.level_known !== false && sheet.progression?.level !== null && sheet.progression?.level !== undefined;
    const parts = [knownLevel ? `Lv ${p.level}` : "Level unknown"];
    if (isSaoTree(sheet.skillTree) && knownLevel) {
        const expNext = sheet.progression?.exp_next || saoXpToNext(p.level);
        parts.push(`XP ${p.exp}/${expNext}`, `${p.skill_points} SP`);
    } else if (isSaoTree(sheet.skillTree) && p.skill_points > 0) {
        parts.push(`${p.skill_points} SP`);
    }
    if (hp) parts.push(`HP ${hp.value ?? 0}/${hp.max ?? "?"}`);
    if (mp) parts.push(`MP ${mp.value ?? 0}/${mp.max ?? "?"}`);
    const conditions = (sheet.statuses || []).map(s => s.name).filter(Boolean).slice(0, 3);
    if (conditions.length) parts.push(conditions.join(", "));
    return `${sheet.name || fallbackName}: ${parts.join(" · ")}`;
}

function openPortableSaveModal(mode = "export") {
    const data = stateManager.getData();
    const overlay = $("<div>").addClass("gm_modal_overlay");
    const dialog = $("<div>").addClass("gm_modal");
    const close = () => fadeOutRemove(overlay);
    const isExport = mode === "export";

    const textarea = $("<textarea>")
        .addClass("gm_modal_textarea")
        .prop("readonly", isExport)
        .attr("placeholder", isExport ? "" : "Paste a CAMPAIGN SAVE block from an SAO Living World v8.2.0 chat here...")
        .val(isExport ? buildPortableCampaignSave(data) : "");

    const actions = $("<div>").addClass("gm_modal_actions");
    actions.append($("<button>").attr("type", "button").addClass("menu_button").text("Close").on("click", close));

    if (isExport) {
        const copyBtn = $("<button>").attr("type", "button").addClass("menu_button gm_modal_save").text("Copy Save Block");
        copyBtn.on("click", async () => {
            try {
                await navigator.clipboard?.writeText(String(textarea.val() || ""));
                gmNotify("Copied CAMPAIGN SAVE to clipboard.", "success");
            } catch {
                gmNotify("Select the text and copy manually.", "info");
            }
        });
        actions.append(copyBtn);
    } else {
        const importBtn = $("<button>").attr("type", "button").addClass("menu_button gm_modal_save").text("Import Save");
        importBtn.on("click", () => {
            const raw = String(textarea.val() || "").trim();
            if (!raw) {
                gmNotify("Paste a CAMPAIGN SAVE block first.", "warning");
                return;
            }
            const parsed = parseSao82WithMetrics(raw);
            if (!parsed?.detected) {
                gmNotify("Could not detect SAO HUD or CAMPAIGN SAVE fields in that text.", "warning");
                return;
            }
            const res = syncStateFromSao82(data, parsed, { source: "manual_import" });
            if (res.changed) {
                stateManager.emitChange("sao_save_imported");
                gmNotify("Imported CAMPAIGN SAVE into active chat state.", "success");
                close();
            } else {
                gmNotify("No new changes detected in save block.", "info");
            }
        });
        actions.append(importBtn);
    }

    dialog.append(
        $("<b>").text(isExport ? "Export Portable CAMPAIGN SAVE" : "Import CAMPAIGN SAVE"),
        $("<div>").addClass("gm_modal_hint").text(
            isExport
                ? "Matches the SAO Living World v8.2.0 save format — paste into a new chat or keep as a backup."
                : "Parses a v8.2 CAMPAIGN SAVE or WORLD STATE block into the current chat's persistent state."
        ),
        textarea,
        actions,
    );
    overlay.append(dialog).appendTo("body");
    overlay.on("mousedown", e => { if (e.target === overlay[0]) close(); });
}

export function renderSaoCampaign(container, opts = {}) {
    const data = stateManager.getData();
    const campaign = data.saoCampaign;
    const wrap = $("<div>").addClass("gm_list gm_sao_campaign");
    if (!campaign || typeof campaign !== "object" || !campaign.active) {
        const emptyBox = $("<div>").addClass("gm_empty").text(
            "The SAO v8.2 Campaign Dashboard activates automatically after the card prints its first WORLD STATE, COMBAT HUD, or CAMPAIGN SAVE."
        );
        const importWrap = $("<div>").addClass("gm_sao_qb_buttons");
        const importBtn = $("<button>").attr("type", "button").addClass("menu_button gm_small_btn")
            .append($("<i>").addClass("fa-solid fa-file-import"), $("<span>").text(" Import CAMPAIGN SAVE"));
        importBtn.on("click", () => openPortableSaveModal("import"));
        importWrap.append(importBtn);
        wrap.append(emptyBox, importWrap);
        container.append(wrap);
        return;
    }

    const era = campaign.era || {};
    const heading = $("<div>").addClass("gm_sao_campaign_hero");
    heading.append(
        $("<div>").addClass("gm_sao_campaign_kicker").text(`SWORD ART ONLINE · LIVING WORLD v${campaign.version || "8.2.0"}`),
        $("<div>").addClass("gm_sao_campaign_title").text(
            [era.code, era.eraName].filter(Boolean).join(" — ") || "Active SAO Campaign"
        ),
    );
    const tags = $("<div>").addClass("gm_sao_campaign_chips");
    if (era.lane) tags.append(chip(`LANE · ${era.lane}`));
    if (era.branch) tags.append(chip(era.branch, "branch"));
    if (campaign.location?.inTransit) tags.append(chip("IN TRANSIT", "branch"));
    if (campaign.modes?.length) for (const mode of campaign.modes) tags.append(chip(mode, "mode"));
    if (campaign.mirror) tags.append(chip(`Mirror · ${campaign.mirror}`, "mirror"));
    heading.append(tags);

    const clockText = campaign.day?.raw || campaign.dayLine || "";
    if (clockText) heading.append($("<div>").addClass("gm_sao_campaign_clock").text(clockText));
    if (campaign.day?.uw) {
        heading.append($("<div>").addClass("gm_entry_meta").text(`Underworld Accelerated Time: ${campaign.day.uw}`));
    }
    wrap.append(heading);

    const locText = campaign.location?.raw || campaign.place || "";
    const overview = [
        line("Location", locText),
        line("Campaign objective", campaign.campaignObjective),
        line("Source", campaign.source),
        line("Active arc", campaign.arc),
        line("Tracks", campaign.tracks),
        line("Divergence", campaign.divergence),
    ];
    const overviewSection = section("Campaign overview", overview);
    if (overviewSection) wrap.append(overviewSection);

    const findSheet = name => (data.characters || []).find(ch => String(ch.name || "").toLowerCase() === String(name || "").toLowerCase());
    const player = (data.characters || []).find(c => c.saoPlayer) || findSheet(campaign.identity?.name);
    const playerName = player?.name || campaign.identity?.name;
    const playerLines = [];
    if (player) {
        const pRow = $("<div>").addClass("gm_sao_campaign_line gm_sao_clickable").append(
            $("<span>").addClass("gm_sao_campaign_label").text("Character"),
            $("<span>").addClass("gm_sao_campaign_value").text(sheetSummary(player, playerName)),
        );
        if (typeof opts.onSelectCharacter === "function") {
            pRow.on("click", () => opts.onSelectCharacter(player.id));
        }
        playerLines.push(pRow);
        const wTrait = player.traits?.find(t => /^weapon$/i.test(String(t.name || "")));
        const gTrait = player.traits?.find(t => /^gear$/i.test(String(t.name || "")));
        const eqSummary = [wTrait?.value, gTrait?.value].filter(Boolean).join(" · ");
        if (eqSummary) playerLines.push(line("Equipment", eqSummary));
        const items = (player.inventory || []).filter(item => Number(item.qty) > 0 && !item.equipped).map(item => `${item.name} ×${item.qty ?? 1}`);
        if (items.length) playerLines.push(line("Bag", items.join(" · ")));
    } else if (playerName) {
        playerLines.push(line("Character", playerName));
    }

    const activeWallet = (data.sharedResources || []).find(r => r?.saoWalletKey === campaign.activeWalletKey);
    if (activeWallet) {
        playerLines.push(line("Active-world wallet", `${activeWallet.name} · ${Number(activeWallet.qty || 0).toLocaleString()} ${activeWallet.unit || campaign.currencyUnit || "col"}`));
    }
    const playerSection = section("Player sheet", playerLines);
    if (playerSection) wrap.append(playerSection);

    const partyMembers = campaign.party || campaign.activeParty || [];
    if (partyMembers.length) {
        const partyRows = partyMembers.map(member => {
            const sheet = findSheet(member.name);
            const extras = [member.weapon, member.role].filter(Boolean).join(" · ");
            const row = line("Party member", `${sheetSummary(sheet, member.name)}${extras ? ` · ${extras}` : ""}`);
            if (sheet && typeof opts.onSelectCharacter === "function") {
                row.addClass("gm_sao_clickable").on("click", () => opts.onSelectCharacter(sheet.id));
            }
            return row;
        });
        const partySection = section(`Active party · ${partyMembers.length}`, partyRows);
        if (partySection) wrap.append(partySection);
    }

    if (campaign.sceneNpcs?.length || campaign.pairInteraction?.length) {
        const sceneLines = [];
        if (campaign.pairInteraction?.length) sceneLines.push(line("Pair interaction", campaign.pairInteraction.join(" ↔ ")));
        if (campaign.sceneNpcs?.length) sceneLines.push(line("Scene NPCs", campaign.sceneNpcs.join(" · ")));
        const npcSection = section("Scene cast", sceneLines);
        if (npcSection) wrap.append(npcSection);
    }

    if (campaign.combat?.active) {
        const combat = campaign.combat;
        const combatRows = [];
        if (combat.round != null) combatRows.push(line("Round", combat.round));
        if (combat.foes?.length) {
            combatRows.push(line("Active foes", combat.foes.map(foe =>
                `${foe.name}${foe.count > 1 ? ` ×${foe.count}` : ""}${foe.sharedPool ? " [shared]" : ""} · ${foe.level != null ? `Lv ${foe.level}` : "Lv ?"} · ${foe.hp ?? "?"}/${foe.hpMax ?? "?"} HP`
            ).join(" | ")));
        }
        if (combat.party?.length) {
            combatRows.push(line("Combat party", combat.party.map(member =>
                `${member.name}: ${member.hp ?? "?"}/${member.hpMax ?? "?"} HP${member.mp != null ? ` · ${member.mp}/${member.mpMax ?? "?"} MP` : ""}`
            ).join(" | ")));
        }
        if (combat.statuses?.length) {
            combatRows.push(line("Combat statuses", combat.statuses.map(status => `${status.owner}: ${status.name}${status.duration != null ? ` (${status.duration}t)` : ""}`).join(" · ")));
        }
        if (combat.turnOrder) combatRows.push(line("Turn order", combat.turnOrder));
        const combatSection = section("Live combat", combatRows);
        if (combatSection) wrap.append(combatSection);
    }

    if (campaign.currentScene) {
        const sceneSection = section("Current scene", [line("In progress", campaign.currentScene)]);
        if (sceneSection) wrap.append(sceneSection);
    }
    if (campaign.openThreads?.length) {
        const threadRows = campaign.openThreads.map(thread => line("Open thread", thread));
        const threadSection = section(`Open threads · ${campaign.openThreads.length}`, threadRows);
        if (threadSection) wrap.append(threadSection);
    }

    // ---- SAO Quick Battle panel ----
    const qbFeature = !!gmSettings().feature_sao_quick_battle;
    const journal = ensureJournal(campaign);
    const enc = journal ? activeEncounter(journal) : null;
    const pending = journal ? pendingNarration(journal) : [];
    if (qbFeature) {
        const qbBox = $("<section>").addClass("gm_sao_campaign_section gm_sao_qb");
        qbBox.append($("<div>").addClass("gm_section_header").append($("<b>").text("SAO Quick Battle")));

        const modeChip = $("<div>").addClass("gm_sao_campaign_chips");
        const boltOn = getQuickBattle();
        modeChip.append(
            $("<span>").addClass(`gm_sao_campaign_chip ${boltOn ? "mode" : ""}`)
                .text(boltOn ? "SAO QUICK BATTLE (bolt ON)" : "NORMAL NARRATED COMBAT (bolt OFF)"),
        );
        if (enc) modeChip.append($("<span>").addClass("gm_sao_campaign_chip").text(`Encounter ${enc.encounterId} · round ${enc.rounds}${enc.status !== "active" ? ` · ${enc.status}` : ""}`));
        if (pending.length) modeChip.append($("<span>").addClass("gm_sao_campaign_chip branch").text(`${pending.length} battle(s) awaiting narration`));
        if (journal && journalStatusLine(journal)) {
            const liveFoes = (data.enemies || []).filter(e => e.saoActive !== false && !e.saoDefeated).length;
            modeChip.append($("<span>").addClass("gm_sao_campaign_chip").text(`${liveFoes} live foe(s)`));
        }
        qbBox.append(modeChip);
        qbBox.append($("<div>").addClass("gm_entry_meta").text(
            "Bolt ON: each message resolves a combat round locally in JavaScript and stores the exact results without calling the story model. Bolt OFF: send a normal message to have the story model narrate the stored battle history; the manager then parses the returned SAO HUD in JavaScript. You can also narrate the fight so far with the button below."
        ));

        const btnRow = $("<div>").addClass("gm_sao_qb_buttons");
        const narrateBtn = $("<button>").attr("type", "button").addClass("menu_button gm_small_btn").text("Narrate Battle So Far");
        narrateBtn.on("click", async () => {
            narrateBtn.prop("disabled", true).text("Narrating…");
            try { await narrateCompletedBattle(); } finally { narrateBtn.prop("disabled", false).text("Narrate Battle So Far"); }
        });
        if (!pending.length) narrateBtn.prop("disabled", true);

        const returnBtn = $("<button>").attr("type", "button").addClass("menu_button gm_small_btn").text("Turn Bolt Off / Normal Narration");
        returnBtn.on("click", () => {
            if (setQuickBattle(false)) narrateBtn.prop("disabled", true);
        });
        btnRow.append(narrateBtn, returnBtn);
        qbBox.append(btnRow);
        wrap.append(qbBox);
    }

    // ---- Save & Portable CAMPAIGN SAVE Controls ----
    const saveRow = $("<div>").addClass("gm_sao_campaign_save_row");
    const savedAt = getManagerChatStore({ create: false })?.lastSavedAt;
    const saveStatus = $("<span>").addClass("gm_sao_campaign_save_status").text(
        savedAt ? `Saved with chat · ${new Date(savedAt).toLocaleTimeString()}` : "Auto-saved with chat"
    );
    const btnGroup = $("<div>").addClass("gm_sao_qb_buttons");
    const exportBtn = $("<button>").attr("type", "button").addClass("menu_button gm_sao_campaign_save_button")
        .append($("<i>").addClass("fa-solid fa-file-export"), $("<span>").text(" Export Save"));
    exportBtn.on("click", () => openPortableSaveModal("export"));

    const importBtn = $("<button>").attr("type", "button").addClass("menu_button gm_sao_campaign_save_button")
        .append($("<i>").addClass("fa-solid fa-file-import"), $("<span>").text(" Import Save"));
    importBtn.on("click", () => openPortableSaveModal("import"));

    const saveButton = $("<button>").attr("type", "button").addClass("menu_button gm_sao_campaign_save_button").text("Save now");
    saveButton.on("click", async () => {
        saveButton.prop("disabled", true).text("Saving…");
        const saved = await stateManager.flush();
        saveButton.prop("disabled", false).text("Save now");
        if (saved) {
            saveStatus.text(`Saved with chat · ${new Date().toLocaleTimeString()}`);
        } else {
            saveStatus.text("No active chat metadata available.");
        }
    });
    btnGroup.append(exportBtn, importBtn, saveButton);
    saveRow.append(saveStatus, btnGroup);
    wrap.append(saveRow);

    container.append(wrap);
}
