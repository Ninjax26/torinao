// A small app to film: a form, a slow answer, a page change and something far down the page.
import { createServer } from "node:http";
const style = `<!doctype html><meta charset=utf-8><style>body{font:18px system-ui;margin:0;background:#f7f5ef;color:#1c2233}main{max-width:620px;margin:40px auto;padding:0 20px}
input,button{font:inherit;padding:10px 14px;border-radius:8px;border:1px solid #bbb}button{background:#2c5bd4;color:#fff;border:0;transition:background .3s}button:hover{background:#173a96}#out{margin:24px 0;min-height:60px}.far{margin-top:900px}</style><main>`;
createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  if (url.pathname === "/answer") return setTimeout(() => res.end(`Refund ready for ${url.searchParams.get("who")}`), 200 + Math.random() * 700);
  res.setHeader("content-type", "text/html");
  if (url.pathname === "/done") return res.end(`${style}<h1>All done</h1><p class=email>secret@example.com</p>`);
  res.end(`${style}<h1>Support desk</h1><label>Customer <input id=who></label> <button id=go>Find refund</button><p id=out></p><p class=email>secret@example.com</p>
<p class=far><a href=/done>Finish the case</a></p><script>go.onclick=async()=>{out.textContent="Looking…";const r=await(await fetch("/answer?who="+who.value)).text();setTimeout(()=>out.textContent=r,300)}</script>`);
}).listen(Number(process.env.PORT));
