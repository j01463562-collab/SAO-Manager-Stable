# Migration Guide — v1.76 / v1.77 (`schemaVersion: 1`) → Definitive Edition (`schemaVersion: 2`)

## Automatic In-Place Upgrade

When you open an existing SillyTavern chat created with `v1.76.x` or `v1.77.0`, `core/migrations.js` runs `migrateGameManagerData()` automatically before state renders:

1. **Schema Version**: Upgrades `data.schemaVersion` from `1` to `2` and updates `saoCampaign.version` to `"8.2.0"` while recording `saoCampaign.migratedFromVersion` (for auditability).
2. **Legacy Location / Day / Party Promotion**:
   - Copies legacy string `saoCampaign.place` → structured `saoCampaign.location` (`world`, `floorOrRegion`, `settlement`, `district`, `place`, `raw`).
   - Copies legacy string `saoCampaign.dayLine` → structured `saoCampaign.day`.
   - Copies `saoCampaign.activeParty` → `saoCampaign.party`.
3. **Wallet Normalization**:
   - Migrates legacy `saoCampaign.wallets` balances into lane-isolated entries inside `data.sharedResources` (preserving existing quantities without doubling or zeroing).
4. **Objective → Quest Board**:
   - Promotes `saoCampaign.campaignObjective` into a persistent `data.quests` entry (`status: "accepted"`, `saoKind: "campaign_objective"`).
5. **Player Identity Adoption**:
   - If `saoCampaign.identity.name` holds a real character name while a character sheet is named `"you"` / `"Player"`, renames the sheet cleanly and preserves `"you"` in `aliases` so existing HP/MP/Skill Tree progress carries over.
6. **Status Tag Upgrade**:
   - Upgrades `v73_combat` → `sao_combat` and `v73_condition` → `sao_condition`, retaining `saoMigratedFrom`.

---

## Rollback & Safety Notes

- All campaign data lives per-chat inside `chatMetadata.game_manager_sao`. Legacy `chatMetadata.game_manager` buckets copied during earlier upgrades are left untouched.
- **Recommended precaution before upgrading active long-running campaigns**: export a SillyTavern chat backup (`.jsonl`) or generate a `CAMPAIGN SAVE` snapshot from the **Campaign** or **History** tab.
- To verify a migrated chat manually, open the **Diagnostics** tab and click **Validate State Integrity**.


The 2.1.4 UI bootstrap update does not change the campaign storage schema. It changes how the interface mounts and how startup errors are surfaced. Existing v2.1.2 settings and campaign data are retained.
