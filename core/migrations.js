// Pure state schema migration helpers for SAO Game Manager Definitive Edition.
// Upgrades v1.76 / v1.77 (`schemaVersion: 1`, `saoCampaign.version: "7.3"`) chat
// states cleanly to Definitive Edition (`schemaVersion: 2`, `saoCampaign.version: "8.2.0"`),
// without breaking existing characters, skill trees, wallets, or quickBattleJournal.

import { ensureSaoCampaignShape } from "./adapters/sao82/sao82CampaignSync.js";
import { SAO82_CARD_VERSION, currencyForEraOrLane, walletKeyForCampaign } from "./adapters/sao82/sao82Constants.js";

export const CURRENT_SCHEMA_VERSION = 2;

export function migrateGameManagerData(data, { makeId = () => `mig_${Math.random().toString(36).slice(2, 9)}` } = {}) {
    if (!data || typeof data !== "object") return { data: {}, migrated: false };
    let migrated = false;

    if (!Array.isArray(data.characters)) { data.characters = []; migrated = true; }
    if (!Array.isArray(data.enemies)) { data.enemies = []; migrated = true; }
    if (!Array.isArray(data.enemyArchive)) { data.enemyArchive = []; migrated = true; }
    if (!Array.isArray(data.sharedResources)) { data.sharedResources = []; migrated = true; }
    if (!Array.isArray(data.roster)) { data.roster = []; migrated = true; }
    if (!Array.isArray(data.custom)) { data.custom = []; migrated = true; }
    if (!Array.isArray(data.warnings)) { data.warnings = []; migrated = true; }
    if (!Array.isArray(data.threads)) { data.threads = []; migrated = true; }
    if (!Array.isArray(data.quests)) { data.quests = []; migrated = true; }
    if (!Array.isArray(data.relationships)) { data.relationships = []; migrated = true; }
    if (!Array.isArray(data.eventJournal)) { data.eventJournal = []; migrated = true; }

    if (data.saoCampaign && typeof data.saoCampaign === "object") {
        const prevVer = String(data.saoCampaign.version || "");
        if (prevVer !== SAO82_CARD_VERSION) {
            data.saoCampaign.migratedFromVersion = prevVer || "1.76/1.77";
            migrated = true;
        }
        if (!data.saoCampaign.location && typeof data.saoCampaign.place === "string" && data.saoCampaign.place.trim()) {
            const rawPlace = data.saoCampaign.place.trim();
            const parts = rawPlace.split(/\s*(?:→|->|➜)\s*/).map(s => s.trim()).filter(Boolean);
            data.saoCampaign.location = {
                raw: rawPlace,
                parts,
                world: parts[0] || "",
                floorOrRegion: parts[1] || "",
                settlement: parts[2] || "",
                district: parts[3] || "",
                place: parts.slice(4).join(" → ") || "",
                inTransit: "",
            };
            migrated = true;
        }
        if (!data.saoCampaign.day && typeof data.saoCampaign.dayLine === "string" && data.saoCampaign.dayLine.trim()) {
            const rawDay = data.saoCampaign.dayLine.trim();
            const dayM = rawDay.match(/Day\s+(\d+)/i);
            data.saoCampaign.day = {
                day: dayM ? Number(dayM[1]) : null,
                date: "",
                time: "",
                clock: "",
                uw: "",
                extraPlace: "",
                raw: rawDay,
            };
            migrated = true;
        }
        if (!Array.isArray(data.saoCampaign.party) && Array.isArray(data.saoCampaign.activeParty)) {
            data.saoCampaign.party = [...data.saoCampaign.activeParty];
            migrated = true;
        }
        ensureSaoCampaignShape(data);

        // Migrate any legacy objective into data.quests if quests array is empty
        if (data.saoCampaign.campaignObjective && !data.quests.some(q => q?.saoKind === "campaign_objective")) {
            data.quests.push({
                id: makeId(),
                title: data.saoCampaign.campaignObjective,
                status: "accepted",
                saoKind: "campaign_objective",
                source: data.saoCampaign.source || data.saoCampaign.era?.code || "Migrated Campaign",
                location: data.saoCampaign.location?.raw || "",
                requester: "Campaign Directive",
                reward: "",
                notes: "Migrated from v1.76/v1.77 campaignObjective",
                updatedAt: Date.now(),
            });
            migrated = true;
        }

        // Ensure currency unit & wallet key reflect v8.2 era rules
        const unit = currencyForEraOrLane(
            data.saoCampaign.era?.code,
            data.saoCampaign.era?.lane,
            data.saoCampaign.location?.world,
        );
        const walletKey = walletKeyForCampaign(data.saoCampaign.era, data.saoCampaign.location);
        if (data.saoCampaign.currencyUnit !== unit) {
            data.saoCampaign.currencyUnit = unit;
            migrated = true;
        }
        if (data.saoCampaign.activeWalletKey !== walletKey) {
            data.saoCampaign.activeWalletKey = walletKey;
            migrated = true;
        }

        // Migrate legacy saoCampaign.wallets map into lane-isolated sharedResources entries
        if (data.saoCampaign.wallets && typeof data.saoCampaign.wallets === "object") {
            for (const [wKey, rawBal] of Object.entries(data.saoCampaign.wallets)) {
                const qty = Math.max(0, Math.round(Number(rawBal) || 0));
                const normalizedKey = String(wKey || "").trim();
                if (!normalizedKey) continue;
                const existing = data.sharedResources.find(r =>
                    r?.saoWallet && (r.saoWalletKey === normalizedKey || r.saoLegacyWalletKey === normalizedKey || r.saoWalletKey === walletKey)
                );
                if (!existing && qty > 0) {
                    data.sharedResources.push({
                        id: makeId(),
                        name: `${unit} (${normalizedKey})`,
                        qty,
                        unit,
                        saoWallet: true,
                        saoWalletKey: walletKey,
                        saoLegacyWalletKey: normalizedKey,
                    });
                    migrated = true;
                }
            }
        }

        // Normalize legacy "you" player sheets if campaign identity already holds real name
        const knownIdentity = data.saoCampaign.identity?.name;
        if (knownIdentity && !/^(?:you|player|the player)$/i.test(knownIdentity)) {
            for (const c of data.characters) {
                if (/^(?:you|player|the player)$/i.test(String(c?.name || "").trim())) {
                    c.aliases = Array.isArray(c.aliases) ? c.aliases : [];
                    if (!c.aliases.includes(c.name)) c.aliases.push(c.name);
                    c.name = knownIdentity;
                    c.saoPlayer = true;
                    migrated = true;
                }
            }
        }

        // Upgrade legacy v73_condition / v73_combat source tags while preserving origin metadata
        for (const c of [...data.characters, ...data.enemies]) {
            if (Array.isArray(c?.statuses)) {
                for (const st of c.statuses) {
                    if (st && (st.saoSource === "v73_condition" || st.saoSource === "v73_combat")) {
                        st.saoMigratedFrom = st.saoSource;
                        st.saoSource = st.saoSource === "v73_combat" ? "sao_combat" : "sao_condition";
                        migrated = true;
                    }
                }
            }
        }
    }

    if ((Number(data.schemaVersion) || 0) < CURRENT_SCHEMA_VERSION) {
        data.schemaVersion = CURRENT_SCHEMA_VERSION;
        migrated = true;
    }

    return { data, migrated };
}
