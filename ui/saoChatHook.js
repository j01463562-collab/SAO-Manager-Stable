// Chat DOM hook for SAO Living World v8.2.0:
// Detects plain-text `🌳 SKILL TREE ...` blocks (including Regex-16 `<div data-hms="p">`
// wrappers in SillyTavern) inside rendered chat messages and collapses/replaces
// them visually with a crisp Cardinal Skill Matrix launcher card without
// mutating `st.chat[i].mes` prompt history.

import { getContext } from "../../../../extensions.js";
import { getStEventTypes } from "../core/stCompat.js";
import { gmSettings } from "../core/features.js";
import { stateManager } from "../core/stateManager.js";
import { parseSao82Message } from "../core/adapters/sao82/sao82HudParser.js";
import { skillTreeView } from "./skillTree.js";

const TREE_HEAD_RE = /🌳\s*SKILL TREE\b/i;
let _observer = null;
let _scanTimer = null;

function resolveTargetCharacter(parsedName) {
    const chars = stateManager.getCharacters();
    if (!chars.length) return null;
    const needle = String(parsedName || "").trim().toLowerCase();
    if (needle && needle !== "you" && needle !== "player") {
        const match = chars.find(c =>
            c.name.toLowerCase() === needle
            || (c.aliases || []).some(a => a.toLowerCase() === needle)
        );
        if (match) return match;
    }
    return stateManager.getActiveCharacter() || chars[0];
}

function buildMatrixCard(parsedTree, rawBlockEl) {
    const char = resolveTargetCharacter(parsedTree?.name);
    const displayName = parsedTree?.name || char?.name || "Player";
    const lv = parsedTree?.level ?? char?.progression?.level ?? 1;
    const sp = parsedTree?.sp ?? char?.progression?.skill_points ?? 0;

    const card = document.createElement("div");
    card.className = "gm_sao_chat_card";

    const info = document.createElement("div");
    info.className = "gm_sao_chat_card_info";

    const badge = document.createElement("span");
    badge.className = "gm_sao_chat_badge";
    badge.innerHTML = '<i class="fa-solid fa-diagram-project"></i> CARDINAL SKILL MATRIX';

    const meta = document.createElement("span");
    meta.className = "gm_sao_chat_meta";
    meta.textContent = `${displayName} · Lv ${lv} · ${sp} SP`;

    info.append(badge, meta);

    const actions = document.createElement("div");
    actions.className = "gm_sao_chat_actions";

    const openBtn = document.createElement("button");
    openBtn.type = "button";
    openBtn.className = "menu_button gm_small_btn gm_sao_chat_open_btn";
    openBtn.innerHTML = '<i class="fa-solid fa-window-restore"></i><span>Open Matrix</span>';
    openBtn.addEventListener("click", () => {
        const target = resolveTargetCharacter(parsedTree?.name);
        if (target) skillTreeView.open(target, false);
    });

    const toggleBtn = document.createElement("button");
    toggleBtn.type = "button";
    toggleBtn.className = "menu_button gm_small_btn gm_sao_chat_raw_btn";
    toggleBtn.textContent = "Raw";
    toggleBtn.title = "Toggle raw skill tree text";
    toggleBtn.addEventListener("click", () => {
        const hidden = rawBlockEl.style.display === "none";
        rawBlockEl.style.display = hidden ? "" : "none";
        toggleBtn.textContent = hidden ? "Hide" : "Raw";
    });

    actions.append(openBtn, toggleBtn);
    card.append(info, actions);
    return card;
}

function decorateMessageText(mesTextEl) {
    if (!mesTextEl || mesTextEl.dataset.gmSaoTreeDecorated === "1") return;
    if (!gmSettings().enabled) return;

    const fullText = mesTextEl.textContent || "";
    if (!TREE_HEAD_RE.test(fullText)) return;

    const parsed = parseSao82Message(fullText);

    // Case 1: SillyTavern regex wrapped the block inside `<div data-hms="p">`
    const regexWrapper = [...mesTextEl.querySelectorAll('[data-hms="p"]')].find(el =>
        TREE_HEAD_RE.test(el.textContent || "")
    );
    if (regexWrapper) {
        regexWrapper.style.display = "none";
        const card = buildMatrixCard(parsed.tree, regexWrapper);
        regexWrapper.parentNode.insertBefore(card, regexWrapper);
        mesTextEl.dataset.gmSaoTreeDecorated = "1";
        return;
    }

    // Case 2: Raw text rendering (e.g. regex disabled or sandbox plain text).
    // Only collapse the `🌳 SKILL TREE ...` section while leaving prose around it intact.
    if (parsed.tree?.raw && mesTextEl.childElementCount === 0) {
        const idx = fullText.search(/🌳\s*SKILL TREE/i);
        if (idx !== -1) {
            const rawTreeStr = parsed.tree.raw;
            const endIdx = fullText.indexOf(rawTreeStr, idx);
            const splitEnd = endIdx !== -1 ? endIdx + rawTreeStr.length : fullText.length;

            const before = fullText.slice(0, idx).replace(/\s+$/, "");
            const treeText = fullText.slice(idx, splitEnd);
            const after = fullText.slice(splitEnd).replace(/^\s+/, "");

            mesTextEl.textContent = "";
            if (before) {
                const pBefore = document.createElement("div");
                pBefore.textContent = before;
                mesTextEl.appendChild(pBefore);
            }

            const rawPre = document.createElement("div");
            rawPre.className = "gm_sao_chat_raw";
            rawPre.textContent = treeText;
            rawPre.style.display = "none";

            const card = buildMatrixCard(parsed.tree, rawPre);
            mesTextEl.append(card, rawPre);

            if (after) {
                const pAfter = document.createElement("div");
                pAfter.textContent = after;
                mesTextEl.appendChild(pAfter);
            }
            mesTextEl.dataset.gmSaoTreeDecorated = "1";
        }
    }
}

export function scanChatForSaoTrees() {
    const chatEl = document.getElementById("chat");
    if (!chatEl) return;
    const nodes = chatEl.querySelectorAll(".mes .mes_text");
    for (const el of nodes) {
        decorateMessageText(el);
    }
}

function scheduleScan() {
    clearTimeout(_scanTimer);
    _scanTimer = setTimeout(scanChatForSaoTrees, 40);
}

export function initSaoChatHook() {
    const st = getContext();
    const ev = st?.eventSource;
    const et = getStEventTypes(st);

    if (ev && et) {
        for (const name of [
            et.CHAT_CHANGED,
            et.MESSAGE_RECEIVED,
            et.CHARACTER_MESSAGE_RENDERED,
            et.MORE_MESSAGES_LOADED,
            et.SWIPED,
        ].filter(Boolean)) {
            ev.on(name, scheduleScan);
        }
    }

    const chatEl = document.getElementById("chat");
    if (chatEl && !_observer) {
        _observer = new MutationObserver(scheduleScan);
        _observer.observe(chatEl, { childList: true, subtree: true });
    }

    scheduleScan();
}
