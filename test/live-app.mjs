// An app whose own server makes the pages after checking a cookie, with a chat over a WebSocket.
import { createHash } from "node:crypto";
import { createServer } from "node:http";
const COOKIE = "server-only-cookie-7Qx", TOKEN = "chat-" + "key-9fKq2LmZx81Tr";
// Just enough of the WebSocket protocol for short messages.
const frame = text => { const data = Buffer.from(text), head = data.length < 126 ? Buffer.from([0x81, data.length]) : Buffer.from([0x81, 126, data.length >> 8, data.length & 255]); return Buffer.concat([head, data]); };
function read(socket, hear) {
  let rest = Buffer.alloc(0);
  socket.on("data", data => {
    rest = Buffer.concat([rest, data]);
    while (rest.length >= 6) {
      const long = (rest[1] & 127) === 126, length = long ? rest.readUInt16BE(2) : rest[1] & 127, at = long ? 4 : 2; if (rest.length < at + 4 + length) return;
      const mask = rest.subarray(at, at + 4), text = Buffer.from(rest.subarray(at + 4, at + 4 + length).map((byte, i) => byte ^ mask[i % 4])).toString();
      if ((rest[0] & 15) === 8) { socket.end(); return; } rest = rest.subarray(at + 4 + length); hear(text);
    }
  });
}
export async function liveApp(title = "Team") {
  const rooms = new Set(), calls = [];
  const server = createServer(async (request, response) => {
    let body = ""; for await (const part of request) body += part;
    calls.push(`${request.method} ${request.url}`);
    const known = request.headers.cookie?.includes(COOKIE), html = text => { response.setHeader("content-type", "text/html"); response.end(`<!doctype html><meta charset=utf-8><title>x</title><style>body{font:18px system-ui;margin:40px}</style>${text}`); };
    if (request.url === "/login" && request.method === "POST") { if (!body.includes("open-sesame")) { response.statusCode = 303; response.setHeader("location", "/login"); return response.end(); } response.statusCode = 303; response.setHeader("set-cookie", `sid=${COOKIE}; HttpOnly; Path=/`); response.setHeader("location", "/"); return response.end(); }
    if (request.url === "/login") return html(`<form method=post><label>Name <input name=who></label><label>Password <input name=pass type=password></label><button>Sign in</button></form>`);
    if (!known) { response.statusCode = 302; response.setHeader("location", "/login"); return response.end(); }
    if (request.url === "/like") { response.setHeader("content-type", "application/json"); response.end('{"ok":true}'); setTimeout(() => { for (const socket of rooms) socket.write(frame('{"type":"liked","by":"ada@lovelace.org"}')); }, 60); return; }
    html(`<h1>${title}</h1><p>Hello Ada</p><ul></ul><input placeholder="Message"><button id=say>Send</button><button id=like>Like</button><script>
const list=document.querySelector("ul"),add=t=>list.insertAdjacentHTML("beforeend","<li>"+t+"</li>"),ws=new WebSocket("ws://"+location.host+"/chat?token=${TOKEN}");let n=Math.floor(Math.random()*1e4);
// Next.js does not start a page in development before its dev server has answered.
const dev=new WebSocket("ws://"+location.host+"/_next/hmr");dev.onmessage=e=>{if(e.data==="ready "+dev.asked)document.querySelector("p").textContent+=", ready"};dev.onopen=()=>dev.send(dev.asked=String(Math.random()));const waiting={};
ws.onopen=()=>ws.send(JSON.stringify({type:"join",room:"general",id:++n}));
ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.type==="history")m.items.forEach(add);if(m.type==="word"){(waiting[m.id].textContent+=m.text)}if(m.type==="liked")add("Liked by "+m.by)};
say.onclick=()=>{const text=document.querySelector("input").value,id=++n;add(text);const li=document.createElement("li");li.className="reply";list.append(li);waiting[id]=li;ws.send(JSON.stringify({type:"ask",text,id}))};
like.onclick=()=>fetch("/like",{method:"POST"});</script>`);
  });
  server.on("upgrade", (request, socket) => {
    const key = createHash("sha1").update(request.headers["sec-websocket-key"] + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64");
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${key}\r\n\r\n`); socket.on("error", () => {}); socket.on("close", () => rooms.delete(socket)); if (request.url !== "/_next/hmr") { rooms.add(socket); calls.push("WS " + request.url); } else return read(socket, text => socket.write(frame("ready " + text)));
    read(socket, text => {
      const message = JSON.parse(text);
      if (message.type === "join") socket.write(frame(JSON.stringify({ type: "history", id: message.id, items: ["Welcome, ada@lovelace.org"] })));
      if (message.type === "ask") for (const [i, word] of ["It ", "is ", "42"].entries()) setTimeout(() => socket.write(frame(JSON.stringify({ type: "word", id: message.id, text: word }))), 40 * (i + 1));
    });
  });
  await new Promise(done => server.listen(0, done));
  return { url: `http://localhost:${server.address().port}`, calls, secrets: [COOKIE, TOKEN], close: () => { for (const socket of rooms) socket.destroy(); server.closeAllConnections(); server.close(); } };
}
