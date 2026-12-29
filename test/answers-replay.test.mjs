import assert from "node:assert/strict";
import { test } from "node:test";
import { Book, replay } from "../dist/answers.js";
import { Cleaner } from "../dist/clean.js";

const answer = (method, url, body, ask) => ({ method, url, body, ask, status: 200, type: "application/json" });
const app = "http://app.test";
async function recorded(answers, more = {}) {
  let handler;
  const context = { route: async (_, callback) => { handler = callback; } };
  const unanswered = await replay(context, { answers, ...more }, app);
  const ask = async (method, url, data = null) => {
    let result;
    const request = {
      method: () => method, url: () => url, postData: () => data,
      headers: () => ({}), resourceType: () => "fetch",
      frame: () => ({ evaluate: async () => {} }),
    };
    await handler({ request: () => request,
      fulfill: async reply => { result = reply.body; },
      fallback: async () => { result = "live"; },
      abort: async () => { result = "missing"; },
    });
    return result;
  };
  return { ask, unanswered };
}

test("film replay flags recorded fallback on a different query or explicit POST body", async () => {
  const { ask, unanswered } = await recorded([
    answer("POST", app + "/items", '{"added":"Milk"}', '{"item":"Milk"}'),
    answer("GET", app + "/items?category=fruit", '["apple"]'),
  ]);
  // The legacy fallback still lets an old recording play, but no longer looks like an exact recording.
  assert.equal(await ask("POST", app + "/items", '{"item":"Cheese"}'), '{"added":"Milk"}');
  assert.equal(await ask("GET", app + "/items?category=tools"), '["apple"]');
  assert.deepEqual([...unanswered], [
    "POST /items (replay used a fallback for a different recorded request)",
    "GET /items (replay used a fallback for a different recorded request)",
  ]);
});

test("semantically identical JSON and query keys reordered do not produce false warnings", async () => {
  const { ask, unanswered } = await recorded([
    answer("POST", app + "/items?sort=name&tag=one&tag=three", "wrong", '{"item":"Milk","count":1}'),
    answer("POST", app + "/items?sort=name&tag=one&tag=two", "right", '{"item":"Milk","count":1}'),
  ]);
  assert.equal(await ask("POST", app + "/items?tag=one&tag=two&sort=name", '{"count":1,"item":"Milk"}'), "right");
  assert.deepEqual([...unanswered], []);
  // Duplicate query keys matter: they must not collapse to one key in the comparison.
  assert.equal(await ask("POST", app + "/items?sort=name&tag=one&tag=four", '{"item":"Milk","count":1}'), "wrong");
  assert.deepEqual([...unanswered], ["POST /items (replay used a fallback for a different recorded request)"]);
});

test("cleaned IDs, host portability, and repeated exact poll requests still work", async () => {
  const rawId = "x7Kp2mQ9vT4sLw8RbN3z", cleaner = new Cleaner();
  const id = cleaner.value(rawId);
  const { ask, unanswered } = await recorded([
    answer("GET", cleaner.request("https://recorded.test/items/" + rawId), "one"),
    answer("GET", cleaner.request("https://recorded.test/items/" + rawId), "two"),
  ]);
  for (const expected of ["one", "two", "two"]) {
    assert.equal(await ask("GET", app + "/items/" + id), expected);
  }
  assert.deepEqual([...unanswered], []);
});

test("exact requests take precedence over equivalent and fallback matches", () => {
  const url = app + "/items";
  const book = new Book([
    answer("POST", url + "?page=2", "other", '{"a":1,"b":2}'),
    answer("POST", url + "?page=1", "equivalent", '{"b":2,"a":1}'),
    answer("POST", url + "?page=1", "exact", '{"a":1,"b":2}'),
  ]);
  assert.equal(book.find("POST", url + "?page=1", '{"a":1,"b":2}').body, "exact");
});

test("two services with the same address never swap their answers unnoticed", async () => {
  const both = [answer("GET", "https://shop.test/status", "shop"), answer("GET", "https://pay.test/status", "pay"), answer("GET", "https://pay.test/cards", "cards")], note = "(replay used a fallback for a different recorded request)";
  // Each server that was recorded gets its own, in any order.
  const one = await recorded(both); assert.equal(await one.ask("GET", "https://pay.test/status"), "pay"); assert.equal(await one.ask("GET", "https://shop.test/status"), "shop"); assert.deepEqual([...one.unanswered], []);
  // The app is filmed at another address than it was recorded at. The recording says which server was its own.
  const two = await recorded(both, { app: "https://shop.test" }); assert.equal(await two.ask("GET", app + "/status"), "shop"); assert.equal(await two.ask("GET", "https://pay.test/status"), "pay"); assert.deepEqual([...two.unanswered], []);
  // Older recordings do not say that, so it is a guess and is reported.
  const three = await recorded(both); await three.ask("GET", app + "/status"); assert.deepEqual([...three.unanswered], [`GET /status ${note}`]);
  // A server that was recorded, but not at this address, does not quietly get the answer of another one.
  const four = await recorded([...both, answer("GET", "https://mail.test/inbox", "inbox")]); await four.ask("GET", "https://mail.test/cards"); assert.deepEqual([...four.unanswered], [`GET https://mail.test/cards ${note}`]);
  // With only one server that can be meant, a new address for it is fine.
  const five = await recorded([answer("GET", "http://localhost:4000/items", "items")]); assert.equal(await five.ask("GET", "https://api.shop.test/items"), "items"); assert.deepEqual([...five.unanswered], []);
});
