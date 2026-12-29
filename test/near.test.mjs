import assert from "node:assert/strict";
import { test } from "node:test";
import { explain, NotFound } from "../dist/record.js";
import { didYouMean, near, namesIn, onThePage } from "../dist/near.js";

const outline = `- banner:
  - heading "Invoices" [level=1]
  - link "Help":
    - /url: /help
- main:
  - textbox "Client name": Kaori Studio
  - textbox "Password": hunter2
  - button "Create invoice"
  - button "Send the invoice" [disabled]
  - 'button "Ada''s list: \\"open\\""'
  - text: Nothing sent yet
  - checkbox "Remind me" [checked]`;

test("the nearest names come first, and wild guesses are left out", () => {
  assert.deepEqual(near("Send invoice", ["Cancel", "Send", "Send the invoice"]), ["Send the invoice", "Send"]);
  assert.deepEqual(near("Launch rocket", ["Find refund", "Cancel"]), []);
  assert.equal(didYouMean("chekc", ["check", "init"]), ' Did you mean "check"?'); assert.equal(didYouMean("xyz", ["check"]), "");
  assert.deepEqual(near("", ["a"]), []); assert.deepEqual(near("保存", ["保存する", "削除"]), []); assert.deepEqual(near("保存する", ["保存すう"]), ["保存すう"]);
});
test("names are read from the outline of a page, and never what someone typed", () => {
  assert.deepEqual(namesIn(outline, false), ["Help", "Create invoice", "Send the invoice", 'Ada\'s list: "open"', "Remind me"]);
  assert.deepEqual(namesIn(outline, true), ["Client name", "Password"]);
  assert.equal(onThePage("Send invoice", outline, false), ' Did you mean "Send the invoice" or "Create invoice"?');
  assert.equal(onThePage("Amount", outline, true), ' The fields there are: "Client name", "Password".');
  assert.ok(!/hunter2|Kaori/.test(onThePage("hunter", outline, true) + onThePage("Kaori Studio", outline, true)));
  assert.equal(onThePage("Save", "", false), "");
});
test("a step that finds nothing says what is there, but not when parts of the page are covered", async () => {
  const page = { locator: () => ({ ariaSnapshot: async () => outline }) }, gone = new NotFound("Send invoice", false), broken = { locator: () => ({ ariaSnapshot: async () => { throw new Error("closed"); } }) };
  assert.equal(await explain(page, gone), 'could not find "Send invoice" on the page. Did you mean "Send the invoice" or "Create invoice"?');
  assert.equal(await explain(page, gone, true), 'could not find "Send invoice" on the page.'); assert.equal(await explain(broken, gone), 'could not find "Send invoice" on the page.');
  assert.equal(await explain(page, new NotFound("#save", false)), 'could not find "#save" on the page.'); assert.equal(await explain(page, new Error("it has no size on the page.")), "it has no size on the page.");
});
