// Enough of GitHub's API to check what torinao really writes: blobs, trees, commits, branches, comments.
import { createHash } from "node:crypto";
import { createServer } from "node:http";
export async function fakeGitHub(files) {
  const blobs = new Map(), trees = new Map(), commits = new Map(), refs = new Map(), comments = [], log = [], locked = new Set();
  const id = value => createHash("sha1").update(value).digest("hex");
  const blob = data => { const sha = id(data); blobs.set(sha, data); return sha; };
  const tree = map => { const sha = id("t" + JSON.stringify([...map].sort())); trees.set(sha, map); return sha; };
  const commit = (message, treeSha, parents) => { const sha = id("c" + message + treeSha + parents + commits.size); commits.set(sha, { message, tree: treeSha, parents }); return sha; };
  const seed = (branch, items) => { const sha = commit("seed", tree(new Map(Object.entries(items).map(([path, data]) => [path, blob(Buffer.from(data))]))), []); refs.set(branch, sha); return sha; };
  seed("main", files);
  const read = (ref, path) => { const map = trees.get(commits.get(refs.get(ref) ?? ref)?.tree); return path === undefined ? map : blobs.get(map?.get(path)); };
  const server = createServer(async (req, res) => {
    let raw = ""; for await (const part of req) raw += part;
    const body = raw ? JSON.parse(raw) : {}, url = new URL(req.url, "http://x"), path = decodeURIComponent(url.pathname).replace("/repos/me/app", ""), key = `${req.method} ${path}`;
    log.push(key);
    const send = (status, data) => { res.statusCode = status; res.end(Buffer.isBuffer(data) ? data : JSON.stringify(data)); };
    const missing = () => send(404, { message: "Not Found" }); let m;
    if (req.headers.authorization !== "Bearer token") return send(401, { message: "Bad credentials" });
    if (m = /^GET \/contents\/(.+)$/.exec(key)) {
      const ref = url.searchParams.get("ref"), data = read(ref, m[1]);
      if (data && /raw/.test(req.headers.accept)) return send(200, data);
      const inside = [...(read(ref) ?? [])].filter(([p]) => p.startsWith(`${m[1]}/`) && !p.slice(m[1].length + 1).includes("/"));
      return inside.length ? send(200, inside.map(([p, sha]) => ({ type: "file", name: p.slice(m[1].length + 1), sha }))) : missing();
    }
    if (m = /^GET \/git\/ref\/heads\/(.+)$/.exec(key)) return refs.has(m[1]) ? send(200, { object: { sha: refs.get(m[1]) } }) : missing();
    if (m = /^GET \/git\/commits\/(.+)$/.exec(key)) return commits.has(m[1]) ? send(200, { tree: { sha: commits.get(m[1]).tree } }) : missing();
    if (m = /^GET \/git\/trees\/(.+)$/.exec(key)) return send(200, { tree: [...trees.get(m[1])].map(([path, sha]) => ({ path, sha, type: "blob" })) });
    if (key === "POST /git/blobs") return send(201, { sha: blob(Buffer.from(body.content, "base64")) });
    if (key === "POST /git/trees") { for (const item of body.tree) if (!blobs.has(item.sha)) return send(422, { message: "no such blob" }); return send(201, { sha: tree(new Map([...(body.base_tree ? trees.get(body.base_tree) : []), ...body.tree.map(item => [item.path, item.sha])])) }); }
    if (key === "POST /git/commits") return send(201, { sha: commit(body.message, body.tree, body.parents) });
    if (key === "POST /git/refs") { refs.set(body.ref.replace("refs/heads/", ""), body.sha); return send(201, {}); }
    if (m = /^PATCH \/git\/refs\/heads\/(.+)$/.exec(key)) {
      if (locked.has(m[1])) return send(422, { message: "Protected branch update failed" });
      if (!body.force && !commits.get(body.sha).parents.includes(refs.get(m[1]))) return send(422, { message: "Update is not a fast forward" });
      refs.set(m[1], body.sha); return send(200, {});
    }
    if (/^GET \/issues\/\d+\/comments$/.test(key)) return send(200, comments);
    if (/^POST \/issues\/\d+\/comments$/.test(key)) { comments.push({ id: comments.length + 1, user: { type: "Bot" }, body: body.body }); return send(201, {}); }
    if (m = /^PATCH \/issues\/comments\/(\d+)$/.exec(key)) { comments.find(c => c.id === Number(m[1])).body = body.body; return send(200, {}); }
    send(500, { message: `not faked: ${key}` });
  });
  await new Promise(resolve => server.listen(0, resolve));
  return { url: `http://localhost:${server.address().port}`, refs, commits, comments, log, locked, read, seed, close: () => server.close() };
}
