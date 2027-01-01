import assert from "node:assert/strict";
import { test } from "node:test";
import { Cleaner } from "../dist/clean.js";

// Every number here is made up, or one that is published for trying things out.
const field = (key, value) => new Cleaner().value({ [key]: value })[key], sentence = text => new Cleaner().text(`Please keep ${text} and continue.`).slice(12, -14);
const list = text => text.split("|");

test("phone numbers are replaced, with or without a name, and keep their shape", () => {
  for (const number of list("+91 98765 41001|+91-98765-41002|(+91) 98765 41007|0091 98765 41008|0091-98765-41016|91 9876541006|091-9876541014|98765 41012|+91.98765.41013|+1 (415) 555-0142|(202) 555-0147|415.555.2671|+44 20 7946 0958|+49 30 12345678|+33 1 42 68 53 00|06 12 34 56 78|+81 3-1234-5678|+46 8 555 015 20|+971 4 555 0188")) {
    for (const now of [field("phone", number), sentence(number)]) {
      assert.notEqual(now, number); assert.equal(now.replace(/\d/g, "0"), number.replace(/\d/g, "0"), number);
    }
  }
  assert.equal(new Cleaner().text("Call 9876541004"), "Call 2225550100");
  assert.deepEqual(new Cleaner().value({ mobile: 9876541004, phoneVerified: "yes" }), { mobile: 2225550100, phoneVerified: "yes" });
});
test("the same number gets the same stand-in however it is written, also in an address", () => {
  const cleaner = new Cleaner(), now = cleaner.value({ phone: "+91 98765 41001", note: "ring 9876541001", other: "98765 41099" });
  assert.deepEqual(now, { phone: "+22 22255 50100", note: "ring 2225550100", other: "22255 50101" });
  assert.equal(cleaner.sweep("/people/9876541001"), "/people/2225550100");
});
test("cards and bank accounts are replaced by others that a form accepts", () => {
  const luhn = text => [...text.replace(/\D/g, "")].reverse().reduce((sum, d, i) => sum + (i % 2 ? (d * 2 > 9 ? d * 2 - 9 : d * 2) : +d), 0) % 10;
  for (const card of list("4532015112830366|4916338506082832|5425233430109903|2223000048400011|371449635398431|30569309025904|3530111333300000|6212345678901232|4532 0151 1283 0366")) for (const now of [field("card_number", card), sentence(card)]) {
    assert.notEqual(now, card); assert.equal(luhn(now), 0); assert.equal(now.length, card.length);
  }
  const rest = text => [...text.slice(4) + text.slice(0, 4)].reduce((n, c) => Number(`${n}${parseInt(c, 36)}`) % 97, 0);
  for (const iban of list("DE89370400440532013000|GB29NWBK60161331926819|FR1420041010050500013M02606|NO9393860111179|IT60X0542811101000000123456")) for (const now of [field("iban", iban), sentence(iban)]) {
    assert.notEqual(now, iban); assert.equal(rest(now), 1); assert.equal(now.slice(0, 2), iban.slice(0, 2));
  }
  assert.notEqual(field("account_number", "50100234567891"), "50100234567891"); assert.match(new Cleaner().text("A/c No: 50100234567891"), /^A\/c No: 2+5550100$/);
  assert.deepEqual([field("cvv", "482"), field("cvc", "482"), new Cleaner().text("CVV 482")].map(text => text.includes("482")), [false, false, false]);
  // These are on the website of the payment service, so people may search for them.
  for (const card of ["4242424242424242", "4111 1111 1111 1111"]) assert.equal(field("card_number", card), card);
});
test("the names that real apps use are known", () => {
  const phone = "9876543210", card = "4532015112830366", account = "50100234567891";
  for (const key of list("phones|phoneNumbers|mobileNo|contactNumber|contact_no|emergencyContactNumber|landline|telNo|faxNumber|caller_id")) for (const value of [phone, [phone], Number(phone)]) assert.ok(!JSON.stringify(new Cleaner().value({ [key]: value })).includes(phone), key);
  for (const value of [`${phone}, 9123456780`, `${phone} (home)`, `Home: ${phone}`, `${phone} ext 22`, `${phone}; ada@lovelace.dev`]) assert.ok(!/9876543210|9123456780|lovelace/.test(field("phone", value)), value);
  assert.deepEqual(new Cleaner().value({ phone: { value: phone, type: "home" } }), { phone: { value: "2225550100", type: "home" } });
  assert.deepEqual(new Cleaner().value({ card: { number: Number(card), security_code: "482", exp_month: 4 } }), { card: { number: 4000000000001000, security_code: "123", exp_month: 4 } });
  for (const key of list("bankAccount|bank_account|beneficiaryAccount|accNo|ac_number")) assert.notEqual(field(key, account), account, key);
  for (const key of list("zodiacNumber|macNo|number|bank")) assert.equal(field(key, "50100234567"), "50100234567", key);
  for (const [key, value] of [["passport", "M1234567"], ["voterId", "ABC1234567"], ["drivingLicence", "MH1420110062821"]]) assert.equal(field(key, value), "removed-by-torinao", key);
  assert.equal(field("passport", "required"), "required");
});
test("numbers in chat links, tax numbers and after the word SSN are replaced", () => {
  assert.equal(new Cleaner().text("https://wa.me/919876543210"), "https://wa.me/222225550100"); assert.equal(new Cleaner().text("GSTIN 27BQZPK7788L1Z5"), "GSTIN 27AAAPA0100A1Z5");
  for (const text of ["SSN 123-45-6789", "social security number is 123-45-6789"]) assert.ok(new Cleaner().text(text).endsWith("000-00-0100"), text);
  assert.equal(new Cleaner().text("part 123-45-6789"), "part 123-45-6789");
});
test("names count outside JSON too: GraphQL, forms, XML, tables and lines", () => {
  const phone = "9876543210", word = "hunter2pass", short = "ab12cd34ef", clean = text => { const cleaner = new Cleaner(); return cleaner.sweep(cleaner.json(text)); };
  for (const text of [
    JSON.stringify({ query: `mutation { login(email: "ada@x.dev", password: "${word}") { token } }` }), `<input name="phone" value="${phone}">`, `<input value="${phone}" type='tel'>`, `<input type="password" value="${word}" id="x">`,
    `<input type="hidden" name="csrf_token" value="${short}">`, `<meta name="csrf-token" content="${short}">`, `<tr><td>Phone</td><td>${phone}</td></tr>`, `<dl><dt><b>Mobile no.</b></dt>\n <dd>${phone}</dd></dl>`,
    `<user phone="${phone}" token="${short}"/>`, `<ns:Password>${word}</ns:Password>`, `password: ${word}\nphone: ${phone}`, `<script>window.user = {phone:"${phone}","password":'${word}',"mobile":${phone}}</script>`,
    `name,phone,password\r\nAda,${phone},${word}\r\n"Bob","${phone}","${word}"\r\n`, `name;Mobile\nAda;${phone}`,
  ]) { const now = clean(text); for (const secret of [phone, word, short]) assert.ok(!now.includes(secret), `${text} -> ${now}`); assert.equal(clean(now), now); }
  assert.equal(clean('name,phone\r\n"Lovelace, Ada","+91 98765 43210"\r\n'), 'name,phone\r\n"Lovelace, Ada","+22 22255 50100"\r\n');
});
test("code, settings and explanations that only mention such a name stay", () => {
  for (const text of ['<input type="password" name="password" value="">', '<input name="password" autocomplete="current-password" placeholder="Your password">', 'type Login { password: "String" token: "required" }', "password: ${DB_PASSWORD}", "token: string", '{{ password }}: "{{ value }}"',
    '<label>Phone</label><input name="x">', "<td>Phone</td><td>not given</td>", "<th>Phone</th><th>Country 12</th>", '<span class="token keyword">const</span>', "name,phone\nAda,not given", "Key: value, and more text", '<option value="12345678">Card</option>', 'auth: "public"', "secret garden: 12 flowers"]) assert.equal(new Cleaner().json(text), text);
});
test("no text makes the cleaning slow", () => {
  const long = part => part.repeat(Math.ceil(60_000 / part.length));
  for (const text of ['phone="', "<phone ", "phone>" + " > ", "<td>Phone</td>", "password: ", 'phone,password\n"', "call 12 ", "98765-", "/reset?a=1&"].map(long)) { const began = performance.now(); new Cleaner().text(text); assert.ok(performance.now() - began < 3000, text.slice(0, 20)); }
});
test("a stand-in is never taken for another kind of number the next time", () => {
  for (const [key, value] of [["account_number", "5215760605956825"], ["sort_code", "3260171199191612"], ["account_number", "9344402450830861"], ["phone", "2076004299643799"]]) {
    const first = new Cleaner().json(JSON.stringify({ [key]: value, url: "https://a.test/reset/60707928?phone=9876543210" })); assert.equal(new Cleaner(first).json(first), first);
  }
});
test("PAN, Aadhaar and UPI are replaced", () => {
  assert.match(field("pan", "DHLNT9090Q"), /^AAAPA\d{4}A$/); assert.match(sentence("BQZPK7788L"), /^AAAPA\d{4}A$/); assert.match(field("pan", "4532015112830366"), /^40+1000$/);
  for (const text of ["2345 6789 0124", "Aadhaar 234567890124"]) assert.ok(!/0124/.test(sentence(text)), text);
  for (const id of ["sample.user@oksbi", "dummy.wallet@paytm", "invented.buyer@ybl"]) for (const now of [field("upi_id", id), sentence(id)]) assert.match(now, /^payee\d+@upi$/);
  assert.equal(new Cleaner().text("ada@ybl.com"), "person1@example.com");
});
test("links that open something lose what opens it", () => {
  for (const [link, secret] of [["/reset?token=rst_8f3a91c2e7b04d11", "rst_"], ["/password/reset/AbCdEf123456", "AbCdEf"], ["/account/recover?code=PR-441902", "4419"], ["/forgot/complete?ticket=zz91kk20", "zz91"], ["/invite/inv_19ab77cd", "19ab"], ["/join?invite=INV-44021", "4402"], ["/i/welcome?code=join_7781", "7781"], ["/verify-email/8c5b1a3e-1111-4222-8333-444455556666", "8c5b1a3e"]]) {
    for (const now of [field("url", `https://app.example.test${link}`), sentence(`https://app.example.test${link}`)]) assert.ok(!now.includes(secret) && now.startsWith("https://app.example.test/"), now);
  }
});
test("keys with slashes in them are found", () => {
  const key = ["hG7s+Kq2ZpLw9Xe", "vR4tY8uB1nM", "c6JdF3aEoQ5i"].join("/");
  assert.ok(!new Cleaner().text(`key is ${key}, keep it`).includes("vR4tY8uB1nM"));
  for (const path of ["src/components/portfolio/OpenSource2Timeline/index", "https://cdn.test/assets/images/2024/Summer/Collection1/photo"]) assert.equal(new Cleaner().text(path), path);
});
test("ordinary numbers stay as they are", () => {
  const harmless = {
    order_id: "ORD-2025-100000|order 0091-22-33", ts: "1735689600|1735689600000", price: "19.99|₹1,499.00|EUR 8.75|999", version: "1.66.1|10.2.1-beta|2025.01.15", coords: "12.9716,77.5946|-33.8688,151.2093",
    path: "M3-3V5a2-2H5V3h14v14z|M50,50 m-20,0 a20,20 0 1,0 40,0 a20,20 0 1,0 -40,0", sku: "SKU-TEA-001|ITEM_44021|GTIN-LOOKALIKE-01", isbn: "1402891733|9781402891731|0-19-852663-6", tracking: "9400111899223344556677|JD014600003456789012|RR123456789IN",
    id: "1234567890123456789|2718281828459045|3141592653589793", ticker: "RELIANCE|005930.KS", date: "2025-01-15|20250115|2025-01-15T10:00:00Z|Last contact 2026-12-21 10:30|account created 2026-12-21 10:30", size: "960x600|2.4 GHz",
    href: "/reset/password|/verify/email|/reset/password?next=/home|/verify/email/resend|/list?code=US", security_code: "high", pan_zoom: "1", phone: "|home|+",
  };
  for (const [key, values] of Object.entries(harmless)) for (const value of list(values)) assert.equal(field(key, value), value, `${key} ${value}`);
});
test("cleaning a second time changes nothing, and new numbers go on after the old ones", () => {
  const first = new Cleaner().json(JSON.stringify({ phone: "+91 98765 41001", card: "4532015112830366", card_number: "4532015112830366", iban: "DE89370400440532013000", pan: "BQZPK7788L", upi: "a@ybl", mail: "ada@lovelace.dev", link: "/invite/inv_19ab77cd", cvv: "482", aadhaar: "2345 6789 0124" }));
  assert.equal(new Cleaner(first).json(first), first);
  const later = new Cleaner(first).value({ phone: "+91 98765 41777" }).phone;
  assert.ok(!first.includes(later), later);
});
