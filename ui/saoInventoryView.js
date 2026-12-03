// SAO Living World v8.2.0 Inventory, Equipment & Lane-Isolated Wallets View.
// Persists equip/unequip, item usage/quantity, creation, and wallet updates via stateManager.

import { stateManager } from "../core/stateManager.js";
import { gmNotify } from "../core/debug.js";

let _selectedCharId = null;
let _showAddItem = false;

export function renderSaoInventory(container, edit = false) {
    const data = stateManager.getData();
    const sc = data.saoCampaign || {};
    const chars = Array.isArray(data.characters) ? data.characters : [];
    const shared = Array.isArray(data.sharedResources) ? data.sharedResources : [];
    const wrap = $("<div>").addClass("gm_list gm_sao_inventory");

    // ---------- 1. Lane-Isolated Currencies ----------
    const wallets = shared.filter(r => r?.saoWalletKey || /col|yuril|credits|shia|mon|yen|barter/i.test(String(r?.name || "")));
    const otherShared = shared.filter(r => !wallets.includes(r));

    const walletBox = $("<section>").addClass("gm_sao_campaign_section");
    walletBox.append(
        $("<div>").addClass("gm_section_header").append(
            $("<b>").text("World Currencies (Lane-Isolated)"),
            $("<span>").addClass("gm_section_hint").text(`Active wallet: ${sc.activeWalletKey || "MAIN:SAO"} · unit ${sc.currencyUnit || "col"}`),
        ),
    );
    const walletGrid = $("<div>").addClass("gm_sao_wallet_grid");
    for (const w of wallets) {
        const isCurrent = w.saoWalletKey && w.saoWalletKey === sc.activeWalletKey;
        const card = $("<div>").addClass("gm_sao_wallet_card").toggleClass("active", !!isCurrent);
        card.append(
            $("<div>").addClass("gm_sao_wallet_head").append(
                $("<span>").addClass("gm_sao_wallet_name").text(w.name),
                isCurrent ? $("<span>").addClass("gm_sao_campaign_chip mode").text("ACTIVE") : null,
            ),
            $("<div>").addClass("gm_sao_wallet_amount").text(`${Number(w.qty || 0).toLocaleString()} ${w.unit || ""}`.trim()),
        );
        if (edit) {
            const ctrl = $("<div>").addClass("gm_sao_wallet_ctrl");
            const minus = $("<button>").attr("type", "button").addClass("gm_icon_btn").append($("<i>").addClass("fa-solid fa-minus"));
            const plus = $("<button>").attr("type", "button").addClass("gm_icon_btn").append($("<i>").addClass("fa-solid fa-plus"));
            minus.on("click", e => stateManager.updateSharedEntry(w.id, { qty: Math.max(0, (Number(w.qty) || 0) - (e.shiftKey ? 500 : 50)) }));
            plus.on("click", e => stateManager.updateSharedEntry(w.id, { qty: (Number(w.qty) || 0) + (e.shiftKey ? 500 : 50) }));
            ctrl.append(minus, plus);
            card.append(ctrl);
        }
        walletGrid.append(card);
    }
    if (!wallets.length) {
        walletGrid.append($("<div>").addClass("gm_empty").text("No currency tracked yet. Balances sync automatically from HUD Resources (¤)."));
    }
    walletBox.append(walletGrid);

    if (otherShared.length) {
        const sharedStrip = $("<div>").addClass("gm_sao_party_ledger");
        for (const r of otherShared) {
            sharedStrip.append($("<span>").addClass("gm_sao_ledger_item").text(`${r.name}: ${r.qty}`));
        }
        walletBox.append(sharedStrip);
    }
    wrap.append(walletBox);

    // ---------- 2. Character Selector ----------
    if (!chars.length) {
        wrap.append($("<div>").addClass("gm_empty").text("No characters tracked yet."));
        container.append(wrap);
        return;
    }
    if (!_selectedCharId || !chars.some(c => c.id === _selectedCharId)) {
        _selectedCharId = (chars.find(c => c.saoPlayer) || data.activeCharacterId && chars.find(c => c.id === data.activeCharacterId) || chars[0]).id;
    }
    const activeChar = chars.find(c => c.id === _selectedCharId) || chars[0];

    const charHeader = $("<div>").addClass("gm_section_header").append(
        $("<b>").text(`${activeChar.name}'s Equipment & Bag`),
    );
    if (chars.length > 1) {
        const sel = $("<select>").addClass("gm_sao_status_select");
        for (const c of chars) sel.append($("<option>").val(c.id).text(c.saoPlayer ? `${c.name} (Player)` : c.name));
        sel.val(activeChar.id);
        sel.on("change", () => {
            _selectedCharId = sel.val();
            stateManager.emitChange("ui_refresh");
        });
        charHeader.append(sel);
    }
    const addBtn = $("<button>").attr("type", "button").addClass("menu_button gm_small_btn gm_add_btn")
        .append($("<i>").addClass("fa-solid fa-plus"), $("<span>").text(_showAddItem ? " Close" : " Add Item"));
    addBtn.on("click", () => {
        _showAddItem = !_showAddItem;
        stateManager.emitChange("ui_refresh");
    });
    charHeader.append(addBtn);
    wrap.append(charHeader);

    if (_showAddItem) {
        const form = $("<div>").addClass("gm_sao_inline_form");
        const nameIn = $("<input>").attr({ type: "text", placeholder: "Item or weapon name..." }).addClass("gm_input");
        const qtyIn = $("<input>").attr({ type: "number", min: "1", step: "1" }).addClass("gm_input").val("1");
        const slotSel = $("<select>").addClass("gm_input").append(
            $("<option>").val("").text("Consumable / Loot"),
            $("<option>").val("weapon").text("Weapon (Equipment)"),
            $("<option>").val("gear").text("Armor / Gear (Equipment)"),
        );
        const descIn = $("<input>").attr({ type: "text", placeholder: "Effect / description (optional)" }).addClass("gm_input");
        const saveBtn = $("<button>").attr("type", "button").addClass("menu_button gm_small_btn gm_modal_save")
            .append($("<i>").addClass("fa-solid fa-check"), $("<span>").text(" Add"));
        saveBtn.on("click", () => {
            const name = String(nameIn.val() || "").trim();
            if (!name) {
                gmNotify("Enter an item name.", "warning");
                return;
            }
            const slot = String(slotSel.val() || "");
            stateManager.addEntry(activeChar.id, "item", {
                name,
                qty: Math.max(1, Math.trunc(Number(qtyIn.val()) || 1)),
                description: String(descIn.val() || "").trim(),
                slot: slot || undefined,
                equipped: !!slot,
            });
            _showAddItem = false;
            gmNotify(`Added ${name} to ${activeChar.name}.`, "success");
        });
        form.append(
            $("<div>").addClass("gm_sao_form_grid").append(nameIn, qtyIn, slotSel, descIn),
            $("<div>").addClass("gm_sao_form_actions").append(saveBtn),
        );
        wrap.append(form);
    }

    const inv = Array.isArray(activeChar.inventory) ? activeChar.inventory : [];
    const equipment = inv.filter(i => i.equipped || i.slot === "weapon" || i.slot === "gear");
    const bagItems = inv.filter(i => !equipment.includes(i));

    const renderGroup = (title, items, emptyText) => {
        const sec = $("<section>").addClass("gm_sao_campaign_section");
        sec.append($("<div>").addClass("gm_section_header").append($("<b>").text(`${title} (${items.length})`)));
        const list = $("<div>").addClass("gm_entry_list");
        for (const item of items) {
            const row = $("<div>").addClass("gm_entry_row gm_sao_inv_row");
            const top = $("<div>").addClass("gm_entry_top");
            const main = $("<div>").addClass("gm_entry_main");
            main.append($("<span>").addClass("gm_entry_name").text(item.name));
            if (item.equipped) main.append($("<span>").addClass("gm_sao_campaign_chip mode").text(item.slot === "weapon" ? "EQUIPPED WEAPON" : "EQUIPPED"));
            if (item.pow != null) main.append($("<span>").addClass("gm_sao_campaign_chip branch").text(`Pow ${item.pow}`));
            main.append($("<span>").addClass("gm_entry_meta").text(`×${item.qty ?? 1}`));

            const actions = $("<div>").addClass("gm_entry_actions");
            const equipBtn = $("<button>").attr({ type: "button", title: item.equipped ? "Unequip" : "Equip" })
                .addClass("gm_icon_btn")
                .append($("<i>").addClass(item.equipped ? "fa-solid fa-shield-halved" : "fa-regular fa-circle-dot"));
            equipBtn.on("click", () => stateManager.toggleEquipItem(activeChar.id, item.id));
            actions.append(equipBtn);

            const minusBtn = $("<button>").attr({ type: "button", title: "Use / Consume 1" })
                .addClass("gm_icon_btn")
                .append($("<i>").addClass("fa-solid fa-minus"));
            minusBtn.on("click", () => stateManager.removeItem(activeChar.id, item.name, 1));
            const plusBtn = $("<button>").attr({ type: "button", title: "Add 1" })
                .addClass("gm_icon_btn")
                .append($("<i>").addClass("fa-solid fa-plus"));
            plusBtn.on("click", () => stateManager.addItem(activeChar.id, { name: item.name, qty: 1 }));
            actions.append(minusBtn, plusBtn);

            if (edit) {
                const delBtn = $("<button>").attr({ type: "button", title: "Delete item" })
                    .addClass("gm_icon_btn")
                    .append($("<i>").addClass("fa-solid fa-trash"));
                delBtn.on("click", () => stateManager.removeEntry(activeChar.id, "item", item.id));
                actions.append(delBtn);
            }

            top.append(main, actions);
            row.append(top);
            if (item.description) row.append($("<div>").addClass("gm_entry_desc").text(item.description));
            list.append(row);
        }
        if (!items.length) list.append($("<div>").addClass("gm_empty").text(emptyText));
        sec.append(list);
        return sec;
    };

    wrap.append(
        renderGroup("Equipped Weapons & Armor", equipment, "No equipped weapons or gear parsed yet."),
        renderGroup("Consumables, Crystals & Loot", bagItems, "No consumables or bag items yet."),
    );

    container.append(wrap);
}
