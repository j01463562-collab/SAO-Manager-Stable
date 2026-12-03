// In-browser SillyTavern runtime shim for standalone hosting of SAO Game Manager Definitive Edition.
// Provides eventSource, extension_settings, chat & metadata persistence via
// localStorage, macro registration/substitution, and a seeded SAO Living World v8.2.0 demo chat.

const LS_SETTINGS_KEY = "st_host_extension_settings_v1";
const LS_CHAT_KEY = "st_host_chat_v2";
const LS_META_KEY = "st_host_chat_meta_v2";
const DEMO_CHAT_ID = "sao-living-world-v82-demo";

export const event_types = {
    APP_INITIALIZED: "app_initialized",
    CHAT_CHANGED: "chat_id_changed",
    MESSAGE_SENT: "message_sent",
    USER_MESSAGE_RENDERED: "user_message_rendered",
    GENERATION_AFTER_COMMANDS: "generation_after_commands",
    MESSAGE_RECEIVED: "message_received",
    CHARACTER_MESSAGE_RENDERED: "character_message_rendered",
    GENERATION_ENDED: "generation_ended",
    SWIPED: "message_swiped",
    MESSAGE_SWIPED: "message_swiped",
    MESSAGE_SWIPE_DELETED: "message_swipe_deleted",
    MESSAGE_DELETED: "message_deleted",
    MESSAGE_UPDATED: "message_updated",
    MESSAGE_EDITED: "message_edited",
    MORE_MESSAGES_LOADED: "more_messages_loaded",
    WORLDINFO_ENTRIES_LOADED: "worldinfo_entries_loaded",
    CONNECTION_PROFILE_LOADED: "connection_profile_loaded",
};

export const system_message_types = {
    NARRATOR: "narrator",
    GENERIC: "generic",
};

export let online_status = "online";

class AsyncEventEmitter {
    constructor() {
        this._listeners = new Map();
    }
    on(event, fn) {
        if (!event || typeof fn !== "function") return this;
        if (!this._listeners.has(event)) this._listeners.set(event, new Set());
        this._listeners.get(event).add(fn);
        return this;
    }
    once(event, fn) {
        if (!event || typeof fn !== "function") return this;
        const wrapper = async (...args) => {
            this.off(event, wrapper);
            return fn(...args);
        };
        return this.on(event, wrapper);
    }
    off(event, fn) {
        this._listeners.get(event)?.delete(fn);
        return this;
    }
    removeListener(event, fn) {
        return this.off(event, fn);
    }
    async emit(event, ...args) {
        const set = this._listeners.get(event);
        if (!set || !set.size) return;
        for (const fn of [...set]) {
            await fn(...args);
        }
    }
}

export const eventSource = new AsyncEventEmitter();

const registeredMacros = new Map();
export const macros = {
    category: { MISC: "misc" },
    registry: {
        registerMacro(key, def) {
            registeredMacros.set(String(key), def);
        },
        get(key) {
            return registeredMacros.get(String(key));
        },
    },
};

function readStorage(key, fallback) {
    try {
        const raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : fallback;
    } catch {
        return fallback;
    }
}

function writeStorage(key, val) {
    try {
        localStorage.setItem(key, JSON.stringify(val));
    } catch {
        // ignore storage quota errors
    }
}

export const extension_settings = readStorage(LS_SETTINGS_KEY, {});
if (!extension_settings.disabledExtensions) extension_settings.disabledExtensions = [];

let saveSettingsTimer = null;
export function saveSettingsDebounced() {
    clearTimeout(saveSettingsTimer);
    saveSettingsTimer = setTimeout(() => {
        writeStorage(LS_SETTINGS_KEY, extension_settings);
    }, 120);
}

const DEMO_CHARACTER = {
    name: "Sword Art Online RPG - The Living World",
    avatar: "default",
    data: {
        character_version: "8.2.0",
        name: "Sword Art Online RPG - The Living World",
    },
    description: "SAO LIVING WORLD v8.2.0 — Multi-era Sword Art Online RPG simulation across Aincrad, ALO, GGO, Alicization, and Unital Ring.",
    personality: "Cardinal System Arbiter & Living World Simulation",
    scenario: "Floor 74 Labyrinth — Clearing Group Vanguard",
    post_history_instructions: "SAO QUICK BATTLE INTEGRATION CONTRACT (v8.2.0 — Game Manager 1.77)",
    creator_notes: "SAO Living World v8.2.0 integration card",
};

function makeInitialDemoChat() {
    return [
        {
            name: "Cardinal System",
            is_user: false,
            is_system: false,
            send_date: "19:44",
            mes: [
                "Azure torchlight flickers across the obsidian floor of the 74th-Floor Labyrinth Ante-Chamber. Ahead, twin Ruin Kobold Sentinels guard the seal beside a looming shadow.",
                "",
                "### WORLD STATE ###",
                "Day 714 · 2024-10-17 · 19:44 AST",
                "◆ Aincrad → Floor 74 → Clearing Camp → Boss Ante-Chamber",
                "Era: SAO-AIN-03 · Lane MAIN · canon baseline",
                "Campaign Objective: Clear the Floor 74 Boss Room without vanguard casualties",
                "Modes: Standard · Co-Pilot · Standard · Standard · Linked",
                "Scene Cast: Asuna · Klein · Argo",
                "Mirror: Canon Baseline",
                "Source: Aincrad Volume 1 | Arc: Floor 74",
                "Identity: Kirito · Lv 14 · XP 480/750 · SP 6 | Solo Beater · Kit: Elucidator (Pow 18) + Blackwyrm Coat",
                "Loadout: Sonic Leap ✓ (Pow 16 · MP 2 · CD 2) · Rage Spike ✓ (Pow 12 · MP 0 · CD 1)",
                "Condition: HP 320/360 · MP 34/36 · —",
                "Resources: ¤ 3,420 col · Healing Potion ×3 · Teleport Crystal ×1",
                "Party: Asuna (Lambent Light · Vanguard) · Klein (Katana · Flanker)",
                "Threads — Current Scene: Holding the ante-chamber before triggering The Gleam Eyes | Open: Scout Floor 74 Boss Door · Deliver Argo's Labyrinth Map",
                "Pair interaction: Kirito · Asuna",
                "Tracks: Linked",
                "◆ Divergence: Canon baseline held at 74F entrance.",
                "***",
                "",
                "### ⚔ COMBAT · R1 ###",
                "Foes: Ruin Kobold Sentinel ×2 (shared · Lv 13 · HP 180/180 · Armor 1 · DMG 16-22) · Floor 74 Watcher (Lv 14 · HP 260/260)",
                "Party: Kirito HP ■■■■ 320/360 MP 34/36 · Asuna HP ■■■■ 290/300 MP 28/30 · Klein HP ■■■□ 240/280 MP 18/20",
                "Turn order: Asuna → Kirito → Ruin Kobold Sentinel → Klein",
                "Skills: Kirito — Sonic Leap ✓ · Rage Spike ✓",
                "Status: —",
                "***",
                "",
                "🌳 SKILL TREE · Kirito · Lv 14 · SP 6",
                "SWORD [S11] Sword Mastery ●●○ → [S21] Sonic Leap ●○○ → [S31] Vorpal Strike ✗ → [S41] Nova Ascension ✗",
                "[S12] Rage Spike ●○○ → [S22] Savage Fulcrum ✗ → [S32] Avalanche ✗ → [S42] Starburst Stream ✗",
                "MAGIC [M11] Mana Well ○○○ → [M21] Flame Arrow ✗ → [M31] Burst Element ✗ → [M41] Luminous Lance ✗",
                "[M12] Aqua Bind ○○○ → [M22] Ice Arrow ✗ → [M32] Moonlight Mirror ✗ → [M42] Rain of Arrows ✗",
            ].join("\n"),
            swipe_id: 0,
            swipes: [],
            extra: {},
        },
    ];
}

let chat = readStorage(LS_CHAT_KEY, null);
if (!Array.isArray(chat) || !chat.length) {
    chat = makeInitialDemoChat();
    writeStorage(LS_CHAT_KEY, chat);
}

let chatMetadata = readStorage(LS_META_KEY, {});
if (!chatMetadata || typeof chatMetadata !== "object" || Array.isArray(chatMetadata)) {
    chatMetadata = {};
}

let saveMetaTimer = null;
function persistChat() {
    writeStorage(LS_CHAT_KEY, chat);
}
async function persistMetadata() {
    writeStorage(LS_META_KEY, chatMetadata);
}
function persistMetadataDebounced() {
    clearTimeout(saveMetaTimer);
    saveMetaTimer = setTimeout(() => {
        writeStorage(LS_META_KEY, chatMetadata);
    }, 100);
}

const stContext = {
    name1: "Kirito",
    name2: "Cardinal System",
    characterId: 0,
    characters: [DEMO_CHARACTER],
    get chat() {
        return chat;
    },
    set chat(next) {
        chat = Array.isArray(next) ? next : [];
    },
    get chatMetadata() {
        return chatMetadata;
    },
    set chatMetadata(next) {
        chatMetadata = next && typeof next === "object" ? next : {};
    },
    extensionSettings: extension_settings,
    powerUserSettings: { personas: {}, persona_descriptions: {} },
    eventSource,
    event_types,
    eventTypes: event_types,
    getCurrentChatId: () => DEMO_CHAT_ID,
    saveChat: () => persistChat(),
    saveMetadata: () => persistMetadata(),
    saveMetadataDebounced: () => persistMetadataDebounced(),
    addOneMessage(message) {
        let idx = chat.indexOf(message);
        if (idx === -1) {
            chat.push(message);
            idx = chat.length - 1;
        }
        if (typeof window !== "undefined" && typeof window.__stRenderMessage === "function") {
            window.__stRenderMessage(message, idx);
        }
        persistChat();
    },
    resetDemoChat() {
        chat = makeInitialDemoChat();
        chatMetadata = {};
        persistChat();
        writeStorage(LS_META_KEY, chatMetadata);
    },
};

export function getContext() {
    return stContext;
}

export function substituteParams(text, opts = {}) {
    let out = String(text ?? "");
    const charName = opts.name2Override ?? stContext.characters?.[stContext.characterId]?.name ?? stContext.name2 ?? "Narrator";
    const userName = opts.name1Override ?? stContext.name1 ?? "Player";
    const now = new Date();
    out = out.replace(/\{\{user\}\}/gi, userName);
    out = out.replace(/\{\{char\}\}/gi, charName);
    out = out.replace(/\{\{time\}\}/gi, now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));
    out = out.replace(/\{\{date\}\}/gi, now.toLocaleDateString());
    for (const [key, def] of registeredMacros.entries()) {
        const token = `{{${key}}}`;
        if (out.includes(token)) {
            const val = typeof def?.handler === "function" ? String(def.handler() ?? "") : "";
            out = out.split(token).join(val);
        }
    }
    return out;
}

export async function generateRaw() {
    throw new Error("No LLM backend connected in standalone host mode.");
}

export async function saveChatConditional() {
    persistChat();
}

export function getThumbnailUrl(type, file, bust = false) {
    return `/thumbnail?type=${encodeURIComponent(type || "avatar")}&file=${encodeURIComponent(file || "")}${bust ? `&t=${Date.now()}` : ""}`;
}

export function getRequestHeaders() {
    return { "Content-Type": "application/json" };
}

export const runtime = {
    getContext,
    substituteParams,
    eventSource,
    event_types,
    macros,
};
