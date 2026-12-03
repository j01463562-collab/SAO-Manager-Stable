// Global constants — kept in their own module to avoid circular imports.
// SAO is a dedicated manager profile. Future world-specific forks should use
// distinct extensionName + managerProfileId values (e.g. GameManagerReZero /
// "rezero") so settings and chat state never overwrite another living world.
export const managerProfileId = "sao";
export const chatStorageKey = `game_manager_${managerProfileId}`;
export const legacyChatStorageKeys = ["game_manager"];
export const extensionName = "GameManagerSAO";
export const extensionVersion = "2.1.5";
export const schemaVersion = 2;
// Resolve the installed extension directory from this module's actual URL.
// This keeps forks/renamed repositories installable without editing a stale
// hard-coded `game-manager-st` path after GitHub cloning.
export const extensionFolderPath = new URL("../", import.meta.url).href.replace(/\/$/, "");

// Character states — the single generic state slot a character can occupy
// (character.state = { mode, reason }). One registry entry per mode: adding a
// future state (petrified, captured...) means adding a row here, not touching
// every subsystem. llm_clearable: the tracker may clear it via <ko_clear>
// (rest/timeskip); otherwise only the user (edit mode) can.
export const CHARACTER_STATES = {
    dead: {
        label: "DEAD",
        status: "dead",
        icon: "fa-solid fa-skull",
        banner: "gm_death_banner",
        chip: "gm_death_chip",
        row: "gm_dead_row",
        llm_clearable: false,
    },
    ko: {
        label: "KNOCKED OUT",
        status: "knocked_out",
        icon: "fa-solid fa-face-dizzy",
        banner: "gm_ko_banner",
        chip: "gm_ko_chip",
        row: "gm_ko_row",
        llm_clearable: true,
    },
};