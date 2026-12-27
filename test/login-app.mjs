// An app like many real ones: its own server only gives pages, and everything else needs a login on another one.
import { createServer } from "node:http";
const b64 = value => Buffer.from(JSON.stringify(value)).toString("base64url");
export async function loginApp({ api: withApi = true, title = "Library" } = {}) {
  const calls = []; let polls = 0;
  const api = createServer(async (req, res) => {
    let raw = ""; for await (const part of req) raw += part;
    const url = new URL(req.url, "http://x"); calls.push(`${req.method} ${url.pathname}`);
    res.setHeader("access-control-allow-origin", req.headers.origin ?? "*"); res.setHeader("access-control-allow-headers", "authorization,content-type"); res.setHeader("access-control-allow-credentials", "true");
    if (req.method === "OPTIONS") return res.end();
    const json = (data, status = 200) => { res.statusCode = status; res.setHeader("content-type", "application/json"); res.end(JSON.stringify(data)); };
    if (url.pathname === "/login") return json({ access_token: `${b64({ alg: "HS256" })}.${b64({ sub: "u1", email: "ada@lovelace.org", exp: Math.floor(Date.now() / 1000) + 3600 })}.REALSIGNATURE`, refresh_token: "refresh-me-forever", user: { email: "ada@lovelace.org", name: "Ada" } });
    if (!req.headers.authorization?.endsWith("REALSIGNATURE")) return json({ error: "who are you" }, 401);
    if (url.pathname === "/files") return json([{ id: 1, name: "engines.pdf", owner: "ada@lovelace.org", state: "ready", code: "CS101", tokens: 512 }]);
    if (url.pathname === "/status") return json({ state: ++polls < 3 ? "working" : "done" });
    if (url.pathname === "/ask") { res.setHeader("content-type", "text/plain"); const { question } = JSON.parse(raw); for (const word of `You asked: ${question} Answer: 42`.split(" ")) { res.write(`${word} `); await new Promise(r => setTimeout(r, 40)); } res.write("END"); await new Promise(r => setTimeout(r, 300)); return res.end(); }
    json({}, 404);
  });
  const listen = server => new Promise(resolve => server.listen(0, () => resolve(`http://localhost:${server.address().port}`)));
  const apiUrl = withApi === true ? await listen(api) : withApi;
  const page = `<!doctype html><meta charset=utf-8><style>body{font:18px system-ui;margin:40px}button,input,select{font:inherit;padding:8px}</style><h1>${title}</h1><main></main><script>
const main=document.querySelector("main"),api=${JSON.stringify(apiUrl)},S=()=>JSON.parse(localStorage.session??"null");
const call=(p,o={})=>fetch(api+p,{...o,headers:{authorization:"Bearer "+S().access_token,"content-type":"application/json"}});
async function show(){const s=S();
 if(!s){main.innerHTML='<label>Email <input id=e></label><label>Password <input id=p type=password></label><button id=in>Sign in</button>';document.getElementById("in").onclick=async()=>{localStorage.session=await(await fetch(api+"/login",{method:"POST",body:JSON.stringify({email:e.value,password:p.value})})).text();show()};return}
 const claims=JSON.parse(atob(s.access_token.split(".")[1].replace(/-/g,"+").replace(/_/g,"/")));if(claims.exp*1000<Date.now()){main.textContent="Session expired";return}
 const files=await(await call("/files")).json();if(files.error){main.textContent="Signed out";return}
 main.innerHTML='<p id=me>Signed in as '+claims.email+'</p><a href="#me">'+claims.email+'</a><ul>'+files.map(f=>'<li>'+f.name+" "+f.code+" "+f.state+'</li>').join("")+'</ul><label>Due <input id=due type=date></label><label>Mode <select id=mode><option>Quick</option><option>Careful</option></select></label><button aria-label="Ask a question for me">Ideas</button><input id=q placeholder="Ask a question"><button id=ask>Ask</button><button class=x>Delete</button><button class=x>Delete</button><details><summary style="display:flex">Compare (all)<span>1/3 run</span></summary>Compared</details><p id=a></p><p id=st></p>';
 ask.onclick=async()=>{a.textContent="";const r=(await call("/ask",{method:"POST",body:JSON.stringify({question:q.value+" ("+mode.value+")"})})).body.getReader(),d=new TextDecoder();for(;;){const{done,value}=await r.read();const t=d.decode(value??new Uint8Array());a.textContent+=t.replace("END","");if(done||t.includes("END")){r.cancel();break}}
  for(;;){const{state}=await(await call("/status")).json();st.textContent="Status: "+state;if(state==="done")break;await new Promise(r=>setTimeout(r,200))}};
 document.querySelectorAll(".x")[1].onclick=ev=>{ev.target.textContent="Deleted"};
}show()</script>`;
  const web = createServer((req, res) => { if (req.url !== "/app" && req.url !== "/") { res.statusCode = 404; return res.end(); } res.setHeader("content-type", "text/html"); res.end(page); });
  return { url: await listen(web), api: apiUrl, calls, stopApi: () => { api.closeAllConnections(); api.close(); }, close: () => { api.closeAllConnections(); api.close(); web.closeAllConnections(); web.close(); } };
}
