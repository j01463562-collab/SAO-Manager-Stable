// SAO Aincrad Cardinal System Skill Tree UI.
// Supports the 8-class multi-rank SAO Skill Tree matrix (left-to-right Tier 1-4
// lanes per Sword Art Online weapon/extra skill category with SVG circuit links,
// rank pips, branch tabs, search, live inspector, and 1-click Sword Skill casting),
// while preserving legacy vertical orb rendering for custom AI-generated trees.

import { gmNotify } from "../core/debug.js";
import { stateManager } from "../core/stateManager.js";
import { progression } from "../core/progression.js";
import { skillTree } from "../core/skillTree.js";
import {
    SAO_BRANCHES,
    getSaoBranch,
    isSaoTree,
    effectivePower,
    getNodeRankState,
    missingRequirements,
    requiredPrereqRank,
    formatPowLadder,
} from "../core/saoSkillCatalog.js";
import { fadeOutRemove } from "../util/fx.js";

const TYPE_ICONS = {
    active: "fa-solid fa-bolt",
    stance: "fa-solid fa-shield-halved",
    passive: "fa-solid fa-gem",
    stat: "fa-solid fa-dumbbell",
    upgrade: "fa-solid fa-arrow-trend-up",
};

const TYPE_LABELS = {
    active: "Sword Skill",
    stance: "Stance / Guard",
    passive: "Passive Mastery",
    stat: "Attribute",
    upgrade: "Upgrade",
};

// SAO Matrix geometry (px)
const SAO_COL_W = 196;
const SAO_COL_GAP = 34;
const SAO_NODE_H = 74;
const SAO_ROW_GAP = 16;
const SAO_PAD_X = 14;
const SAO_PAD_TOP = 30;
const SAO_PAD_BOT = 14;

// Legacy vertical orb geometry (px)
const NODE_W = 150;
const ROW_H = 120;
const GUTTER = 60;
const FADE_H = 80;
const BRANCH_COLORS = ["#ffd75e", "#ff6a3d", "#58d68d", "#5aa9ff", "#c07bff", "#ff7ad0", "#6fe0c8", "#ffb84d"];

const SVG_NS = "http://www.w3.org/2000/svg";
const _frontierPrompted = new Set();
const _refineHistory = new Map();
const REFINE_HISTORY_MAX = 5;

function rankOf(node) {
    return Math.max(0, Math.trunc(Number(node?.rank) || (node?.unlocked ? 1 : 0)));
}

function maxRankOf(node) {
    return Math.max(1, Math.trunc(Number(node?.maxRank) || 1));
}

export const skillTreeView = {
    _popup: null,

    // ---------- tab launcher ----------

    render(container, char, edit = false) {
        if (!skillTree.isEnabled()) return;
        const tree = skillTree.ensureTree(char.id);
        if (!tree) return;
        const track = progression.trackOf(char);

        const wrap = $("<div>").addClass("gm_list gm_tree");

        const header = $("<div>").addClass("gm_section_header").append(
            $("<b>").text("Cardinal Skill Tree"),
            $("<span>").addClass("gm_section_hint").text("SAO weapon & extra skill matrix — unlocked skills equip to the sheet."),
        );
        header.append($("<span>")
            .addClass("gm_tree_points" + (track.skill_points > 0 ? " gm_tree_points_ready" : ""))
            .text(`${track.skill_points} SP`));
        wrap.append(header);

        const unlockedCount = tree.nodes.filter(n => rankOf(n) > 0).length;
        const totalRanks = tree.nodes.reduce((sum, n) => sum + rankOf(n), 0);
        wrap.append($("<div>").addClass("gm_tree_summary").text(
            `${unlockedCount} of ${tree.nodes.length} skills learned · ${totalRanks} total rank${totalRanks === 1 ? "" : "s"} invested.`
        ));

        const openBtn = $("<button>").attr("type", "button").addClass("menu_button gm_add_btn gm_sao_launch_btn")
            .append($("<i>").addClass("fa-solid fa-diagram-project"), $("<span>").text(" Open SAO Skill Tree"));
        openBtn.on("click", () => this.open(char, edit));
        wrap.append(openBtn);

        container.append(wrap);
        this.syncPopup(char.id);
    },

    syncPopup(charId) {
        if (this._popup && this._popup.charId === charId) this._refresh();
    },

    // ---------- popup ----------

    open(char, edit = false) {
        if (!skillTree.isEnabled()) return;
        const tree = skillTree.ensureTree(char.id);
        if (!tree) return;

        this.close();

        const overlay = $("<div>").addClass("gm_modal_overlay gm_stree_overlay gm_sao_overlay");
        const dialog = $("<div>").addClass("gm_stree gm_sao_stree").attr({
            role: "dialog",
            "aria-modal": "true",
            "aria-label": `${char.name} Cardinal Skill Tree`,
        });

        const titleWrap = $("<div>").addClass("gm_stree_title").append(
            $("<i>").addClass("fa-solid fa-diagram-project"),
            $("<div>").addClass("gm_sao_title_stack").append(
                $("<b>").text(`${char.name} · Cardinal Skill Matrix`),
                $("<span>").addClass("gm_sao_subtitle").text("Aincrad Sword Skills & Extra Skills"),
            ),
        );

        const metaStrip = $("<div>").addClass("gm_sao_head_metrics");
        const pointsEl = $("<span>").addClass("gm_tree_points");
        const masteredEl = $("<span>").addClass("gm_sao_mastery_stat");
        metaStrip.append(masteredEl, pointsEl);

        const closeBtn = $("<button>").attr({ type: "button", title: "Close Skill Tree", "aria-label": "Close Skill Tree" })
            .addClass("gm_icon_btn gm_stree_close")
            .append($("<i>").addClass("fa-solid fa-xmark"));

        const searchWrap = $("<div>").addClass("gm_sao_search_wrap");
        const searchInput = $("<input>").attr({
            type: "search",
            placeholder: "Filter [ID], skill, effect...",
            "aria-label": "Filter skills",
        }).addClass("gm_input gm_sao_search");
        searchWrap.append($("<i>").addClass("fa-solid fa-magnifying-glass"), searchInput);

        const headRow = $("<div>").addClass("gm_stree_header_row").append(
            titleWrap,
            $("<div>").addClass("gm_stree_spacer"),
            searchWrap,
            metaStrip,
            closeBtn,
        );

        const filterRow = $("<div>").addClass("gm_sao_filter_row");
        const branchTabs = $("<div>").addClass("gm_sao_branch_tabs").attr("role", "tablist");
        const extToggle = $("<button>")
            .attr({ type: "button", title: "Show extended Aincrad weapon & guard paths (Rapier, Dual Blades, Heavy/Spear, Defense)" })
            .addClass("gm_sao_ext_toggle")
            .append($("<i>").addClass("fa-solid fa-swatchbook"), $("<span>").text("Extended Weapons"));
        filterRow.append(branchTabs, extToggle);

        const tools = $("<div>").addClass("gm_tree_tools gm_stree_tools");
        const header = $("<div>").addClass("gm_stree_header gm_sao_header").append(headRow, filterRow, tools);

        const canvasWrap = $("<div>").addClass("gm_stree_canvas_wrap gm_sao_canvas_wrap");
        const detail = $("<div>").addClass("gm_stree_detail gm_sao_inspector");
        const hint = $("<div>").addClass("gm_tree_hint");
        const extend = $("<button>").attr("type", "button").addClass("menu_button gm_small_btn gm_stree_extend")
            .append($("<i>").addClass("fa-solid fa-arrows-down-to-line"), $("<span>").text(" Extend Tree (+6 tiers)"))
            .hide();
        const bottom = $("<div>").addClass("gm_stree_bottom").append(hint, extend);
        const footer = $("<div>").addClass("gm_stree_footer gm_sao_footer").append(detail, bottom);

        dialog.append(header, canvasWrap, footer);
        overlay.append(dialog);

        overlay.on("click", (e) => { if (e.target === overlay[0]) this.close(); });
        closeBtn.on("click", () => this.close());
        extend.on("click", () => this._openWishPopup(char, "frontier"));

        $(document).off("keydown.gmsao").on("keydown.gmsao", (e) => {
            if (e.key === "Escape" && this._popup) this.close();
        });

        $("body").append(overlay);

        const hasExtendedLearned = tree.nodes.some(n => rankOf(n) > 0 && !!getSaoBranch(n.branch)?.extended);

        this._popup = {
            overlay,
            canvasWrap,
            detail,
            hint,
            bottom,
            extend,
            tools,
            points: pointsEl,
            masteredEl,
            branchTabs,
            extToggle,
            filterRow,
            searchInput,
            charId: char.id,
            edit,
            activeBranch: "all",
            showExtended: hasExtendedLearned,
            query: "",
            selectedId: null,
            fx: null,
            unsub: stateManager.onChange(() => this.syncPopup(char.id)),
        };

        extToggle.on("click", () => {
            if (!this._popup) return;
            this._popup.showExtended = !this._popup.showExtended;
            if (!this._popup.showExtended && getSaoBranch(this._popup.activeBranch)?.extended) {
                this._popup.activeBranch = "all";
            }
            this._refresh();
        });

        searchInput.on("input", () => {
            if (!this._popup) return;
            this._popup.query = String(searchInput.val() || "").trim().toLowerCase();
            this._refresh();
        });

        this._refresh();
    },

    close() {
        $(document).off("keydown.gmsao");
        if (!this._popup) return;
        this._popup.unsub?.();
        fadeOutRemove(this._popup.overlay);
        this._popup = null;
    },

    _refresh() {
        const p = this._popup;
        if (!p) return;
        const char = stateManager.getCharacter(p.charId);
        const tree = char?.skillTree;
        if (!char || !tree) { this.close(); return; }
        const track = progression.trackOf(char);
        const saoMode = isSaoTree(tree);

        p.points
            .toggleClass("gm_tree_points_ready", track.skill_points > 0)
            .text(`${track.skill_points} SP`);

        const visibleBranches = saoMode
            ? SAO_BRANCHES.filter(b => !b.extended || p.showExtended)
            : [];
        const visibleIds = new Set(visibleBranches.map(b => b.id));
        const visibleNodes = saoMode
            ? tree.nodes.filter(n => !n.branch || visibleIds.has(n.branch))
            : tree.nodes;

        const unlockedNodes = visibleNodes.filter(n => rankOf(n) > 0).length;
        p.masteredEl.text(`Lv ${track.level} · ${unlockedNodes}/${visibleNodes.length} Learned`);

        // Branch filter strip only appears for structured SAO trees
        p.filterRow.toggle(saoMode);
        if (saoMode) {
            p.extToggle?.toggleClass("active", !!p.showExtended).attr("aria-pressed", String(!!p.showExtended));
            this._renderBranchTabs(p, tree, visibleBranches, visibleNodes);
        }

        // Auto-select the first available or unlocked node if nothing is selected
        if (!p.selectedId || !visibleNodes.some(n => n.id === p.selectedId)) {
            const firstReady = visibleNodes.find(n => getNodeRankState(n, tree.nodes, track.skill_points) === "available");
            const firstOwned = visibleNodes.find(n => rankOf(n) > 0);
            p.selectedId = (firstReady || firstOwned || visibleNodes[0])?.id || null;
        }

        // Edit toolbar
        p.tools.empty().toggle(!!p.edit);
        if (p.edit) {
            const reset = $("<button>").attr("type", "button").addClass("menu_button gm_small_btn")
                .append($("<i>").addClass("fa-solid fa-rotate-left"), $("<span>").text(" Reset Ranks"));
            reset.on("click", () => {
                if (skillTree.resetTree(char.id)) {
                    gmNotify("Skill ranks refunded and sheet synced.", "success");
                } else {
                    gmNotify("No unlocked skills to refund.", "info");
                }
            });
            p.tools.append(reset);

            if (!saoMode) {
                const loadSao = $("<button>").attr("type", "button").addClass("menu_button gm_small_btn")
                    .append($("<i>").addClass("fa-solid fa-diagram-project"), $("<span>").text(" Load SAO Tree"));
                loadSao.on("click", () => {
                    skillTree.resetTree(char.id);
                    skillTree.seedSaoTree(char.id, []);
                    p.selectedId = null;
                    gmNotify("Loaded SAO Aincrad Cardinal Skill Tree.", "success");
                });
                p.tools.append(loadSao);

                if (tree.nodes.length) {
                    const refine = $("<button>").attr("type", "button").addClass("menu_button gm_small_btn")
                        .append($("<i>").addClass("fa-solid fa-wand-magic-sparkles"), $("<span>").text(" Refine"));
                    refine.on("click", () => this._refine(char, tree, refine));
                    p.tools.append(refine);

                    const revert = $("<button>").attr("type", "button").addClass("menu_button gm_small_btn")
                        .prop("disabled", !(_refineHistory.get(char.id) || []).length)
                        .append($("<i>").addClass("fa-solid fa-clock-rotate-left"), $("<span>").text(" Revert"));
                    revert.on("click", () => this._revert(char, tree));
                    p.tools.append(revert);
                }
            } else {
                const customGen = $("<button>").attr("type", "button").addClass("menu_button gm_small_btn")
                    .append($("<i>").addClass("fa-solid fa-wand-magic-sparkles"), $("<span>").text(" Switch to Custom AI Tree"));
                customGen.on("click", () => {
                    if (!window.confirm("Replace this SAO class matrix with a custom AI-generated tree? Spent SP will be refunded.")) return;
                    skillTree.resetTree(char.id);
                    tree.nodes = [];
                    tree.generated_tiers = 0;
                    delete tree.mode;
                    p.selectedId = null;
                    stateManager.emitChange("skill_tree_regenerate");
                    this._openWishPopup(char, "first");
                });
                p.tools.append(customGen);
            }
        }

        // Render graph canvas
        p.canvasWrap.empty();
        if (!tree.nodes.length) {
            const empty = $("<div>").addClass("gm_stree_empty");
            const loadSaoBtn = $("<button>").attr("type", "button").addClass("menu_button gm_add_btn")
                .append($("<i>").addClass("fa-solid fa-diagram-project"), $("<span>").text(" Load SAO Cardinal Tree"));
            loadSaoBtn.on("click", () => skillTree.seedSaoTree(char.id, []));
            const genBtn = $("<button>").attr("type", "button").addClass("menu_button gm_small_btn")
                .append($("<i>").addClass("fa-solid fa-wand-magic-sparkles"), $("<span>").text(" Generate Custom Tree"));
            genBtn.on("click", () => this._openWishPopup(char, "first"));
            empty.append(
                $("<i>").addClass("fa-solid fa-diagram-project"),
                $("<b>").text("No skill tree loaded."),
                $("<div>").addClass("gm_modal_hint").text("Load the Sword Art Online Aincrad class matrix or generate a custom tree."),
                $("<div>").addClass("gm_sao_empty_actions").append(loadSaoBtn, genBtn),
            );
            p.canvasWrap.append(empty);
        } else if (saoMode) {
            this._renderSaoMatrix(p, char, tree);
        } else {
            this._renderLegacyTree(p, char, tree);
        }

        this._renderDetail(p, char, tree);
        p.extend.toggle(skillTree.shouldExtend(char.id));
        p.bottom.toggle(!!p.hint.text() || p.extend.is(":visible"));

        if (skillTree.shouldExtend(char.id) && !_frontierPrompted.has(char.id)) {
            _frontierPrompted.add(char.id);
            this._openWishPopup(char, "frontier");
        }
    },

    // ---------- SAO Matrix Rendering ----------

    _renderBranchTabs(p, tree, visibleBranches, visibleNodes) {
        const tabs = p.branchTabs.empty();
        const totalOwned = visibleNodes.filter(n => rankOf(n) > 0).length;

        const allBtn = $("<button>")
            .attr({ type: "button", role: "tab", "aria-selected": String(p.activeBranch === "all") })
            .addClass("gm_sao_branch_tab")
            .toggleClass("active", p.activeBranch === "all")
            .append(
                $("<i>").addClass("fa-solid fa-layer-group"),
                $("<span>").text(p.showExtended ? "All Paths" : "v7.3 Paths"),
                $("<span>").addClass("gm_sao_tab_count").text(`${totalOwned}/${visibleNodes.length}`),
            );
        allBtn.on("click", () => {
            p.activeBranch = "all";
            this._refresh();
        });
        tabs.append(allBtn);

        for (const b of visibleBranches) {
            const bNodes = tree.nodes.filter(n => n.branch === b.id);
            if (!bNodes.length) continue;
            const bOwned = bNodes.filter(n => rankOf(n) > 0).length;
            const btn = $("<button>")
                .attr({ type: "button", role: "tab", "aria-selected": String(p.activeBranch === b.id), title: `${b.label} — ${b.role}` })
                .addClass("gm_sao_branch_tab")
                .toggleClass("active", p.activeBranch === b.id)
                .css("--branch-accent", b.accent)
                .append(
                    $("<i>").addClass(b.icon),
                    $("<span>").text(b.shortLabel),
                    $("<span>").addClass("gm_sao_tab_count").text(`${bOwned}/${bNodes.length}`),
                );
            btn.on("click", () => {
                p.activeBranch = b.id;
                this._refresh();
            });
            tabs.append(btn);
        }
    },

    _renderSaoMatrix(p, char, tree) {
        const track = progression.trackOf(char);
        const query = p.query;
        const allowed = SAO_BRANCHES.filter(b => !b.extended || p.showExtended);
        const branches = p.activeBranch === "all"
            ? allowed
            : allowed.filter(b => b.id === p.activeBranch);

        const matrix = $("<div>").addClass("gm_sao_matrix");
        let sectorsRendered = 0;

        for (const branch of branches) {
            const branchNodes = tree.nodes.filter(n => n.branch === branch.id);
            if (!branchNodes.length) continue;

            const matchingIds = query
                ? new Set(branchNodes.filter(n =>
                    n.id.toLowerCase().includes(query)
                    || n.name.toLowerCase().includes(query)
                    || String(n.summary || "").toLowerCase().includes(query)
                    || String(n.description || "").toLowerCase().includes(query)
                ).map(n => n.id))
                : null;

            if (matchingIds && matchingIds.size === 0) continue;
            sectorsRendered++;

            const owned = branchNodes.filter(n => rankOf(n) > 0).length;
            const ranksSum = branchNodes.reduce((sum, n) => sum + rankOf(n), 0);
            const maxRanksSum = branchNodes.reduce((sum, n) => sum + maxRankOf(n), 0);

            const sector = $("<section>").addClass("gm_sao_sector").css("--branch-accent", branch.accent);
            sector.append(
                $("<div>").addClass("gm_sao_sector_head").append(
                    $("<div>").addClass("gm_sao_sector_id").append(
                        $("<i>").addClass(branch.icon),
                        $("<div>").append(
                            $("<b>").text(branch.label),
                            $("<span>").addClass("gm_sao_sector_role").text(branch.role),
                        ),
                    ),
                    $("<div>").addClass("gm_sao_sector_progress").text(`${owned}/${branchNodes.length} Skills · ${ranksSum}/${maxRanksSum} Ranks`),
                ),
            );

            const maxLane = Math.max(...branchNodes.map(n => Math.trunc(Number(n.lane) || 0)), 1);
            const maxTier = Math.max(...branchNodes.map(n => Math.trunc(Number(n.tier) || 1)), 4);
            const canvasW = SAO_PAD_X * 2 + maxTier * SAO_COL_W + (maxTier - 1) * SAO_COL_GAP;
            const canvasH = SAO_PAD_TOP + (maxLane + 1) * SAO_NODE_H + maxLane * SAO_ROW_GAP + SAO_PAD_BOT;

            const scrollWrap = $("<div>").addClass("gm_sao_sector_scroll");
            const canvas = $("<div>").addClass("gm_sao_sector_canvas").css({ width: canvasW, height: canvasH });
            const svg = $(document.createElementNS(SVG_NS, "svg"))
                .addClass("gm_stree_links")
                .attr({ width: canvasW, height: canvasH });
            canvas.append(svg);

            // Column headers (Tier I .. Tier IV)
            const roman = ["TIER I", "TIER II", "TIER III", "TIER IV"];
            for (let t = 1; t <= maxTier; t++) {
                const x = SAO_PAD_X + (t - 1) * (SAO_COL_W + SAO_COL_GAP);
                canvas.append($("<div>").addClass("gm_sao_tier_head")
                    .css({ left: x, width: SAO_COL_W })
                    .text(roman[t - 1] || `TIER ${t}`));
            }

            // Compute top-left box coordinates per node
            const pos = new Map();
            for (const n of branchNodes) {
                const col = Math.max(0, Math.trunc(Number(n.tier) || 1) - 1);
                const row = Math.max(0, Math.trunc(Number(n.lane) || 0));
                const x = SAO_PAD_X + col * (SAO_COL_W + SAO_COL_GAP);
                const y = SAO_PAD_TOP + row * (SAO_NODE_H + SAO_ROW_GAP);
                pos.set(n.id, { x, y, w: SAO_COL_W, h: SAO_NODE_H });
            }

            // Draw SVG circuit lines from right center of prerequisite -> left center of child
            for (const n of branchNodes) {
                const childBox = pos.get(n.id);
                if (!childBox) continue;
                const state = getNodeRankState(n, tree.nodes, track.skill_points);
                const activeLink = state === "mastered" || state === "unlocked" || state === "available";
                const stroke = activeLink ? branch.accent : "#444c5c";
                const dimmed = matchingIds && !matchingIds.has(n.id);

                for (const rid of n.requires || []) {
                    const parentBox = pos.get(rid);
                    if (!parentBox) continue;
                    const x1 = parentBox.x + parentBox.w;
                    const y1 = parentBox.y + parentBox.h / 2;
                    const x2 = childBox.x;
                    const y2 = childBox.y + childBox.h / 2;
                    const midX = x1 + (x2 - x1) / 2;

                    const path = document.createElementNS(SVG_NS, "path");
                    const d = Math.abs(y1 - y2) < 1
                        ? `M ${x1} ${y1} L ${x2} ${y2}`
                        : `M ${x1} ${y1} L ${midX} ${y1} L ${midX} ${y2} L ${x2} ${y2}`;
                    path.setAttribute("d", d);
                    path.setAttribute("fill", "none");
                    path.setAttribute("stroke", stroke);
                    path.setAttribute("stroke-width", state === "mastered" || state === "unlocked" ? "2.4" : "1.6");
                    path.setAttribute("stroke-opacity", dimmed ? "0.18" : activeLink ? "0.85" : "0.42");
                    if (!activeLink) path.setAttribute("stroke-dasharray", "4 4");
                    svg.append(path);
                }
            }

            // Render Skill Medallions
            for (const n of branchNodes) {
                const box = pos.get(n.id);
                if (!box) continue;
                const isDimmed = matchingIds && !matchingIds.has(n.id);
                canvas.append(this._buildSaoNode(p, char, tree, n, box, branch, isDimmed));
            }

            scrollWrap.append(canvas);
            sector.append(scrollWrap);
            matrix.append(sector);
        }

        if (sectorsRendered === 0) {
            matrix.append($("<div>").addClass("gm_stree_empty").append(
                $("<i>").addClass("fa-solid fa-magnifying-glass"),
                $("<b>").text("No matching SAO skills found."),
                $("<div>").addClass("gm_modal_hint").text("Try clearing your search or switching back to All Classes."),
            ));
        }

        p.canvasWrap.append(matrix);
    },

    _buildSaoNode(p, char, tree, node, box, branch, isDimmed = false) {
        const track = progression.trackOf(char);
        const state = getNodeRankState(node, tree.nodes, track.skill_points);
        const curRank = rankOf(node);
        const maxR = maxRankOf(node);
        const cost = Math.max(1, Math.trunc(Number(node.cost) || Number(node.tier) || 1));
        const pow = effectivePower(node, curRank > 0 ? curRank : 1);

        const pips = $("<span>").addClass("gm_sao_pips").attr("aria-label", `Rank ${curRank} of ${maxR}`);
        for (let i = 1; i <= maxR; i++) {
            pips.append($("<span>").addClass("gm_sao_pip").toggleClass("filled", i <= curRank));
        }

        const topRow = $("<div>").addClass("gm_sao_node_top").append(
            $("<span>").addClass("gm_sao_node_id").text(`[${node.id}]`),
            pips,
            $("<span>").addClass("gm_sao_node_cost")
                .text(curRank >= maxR ? "MAX" : `${cost} SP`),
        );

        const midRow = $("<div>").addClass("gm_sao_node_mid").append(
            $("<i>").addClass(TYPE_ICONS[node.type] || TYPE_ICONS.active),
            $("<span>").addClass("gm_sao_node_title").text(node.name),
        );

        let statLine = node.summary || "";
        if (node.type === "passive") {
            statLine = curRank > 0
                ? `Passive · +${pow} (${curRank}/${maxR})`
                : (String(node.summary || "").trim() || `Passive · +${pow}`);
        } else if (pow > 0) {
            statLine = `Pow ${pow} · CD ${node.cooldown ?? 0} · MP ${node.mpCost ?? 0}`;
        }

        const botRow = $("<div>").addClass("gm_sao_node_bot").append(
            $("<span>").addClass("gm_sao_node_stat").text(statLine),
            state === "locked" ? $("<i>").addClass("fa-solid fa-lock gm_sao_lock_icon") : null,
        );

        const btn = $("<button>")
            .attr({
                type: "button",
                "data-node-id": node.id,
                title: `[${node.id}] ${node.name} — Rank ${curRank}/${maxR}`,
            })
            .addClass(`gm_sao_node gm_sao_state_${state}`)
            .toggleClass("gm_sao_selected", p.selectedId === node.id)
            .toggleClass("gm_sao_dimmed", !!isDimmed)
            .toggleClass("gm_sao_just", !!(p.fx && p.fx.id === node.id && Date.now() - p.fx.t < 1800))
            .css({ left: box.x, top: box.y, width: box.w, height: box.h, "--branch-accent": branch.accent })
            .append(topRow, midRow, botRow);

        btn.on("click", () => {
            p.selectedId = node.id;
            p.canvasWrap.find(".gm_sao_node").removeClass("gm_sao_selected");
            btn.addClass("gm_sao_selected");
            this._renderDetail(p, char, tree);
        });

        // Double-clicking an available node unlocks / ranks it up immediately
        btn.on("dblclick", () => {
            if (curRank < maxR && state === "available") {
                this._attemptUnlock(p, char, node);
            }
        });

        return btn;
    },

    // ---------- Legacy vertical tree fallback (custom AI trees) ----------

    _nodeState(char, tree, node) {
        const track = progression.trackOf(char);
        return getNodeRankState(node, tree.nodes, track.skill_points);
    },

    _renderLegacyTree(p, char, tree) {
        const rows = [];
        for (let tier = 1; tier <= tree.generated_tiers; tier++) {
            const row = tree.nodes.filter(n => Math.trunc(Number(n.tier) || 0) === tier);
            if (row.length) rows.push(row);
        }
        if (!rows.length) return;

        const slotOf = new Map();
        rows.forEach((row, ti) => {
            if (ti > 0) {
                const scored = row.map((n, i) => {
                    const parentSlots = (n.requires || []).map(id => slotOf.get(id)).filter(s => s !== undefined);
                    const bary = parentSlots.length ? parentSlots.reduce((a, b) => a + b, 0) / parentSlots.length : i;
                    return { n, bary };
                });
                scored.sort((a, b) => a.bary - b.bary);
                row.length = 0;
                for (const s of scored) row.push(s.n);
            }
            row.forEach((n, i) => slotOf.set(n.id, i));
        });

        const radiusOf = n => {
            const cost = Math.max(1, Math.trunc(Number(n.cost) || 1));
            return 20 + Math.min(cost, 6) * 3 + (Math.trunc(Number(n.tier)) === 1 ? 4 : 0);
        };
        const maxCount = Math.max(...rows.map(r => r.length), 1);
        const areaW = maxCount * NODE_W;
        const canvasW = GUTTER + areaW + GUTTER;
        const canvasH = 48 + (rows.length - 1) * ROW_H + 84 + FADE_H;
        const pos = new Map();
        const rowCy = ti => 48 + ti * ROW_H;
        rows.forEach((row, ti) => {
            const cy = rowCy(ti);
            row.forEach((n, i) => {
                const cx = GUTTER + areaW * (i + 0.5) / row.length;
                pos.set(n.id, { cx, cy, r: radiusOf(n) });
            });
        });

        const rootColor = new Map();
        let colorIdx = 0;
        for (const row of rows) {
            for (const n of row) {
                const parentId = (n.requires || []).find(id => rootColor.has(id));
                rootColor.set(n.id, parentId ? rootColor.get(parentId) : BRANCH_COLORS[colorIdx++ % BRANCH_COLORS.length]);
            }
        }

        const canvas = $("<div>").addClass("gm_stree_canvas").css({ width: canvasW, height: canvasH });
        const svg = $(document.createElementNS(SVG_NS, "svg")).addClass("gm_stree_links").attr({ width: canvasW, height: canvasH });
        canvas.append(svg);

        rows.forEach((row, ti) => {
            canvas.append($("<div>").addClass("gm_stree_tier_label").css({ top: rowCy(ti) })
                .text(`Tier ${Math.trunc(Number(row[0].tier)) || ti + 1}`));
        });

        for (const n of tree.nodes) {
            const child = pos.get(n.id);
            if (!child) continue;
            const state = this._nodeState(char, tree, n);
            const color = state === "locked" ? "#4a4a55" : rootColor.get(n.id) || "#4a4a55";
            for (const rid of n.requires || []) {
                const parent = pos.get(rid);
                if (!parent) continue;
                const dx = child.cx - parent.cx;
                const dy = child.cy - parent.cy;
                const len = Math.hypot(dx, dy) || 1;
                const line = document.createElementNS(SVG_NS, "line");
                line.setAttribute("x1", parent.cx + (dx / len) * (parent.r + 2));
                line.setAttribute("y1", parent.cy + (dy / len) * (parent.r + 2));
                line.setAttribute("x2", child.cx - (dx / len) * (child.r + 2));
                line.setAttribute("y2", child.cy - (dy / len) * (child.r + 2));
                line.setAttribute("stroke", color);
                line.setAttribute("stroke-width", state === "mastered" || state === "unlocked" ? 2.5 : 2);
                line.setAttribute("stroke-opacity", state === "mastered" || state === "unlocked" ? 0.95 : state === "available" ? 0.6 : 0.35);
                svg.append(line);
            }
        }

        for (const n of tree.nodes) {
            const xy = pos.get(n.id);
            if (xy) canvas.append(this._nodeOrb(p, char, tree, n, xy, rootColor.get(n.id)));
        }

        canvas.append($("<div>").addClass("gm_stree_fade"));
        p.canvasWrap.append(canvas);
    },

    _nodeOrb(p, char, tree, node, xy, color) {
        const cost = Math.max(1, Math.trunc(Number(node.cost) || 1));
        const state = this._nodeState(char, tree, node);
        const mappedState = state === "mastered" ? "unlocked" : state;
        const d = xy.r * 2;
        const wrap = $("<div>")
            .addClass(`gm_stree_node gm_stree_${mappedState}`)
            .css({ left: xy.cx - NODE_W / 2, top: xy.cy - 58 })
            .attr("title", `${node.name} — ${rankOf(node) > 0 ? "unlocked" : `cost: ${cost} SP`}`)
            .toggleClass("gm_stree_selected", p.selectedId === node.id)
            .toggleClass("gm_stree_just", !!(p.fx && p.fx.id === node.id && Date.now() - p.fx.t < 2000));
        wrap[0].style.setProperty("--bc", color || "#8a8a95");

        wrap.append($("<div>").addClass("gm_stree_orb")
            .css({ width: d, height: d, left: NODE_W / 2 - xy.r, top: 58 - xy.r })
            .append($("<i>").addClass(TYPE_ICONS[node.type] || TYPE_ICONS.passive)));
        wrap.append($("<span>").addClass("gm_stree_node_cost").css({ top: 58 + xy.r - 7 }).text(cost));
        if (state === "locked") {
            wrap.append($("<span>").addClass("gm_stree_node_lock")
                .css({ top: 58 - xy.r - 5, left: NODE_W / 2 - xy.r - 5 })
                .append($("<i>").addClass("fa-solid fa-lock")));
        }
        wrap.append($("<span>").addClass("gm_stree_node_name").css({ top: 58 + xy.r + 12 }).text(node.name));
        wrap.on("click", () => {
            p.selectedId = node.id;
            p.canvasWrap.find(".gm_stree_node").removeClass("gm_stree_selected");
            wrap.addClass("gm_stree_selected");
            this._renderDetail(p, char, tree);
        });
        return wrap;
    },

    // ---------- Inspector Dock ----------

    _renderDetail(p, char, tree) {
        const box = p.detail.empty();
        const node = tree.nodes.find(n => n.id === p.selectedId);

        if (!node) {
            box.append($("<div>").addClass("gm_stree_detail_empty")
                .text("Select a Sword Skill or Extra Skill to inspect its Cardinal scaling, prerequisites, and SP cost."));
            this._detailSwap(box);
            return;
        }

        const track = progression.trackOf(char);
        const curRank = rankOf(node);
        const maxR = maxRankOf(node);
        const cost = Math.max(1, Math.trunc(Number(node.cost) || Number(node.tier) || 1));
        const branch = node.branch ? getSaoBranch(node.branch) : null;
        const reqs = (node.requires || []).map(id => tree.nodes.find(n => n.id === id)).filter(Boolean);
        const needRank = Math.max(1, requiredPrereqRank(node));
        const unmet = missingRequirements(node, tree.nodes);

        const curPow = effectivePower(node, curRank > 0 ? curRank : 1);
        const nextPow = curRank > 0 && curRank < maxR ? effectivePower(node, curRank + 1) : null;

        const metaBits = [
            branch ? branch.shortLabel : null,
            `Tier ${node.tier || 1}`,
            TYPE_LABELS[node.type] || node.type,
            maxR > 1 ? `Rank ${curRank}/${maxR}` : (curRank > 0 ? "Mastered" : "Capstone"),
        ].filter(Boolean);

        const info = $("<div>").addClass("gm_stree_detail_info").append(
            $("<div>").addClass("gm_stree_detail_head").append(
                node.branch ? $("<span>").addClass("gm_sao_detail_code").text(`[${node.id}]`) : null,
                $("<i>").addClass(TYPE_ICONS[node.type] || TYPE_ICONS.passive),
                $("<b>").text(node.name),
                $("<span>").addClass("gm_sao_detail_meta_line").text(metaBits.join(" · ")),
            ),
        );

        if (node.branch) {
            const statRow = [];
            if (curPow > 0) {
                const ladder = formatPowLadder(node);
                const label = node.type === "passive" ? `Bonus +${curPow}` : `Pow ${curPow}`;
                const nextStr = nextPow !== null ? ` → ${nextPow}` : "";
                statRow.push(`${label}${nextStr}${ladder.includes("/") ? ` (Ladder ${ladder})` : ""}`);
            }
            if (node.type !== "passive") {
                statRow.push(`CD ${node.cooldown ?? 0}t`);
                statRow.push(`MP ${node.mpCost ?? 0}`);
            }
            if (curRank < maxR) statRow.push(`Cost ${cost} SP`);
            if (statRow.length) {
                info.append($("<div>").addClass("gm_sao_detail_stats").text(statRow.join(" · ")));
            }
        }

        if (node.description) info.append($("<div>").addClass("gm_stree_detail_desc").text(node.description));
        if (node.type === "upgrade" && node.target) {
            info.append($("<div>").addClass("gm_stree_detail_meta").text(`Upgrades: ${node.target}`));
        }
        if (reqs.length) {
            info.append($("<div>").addClass("gm_stree_detail_meta").text(
                `Requires: ${reqs.map(r => `[${r.id}] ${r.name} Rank ${needRank}+ (now ${rankOf(r)}/${maxRankOf(r)})`).join(", ")}`
            ));
        }
        box.append(info);

        const action = $("<div>").addClass("gm_stree_detail_action gm_sao_detail_actions");

        // Active / Stance skill launcher right from the inspector
        if (curRank > 0 && (node.type === "active" || node.type === "stance")) {
            const useBtn = $("<button>").attr("type", "button")
                .addClass("menu_button gm_small_btn gm_sao_use_btn")
                .append($("<i>").addClass("fa-solid fa-bolt"), $("<span>").text(" Use Skill"));
            useBtn.on("click", () => this._insertSkillToChat(char, node));
            action.append(useBtn);
        }

        // Unlock / Rank Up primary action
        if (curRank >= maxR) {
            action.append($("<span>").addClass("gm_stree_detail_done")
                .append($("<i>").addClass("fa-solid fa-circle-check"), $("<span>").text(" Max Rank")));
        } else {
            const missingPrereq = unmet.length > 0;
            const cantAfford = track.skill_points < cost;
            const disabled = missingPrereq || cantAfford;
            const btnLabel = curRank > 0
                ? ` Rank Up (${curRank + 1}/${maxR}) · ${cost} SP`
                : ` Unlock · ${cost} SP`;
            const reqHint = missingPrereq
                ? `Requires [${unmet[0].id}] ${unmet[0].name} Rank ${unmet[0].needRank}+`
                : cantAfford ? `Needs ${cost} SP` : "Spend skill points";
            const unlockBtn = $("<button>").attr("type", "button")
                .addClass("gm_stree_unlock_btn gm_sao_unlock_btn")
                .toggleClass("disabled", disabled)
                .prop("disabled", disabled)
                .attr("title", reqHint)
                .append($("<i>").addClass(curRank > 0 ? "fa-solid fa-angles-up" : "fa-solid fa-unlock"), $("<span>").text(btnLabel));
            unlockBtn.on("click", () => this._attemptUnlock(p, char, node));
            action.append(unlockBtn);
        }

        // Edit mode single-rank refund
        if (p.edit && curRank > 0) {
            const hasDependent = tree.nodes.some(other =>
                rankOf(other) > 0
                && (other.requires || []).includes(node.id)
                && (curRank - 1) < requiredPrereqRank(other)
            );
            const refundBtn = $("<button>").attr("type", "button")
                .addClass("menu_button gm_small_btn")
                .prop("disabled", hasDependent)
                .attr("title", hasDependent ? "Refund downstream skills before lowering this prerequisite" : "Refund 1 rank (+SP)")
                .append($("<i>").addClass("fa-solid fa-rotate-left"), $("<span>").text(" Refund (-1)"));
            refundBtn.on("click", () => {
                if (skillTree.refund(char.id, node.id)) {
                    gmNotify(`"${node.name}" refunded (+${cost} SP).`, "success");
                } else {
                    gmNotify("Refund downstream skills first before lowering this prerequisite.", "warning");
                }
            });
            action.append(refundBtn);
        }

        box.append(action);
        this._detailSwap(box);
    },

    _attemptUnlock(p, char, node) {
        p.fx = { id: node.id, t: Date.now() };
        const res = skillTree.unlock(char.id, node.id);
        if (res.ok) {
            p.hint.text("");
            this._playUnlockSound();
            gmNotify(
                `[${node.id}] ${node.name} → Rank ${res.rank}/${res.maxRank}`,
                "success"
            );
        } else {
            p.fx = null;
            p.hint.text(res.reason);
            p.bottom.show();
            gmNotify(res.reason, "warning");
            this._playErrorSound();
        }
    },

    _insertSkillToChat(char, node) {
        const ta = document.getElementById("send_textarea");
        if (!ta) return;
        const chars = stateManager.getCharacters();
        const isMc = chars[0]?.id === char.id;
        const phrase = isMc
            ? `Use ${node.name} [${node.id}] — `
            : `${char.name} uses ${node.name} [${node.id}] — `;
        const cur = String(ta.value ?? "");
        ta.value = cur.trim() ? `${cur.trim()} ${node.name}` : phrase;
        ta.setSelectionRange(ta.value.length, ta.value.length);
        $("#send_textarea").trigger("input");
        this.close();
        ta.focus();
    },

    _detailSwap(box) {
        box.removeClass("gm_stree_detail_swap");
        void box[0].offsetWidth;
        box.addClass("gm_stree_detail_swap");
    },

    // ---------- audio ----------

    _playUnlockSound() {
        try {
            const ctx = new (window.AudioContext || window.webkitAudioContext)();
            const now = ctx.currentTime;
            [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
                const t = now + i * 0.065;
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.type = "triangle";
                osc.frequency.value = freq;
                gain.gain.setValueAtTime(0.0001, t);
                gain.gain.exponentialRampToValueAtTime(0.14, t + 0.02);
                gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);
                osc.connect(gain).connect(ctx.destination);
                osc.start(t);
                osc.stop(t + 0.36);
            });
            setTimeout(() => ctx.close(), 1500);
        } catch { /* ignore */ }
    },

    _playErrorSound() {
        try {
            const ctx = new (window.AudioContext || window.webkitAudioContext)();
            const now = ctx.currentTime;
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = "sawtooth";
            osc.frequency.setValueAtTime(160, now);
            osc.frequency.exponentialRampToValueAtTime(90, now + 0.18);
            gain.gain.setValueAtTime(0.08, now);
            gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.2);
            osc.connect(gain).connect(ctx.destination);
            osc.start(now);
            osc.stop(now + 0.22);
            setTimeout(() => ctx.close(), 600);
        } catch { /* ignore */ }
    },

    // ---------- popups (custom AI tree mode) ----------

    _openWishPopup(char, mode = "first") {
        const overlay = $("<div>").addClass("gm_modal_overlay");
        const dialog = $("<div>").addClass("gm_modal");
        const title = mode === "frontier"
            ? "Extend skill tree (next 6 tiers)"
            : "Generate custom skill tree";
        const hint = mode === "frontier"
            ? "You reached the frontier of the current tree. Describe what you want next (or leave empty) and generate 6 more tiers."
            : "Describe what you want from this custom skill tree (or leave empty) and it will be generated for this character.";

        const textarea = $("<textarea>").addClass("gm_modal_textarea")
            .attr("placeholder", "e.g. Unique Katana sword skills with parry counters...");
        const generate = $("<button>").attr("type", "button").addClass("menu_button gm_modal_save")
            .append($("<i>").addClass("fa-solid fa-diagram-project"), $("<span>").text(" Generate"));
        const cancel = $("<button>").attr("type", "button").addClass("menu_button").text("Cancel");

        const close = () => fadeOutRemove(overlay);
        cancel.on("click", close);
        generate.on("click", async () => {
            generate.addClass("disabled gm_busy").find("span").text(" Generating...");
            const nodes = await skillTree.generateSegment(char.id, String(textarea.val() || ""));
            if (!nodes) {
                gmNotify("Skill tree generation failed — check the connection profile.", "error");
                generate.removeClass("disabled gm_busy").find("span").text(" Generate");
                return;
            }
            gmNotify(`Generated ${nodes.length} skill tree node(s).`, "success");
            close();
        });

        dialog.append(
            $("<b>").text(title),
            $("<div>").addClass("gm_modal_hint").text(hint),
            textarea,
            $("<div>").addClass("gm_modal_actions").append(cancel, generate),
        );
        overlay.append(dialog);
        $("body").append(overlay);
    },

    async _refine(char, tree) {
        const lastSegment = tree.nodes.filter(n => Math.trunc(Number(n.tier) || 0) > tree.generated_tiers - skillTree.SEGMENT_TIERS);
        if (lastSegment.some(n => rankOf(n) > 0)) {
            gmNotify("Refund unlocked nodes of the latest tiers before refining.", "warning");
            return;
        }

        const overlay = $("<div>").addClass("gm_modal_overlay");
        const dialog = $("<div>").addClass("gm_modal");
        const textarea = $("<textarea>").addClass("gm_modal_textarea").attr("placeholder", "What should change in the latest tiers?");
        const cancel = $("<button>").attr("type", "button").addClass("menu_button").text("Cancel");
        const go = $("<button>").attr("type", "button").addClass("menu_button gm_modal_save")
            .append($("<i>").addClass("fa-solid fa-wand-magic-sparkles"), $("<span>").text(" Refine"));

        const close = () => fadeOutRemove(overlay);
        cancel.on("click", close);
        go.on("click", async () => {
            go.addClass("disabled gm_busy").find("span").text(" Refining...");
            const previousSegment = lastSegment.map(n => ({ id: n.id, tier: n.tier, cost: n.cost, requires: (n.requires || []).slice(), type: n.type, target: n.target, name: n.name, description: n.description }));
            const keptNodes = tree.nodes.filter(n => !lastSegment.includes(n));
            const previousTiers = tree.generated_tiers;
            tree.nodes = keptNodes;
            tree.generated_tiers -= skillTree.SEGMENT_TIERS;
            const nodes = await skillTree.generateSegment(char.id, String(textarea.val() || ""), previousSegment);
            if (!nodes) {
                tree.nodes = tree.nodes.concat(lastSegment);
                tree.generated_tiers = previousTiers;
                stateManager.emitChange("skill_tree_refine_failed");
                gmNotify("Refinement failed — keeping the current tree.", "error");
                close();
                return;
            }
            const history = _refineHistory.get(char.id) || [];
            history.push({ segment: previousSegment, generated_tiers: previousTiers });
            if (history.length > REFINE_HISTORY_MAX) history.shift();
            _refineHistory.set(char.id, history);
            stateManager.emitChange("skill_tree_refined");
            gmNotify(`Refined: ${nodes.length} node(s) regenerated.`, "success");
            close();
        });

        dialog.append(
            $("<b>").text("Refine skill tree"),
            $("<div>").addClass("gm_modal_hint").text("The latest 6 tiers are refined with your feedback."),
            textarea,
            $("<div>").addClass("gm_modal_actions").append(cancel, go),
        );
        overlay.append(dialog);
        $("body").append(overlay);
    },

    _revert(char, tree) {
        const history = _refineHistory.get(char.id) || [];
        if (!history.length) {
            gmNotify("Nothing to revert.", "info");
            return;
        }
        const lastSegment = tree.nodes.filter(n => Math.trunc(Number(n.tier) || 0) > tree.generated_tiers - skillTree.SEGMENT_TIERS);
        if (lastSegment.some(n => rankOf(n) > 0)) {
            gmNotify("Refund unlocked nodes of the latest tiers before reverting.", "warning");
            return;
        }
        const snapshot = history.pop();
        tree.nodes = tree.nodes.filter(n => !lastSegment.includes(n)).concat(snapshot.segment.map(n => structuredClone(n)));
        tree.generated_tiers = snapshot.generated_tiers;
        if (this._popup && this._popup.charId === char.id) this._popup.selectedId = null;
        stateManager.emitChange("skill_tree_revert");
        gmNotify("Reverted the last refinement.", "success");
    },
};
