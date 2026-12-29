import { spawn } from "node:child_process";

// What is at an address: a page, something else such as an API, or nothing yet.
const at = async (url: string): Promise<"page" | "other" | null> => {
  try {
    const { status, headers } = await fetch(url, { signal: AbortSignal.timeout(2000), redirect: "manual" });
    return status >= 300 && status < 400 || status < 300 && !/json|text\/plain/.test(headers.get("content-type") ?? "") ? "page" : "other";
  } catch { return null; }
};
const answers = async (url: string) => await at(url) !== null;

// The addresses a dev server prints, such as "Local: http://localhost:5173/". Colours are removed first.
// Many small servers only say "Server running on port 3000", so those are kept apart as a guess.
export function printed(log: string): { urls: string[]; guesses: string[] } {
  const text = log.replace(/\x1b\[[0-9;]*m/g, "");
  const urls = [...text.matchAll(/(https?):\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\])(?::(\d+))?/g)].map(([, kind, port]) => `${kind}://localhost${port ? `:${port}` : ""}`);
  // "Port 3000 is in use, trying 3001" names the port of another app.
  const own = text.split("\n").filter(line => !/\bin use\b|already|\btaken\b|occupied|EADDRINUSE/i.test(line)).join("\n");
  const ports = [...own.matchAll(/\bport:?[ =]+(\d{2,5})\b/gi)].map(([, port]) => port).filter(port => Number(port) < 65536 && !urls.some(url => url.endsWith(`:${port}`)));
  return { urls: [...new Set(urls)], guesses: [...new Set(ports)].map(port => `http://localhost:${port}`) };
}

// Some dev servers open a browser, or move to the background when an AI agent runs them. A server in
// the background could not be stopped afterwards, so the app is started as if a person did it.
function quietEnvironment(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  for (const name of Object.keys(env)) if (/^(AI_AGENT|AGENT|CLAUDECODE|CLAUDE_CODE.*|CODEX_.*|CURSOR_.*|GEMINI_CLI|OPENCODE.*|AUGMENT_AGENT)$/.test(name)) delete env[name];
  return { ...env, BROWSER: "none" };
}

type App = { url: string; reused: boolean; stop: () => Promise<void> };
// Starts the app with the user's own command, waits until it answers, and returns a way to stop it.
// Without a url, the one the app prints is used.
export async function startApp(command: string | undefined, url: string | null, root = process.cwd(), timeout = 120_000, patience = 10_000): Promise<App> {
  if (url && await answers(url)) return { url, reused: true, stop: async () => {} };
  if (!command) throw new Error(`Nothing is running at ${url}. Start your app first, or add a start command to shots.yml.`);

  const windows = process.platform === "win32";
  const child = spawn(command, { cwd: root, shell: true, detached: !windows, stdio: ["ignore", "pipe", "pipe"], env: quietEnvironment() });
  let log = "", exited = false, other = "", since = 0;
  // Each address, and from when on it is tried. A guess waits a little, because the real address may follow.
  const seen = new Map<string, number>(url ? [[url, 0]] : []);
  const keep = (data: Buffer) => {
    log = (log + data).slice(-3000); if (url) return;
    const { urls, guesses } = printed(log);
    for (const item of urls) seen.set(item, 0);
    for (const item of guesses) if (!seen.has(item)) seen.set(item, Date.now() + 2000);
  };
  child.stdout.on("data", keep); child.stderr.on("data", keep);
  const done = new Promise<void>(resolve => { child.on("exit", () => { exited = true; resolve(); }); child.on("error", () => { exited = true; resolve(); }); });

  // The command usually starts other programs, so the whole group is stopped, not only the shell.
  const signal = (name: NodeJS.Signals) => {
    if (child.pid === undefined) return;
    try { if (windows) spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"]); else process.kill(-child.pid, name); } catch { /* already gone */ }
  };
  // The shell ends first. The server behind it needs a moment to clean up after itself.
  const gone = async (ms: number) => {
    if (windows) { await Promise.race([done, new Promise(resolve => setTimeout(resolve, ms))]); return; }
    for (const end = Date.now() + ms; Date.now() < end; await new Promise(resolve => setTimeout(resolve, 50))) {
      try { process.kill(-child.pid!, 0); } catch { return; }
    }
  };
  // The app has a process group of its own, so closing the terminal or pressing Ctrl+C does not reach it.
  const ENDS = ["SIGINT", "SIGTERM", "SIGHUP"] as const; let told = false;
  const interrupted = (name: NodeJS.Signals) => { told = true; signal("SIGTERM"); if (!process.listenerCount(name)) process.exit(130); };
  for (const name of ENDS) process.once(name, interrupted);
  const stop = async () => {
    for (const name of ENDS) process.off(name, interrupted);
    if (child.pid === undefined) return;
    if (!told) signal("SIGTERM");
    await gone(6000);
    signal("SIGKILL"); await gone(1000);
  };

  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (exited) { await stop(); throw new Error(`"${command}" stopped before ${url ?? "it"} was ready.\n\n${log.trim()}`); }
    for (const [address, from] of seen) {
      if (Date.now() < from) continue;
      const what = await at(address);
      if (what === "page" || what && url) return { url: address, reused: false, stop };
      if (what && !other) { other = address; since = Date.now(); }
    }
    // One command often starts an API as well. The page may need a moment longer, so it gets one.
    if (other && Date.now() - since > patience) return { url: other, reused: false, stop };
    await new Promise(resolve => setTimeout(resolve, 300));
  }
  await stop();
  throw new Error(`${[...seen.keys()].join(" and ") || `"${command}" printed no address and`} did not answer within ${timeout / 1000} seconds.\n\n${log.trim()}`);
}
