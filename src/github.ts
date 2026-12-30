type Json = any;
export class GitHubError extends Error { constructor(readonly status: number, message: string) { super(message); } }
export type TreeItem = { path: string; mode: "100644"; type: "blob"; sha: string };

// The few GitHub calls Torinao needs. Files are committed through the API, so nothing is checked out.
export class GitHub {
  constructor(readonly repo: string, private readonly token: string, private readonly api = "https://api.github.com") {}

  private async send(method: string, path: string, body?: unknown, accept = "application/vnd.github+json", version = "2022-11-28"): Promise<Response> {
    for (let attempt = 1; ; attempt++) {
      const response = await fetch(`${this.api}/repos/${this.repo}${path}`, {
        method, body: body === undefined ? undefined : JSON.stringify(body),
        headers: { accept, authorization: `Bearer ${this.token}`, "content-type": "application/json", "user-agent": "torinao", "x-github-api-version": version },
      }).catch((error: Error) => { if (attempt >= 4) throw error; return null; });
      if (response?.ok) return response;
      if (response && (response.status < 500 && response.status !== 429 || attempt >= 4)) {
        const message = await response.json().then((data: Json) => String(data.message), () => response.statusText);
        throw new GitHubError(response.status, `GitHub answered ${response.status} to ${method} ${path}: ${message}`);
      }
      await new Promise(resolve => setTimeout(resolve, 500 * 2 ** attempt));
    }
  }
  private json = async (method: string, path: string, body?: unknown): Promise<Json> => (await this.send(method, path, body)).json();
  private orNull = async <T>(work: Promise<T>): Promise<T | null> => work.catch(error => { if (error instanceof GitHubError && error.status === 404) return null; throw error; });
  private at = (path: string) => path.split("/").map(encodeURIComponent).join("/");

  text = (path: string, ref: string) => this.orNull(this.send("GET", `/contents/${this.at(path)}?ref=${encodeURIComponent(ref)}`, undefined, "application/vnd.github.raw+json").then(response => response.text()));
  // Names and ids of the files in a folder. The files themselves are not downloaded.
  async folder(path: string, ref: string): Promise<Map<string, string>> {
    const items = await this.orNull(this.json("GET", `/contents/${this.at(path)}?ref=${encodeURIComponent(ref)}`));
    return new Map(Array.isArray(items) ? items.filter(item => item.type === "file").map(item => [item.name, item.sha]) : []);
  }
  head = (branch: string): Promise<string | null> => this.orNull(this.json("GET", `/git/ref/heads/${this.at(branch)}`).then(data => data.object.sha));
  treeOf = async (commit: string): Promise<string> => (await this.json("GET", `/git/commits/${commit}`)).tree.sha;
  files = async (tree: string): Promise<TreeItem[]> => (await this.json("GET", `/git/trees/${tree}?recursive=1`)).tree.filter((item: Json) => item.type === "blob").map(({ path, sha }: Json) => ({ path, sha, mode: "100644", type: "blob" }));
  blob = async (data: Buffer): Promise<string> => (await this.json("POST", "/git/blobs", { content: data.toString("base64"), encoding: "base64" })).sha;
  tree = async (tree: TreeItem[], base?: string): Promise<string> => (await this.json("POST", "/git/trees", { tree, ...(base ? { base_tree: base } : {}) })).sha;
  commit = async (message: string, tree: string, parents: string[]): Promise<string> => (await this.json("POST", "/git/commits", { message, tree, parents })).sha;
  move = (branch: string, sha: string, force = false) => this.json("PATCH", `/git/refs/heads/${this.at(branch)}`, { sha, force });
  create = (branch: string, sha: string) => this.json("POST", "/git/refs", { ref: `refs/heads/${branch}`, sha });

  // Puts a page into the Artifacts tab of a pull request, or a new version of it. Gives back the number in its address.
  artifact = async (pull: number, name: string, html: string, commit: string): Promise<number> => (await (await this.send("PUT", `/pulls/${pull}/artifacts/${encodeURIComponent(name)}`, { type: "embedded_html", body: html, commit_oid: commit }, undefined, "2026-03-10")).json()).number;

  // Keeps one comment per pull request and changes it, so a busy pull request is not flooded.
  async comment(issue: number, marker: string, body: string | null, otherwise: string) {
    let mine: Json;
    for (let page = 1; !mine; page++) {
      const items: Json[] = await this.json("GET", `/issues/${issue}/comments?per_page=100&page=${page}`);
      mine = items.find(item => item.user?.type === "Bot" && item.body?.startsWith(marker));
      if (items.length < 100) break;
    }
    if (mine) await this.json("PATCH", `/issues/comments/${mine.id}`, { body: `${marker}\n${body ?? otherwise}` });
    else if (body) await this.json("POST", `/issues/${issue}/comments`, { body: `${marker}\n${body}` });
  }
}
