import { spawn } from "node:child_process";

const answers = async (url: string) => {
  try { await fetch(url, { signal: AbortSignal.timeout(2000), redirect: "manual" }); return true; } catch { return false; }
};

// The first address a dev server prints, such as "Local: http://localhost:5173/". Colours are removed first.
export function printedUrl(log: string): string | null {
  const found = /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\])(?::(\d+))?/.exec(log.replace(/\x1b\[[0-9;]*m/g, ""));
  return found ? `http${found[0].startsWith("https") ? "s" : ""}://localhost${found[1] ? `:${found[1]}` : ""}` : null;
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
export async function startApp(command: string | undefined, url: string | null, root = process.cwd(), timeout = 120_000): Promise<App> {
  if (url && await answers(url)) return { url, reused: true, stop: async () => {} };
  if (!command) throw new Error(`Nothing is running at ${url}. Start your app first, or add a start command to shots.yml.`);

  const windows = process.platform === "win32";
  const child = spawn(command, { cwd: root, shell: true, detached: !windows, stdio: ["ignore", "pipe", "pipe"], env: quietEnvironment() });
  let log = "", address = url, exited = false;
  const keep = (data: Buffer) => { log = (log + data).slice(-3000); address ??= printedUrl(log); };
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
    if (address && await answers(address)) return { url: address, reused: false, stop };
    await new Promise(resolve => setTimeout(resolve, 300));
  }
  await stop();
  throw new Error(`${address ?? `"${command}" printed no address and`} did not answer within ${timeout / 1000} seconds.\n\n${log.trim()}`);
}
