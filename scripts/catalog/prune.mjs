#!/usr/bin/env node
// Delete from R2 what no build in use names: superseded builds, the objects only they name, and the per-build
// folders (<model>/<build>/…) from before objects were named by their contents.
//
//   node scripts/catalog/prune.mjs              list what would go (catalog/.uploads/prune.tsv) and what stays
//   node scripts/catalog/prune.mjs --apply      delete it
//
// What stays: every build src/lib/catalog.json names at the tip of any branch (this clone's and origin's, but
// Dependabot's, below) and in any
// worktree's working tree (where upload.sh names a build before it is committed), every build the live site's bundle
// names (the run stops if it can't read them), every build put after all its model's named builds (one sent from
// another clone and not named yet: it can only be waiting to replace them), robots.txt, and every object a kept
// manifest names. Everything else goes at once, however new: a build older than its model's newest named build is
// superseded. Run it after a deploy that moves a model to a new build, from a clone whose branches name every build
// still wanted; a branch that should keep its builds only needs to exist. An upload in flight elsewhere loses its
// objects sent so far, which upload.sh notices before it puts the manifest (it stops, and a rerun sends them again).
// catalog/.uploads/objects.log keeps only what is still on R2, so upload.sh sends again what a later build names. Wrangler's account and sign-in are scripts/wrangler.sh's; the listing and the
// deletes go through Cloudflare's API with Wrangler's token, since Wrangler lists no objects.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const BUCKET = "neuron-lens-data";
const SITE = "https://neuron-lens.com";
// Cloudflare's API takes 1,200 calls in 5 minutes from a user, uploads included: the deletes keep under 3 a second, and a
// call it turns away (429) holds every worker back as long as it asks. A refused call counts against the limit too, so
// workers that went on calling while one waited kept the window full: on 2026-12-14 a run stalled that way for half an
// hour, most calls refused.
const JOBS = 4;
const SPACING = 350;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const BUILD = /^[0-9a-f]{12}$/;
const MANIFEST = /^[^/]+\/[0-9a-f]{12}\.json$/;

const args = process.argv.slice(2);
const apply = args.includes("--apply");
if (args.some((a) => a !== "--apply")) {
  console.error("usage: node scripts/catalog/prune.mjs [--apply]");
  process.exit(2);
}

const git = (...a) => execFileSync("git", a, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
const named = (catalog) => [
  ...Object.entries(catalog.builds ?? {}).filter(([, b]) => BUILD.test(b)).map(([m, b]) => `${m}/${b}.json`),
  ...(BUILD.test(catalog.lineage ?? "") ? [`lineage/${catalog.lineage}.json`] : []),
];

// The builds the repository names: each branch's tip, and each worktree as it stands. Dependabot's branches are passed
// over: each bumps CI's actions on whatever main was when it opened, so its catalog.json names builds main has since
// replaced, and merging it keeps main's (it never touches the file).
const kept = new Map(); // manifest key → where it is named
const keep = (key, where) => kept.has(key) || kept.set(key, where);
const DEPENDABOT = /(^|\/)dependabot\//;
for (const ref of git("for-each-ref", "--format=%(refname:short)", "refs/heads", "refs/remotes").split("\n").filter(Boolean)) {
  if (DEPENDABOT.test(ref)) continue;
  let catalog;
  try { catalog = JSON.parse(git("show", `${ref}:src/lib/catalog.json`)); } catch { continue; }
  for (const key of named(catalog)) keep(key, ref);
}
for (const line of git("worktree", "list", "--porcelain").split("\n")) {
  if (!line.startsWith("worktree ")) continue;
  const dir = line.slice(9), file = path.join(dir, "src/lib/catalog.json");
  if (fs.existsSync(file)) for (const key of named(JSON.parse(fs.readFileSync(file, "utf8")))) keep(key, path.relative(root, dir) || ".");
}

// The builds the live site names, read from its bundle (catalog.json is compiled into one of its scripts).
const page = await (await fetch(SITE)).text();
let live = 0;
for (const asset of new Set(page.match(/\/assets\/[^"']+\.js/g) ?? [])) {
  const code = await (await fetch(SITE + asset)).text();
  const builds = code.match(/builds:\{([^}]*)\}/);
  if (!builds) continue;
  for (const [, model, build] of builds[1].matchAll(/"?([\w.-]+)"?:["'`]([0-9a-f]{12})["'`]/g)) (keep(`${model}/${build}.json`, "live"), live++);
  const lineage = code.match(/lineage:["'`]([0-9a-f]{12})["'`]/);
  if (lineage) keep(`lineage/${lineage[1]}.json`, "live");
}
if (!live) throw new Error(`prune: couldn't read the builds ${SITE} serves from its bundle; nothing deleted`);

// Wrangler's account and token, through scripts/wrangler.sh's pinning.
const [account, token] = execFileSync("bash", ["-c", "source scripts/wrangler.sh && require_account prune && echo \"$CLOUDFLARE_ACCOUNT_ID\" && wrangler auth token 2>/dev/null | tail -1"],
  { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).trim().split("\n").slice(-2);
const api = (key = "", query = "") =>
  `https://api.cloudflare.com/client/v4/accounts/${account}/r2/buckets/${BUCKET}/objects${key && "/" + encodeURIComponent(key)}${query}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let next = 0;
const call = async (url, init = {}) => {
  for (let tri = 1; ; tri++) {
    const wait = next - Date.now();
    next = Math.max(next, Date.now()) + SPACING;
    if (wait > 0) await sleep(wait);
    // A call that hangs is given up after a minute and tried again, as a 5xx is (status 0).
    const res = await fetch(url, { ...init, headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(60_000) })
      .catch((error) => ({ ok: false, status: 0, error, headers: new Headers() }));
    if (res.ok || res.status === 404 || tri === 8 || (res.status && res.status !== 429 && res.status < 500)) return res;
    const after = Number(res.headers.get("retry-after"));
    const ms = after > 0 ? after * 1000 : 15_000 * tri;
    // Said aloud, so a run that waits can be told from one that hangs.
    console.log(`prune: ${res.status || res.error.name} on ${init.method ?? "GET"} ${url.includes("/objects/") ? decodeURIComponent(url.split("/objects/")[1]) : "the listing"}; try ${tri + 1} in ${ms / 1000} s`);
    await res.body?.cancel();
    // Every call waits it out, not just this one; the next try takes its turn after.
    next = Math.max(next, Date.now() + ms);
  }
};

// Every object in the bucket (the last page carries no result_info).
const objects = [];
for (let cursor = ""; ;) {
  const res = await (await call(api("", `?per_page=1000${cursor && "&cursor=" + encodeURIComponent(cursor)}`))).json();
  if (!res.success) throw new Error(`prune: listing failed: ${JSON.stringify(res.errors)}`);
  for (const o of res.result) objects.push({ key: o.key, size: o.size, at: Date.parse(o.last_modified) });
  if (!res.result_info?.is_truncated) break;
  cursor = res.result_info.cursor;
}
const present = new Map(objects.map((o) => [o.key, o]));

// A build put after every named build of its model stays too (an upload waiting for the deploy that names it; a model
// nothing names yet has all its builds waiting), then every object a kept manifest names.
const modelOf = (key) => key.slice(0, key.indexOf("/"));
const newest = new Map();
for (const [key] of kept) if (present.has(key)) newest.set(modelOf(key), Math.max(newest.get(modelOf(key)) ?? 0, present.get(key).at));
for (const o of objects) if (MANIFEST.test(o.key) && !kept.has(o.key) && o.at > (newest.get(modelOf(o.key)) ?? -Infinity)) keep(o.key, "waiting");
const missing = [...kept].filter(([key]) => !present.has(key));
if (missing.length === kept.size) throw new Error("prune: no build named anywhere is on R2; nothing deleted");
const stays = new Set(["robots.txt"]);
for (const [key] of kept) {
  if (!present.has(key)) continue;
  stays.add(key);
  const manifest = await (await call(api(key))).json();
  for (const object of Object.values(manifest)) stays.add(`o/${object}`);
}
const goes = objects.filter((o) => !stays.has(o.key));

// What stays and what goes, by kind.
const kind = (key) => (key.startsWith("o/") ? "objects only superseded builds name" : MANIFEST.test(key) ? "superseded manifests"
  : /^[^/]+\/[0-9a-f]{12}\//.test(key) ? "per-build folders (the old layout)" : "other");
const gb = (list) => (list.reduce((s, o) => s + o.size, 0) / 1e9).toFixed(2) + " GB";
const going = new Set(goes);
const sides = { stays: objects.filter((o) => !going.has(o)), goes };
console.log(`prune: ${objects.length} objects, ${gb(objects)} in ${BUCKET}`);
console.log(`  stays: ${sides.stays.length} objects, ${gb(sides.stays)} (${kept.size - missing.length} builds: named on a branch or worktree, served live, or waiting to be named)`);
for (const [key, where] of kept) if (where === "waiting") console.log(`  waiting: ${key}, put after every named build of its model; no branch names it yet`);
const groups = Object.groupBy(goes, (o) => kind(o.key));
for (const [name, list] of Object.entries(groups)) console.log(`  goes: ${list.length} ${name}, ${gb(list)}`);
for (const [key, where] of missing) console.log(`  note: ${where} names ${key}, which isn't on R2`);
const listing = path.join(root, "catalog/.uploads/prune.tsv");
fs.mkdirSync(path.dirname(listing), { recursive: true });
fs.writeFileSync(listing, goes.map((o) => `${o.key}\t${o.size}\t${new Date(o.at).toISOString()}\n`).join(""));
console.log(`  the list: ${path.relative(root, listing)}`);
if (!apply) process.exit(0);

// Manifests first, so no build is left on R2 naming objects already gone; then the rest, JOBS at a time.
const order = [...goes.filter((o) => MANIFEST.test(o.key)), ...goes.filter((o) => !MANIFEST.test(o.key))];
const failed = [];
const deleted = [];
const worker = async () => {
  for (let o; (o = order.shift());) {
    // A 404: already gone (a run before this one).
    const res = await call(api(o.key), { method: "DELETE" });
    await res.body?.cancel(); // an unread body holds its connection
    if (res.ok || res.status === 404) deleted.push(o);
    else failed.push(`${o.key} (${res.status})`);
    if ((deleted.length + failed.length) % 500 === 0)
      console.log(`prune: ${deleted.length} of ${goes.length} deleted${failed.length ? `, ${failed.length} failed` : ""}`);
  }
};
await Promise.all(Array.from({ length: JOBS }, worker));
// The upload log keeps only what is still on R2: not what this run deleted, nor what was gone before it listed (a run
// stopped part way, or one from another clone).
const sent = path.join(root, "catalog/.uploads/objects.log");
if (fs.existsSync(sent)) {
  const gone = new Set(deleted.map((o) => o.key));
  const up = (l) => present.has(`o/${l}`) && !gone.has(`o/${l}`);
  fs.writeFileSync(sent, fs.readFileSync(sent, "utf8").split("\n").filter((l) => l && up(l)).map((l) => l + "\n").join(""));
}
console.log(`prune: deleted ${deleted.length} objects, ${gb(deleted)}${failed.length ? `; ${failed.length} failed (rerun to finish):\n  ${failed.slice(0, 20).join("\n  ")}` : ""}`);
if (failed.length) process.exit(1);
