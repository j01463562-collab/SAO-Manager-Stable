import test from "node:test";
import assert from "node:assert/strict";
import { getExtensionTemplateFolder } from "./uiTemplate.js";

test("resolves third-party extension template folder from module URL", () => {
    assert.equal(
        getExtensionTemplateFolder("http://localhost:8000/scripts/extensions/third-party/SAO-Game-Manager/index.js"),
        "third-party/SAO-Game-Manager",
    );
});

test("resolves user extension template folder from module URL", () => {
    assert.equal(
        getExtensionTemplateFolder("http://localhost:8000/scripts/extensions/SAO-Game-Manager/index.js"),
        "extensions/SAO-Game-Manager",
    );
});

test("returns null for invalid or unrelated module URLs", () => {
    assert.equal(getExtensionTemplateFolder("not a url"), null);
    assert.equal(getExtensionTemplateFolder("http://localhost/index.js"), null);
});
