// The app in Torinao's own demo: a small invoice tool, drawn two ways.
// DESIGN=1 is before the redesign and DESIGN=2 after it. shots.yml is the same for both.
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";

const before = process.env.DESIGN === "1" || process.argv[3] === "1";
const rows = [["Hoshi Bakery", "18 Dec", "$840", "Paid"], ["Northwind Press", "12 Dec", "$2,310", "Paid"], ["Atelier Mori", "9 Dec", "$465", "Late"], ["Fern & Co", "2 Dec", "$1,120", "Paid"]];
const shared = `*{box-sizing:border-box;margin:0}@font-face{font-family:Inter;src:url(/inter.woff2);font-weight:100 900}body{font:15px/1.4 Inter,sans-serif;min-height:100vh}button,input{font:inherit}button{cursor:pointer;border:0}
dialog{border:0;padding:28px;width:380px;margin:auto}dialog h2{font-size:20px;margin-bottom:18px}label{display:block;font-weight:500;font-size:13px;margin-bottom:14px}input{display:block;width:100%;margin-top:6px;padding:10px 12px}.pair{display:flex;justify-content:flex-end;gap:10px;margin-top:20px}nav b{font-size:17px}.name{font-weight:600}.toast:empty{display:none}`;
const first = `body{background:#fff;color:#1b2333;display:grid;grid-template-columns:200px 1fr}nav{background:#eef1f8;padding:26px 20px;display:flex;flex-direction:column;gap:14px}nav b{margin-bottom:14px}nav span{color:#5b6780}nav .on{color:#2456e6;font-weight:600}
main{padding:28px 36px}header{display:flex;justify-content:space-between;align-items:center;margin-bottom:22px}h1{font-size:24px}.main{background:#2456e6;color:#fff;padding:10px 16px;border-radius:4px;font-weight:600}.plain{background:#e6eaf3;padding:10px 16px;border-radius:4px}
.row{display:grid;grid-template-columns:1fr 90px 90px 70px;padding:15px 4px;border-top:1px solid #dfe4ee}.state{color:#5b6780}.new{background:#eaf0ff}.toast{margin-bottom:16px;padding:11px 14px;background:#eaf0ff;color:#1a3fae;font-weight:500}dialog{border-radius:6px;box-shadow:0 20px 60px #1b233355}dialog::backdrop{background:#1b233366}input{border:1px solid #b9c2d6;border-radius:4px}.sum{display:none}`;
const second = `body{background:#0f6b4a;color:#10261d;padding:0 44px}nav{display:flex;align-items:center;gap:26px;padding:22px 0;color:#bfe3d2}nav b{color:#fff;margin-right:auto}nav .on{color:#fff;font-weight:600}
main{background:#fff;border-radius:22px;padding:28px 32px 20px;min-height:500px}header{display:flex;align-items:center;gap:18px;margin-bottom:22px;flex-direction:row-reverse;justify-content:flex-end}h1{font-size:30px;letter-spacing:-.02em}.main{background:#ffcf4a;color:#10261d;padding:12px 20px;border-radius:99px;font-weight:700}.plain{background:#e8f1ec;padding:12px 20px;border-radius:99px}
#list{display:grid;grid-template-columns:repeat(3,1fr);gap:14px}.row{background:#eef6f1;border-radius:16px;padding:16px;display:grid;grid-template-columns:1fr auto;gap:4px 8px;min-height:126px;align-content:space-between}.amount{grid-area:2/1;font-size:24px;font-weight:700;letter-spacing:-.02em}.date{grid-area:1/2;color:#5a7568}.state{grid-area:2/2;align-self:end;color:#5a7568}.new{background:#ffe9a8}.toast{margin-bottom:16px;padding:12px 18px;background:#10261d;color:#fff;border-radius:99px;font-weight:500}dialog{border-radius:22px}dialog::backdrop{background:#10261daa}input{border:2px solid #cfe0d7;border-radius:12px}`;
const row = ([name, date, amount, state], fresh) => `<div class="row${fresh ? " new" : ""}"><span class=name>${name}</span><span class=date>${date}</span><span class=amount>${amount}</span><span class=state>${state}</span></div>`;
const page = `<!doctype html><html lang=en><meta charset=utf-8><title>Inkstone</title><style>${shared}${before ? first : second}</style>
<nav><b>Inkstone</b><span class=on>Invoices</span><span>Clients</span><span>Reports</span></nav>
<main><header><h1>Invoices</h1><button class=main id=open>New invoice</button></header><p class=toast role=status></p><div id=list>${rows.map(item => row(item)).join("")}</div></main>
<dialog><h2>New invoice</h2><label>Client<input id=client autocomplete=off></label><label>Amount<input id=amount autocomplete=off></label><div class=pair><button class=plain id=close>Cancel</button><button class=main id=send>Send invoice</button></div></dialog>
<script>const $=q=>document.querySelector(q),box=$("dialog");$("#open").onclick=()=>box.showModal();$("#close").onclick=()=>box.close();
$("#send").onclick=async()=>{const reply=await(await fetch("/send",{method:"POST",body:JSON.stringify({client:$("#client").value,amount:$("#amount").value})})).json();box.close();$(".toast").textContent=reply.text;$("#list").insertAdjacentHTML("afterbegin",reply.row)}</script>`;

createServer(async (request, response) => {
  if (request.url === "/inter.woff2") { response.setHeader("content-type", "font/woff2"); return response.end(await readFile(new URL("inter.woff2", import.meta.url))); }
  if (request.url === "/send") {
    let body = ""; for await (const part of request) body += part;
    const safe = text => String(text).replace(/[<>&"]/g, ""), { client, amount } = JSON.parse(body);
    response.setHeader("content-type", "application/json");
    return response.end(JSON.stringify({ text: `Invoice sent to ${safe(client)}`, row: row([safe(client), "Today", `$${safe(amount)}`, "Sent"], true) }));
  }
  response.setHeader("content-type", "text/html");
  response.end(page);
}).listen(Number(process.argv[2] ?? process.env.PORT ?? 4555));
