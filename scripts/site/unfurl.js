// The words a view's address carries. Every address is served the same index.html and the explorer draws each view in
// the browser, so a reader that runs no script (a link preview, a search crawler, the fetcher of an AI assistant) saw
// only the site's own title and summary whichever view it asked for. This runs at Cloudflare in front of the page, on
// the home page and the addresses under a model only (the build's _routes.json; any other request never reaches it):
// it reads the view from the catalog, as the explorer would, and writes its title, description and (for a unit) layer
// colour into the page's head, and its words into the page's body (words.js), with its one canonical address and
// whether it asks to be indexed. A model, a layer's units of any kind and a unit of any kind have words; a model's list
// of a kind but its heads, a KV or QK head's address and the tokens go out as they are. An address under a model that
// names no view goes out with a 404, and /.well-known/ answers 404. An address in a form since renamed (an OV neuron's
// a<k>, a DeltaNet layer's q<k>, the levels attn and query, a head's h<k> and an expert's e<k> or MLP<k>) is moved for
// good (301) to its name now. Whatever else goes wrong (the catalog slow or changed), the page is served as it is.
//
// Discord also reads a "component embed" from the page's head and lays the preview out from it in place of the title
// and description: the same words in its Markdown (captions in bold, the tokens it fires on as chips, a firing
// quoted with its token marked), the units it is wired to as links, and buttons to the unit, its graph and its layer.
// Every other platform, and Discord if it won't have the embed, goes by the Open Graph tags.
//
// The picture, for a link preview, is the unit's own card where the project is set up to draw one (below, "the
// picture"), and the site's card where it isn't: Cloudflare's hosted browser photographs the unit's address with ?card
// (the explorer's LinkCard.svelte), once, and the photograph is kept (in Workers KV) and served from there after.
//
// scripts/site/meta.ts bundles this, with words.js, reader.js and mcp.js and what they use of src/lib (the models, the
// kinds of unit and how each is counted and named, the format of the records), into the build's one _worker.js (Pages'
// advanced mode), so the worker reads an address and a record by the same code the explorer does. `virtual:site` is
// what else it needs to know of the site, filled in there.
import SITE from "virtual:site";
import { DAUGHTER, DEFAULT_MODEL, MODELS, isModelId } from "../../src/lib/models.ts";
import { SITE as KIND, countAt, hasSite, refAt, siteAt, standIn } from "../../src/lib/units.ts";
import { aiCatalog, apiCatalog, mcp } from "./mcp.js";
import { BUILDS, DATA, firstFiles, manifests, objectUrl } from "./reader.js";
import { addressOf, component, layerWords, modelWords, unitWords } from "./words.js";

const WAIT = 2500;                    // ms for the catalog, after which the page goes out as it is
const EMBED = true;                   // every unit's page carries Discord's embed (false: only an address with ?discord, for trying a change to it)
const PICTURE = /^\/card(\/circuit)?(\/[a-z0-9.-]+\/L\d{1,2}\/[A-Za-z]{1,3}\d{1,6})\.webp$/;
const DRAWN = 6;                      // the card's look or encoding: raise it when either changes, and every card is drawn again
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
const ROBOTS = "index, follow, max-image-preview:large, max-snippet:-1";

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
    const view = url.pathname === "/" ? (url.search ? null : { page: "model", id: DEFAULT_MODEL, model: MODELS[DEFAULT_MODEL], site: "mlp", home: true }) : viewAt(url.pathname);
    // Any other address is the missing page, said with its status, so a search engine doesn't keep it as a copy of the
    // home page; but for drowse.ai's old links (/, /neurons, /neuron-lens with a query), which the router reads.
    if (!view) return url.pathname === "/" || /^\/(neurons|neuron-lens)\/?$/.test(url.pathname) ? page : lacking(page);
    if (view.page === "missing") return lacking(page);
    if (request.method !== "GET") return page;
    const unit = view.page === "unit" ? view : null;
    // With ?card the address is the card itself, which the hosted browser opens: it needs no words, only to draw soon.
    if (unit && url.searchParams.has("card")) return ahead(page, unit, context, url.searchParams.get("card") === "circuit");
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
        if (!draws(env) || !previews) return false;
        const key = keyOf(unit, circuit);
        if (known.has(key)) return true;
        const body = await keptCard(env, unit, circuit).catch(() => null);
        if (!body) return false;
        void body.cancel();
        known.add(key);
        return true;
      };
      const [words, kept] = await Promise.all([unitWords(unit, AbortSignal.timeout(WAIT)), has(false)]);
      // The card of its connections is asked about after, only for Discord, and only for a unit that has some to draw.
      const wired = embedded && words.embed.circuit && /discord/i.test(agent) && (await has(true));
      // A picture not kept yet is named at an address of its own: whoever asks may get the site's card in its place
      // (below) and keep that under the address, which the unit's own card then never has to get past.
      const named = (circuit, there) => `${url.origin}/card${circuit ? "/circuit" : ""}${addressOf(unit)}.webp?v=${versionOf(unit)}${there ? "" : "-new"}`;
      // Discord's embed carries the words itself, so its picture is the unit's connections, where it has any to draw.
      // Anyone but a link preview is named the page's own picture (PREVIEWS).
      const pictured = previews && draws(env);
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
  const { layers, mlp, attention, tokens } = DAUGHTER;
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
/** The explorer's names for its units, blocks and levels before they were renamed (2026-12-18, and an expert's again on
 *  2026-12-23): units.ts still reads them (siteAt). An MLP neuron's mlp<k> is not moved, and is answered as n<k> is (its
 *  canonical link names that): from 2026-12-18 to 23 the site sent n<k> to mlp<k> for good, and a browser that still
 *  remembers that would be sent round in a circle. */
const RENAMED = { attn: "ov", query: "qk" };
const LEVELS = { heads: "head", experts: "expert", ov: "ov", qk: "qk", k: "k", q: "q" };
/** An address under a model in a form since renamed, as it is now (its query aside), where that names a view; else
 *  null (an old address that names nothing is missing as it is). */
function renamed(pathname) {
  const parts = partsOf(pathname);
  if (!parts || !isModelId(parts[0] ?? null) || parts.length > 3) return null;
  const last = parts.at(-1);
  if (parts.length > 1 && Object.hasOwn(RENAMED, last)) {
    const path = `/${[...parts.slice(0, -1), RENAMED[last]].map(encodeURIComponent).join("/")}`;
    return viewAt(path)?.page === "missing" ? null : path;
  }
  const view = parts.length === 3 && !/^(n|mlp)\d/.test(last) ? viewAt(pathname) : null, now = view?.page === "unit" ? addressOf(view) : null;
  return now && now.split("/")[3].replace(/\d+$/, "") !== last.replace(/\d+$/, "") ? now : null;
}

/** The view an address under a model names, as the explorer's router reads it (parse in src/lib/router.svelte.ts): the
 *  model (its MLP neurons or its heads), a layer's units of a kind, or a unit; `level` for what this has no words for
 *  (a model's list of another kind, a KV or QK head, the tokens or one token); `missing` where the router shows the
 *  missing page; null for an address that isn't a model's at all (the router's business). */
function viewAt(pathname) {
  const parts = partsOf(pathname);
  if (!parts) return null;
  const [id, second, third] = parts;
  if (!isModelId(id ?? null)) return null;
  const model = MODELS[id], missing = { page: "missing" }, level = { page: "level", id, model };
  if (parts.length > 3) return missing;
  if (second === undefined) return { page: "model", id, model, site: "mlp" };
  if (second === "tokens") return third === undefined || /^\d{1,7}$/.test(third) ? level : missing;
  const listed = (word) => (Object.hasOwn(LEVELS, word) && hasSite(model, LEVELS[word]) ? LEVELS[word] : null);
  if (third === undefined && listed(second)) return second === "heads" ? { page: "model", id, model, site: "head" } : level;
  const digits = second.match(/^L(\d{1,2})$/)?.[1], layer = Number(digits);
  if (digits === undefined || layer >= model.layers) return missing;
  if (third === undefined) return { page: "layer", id, model, layer, site: "mlp" };
  if (listed(third)) return { page: "layer", id, model, layer, site: standIn(model, listed(third), layer) };
  const [, letters, number] = third.match(/^([A-Za-z]{1,3})(\d{1,7})$/) ?? [], ref = letters ? refAt(model, layer, letters, Number(number)) : null;
  if (!ref) return missing;
  return ref.block ? level : { page: "unit", id, model, layer, site: ref.site, index: ref.index };
}

/** The page as it was, said to be missing, and kept nowhere. (At a picture's address it comes with a picture's headers,
 *  public/_headers, and Cloudflare would go on answering that for four hours after a deploy had brought the picture.) */
function lacking(page) {
  const response = new Response(page.body, { status: 404, headers: page.headers });
  response.headers.set("cache-control", "no-store");
  return response;
}
const notFound = () => new Response("Not found.\n", { status: 404, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-cache", "x-content-type-options": "nosniff" } });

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
    .on("head", { element(element) { element.append(`<link rel="canonical" href="${words.canonical}">`, { html: true }); } });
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
/** A unit's place as its kept picture's key has it: an MLP neuron's kind `mlp` and a head's `h` whatever their letters
 *  now, so the cards kept before those took theirs (2026-12) are still found by the previews that name them. */
const pathOf = ({ id, layer, site, index }) => `/${id}/L${layer}/${{ mlp: "mlp", head: "h" }[site] ?? KIND[site].letters}${index}`;
/** What a unit's card was drawn from: the card's look and the builds it reads (its own and, for a base model, the
 *  one its labels come from). Another of either is another picture, at another address and under another key. */
const versionOf = ({ id, model }) => [DRAWN, BUILDS[id], model.labelsFrom ? BUILDS[model.labelsFrom] : ""].filter(Boolean).join("-");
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
  const unit = path && (request.method === "GET" || request.method === "HEAD") ? viewAt(path) : null;
  if (unit?.page !== "unit") return new Response("No such card.\n", { status: 404, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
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
  const { id, model, site, layer } = unit, fetched = (url) => `<link rel="preload" as="fetch" crossorigin href="${url}">`;
  // (The style as Vite's loader will ask for it, without credentials, or the browser fetches it a second time.)
  const links = SITE.card.map((path) => (path.endsWith(".js") ? `<link rel="modulepreload" href="${path}">` : `<link rel="preload" as="style" crossorigin href="${path}">`));
  links.push(fetched(`${DATA}/${id}/${BUILDS[id]}.json`));
  // (A circuit has no atlas, so neither every unit's score nor its layer's list; its links are read by range.)
  const manifest = manifests.get(id), files = firstFiles(model, site, layer, circuit);
  if (manifest) links.push(...files.filter((path) => manifest[path]).map((path) => fetched(`${DATA}/o/${manifest[path]}`)));
  else context.waitUntil(objectUrl(id, files[0], AbortSignal.timeout(WAIT)).catch(() => {}));
  return new HTMLRewriter().on("meta[charset]", { element(element) { element.after(links.join(""), { html: true }); } }).transform(page);
}

/** A person's page with the catalog files the explorer reads first named in its head, so the browser fetches them while
 *  the script loads rather than after it runs (the vocabulary is the most of a first visit). Only what this isolate
 *  already knows is named, so the page never waits: a manifest not known yet is named itself, and read for the next. */
function first(page, unit, context) {
  const { id, model } = unit, fetched = (url) => `<link rel="preload" as="fetch" crossorigin href="${url}">`;
  const builds = [[id, ["index.json", "vocab.json", "head/rows.json"]]];
  if (model.labelsFrom) builds.push([model.labelsFrom, ["index.json"]]);
  const links = [];
  for (const [build, files] of builds) {
    links.push(fetched(`${DATA}/${build}/${BUILDS[build]}.json`));
    const manifest = manifests.get(build);
    if (manifest) links.push(...files.filter((path) => manifest[path]).map((path) => fetched(`${DATA}/o/${manifest[path]}`)));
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
