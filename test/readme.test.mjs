import assert from "node:assert/strict";
import { test } from "node:test";
import { parseConfig } from "../dist/config.js";
import { fill } from "../dist/readme.js";
const config = parseConfig(`url: http://localhost:1\nshots:\n  - name: home\n    alt: 'The "home" page'\n    themes: [light, dark]\n  - name: menu\n    devices: [desktop, phone]\n`);
const block = name => `<!-- torinao:${name} --><!-- /torinao -->`;

test("light and dark become one picture that follows the reader", () => {
  const { text } = fill(`# App\n${block("home")}\nbye`, config, "docs/shots");
  assert.match(text, /^# App\n<!-- torinao:home -->\n<picture>\n  <source media="\(prefers-color-scheme: dark\)" srcset="docs\/shots\/home-dark.png">\n  <img alt="The &quot;home&quot; page" src="docs\/shots\/home-light.png" width="900">\n<\/picture>\n<!-- \/torinao -->\nbye$/);
});
test("filling twice changes nothing more", () => {
  const once = fill(`${block("home")}\n\ntext $1 $& \n${block("menu")}`, config, "docs/shots").text;
  assert.equal(fill(once, config, "docs/shots").text, once);
  assert.match(once, /text \$1 \$& /); assert.match(once, /menu-phone\.png/);
});
test("code examples, unknown names and unclosed markers are left alone", () => {
  const source = "```md\n" + block("home") + "\n```\n" + block("nope") + "\n<!-- torinao:menu -->\nmy words\n" + block("home");
  const { text, unknown, used } = fill(source, config, "docs/shots");
  assert.ok(text.startsWith("```md\n" + block("home") + "\n```\n" + block("nope") + "\n<!-- torinao:menu -->\nmy words\n"));
  assert.deepEqual([unknown, used], [["nope"], ["home"]]);
});
test("a place for a picture that does not exist yet is left as it is", () => {
  const { text, used } = fill(`${block("home")}\n${block("menu")}`, config, "docs/shots", new Set(["home-dark.png"]));
  assert.ok(text.startsWith(block("home"))); assert.match(text, /menu-phone\.png/); assert.deepEqual(used, ["home", "menu"]);
});
test("Windows line endings are kept", () => {
  const { text } = fill("a\r\n<!-- torinao:home -->\r\n<!-- /torinao -->\r\n", config, "docs/shots");
  assert.ok(!/[^\r]\n/.test(text));
});
