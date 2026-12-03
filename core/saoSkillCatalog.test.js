import test from "node:test";
import assert from "node:assert/strict";
import {
    SAO_BRANCHES,
    SAO_NODES,
    buildSaoTree,
    effectivePower,
    formatPowLadder,
    formatRankPips,
    getNodeRankState,
    isSaoTree,
    missingRequirements,
    parseSpendCommand,
    requiredPrereqRank,
    saoHpBand,
    saoMaxHpForLevel,
    saoMaxMpForLevel,
    saoXpToNext,
} from "./saoSkillCatalog.js";

test("SAO catalog has 5 canonical v7.3 branches + 4 extended branches with valid prerequisites", () => {
    const coreBranches = SAO_BRANCHES.filter(b => !b.extended);
    const extBranches = SAO_BRANCHES.filter(b => b.extended);
    assert.equal(coreBranches.length, 5);
    assert.equal(extBranches.length, 4);

    const coreNodes = SAO_NODES.filter(n => coreBranches.some(b => b.id === n.branch));
    assert.equal(coreNodes.length, 40);

    const ids = new Set(SAO_NODES.map(n => n.id));
    assert.equal(ids.size, SAO_NODES.length, "Node IDs must be unique");

    for (const node of SAO_NODES) {
        assert.ok(SAO_BRANCHES.some(b => b.id === node.branch), `Invalid branch on ${node.id}`);
        assert.equal(node.maxRank, 3, `Expected maxRank 3 on ${node.id}`);
        assert.equal(node.cost, node.tier, `Expected cost === tier on ${node.id}`);
        for (const req of node.requires) {
            assert.ok(ids.has(req), `Missing prerequisite ${req} for ${node.id}`);
            assert.notEqual(req, node.id, `Self-dependency on ${node.id}`);
        }
    }
});

test("SAO v7.3 gating requires rank >= 2 for Tier 2/3 and rank >= 3 for Tier 4", () => {
    const tree = buildSaoTree(["S11"]);
    assert.equal(isSaoTree(tree), true);

    const s11 = tree.nodes.find(n => n.id === "S11");
    const s21 = tree.nodes.find(n => n.id === "S21");
    const s31 = tree.nodes.find(n => n.id === "S31");
    const s41 = tree.nodes.find(n => n.id === "S41");

    assert.equal(s11.rank, 1);
    assert.equal(s11.unlocked, true);
    assert.equal(requiredPrereqRank(s21), 2);
    assert.equal(requiredPrereqRank(s31), 2);
    assert.equal(requiredPrereqRank(s41), 3);

    // S11 rank 1 -> S21 must stay locked
    assert.equal(getNodeRankState(s21, tree.nodes, 5), "locked");
    assert.deepEqual(missingRequirements(s21, tree.nodes), [
        { id: "S11", name: "Sword Mastery", curRank: 1, needRank: 2 },
    ]);

    // Raise S11 to rank 2 -> S21 becomes available (needs 2 SP)
    s11.rank = 2;
    assert.equal(getNodeRankState(s21, tree.nodes, 1), "locked");
    assert.equal(getNodeRankState(s21, tree.nodes, 2), "available");

    // Raise S31 to rank 2 -> S41 stays locked until S31 rank 3
    s21.rank = 2;
    s31.rank = 2;
    assert.equal(getNodeRankState(s41, tree.nodes, 10), "locked");
    s31.rank = 3;
    assert.equal(getNodeRankState(s41, tree.nodes, 4), "available");

    s41.rank = 3;
    assert.equal(getNodeRankState(s41, tree.nodes, 0), "mastered");
});

test("SAO v7.3 powRanks, HP/MP formulas, and linear XP curve match exactly", () => {
    const sonic = SAO_NODES.find(n => n.id === "S21");
    assert.equal(effectivePower(sonic, 1), 16);
    assert.equal(effectivePower(sonic, 2), 24);
    assert.equal(effectivePower(sonic, 3), 32);
    assert.equal(formatPowLadder(sonic), "16/24/32");

    assert.equal(saoMaxHpForLevel(1), 100);
    assert.equal(saoMaxHpForLevel(4), 160);
    assert.equal(saoMaxMpForLevel(1), 10);
    assert.equal(saoMaxMpForLevel(4), 16);
    assert.equal(saoXpToNext(1), 100);
    assert.equal(saoXpToNext(2), 150);
    assert.equal(saoXpToNext(3), 200);
});

test("saoHpBand returns green, yellow, and red thresholds accurately", () => {
    assert.equal(saoHpBand(100, 100), "green");
    assert.equal(saoHpBand(51, 100), "green");
    assert.equal(saoHpBand(50, 100), "yellow");
    assert.equal(saoHpBand(21, 100), "yellow");
    assert.equal(saoHpBand(20, 100), "red");
    assert.equal(saoHpBand(0, 100), "red");
});

test("formatRankPips and parseSpendCommand work cleanly", () => {
    assert.equal(formatRankPips(0, 3), "○○○");
    assert.equal(formatRankPips(1, 3), "●○○");
    assert.equal(formatRankPips(3, 3), "●●●");

    assert.deepEqual(parseSpendCommand("spend 1 SP on [S11]"), { amount: 1, nodeId: "S11" });
    assert.deepEqual(parseSpendCommand("spend 2 sp on r21"), { amount: 2, nodeId: "R21" });
    assert.equal(parseSpendCommand("attack the kobold"), null);
});
