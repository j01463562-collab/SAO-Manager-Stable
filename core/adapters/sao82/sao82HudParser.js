// Authoritative parser for Sword Art Online RPG — The Living World v8.2.0
// (with full backward compatibility for v7.3 HUD blocks).
// Pure JS module — zero SillyTavern or browser DOM dependencies.

import { SAO_NODES, findSaoNodeByName } from "../../saoSkillCatalog.js";

const WORLD_HEAD_RE = /^(?:###\s*)?WORLD STATE(?:\s*###)?$/i;
const COMBAT_HEAD_RE = /^(?:###\s*)?⚔\s*COMBAT(?:\s*·\s*R(\d+))?(?:\s*###)?$|^###\s*(?:⚔\s*)?COMBAT(?:\s*·\s*R(\d+))?(?:\s*###)?$/i;
const TREE_HEAD_RE = /^🌳\s*SKILL TREE\b/i;
const SAVE_HEAD_RE = /^CAMPAIGN SAVE\b/i;

function decodeBasicHtmlEntities(text) {
    return String(text || "")
        .replace(/&nbsp;/gi, " ")
        .replace(/&amp;/gi, "&")
        .replace(/&lt;/gi, "<")
        .replace(/&gt;/gi, ">")
        .replace(/&quot;/gi, '"')
        .replace(/&#39;/gi, "'");
}

/**
 * Strips Regex-script / markdown formatting around HUD blocks into plain
 * single-line records so regex-transformed HTML and raw markdown parse identically.
 */
export function normalizeSaoHudText(rawText) {
    let text = String(rawText || "");
    if (!text) return "";

    text = decodeBasicHtmlEntities(text);
    // Normalize HTML block containers into line breaks before stripping tags.
    text = text
        .replace(/<br\s*\/?>/gi, "\n")
        .replace(/<\/(?:div|p|li|tr|h[1-6]|summary|details|section|article|blockquote|pre)>/gi, "\n")
        .replace(/<(?:div|p|li|tr|h[1-6]|summary|details|section|article|blockquote|pre)\b[^>]*>/gi, "\n");
    // Strip remaining inline spans/tags without splitting mid-line tokens.
    text = text.replace(/<[^>]+>/g, "");
    // Strip surrounding markdown code fences and emphasis markers inside HUD syntax.
    text = text.replace(/```[a-z]*\r?\n([\s\S]*?)```/gi, "$1");
    text = text.replace(/\*\*([^*\n]+)\*\*/g, "$1").replace(/__([^_\n]+)__/g, "$1");
    return text.replace(/\r\n?/g, "\n");
}

function splitTopLevel(text, sepRegex) {
    const out = [];
    let cur = "";
    let depthParen = 0;
    let depthBracket = 0;
    const src = String(text || "");

    for (let i = 0; i < src.length; i++) {
        const ch = src[i];
        if (ch === "(") depthParen++;
        else if (ch === ")") depthParen = Math.max(0, depthParen - 1);
        else if (ch === "[") depthBracket++;
        else if (ch === "]") depthBracket = Math.max(0, depthBracket - 1);

        if (depthParen === 0 && depthBracket === 0) {
            const rest = src.slice(i);
            const m = rest.match(sepRegex);
            if (m && m.index === 0) {
                if (cur.trim()) out.push(cur.trim());
                cur = "";
                i += m[0].length - 1;
                continue;
            }
        }
        cur += ch;
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
}

const splitTopMidDots = (text) => splitTopLevel(text, /\s*·\s*/);
const splitTopEmDashes = (text) => splitTopLevel(text, /\s*—\s*/);

function cleanDashPlaceholder(val) {
    const s = String(val || "").trim();
    if (!s) return "";
    if (/^[—–-]{1,4}(?:\s+[—–-]{1,4})*$/i.test(s) || /^none$/i.test(s) || /^n\/a$/i.test(s)) return "";
    return s;
}

function parseHpFraction(str) {
    const m = String(str || "").match(/(\d+(?:,\d+)*)\s*\/\s*(\d+(?:,\d+)*)/);
    if (!m) return null;
    return {
        value: Number(m[1].replace(/,/g, "")),
        max: Number(m[2].replace(/,/g, "")),
    };
}

function stripBarGlyphs(str) {
    return String(str || "").replace(/[■□▮▯█░▒▓]+/g, "").trim();
}

function parseDayLine(line) {
    // Examples:
    // Day 46 · 7 Dec 2022 | 09:40 AST
    // Day 1 · 6 Nov 2022 | 13:05 AST | UW: Day 12 · 04:00 HEC (1000:1)
    // Day 412 · 08:15 · Lindarth Forge Quarter
    const mDay = line.match(/^Day\s+(\d+)\s*·\s*(.+)$/i);
    if (!mDay) return null;
    const day = Number(mDay[1]);
    const raw = line.trim();
    const pipeParts = mDay[2].split("|").map(s => s.trim()).filter(Boolean);

    let date = "";
    let time = "";
    let clock = "";
    let extraPlace = "";
    let uw = "";

    for (const part of pipeParts) {
        if (/^UW\s*:/i.test(part)) {
            uw = part.replace(/^UW\s*:\s*/i, "").trim();
            continue;
        }
        const mClock = part.match(/^(\d{1,2}:\d{2})(?:\s+([A-Z]{2,5}))?(?:\s*·\s*(.+))?$/i);
        if (mClock) {
            time = mClock[1];
            clock = (mClock[2] || "").toUpperCase();
            if (mClock[3]) extraPlace = mClock[3].trim();
            continue;
        }
        const mSub = splitTopMidDots(part);
        for (const seg of mSub) {
            if (/^UW\s*:/i.test(seg)) {
                uw = seg.replace(/^UW\s*:\s*/i, "").trim();
                continue;
            }
            const tm = seg.match(/^(\d{1,2}:\d{2})(?:\s+([A-Z]{2,5}))?$/i);
            if (tm && !time) {
                time = tm[1];
                clock = (tm[2] || "").toUpperCase();
            } else if (!date && /\d{4}|\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b/i.test(seg)) {
                date = seg;
            } else if (!date && pipeParts.length >= 2) {
                date = seg;
            } else {
                extraPlace = extraPlace ? `${extraPlace} · ${seg}` : seg;
            }
        }
    }

    return { day, date, time, clock, uw, extraPlace, raw };
}

function parseLocationLine(line) {
    const raw = line.replace(/^◆\s*/, "").trim();
    const inTransitMatch = raw.match(/\[In Transit:\s*([^\]]+)\]/i);
    const cleaned = raw.replace(/\[In Transit:[^\]]+\]/i, "").replace(/→\s*$/, "").trim();
    const parts = cleaned.split(/\s*(?:→|->|➜)\s*/).map(s => s.trim()).filter(Boolean);
    return {
        raw,
        parts,
        world: parts[0] || "",
        floorOrRegion: parts[1] || "",
        settlement: parts[2] || "",
        district: parts[3] || "",
        place: parts.slice(4).join(" → ") || "",
        inTransit: inTransitMatch ? inTransitMatch[1].trim() : "",
    };
}

function parseEraLine(line) {
    const body = line.replace(/^Era:\s*/i, "").trim();
    const segments = splitTopEmDashes(body);
    let code = "";
    let lane = "";
    let branch = "";
    let phase = "";

    for (const seg of segments) {
        if (/^Lane:\s*/i.test(seg)) lane = seg.replace(/^Lane:\s*/i, "").trim().toUpperCase();
        else if (/^Branch:\s*/i.test(seg)) branch = seg.replace(/^Branch:\s*/i, "").trim();
        else if (/^Phase:\s*/i.test(seg)) phase = seg.replace(/^Phase:\s*/i, "").trim();
        else if (!code) {
            const dots = splitTopMidDots(seg);
            code = dots[0] || seg;
            if (dots.length > 1 && !phase) phase = dots.slice(1).join(" · ");
        }
    }
    return { code, lane, branch, phase, raw: body };
}

function parseLoadoutToken(token) {
    const raw = String(token || "").trim();
    if (!raw) return null;

    let meta = "";
    let head = raw;
    const metaMatch = raw.match(/\(([^)]+)\)\s*$/);
    if (metaMatch) {
        meta = metaMatch[1].trim();
        head = raw.slice(0, metaMatch.index).trim();
    }

    let ready = true;
    let cooldownLeft = 0;
    let name = head;

    const cdMatch = head.match(/^(.*?)\s*⏳\s*(\d+)\s*$/);
    if (cdMatch) {
        name = cdMatch[1].trim();
        cooldownLeft = Number(cdMatch[2]);
        ready = cooldownLeft <= 0;
    } else {
        name = head.replace(/\s*[✓✔]\s*$/, "").trim();
        ready = true;
        cooldownLeft = 0;
    }

    let pow = null;
    let mpCost = null;
    let cooldown = null;
    let effect = "";
    if (meta) {
        for (const piece of splitTopMidDots(meta)) {
            const pm = piece.match(/^Pow\s+(\d+)/i);
            const mm = piece.match(/^MP\s+(\d+)/i);
            const cm = piece.match(/^CD\s+(\d+)/i);
            if (pm) pow = Number(pm[1]);
            else if (mm) mpCost = Number(mm[1]);
            else if (cm) cooldown = Number(cm[1]);
            else effect = effect ? `${effect} · ${piece}` : piece;
        }
    }

    const cleanName = name.trim();
    const isStandardAction = /^(?:Strike|Guard)$/i.test(cleanName);
    const isConsumable = /potion|crystal|antidote|elixir/i.test(cleanName) || /%\s*HP/i.test(meta);
    const kind = isStandardAction ? "standard" : isConsumable ? "item" : "skill";

    return {
        name: cleanName,
        kind,
        ready,
        cooldownLeft,
        pow,
        mpCost,
        cooldown,
        effect,
        meta,
        raw,
    };
}

function parseSkillsLine(line) {
    const body = line.replace(/^(?:Loadout|Skills):\s*/i, "").trim();
    if (!cleanDashPlaceholder(body)) return [];

    const out = [];
    // A Skills line in combat may contain multiple owners separated by `—` or `|`
    // e.g. "Kirito — Sonic Leap ⏳2 · Rage Spike ✓" or "Loadout: Sonic Leap ✓ · Guard ✓"
    const dashParts = splitTopEmDashes(body);
    if (dashParts.length >= 2 && !/[✓✔⏳]/.test(dashParts[0])) {
        const owner = dashParts[0].trim();
        const rest = dashParts.slice(1).join(" — ");
        for (const tok of splitTopMidDots(rest)) {
            const parsed = parseLoadoutToken(tok);
            if (parsed) out.push({ owner, ...parsed });
        }
        return out;
    }

    for (const tok of splitTopMidDots(body)) {
        const parsed = parseLoadoutToken(tok);
        if (parsed) out.push({ owner: null, ...parsed });
    }
    return out;
}

function parseIdentityLine(line) {
    const body = line.replace(/^Identity:\s*/i, "").trim();
    let mainPart = body;
    let kitRaw = "";
    const kitIdx = body.search(/(?:^|\s*[—|·]\s*)Kit:\s*/i);
    if (kitIdx !== -1) {
        mainPart = body.slice(0, kitIdx).replace(/[—|·\s]+$/, "").trim();
        kitRaw = body.slice(kitIdx).replace(/^[\s—|·]*Kit:\s*/i, "").trim();
    }

    const segments = splitTopLevel(mainPart, /\s*(?:\||·|—)\s*/);
    let name = "";
    let level = null;
    let exp = null;
    let expNext = null;
    let sp = null;
    let role = "";

    for (const seg of segments) {
        const s = seg.trim();
        if (!s) continue;
        if (/\bLv\s+\d+/i.test(s) || /\bXP\s+\d+/i.test(s) || /\bSP\s+\d+/i.test(s)) {
            const lvM = s.match(/\bLv\s+(\d+)/i);
            const xpM = s.match(/\bXP\s+(\d+)\s*\/\s*(\d+)/i);
            const spM = s.match(/\bSP\s+(\d+)/i);
            if (lvM) level = Number(lvM[1]);
            if (xpM) { exp = Number(xpM[1]); expNext = Number(xpM[2]); }
            if (spM) sp = Number(spM[1]);
        } else if (!name) {
            name = s;
        } else {
            const cleanedRole = cleanDashPlaceholder(s);
            if (cleanedRole) role = role ? `${role} | ${cleanedRole}` : cleanedRole;
        }
    }

    const kitDots = kitRaw ? splitTopLevel(kitRaw, /\s*(?:·|\+)\s*/) : [];
    const weaponToken = kitDots[0] || "";
    const weaponPowMatch = weaponToken.match(/\(Pow\s*(\d+)\)/i);
    const weaponPow = weaponPowMatch ? Number(weaponPowMatch[1]) : null;
    const weapon = weaponToken.replace(/\s*\(Pow\s*\d+\)\s*/i, "").trim();
    const gear = kitDots.slice(1).filter(Boolean);

    return {
        name,
        level,
        exp,
        expNext,
        sp,
        role: cleanDashPlaceholder(role),
        weapon: cleanDashPlaceholder(weapon),
        weaponPow,
        gear,
        kitRaw,
        raw: body,
    };
}

function parseResourcesBody(resSideRaw) {
    const resSide = String(resSideRaw || "").replace(/^Resources:\s*/i, "").trim();
    let currency = null;
    const items = [];
    const potions = [];
    let partyCount = null;
    let partyMax = null;

    if (resSide) {
        for (const seg of splitTopMidDots(resSide)) {
            const curM = seg.match(/^[¤¥$]\s*([\d,]+)/) || seg.match(/([\d,]+)\s*(?:col|Yuril|credits|shia|mon|yen)\b/i);
            if (curM) {
                currency = Number(curM[1].replace(/,/g, ""));
                continue;
            }
            const partyM = seg.match(/^party\s+(\d+)\s*\/\s*(\d+)/i);
            if (partyM) {
                partyCount = Number(partyM[1]);
                partyMax = Number(partyM[2]);
                continue;
            }
            const qtyM = seg.match(/^(.+?)\s*[×xX]\s*(\d+)\s*$/);
            if (qtyM) {
                const entry = { name: qtyM[1].trim(), qty: Number(qtyM[2]) };
                items.push(entry);
                if (/potion/i.test(entry.name)) potions.push(entry);
                continue;
            }
            const cleanedItem = cleanDashPlaceholder(seg);
            if (cleanedItem) {
                const entry = { name: cleanedItem, qty: 1 };
                items.push(entry);
                if (/potion/i.test(entry.name)) potions.push(entry);
            }
        }
    }

    return { currency, items, potions, partyCount, partyMax };
}

function parseConditionLine(line) {
    const body = line.replace(/^Condition:\s*/i, "").trim();
    const [condSide, resSideRaw] = splitTopEmDashes(body);
    const condDots = splitTopMidDots(condSide || "");

    let hp = null, hpMax = null, mp = null, mpMax = null;
    const tags = [];

    for (const part of condDots) {
        const hpM = part.match(/^HP\s+(\d+(?:,\d+)*)\s*\/\s*(\d+(?:,\d+)*)/i);
        const mpM = part.match(/^MP\s+(\d+(?:,\d+)*)\s*\/\s*(\d+(?:,\d+)*)/i);
        if (hpM) {
            hp = Number(hpM[1].replace(/,/g, ""));
            hpMax = Number(hpM[2].replace(/,/g, ""));
        } else if (mpM) {
            mp = Number(mpM[1].replace(/,/g, ""));
            mpMax = Number(mpM[2].replace(/,/g, ""));
        } else {
            const cleaned = cleanDashPlaceholder(part);
            if (cleaned) {
                for (const piece of cleaned.split(/\s*,\s*/).map(s => cleanDashPlaceholder(s)).filter(Boolean)) {
                    tags.push(piece);
                }
            }
        }
    }

    const resParsed = parseResourcesBody(resSideRaw);

    return {
        hp,
        hpMax,
        mp,
        mpMax,
        tags,
        conditionText: tags.join(", "),
        currency: resParsed.currency,
        items: resParsed.items,
        potions: resParsed.potions,
        partyCount: resParsed.partyCount,
        partyMax: resParsed.partyMax,
        raw: body,
    };
}

function parsePartyWorldLine(line) {
    const body = line.replace(/^Party:\s*/i, "").trim();
    if (!cleanDashPlaceholder(body)) return [];
    const members = [];
    for (const seg of splitTopMidDots(body)) {
        const m = seg.match(/^(.+?)\s*\(([^)]+)\)\s*$/);
        if (m) {
            const name = m[1].trim();
            const sub = splitTopMidDots(m[2]);
            const weapon = cleanDashPlaceholder(sub[0] || "");
            const role = cleanDashPlaceholder(sub[1] || "");
            members.push({ name, weapon, role });
        } else {
            const name = cleanDashPlaceholder(seg);
            if (name) members.push({ name, weapon: "", role: "" });
        }
    }
    return members;
}

function parseModesText(text) {
    return splitTopMidDots(text)
        .map(s => cleanDashPlaceholder(s))
        .filter(Boolean);
}

function parseCombatFoesLine(line) {
    const body = line.replace(/^Foes:\s*/i, "").trim();
    if (!cleanDashPlaceholder(body)) return [];
    const foes = [];
    for (const seg of splitTopMidDots(body)) {
        // Examples:
        // Kobold Sentinel A (Lv 8 · HP ▮▮▮▮▯▯ 44/90)
        // Ruin Kobold Sentinels ×2 (Lv 2 · HP ▮▮▮▮▮▮▮▯▯▯ 50/60 — shared)
        // Dire Wolf (HP 30/70)
        const m = seg.match(/^(.+?)\s*\(([^)]+)\)\s*$/);
        let name = seg.trim();
        let inner = "";
        if (m) {
            name = m[1].trim();
            inner = m[2].trim();
        }
        // v2.2.0: a "Name ×N" foes entry is EXPANDED into N separate,
        // individually targetable foes ("Name A", "Name B", ...) with the
        // same stats. Never merged into one sheet — the user picks targets.
        const countMatch = name.match(/[×x](\d+)\s*$/i);
        const count = countMatch ? Number(countMatch[1]) : 1;
        const baseName = name.replace(/[×x]\d+\s*$/i, "").trim() || name;

        let level = null;
        let hp = null;
        let hpMax = null;
        let armor = null;

        const cleanInner = stripBarGlyphs(inner);
        const lvM = cleanInner.match(/\bLv\s+(\d+)/i);
        if (lvM) level = Number(lvM[1]);
        const armorM = cleanInner.match(/\b(?:Armor|Def)\s+(\d+)/i);
        if (armorM) armor = Number(armorM[1]);
        const frac = parseHpFraction(cleanInner);
        if (frac) {
            hp = frac.value;
            hpMax = frac.max;
        }

        const foeObj = { name: baseName, level, hp, hpMax };
        if (armor != null) foeObj.armor = armor;
        if (count > 1) {
            for (let i = 0; i < count; i++) {
                foes.push({ ...foeObj, name: `${baseName} ${letterSuffix(i)}` });
            }
        } else {
            foes.push(foeObj);
        }
    }
    return foes;
}

// A, B, ... Z, AA, AB ... so ×3+ groups still get unique names.
function letterSuffix(i) {
    let n = i, out = "";
    do { out = String.fromCharCode(65 + (n % 26)) + out; n = Math.floor(n / 26) - 1; } while (n >= 0);
    return out;
}

function parseCombatPartyLine(line) {
    const body = line.replace(/^Party:\s*/i, "").trim();
    if (!cleanDashPlaceholder(body)) return [];
    const party = [];
    for (const seg of splitTopMidDots(body)) {
        const cleaned = stripBarGlyphs(seg);
        const hpM = cleaned.match(/^(.+?)\s+HP\s+(\d+(?:,\d+)*)\s*\/\s*(\d+(?:,\d+)*)(?:\s+MP\s+(\d+(?:,\d+)*)\s*\/\s*(\d+(?:,\d+)*))?/i);
        if (hpM) {
            party.push({
                name: hpM[1].trim(),
                hp: Number(hpM[2].replace(/,/g, "")),
                hpMax: Number(hpM[3].replace(/,/g, "")),
                mp: hpM[4] != null ? Number(hpM[4].replace(/,/g, "")) : null,
                mpMax: hpM[5] != null ? Number(hpM[5].replace(/,/g, "")) : null,
            });
        }
    }
    return party;
}

function parseCombatStatusesLine(line) {
    const body = line.replace(/^Status:\s*/i, "").trim();
    if (!cleanDashPlaceholder(body)) return [];
    const statuses = [];
    for (const seg of splitTopMidDots(body)) {
        const cleaned = cleanDashPlaceholder(seg);
        if (!cleaned) continue;
        // e.g. "Kirito — Focused (2t)", "Kiro Slow (2)", or "Kirito Blind"
        const dashParts = splitTopEmDashes(cleaned);
        if (dashParts.length >= 2) {
            const owner = dashParts[0].trim();
            const statusText = dashParts.slice(1).join(" — ").trim();
            const m = statusText.match(/^([A-Za-z][A-Za-z\s'-]*?)(?:\s*\((\d+)t?\))?\s*$/i);
            if (owner && m) {
                statuses.push({
                    owner,
                    name: m[1].trim(),
                    duration: m[2] != null ? Number(m[2]) : null,
                });
            }
            continue;
        }
        const m = cleaned.match(/^(\S+(?:\s+\S+?)?)\s+([A-Za-z][A-Za-z\s'-]*?)(?:\s*\((\d+)t?\))?\s*$/i);
        if (m) {
            statuses.push({
                owner: m[1].trim(),
                name: m[2].trim(),
                duration: m[3] != null ? Number(m[3]) : null,
            });
        }
    }
    return statuses;
}

function extractBlock(lines, headRegex) {
    const startIdx = lines.findIndex(l => headRegex.test(l.trim()));
    if (startIdx === -1) return null;
    const content = [];
    for (let i = startIdx + 1; i < lines.length; i++) {
        const trimmed = lines[i].trim();
        if (/^\*{3,}$/.test(trimmed)) break;
        if (i > startIdx + 1 && (WORLD_HEAD_RE.test(trimmed) || COMBAT_HEAD_RE.test(trimmed))) break;
        content.push(lines[i]);
    }
    return { headerLine: lines[startIdx].trim(), lines: content };
}

function parseWorldBlock(block) {
    const world = {
        day: null,
        location: null,
        era: null,
        campaignObjective: "",
        modes: [],
        sceneCast: [],
        mirror: "",
        source: "",
        arc: "",
        identity: null,
        loadout: [],
        condition: null,
        party: [],
        currentScene: "",
        openThreads: [],
        pairInteraction: [],
        tracks: "",
        divergence: "",
    };

    for (const rawLine of block.lines) {
        const line = rawLine.trim();
        if (!line) continue;

        if (/^Day\s+\d+\s*·/i.test(line)) {
            world.day = parseDayLine(line);
        } else if (line.startsWith("◆ Divergence:") || line.startsWith("◆ Divergence ")) {
            world.divergence = line.replace(/^◆\s*Divergence:\s*/i, "").trim();
        } else if (line.startsWith("◆")) {
            world.location = parseLocationLine(line);
        } else if (/^Era:/i.test(line)) {
            world.era = parseEraLine(line);
        } else if (/^Campaign Objective:/i.test(line)) {
            const body = line.replace(/^Campaign Objective:\s*/i, "").trim();
            const pipeParts = splitTopLevel(body, /\s*\|\s*/);
            world.campaignObjective = pipeParts[0] || "";
            for (const p of pipeParts.slice(1)) {
                if (/^Modes:/i.test(p)) {
                    world.modes = parseModesText(p.replace(/^Modes:\s*/i, ""));
                }
            }
        } else if (/^Modes:/i.test(line)) {
            world.modes = parseModesText(line.replace(/^Modes:\s*/i, ""));
        } else if (/^Scene Cast:/i.test(line)) {
            const body = cleanDashPlaceholder(line.replace(/^Scene Cast:\s*/i, ""));
            if (body) world.sceneCast = splitTopMidDots(body);
        } else if (/^Mirror:/i.test(line)) {
            world.mirror = cleanDashPlaceholder(line.replace(/^Mirror:\s*/i, ""));
        } else if (/^Source:/i.test(line)) {
            const body = line.replace(/^Source:\s*/i, "").trim();
            world.source = body;
            const arcM = body.match(/\bArc:\s*([A-Z0-9-]+)/i);
            if (arcM) world.arc = arcM[1];
        } else if (/^Identity:/i.test(line)) {
            world.identity = parseIdentityLine(line);
        } else if (/^Loadout:/i.test(line)) {
            world.loadout = parseSkillsLine(line);
        } else if (/^Condition:/i.test(line)) {
            const parsedCond = parseConditionLine(line);
            if (world.condition) {
                world.condition = {
                    ...world.condition,
                    ...parsedCond,
                    currency: parsedCond.currency ?? world.condition.currency,
                    items: parsedCond.items.length ? parsedCond.items : world.condition.items,
                    potions: parsedCond.potions.length ? parsedCond.potions : world.condition.potions,
                    partyCount: parsedCond.partyCount ?? world.condition.partyCount,
                    partyMax: parsedCond.partyMax ?? world.condition.partyMax,
                };
            } else {
                world.condition = parsedCond;
            }
        } else if (/^Resources:/i.test(line)) {
            const resParsed = parseResourcesBody(line);
            if (!world.condition) {
                world.condition = {
                    hp: null, hpMax: null, mp: null, mpMax: null,
                    tags: [], conditionText: "",
                    currency: resParsed.currency,
                    items: resParsed.items,
                    potions: resParsed.potions,
                    partyCount: resParsed.partyCount,
                    partyMax: resParsed.partyMax,
                    raw: line,
                };
            } else {
                if (resParsed.currency != null) world.condition.currency = resParsed.currency;
                if (resParsed.items.length) world.condition.items = resParsed.items;
                if (resParsed.potions.length) world.condition.potions = resParsed.potions;
                if (resParsed.partyCount != null) world.condition.partyCount = resParsed.partyCount;
                if (resParsed.partyMax != null) world.condition.partyMax = resParsed.partyMax;
            }
        } else if (/^Party:/i.test(line)) {
            world.party = parsePartyWorldLine(line);
        } else if (/^Threads\s*[—-]\s*Current Scene:/i.test(line)) {
            const body = line.replace(/^Threads\s*[—-]\s*Current Scene:\s*/i, "").trim();
            const pipeParts = splitTopLevel(body, /\s*\|\s*/);
            world.currentScene = cleanDashPlaceholder(pipeParts[0] || "");
            for (const p of pipeParts.slice(1)) {
                if (/^Open:/i.test(p)) {
                    const openBody = cleanDashPlaceholder(p.replace(/^Open:\s*/i, ""));
                    if (openBody) world.openThreads = splitTopMidDots(openBody);
                }
            }
        } else if (/^Threads\s*[—-]\s*Open:/i.test(line)) {
            const body = cleanDashPlaceholder(line.replace(/^Threads\s*[—-]\s*Open:\s*/i, ""));
            world.openThreads = body ? splitTopMidDots(body) : [];
        } else if (/^Pair interaction:/i.test(line)) {
            const body = cleanDashPlaceholder(line.replace(/^Pair interaction:\s*/i, ""));
            world.pairInteraction = body ? splitTopLevel(body, /\s*(?:\/|·)\s*/) : [];
        } else if (/^Tracks\s*(?::|[—-])/i.test(line)) {
            world.tracks = line.replace(/^Tracks\s*(?::|[—-])\s*/i, "").trim();
        }
    }

    return world;
}

function parseCombatBlock(block) {
    const headM = block.headerLine.match(COMBAT_HEAD_RE);
    const roundCapture = headM?.[1] || headM?.[2];
    const combat = {
        round: roundCapture ? Number(roundCapture) : 1,
        foes: [],
        party: [],
        turnOrder: "",
        turnSequence: [],
        skills: [],
        statuses: [],
        log: "",
        commands: "",
    };

    for (const rawLine of block.lines) {
        const line = rawLine.trim();
        if (!line) continue;

        if (/^Foes:/i.test(line)) {
            combat.foes = parseCombatFoesLine(line);
        } else if (/^Party:/i.test(line)) {
            combat.party = parseCombatPartyLine(line);
        } else if (/^Turn order:/i.test(line)) {
            const body = line.replace(/^Turn order:\s*/i, "").trim();
            combat.turnOrder = body;
            combat.turnSequence = body.split(/\s*(?:→|->|➜)\s*/).map(s => s.trim()).filter(Boolean);
        } else if (/^Skills:/i.test(line)) {
            combat.skills = parseSkillsLine(line);
        } else if (/^Status:/i.test(line)) {
            combat.statuses = parseCombatStatusesLine(line);
        } else if (/^Log\s*[—-]/i.test(line)) {
            combat.log = line.replace(/^Log\s*[—-]\s*/i, "").trim();
            if (!roundCapture) {
                const rLogM = combat.log.match(/^R(\d+)\s*:/i);
                if (rLogM) combat.round = Number(rLogM[1]);
            }
        } else if (/^Commands:/i.test(line)) {
            combat.commands = line.replace(/^Commands:\s*/i, "").trim();
        }
    }

    return combat;
}

function parseSkillTreeBlock(lines) {
    const startIdx = lines.findIndex(l => TREE_HEAD_RE.test(l.trim()));
    if (startIdx === -1) return null;

    const headLine = lines[startIdx].trim();
    const headParts = splitTopMidDots(headLine.replace(/^🌳\s*SKILL TREE\s*·?\s*/i, ""));
    let name = "";
    let level = null;
    let sp = null;
    for (const p of headParts) {
        const lvM = p.match(/^Lv\s+(\d+)/i);
        const spM = p.match(/^SP\s+(\d+)/i);
        if (lvM) level = Number(lvM[1]);
        else if (spM) sp = Number(spM[1]);
        else if (!name) name = p;
    }

    const rawLines = [lines[startIdx]];
    const ranks = {};
    const nodeById = new Set(SAO_NODES.map(n => n.id));

    for (let i = startIdx + 1; i < lines.length; i++) {
        const trimmed = lines[i].trim();
        if (/^\*{3,}$/.test(trimmed) || WORLD_HEAD_RE.test(trimmed) || COMBAT_HEAD_RE.test(trimmed)) break;
        if (!trimmed && rawLines.length > 1) break;
        rawLines.push(lines[i]);

        const tokenRe = /\[([A-Z]\d+)\]\s*([^\[\n]+?)\s+([●○]{1,3}|✗)/g;
        let m;
        while ((m = tokenRe.exec(trimmed)) !== null) {
            const id = m[1].toUpperCase();
            if (!nodeById.has(id)) continue;
            const glyphs = m[3];
            ranks[id] = glyphs === "✗" ? 0 : (glyphs.match(/●/g) || []).length;
        }
    }

    return {
        name,
        level,
        sp,
        ranks,
        raw: rawLines.join("\n"),
    };
}

function parseCampaignSaveBlock(text) {
    const lines = normalizeSaoHudText(text).split("\n");
    const idx = lines.findIndex(l => SAVE_HEAD_RE.test(l.trim()));
    if (idx === -1) return null;
    const blockLines = [lines[idx]];
    for (let i = idx + 1; i < lines.length; i++) {
        const t = lines[i].trim();
        if (/^\*{3,}$/.test(t) || /^#/.test(t)) break;
        blockLines.push(lines[i]);
    }
    return {
        raw: blockLines.join("\n").trim(),
        savedAt: Date.now(),
    };
}

export function parseSao82Message(rawMessage) {
    const normalized = normalizeSaoHudText(rawMessage);
    if (!normalized) {
        return { detected: false, kind: null, world: null, combat: null, tree: null, campaignSave: null };
    }

    const lines = normalized.split("\n");
    const worldBlock = extractBlock(lines, WORLD_HEAD_RE);
    const combatBlock = extractBlock(lines, COMBAT_HEAD_RE);
    const tree = parseSkillTreeBlock(lines);
    const campaignSave = parseCampaignSaveBlock(normalized);

    const world = worldBlock ? parseWorldBlock(worldBlock) : null;
    const combat = combatBlock ? parseCombatBlock(combatBlock) : null;

    let kind = null;
    if (combat) kind = "combat";
    else if (world) kind = "world";
    else if (tree) kind = "tree";
    else if (campaignSave) kind = "campaign_save";

    return {
        detected: !!kind,
        kind,
        world,
        combat,
        tree,
        campaignSave,
    };
}

// Helper exported for combat/skill matching
export function matchSaoSkillNode(name) {
    return findSaoNodeByName(name);
}
