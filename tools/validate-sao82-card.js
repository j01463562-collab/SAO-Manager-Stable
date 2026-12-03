#!/usr/bin/env node
/** Validate a supplied SAO v8.2 character card against the installed adapter. */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { detectActiveWorldAdapter } from "../core/adapters/worldRegistry.js";
import { parseSao82Message } from "../core/adapters/sao82/sao82HudParser.js";
import { syncStateFromSao82 } from "../core/adapters/sao82/index.js";

const cardPath = process.argv[2];
if (!cardPath) {
    console.error("Usage: node tools/validate-sao82-card.js <path-to-SAO_Living_World_v8.2.0.json>");
    process.exit(2);
}

const absolutePath = path.resolve(cardPath);
const card = JSON.parse(fs.readFileSync(absolutePath, "utf8"));
const data = card?.data;
const fail = message => { console.error(`FAIL: ${message}`); process.exit(1); };

if (card?.spec !== "chara_card_v3") fail(`Expected chara_card_v3, got ${card?.spec || "missing spec"}`);
if (data?.character_version !== "8.2.0") fail(`Expected card version 8.2.0, got ${data?.character_version || "missing"}`);
if (data?.name !== "Sword Art Online RPG - The Living World") fail(`Unexpected character name: ${data?.name || "missing"}`);

const adapter = detectActiveWorldAdapter(card);
if (adapter?.id !== "sao_v82" || adapter?.version !== "8.2.0") fail("The adapter did not recognize this exact v8.2.0 card.");

const entries = data.character_book?.entries || [];
const regexScripts = data.extensions?.regex_scripts || [];
if (entries.length === 0) fail("The card has no character_book entries.");
if (regexScripts.length !== 17) fail(`Expected 17 embedded Regex scripts, found ${regexScripts.length}.`);

const personality = String(data.personality || "");
const worldStart = personality.indexOf("\n### WORLD STATE ###");
const combatStart = personality.indexOf("\n### ⚔ COMBAT");
if (worldStart < 0 || combatStart < 0 || combatStart <= worldStart) fail("Could not locate the card's canonical WORLD STATE and COMBAT HUD examples.");
const worldEnd = personality.indexOf("\n***", worldStart);
const combatEnd = personality.indexOf("\n***", combatStart);
if (worldEnd < 0 || combatEnd < 0) fail("A canonical HUD example is missing its terminator.");

const worldText = personality.slice(worldStart + 1, worldEnd);
const combatText = personality.slice(combatStart + 1, combatEnd);
const parsedWorld = parseSao82Message(worldText);
const parsedCombat = parseSao82Message(combatText);
if (!parsedWorld.world || parsedWorld.kind !== "world") fail("Canonical WORLD STATE example did not parse.");
if (!parsedCombat.combat || parsedCombat.kind !== "combat") fail("Canonical COMBAT HUD example did not parse.");

const state = {};
const worldSync = syncStateFromSao82(state, parsedWorld, {
    chatId: "v82-card-validation", mesId: 1, swipeId: 0, playerName: "Validation Persona",
});
const combatSync = syncStateFromSao82(state, parsedCombat, {
    chatId: "v82-card-validation", mesId: 2, swipeId: 0, playerName: "Validation Persona",
});
if (!worldSync.changed || !combatSync.changed) fail("The adapter parsed the HUD but did not reconcile state.");
if (state.saoCampaign?.version !== "8.2.0") fail("Campaign state did not retain the v8.2.0 schema marker.");
if (!state.saoCampaign?.identity?.name) fail("Player identity was not synchronized from the HUD.");

console.log("SAO v8.2.0 card validation: PASS");
console.log(`Card: ${data.name} (${data.character_version})`);
console.log(`Lorebook entries: ${entries.length}`);
console.log(`Embedded Regex scripts: ${regexScripts.length} (${regexScripts.filter(x => !x.disabled).length} enabled)`);
console.log(`Adapter: ${adapter.id} (${adapter.confidence} confidence)`);
console.log(`WORLD STATE: parsed and synchronized (${worldSync.eventsAdded.length} events)`);
console.log(`COMBAT HUD: parsed and synchronized (${combatSync.eventsAdded.length} events)`);
console.log("The supplied card file was read-only; no card fields were modified.");
