import { spawn } from "node:child_process";

const answers = async (url: string) => {
  try { await fetch(url, { signal: AbortSignal.timeout(2000), redirect: "manual" }); return true; } catch { return false; }
};

// Starts the app with the user's own command, waits until it answers, and returns a way to stop it.
export async function startApp(command: string | undefined, url: string, timeout = 120_000): Promise<{ reused: boolean; stop: () => Promise<void> }> {
  if (await answers(url)) return { reused: true, stop: async () => {} };
  if (!command) throw new Error(`Nothing is running at ${url}. Start your app first, or add a start command to shots.yml.`);

  const windows = process.platform === "win32";
  const child = spawn(command, { shell: true, detached: !windows, stdio: ["ignore", "pipe", "pipe"], env: process.env });
  let log = "", exited = false;
  const keep = (data: Buffer) => { log = (log + data).slice(-3000); };
  child.stdout.on("data", keep); child.stderr.on("data", keep);
  const done = new Promise<void>(resolve => { child.on("exit", () => { exited = true; resolve(); }); child.on("error", () => { exited = true; resolve(); }); });

  // The command usually starts other programs, so the whole group is stopped, not only the shell.
  const signal = (name: NodeJS.Signals) => {
    if (child.pid === undefined) return;
    try { if (windows) spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"]); else process.kill(-child.pid, name); } catch { /* already gone */ }
  };
  const stop = async () => {
    signal("SIGTERM");
    await Promise.race([done, new Promise(resolve => setTimeout(resolve, 5000).unref())]);
    signal("SIGKILL");
  };

  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (exited) { signal("SIGKILL"); throw new Error(`"${command}" stopped before ${url} was ready.\n\n${log.trim()}`); }
    if (await answers(url)) return { reused: false, stop };
    await new Promise(resolve => setTimeout(resolve, 300));
  }
  await stop();
  throw new Error(`${url} did not answer within ${timeout / 1000} seconds.\n\n${log.trim()}`);
}
