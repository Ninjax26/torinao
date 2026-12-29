import assert from "node:assert/strict";
import { test } from "node:test";
import { parseConfig, fileNames } from "../dist/config.js";

const base = "url: http://localhost:3000\nshots:\n";
const fails = (source, message) => assert.throws(() => parseConfig(source), message);

test("a small file gets sensible defaults", () => {
  const config = parseConfig(base + "  - name: home");
  assert.equal(config.shots[0].page, "/");
  assert.equal(config.out, "docs/shots");
  assert.deepEqual(fileNames(config.shots[0]), ["home.png"]);
});
test("two themes give two files", () => {
  assert.deepEqual(fileNames(parseConfig("themes: [light, dark]\n" + base + "  - name: home").shots[0]), ["home-light.png", "home-dark.png"]);
});
test("devices and themes combine, and a shot's own size wins", () => {
  const [home, wide] = parseConfig("devices: [desktop, phone]\nthemes: [light, dark]\n" + base + "  - name: home\n  - name: wide\n    viewport: 1600x900\n    themes: [dark]").shots;
  assert.deepEqual(fileNames(home), ["home-desktop-light.png", "home-desktop-dark.png", "home-phone-light.png", "home-phone-dark.png"]);
  assert.deepEqual(fileNames(wide), ["wide.png"]);
  assert.deepEqual(wide.viewport, { width: 1600, height: 900 });
});
test("mistakes are explained", () => {
  fails("", /empty/);
  fails("shots:\n  - name: a", /url must be text/);
  fails("url: ftp://x\nshots:\n  - name: a", /http/);
  fails(base + "  - name: ../../etc", /only letters/);
  fails(base + "  - name: a\n  - name: A", /twice/);
  fails(base + "  - name: a\n    page: //evil.example/", /path/);
  fails(base + "  - name: a\n    page: https://evil.example/", /path/);
  fails(base + "  - name: a\n    themes: [blue]", /not a theme/);
  fails(base + "  - name: a\n    devices: [watch]", /not a device/);
  fails("devices: [phone]\nviewport: 900x900\n" + base + "  - name: a", /not both/);
  fails(base + "  - name: a\n    colour: red", /unknown setting "colour"/);
  fails(base + "  - name: a\n    step: []", /unknown setting "step"\. Did you mean "steps"\?/);
  fails(base + "  - name: a\n    steps: [{ clik: Save }]", /"clik" is not an action\. Did you mean "click"\?/);
  fails(base + "  - name: a\n    steps: [{ type: { into: Year, text: 2024 } }]", /text must be text\. Put quotes around it/);
  fails(base + "  - name: a\n    steps: []", /at least one step/);
  fails(base + "  - name: a\n    steps: [{ jump: high }]", /"jump" is not an action/);
  fails(base + "  - name: a\n    steps: [{ type: hello }]", /needs into and text/);
  fails(base + "  - name: a\n    zoom: true", /needs steps/);
  fails(base + "  - name: a\n    fullPage: true\n    steps: [{ wait: 100 }]", /cannot be used with steps/);
  fails(base + "  - name: a\n    themes: [light, dark]\n  - name: a-dark", /both be saved/);
});

test("type steps can clear a field or preserve intentional whitespace", () => {
  const shot = parseConfig(base + '  - name: search\n    steps: [{type: {into: Search, text: ""}}, {type: {into: Search, text: " A "}}]').shots[0];
  assert.deepEqual(shot.steps, [{ kind: "type", target: "Search", text: "" }, { kind: "type", target: "Search", text: " A " }]);
  fails(base + "  - name: search\n    steps: [{type: {into: Search}}]", /text must be text/);
  fails(base + "  - name: search\n    steps: [{type: {into: Search, text: 123}}]", /text must be text/);
});
