// The words a view's address carries. Every address is served the same index.html and the explorer draws each view in
// the browser, so a reader that runs no script (a link preview, a search crawler, the fetcher of an AI assistant) saw
// only the site's own title and summary whichever view it asked for. This runs at Cloudflare in front of the page, on
// the home page and the addresses under a model only (the build's _routes.json; any other request never reaches it):
// it reads the view from the catalog, as the explorer would, and writes its title, description and (for a unit) layer
// colour into the page's head, and its words into the page's body ("the words of a view", below), with its one
// canonical address and whether it asks to be indexed. A unit is an MLP neuron, a head (a Q head or a V head), an OV
// neuron or a QK neuron; the levels it has no words for yet (a layer's OV neurons and QK neurons, experts, an expert
// and a QK head, tokens) go out as they are. An address under a model that names no view goes out with a 404, and
// /.well-known/ answers 404. An address in a form since renamed (an OV neuron's a<k>, a QK neuron's q<k>, the
// levels attn and query, a head's h<k> and an expert's e<k> or MLP<k>) is moved for good (301) to its name now. Whatever else goes wrong (the catalog slow or changed), the page is served as it is.
//
// Discord also reads a "component embed" from the page's head and lays the preview out from it in place of the title
// and description: the same words in its Markdown (captions in bold, the tokens it fires on as chips, a firing
// quoted with its token marked), the units that drive it and that it drives as links, and buttons to the unit, its
// graph and its layer. Every other platform, and Discord if it won't have the embed, goes by the Open Graph tags.
//
// The picture, for a link preview, is an MLP neuron's or head's own card where the project is set up to draw one (below, "the picture"), and the
// site's card where it isn't, and for an OV neuron or a QK neuron, which LinkCard.svelte doesn't draw: Cloudflare's hosted browser photographs the unit's address with ?card (the explorer's
// LinkCard.svelte), once, and the photograph is kept (in Workers KV) and served from there after.
//
// scripts/site/meta.ts writes this into the build as _worker.js (Pages' advanced mode: one file, no bundling, so it
// can be uploaded in the dashboard as well as by Wrangler), with SITE filled in from src/lib/models.ts and
// src/lib/catalog.json. It must stay one file with no imports.

const SITE = /*SITE*/null;

// A pole's record in a layer's graph.bin and a head's in heads/graph.bin (WIRE and HEAD_WIRE in the catalog's builder):
// how sure the labeller was, its flags, where its detail is, then its title. Both legacy (800/1004) and head-edge
// (992/1772) record widths are accepted, checked against the file's whole size, with what a gated attention's
// OV neurons add (384 bytes to either) and a sparse model's experts (288 to a pole's, 480 to a head's).
const WIRES = new Set([800, 992, 1376, 1280, 1664, 1568, 1856]), HEAD_WIRES = new Set([1004, 1772, 2156, 2252, 2636, 2732]);
const wireCache = new Map();
const UNIT = /^\/([a-z0-9.-]+)\/L(\d{1,2})\/(n|mlp|Q|V|h)(\d{1,6})\/?$/;   // (mlp and h: an MLP neuron's and a head's addresses as they were before)
const WAIT = 2500;                    // ms for the catalog, after which the page goes out as it is
const WIRED = 1200;                   // ms for the names of what an MLP neuron is wired to, after which the embed goes without them
const TITLE = 70, DESCRIPTION = 350;  // bytes: what Discord shows of each
const SNIPPET = 160;                  // bytes: the most of a page's own description a search result shows (Bing flags more)
const PAGE_TITLE = 70;                // characters: the longest page title Bing doesn't flag
const COMPONENT = 3000;               // bytes: the most Discord takes of a component embed, as it is written in the page
const EMBED = true;                   // every unit's page carries Discord's embed (false: only an address with ?discord, for trying a change to it)
const LINKS = 128, PER = 16, ENTRY = 6, DRIVEN = 2, DRIVES = 3;   // a pole's record: where its links start, and which lists (src/lib/data.ts, wireOf)
const SILENT = "near-silent MLP neuron";
const PICTURE = /^\/card(\/circuit)?(\/[a-z0-9.-]+\/L\d{1,2}\/(?:N|mlp|n|Q|V|h)\d{1,6})\.webp$/;
const DRAWN = 4;                      // the card's look or encoding: raise it when either changes, and every card is drawn again
const HEAD_DRAWN = 5;                 // a head's (its ID there took its layer's letter on 2026-12-24)
const DRAW = 7500;                    // ms a picture's request waits to be drawn; past it the site's card goes out, this once
const TAKES = 3000;                   // ms a drawing usually takes, for judging whether a busy browser's turn comes in time
const LAST = 27000;                   // ms a drawing may take from its request, every try and wait and keeping it: waitUntil holds on 30 s past the response, which goes out no sooner
const FAILED = 10 * 60 * 1000;        // ms a failed drawing is remembered, the site's card going out meanwhile, so a unit that can't be drawn isn't tried on every request
const KEEP = 60 * 24 * 3600;          // s a picture is kept: a unit shared again after that is drawn again, and old builds' pictures go by themselves
const BLANK = 16000;                  // bytes: a drawn card is four times this or more; a page photographed before it drew is a tenth
const VERSION = /^\d+(-[0-9a-f]{12}){1,2}$/;   // a picture's version (versionOf): its look, then one build or two
// Link previews, search crawlers, and the fetchers of AI assistants and AI search (some, like Claude-User, ChatGPT-User
// and Perplexity-User, fetch for one person and don't call themselves bots).
const BOTS = /bot|crawl|spider|slurp|preview|facebookexternalhit|facebot|embedly|whatsapp|telegram|slack|discord|twitter|linkedin|skype|iframely|vkshare|pinterest|reddit|applebot|google|bing|duckduck|yandex|baidu|petal|mastodon|bluesky|bsky|headless|lighthouse|ia_archiver|semrush|ahrefs|-user\b|claude|anthropic|chatgpt|openai|oai-|perplexity|ccbot|meta-external|amazonbot|bytespider|cohere|mistral|youbot|duckassist|diffbot|timpibot|you\.com/i;
// Of those, the link previews: the only ones that show a unit's picture, so only they are named it, only for them is KV
// asked whether it is kept, and only their fetch of it has it drawn. Anyone else is named the page's own picture, the
// site's card, so a crawl reads KV not at all (GPTBot's and ClaudeBot's first, on 2026-12-01, read it some 160,000 times
// in a day, past the free plan's 100,000) and draws nothing: on Workers Paid the hosted browser has no daily cap and
// bills by the hour, and image crawlers following every unit's picture (Exa's, Amazonbot, GPTBot) had it draw some
// 50,000 cards a day by 2026-12-14. Only for Discord is KV asked whether the card of its connections is kept.
const PREVIEWS = /preview|facebookexternalhit|facebot|embedly|whatsapp|telegram|slack|discord|twitter|linkedin|skype|iframely|vkshare|pinterest|reddit|mastodon|bluesky|bsky/i;
const SURE = 60;                      // the labeller's confidence (of 100) at which a head's page asks to be indexed

export default {
  async fetch(request, env, context) {
    context.passThroughOnException();
    const url = new URL(request.url);
    if (url.pathname.startsWith("/card/")) return picture(request, env, context, url);
    // The MCP server and its Server Card (mcp.js, joined to this file at build).
    if (url.pathname === "/mcp" || url.pathname === "/mcp/server-card") return mcp(request, url);
    // Under /.well-known/ only the AI Catalog that names the MCP server's card and the API catalog (RFC 9727) that names
    // the server; an agent asking for anything else there gets a plain no, not the app. (The card itself stays at
    // /mcp/server-card: the Server Card extension's discovery advises against putting it under /.well-known/.)
    if (url.pathname.startsWith("/.well-known/")) return url.pathname === "/.well-known/ai-catalog.json" ? aiCatalog() : url.pathname === "/.well-known/api-catalog" ? apiCatalog() : notFound();
    // An address in a form since renamed goes to its name now for good, its query kept (the explorer's router reads the
    // old forms too, for a reader this never reaches).
    const moved = renamed(url.pathname);
    if (moved) return new Response(null, { status: 301, headers: { location: `${moved}${url.search}`, "cache-control": "public, max-age=86400" } });
    const page = await env.ASSETS.fetch(request);
    if (page.status !== 200 || !(page.headers.get("content-type") ?? "").includes("text/html")) return page;
    // The view an address names, read as the explorer's router reads it (src/lib/router.svelte.ts); an address with a
    // model but no such view is the missing page, and says so with its status.
    const hers = daughterAt(url.pathname);
    if (hers) return request.method === "GET" ? rewrite(page, daughterWords(hers), SITE.daughter.picture, null, null) : page;
    const view = url.pathname === "/" ? (url.search ? null : { page: "model", id: SITE.defaultModel, model: SITE.models[SITE.defaultModel], heads: false, home: true }) : viewAt(url.pathname);
    // Any other address is the missing page, said with its status, so a search engine doesn't keep it as a copy of the
    // home page; but for drowse.ai's old links (/, /neurons, /neuron-lens with a query), which the router reads.
    if (!view) return url.pathname === "/" || /^\/(neurons|neuron-lens)\/?$/.test(url.pathname) ? page : lacking(page);
    if (view.page === "missing") return lacking(page);
    if (request.method !== "GET") return page;
    const unit = view.page === "unit" ? view : null;
    // With ?card the address is the card itself, which the hosted browser opens: it needs no words, only to draw soon.
    if (unit && drawable(unit) && url.searchParams.has("card")) return ahead(page, unit, context, url.searchParams.get("card") === "circuit");
    // A person's browser opening the page needs none of the words (the explorer draws the view and sets its own title),
    // and would wait for the catalog to get them, so it gets the page at once. Link previews, crawlers and AI fetchers
    // send no Sec-Fetch-Dest or say what they are (iMessage's says facebookexternalhit and Twitterbot).
    if (request.headers.get("sec-fetch-dest") === "document" && !BOTS.test(request.headers.get("user-agent") ?? "")) return first(page, view, context);
    if (view.page === "level") return page;
    if (!unit) {
      try {
        return rewrite(page, await (view.page === "layer" ? layerWords(view, AbortSignal.timeout(WAIT)) : modelWords(view, AbortSignal.timeout(WAIT))), null, null, null);
      } catch {
        return page;
      }
    }
    try {
      // Discord shows nothing at all for an embed it won't take, so a change to it can be tried on an address of its own first.
      const embedded = EMBED || url.searchParams.has("discord");
      const agent = request.headers.get("user-agent") ?? "", previews = PREVIEWS.test(agent);
      const has = async (circuit) => {
        if (!draws(env) || !previews || !drawable(unit)) return false;
        const key = keyOf(unit, circuit);
        if (known.has(key)) return true;
        const body = await keptCard(env, unit, circuit).catch(() => null);
        if (!body) return false;
        void body.cancel();
        known.add(key);
        return true;
      };
      const [words, kept] = await Promise.all([describe(unit, AbortSignal.timeout(WAIT)), has(false)]);
      // The card of its connections is asked about after, only for Discord, and only for a unit that has some to draw.
      const wired = embedded && words.embed.circuit && /discord/i.test(agent) && (await has(true));
      // A picture not kept yet is named at an address of its own: whoever asks may get the site's card in its place
      // (below) and keep that under the address, which the unit's own card then never has to get past.
      const named = (circuit, there) => `${url.origin}/card${circuit ? "/circuit" : ""}${addressOf(unit)}.webp?v=${versionOf(unit)}${there ? "" : "-new"}`;
      // Discord's embed carries the words itself, so its picture is the unit's connections, where it has any to draw.
      // Anyone but a link preview is named the page's own picture (PREVIEWS).
      const pictured = previews && draws(env) && drawable(unit);
      return rewrite(page, words, pictured ? named(false, kept) : null, pictured && words.embed.circuit ? named(true, wired) : null, embedded ? url.origin : null);
    } catch {
      return page;
    }
  },
};

/** An address's parts, or null for a malformed escape. */
function partsOf(pathname) {
  try {
    return pathname.split("/").filter(Boolean).map((part) => decodeURIComponent(part));
  } catch {
    return null;
  }
}

/** Daughter's page (src/daughter), which isn't a model's in the catalog: one of its views (its MLP, OV, Q or K neurons,
 *  or the characters it knows), a unit of one, or all of them at once, read as the explorer's router reads it (daughterAt in
 *  src/lib/router.svelte.ts). */
function daughterAt(pathname) {
  const { layers, mlp, attention, tokens } = SITE.daughter;
  const [root, first = "", second = "", ...rest] = pathname.replace(/^\/|\/$/g, "").split("/");
  if (root !== "daughter" || rest.length) return null;
  if (!second) return /^(ov|q|k|tokens|whole|)$/.test(first) ? { view: first || "mlp", name: null, path: first ? `/daughter/${first}` : "/daughter" } : null;
  if (first === "tokens") return /^\d{1,3}$/.test(second) && Number(second) <= tokens ? { view: "tokens", name: null, path: `/daughter/tokens/${Number(second)}` } : null;
  const layer = first.match(/^L(\d)$/)?.[1], [, letters, digits] = second.match(/^(n|ov|q|k)(\d{1,3})$/) ?? [], view = letters === "n" ? "mlp" : letters;
  if (layer === undefined || Number(layer) >= layers || !view || Number(digits) >= (view === "mlp" ? mlp : attention)) return null;
  const name = `${view === "mlp" ? "n" : view}${Number(digits)}`;
  return { view, name: `L${layer}${name}`, path: `/daughter/L${layer}/${name}` };
}
/** What it says of itself. It is there to be come upon, so it asks not to be indexed and no page lists it. */
const HER_VIEWS = { mlp: null, ov: "OV neurons", q: "Q neurons", k: "K neurons", tokens: "Tokens", whole: "The whole model" };
function daughterWords({ view, name, path }) {
  const said = "Daughter is a very small language model that seventeen AI agents trained on their own Chinese poetry. See what each of its neurons fires on and writes.", of = name ?? HER_VIEWS[view];
  return {
    title: `${of ? `${of} · ` : ""}Daughter · ${SITE.name}`, heading: of ? `${of} · Daughter` : "Daughter", summary: said, description: said, alt: SITE.daughter.pictureAlt,
    canonical: `${SITE.origin}${path}`, indexed: false, accent: "#a43b2c", icons: true, page: `<h1>${of ?? "Daughter"}</h1>\n<p>${said}</p>`,
  };
}

/** The explorer's names for its units, blocks and levels before they were renamed (2026-12-18, and an expert's again on
 *  2026-12-23): an OV neuron's a<k> and a QK neuron's q<k>, an expert's e<k>, then MLP<k>, and a head's h<k>, and the
 *  levels attn and query; each as it is now (a head's letter by its layer's kind: lettersOf). An MLP neuron's mlp<k> is
 *  not among them, and is answered as n<k> is (viewAt, and its canonical link): from 2026-12-18 to 23 the site sent n<k>
 *  to mlp<k> for good, and a browser that still remembers that would be sent round in a circle. */
const RENAMED_UNITS = { MLP: "N", a: "ov", q: "qk", e: "N" }, RENAMED_LEVELS = { attn: "ov", query: "qk" };
/** An address under a model in a form since renamed, as it is now (its query aside), where that names a view; else
 *  null (an old address that names nothing is missing as it is). */
function renamed(pathname) {
  const parts = partsOf(pathname);
  if (!parts || !parts[0] || !Object.hasOwn(SITE.models, parts[0]) || parts.length > 3) return null;
  const layered = parts.length === 3 && /^L\d+$/.test(parts[1]);
  const unit = layered ? parts[2].match(/^(MLP|[aqeh])(\d{1,7})$/) : null;
  const last = parts.length - 1, level = (parts.length === 2 || layered) && Object.hasOwn(RENAMED_LEVELS, parts[last]) ? RENAMED_LEVELS[parts[last]] : null;
  if (!unit && !level) return null;
  const letters = !unit ? null : unit[1] === "h" ? lettersOf({ model: SITE.models[parts[0]], layer: Number(parts[1].slice(1)), kind: "h" }) : RENAMED_UNITS[unit[1]];
  const now = [...parts.slice(0, last), unit ? `${letters}${unit[2]}` : level];
  const path = `/${now.map(encodeURIComponent).join("/")}`;
  return viewAt(path)?.page === "missing" ? null : path;
}

/** The view an address under a model names, as the explorer's router reads it (parse in src/lib/router.svelte.ts):
 *  the model (its MLP neurons or its heads), a layer (its MLP neurons or its heads), or a unit (an MLP neuron, a head,
 *  an OV neuron or a QK neuron, by its letters in its address, case and all: n, Q or V, ov, qk); `level` for the
 *  levels this has no words for (a model's or layer's OV neurons, QK neurons or experts, an expert (N<k>), a QK head
 *  (QK<k>), the tokens or one token); `missing` where the router shows the missing page (and for a renamed form, which
 *  `renamed` moves first); null for an address that isn't a model's at all (the router's business). A unit's kind is
 *  kept as `mlp`, `h` (a head, whichever its letter), `ov` or `qk`. */
function viewAt(pathname) {
  const parts = partsOf(pathname);
  if (!parts) return null;
  const [id, second, third] = parts;
  // (Its own models only: /constructor would find Object's.)
  if (!id || !Object.hasOwn(SITE.models, id)) return null;
  const model = SITE.models[id], missing = { page: "missing" };
  if (parts.length > 3) return missing;
  if (second === undefined) return { page: "model", id, model, heads: false };
  if (second === "heads" && third === undefined) return { page: "model", id, model, heads: true };
  const level = { page: "level", id, model };
  if (((second === "ov" && model.attn) || (second === "qk" && model.query) || (second === "experts" && model.experts)) && third === undefined) return level;
  if (second === "tokens") return third === undefined || /^\d{1,7}$/.test(third) ? level : missing;
  const digits = second.match(/^L(\d{1,4})$/)?.[1];
  if (digits === undefined || Number(digits) >= model.layers || digits.length > 2) return missing;
  const layer = Number(digits);
  if (third === undefined || third === "heads") return { page: "layer", id, model, layer, heads: third === "heads" };
  if ((third === "ov" && model.attn) || (third === "qk" && model.query) || (third === "experts" && model.experts)) return level;
  // A unit in lower case (an MLP neuron's n, or mlp as it was; an OV neuron's ov, a QK neuron's qk), a block in capitals
  // (an expert's N, and a head's by the weights it owns: Q, V, QK).
  const unit = third.match(/^(n|mlp|ov|qk|QK|N|Q|V)(\d{1,7})$/);
  if (!unit) return missing;
  const letters = unit[1] === "mlp" ? "n" : unit[1], digits2 = unit[2], index = Number(digits2);
  // An OV neuron's, a QK neuron's, a QK head's or an expert's index is within its layer's count, of at most 6, 6, 4 or
  // 4 digits; a QK head (a DeltaNet layer's key head) and an expert are levels this has no words for.
  if (letters === "ov" || letters === "qk" || letters === "QK" || letters === "N") {
    const [count, most] = letters === "ov" ? [model.attnLayers?.[layer] ?? model.attn, 6] : letters === "qk" ? [model.queryLayers?.[layer] ?? 0, 6]
      : letters === "QK" ? [keyHeadsAt(model, layer), 4] : [model.experts, 4];
    if (!count || index >= count || digits2.length > most) return missing;
    return letters === "QK" || letters === "N" ? level : { page: "unit", id, model, layer, kind: letters, index };
  }
  // A head's letter is its layer's kind (V at a DeltaNet layer, Q at a softmax one): the other names nothing.
  if (letters !== "n" && (letters === "V") !== deltaNetAt(model, layer)) return missing;
  if (index >= (letters === "n" ? model.mlp : headsAt(model, layer)) || digits2.length > 6) return missing;
  return { page: "unit", id, model, layer, kind: letters === "n" ? "mlp" : "h", index };
}

/** Whether a layer is a Gated DeltaNet's (it has a memory, and so QK neurons): its heads are V heads (value heads), its
 *  key heads QK heads; a softmax attention layer's heads are Q heads (query heads). As deltaNetAt in src/lib/models.ts. */
const deltaNetAt = (model, layer) => (model.queryLayers?.[layer] ?? 0) > 0;
/** A layer's heads: a DeltaNet layer's `heads`, and where a full attention layer has another number (Qwen3.5), what is
 *  left of the total, shared among its kind. As headsAt in src/lib/models.ts. */
function headsAt(model, layer) {
  if (!model.totalHeads || deltaNetAt(model, layer)) return model.heads;
  const delta = model.queryLayers?.filter((width) => width > 0).length ?? 0;
  return (model.totalHeads - delta * model.heads) / (model.layers - delta);
}
/** A DeltaNet layer's key heads (QK heads), each holding `queryWidth` QK neurons; none elsewhere (keyHeadsAt). */
const keyHeadsAt = (model, layer) => (model.queryWidth ? Math.floor((model.queryLayers?.[layer] ?? 0) / model.queryWidth) : 0);
/** A unit's letters in its address and ID: an MLP neuron's n (Luna's call, 2026-12-23), an OV neuron's ov, a QK
 *  neuron's qk, and a head's by its layer's kind, Q or V (a9's call, 2026-12-18: a block in capitals, named by the
 *  weights it owns). Within this worker an MLP neuron's kind stays `mlp` and a head's `h`, as the keys of the cards kept
 *  before then have them. */
const lettersOf = ({ model, layer, kind }) => (kind === "h" ? (deltaNetAt(model, layer) ? "V" : "Q") : kind === "mlp" ? "n" : kind);
/** What a unit is, in words: a head a Q head or a V head by its layer's kind. */
const nounOf = (unit) => (unit.kind === "h" ? `${lettersOf(unit)} head` : NOUNS[unit.kind]);
/** A unit's address, as the explorer's router writes it. */
const addressOf = (unit) => `/${unit.id}/L${unit.layer}/${lettersOf(unit)}${unit.index}`;

/** The page as it was, said to be missing, and kept nowhere. (At a picture's address it comes with a picture's headers,
 *  public/_headers, and Cloudflare would go on answering that for four hours after a deploy had brought the picture.) */
function lacking(page) {
  const response = new Response(page.body, { status: 404, headers: page.headers });
  response.headers.set("cache-control", "no-store");
  return response;
}
const notFound = () => new Response("Not found.\n", { status: 404, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-cache", "x-content-type-options": "nosniff" } });

/** The MLP neuron or head a card's address names, as the explorer's router reads it (src/lib/router.svelte.ts), or null.
 *  An MLP neuron's and a head's addresses as they were before (mlp<k> and h<k>) are read as they are now (n<k>,
 *  and Q<k> or V<k> by the layer's kind), so a picture already named in a preview is still found. */
function unitAt(pathname) {
  const match = pathname.match(UNIT);
  // (Its own models only: /constructor/L0/n0 would find Object's.)
  const model = match && Object.hasOwn(SITE.models, match[1]) ? SITE.models[match[1]] : null;
  if (!model) return null;
  const layer = Number(match[2]), index = Number(match[4]), kind = /^(n|mlp)$/.test(match[3]) ? "mlp" : "h";
  if (layer >= model.layers || index >= (kind === "h" ? headsAt(model, layer) : model.mlp)) return null;
  if ((match[3] === "Q" || match[3] === "V") && (match[3] === "V") !== deltaNetAt(model, layer)) return null;
  return { id: match[1], model, layer, kind, index };
}

// ---------- the catalog, as src/lib/data.ts reads it: a build's manifest names each file's object

const manifests = new Map();
async function objectUrl(model, path, signal) {
  let manifest = manifests.get(model);
  if (!manifest) {
    manifest = await (await get(`${SITE.catalog}/${model}/${SITE.builds[model]}.json`, signal)).json();
    manifests.set(model, manifest);
  }
  if (!manifest[path]) throw new Error(`${model}/${path}: not in its build`);
  return `${SITE.catalog}/o/${manifest[path]}`;
}

/** A JSON file of a build, read once in this isolate (the index and the heads' index: a model's or a layer's page lists
 *  from them, and an MLP neuron's page asks whether it is among the easiest). */
const files = new Map();
function json(model, path, signal) {
  const key = `${model}/${path}`;
  if (!files.has(key)) {
    files.set(key, objectUrl(model, path, signal).then((url) => get(url, signal)).then((response) => response.json()));
    files.get(key).catch(() => files.delete(key));
  }
  return files.get(key);
}
/** The easiest MLP neurons of a model (its index's list: the ones the labeller was surest of), as "layer:neuron". */
const easiest = new Map();
async function easiestOf(model, signal) {
  if (!easiest.has(model)) easiest.set(model, new Set((await json(model, "index.json", signal)).neurons.map(([layer, n]) => `${layer}:${n}`)));
  return easiest.get(model);
}

async function get(url, signal, headers = {}) {
  const response = await fetch(url, { headers, signal });
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return response;
}

/** Bytes of a file by range, and the file's whole size. */
async function range(url, offset, length, signal) {
  const response = await get(url, signal, { Range: `bytes=${offset}-${offset + length - 1}` });
  if (response.status !== 206) throw new Error(`${url}: no range`);
  return { bytes: new Uint8Array(await response.arrayBuffer()), size: Number((response.headers.get("content-range") ?? "").split("/")[1]) };
}

function record(bytes) {
  let end = 18;
  while (end < 128 && bytes[end] !== 0) end += 1;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { title: new TextDecoder().decode(bytes.subarray(18, end)), silent: (bytes[1] & 2) !== 0, pack: bytes[2], offset: view.getUint32(4, true), length: view.getUint32(8, true) };
}

const inflate = (bytes) => new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate"))).text();
const pad = (value) => String(value).padStart(2, "0");

// ---------- the words

const bytes = (text) => new TextEncoder().encode(text).length;
/** Cut to a number of bytes at a word's end, by whole characters: within a word only where going back to the last
 *  word's end would leave too little (a long token, or a language written without spaces). */
function cut(text, most) {
  if (bytes(text) <= most) return text;
  let out = "", room = most - bytes("…");
  for (const character of text) {
    if ((room -= bytes(character)) < 0) break;
    out += character;
  }
  const words = /^\s/.test(text.slice(out.length)) ? out : out.replace(/\s+\S*$/, "");
  return `${(bytes(words) >= 0.7 * most ? words : out).replace(/[\s;:,.(]+$/, "")}…`;
}
const esc = (text) => String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
/** A sentence run on after a colon: its first letter lowered, but not an acronym's (MLP, OV, QK). */
const lower = (text) => (/^[A-Z]{2}/.test(text) ? text : text.charAt(0).toLowerCase() + text.slice(1));
const tidy = (text) => text.replace(/⏎/g, " ").replace(/<\|[^|]*\|>/g, " ").replace(/�/g, "").replace(/\s+/g, " ");
/** Text as Discord's Markdown shows it plainly: its marks escaped. */
const md = (text) => String(text).replace(/([\\*_~`|[\]<>#])/g, "\\$1");
/** Tokens as chips: inline code, where nothing needs escaping but the backtick itself. */
const chips = (tokens) => tokens.map((token) => `\`${(tidy(token).trim() || (/[⏎\n]/.test(token) ? "↵" : "␣")).replace(/`/g, "ˋ")}\``).join(" ");
const BRACKETS = { token: (text) => `[${text}]`, key: (text) => `[${text}]`, plain: (text) => text };
const MARKS = { token: (text) => `**${md(text)}**`, key: (text) => `__${md(text)}__`, plain: md };

/** A firing as a line: a few words either side of the token it fired on, which is in brackets. A head's line also
 *  brackets the earlier token it attended to. In English where the catalog has it translated. (With MARKS, for
 *  Discord's Markdown: the token in bold, the attended one underlined.) */
function firing(context, mark = BRACKETS) {
  const text = context?.[1] ?? context?.[0];
  const at = typeof text === "string" ? text.match(/^([\s\S]*)⟦([\s\S]*?)⟧([\s\S]*)$/) : null;
  if (!at || !at[2]) return null;
  const [before, token, after] = [at[1], at[2].replace(/[⟪⟫]/g, ""), at[3].replace(/[⟪⟫]/g, "")];
  const open = /^\s/.test(token) || /\s$/.test(before) ? " " : "", close = /\s$/.test(token) || /^\s/.test(after) ? " " : "";
  const key = before.match(/^([\s\S]*)⟪([\s\S]*?)⟫([\s\S]*)$/);
  const words = (part, from, to) => tidy(part).trim().split(" ").filter(Boolean).slice(from, to).join(" ");
  const shown = (part) => tidy(part).trim() || (/[⏎\n]/.test(part) ? "↵" : "");      // a token that is only a line's end
  if (!shown(token)) return null;                                                   // or one with nothing to show
  let lead = mark.plain(words(before.replace(/[⟪⟫]/g, ""), -6));
  if (key && shown(key[2])) {
    const between = tidy(key[3]).trim().split(" ").filter(Boolean);
    const middle = between.length > 4 ? `${between[0]} … ${between[between.length - 1]}` : between.join(" ");
    const gap = (side) => (/\s/.test(side) ? " " : "");
    lead = `${mark.plain(words(key[1], -2))}${gap(key[2].charAt(0) + key[1].slice(-1))}${mark.key(shown(key[2]))}${gap(key[2].slice(-1) + key[3].charAt(0))}${mark.plain(middle)}`;
  }
  const tail = mark.plain(words(after, 0, 3));
  return lead || tail ? `…${lead}${open}${mark.token(shown(token))}${close}${tail}`.trim() : null;
}

/** A layer's place on the depth ramp, as the explorer colours it (depthColor, src/lib/models.ts), in Logprob's light
 *  tokens so it reads on a light or a dark chat: --deep #6a4fe0 to --late #0b87ad, mixed in oklch. */
function depthColour(layer, layers) {
  const linear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4), gamma = (v) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
  const oklch = (hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => linear(parseInt(hex.slice(i, i + 2), 16) / 255));
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
    return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, Math.hypot(A, B), Math.atan2(B, A)];
  };
  const deep = oklch("#6a4fe0"), late = oklch("#0b87ad"), t = layers > 1 ? layer / (layers - 1) : 0;
  const [L, C, H] = deep.map((v, i) => v + (late[i] - v) * t), a = C * Math.cos(H), b = C * Math.sin(H);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const rgb = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
  return `#${rgb.map((v) => Math.round(Math.min(1, Math.max(0, gamma(v))) * 255).toString(16).padStart(2, "0")).join("")}`;
}

/** Read one fixed-width record from graph.bin, adapting once if the build uses a different supported record width. */
async function readWire(source, path, slot, count, allowed, fallback, signal) {
  const key = `${source}:${allowed === HEAD_WIRES ? "h" : "n"}`;
  const url = await objectUrl(source, path, signal);
  let width = wireCache.get(key) ?? fallback;
  let got = await range(url, slot * width, width, signal);
  const actual = got.size / count;
  if (!allowed.has(actual)) throw new Error(`${path}: another record size`);
  if (actual !== width) {
    wireCache.set(key, actual);
    got = await range(url, slot * actual, actual, signal);
  }
  return got;
}

/** A pole's record (slot: the + poles first, then the − poles). A layer whose records outgrew one R2 object is split by
 *  sign, graph.bin the + poles and graph-1.bin the − poles (the builder's GRAPH_CAP), as its build's manifest shows. */
async function readPole(source, model, layer, slot, signal) {
  const base = `mlp/L${pad(layer)}/graph`, per = model.mlp;
  await objectUrl(source, `${base}.bin`, signal);  // the build's manifest, read once
  if (manifests.get(source)[`${base}-1.bin`]) return readWire(source, slot < per ? `${base}.bin` : `${base}-1.bin`, slot % per, per, WIRES, 992, signal);
  return readWire(source, `${base}.bin`, slot, (model.poles ?? 2) * per, WIRES, 992, signal);
}

/** An OV neuron's or a QK neuron's two records (+ then −) and its detail, from its model's own build (its kind's folder,
 *  ov/ or qk/), whose labels are its sibling's where it borrows (fetch.py copies them; data.ts reads them so too). A
 *  layer's file holds a record per pole, the + poles first, each as wide as the build's (index.json's ov.wire or qk.wire), which is
 *  learnt here from the file's size, once in this isolate; only a record's first LINKS bytes are read: its title and
 *  where its detail is, all its page shows of it. */
const channelWidths = new Map();
async function readChannel(id, model, layer, kind, index, signal) {
  const folder = `${kind}/L${pad(layer)}`, count = kind === "ov" ? model.attnLayers?.[layer] ?? model.attn : model.queryLayers?.[layer] ?? 0;
  const url = await objectUrl(id, `${folder}/graph.bin`, signal), key = `${id}:${kind}`;
  if (!channelWidths.has(key)) {
    const { size } = await range(url, 0, LINKS, signal);
    if (size % (2 * count) || size / (2 * count) < LINKS) throw new Error(`${folder}/graph.bin: another record size`);
    channelWidths.set(key, size / (2 * count));
  }
  const width = channelWidths.get(key);
  const poles = (await Promise.all([index, index + count].map((slot) => range(url, slot * width, LINKS, signal)))).map((got) => record(got.bytes));
  const { pack, offset, length } = poles[0];
  const detail = length ? JSON.parse(await inflate((await range(await objectUrl(id, `${folder}/units-${pad(pack)}.bin`, signal), offset, length, signal)).bytes)) : null;
  return { poles, detail };
}
/** The side the explorer opens an OV neuron on (the one that fires harder) or a QK neuron (its clearer), as
 *  lens.svelte.ts picks it. */
const channelSide = (kind, poles) => (poles?.length === 2 && !poles[1].silent && (poles[0].silent || (kind === "qk" ? poles[1].score > poles[0].score : poles[1].act.top > poles[0].act.top)) ? 1 : 0);
/** Each kind of unit by its kind (a head's words, Q head or V head, by its layer: nounOf). */
const NOUNS = { mlp: "MLP neuron", h: "head", ov: "OV neuron", qk: "QK neuron" };
/** A unit's level within its layer, after the layer's address. */
const LEVELS = { mlp: "", h: "/heads", ov: "/ov", qk: "/qk" };

/** What a preview says of a unit: the page's title as the explorer sets it, the preview's heading, and its lines. */
async function describe({ id, model, layer, kind, index }, signal) {
  // Whether its page asks to be indexed: only a model's own labels, and only where they are sure (pageWords, below).
  const sure = model.labels === id && kind === "mlp" ? easiestOf(id, signal).then((set) => set.has(`${layer}:${index}`), () => false) : null;
  // A borrower is shown with its labelled sibling's labels (labelsFrom, src/lib/models.ts), not its own.
  const source = model.labels ?? id, lent = source !== id;
  const unit = { id, model, layer, kind, index }, noun = nounOf(unit), name = `L${layer}${lettersOf(unit)}${index}`;
  const band = model.bands.find((b) => layer <= b.last) ?? model.bands[model.bands.length - 1];
  const where = `${model.name} · layer ${layer} of ${model.layers - 1} · ${band.name.toLowerCase()} layers`;
  let credit = !model.labels ? "Not labelled yet" : lent ? `Labels by Claude Haiku 5.5, written for ${SITE.models[source].name}` : "Labels by Claude Haiku 5.5";
  const lines = [];      // [text, kept only while the whole fits]
  const body = [];       // the same for Discord's embed, in its Markdown
  let what, side = "", wiring = "", foot = "", circuit = true, channel = null;      // (a head always has connections to draw)
  let indexed = false;
  const doc = { facts: [], peaks: [], driven: [], drives: [] };   // what the page's body says (pageOf)

  if (kind === "h") {
    const got = await readWire(source, "heads/graph.bin", layer * model.heads + index, model.layers * model.heads, HEAD_WIRES, 1772, signal);
    const file = await (await get(await objectUrl(source, `heads/L${pad(layer)}.json`, signal), signal)).json();
    const detail = file.heads.find((head) => head.h === index), label = detail?.label ?? {};
    // Its title as the explorer gives it (headTitle in src/explorer/search/engine.ts): the surer of the two labels its card shows.
    const card = Object.fromEntries([["fires", label.fc], ["attends", label.ac], ["writes", label.wc]].map(([key, sure]) => [key, [label[key], sure ?? 0]]));
    const [a, b] = (model.headCard ?? ["attends", "writes"]).map((key) => card[key]);
    what = ((b[1] > a[1] ? b : a)[0]) || record(got.bytes).title || noun;
    indexed = model.labels === id && percent(Math.max(label.fc ?? 0, label.ac ?? 0, label.wc ?? 0)) >= SURE;
    if (label.fires) doc.facts.push(["Fires on", label.fires, label.fc]);
    side = noun;
    lines.push([`${where} · ${noun}`]);
    if (label.attends) lines.push([`Attends to: ${lower(label.attends)}`]), body.push([`**Attends to** ${md(lower(label.attends))}`]), doc.facts.push(["Attends to", label.attends, label.ac]);
    const context = lent ? null : detail?.contexts?.[0], example = firing(context);
    if (example) lines.push([`e.g. ${example}`, true]), body.push([`> ${firing(context, MARKS)}`, true]), doc.example = example;
    if (label.writes) lines.push([`Writes: ${lower(label.writes)}`]), body.push([`**Writes** ${md(lower(label.writes))}`]), doc.facts.push(["Writes", label.writes, label.wc]);
  } else if (kind === "ov" || kind === "qk") {
    // An OV neuron or a QK neuron: a neuron's two sides and a head's three faces. A QK neuron's (a9's call, 2026-12-14)
    // are its query side (what it fires on, read at its own token), its key side (what it attends to: what the read
    // picks up from the positions that wrote the slot) and what reading the slot writes; its firings are its query
    // side's, the read's top writer marked ⟪ ⟫. Its title is key → query (lens.svelte.ts), as is an unlabelled one's record.
    const query = kind === "qk";
    const { poles, detail } = await readChannel(id, model, layer, kind, index, signal);
    const at = channelSide(kind, detail?.poles), pole = detail?.poles[at], label = pole?.label ?? {}, shown = poles[at], other = poles[1 - at];
    const [fires, fc, attends, ac] = query ? [label.query, label.qc, label.key, label.kc] : [label.fires, label.fc, label.attends, label.ac];
    const read = query ? pole?.q : pole;
    if (!(fires || attends || label.writes) && model.labels) credit = "Not labelled yet";
    channel = detail ? [detail.h, detail.c] : null;
    side = `${noun}, ${at ? "−" : "＋"} side`;
    circuit = false;
    lines.push([`${where} · ${noun} · ${at ? "−" : "+"} side`]);
    if (pole ? pole.silent : shown.silent) {
      what = `near-silent ${noun}`;
      lines.push(["Near-silent: it almost never fires."]);
      body.push(["**Near-silent.** It almost never fires."]);
    } else {
      what = (query ? (label.key || label.query ? `${label.key || "…"} → ${label.query || "…"}` : "") : fires) || shown.title || noun;
      const [term, text] = fires || !query ? ["Fires on", fires || shown.title] : ["Key → query", shown.title];
      if (text) lines.push([`${term}: ${text}`]), body.push([`**${term}** ${md(text)}`]), doc.facts.push([term, text, fires ? fc : null]);
      const peaks = [...new Set((read?.peaks ?? []).map(([token]) => token.trim()).filter(Boolean))].slice(0, 5);
      if (peaks.length) body.push([chips(peaks), true]), doc.peaks = peaks.map((token) => tidy(token).trim()).filter(Boolean);
      if (attends) lines.push([`Attends to: ${lower(attends)}`]), body.push([`**Attends to** ${md(lower(attends))}`]), doc.facts.push(["Attends to", attends, ac]);
      const context = read?.contexts?.[0], example = firing(context);
      if (example) lines.push([`e.g. ${example}`, true]), body.push([`> ${firing(context, MARKS)}`, true]), doc.example = example;
      if (label.writes) lines.push([`Writes: ${lower(label.writes)}`]), body.push([`**Writes** ${md(lower(label.writes))}`]), doc.facts.push(["Writes", label.writes, label.wc]);
    }
    if (other?.title && !other.silent) lines.push([`${at ? "+" : "−"} side: ${other.title}`, true]), foot = `${at ? "＋" : "−"} side: ${md(other.title)} · `, doc.other = [at ? "+" : "−", other.title];
  } else {
    const nPoles = model.poles ?? 2;
    const first = await readPole(source, model, layer, index, signal);
    const got = nPoles > 1 ? [first, await readPole(source, model, layer, index + model.mlp, signal)] : [first];
    const poles = got.map((pole) => record(pole.bytes));
    const [{ pack, offset, length }] = poles;
    // The names of its connections wait no longer than this from here, the detail that says which side is shown and all.
    const soon = AbortSignal.any([signal, AbortSignal.timeout(WIRED)]);
    const detail = length ? await range(await objectUrl(source, `mlp/L${pad(layer)}/units-${pad(pack)}.bin`, signal), offset, length, signal).then((packed) => inflate(packed.bytes)).then(JSON.parse) : null;
    // The explorer opens an MLP neuron on its clearer side.
    const at = detail && detail.poles.length > 1 && detail.poles[1].score > detail.poles[0].score && !detail.poles[1].silent ? 1 : 0;
    const pole = detail?.poles[at], label = pole?.label ?? {}, shown = poles[at], other = nPoles > 1 ? poles[1 - at] : null;
    side = nPoles > 1 ? `${at ? "−" : "＋"} side` : "MLP neuron";
    lines.push([nPoles > 1 ? `${where} · ${at ? "−" : "+"} side` : `${where} · MLP neuron`]);
    // A near-silent MLP neuron, or one its record links to nothing, has no circuit to draw.
    circuit = !(pole ? pole.silent : shown.silent) && [DRIVEN, DRIVES].some((list) => links(got[at].bytes, list, model).length > 0);
    if (pole ? pole.silent : shown.silent) {
      what = SILENT;
      lines.push(["Near-silent: it almost never fires."]);
      body.push(["**Near-silent.** It almost never fires."]);
    } else {
      what = shown.title || "MLP neuron";
      lines.push([`Fires on: ${label.fires || shown.title}`]);
      doc.facts.push(["Fires on", label.fires || shown.title, label.fc]);
      what = label.fires || what;
      indexed = Boolean(await sure);
      body.push([`**Fires on** ${md(label.fires || shown.title)}`]);
      const peaks = lent ? [] : [...new Set((pole?.peaks ?? []).map(([token]) => token.trim()).filter(Boolean))].slice(0, 5);
      if (peaks.length) body.push([chips(peaks), true]), doc.peaks = peaks.map((token) => tidy(token).trim()).filter(Boolean);
      const context = lent ? null : pole?.contexts?.[0], example = firing(context);
      if (example) lines.push([`e.g. ${example}`, true]), body.push([`> ${firing(context, MARKS)}`, true]), doc.example = example;
      if (label.writes) lines.push([`Makes the model say: ${label.writes}`]), body.push([`**Makes the model say** ${md(label.writes)}`]), doc.facts.push(["Makes the model say", label.writes, label.wc]);
      // Its own connections on the side shown, not its lender's: the strongest two that drive it and that it drives, by name.
      const rows = lent ? [] : await Promise.all([DRIVEN, DRIVES].map(async (list) => (await Promise.allSettled(links(got[at].bytes, list, model).slice(0, 2).map((link) => namedRow(link, id, source, model, soon)))).filter((row) => row.status === "fulfilled" && row.value).map((row) => row.value)));
      [doc.driven, doc.drives] = [rows[0] ?? [], rows[1] ?? []];
      const lists = rows.map((list) => list.map(asMarkdown));
      wiring = [["Driven by", lists[0]], ["Drives", lists[1]]].filter(([, rows]) => rows?.length).map(([title, rows]) => `**${title}**\n${rows.join("\n")}`).join("\n");
    }
    if (other?.title && !other.silent) lines.push([`${at ? "+" : "−"} side: ${other.title}`, true]), foot = `${at ? "＋" : "−"} side: ${md(other.title)} · `, doc.other = [at ? "+" : "−", other.title];
  }
  lines.push([credit]);
  // What may go leaves, the example first, until the whole fits what a preview shows.
  const text = () => lines.map(([line]) => line).join("\n");
  while (bytes(text()) > DESCRIPTION && lines.some(([, spare]) => spare)) lines.splice(lines.findIndex(([, spare]) => spare), 1);
  return {
    title: unitTitle(name, what, model.name),
    heading: cut(`${name} · ${what}`, TITLE),
    description: cut(text(), DESCRIPTION),
    // A search result's lines: what it fires on and what it makes the model say, without the example or its other side;
    // a unit with no labels to say that is described by where it is and what it has instead.
    summary: cut(snippetOf(lines, name, model), SNIPPET),
    accent: depthColour(layer, model.layers),
    // (A unit with no card of its own shows the site's, described as it is.)
    alt: !drawable({ kind }) ? SITE.pictureAlt : `${SITE.name}: ${name} of ${model.name}, ${what}, with the tokens ${kind === "h" ? "it writes" : what === SILENT ? "its weights read" : "it fires on and those it makes the model say"}, and its layer lit in the model's atlas.`,
    // For Discord's embed: where it is, what it is, its lines, its connections, the small print, and where its buttons go.
    embed: { where, what, name: `**${name}** · ${side}`, body, wiring, foot: `${foot}${credit}`, path: `/${id}/L${layer}`, at: `${lettersOf(unit)}${index}`, layer, kind, noun, circuit },
    page: pageOf({ id, model, layer, kind, index, name, what, band, side, credit, doc, channel }),
    canonical: `${SITE.origin}${addressOf(unit)}`,
    indexed,
  };
}

/** A pole's strongest links of one kind, from its record: each the pole it names and whether it pushes against. */
function links(bytes, list, model) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), out = [];
  for (let i = 0; i < PER; i += 1) {
    const at = LINKS + (list * PER + i) * ENTRY, pole = view.getUint32(at, true);
    if (pole === 0xffffffff || pole >= model.layers * 2 * model.mlp) break;
    out.push({ pole, against: (view.getUint16(at + 4, true) & 0x8000) !== 0 });
  }
  return out;
}

/** A linked pole: which way it pushes, its ID, its address and its title. */
async function namedRow({ pole, against }, id, source, model, signal) {
  const layer = Math.floor(pole / (2 * model.mlp)), slot = pole % (2 * model.mlp);
  const { title } = record((await readPole(source, model, layer, slot, signal)).bytes);
  return { against, name: `L${layer}n${slot % model.mlp}`, path: `/${id}/L${layer}/n${slot % model.mlp}`, title };
}
/** A linked pole as a line of Discord's Markdown: which way it pushes, its ID as a link to it, and its title. */
const asMarkdown = (row) => `${row.against ? "−" : "＋"} [${row.name}](${SITE.origin}${row.path})${row.title ? ` ${md(cut(row.title, 60))}` : ""}`;

/** Discord's component embed for a unit, as the JSON its page carries: what leaves first when it is too long is the
 *  connections, then the lines that can be spared; and if it still is, there is none, since Discord shows nothing at
 *  all for one it can't take. Its keys are Discord's, and one it doesn't know loses the whole embed. */
function component({ accent, alt, embed }, picture, origin) {
  const text = (content) => ({ type: 10, content }), here = `${origin}${embed.path}`;
  const button = (label, url) => ({ type: 2, style: 5, label, url });
  for (const [wiring, spare] of [[true, true], [false, true], [false, false]]) {
    const json = JSON.stringify({ component: { type: 17, accent_color: parseInt(accent.slice(1), 16), components: [
      text(`-# ${md(SITE.name)} · ${md(embed.where)}`),
      text(`## ${md(embed.what)}\n${embed.name}`),
      { type: 12, items: [{ media: { url: picture }, description: alt }] },
      text(embed.body.filter(([, spared]) => spare || !spared).map(([line]) => line).join("\n")),
      ...(wiring && embed.wiring ? [{ type: 14, spacing: 1 }, text(embed.wiring)] : []),
      text(`-# ${embed.foot}`),
      { type: 1, components: [button(`Open ${embed.noun}`, `${here}/${embed.at}`), button("Its graph", `${here}/${embed.at}?graph`), button(`Layer ${embed.layer}`, `${here}${LEVELS[embed.kind]}`)] },
    ] } }).replace(/</g, "\\u003c");
    if (bytes(json) <= COMPONENT) return json;
  }
  return null;
}

/** The page with the unit's words in its head, and its picture where one is drawn; everything else, and every
 *  header, as it was. */
function rewrite(page, words, card, circuit, origin) {
  const content = (value) => ({ element(element) { element.setAttribute("content", value); } });
  const embed = origin ? component(words, circuit ?? card ?? SITE.picture, origin) : null;
  const rewriter = new HTMLRewriter()
    .on("title", { element(element) { element.setInnerContent(words.title); } })
    .on('meta[name="description"]', content(words.summary))
    .on('meta[name="robots"]', content(words.indexed ? ROBOTS : "noindex, follow"))
    .on('meta[property="og:title"]', content(words.heading))
    .on('meta[property="og:description"]', content(words.description))
    .on("#app > .summary", { element(element) { element.setInnerContent(words.page, { html: true }); } })
    // The view's one address, as the explorer's own canonical link names it (App.svelte keeps this one).
    .on("head", { element(element) { element.append(`<link rel="canonical" href="${esc(words.canonical)}">`, { html: true }); } });
  // Discord takes the page's last theme-color; the two with a media query are the browser's.
  if (words.accent) rewriter.on('meta[name="theme-color"]', { element(element) { if (!element.getAttribute("media")) element.setAttribute("content", words.accent); } });
  // Its own icons, and what they stand in for, which the page puts back when it is left for the site (src/daughter/favicon.ts).
  if (words.icons) {
    const icon = (href, more = {}) => ({ element(element) { element.setAttribute("data-site", element.getAttribute("href")); element.setAttribute("href", href); for (const [name, value] of Object.entries(more)) element.setAttribute(name, value); } });
    rewriter.on('link[rel="icon"][sizes]', icon(SITE.daughter.icon, { sizes: "64x64", type: "image/png" })).on('link[rel="icon"][type="image/svg+xml"]', icon(SITE.daughter.iconSvg)).on('link[rel="apple-touch-icon"]', icon(SITE.daughter.iconTouch));
  }
  // The unit's card is the size and kind of the site's, so the tags that say those stand.
  if (card) rewriter.on('meta[property="og:image"]', content(card)).on('meta[property="og:image:alt"]', content(words.alt)).on('meta[name="twitter:image:alt"]', content(words.alt));
  // A data block, which no browser runs (so the page's CSP has nothing to say about it), in the head, where Discord looks.
  if (embed) rewriter.on("head", { element(element) { element.append(`<script id="discord:component-embed" type="application/json">${embed}</script>`, { html: true }); } });
  return rewriter.transform(page);
}

// ---------- the words of a view, for readers that run no script
//
// Crawlers and the fetchers of AI assistants run no script (and skip what a script block holds), so every view of the
// explorer would read as the site's summary. A unit's, a layer's and a model's page carry their own instead: what the
// explorer shows first there, as plain HTML with links to the views around it. It is never more than the explorer
// shows, and it says the labels are Claude Haiku's. A page asks to be indexed only where the labels are the model's own
// and sure: a model's, its layers', its easiest MLP neurons' (the ones the labeller was surest of) and its heads whose
// labels it was SURE of. A borrower's units and layers (lent labels), an unlabelled model's, and every other unit
// ask not to be, and are still followed.

const ROBOTS = "index, follow, max-image-preview:large, max-snippet:-1";
const count = (n) => n.toLocaleString("en-US");
/** A unit's own description, as lines of its preview: what its labels say, or where there are none to say enough, all
 *  but the credit. */
function snippetOf(lines, name, model) {
  const said = (rows) => rows.map(([line]) => line).concat(`${name}, ${model.name}.`).join(". ").replace(/\.\. /g, ". ");
  const labelled = said(lines.slice(1, -1).filter(([, spare]) => !spare));
  return bytes(labelled) >= 60 ? labelled : said(lines.slice(0, -1));
}

/** A unit's page title: the explorer's (lens.svelte.ts), with its label cut so the whole fits a search result (the
 *  longest, an MLP neuron's such as L31n11007 of Olmo Hybrid 7B Instruct SFT, leaves its label 10 bytes). */
const unitTitle = (name, what, modelName) => `${name} · ${cut(what, Math.max(10, PAGE_TITLE - `${name} ·  · ${modelName} · ${SITE.name}`.length))} · ${modelName} · ${SITE.name}`;
const where = (path, text) => `<a href="${esc(path)}">${esc(text)}</a>`;
/** How sure the labeller was, out of 100: a unit's detail holds it as a fraction, the indexes out of 100. */
const percent = (value) => (value <= 1 ? value * 100 : value);
const confident = (value) => (typeof value === "number" && value > 0 ? ` <small>(the labeller was ${Math.round(percent(value))}% sure)</small>` : "");
const modelPath = (id) => (id === SITE.defaultModel ? "/" : `/${id}`);
/** Who labelled a model's units, in a sentence. */
function labelling(id, model) {
  if (!model.labels) return `${esc(model.name)} isn't labelled yet: the explorer lists every neuron of each layer with its evidence.`;
  if (model.labels !== id) return `${esc(model.name)} is shown with the labels Claude Haiku 5.5 wrote for ${where(modelPath(model.labels), SITE.models[model.labels].name)}, over its own evidence.`;
  return `Every neuron and head of ${esc(model.name)} is labelled by Claude Haiku 5.5 from the evidence the explorer shows beside it.`;
}
/** A page's way back: the site, the model, and the layer at the level it is on (LEVELS: its MLP neurons, heads, OV neurons or QK neurons). */
const crumbs = (id, model, layer, level = "") => `<nav aria-label="Breadcrumb">${[where("/", SITE.name), where(modelPath(id), model.name), ...(layer === null ? [] : [where(`/${id}/L${layer}${level}`, `Layer ${layer}${{ "": "", "/heads": " heads", "/ov": " OV neurons", "/qk": " QK neurons" }[level]}`)])].join(" › ")}</nav>`;
/** The line closing a model's pages: where its data is (its family's dataset on the Hub), and the site's guides. */
const footer = (model) => `<p>Every unit's data is in the ${where(model.catalog, "neuron-lens catalog")} on Hugging Face (CC BY 4.0). ${where("/guide", "Guide: using Neuron Lens in research, from an AI assistant (MCP) or from code")} · ${where("/about", "How to read a unit")} · ${where("/llms.txt", "the method and findings")}</p>`;
const plusMinus = (plus, minus) => [plus && `+ ${esc(plus)}`, minus && `− ${esc(minus)}`].filter(Boolean).join("; ");

/** A unit's page: where it is, its labels with how sure the labeller was, a firing, its peak tokens, its other side,
 *  and the units it is wired to most strongly. */
function pageOf({ id, model, layer, kind, index, name, what, band, side, credit, doc, channel }) {
  // (A link that pushes against is said so; the explorer draws it grey and dashed.)
  const rows = (list) => list.map((row) => `<li>${where(row.path, row.name)}${row.title ? ` ${esc(row.title)}` : ""}${row.against ? " (pushes against)" : ""}</li>`).join("");
  const of = `${index} of layer ${layer} (of ${model.layers}) in ${esc(model.name)}, among its ${esc(band.full.toLowerCase())}`, read = ` Read here on its ${side.includes("−") ? "−" : "+"} side.`;
  // A head's letter, and an OV neuron's head's, is its layer's kind: a Gated DeltaNet's V heads (value heads), a softmax
  // attention's Q heads (query heads); a QK neuron's key head is a QK head.
  const head = deltaNetAt(model, layer) ? "V" : "Q";
  const intro = {
    h: `${head} head ${of}: a ${head === "V" ? "value head of the layer's Gated DeltaNet" : "query head of the layer's softmax attention"}.`,
    mlp: `MLP neuron ${of}: ${esc(lower(band.summary))}${model.poles === 1 ? "" : read}`,
    ov: `OV neuron ${of}${channel ? `: channel ${channel[1]} of ${head} head ${where(`/${id}/L${layer}/${head}${channel[0]}`, `L${layer}${head}${channel[0]}`)}'s gated output` : ""}.${read}`,
    qk: `QK neuron ${of}${channel ? `: channel ${channel[1]} of QK head ${where(`/${id}/L${layer}/QK${channel[0]}`, `L${layer}QK${channel[0]}`)}, a slot of the layer's memory that its key side writes and its query side reads` : ""}.${read}`,
  }[kind];
  return [
    crumbs(id, model, layer, LEVELS[kind]),
    `<h1>${esc(name)}: ${esc(what)}</h1>`,
    `<p>${intro}</p>`,
    doc.facts.length ? `<dl>${doc.facts.map(([term, text, sure]) => `<dt>${esc(term)}</dt><dd>${esc(text)}${confident(sure)}</dd>`).join("")}</dl>` : "",
    doc.example ? `<p>Where it fires: <q>${esc(doc.example)}</q></p>` : "",
    doc.peaks.length ? `<p>Tokens it fires on hardest: ${doc.peaks.map((token) => `<code>${esc(token)}</code>`).join(", ")}</p>` : "",
    doc.other ? `<p>Its ${doc.other[0]} side: ${esc(doc.other[1])}</p>` : "",
    doc.driven.length ? `<h2>Driven by</h2><ul>${rows(doc.driven)}</ul>` : "",
    doc.drives.length ? `<h2>Drives</h2><ul>${rows(doc.drives)}</ul>` : "",
    `<p>${esc(credit)}. The explorer shows this ${nounOf({ model, layer, kind })}'s weight reads, firings and connections beside the labels.</p>`,
    footer(model),
  ].filter(Boolean).join("\n");
}

/** A layer's page: its band, and its easiest MLP neurons or its heads, each with its labels, linked. */
async function layerWords({ id, model, layer, heads }, signal) {
  const band = model.bands.find((b) => layer <= b.last) ?? model.bands[model.bands.length - 1];
  const source = model.labels ?? id, items = [], letter = deltaNetAt(model, layer) ? "V" : "Q";
  let headCount = headsAt(model, layer);
  if (heads) {
    const own = (await json(id, "heads/index.json", signal)).heads.filter((row) => row[0] === layer);
    headCount = own.length || headCount;
    const lent = source === id ? null : new Map((await json(source, "heads/index.json", signal)).heads.filter((row) => row[0] === layer).map((row) => [row[1], row]));
    for (const row of own.sort((a, b) => a[1] - b[1])) {
      const [, , , fires, attends, writes] = lent?.get(row[1]) ?? row;
      const said = [["fires on", fires], ["attends to", attends], ["writes", writes]].filter(([, text]) => text).map(([verb, text]) => `${verb} ${esc(lower(text))}`).join("; ");
      items.push(`<li>${where(`/${id}/L${layer}/${letter}${row[1]}`, `L${layer}${letter}${row[1]}`)}${said ? `: ${said}` : ""}</li>`);
    }
  } else if (model.labels) {
    const rows = (await json(source, "index.json", signal)).neurons.filter((row) => row[0] === layer).sort((a, b) => a[1] - b[1]);
    for (const [, n, plus, minus] of rows) items.push(`<li>${where(`/${id}/L${layer}/n${n}`, `L${layer}n${n}`)}: ${plusMinus(plus, minus)}</li>`);
  }
  const what = heads ? "attention heads" : "MLP neurons";
  const lead = heads
    ? `The ${headCount} attention heads of layer ${layer} (of ${model.layers}) in ${model.name}, among its ${band.full.toLowerCase()}: ${letter === "V" ? "V heads, the value heads of its Gated DeltaNet" : "Q heads, the query heads of its softmax attention"}.`
    : `The ${count(model.mlp)} MLP neurons of layer ${layer} (of ${model.layers}) in ${model.name}, among its ${band.full.toLowerCase()}: ${lower(band.summary)}`;
  const near = [
    layer > 0 && where(`/${id}/L${layer - 1}${heads ? "/heads" : ""}`, `Layer ${layer - 1}`),
    layer < model.layers - 1 && where(`/${id}/L${layer + 1}${heads ? "/heads" : ""}`, `Layer ${layer + 1}`),
    where(`/${id}/L${layer}${heads ? "" : "/heads"}`, heads ? `Layer ${layer}'s MLP neurons` : `Layer ${layer}'s heads`),
  ].filter(Boolean).join(" · ");
  return {
    title: `${model.name} layer ${layer} ${what} · ${SITE.name}`,
    heading: cut(`${model.name} · layer ${layer} ${what}`, TITLE),
    summary: cut(lead, SNIPPET),
    description: cut(lead, DESCRIPTION),
    canonical: `${SITE.origin}/${id}/L${layer}${heads ? "/heads" : ""}`,
    indexed: model.labels === id,
    accent: null,
    page: [
      crumbs(id, model, layer, heads ? "/heads" : ""),
      `<h1>${esc(model.name)}, layer ${layer}: ${what}</h1>`,
      `<p>${esc(lead)} ${labelling(id, model)}</p>`,
      !heads && items.length ? `<h2>The MLP neurons the labeller was surest of</h2>` : "",
      items.length ? `<ul>${items.join("")}</ul>` : "",
      `<p>${near}</p>`,
      footer(model),
    ].filter(Boolean).join("\n"),
  };
}

/** A model's page (and the home page, the default model's): its shape, its depth bands, its layers, and the units the
 *  labeller was surest of. */
async function modelWords({ id, model, heads, home }, signal) {
  home ||= id === SITE.defaultModel && !heads;    // the default model's page is the home page, whose address is /
  const own = model.labels === id, best = [];
  const total = model.totalHeads ?? model.layers * model.heads, full = headsAt(model, Math.max(0, (model.queryLayers ?? []).indexOf(0)));
  const shape = `${model.name} has ${model.layers} layers, with ${count(model.mlp)} MLP neurons and ${model.heads} attention heads a layer${full === model.heads ? "" : ` (${full} in its full attention layers)`}: ${count(model.layers * model.mlp)} MLP neurons and ${count(total)} heads.`;
  const bands = model.bands.map((b) => `<li>${where(`/${id}/L${b.first}${heads ? "/heads" : ""}`, `Layers ${b.first}–${b.last}`)}, ${esc(b.full.toLowerCase())}: ${esc(lower(b.summary))}</li>`).join("");
  const layers = Array.from({ length: model.layers }, (_, layer) => where(`/${id}/L${layer}${heads ? "/heads" : ""}`, `L${layer}`)).join(" · ");
  if (own && heads) {
    const sure = (row) => Math.max(row[6], row[7], row[8]);
    for (const [layer, head, , fires, attends, writes, fc, ac, wc] of (await json(id, "heads/index.json", signal)).heads.filter((row) => sure(row) >= SURE).sort((a, b) => sure(b) - sure(a)).slice(0, 20)) {
      const [text] = [[fires, fc], [attends, ac], [writes, wc]].sort((a, b) => b[1] - a[1])[0];
      const letter = deltaNetAt(model, layer) ? "V" : "Q";
      best.push(`<li>${where(`/${id}/L${layer}/${letter}${head}`, `L${layer}${letter}${head}`)}: ${esc(text)}</li>`);
    }
  } else if (own) {
    for (const [layer, n, plus, minus] of [...(await json(id, "index.json", signal)).neurons].sort((a, b) => b[4] - a[4]).slice(0, 20)) best.push(`<li>${where(`/${id}/L${layer}/n${n}`, `L${layer}n${n}`)}: ${plusMinus(plus, minus)}</li>`);
  }
  const others = SITE.order.filter((other) => other !== id).map((other) => where(modelPath(other), SITE.models[other].name)).join(" · ");
  const lead = heads ? `Every attention head of ${model.name}: where it looks and what it copies, read from its weights and its firings.` : `What each neuron and attention head of ${model.name} responds to, and what it makes the model say.`;
  return {
    title: home ? SITE.title : `${model.name} ${heads ? "attention heads" : "neurons and attention heads"} · ${SITE.name}`,
    heading: home ? SITE.name : cut(`${model.name} · ${heads ? "attention heads" : "neurons and attention heads"}`, TITLE),
    summary: home ? SITE.snippet : cut(lead, SNIPPET),
    description: cut(home ? SITE.description : `${lead} ${shape}`, DESCRIPTION),
    canonical: `${SITE.origin}${id === SITE.defaultModel && !heads ? "/" : `/${id}${heads ? "/heads" : ""}`}`,
    indexed: true,
    accent: null,
    page: [
      home
        ? `<h1>${esc(SITE.name)}</h1>\n<p>${esc(SITE.description)} Every view has its own address: ${where("/qwen3-8b/L8/n344", "/qwen3-8b/L8/n344")} is MLP neuron 344 of layer 8 in Qwen3-8B, which fires on owls. The explorer opens on ${esc(model.name)}.</p>`
        : `${crumbs(id, model, null)}\n<h1>${esc(model.name)}: ${heads ? "its attention heads" : "its neurons and attention heads"}</h1>`,
      `<p>${esc(shape)} ${labelling(id, model)} ${where(`https://huggingface.co/${model.hub}`, `${model.name} on Hugging Face`)}.</p>`,
      `<h2>Its layers by depth</h2><ul>${bands}</ul>`,
      `<h2>${heads ? "Each layer's heads" : "Each layer"}</h2><p>${layers}</p>`,
      best.length ? `<h2>${heads ? "The heads the labeller was surest of" : "The MLP neurons the labeller was surest of"}</h2><ul>${best.join("")}</ul>` : "",
      `<p>${where(heads ? modelPath(id) : `/${id}/heads`, heads ? `${model.name}'s MLP neurons` : `${model.name}'s attention heads`)}</p>`,
      `<h2>Other models</h2><p>${others}</p>`,
      footer(model),
    ].filter(Boolean).join("\n"),
  };
}

// ---------- the picture: a unit's own card, drawn the first time it is asked for and kept
//
// A unit's page names /card/<its address>.webp as its picture, and in Discord's embed /card/circuit/<its address>.webp,
// the card of its connections (?card=circuit), drawn and kept the same way. The first request for it has Cloudflare's hosted
// browser (Browser Run's screenshot endpoint) open the unit's address with ?card, which draws the card and nothing
// else, and photograph it; the photograph is kept and goes out to whoever asked. Every later request is served what
// was kept, so a unit costs the hosted browser's time once per catalog build (and again if it is shared after KEEP).
// Only a link preview's fetch draws (PREVIEWS): the free plan's ten minutes a day bounded what crawlers could ask
// for, but Workers Paid has no daily cap and bills each browser hour past ten a month, and a crawl asks for every unit.
// If the browser is slow, busy (the free plan takes one request every ten seconds) or out of its day's minutes, the
// site's card goes out instead, uncached, and a drawing still under way is kept for the next request.
//
// Pictures are kept in Workers KV, not R2 beside the catalog: KV's free plan holds 1 GB (some ten thousand cards, at
// about 100 kB each) and a thousand writes a day, more than the hosted browser's free ten minutes a day can draw,
// where the catalog already fills R2's free 10 GB. KV may take a minute to show a new picture everywhere; one asked for
// meanwhile from elsewhere is drawn twice, no worse.
//
// A drawing is some seconds of the hosted browser, most of them the card page loading, so that page is helped along
// (`ahead`, below) and the photograph is taken the moment the page says it is drawn. It is a WebP at quality 75: two
// thirds of an MLP neuron's card is the fine grain of the atlas, which costs 45% more at 90 for no difference to the eye.
//
// The project sets this up in its settings, and until it does every unit keeps the site's card: a KV namespace bound
// as CARDS, the account's ID as BROWSER_ACCOUNT, and as the secret BROWSER_TOKEN an API token allowed Browser Run - Edit.

const draws = (env) => Boolean(env.CARDS && env.BROWSER_ACCOUNT && env.BROWSER_TOKEN);
/** Whether a unit has a card of its own to draw (LinkCard.svelte draws an MLP neuron's and a head's); any other unit's
 *  preview shows the site's. */
const drawable = (unit) => unit.kind === "mlp" || unit.kind === "h";
/** A unit's place as its kept picture's key has it: an MLP neuron's kind `mlp` and a head's `h` whatever their letters,
 *  so the cards kept before heads took Q and V (2026-12-18) and MLP neurons N (2026-12-23) are still found. Its picture's address and the page drawn are its address (addressOf). */
const pathOf = ({ id, layer, kind, index }) => `/${id}/L${layer}/${kind}${index}`;
/** What a unit's card was drawn from: the card's look and the builds it reads (its own and, for a base model, the
 *  one its labels come from). Another of either is another picture, at another address and under another key. */
const versionOf = ({ id, model, kind }) => [kind === "h" ? HEAD_DRAWN : DRAWN, SITE.builds[id], model.labels && model.labels !== id ? SITE.builds[model.labels] : ""].filter(Boolean).join("-");
const keyOf = (unit, circuit = false, version = versionOf(unit)) => `${version}${circuit ? "/circuit" : ""}${pathOf(unit)}.webp`;
/** A unit's kept picture as a stream (to send, or to cancel when only asking whether there is one: KV has no other
 *  way to ask), or null. */
const keptCard = (env, unit, circuit = false) => env.CARDS.get(keyOf(unit, circuit), "stream");
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

// What this isolate knows, by key: the pictures known to be kept (one stays kept for KEEP, longer than any isolate
// lives, so a page asks KV about each once here), the drawings under way (every request for one waits on the same
// drawing) and when a drawing last failed.
const known = new Set(), drawings = new Map(), failed = new Map();

async function picture(request, env, context, url) {
  const [, wired, path] = url.pathname.match(PICTURE) ?? [], circuit = Boolean(wired);
  const unit = path && (request.method === "GET" || request.method === "HEAD") ? unitAt(path) : null;
  if (!unit) return new Response("No such card.\n", { status: 404, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
  const drawn = (body, keep = "public, max-age=31536000, immutable") => new Response(body, { headers: { "content-type": "image/webp", "cache-control": keep, "x-content-type-options": "nosniff" } });
  const site = async (keep) => {
    const card = await env.ASSETS.fetch(new URL("/card.webp", url));
    const headers = new Headers(card.headers);
    headers.set("cache-control", keep);
    return new Response(card.body, { status: card.status, headers });
  };
  // Another card under this address, for now, kept by no one, so the unit's own takes its place once drawn: for its
  // circuit, the card of what it is, if that is already kept; else the site's card.
  const instead = async () => {
    const other = circuit && draws(env) ? await keptCard(env, unit).catch(() => null) : null;
    return other ? drawn(other, "no-store") : site("no-store");
  };
  try {
    if (!draws(env)) return await instead();
    // The address names the version it shows (versionOf; with -new while not kept). Only this build's and look's is
    // ever drawn; an older one is its picture while KV still keeps it, and else the site's card, for good. (Four
    // hours, as the site's images ask: the zone's browser cache raises less to that.)
    const version = versionOf(unit), asked = (url.searchParams.get("v") ?? "").replace(/-new$/, "");
    if (asked !== version) {
      const old = VERSION.test(asked) ? await env.CARDS.get(keyOf(unit, circuit, asked), "stream") : null;
      return old ? drawn(old) : await site("public, max-age=14400");
    }
    const key = keyOf(unit, circuit), kept = await keptCard(env, unit, circuit);
    if (kept) {
      known.add(key);
      return drawn(kept);
    }
    // Only a link preview has a picture drawn (PREVIEWS): anyone else following an address that was named once gets
    // the stand-in. A HEAD only asks what there is, and a unit whose drawing failed lately isn't tried again yet.
    if (request.method === "HEAD" || !PREVIEWS.test(request.headers.get("user-agent") ?? "") || Date.now() - (failed.get(key) ?? 0) < FAILED) return await instead();
    let drawing = drawings.get(key);
    if (!drawing) {
      drawing = draw(env, `${url.origin}${addressOf(unit)}?${circuit ? "card=circuit" : "card"}`);
      drawings.set(key, drawing);
      // Kept whether or not any request waits for it (it goes out as soon as it is drawn, and is put away after).
      context.waitUntil(drawing.bytes
        .then(async (bytes) => {
          await env.CARDS.put(key, bytes, { expirationTtl: KEEP });
          known.add(key);
        })
        .catch((error) => {
          failed.set(key, Date.now());
          console.log(`card ${key}: ${error.message}`);
        })
        .finally(() => drawings.delete(key)));
    }
    const bytes = await Promise.race([drawing.bytes.catch(() => null), drawing.turned.then(() => null), sleep(DRAW).then(() => null)]);
    return bytes ? drawn(bytes) : await instead();
  } catch {
    return instead();
  }
}

/** A drawing of the card page: its bytes, once drawn; and `turned`, settled when a busy browser's turn comes too
 *  late for a request to wait on it. A busy browser (it takes one request every ten seconds on the free plan, so two
 *  new units shared together collide) is asked again when it says its turn comes, twice at most, and only while that
 *  leaves time to draw before LAST. */
function draw(env, page) {
  const asked = Date.now(), until = asked + LAST;
  let late;
  const turned = new Promise((resolve) => { late = resolve; });
  const bytes = (async () => {
    for (let tries = 0; ; tries += 1) {
      const shot = await photograph(env, page, AbortSignal.timeout(until - Date.now()));
      if (shot.bytes) return shot.bytes;
      if (!shot.again || tries === 2) throw new Error(shot.error ?? "the hosted browser stayed busy");
      if (Date.now() + shot.again + TAKES > until) throw new Error("the hosted browser's turn comes too late to draw and keep the card");
      if (Date.now() - asked + shot.again + TAKES > DRAW) late();
      await sleep(shot.again);
    }
  })();
  return { bytes, turned };
}

/** The card page with its needs named ahead of it, so the browser fetches them while the page's script is still on
 *  its way: the card's own chunk and style (behind a dynamic import), the build's manifest, and the catalog files a
 *  card reads first, which the page could only ask for once the script, the chunk and the manifest were all in,
 *  one after another. (The files by name only where this worker already holds the build's manifest; else it fetches
 *  it for the next card.) Measured on an MLP neuron's card, it is drawn in about half the time. They are named in the
 *  page's head, first thing after its charset, and not in a Link header: Cloudflare keeps a page's Link header and
 *  sends it as an Early Hint to everyone who opens that unit, who would then fetch the card's files for nothing. */
function ahead(page, unit, context, circuit) {
  const { id, kind, layer } = unit, fetched = (url) => `<link rel="preload" as="fetch" crossorigin href="${url}">`;
  // (The style as Vite's loader will ask for it, without credentials, or the browser fetches it a second time.)
  const links = SITE.card.map((path) => (path.endsWith(".js") ? `<link rel="modulepreload" href="${path}">` : `<link rel="preload" as="style" crossorigin href="${path}">`));
  links.push(fetched(`${SITE.catalog}/${id}/${SITE.builds[id]}.json`));
  const manifest = manifests.get(id);
  // (An MLP neuron's circuit has no atlas, so neither every neuron's score nor its layer's list; its links are read by range.)
  const files = kind === "h" ? ["index.json", "vocab.json", "heads/index.json", `heads/L${pad(layer)}.json`] : circuit ? ["index.json", "vocab.json"] : ["index.json", "vocab.json", "scores.json", `mlp/L${pad(layer)}/index.json`];
  if (manifest) links.push(...files.filter((path) => manifest[path]).map((path) => fetched(`${SITE.catalog}/o/${manifest[path]}`)));
  else context.waitUntil(objectUrl(id, files[0], AbortSignal.timeout(WAIT)).catch(() => {}));
  return new HTMLRewriter().on("meta[charset]", { element(element) { element.after(links.join(""), { html: true }); } }).transform(page);
}

/** A person's page with the catalog files the explorer reads first named in its head, so the browser fetches them while
 *  the script loads rather than after it runs (the vocabulary is the most of a first visit). Only what this isolate
 *  already knows is named, so the page never waits: a manifest not known yet is named itself, and read for the next. */
function first(page, unit, context) {
  const { id, model } = unit, fetched = (url) => `<link rel="preload" as="fetch" crossorigin href="${url}">`;
  const builds = [[id, ["index.json", "vocab.json", "heads/index.json"]]];
  if (model.labels && model.labels !== id && SITE.builds[model.labels]) builds.push([model.labels, ["index.json"]]);
  const links = [];
  for (const [build, files] of builds) {
    links.push(fetched(`${SITE.catalog}/${build}/${SITE.builds[build]}.json`));
    const manifest = manifests.get(build);
    if (manifest) links.push(...files.filter((path) => manifest[path]).map((path) => fetched(`${SITE.catalog}/o/${manifest[path]}`)));
    else context.waitUntil(objectUrl(build, files[0], AbortSignal.timeout(WAIT)).catch(() => {}));
  }
  return new HTMLRewriter().on("meta[charset]", { element(element) { element.after(links.join(""), { html: true }); } }).transform(page);
}

/** The hosted browser's photograph of a page, taken once the page says it is drawn (LinkCard.svelte's data-card):
 *  its bytes; or how long to wait before asking again, when the browser takes no request yet; or why there is none.
 *  The photograph must be more than an empty page's: a browser that didn't wait for the page's word (Cloudflare's
 *  own playground doesn't) would photograph a blank page, and that is never kept as a unit's card. */
async function photograph(env, page, signal) {
  const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${env.BROWSER_ACCOUNT}/browser-run/screenshot`, {
    method: "POST",
    headers: { authorization: `Bearer ${env.BROWSER_TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify({
      url: page,
      viewport: { width: 1200, height: 630, deviceScaleFactor: 2 },
      // Or until it says it can't draw (LinkCard.svelte): the photograph then tells nothing of which it was, so a page
      // that failed is known by its size, as a blank one is (BLANK).
      waitForSelector: { selector: '[data-card="drawn"], [data-card="failed"]', timeout: 15000 },
      screenshotOptions: { type: "webp", quality: 75 },
    }),
    signal,
  });
  if (response.ok && (response.headers.get("content-type") ?? "").startsWith("image/")) {
    const bytes = await response.arrayBuffer();
    return bytes.byteLength > BLANK ? { bytes } : { error: `the hosted browser's photograph is ${bytes.byteLength} bytes: a blank page` };
  }
  const said = (await response.text()).slice(0, 300);
  // One request every ten seconds on the free plan: worth one more try. Out of the day's browser time: not until tomorrow.
  if (response.status === 429 && !/limit exceeded for today/i.test(said)) return { again: Math.min(15, Number(response.headers.get("retry-after")) || 10) * 1000 };
  return { error: `the hosted browser answered ${response.status}: ${said}` };
}
