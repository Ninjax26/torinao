// A page built to look different every time: clock, random numbers, canvas, CSS motion, late data.
import { createServer } from "node:http";
const page = color => `<!doctype html><meta charset=utf-8><title>restless</title>
<style>body{font:20px sans-serif;margin:30px;background:#fff;color:#111}@media(prefers-color-scheme:dark){body{background:#111;color:#eee}}
.box{width:80px;height:80px;background:${color};animation:spin 1.3s linear infinite}@keyframes spin{to{transform:rotate(360deg) translateX(9px)}}.in{animation:in .7s both}@keyframes in{from{opacity:0}}</style>
<h1 class=in>Restless</h1><p id=clock></p><p id=random></p><p id=secret style="width:200px;height:30px;overflow:hidden"></p><p id=late>loading</p><div class=box></div><canvas width=300 height=120></canvas><input autofocus>
<script>
const $=id=>document.getElementById(id);setInterval(()=>$("clock").textContent=new Date().toISOString(),37);
$("secret").textContent=new URLSearchParams(location.search).get("secret");$("random").textContent=Math.random();
const c=document.querySelector("canvas").getContext("2d"),dots=Array.from({length:40},()=>[Math.random()*300,Math.random()*120]);
(function draw(now){c.clearRect(0,0,300,120);c.fillStyle="#36c";for(const d of dots){d[1]=(d[1]+Math.random()*3)%120;c.fillRect(d[0]+Math.sin((now||0)/300)*5,d[1],4,4)}requestAnimationFrame(draw)})();
const mode=new URLSearchParams(location.search).get("data");
if(mode==="ready") $("late").textContent="data arrived";
else setTimeout(async()=>{$("late").textContent=await(await fetch(mode==="slow"?"/slow":"/data")).text()},400);
</script>`;
const color = process.env.BOX ?? "#c33";
createServer((req, res) => {
  if (req.url === "/data") return setTimeout(() => res.end("data arrived"), Math.random() * 300);
  if (req.url === "/slow") return setTimeout(() => res.end("data arrived"), 900);
  if (req.url === "/missing") { res.statusCode = 404; return res.end("no"); }
  res.setHeader("content-type", "text/html"); res.end(page(color));
}).listen(Number(process.env.PORT));
