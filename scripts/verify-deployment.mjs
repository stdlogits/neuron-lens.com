#!/usr/bin/env node
// Checks a deployed neuron-lens.com: every path answers as Cloudflare Pages should serve this build,
// with the headers public/_headers sets and the files the site serves about itself; the catalog builds
// src/lib/catalog.json names answer from R2 as the explorer reads them (each build's manifest, then the objects it names); and the explorer shows images,
// plays sounds (while it shows Gemma 4's media) and draws a unit's link card under that CSP (the dev server sends no CSP, so only a deployed site can fail that way).
//
//   node scripts/verify-deployment.mjs [origin]      default https://neuron-lens.com
//     --build dist     also require the live page to be this local build (scripts/deploy.sh passes it)
//     --http-only      skip the browser smoke
//     --browser-only   run only the browser smoke
//
// The HTTP checks are about how the site is served and should stay put. The browser smoke depends on
// the explorer's markup; its selectors are the constants under "Browser smoke" below.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { inflateSync } from "node:zlib";
import catalog from "../src/lib/catalog.json" with { type: "json" };
import units from "./site/sitemap.json" with { type: "json" };
import { MODELS } from "../src/lib/models.ts";
import { HOME_TITLE, ORIGIN as SITE_ORIGIN } from "../src/lib/site.ts";

const root = resolve(fileURLToPath(import.meta.url), "../..");
const DEFAULT_ORIGIN = "https://neuron-lens.com";

// ---------- _headers, as Cloudflare Pages applies it

/** Parses public/_headers into rules: { path, set: [name, value][], unset: name[] }. */
export function parseHeadersFile(text) {
  const rules = [];
  let rule = null;
  for (const [number, raw] of text.split("\n").entries()) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    if (line.startsWith("/")) {
      rule = { path: line, set: [], unset: [] };
      rules.push(rule);
      continue;
    }
    assert.ok(rule, `_headers line ${number + 1}: a header before any path`);
    assert.ok(!/^[a-z]+:\/\//i.test(line), `_headers line ${number + 1}: host rules aren't supported here`);
    if (line.startsWith("! ")) {
      rule.unset.push(line.slice(2).trim().toLowerCase());
      continue;
    }
    const colon = line.indexOf(":");
    assert.ok(colon > 0, `_headers line ${number + 1}: expected "Name: value"`);
    rule.set.push([line.slice(0, colon).trim().toLowerCase(), line.slice(colon + 1).trim()]);
  }
  return rules;
}

/** A Pages path pattern as a regular expression: * is a splat, :name a placeholder for one segment. */
function patternOf(path) {
  const source = path.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/:[A-Za-z]\w*/g, "[^/]+");
  return new RegExp(`^${source}$`);
}

/** The headers _headers gives a path: each matching rule in order removes its "! Name" headers, then
 * sets its own, joining with a comma any that an earlier rule set and didn't remove. */
export function headersFor(rules, pathname) {
  const out = new Map();
  for (const rule of rules) {
    if (!patternOf(rule.path).test(pathname)) continue;
    for (const name of rule.unset) out.delete(name);
    for (const [name, value] of rule.set) out.set(name, out.has(name) ? `${out.get(name)}, ${value}` : value);
  }
  return out;
}

export function parseCsp(value) {
  const directives = new Map();
  for (const part of value.split(";")) {
    const [name, ...tokens] = part.trim().split(/\s+/);
    if (name) directives.set(name.toLowerCase(), tokens);
  }
  return directives;
}

function cspDifference(expected, actual) {
  const want = parseCsp(expected);
  const got = parseCsp(actual);
  const lines = [];
  for (const name of new Set([...want.keys(), ...got.keys()])) {
    const a = (want.get(name) ?? []).join(" ");
    const b = (got.get(name) ?? []).join(" ");
    if (a !== b) lines.push(`  ${name}: expected "${a || "(absent)"}", got "${b || "(absent)"}"`);
  }
  return lines.join("\n") || "  (same directives, different spelling or order)";
}

/** Every header _headers sets for the path is on the response, exactly; but a 404 is kept nowhere (unfurl.js, lacking). */
export function assertHeaders(response, rules, pathname = new URL(response.url).pathname) {
  for (const [name, set] of headersFor(rules, pathname)) {
    const expected = name === "cache-control" && response.status === 404 ? "no-store" : set;
    const actual = response.headers.get(name);
    assert.ok(actual !== null, `${pathname}: no ${name} header`);
    if (name === "content-security-policy" && actual !== expected) {
      assert.fail(`${pathname}: the CSP differs from public/_headers\n${cspDifference(expected, actual)}`);
    }
    assert.equal(actual, expected, `${pathname}: ${name}`);
  }
}

// ---------- HTTP checks

function mime(response) {
  return (response.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
}

async function get(origin, path, headers = {}) {
  return fetch(new URL(path, origin), { headers, redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(30_000) });
}

const assetRefs = (html) => [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((match) => match[1]).sort();

const startsWith = (bytes, text, at = 0) => [...text].every((char, i) => bytes[at + i] === char.charCodeAt(0));

const UNIT = "/qwen3-8b/L8/n344";
// A link preview's fetcher, as unfurl.js knows one (PREVIEWS): the only reader named a unit's own picture, and the only
// one whose fetch of it has it drawn.
const PREVIEW = { "user-agent": "neuron-lens deploy check (link preview)" };

/** The words a page carries for readers that run no script (scripts/site/meta.ts's summary, unfurl.js's view words, or
 *  About and Credits whole), as text. */
const summaryText = (page) => (page.match(/<div class="summary">([\s\S]*)<\/div>\s*<\/div>\s*<\/body>/)?.[1] ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const canonicals = (page) => [...page.matchAll(/<link rel="canonical" href="([^"]+)">/g)].map((match) => match[1]);
const robotsOf = (page) => page.match(/<meta name="robots" content="([^"]*)"/)?.[1];
const unescape = (text) => text.replace(/&(amp|lt|gt|quot|#39);/g, (_, name) => ({ amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'" })[name]);
/** A page's title and its own description (not its link previews'), as a search result reads them. */
const titleOf = (page) => unescape(page.match(/<title>([^<]*)<\/title>/)?.[1] ?? "");
const descriptionOf = (page) => unescape(page.match(/<meta name="description" content="([^"]*)"/)?.[1] ?? "");

export async function checkHtml(origin, rules, buildDir) {
  // A path with no file and no model is the app's index.html as built; every other page below is that page with its
  // own words (scripts/site/unfurl.js for the home page, a model's layers and units; the build for About).
  const missing = `/no-such-page-${crypto.randomUUID().slice(0, 8)}`;
  const LAYER = "/gemma-4-12b/L33/heads";
  const paths = [missing, "/", UNIT, LAYER, "/about"];
  const bodies = [];
  for (const path of paths) {
    const response = await get(origin, path);
    // An address that names nothing is the app's page too, with a 404 (unfurl.js), so search engines don't keep it.
    assert.equal(response.status, path === missing ? 404 : 200, `${path}: HTTP ${response.status}`);
    assert.equal(mime(response), "text/html", `${path}: ${mime(response)}`);
    assertHeaders(response, rules, path);
    bodies.push(await response.text());
  }
  // Nor is a picture's address that names none yet, or Cloudflare would answer that for hours after a deploy brings it.
  const none = await get(origin, `${missing}.svg`);
  assert.equal(none.status, 404, `${missing}.svg: HTTP ${none.status}`);
  assertHeaders(none, rules, `${missing}.svg`);
  await none.body?.cancel();
  const [html, home, unit, layer, about] = bodies;
  assert.ok(html.includes('id="app"') && html.includes('<div class="summary">'), `${missing} is not the app's index.html with its summary`);
  for (const [i, body] of bodies.entries()) assert.deepEqual(assetRefs(body), assetRefs(html), `${paths[i]} is another build's page than ${missing}`);
  // Each page's own words, title and one canonical address; and whether it asks to be indexed.
  assert.ok(home.includes(`<title>${HOME_TITLE}</title>`), `/ isn't titled "${HOME_TITLE}"`);
  assert.deepEqual(canonicals(home), [`${SITE_ORIGIN}/`], "/: its canonical link");
  assert.match(summaryText(home), /The MLP neurons the labeller was surest of .*L\d+n\d+/, "/ lists no MLP neurons in its words: unfurl.js isn't running there, or couldn't read the catalog");
  assert.deepEqual(canonicals(about), [`${SITE_ORIGIN}/about`], "/about: its canonical link");
  assert.ok(about.includes("<title>About · Neuron Lens</title>") && summaryText(about).length > 3000, "/about doesn't carry the About page (the build's about.html)");
  assert.deepEqual(canonicals(layer), [`${SITE_ORIGIN}${LAYER}`], `${LAYER}: its canonical link`);
  assert.ok(layer.includes("<title>Gemma 4 12B layer 33 attention heads · Neuron Lens</title>"), `${LAYER} isn't titled as its layer's heads`);
  assert.ok(layer.includes(`href="/gemma-4-12b/L33/Q0"`), `${LAYER}'s words don't link its heads (as Q heads)`);
  assert.match(robotsOf(layer) ?? "", /^index, follow/, `${LAYER} asks not to be indexed`);
  // A unit's address carries its words in its head, for link previews, and in its body, for readers that run no script
  // (scripts/site/unfurl.js, which runs at Cloudflare and reads the catalog): its title as the explorer sets it, the
  // preview's heading and lines, its layer's colour, and its labels and links. Its headers were checked above.
  const EMBED = /<script id="discord:component-embed" type="application\/json">([\s\S]*?)<\/script>/;
  assert.deepEqual(canonicals(unit), [`${SITE_ORIGIN}${UNIT}`], `${UNIT}: its canonical link`);
  assert.match(summaryText(unit), /^Neuron Lens › Qwen3-8B › Layer 8 L8n344: .+Fires on .+Labels by Claude Haiku 5\.5/, `${UNIT}'s body doesn't carry its words`);
  const easiest = units.models["qwen3-8b"]?.neurons["8"]?.includes(344);
  assert.match(robotsOf(unit) ?? "", easiest ? /^index, follow/ : /^noindex, follow$/, `${UNIT}: robots ${robotsOf(unit)}, where it is ${easiest ? "" : "not "}among the easiest`);
  // Each fits a search result: Bing flags a title past 70 characters and a description past 160 (unfurl.js, meta.ts).
  for (const [i, body] of [home, unit, layer, about].entries()) {
    const path = ["/", UNIT, LAYER, "/about"][i];
    assert.ok(titleOf(body).length <= 70, `${path}: its title is ${titleOf(body).length} characters, over 70: ${titleOf(body)}`);
    assert.ok(descriptionOf(body).length >= 25 && descriptionOf(body).length <= 160, `${path}: its description is ${descriptionOf(body).length} characters, not 25 to 160: ${descriptionOf(body)}`);
  }
  // An address that names no view is the missing page with a 404, and nothing else is served under /.well-known/; the
  // drowse.ai links the router still reads answer 200, and the Guide is the build's own page.
  // (An address in a form since renamed that names nothing is missing as it is, not moved first. A block's letters are
  // read in their case, and a unit's must be of a kind its layer has: K and Q neurons, Q and KV heads at a softmax layer,
  // QK neurons, V and QK heads at a DeltaNet layer.)
  for (const path of ["/qwen3-8b/L8/n99999", "/qwen3-8b/L8/mlp99999", "/qwen3-8b/L99", "/gemma-4-12b/L3/x", "/airflow", "/Qwen3-8B/L8/n344", "/.well-known/mcp.json",
    "/qwen3-8b/L8/ov4096", "/qwen3-8b/L20/k1024", "/qwen3-8b/L20/q4096", "/qwen3-8b/L20/KV8", "/qwen3-8b/qk", "/qwen3-8b/L8/qk0", "/qwen3-8b/experts", "/qwen3-8b/tokens/x",
    "/qwen3.5-2b/L0/Q0", "/qwen3.5-2b/L3/V0", "/qwen3.5-2b/L0/KV0", "/qwen3.5-2b/L0/k5", "/qwen3-8b/L20/V17", "/qwen3-8b/L20/h99", "/qwen3-8b/L20/Q99", "/qwen3-8b/L8/N0", "/qwen3-8b/L8/MLP0",
    "/qwen3-8b/L8/QK0", "/qwen3.5-2b/L3/QK0", "/qwen3.5-2b/L0/QK16", "/qwen3-30b-a3b/L24/Mlp17", "/qwen3-30b-a3b/L24/e999"]) {
    const response = await get(origin, path);
    assert.equal(response.status, 404, `${path}: HTTP ${response.status}, not 404`);
    await response.body?.cancel();
  }
  // Every view the router reads answers 200: each kind of unit, its lists, and the tokens, which the worker has no words for.
  for (const path of ["/neurons?model=qwen3-8b&layer=8&neuron=344", "/?model=gemma-4-12b", "/qwen3-8b/tokens", "/qwen3-8b/tokens/9625",
    "/qwen3-8b/k", "/qwen3-8b/L20/q", "/qwen3-8b/L20/k17", "/qwen3-8b/L20/q17", "/qwen3-8b/L20/KV7", "/qwen3-8b/L8/ov700", "/qwen3.5-2b/L3/q440",
    "/qwen3.5-2b/ov", "/qwen3.5-2b/L10/ov", "/qwen3.5-2b/L10/ov371", "/olmicro-275m-base/qk", "/olmicro-275m-base/L7/qk440",
    "/qwen3-30b-a3b/experts", "/qwen3-30b-a3b/L24/N17", "/qwen3.5-35b-a3b/L20/N200", "/qwen3-8b/L8/mlp344", "/qwen3-30b-a3b/L24/mlp17", "/olmicro-275m-base/L7/QK3", "/qwen3-8b/L20/Q17", "/qwen3.5-2b/L0/V3"]) {
    const response = await get(origin, path);
    assert.equal(response.status, 200, `${path}: HTTP ${response.status}, though the router reads it`);
    await response.body?.cancel();
  }
  // An address in a form since renamed (an OV neuron's a<k>, a QK neuron's q<k> where its layer has no Q neurons, a head's
  // h<k>, an expert's MLP<k> and e<k>, the levels attn and query) is moved for good to its name now, its query kept, before the page is read
  // (unfurl.js, renamed); a HEAD too. A head's letter is its layer's kind: Q at a softmax layer, V at a DeltaNet layer.
  for (const [path, now] of [["/qwen3-30b-a3b/L24/MLP17", "/qwen3-30b-a3b/L24/N17"],
    ["/qwen3.5-2b/attn", "/qwen3.5-2b/ov"], ["/qwen3.5-2b/L10/attn", "/qwen3.5-2b/L10/ov"], ["/qwen3.5-2b/L10/a371?head", "/qwen3.5-2b/L10/ov371?head"],
    ["/olmicro-275m-base/query", "/olmicro-275m-base/qk"], ["/olmicro-275m-base/L7/q440", "/olmicro-275m-base/L7/qk440"],
    ["/qwen3-8b/L20/h17", "/qwen3-8b/L20/Q17"], ["/gemma-4-12b/L35/h14?graph", "/gemma-4-12b/L35/Q14?graph"],
    ["/qwen3.5-2b/L0/h3", "/qwen3.5-2b/L0/V3"], ["/qwen3.5-2b/L3/h3", "/qwen3.5-2b/L3/Q3"],
    ["/qwen3-30b-a3b/L24/e17", "/qwen3-30b-a3b/L24/N17"], ["/qwen3.5-35b-a3b/L20/e200", "/qwen3.5-35b-a3b/L20/N200"]]) {
    for (const method of ["GET", "HEAD"]) {
      const response = await fetch(new URL(path, origin), { method, redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(30_000) });
      assert.equal(response.status, 301, `${method} ${path}: HTTP ${response.status}, not 301 to ${now}`);
      assert.equal(new URL(response.headers.get("location") ?? "", new URL(path, origin)).href, new URL(now, origin).href, `${method} ${path}: moved to ${response.headers.get("location")}, not ${now}`);
      await response.body?.cancel();
    }
  }
  const guide = await get(origin, "/guide");
  assert.equal(guide.status, 200, `/guide: HTTP ${guide.status}`);
  assert.ok((await guide.text()).includes("<title>Guide · Neuron Lens</title>"), "/guide doesn't carry the Guide (the build's guide.html)");
  // Discord's component embed (unfurl.js): a data block in the head, held here to what Discord documents, since it
  // shows no preview at all for one it can't take: one Container, the kinds of component it allows with their keys
  // and no others, at most 3,000 bytes as written and 40 components.
  // (While it is being tried, only the address with ?discord carries it.)
  const tried = unit.match(EMBED) ? unit : await (await get(origin, `${UNIT}?discord`)).text(), embedded = tried.match(EMBED);
  assert.ok(embedded && tried.indexOf(embedded[0]) < tried.indexOf("</head>"), `${UNIT} carries no Discord component embed in its head, with ?discord or without`);
  console.log(`      ${UNIT}'s Discord embed: ${tried === unit ? "on every share" : "only with ?discord"}, ${Buffer.byteLength(embedded[1])} bytes`);
  assert.ok(Buffer.byteLength(embedded[1]) <= 3000, `${UNIT}'s Discord embed is ${Buffer.byteLength(embedded[1])} bytes: over Discord's 3,000`);
  const embed = JSON.parse(embedded[1]), KEYS = { 17: ["type", "accent_color", "components"], 10: ["type", "content"], 12: ["type", "items"], 14: ["type", "spacing", "divider"], 1: ["type", "components"], 2: ["type", "style", "label", "url"] };
  let components = 0;
  const hold = (part) => {
    components += 1;
    assert.ok(KEYS[part.type], `${UNIT}'s Discord embed has a component of type ${part.type}, which Discord doesn't allow there`);
    for (const key of Object.keys(part)) assert.ok(KEYS[part.type].includes(key), `${UNIT}'s Discord embed has "${key}" on a component of type ${part.type}`);
    for (const child of part.components ?? []) hold(child);
  };
  assert.deepEqual(Object.keys(embed), ["component"], `${UNIT}'s Discord embed isn't one component`);
  assert.equal(embed.component.type, 17, `${UNIT}'s Discord embed isn't a Container`);
  hold(embed.component);
  assert.ok(components <= 40, `${UNIT}'s Discord embed has ${components} components: over Discord's 40`);
  assert.ok(embed.component.components.some((part) => part.type === 10 && part.content.includes("**L8n344**")), `${UNIT}'s Discord embed doesn't name its unit`);
  // The embed's own picture: the card of the unit's connections where the project draws them, else as the page's.
  const pictured = new URL(embed.component.components.find((part) => part.type === 12)?.items[0].media.url ?? "about:blank");
  assert.ok(["/card.webp", `/card${UNIT}.webp`, `/card/circuit${UNIT}.webp`].includes(pictured.pathname), `${UNIT}'s Discord embed pictures ${pictured.href}, which is none of its cards`);
  const circuit = await get(pictured.origin, pictured.pathname + pictured.search), circuitBytes = Buffer.from(await circuit.arrayBuffer());
  assert.ok(circuit.status === 200 && mime(circuit) === "image/webp" && startsWith(circuitBytes, "RIFF") && startsWith(circuitBytes, "WEBP", 8), `${pictured.pathname}: HTTP ${circuit.status} ${mime(circuit)}, not a WebP`);
  assert.match(unit, /<title>L8n344 · [^<]+ · Qwen3-8B · Neuron Lens<\/title>/, `${UNIT} isn't titled with its unit: scripts/site/unfurl.js isn't running there, or couldn't read the catalog`);
  assert.match(unit, /<meta property="og:title" content="L8n344 · [^"]+"/, `${UNIT}: its link preview isn't headed with its unit`);
  assert.match(unit, /<meta property="og:description" content="Qwen3-8B · layer 8 of 35 · association layers · [^"]+Labels by Claude Haiku 5\.5"/, `${UNIT}: its link preview doesn't describe its unit`);
  assert.notEqual(unit.match(/<meta name="theme-color" content="([^"]+)">/)?.[1], html.match(/<meta name="theme-color" content="([^"]+)">/)?.[1], `${UNIT}: its link preview has the site's colour, not its layer's`);
  // Its picture, for a link preview, is its own card where the project draws them (unfurl.js, "the picture": a hosted
  // browser photographs the unit's address with ?card, once, and the photograph is kept), and the site's card where it
  // doesn't. Either way /card/<its address>.webp answers with a WebP: the unit's card, kept for good, or the site's for
  // now. Any other reader (a crawler, as this check's own fetch above) is named the site's card, so it draws nothing.
  const ogImage = (page) => page.match(/<meta property="og:image" content="([^"]+)"/)?.[1];
  assert.equal(ogImage(unit), ogImage(html), `${UNIT} names a crawler ${ogImage(unit)}, not the site's card: a crawl would have the hosted browser draw every unit`);
  const preview = await (await get(origin, UNIT, PREVIEW)).text();
  const drawsCards = ogImage(preview) !== ogImage(html), shown = new URL(drawsCards ? ogImage(preview) : `/card${UNIT}.webp`, origin);
  if (drawsCards) {
    assert.equal(shown.pathname, `/card${UNIT}.webp`, `${UNIT}'s og:image (${shown.pathname}) is neither the site's card nor its own`);
    assert.ok(shown.searchParams.get("v"), `${UNIT}'s og:image (${shown.pathname + shown.search}) carries no version (?v=), so a link preview can go on showing an old card under it`);
  }
  const picture = await get(origin, shown.pathname + shown.search, PREVIEW), pictureBytes = Buffer.from(await picture.arrayBuffer());
  assert.equal(picture.status, 200, `${shown.pathname}: HTTP ${picture.status}`);
  assert.ok(mime(picture) === "image/webp" && startsWith(pictureBytes, "RIFF") && startsWith(pictureBytes, "WEBP", 8), `${shown.pathname}: not a WebP (${mime(picture)})`);
  const cached = picture.headers.get("cache-control") ?? "", kept = /\bimmutable\b/.test(cached);
  assert.ok(kept || cached === "no-store", `${shown.pathname}: cache-control ${cached || "(none)"} is neither a kept card's nor the stand-in's`);
  console.log(`      ${UNIT}'s picture: ${kept ? "its own card" : drawsCards ? "the site's card for now (its own wasn't drawn in time; ask again)" : "the site's card (the project isn't set up to draw unit cards)"}`);
  // The CSP allows no inline script: anything injected into the page (Cloudflare's analytics beacon,
  // Rocket Loader, email obfuscation) would be blocked, so the zone must leave HTML alone. The JSON-LD
  // is a data block, which never runs.
  const inline = [...html.matchAll(/<script\b(?![^>]*\bsrc=)(?![^>]*\btype="application\/ld\+json")[^>]*>/gi)];
  assert.equal(inline.length, 0, `/ has ${inline.length} inline script(s), which the CSP blocks`);
  assert.ok(html.includes('<script type="application/ld+json">'), "/ has no JSON-LD");
  const card = html.match(/<meta property="og:image" content="([^"]+)"/)?.[1];
  assert.ok(card && SITE_FILES.some(([path]) => new URL(card).pathname === path), `/'s og:image (${card}) is none of the site's files`);
  // The image a link preview fetches, at the address the page names (with its version, scripts/site/meta.ts),
  // through the edge as a preview would get it: it must be the card that version names, and the build's card.
  const named = new URL(card), image = await get(origin, named.pathname + named.search);
  assert.equal(image.status, 200, `/'s og:image (${named.pathname + named.search}): HTTP ${image.status}`);
  const bytes = Buffer.from(await image.arrayBuffer());
  const version = createHash("sha256").update(bytes).digest("hex").slice(0, 10), named_v = named.searchParams.get("v");
  assert.ok(named_v, `/'s og:image (${named.pathname + named.search}) carries no version (?v=), so a link preview can go on showing an old card under it`);
  assert.equal(named_v, version, `/'s og:image (${named.pathname + named.search}) serves a card whose version is ${version} (cf-cache-status ${image.headers.get("cf-cache-status")}): the edge has an old copy, or the page names another card`);
  if (buildDir) assert.ok(bytes.equals(await readFile(resolve(buildDir, named.pathname.slice(1)))), `/'s og:image differs from ${buildDir}'s card`);
  const refs = assetRefs(html);
  assert.ok(refs.some((ref) => ref.endsWith(".js")), "/ references no /assets/*.js");

  if (buildDir) {
    const local = assetRefs(await readFile(resolve(buildDir, "index.html"), "utf8"));
    assert.deepEqual(refs, local, `the live / is another build than ${buildDir} (its assets differ)`);
  }
  return html;
}

// What the site serves about itself: the mark and the card (public/, drawn by scripts/site/render.mjs)
// and what scripts/site/meta.ts writes into the build.
const SITE_FILES = [
  ["/favicon.svg", ["image/svg+xml"]],
  ["/favicon.ico", ["image/x-icon", "image/vnd.microsoft.icon"]],
  ["/apple-touch-icon.png", ["image/png"]],
  ["/icon-192.png", ["image/png"]],
  ["/icon-512.png", ["image/png"]],
  ["/icon-maskable-512.png", ["image/png"]],
  ["/card.webp", ["image/webp"]],
  ["/card-daughter.webp", ["image/webp"]],
  ["/daughter.svg", ["image/svg+xml"]],
  ["/daughter.png", ["image/png"]],
  ["/daughter-touch.png", ["image/png"]],
  ["/manifest.webmanifest", ["application/manifest+json"]],
  ["/llms.txt", ["text/plain", "text/markdown"]],
  ["/sitemap.xml", ["application/xml", "text/xml"]],
  ["/sitemap-pages.xml", ["application/xml", "text/xml"]],
  ...Object.keys(units.models).map((id) => [`/sitemap-${id}.xml`, ["application/xml", "text/xml"]]),
];

export async function checkAssets(origin, rules, html, buildDir) {
  const refs = assetRefs(html);
  for (const ext of [".js", ".css"]) {
    const path = refs.find((ref) => ref.endsWith(ext));
    if (!path) continue;
    const response = await get(origin, path);
    assert.equal(response.status, 200, `${path}: HTTP ${response.status}`);
    assert.ok(ext === ".js" ? ["text/javascript", "application/javascript"].includes(mime(response)) : mime(response) === "text/css", `${path}: ${mime(response)}`);
    assert.match(response.headers.get("cache-control") ?? "", /\bimmutable\b/, `${path}: not immutable`);
    assertHeaders(response, rules, path);
    assert.ok((await response.arrayBuffer()).byteLength > 0, `${path} is empty`);
  }
  const theme = await get(origin, "/theme-preflight.js");
  assert.equal(theme.status, 200, `/theme-preflight.js: HTTP ${theme.status}`);
  assert.ok(["text/javascript", "application/javascript"].includes(mime(theme)), `/theme-preflight.js: ${mime(theme)}`);
  assertHeaders(theme, rules, "/theme-preflight.js");
  await theme.body?.cancel();

  const robots = await get(origin, "/robots.txt");
  assert.equal(robots.status, 200, `/robots.txt: HTTP ${robots.status}`);
  assertHeaders(robots, rules, "/robots.txt");
  assert.equal(await robots.text(), await readFile(resolve(root, "public/robots.txt"), "utf8"), "/robots.txt differs from public/robots.txt");

  for (const [path, types] of SITE_FILES) {
    const response = await get(origin, path);
    assert.equal(response.status, 200, `${path}: HTTP ${response.status}`);
    assert.ok(types.includes(mime(response)), `${path}: ${mime(response)}`);
    if (path.endsWith(".txt")) assert.match(response.headers.get("content-type") ?? "", /charset=utf-8/i, `${path}: not UTF-8`);
    assertHeaders(response, rules, path);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (buildDir) assert.ok(bytes.equals(await readFile(resolve(buildDir, path.slice(1)))), `${path} differs from ${buildDir}`);
    else assert.ok(bytes.length > 0, `${path} is empty`);
  }
}

// ---------- the catalog, on R2 under the builds src/lib/catalog.json names

// `catalog` (imported above as the explorer imports it, src/lib/data.ts) is the site's own record of where its catalog is.
const IMMUTABLE = "public, max-age=31536000, immutable";
const FORMAT = 5;
/** A catalog file as the site fetches it: across origins, from the page at `site`. */
const getData = (site, path, headers = {}) => get(catalog.origin, path, { Origin: site, ...headers });
const builds = { ...catalog.builds, ...(catalog.lineage ? { lineage: catalog.lineage } : {}) };
const manifests = new Map();
/** A build's manifest, `/<model>/<build>.json`: each of its files' paths to its object. Checked as the site reads it. */
async function manifestOf(site, set) {
  if (!manifests.has(set)) {
    const path = `/${set}/${builds[set]}.json`;
    const response = await getData(site, path);
    assert.equal(response.status, 200, `${catalog.origin}${path}: HTTP ${response.status}`);
    assert.equal(mime(response), "application/json", `${path}: ${mime(response)}`);
    assertDataHeaders(response, site, path);
    manifests.set(set, await response.json());
  }
  return manifests.get(set);
}
/** A file of a build (a model's, or the lineage's), as a path on the data origin: the object its manifest names. */
async function dataPath(site, set, file) {
  const object = (await manifestOf(site, set))[file];
  assert.ok(object, `${set}'s build ${builds[set]} has no ${file}`);
  return `/o/${object}`;
}

/** A build's file is open to any page (CORS: the catalog is public) and cached for good, since a build never changes. */
function assertDataHeaders(response, site, path) {
  assert.equal(response.headers.get("access-control-allow-origin"), "*", `${catalog.origin}${path}: Access-Control-Allow-Origin ${response.headers.get("access-control-allow-origin")}, expected *`);
  assert.equal(response.headers.get("cache-control"), IMMUTABLE, `${catalog.origin}${path}: Cache-Control ${response.headers.get("cache-control")}`);
}

// The MCP server at /mcp (scripts/site/mcp.js): a client of the earlier revisions (initialize, then tools/list, as
// Claude's and ChatGPT's connectors are) and one of 2026-07-28 (stateless: version and headers on every request) both
// reach the same tools; and its Server Card and the site's AI Catalog name it.
export async function checkMcp(origin) {
  const post = async (body, headers = {}) => {
    const response = await fetch(new URL("/mcp", origin), { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(30_000) });
    assert.equal(mime(response), "application/json", `/mcp ${body.method}: ${response.status} ${mime(response)}`);
    return { status: response.status, body: await response.json() };
  };
  let r = await post({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "verify-deployment", version: "1" } } });
  assert.equal(r.body.result?.protocolVersion, "2025-11-25", `/mcp initialize: ${JSON.stringify(r.body).slice(0, 200)}`);
  r = await post({ jsonrpc: "2.0", id: 2, method: "tools/list" }, { "mcp-protocol-version": "2025-11-25" });
  const names = (r.body.result?.tools ?? []).map((tool) => tool.name);
  assert.deepEqual(names, ["list_models", "search_units", "get_unit", "get_layer"], `/mcp tools/list: ${names.join(", ")}`);
  const meta = { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientInfo": { name: "verify-deployment", version: "1" }, "io.modelcontextprotocol/clientCapabilities": {} };
  r = await post({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "get_unit", arguments: { model: "qwen3-8b", layer: 8, index: 344 }, _meta: meta } }, { "mcp-protocol-version": "2026-07-28", "mcp-method": "tools/call", "mcp-name": "get_unit" });
  assert.equal(r.status, 200, `/mcp tools/call (2026-07-28): HTTP ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
  assert.ok(r.body.result?.resultType === "complete" && !r.body.result.isError && r.body.result.structuredContent?.sides?.[0]?.firesOn, `/mcp tools/call get_unit (2026-07-28) didn't read ${UNIT}: ${JSON.stringify(r.body).slice(0, 300)}`);
  r = await post({ jsonrpc: "2.0", id: 4, method: "tools/list", params: { _meta: meta } }, { "mcp-protocol-version": "2026-07-28" });
  assert.ok(r.status === 400 && r.body.error?.code === -32020, `/mcp tools/list without Mcp-Method (2026-07-28): HTTP ${r.status}, not the 400 HeaderMismatch the revision asks for`);
  const card = await get(origin, "/mcp/server-card");
  assert.equal(card.status, 200, `/mcp/server-card: HTTP ${card.status}`);
  assert.equal(mime(card), "application/mcp-server-card+json", `/mcp/server-card: ${mime(card)}`);
  assert.equal((await card.json()).remotes?.[0]?.url, new URL("/mcp", SITE_ORIGIN).href, "/mcp/server-card doesn't name the MCP endpoint");
  const listing = await get(origin, "/.well-known/ai-catalog.json");
  assert.equal(listing.status, 200, `/.well-known/ai-catalog.json: HTTP ${listing.status}`);
  assert.ok((await listing.json()).entries?.some((entry) => entry.type === "application/mcp-server-card+json"), "/.well-known/ai-catalog.json names no MCP Server Card");
  // The API catalog (RFC 9727): a Linkset naming the MCP server and its card, and a Link to itself, on a HEAD too.
  const apis = await get(origin, "/.well-known/api-catalog");
  assert.equal(apis.status, 200, `/.well-known/api-catalog: HTTP ${apis.status}`);
  assert.equal(mime(apis), "application/linkset+json", `/.well-known/api-catalog: ${mime(apis)}`);
  const [api] = (await apis.json()).linkset ?? [];
  assert.ok(api?.anchor === new URL("/mcp", SITE_ORIGIN).href && api["service-desc"]?.[0]?.href === new URL("/mcp/server-card", SITE_ORIGIN).href, "/.well-known/api-catalog doesn't name the MCP server and its Server Card");
  const head = await fetch(new URL("/.well-known/api-catalog", origin), { method: "HEAD", signal: AbortSignal.timeout(30_000) });
  assert.match(head.headers.get("link") ?? "", /rel="api-catalog"/, "/.well-known/api-catalog: a HEAD carries no Link with rel=\"api-catalog\"");
}

export async function checkData(site, rules) {
  const csp = [...headersFor(rules, "/")].find(([name]) => name.toLowerCase() === "content-security-policy")?.[1] ?? "";
  const connect = (csp.match(/connect-src ([^;]*)/)?.[1] ?? "").split(/\s+/);
  assert.ok(connect.includes(catalog.origin), `public/_headers: connect-src doesn't allow the catalog's origin ${catalog.origin}`);
  for (const model of Object.keys(catalog.builds)) {
    assert.ok(catalog.builds[model], `src/lib/catalog.json names no build for ${model}`);
    const path = await dataPath(site, model, "index.json");
    const response = await getData(site, path);
    assert.equal(response.status, 200, `${catalog.origin}${path}: HTTP ${response.status}`);
    assert.equal(mime(response), "application/json", `${path}: ${mime(response)}`);
    assertDataHeaders(response, site, path);
    const index = await response.json();
    assert.equal(index.id, model, `${path} names model ${index.id}`);
    assert.equal(index.format, FORMAT, `${path} is in format ${index.format}: the site reads ${FORMAT} (scripts/catalog/FORMAT.md)`);
    // Each kind of unit the model's profile gives it, in the layers it gives it to.
    const { shape } = MODELS[model];
    for (const site of Object.keys(shape[0].units).filter((site) => shape.some((layer) => layer.units[site]))) {
      assert.deepEqual(index.sites[site]?.layers.map((layer) => layer?.units ?? 0), shape.map((layer) => layer.units[site]), `${path}: its ${site} units by layer`);
    }
    // An unlabelled model curates no neurons: its layers list them all.
    assert.ok(index.sites.mlp.easiest.length > 0 || index.labelled === false, `${path} lists no neurons`);
  }
  // The pruned pairs' neuron links (scripts/neurons/lineage.py), a build of their own: the index, and a record of each file by range.
  if (catalog.lineage) {
    const path = await dataPath(site, "lineage", "index.json");
    const response = await getData(site, path);
    assert.equal(response.status, 200, `${catalog.origin}${path}: HTTP ${response.status}`);
    assertDataHeaders(response, site, path);
    const { record, models } = await response.json();
    // A file for each kind of a model's neurons that keeps its indices.
    const files = Object.entries(models).flatMap(([model, { sites }]) => Object.keys(sites).map((site) => `${model}/${site}.bin`));
    for (const name of files) {
      const file = await dataPath(site, "lineage", name);
      const part = await getData(site, file, { Range: `bytes=0-${record - 1}` });
      assert.equal(part.status, 206, `${file}: HTTP ${part.status} to a Range request, expected 206`);
      assert.equal((await part.arrayBuffer()).byteLength, record, `${file}: a record isn't ${record} bytes`);
      assertDataHeaders(part, site, file);
    }
  }
  // The edge keeps a file with the headers of the answer that filled its cache, so CORS must be on
  // every answer, asked with an Origin or not: R2 does that when the bucket's CORS allows any origin.
  // Twice with no Origin, the second from the edge's cache, each must carry it.
  const cached = await dataPath(site, "qwen3-8b", "head/L08/links.bin");
  for (let i = 0; i < 2; i += 1) {
    const response = await get(catalog.origin, cached, { Range: "bytes=0-15" });
    await response.body?.cancel();
    assert.equal(response.headers.get("access-control-allow-origin"), "*",
      `${cached} (${response.headers.get("cf-cache-status")}, asked with no Origin): no Access-Control-Allow-Origin: *; the bucket's CORS must allow any origin (scripts/catalog/cors.json), and the hostname's cache be purged after a change`);
  }
  const missing = `/o/missing-${crypto.randomUUID().slice(0, 8)}.json`;
  const gone = await getData(site, missing);
  await gone.body?.cancel();
  assert.equal(gone.status, 404, `${missing}: HTTP ${gone.status}, expected 404`);
  // A browser that doesn't count a single range as a simple header asks first.
  const preflight = await fetch(new URL(cached, catalog.origin), {
    method: "OPTIONS", headers: { Origin: site, "Access-Control-Request-Method": "GET", "Access-Control-Request-Headers": "range" }, signal: AbortSignal.timeout(30_000),
  });
  await preflight.body?.cancel();
  assert.ok(preflight.ok, `a preflight for a range: HTTP ${preflight.status}`);
  assert.ok(["*", site].includes(preflight.headers.get("access-control-allow-origin") ?? ""), "a preflight for a range: Access-Control-Allow-Origin");
  assert.match(preflight.headers.get("access-control-allow-headers") ?? "", /\brange\b/i, "a preflight for a range: Range isn't allowed");
  // Its robots.txt keeps crawlers out, but lets Google's and Bing's read what the pages they draw read
  // (scripts/catalog/robots.txt, which deploy.sh puts up; asked past the edge's copy, which follows within four hours).
  const robots = await get(catalog.origin, `/robots.txt?verify=${Date.now()}`);
  assert.equal(robots.status, 200, `${catalog.origin}/robots.txt: HTTP ${robots.status}`);
  assert.equal(await robots.text(), await readFile(resolve(root, "scripts/catalog/robots.txt"), "utf8"), `${catalog.origin}/robots.txt differs from scripts/catalog/robots.txt (scripts/deploy.sh puts it up)`);
  // And what they read there is no search result: the zone's Transform Rule marks every answer of the host noindex.
  assert.match(robots.headers.get("x-robots-tag") ?? "", /\bnoindex\b/, `${catalog.origin} answers without X-Robots-Tag: noindex (the zone's Response Header Transform Rule; AGENTS.md, On R2)`);
}

/** One image and one sound, cut from their packs by HTTP range as the explorer does. */
export async function checkMediaRanges(site) {
  for (const [modality, looks] of [
    ["image", (bytes) => startsWith(bytes, "RIFF") && startsWith(bytes, "WEBP", 8)],
    ["audio", (bytes) => startsWith(bytes, "ID3") || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)],
  ]) {
    // hosted.json (scripts/neurons/media.py) maps each shown document to [pack, offset, length].
    const hosted = (await manifestOf(site, "gemma-4-12b"))[`media/${modality}/hosted.json`];
    let range = [0, 0, 1024];
    let checkBytes = false;
    if (hosted) {
      const map = await getData(site, `/o/${hosted}`);
      assert.equal(map.status, 200, `/o/${hosted} (media/${modality}/hosted.json): HTTP ${map.status}`);
      const first = Object.values(await map.json()).find(([pack]) => pack === 0);
      if (first) [range, checkBytes] = [first, true];
    }
    const [pack, offset, length] = range;
    const path = await dataPath(site, "gemma-4-12b", `media/${modality}/p${String(pack).padStart(3, "0")}.bin`);
    const response = await getData(site, path, { Range: `bytes=${offset}-${offset + length - 1}` });
    assert.equal(response.status, 206, `${path}: HTTP ${response.status} to a Range request, expected 206`);
    assert.match(response.headers.get("content-range") ?? "", new RegExp(`^bytes ${offset}-${offset + length - 1}/\\d+$`), `${path}: Content-Range`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    assert.equal(bytes.length, length, `${path}: ${bytes.length} bytes for a range of ${length}`);
    if (checkBytes) assert.ok(looks(bytes), `${path}: the bytes at ${offset} aren't a ${modality === "image" ? "WebP" : "MP3"}`);
    assertDataHeaders(response, site, path);
  }
}

/** A unit of each kind as the explorer reads it: its record from links.bin, then its detail from the pack that names. */
export async function checkUnitRanges(origin) {
  const read = async (path, offset, length) => {
    const response = await getData(origin, path, { Range: `bytes=${offset}-${offset + length - 1}` });
    assert.equal(response.status, 206, `${path}: HTTP ${response.status} to a Range request, expected 206`);
    assert.match(response.headers.get("content-range") ?? "", new RegExp(`^bytes ${offset}-${offset + length - 1}/\\d+$`), `${path}: Content-Range`);
    const bytes = Buffer.from(await response.arrayBuffer());
    assert.equal(bytes.length, length, `${path}: ${bytes.length} bytes for a range of ${length}`);
    assertDataHeaders(response, origin, path);
    return bytes;
  };
  for (const [model, site, layer, unit] of [["qwen3-8b", "mlp", 8, 344], ["qwen3-8b", "k", 20, 17], ["qwen3-8b", "q", 20, 17], ["qwen3-8b", "ov", 8, 700], ["qwen3-8b", "head", 20, 17],
    ["gemma-4-12b", "mlp", 33, 12225], ["qwen3.5-2b", "qk", 0, 5]]) {
    const { sites } = await (await getData(origin, await dataPath(origin, model, "index.json"))).json();
    const folder = `${site}/L${String(layer).padStart(2, "0")}`, { record: width } = sites[site].layers[layer], name = `${model} L${layer} ${site} ${unit}`;
    const record = await read(await dataPath(origin, model, `${folder}/links.bin`), unit * width, width);
    const [pack, offset, length] = [record.readUInt16LE(2), record.readUInt32LE(4), record.readUInt32LE(8)];
    assert.ok(length > 0, `${name}: its record names no detail`);
    const detail = JSON.parse(inflateSync(await read(await dataPath(origin, model, `${folder}/units-${String(pack).padStart(2, "0")}.bin`), offset, length)).toString("utf8"));
    assert.equal(detail.unit, unit, `${name}: its record leads to unit ${detail.unit}`);
    assert.ok(record[12] > 0, `${name}: its record names no connection`);
  }
}

// ---------- Browser smoke

// A Gemma 4 MLP neuron whose top images and sounds include ones this site hosts, while the site shows Gemma 4's media
// (models.ts); without them, the smoke checks the card and the CSP alone.
const MEDIA = (MODELS["gemma-4-12b"]?.media.length ?? 0) > 0;
const SMOKE_PATH = "/gemma-4-12b/L33/n12225";
const IMAGE = 'img[src^="blob:"]';
const AUDIO = 'audio[src^="blob:"]';
// A clip from a media pack, not the optimised sound (made in the page as a WAV).
const PLAY_BUTTON = /^play (?!the sound optimised)/i;
// A unit's link card and the mark it sets once drawn.
const CARD_PATH = `${UNIT}?card`;
const CARD_DRAWN = '[data-card="drawn"]';

export async function browserSmoke(origin) {
  const { chromium } = await import("@playwright/test");
  const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
  const problems = [];
  try {
    const page = await browser.newPage();
    await page.addInitScript(() => {
      const w = /** @type {any} */ (window);
      w.__csp = [];
      w.__plays = [];
      document.addEventListener("securitypolicyviolation", (event) => w.__csp.push(`${event.effectiveDirective} blocked ${event.blockedURI || "inline"}`));
      // Sounds may play from elements outside the document (new Audio()), so note every play().
      const play = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function () {
        w.__plays.push(this);
        return play.call(this);
      };
    });
    const consoleErrors = [];
    page.on("console", (message) => { if (message.type() === "error") consoleErrors.push(message.text()); });
    page.on("pageerror", (error) => problems.push(`uncaught: ${error.message}`));

    if (MEDIA) {
      await mediaSmoke(page, origin, problems);
      for (const violation of await page.evaluate(() => /** @type {any} */ (window).__csp)) problems.push(`CSP at ${SMOKE_PATH}: ${violation}`);
    }

    // A unit's link card, the page the hosted browser photographs: it says when it is drawn (LinkCard.svelte).
    await page.goto(new URL(CARD_PATH, origin).href, { waitUntil: "load" });
    await page.locator(CARD_DRAWN).waitFor({ state: "attached", timeout: 30_000 }).catch(() => problems.push(`${CARD_PATH} didn't draw its card within 30 s`));
    for (const violation of await page.evaluate(() => /** @type {any} */ (window).__csp)) problems.push(`CSP at ${CARD_PATH}: ${violation}`);
    for (const text of consoleErrors) {
      if (/Content Security Policy|Refused to/i.test(text)) problems.push(`console: ${text}`);
      else console.warn(`  console error (not failing): ${text}`);
    }
  } finally {
    await browser.close();
  }
  assert.equal(problems.length, 0, problems.join("\n"));
}

/** At SMOKE_PATH, an image and a sound load and play from blob: URLs. */
async function mediaSmoke(page, origin, problems) {
  await page.goto(new URL(SMOKE_PATH, origin).href, { waitUntil: "load" });
  await page.waitForFunction(
    (selector) => [...document.querySelectorAll(selector)].some((img) => img.complete && img.naturalWidth > 0),
    IMAGE,
    { timeout: 60_000 },
  ).catch(() => problems.push(`no ${IMAGE} loaded at ${SMOKE_PATH} within 60 s`));

  // A sound: an audio element already in the page, else the first play button. Sound tiles render
  // once their documents load, after the images, so wait for one to appear.
  await page.locator(AUDIO).or(page.getByRole("button", { name: PLAY_BUTTON })).first().waitFor({ timeout: 30_000 }).catch(() => undefined);
  let started = true;
  if (await page.locator(AUDIO).count()) await page.locator(AUDIO).first().evaluate((audio) => { audio.muted = true; return audio.play(); });
  else {
    const button = page.getByRole("button", { name: PLAY_BUTTON }).first();
    if (await button.count()) await button.click();
    else {
      started = false;
      problems.push(`no ${AUDIO} and no play button at ${SMOKE_PATH}`);
    }
  }
  if (started) {
    await page.waitForFunction(
      () => /** @type {any} */ (window).__plays.some((media) => media.src.startsWith("blob:") && !media.error && media.readyState >= 2 && media.currentTime > 0),
      null,
      { timeout: 20_000 },
    ).then(async () => {
      const played = await page.evaluate(() => /** @type {any} */ (window).__plays.map((m) => `${m.duration.toFixed(2)} s`));
      console.log(`      played a sound (${played.join(", ")})`);
    }, async () => {
      const state = await page.evaluate(() => /** @type {any} */ (window).__plays.map((m) => `${m.src.slice(0, 30)} ready=${m.readyState} t=${m.currentTime} error=${m.error?.code ?? "none"}`));
      problems.push(`no blob: sound played within 20 s (${state.join("; ") || "play() never called"})`);
    });
  }
}

// ---------- main

function options(argv) {
  const out = { origin: DEFAULT_ORIGIN, build: null, http: true, browser: true };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--build") out.build = argv[++i];
    else if (arg === "--http-only") out.browser = false;
    else if (arg === "--browser-only") out.http = false;
    else if (arg === "--help" || arg === "-h") { console.log(readUsage()); process.exit(0); }
    else if (arg.startsWith("-")) throw new Error(`unknown option ${arg}`);
    else out.origin = arg;
  }
  const url = new URL(out.origin);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  assert.ok(url.protocol === "https:" || local, "the origin must be https (or a local server)");
  assert.ok(url.pathname === "/" && !url.search && !url.hash, "pass an origin, not a page");
  out.origin = url.origin;
  return out;
}

async function waitForBuild(origin, buildDir, seconds = 120) {
  const local = assetRefs(await readFile(resolve(buildDir, "index.html"), "utf8")).join(" ");
  const served = async (path) => {
    const response = await get(origin, path).catch(() => null);
    return Boolean(response?.ok) && assetRefs(await response.text()).join(" ") === local;
  };
  // Cloudflare's servers change over one by one: a page may come from this build and, a second later, from the last one.
  const until = Date.now() + seconds * 1_000;
  let inRow = 0, said = false;
  while (inRow < 6 && Date.now() < until) {
    const all = (await Promise.all(["/", UNIT, "/about"].map(served))).every(Boolean);
    inRow = all ? inRow + 1 : 0;
    if (!all && !said) { said = true; console.log(`waiting up to ${seconds} s for ${origin} to serve ${buildDir}`); }
    await new Promise((done) => setTimeout(done, 1_000));
  }
}

function readUsage() {
  return "node scripts/verify-deployment.mjs [origin] [--build dist] [--http-only | --browser-only]";
}

async function main() {
  const opts = options(process.argv.slice(2));
  const rules = parseHeadersFile(await readFile(resolve(root, "public/_headers"), "utf8"));
  const steps = [];
  let html = "";
  if (opts.http) {
    steps.push(
      ["HTML and its headers", async () => { html = await checkHtml(opts.origin, rules, opts.build); }],
      ["assets, theme-preflight.js, robots.txt, the site's files", () => checkAssets(opts.origin, rules, html, opts.build)],
      ["the catalog on R2: its builds, CORS, missing files", () => checkData(opts.origin, rules)],
      ["the MCP server, its Server Card, the AI Catalog and the API catalog", () => checkMcp(opts.origin)],
      ...(MEDIA ? [["media packs by range", () => checkMediaRanges(opts.origin)]] : []),
      ["a unit of each kind by range", () => checkUnitRanges(opts.origin)],
    );
  }
  if (opts.browser) steps.push([`browser smoke: ${MEDIA ? "images, a sound, " : ""}a unit's card, no CSP violation`, () => browserSmoke(opts.origin)]);

  // Just after an upload the domain may still serve the last build for a moment.
  if (opts.http && opts.build) await waitForBuild(opts.origin, opts.build);

  let failed = 0;
  for (const [name, run] of steps) {
    try {
      await run();
      console.log(`ok    ${name}`);
    } catch (error) {
      failed += 1;
      console.log(`FAIL  ${name}\n${String(error instanceof Error ? error.message : error).replace(/^/gm, "      ")}`);
    }
  }
  console.log(failed ? `\n${failed} of ${steps.length} failed at ${opts.origin}` : `\nall ${steps.length} passed at ${opts.origin}`);
  process.exitCode = failed ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
