import test from "node:test";
import assert from "node:assert/strict";
import {
    applyGameManagerPromptSlots,
    GM_NATIVE_PROMPT_KEYS,
    ST_PROMPT_POSITION,
    ST_PROMPT_ROLE,
} from "./nativePromptSlots.js";

test("native prompt slots use valid SillyTavern position, depth and role values", () => {
    const calls = [];
    const ok = applyGameManagerPromptSlots((...args) => calls.push(args), {
        campaign: "<sao_campaign_state>stable</sao_campaign_state>",
        turn: "<sao_turn_state>live</sao_turn_state>",
    });
    assert.equal(ok, true);
    assert.equal(calls.length, 2);
    assert.deepEqual(calls[0], [
        GM_NATIVE_PROMPT_KEYS.campaign,
        "<sao_campaign_state>stable</sao_campaign_state>",
        ST_PROMPT_POSITION.IN_CHAT,
        8,
        false,
        ST_PROMPT_ROLE.SYSTEM,
    ]);
    assert.deepEqual(calls[1], [
        GM_NATIVE_PROMPT_KEYS.turn,
        "<sao_turn_state>live</sao_turn_state>",
        ST_PROMPT_POSITION.IN_CHAT,
        0,
        false,
        ST_PROMPT_ROLE.SYSTEM,
    ]);
});

test("native prompt slots clear stale prompts on chat changes and mode switches", () => {
    const calls = [];
    applyGameManagerPromptSlots((...args) => calls.push(args), { enabled: false });
    assert.equal(calls.length, 2);
    for (const call of calls) {
        assert.equal(call[1], "");
        assert.equal(call[2], ST_PROMPT_POSITION.NONE);
    }
});

test("native prompt slots fail closed when SillyTavern does not expose the setter", () => {
    assert.equal(applyGameManagerPromptSlots(null, { campaign: "test" }), false);
});
