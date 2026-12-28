// A small app to film: a form, a slow answer, a page change and something far down the page.
import { createServer } from "node:http";
const style = `<!doctype html><meta charset=utf-8><style>body{font:18px system-ui;margin:0;background:#f7f5ef;color:#1c2233}main{max-width:620px;margin:40px auto;padding:0 20px}
input,button{font:inherit;padding:10px 14px;border-radius:8px;border:1px solid #bbb}button{background:#1f8a4c;color:#fff;border:0;transition:background .3s}button:hover{background:#156638}#out{margin:24px 0;min-height:60px}.far{margin-top:900px}</style><main>`;
createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  if (url.pathname === "/answer") return setTimeout(() => res.end(`Refund ready for ${url.searchParams.get("who")}`), 200 + Math.random() * 700);
  res.setHeader("content-type", "text/html");
  // Shows the next thing only after the last one has faded out, like many animation libraries do.
  if (url.pathname === "/fade") return res.end(`${style}<button id=next>Next</button><h1 id=now>First</h1><script>next.onclick=()=>{now.animate({opacity:[1,0]},{duration:400,fill:"forwards"}).onfinish=()=>requestAnimationFrame(()=>{now.textContent="Second";now.getAnimations().forEach(a=>a.cancel());now.animate({opacity:[0,1]},400)})}</script>`);
  if (url.pathname === "/tabs") return res.end(`${style}<h1>Tabs</h1><a href=/done target=_blank rel=noopener>Open in a tab</a> <button onclick="const tab=window.open('/done','_blank');tab.focus()">Pop up</button> <label>Paint <input type=color value=#ffffff oninput="document.body.style.background=this.value"></label> <label>Due <input type=date onchange="out.textContent='Due '+this.value"></label> <label>Size <input type=range min=0 max=10 oninput="out.textContent='Size '+this.value"></label><p id=out></p>`);
  if (url.pathname === "/menu") return res.end(`${style}<button onclick="m.hidden=!m.hidden">Actions</button><p id=m hidden><button onclick="m.textContent='Saved'">Export</button></p>`);
  if (url.pathname === "/done") return res.end(`${style}<h1>All done</h1><p class=email>secret@example.com</p>`);
  res.end(`${style}<h1>Support desk</h1><label>Customer <input id=who></label> <button id=go>Find refund</button><p id=out></p><p class=email>secret@example.com</p>
<p class=far><a href=/done>Finish the case</a></p><script>go.onclick=async()=>{out.textContent="Looking…";const r=await(await fetch("/answer?who="+who.value)).text();setTimeout(()=>out.textContent=r,300)}</script>`);
}).listen(Number(process.argv[2]));
