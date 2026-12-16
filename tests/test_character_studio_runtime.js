"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const fixtureText = fs.readFileSync(path.join(root, "character-studio/characters.json"), "utf8");
const fixtureData = JSON.parse(fixtureText);
const elements = new Map();
const storage = new Map();
const downloads = new Map();
const timers = [];
let downloadId = 0;

function element(id) {
  if (!elements.has(id)) {
    const handlers = {};
    elements.set(id, {
      id, value: "", checked: false, textContent: "", innerHTML: "",
      handlers,
      addEventListener(name, callback) { handlers[name] = callback; },
      click() { if (handlers.click) handlers.click({target: this}); }
    });
  }
  return elements.get(id);
}

[
  "message", "workflow-stage", "workflow-status", "missing-state",
  "missing-fields", "workflow-summary", "preview-name", "preview",
  "identity-summary", "character-select", "garment-colour", "garment-style",
  "show-accessory", "save-local", "load-local", "reset", "save-workflow",
  "export-workflow", "download-json", "download-svg"
].forEach(element);

element("character-select").value = "fin";
element("garment-colour").value = "#f4f0df";
element("garment-style").value = "tunic";
element("show-accessory").checked = true;
element("workflow-stage").value = "identity";
element("workflow-status").value = "in_progress";
element("missing-state").value = "unknown";

const context = {
  console,
  Blob,
  Date,
  JSON,
  Math,
  String,
  Array,
  Object,
  RegExp,
  Error,
  Promise,
  fetch: async () => ({ok: true, json: async () => fixtureData}),
  localStorage: {
    getItem(key) { return storage.has(key) ? storage.get(key) : null; },
    setItem(key, value) { storage.set(key, String(value)); }
  },
  document: {
    getElementById: element,
    createElement(tag) {
      assert.equal(tag, "a");
      return {
        href: "", download: "",
        click() {
          const id = "download-" + (++downloadId);
          downloads.set(id, {href: this.href, filename: this.download});
          this.clickedId = id;
        }
      };
    }
  },
  URL: {
    createObjectURL(blob) {
      const id = "blob:" + (++downloadId);
      downloads.set(id, {blob});
      return id;
    },
    revokeObjectURL() {}
  },
  window: {
    CharacterWorkflow: undefined,
    setTimeout(callback) { timers.push(callback); }
  }
};
context.window.window = context.window;
context.window.localStorage = context.localStorage;
context.window.document = context.document;
vm.createContext(context);

vm.runInContext(
  fs.readFileSync(path.join(root, "character-studio/workflow.js"), "utf8"),
  context
);
context.window.CharacterWorkflow = context.window.CharacterWorkflow;
vm.runInContext(
  fs.readFileSync(path.join(root, "character-studio/studio.js"), "utf8"),
  context
);

async function main() {
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(element("preview-name").textContent, "Fin");
  assert.match(element("preview").innerHTML, /<svg/);

  const key = "family-ip-character-studio-v1:character.fin";
  storage.set(key, JSON.stringify({
    character_id: "character.fin",
    identity: {age_years: 999, hair_description: "<script>bad</script>"},
    provenance: {licensing_status: "CLEARED"},
    appearance: {
      garment_colour: 'red\"/><script>bad()</script>',
      garment_style: "evil",
      show_accessory: false,
      accessory: '<script>alert(1)</script>',
      render_hints: {skin_fill: 'red\" onload="alert(1)'}
    }
  }));
  element("load-local").click();

  assert.equal(element("identity-summary").textContent.includes("999"), false);
  assert.equal(element("garment-colour").value, "#f4f0df");
  assert.equal(element("garment-style").value, "tunic");
  assert.equal(element("show-accessory").checked, false);
  assert.equal(element("preview").innerHTML.includes("<script>"), false);
  assert.equal(element("preview").innerHTML.includes("onload="), false);

  element("character-select").value = "nik";
  element("character-select").handlers.change({target: element("character-select")});
  assert.equal(element("preview-name").textContent, "Nik");
  assert.match(element("preview").innerHTML, /fill="#c58b63" stroke="#665c4f"/);

  element("download-json").click();
  const latestBlob = [...downloads.values()].reverse().find((item) => item.blob);
  assert.ok(latestBlob, "JSON export should create a downloadable Blob");
  const exported = JSON.parse(await latestBlob.blob.text());
  assert.equal(exported.character_id, "character.nik");
  assert.equal(exported.provenance.licensing_status, "NOT_ASSESSED");
  assert.equal(exported.provenance.review_status, "DRAFT_REQUIRES_HUMAN_REVIEW");
  assert.equal(exported.identity.body_proportions, null);

  element("download-svg").click();
  const svgBlob = [...downloads.values()].reverse().find((item) => item.blob);
  assert.ok(svgBlob, "SVG export should create a downloadable Blob");
  assert.match(await svgBlob.blob.text(), /^<svg /);

  console.log("Character Studio runtime checks passed.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
