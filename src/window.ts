import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, win32 } from "node:path";
import { chromium, type Browser } from "playwright";

const { env } = process;
const INSTALLED = [
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", `${env.HOME}/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`,
  "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/opt/google/chrome/chrome",
];

// Check before downloading Chromium or starting the user's development server.
// Windows may deny the sandbox access to Playwright's cached browser.
export function recordingChrome(platform = process.platform, paths = env, exists = existsSync): string | undefined {
  if (platform !== "win32") return INSTALLED.find(path => exists(path));
  for (const root of [paths.ProgramW6432, paths.PROGRAMFILES, paths["PROGRAMFILES(X86)"], paths.LOCALAPPDATA]) {
    if (!root) continue;
    const path = win32.join(root, "Google", "Chrome", "Application", "chrome.exe");
    if (exists(path)) return path;
  }
  throw new Error("Recording on Windows needs Google Chrome. Install it from https://google.com/chrome and run torinao record again.");
}

// The person goes back to the terminal, which may cover the window. The page then has to go on answering,
// or nothing can connect to it. Windows is the strictest about this. There, Chrome also starts itself again
// when the terminal runs as an administrator, and the window would no longer belong to torinao.
const AWAKE = ["--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding", "--disable-background-timer-throttling", ...(process.platform === "win32" ? ["--disable-features=CalculateNativeWinOcclusion", "--do-not-de-elevate"] : [])];

const freePort = () => new Promise<number>((resolve, reject) => { const server = createServer(); server.once("error", reject); server.listen(0, "127.0.0.1", () => { const { port } = server.address() as AddressInfo; server.close(() => resolve(port)); }); });

// An ordinary browser window with an empty profile of its own. Nothing is connected to it until attach(),
// so the person signs in by themselves. The profile, and the login in it, is deleted on close.
export class Window {
  private browser: Browser | null = null; private silent = false;
  // The login must not stay behind when the terminal is closed or torinao is stopped.
  private readonly interrupted = () => { this.child.kill("SIGKILL"); try { rmSync(this.profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch { /* nothing more can be done */ } process.exit(130); };
  readonly closed: Promise<void>;
  private constructor(private readonly child: ChildProcess, private readonly profile: string, readonly port: number) {
    this.closed = new Promise(resolve => { if (child.exitCode !== null || child.signalCode) resolve(); else child.once("exit", () => resolve()); });
    for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.once(signal, this.interrupted);
  }

  // program is another browser to start. Only the tests use it, to see what happens when a browser does not start.
  static async open(url: string, { width, height }: { width: number; height: number }, headless = false, program?: string): Promise<Window> {
    // Ubuntu can restrict user namespaces, and the Windows sandbox can deny access
    // to Playwright's cached Chromium. Prefer installed Chrome on both, even headless.
    const preferChrome = !headless || process.platform === "linux" || process.platform === "win32";
    const installed = !program && preferChrome ? recordingChrome() : undefined;
    const profile = await mkdtemp(join(tmpdir(), `torinao-window-${process.pid}-`)), port = await freePort();
    const child = spawn(program ?? installed ?? chromium.executablePath(), [
      `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`, "--no-first-run", "--no-default-browser-check", ...AWAKE, `--window-size=${width},${height + 90}`,
      ...(installed ? [] : ["--use-mock-keychain", "--password-store=basic"]), ...(headless ? ["--headless=new"] : []), ...(process.getuid?.() === 0 ? ["--no-sandbox"] : []), url,
    ], { stdio: ["ignore", "ignore", "pipe"] });
    // Never print raw browser output. It can contain the recording URL or profile path.
    let failure = "", diagnostic = "";
    const diagnose = (chunk: Buffer) => {
      if (/No usable sandbox|Failed to move to new namespace/i.test(chunk.toString())) diagnostic = "sandbox unavailable";
    };
    child.stderr.on("data", diagnose);
    child.once("error", (error: NodeJS.ErrnoException) => { failure = error.code ?? "spawn failed"; });
    for (let i = 0; i < 300 && !failure && child.exitCode === null && !child.signalCode; i++) {
      if (await fetch(`http://127.0.0.1:${port}/json/version`).then(response => response.ok, () => false)) {
        child.stderr.off("data", diagnose);
        child.stderr.resume();
        return new Window(child, profile, port);
      }
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    const reason = failure || diagnostic || child.signalCode || (child.exitCode === null ? "startup timed out" : `exit ${child.exitCode}`);
    // It has to be gone before its files can be. A program that never started has no exit to wait for.
    if (child.pid !== undefined && child.exitCode === null && !child.signalCode) { const gone = new Promise(resolve => child.once("exit", resolve)); child.kill("SIGKILL"); await gone; }
    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch(() => {});
    throw new Error(`The browser window could not be opened. ${installed ? "System Chrome" : "Playwright Chromium"} on ${process.platform}: ${reason}.${diagnostic && !installed ? " Install Google Chrome, then record again." : ""}`);
  }
  async attach(): Promise<Browser> {
    try { return this.browser ??= await chromium.connectOverCDP(`http://127.0.0.1:${this.port}`); } catch (error) {
      if ((error as Error).name !== "TimeoutError") throw error;
      this.silent = true; throw new Error("The browser window is open but does not answer. Close other tabs in it, leave it where you can see it, and record again.");
    }
  }
  async close() {
    // Asking again would only take as long as the first time.
    if (this.silent) this.child.kill("SIGKILL");
    else try { const session = await (await this.attach()).newBrowserCDPSession(); await session.send("Browser.close"); } catch { /* It is closed already. */ }
    const timer = setTimeout(() => this.child.kill("SIGKILL"), 5000); await this.closed; clearTimeout(timer);
    for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.off(signal, this.interrupted);
    // The browser may still be writing its last files.
    await rm(this.profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch(() => {});
  }
}
