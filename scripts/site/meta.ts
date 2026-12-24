// How the site describes itself to search engines, link previews and language models, written at
// build: the head's tags and JSON-LD, a summary in #app for readers that run no script (main.ts
// takes it out as the app mounts, lib/snapshot.ts), About and Credits rendered whole into pages of
// their own, /llms.txt (from llms.md), /sitemap.xml (an index of the site's pages and each labelled
// model's, from sitemap.json) and the web app manifest. The models' facts come from src/lib/models.ts
// and the name and address from src/lib/site.ts, so none of it can drift from the explorer. No unit's
// data is written here: a model's, a layer's and a unit's words reach their pages through unfurl.js,
// which runs at Cloudflare in front of those addresses and reads the catalog; the build emits it as
// _worker.js, with _routes.json naming the addresses it runs on (below).
/// <reference types="node" />
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { createServer, type HtmlTagDescriptor, type Plugin, type ResolvedConfig } from "vite";
import catalog from "../../src/lib/catalog.json" with { type: "json" };
import { COVERAGE, COVERED, DAUGHTER, DEFAULT_MODEL, MODELS, MODEL_ORDER, bandRange, headLetter, hubHomes, type ModelId } from "../../src/lib/models.ts";
import { HOME_TITLE, ORIGIN, SITE_NAME, WEBMCP_ORIGIN_TRIAL } from "../../src/lib/site.ts";
import units from "./sitemap.json" with { type: "json" };
import { AGENT_INSTRUCTIONS, AGENT_TOOLS } from "../../src/lib/agent-tools.ts";

const DESCRIPTION = `What each neuron and attention head inside ${COVERAGE} responds to, and what it makes the model say.`;
/** The page's own description, which a search result shows (Bing flags one past 160 characters): the families only. */
const FAMILY_LIST = [...new Set(MODEL_ORDER.map((id) => MODELS[id].family))];
const SNIPPET = `What each neuron and attention head in ${FAMILY_LIST.slice(0, -1).join(", ")} and ${FAMILY_LIST.at(-1)} responds to and makes the model say, with the evidence.`;
if (SNIPPET.length > 160) throw new Error(`meta.ts: the home page's description is ${SNIPPET.length} characters, over 160`);
// The catalog and the lenses are on the Hub in two repos for each family (models.ts hubHomes), each with a card
// covering the family's models; the catalog as a whole is this site's.
const CATALOG = `${ORIGIN}/#catalog`;
const HOMES = COVERED.map(({ family }) => ({ family, ...hubHomes(family) }));
const RESEARCH = "https://github.com/stdlogits/neuron-lens";
const SOURCE = "https://github.com/stdlogits/neuron-lens.com";
// public/card.webp, the social card (AGENTS.md). Its address carries a version made from its bytes, so a new
// card has a new address: link previews (Discord's, Slack's, X's) keep a copy of the image they fetched under its
// address, out of reach of any purge on our side, and a new address is the only way past those copies.
const cardAt = (file: string) => `${ORIGIN}/${file}?v=${createHash("sha256").update(readFileSync(new URL(`../../public/${file}`, import.meta.url))).digest("hex").slice(0, 10)}`;
const CARD = {
  url: cardAt("card.webp"),
  width: 2400,
  height: 1260,
  alt: "Neuron Lens: all 233,472 of Qwen3.5-2B's neurons as points of light in a river that runs up from the lower left to the upper right, each placed along it by its layer and coloured from violet at the first layer to cyan at the last.",
};
// And the one links to Daughter's page have (unfurl.js), of the same size and kind (scripts/daughter/card.mjs draws it).
const HER_CARD = {
  url: cardAt("card-daughter.webp"),
  alt: "Neuron Lens, Daughter: a river of petals on pale paper that runs up from the lower left to the upper right, violet and blush at first and red by the end.",
};

const count = (n: number) => n.toLocaleString("en-US");
/** Gemma 4 12B's images and sounds, where its build has them (models.ts media). */
const MEDIA = (MODELS["gemma-4-12b"]?.media.length ?? 0) > 0;
const neurons = (id: ModelId) => MODELS[id].layers * MODELS[id].mlp;
const heads = (id: ModelId) => MODELS[id].totalHeads ?? MODELS[id].layers * MODELS[id].heads;

// ---------- JSON-LD

// The people and Standard Logits under the ids standardlogits.com gives them, so the two sites name
// the same organisation and members.
const A9LIM = { "@type": "Person", "@id": "https://a9l.im/#person", name: "a9lim", url: "https://a9l.im/", sameAs: ["https://github.com/a9lim", "https://x.com/_a9lim"] };
const TREETOWN = { "@type": "Person", "@id": "https://standardlogits.com/#treetown", name: "treetown", url: "https://logits.ml", sameAs: ["https://x.com/treetowntree"] };
const STDLOGITS = { "@type": "Organization", "@id": "https://standardlogits.com/#organization", name: "Standard Logits", url: "https://standardlogits.com/", sameAs: ["https://github.com/stdlogits", "https://huggingface.co/stdlogits"] };
const CREDIT = "Made by a9lim and treetown. Labels and translations by Claude Haiku 5.5.";
const creators = [{ "@id": A9LIM["@id"] }, { "@id": TREETOWN["@id"] }];

function jsonLd() {
  const models = MODEL_ORDER.map((id) => MODELS[id]);
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebSite",
        "@id": `${ORIGIN}/#website`,
        url: `${ORIGIN}/`,
        name: SITE_NAME,
        description: DESCRIPTION,
        inLanguage: "en",
        creator: creators,
        publisher: { "@id": STDLOGITS["@id"] },
        creditText: CREDIT,
      },
      {
        "@type": "WebApplication",
        "@id": `${ORIGIN}/#explorer`,
        url: `${ORIGIN}/`,
        name: SITE_NAME,
        description: DESCRIPTION,
        image: CARD.url,
        applicationCategory: "EducationalApplication",
        operatingSystem: "Any",
        browserRequirements: "Requires JavaScript",
        isAccessibleForFree: true,
        isPartOf: { "@id": `${ORIGIN}/#website` },
        about: { "@id": CATALOG },
        creator: creators,
        license: "https://www.gnu.org/licenses/agpl-3.0.html",
        codeRepository: SOURCE,
        creditText: CREDIT,
      },
      {
        "@type": "Dataset",
        "@id": CATALOG,
        url: `${ORIGIN}/guide#data`,
        name: "neuron-lens",
        alternateName: "The Neuron Lens catalog",
        // The labelled models (one shown with a sibling's labels among them).
        description: `Every MLP neuron and attention head of ${models.filter((m) => m.labelled).map((m) => `${m.name} (${count(neurons(m.id))} MLP neurons, ${count(heads(m.id))} heads)`).join(" and ")}, read three ways: from the weights through the R-lens and S-lens, from activations over 15M tokens of web, Chinese, Python and chat text, and from the exact tokens that drive each unit; and where a model's attention is gated, every OV neuron (a channel of a head's gated output), and where it has Gated DeltaNet layers, every QK neuron (a slot of the layer's memory).${MEDIA ? " Gemma 4 12B's MLP neurons are also read through 49,694 images and 49,703 sounds." : ""} Every neuron pole and head has labels in words by Claude Haiku 5.5.`,
        keywords: ["mechanistic interpretability", "neurons", "attention heads", "language models", "logit lens", "Jacobian lens", "R-lens", "S-lens", ...models.map((m) => m.name)],
        license: "https://creativecommons.org/licenses/by/4.0/",
        isAccessibleForFree: true,
        creator: creators,
        publisher: { "@id": STDLOGITS["@id"] },
        creditText: CREDIT,
        // The weight reads are made through the lenses, so the catalog is based on them as on the
        // models. Google takes only a Dataset or a URL in a Dataset's isPartOf and hasPart, and
        // neither the lenses (a model release) nor the research code is a dataset, so neither is
        // named there.
        isBasedOn: [
          ...models.filter((m) => m.labelled).map((m) => `https://huggingface.co/${m.hub}`),
          ...HOMES.map(({ family, lenses }) => ({ "@type": "CreativeWork", "@id": lenses, url: lenses, name: lenses.split("/").at(-1), description: `The R-lens and S-lens for each ${family} model`, license: "https://creativecommons.org/licenses/by/4.0/" })),
        ],
        hasPart: HOMES.map(({ catalog }) => catalog),
        citation: RESEARCH,
        measurementTechnique: ["R-lens and S-lens reads of weights", "activation statistics over 15M tokens", "exact token drivers by substitution", "labels by Claude Haiku 5.5"],
        variableMeasured: ["weight-only lens reads", "activations and top contexts", "exact token drivers", "tests of each read", "labels"],
        distribution: HOMES.map(({ catalog }) => ({ "@type": "DataDownload", contentUrl: catalog, encodingFormat: "application/vnd.apache.parquet" })),
      },
      A9LIM,
      TREETOWN,
      STDLOGITS,
    ],
  };
}

// ---------- the head

function headTags(): HtmlTagDescriptor[] {
  const meta = (attrs: Record<string, string>): HtmlTagDescriptor => ({ tag: "meta", attrs, injectTo: "head" });
  const link = (attrs: Record<string, string>): HtmlTagDescriptor => ({ tag: "link", attrs, injectTo: "head" });
  return [
    // The catalog's host, which every view reads from: the connection is opened as the page is read, before the
    // script that asks for the first file has loaded (the worker's preloads do as much where it runs; this stands for
    // a page it leaves untouched).
    link({ rel: "preconnect", href: catalog.origin, crossorigin: "" }),
    meta({ name: "description", content: SNIPPET }),
    meta({ name: "robots", content: "index, follow, max-image-preview:large, max-snippet:-1" }),
    meta({ name: "author", content: "a9lim, treetown" }),
    // No og:url: every address is served this one page, and link previews should name the one shared.
    meta({ property: "og:type", content: "website" }),
    meta({ property: "og:site_name", content: SITE_NAME }),
    meta({ property: "og:title", content: SITE_NAME }),
    meta({ property: "og:description", content: DESCRIPTION }),
    meta({ property: "og:locale", content: "en_US" }),
    meta({ property: "og:image", content: CARD.url }),
    meta({ property: "og:image:type", content: "image/webp" }),
    meta({ property: "og:image:width", content: String(CARD.width) }),
    meta({ property: "og:image:height", content: String(CARD.height) }),
    meta({ property: "og:image:alt", content: CARD.alt }),
    meta({ name: "twitter:card", content: "summary_large_image" }),
    meta({ name: "twitter:image:alt", content: CARD.alt }),
    // Discord colours a link preview's bar with the page's last theme-color; a browser takes the first that matches,
    // and index.html's two (light, dark) always do. So this one, written after them, is Discord's alone: Logprob's
    // --tint in its light tokens (70% --deep, #6a4fe0, to --late, #0b87ad, in oklch), which reads on a light or a
    // dark chat.
    meta({ name: "theme-color", content: "#4667da" }),
    link({ rel: "icon", href: "/favicon.ico", sizes: "32x32" }),
    link({ rel: "icon", href: "/favicon.svg", type: "image/svg+xml" }),
    link({ rel: "apple-touch-icon", href: "/apple-touch-icon.png" }),
    link({ rel: "manifest", href: "/manifest.webmanifest" }),
    link({ rel: "alternate", type: "text/markdown", href: "/llms.txt", title: "Neuron Lens, for language models" }),
    // Chrome's WebMCP origin trial (src/lib/site.ts), where the site has a token.
    ...(WEBMCP_ORIGIN_TRIAL ? [meta({ "http-equiv": "origin-trial", content: WEBMCP_ORIGIN_TRIAL })] : []),
    // A data block, not a script: the CSP's script-src doesn't apply to it.
    { tag: "script", attrs: { type: "application/ld+json" }, children: JSON.stringify(jsonLd()).replace(/</g, "\\u003c"), injectTo: "head" },
  ];
}

/** What a reader that runs no script finds at any address. */
function summary() {
  return `<div class="summary">
        <h1>${SITE_NAME}</h1>
        <p>${DESCRIPTION}</p>
        <p>Every address names a view: /qwen3-8b/L8/n344 is MLP neuron 344 of layer 8 in Qwen3-8B, and /gemma-4-12b/L35/Q14 Q head 14 of layer 35 in Gemma 4 12B. The explorer draws them in the browser, with JavaScript.</p>
        <ul>
          <li><a class="prose-link" href="/llms.txt">Neuron Lens for language models</a>: the method and the findings</li>
          <li>The catalog on Hugging Face, every unit's data: ${HOMES.map(({ family, catalog }) => `<a class="prose-link" href="${catalog}">${family}</a>`).join(" · ")}</li>
          <li><a class="prose-link" href="${RESEARCH}">Research and findings</a></li>
          <li><a class="prose-link" href="/guide">Guide</a>: how to find out what a neuron does, use the catalog from an AI assistant or from code, and label another model's neurons</li>
          <li><a class="prose-link" href="/about">About</a> and <a class="prose-link" href="/credits">Credits</a></li>
        </ul>
        <p>The models: ${MODEL_ORDER.map((id) => `<a class="prose-link" href="${id === DEFAULT_MODEL ? "/" : `/${id}`}">${MODELS[id].name}</a>`).join(" · ")}</p>
      </div>`;
}

// ---------- llms.txt

function llms() {
  const models = MODEL_ORDER.map((id) => MODELS[id]);
  const fill: Record<string, string> = {
    description: DESCRIPTION,
    models: [
      "| model | layers | MLP neurons a layer | heads a layer | MLP neurons | heads |",
      "| --- | --- | --- | --- | --- | --- |",
      ...models.map((m) => `| [${m.name}](https://huggingface.co/${m.hub}) | ${m.layers} | ${count(m.mlp)} | ${m.heads} | ${count(neurons(m.id))} | ${count(heads(m.id))} |`),
    ].join("\n"),
    ladder: [
      ...(models.some((m) => m.labelsFrom)
        ? [`- \`/${models.find((m) => m.labelsFrom)!.id}\`, …: the models shown with a sibling's labels, easiest and search over their own evidence (${models.filter((m) => m.labelsFrom).map((m) => `${m.name} with ${MODELS[m.labelsFrom!].name}'s`).join(", ")})\n`]
        : []),
      ...(models.some((m) => !m.labelled)
        ? [`- \`/${models.find((m) => !m.labelled)!.id}\`, …: ${models.filter((m) => !m.labelled).map((m) => m.name).join(", ")}, unlabelled: their layers list every neuron, and their search finds heads and addresses\n`]
        : []),
    ].join(""),
    links: `${new Intl.ListFormat("en").format(models.map((m) => `[${m.name}](https://huggingface.co/${m.hub})`))}: the models, ${models.length > 2 ? "all" : "both"} Apache 2.0`,
    catalogs: HOMES.map(({ family, catalog }) => `[${family}](${catalog})`).join(", "),
    lenses: HOMES.map(({ family, lenses }) => `[${family}](${lenses})`).join(", "),
    media: MEDIA
      ? "Gemma 4 12B is also run on 49,694 labelled images and 49,703 labelled sounds."
      : "Gemma 4 12B was also run on 49,694 labelled images and 49,703 labelled sounds for the findings below; those tables aren't in the catalog or the explorer yet.",
    depth: models
      .map((m) => [`- ${m.name}, ${m.layers} layers:`, ...m.bands.map((b) => `  - ${bandRange(b)}, ${b.name.toLowerCase()}: ${b.summary} ${b.reading}`)].join("\n"))
      .join("\n"),
  };
  return readFileSync(new URL("./llms.md", import.meta.url), "utf8").replace(/\{\{(\w+)\}\}/g, (_: string, key: string) => {
    if (!(key in fill)) throw new Error(`llms.md: nothing fills {{${key}}}`);
    return fill[key];
  });
}

// ---------- sitemap.xml

// /sitemap.xml is an index: the site's pages (every model's), then for each model labelled with its own labels the pages
// that ask to be indexed (scripts/site/unfurl.js): its layers' and the units scripts/site/sitemap.mjs chose (its easiest
// MLP neurons, and the heads whose labels the labeller was sure of). The rest of a model's units are reachable from these,
// and ask not to be indexed.

const urlset = (paths: string[], lastmod?: string) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${paths.map((path) => `  <url><loc>${ORIGIN}${path}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ""}</url>`).join("\n")}\n</urlset>\n`;
const UNITS = units as { generated: string; models: Record<string, { build: string; neurons: Record<string, number[]>; heads: Record<string, number[]> }> };
const listed = MODEL_ORDER.filter((id) => UNITS.models[id]);

function sitemap() {
  const maps = ["/sitemap-pages.xml", ...listed.map((id) => `/sitemap-${id}.xml`)];
  return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${maps.map((path) => `  <sitemap><loc>${ORIGIN}${path}</loc></sitemap>`).join("\n")}\n</sitemapindex>\n`;
}

/** Every model's page and heads page, and About and Credits. (The default model's page is /.) */
const pages = () => urlset(["/", "/guide", "/about", "/credits", ...MODEL_ORDER.flatMap((id) => [...(id === DEFAULT_MODEL ? [] : [`/${id}`]), `/${id}/heads`])]);

/** A labelled model's layers (their MLP neurons and their heads) and its chosen units. */
function modelSitemap(id: ModelId) {
  const { neurons, heads } = UNITS.models[id], layers = MODELS[id].layers;
  return urlset([
    ...Array.from({ length: layers }, (_, layer) => [`/${id}/L${layer}`, `/${id}/L${layer}/heads`]).flat(),
    ...Object.entries(neurons).flatMap(([layer, list]) => list.map((n) => `/${id}/L${layer}/n${n}`)),
    ...Object.entries(heads).flatMap(([layer, list]) => list.map((h) => `/${id}/L${layer}/${headLetter(MODELS[id], Number(layer))}${h}`)),
  ], UNITS.generated);
}

// ---------- manifest.webmanifest

function manifest() {
  const icon = (src: string, sizes: string, purpose = "any") => ({ src, sizes, type: src.endsWith(".svg") ? "image/svg+xml" : "image/png", purpose });
  return JSON.stringify({
    name: SITE_NAME,
    short_name: SITE_NAME,
    description: DESCRIPTION,
    id: "/",
    start_url: "/",
    scope: "/",
    display: "standalone",
    lang: "en",
    background_color: "#ffffff",
    theme_color: "#ffffff",
    categories: ["education", "science"],
    icons: [icon("/icon-192.png", "192x192"), icon("/icon-512.png", "512x512"), icon("/icon-maskable-512.png", "512x512", "maskable"), icon("/favicon.svg", "any")],
  }, null, 2) + "\n";
}

// ---------- a unit's words in a shared link (unfurl.js, which runs at Cloudflare in front of the page)

/** unfurl.js with what it needs to know of the site: each model's shape, the bands' names, whose labels it shows,
 *  where its catalog is, and the card page's own files. Pages runs a _worker.js in the build's root in place of serving files directly. */
function unfurlWorker(card: string[]): string {
  const models = Object.fromEntries(MODEL_ORDER.map((id) => {
    const model = MODELS[id];
    return [id, {
      name: model.name, hub: model.hub, catalog: hubHomes(model.family).catalog, layers: model.layers, mlp: model.mlp, heads: model.heads, totalHeads: model.totalHeads, attn: model.attn ?? 0, ...(model.attnLayers ? { attnLayers: model.attnLayers } : {}), ...(model.queryLayers ? { query: model.query, queryLayers: model.queryLayers, queryWidth: model.queryWidth } : {}), experts: model.experts ?? 0,
      poles: model.poles, headCard: model.headCard,
      bands: model.bands.map((band) => ({ name: band.short, full: band.name, summary: band.summary, first: band.first, last: band.last })),
      labels: model.labelled ? model.labelsFrom ?? id : null,
    }];
  }));
  const builds = Object.fromEntries(MODEL_ORDER.map((id) => [id, (catalog.builds as Record<string, string>)[id]]));
  // The MCP server (mcp.js) is joined to it: one file, as Pages' advanced mode takes it, the server using its readers.
  const source = `${readFileSync(new URL("./unfurl.js", import.meta.url), "utf8")}\n${readFileSync(new URL("./mcp.js", import.meta.url), "utf8")}`, slot = "/*SITE*/null";
  if (source.split(slot).length !== 2) throw new Error(`scripts/site/unfurl.js: expected one ${slot}`);
  // Its tools are the agents' tools that need no page (src/lib/agent-tools.ts).
  const tools = AGENT_TOOLS.filter((tool) => !tool.page).map(({ name, title, description, inputSchema, outputSchema }) => ({ name, title, description, inputSchema, ...(outputSchema ? { outputSchema } : {}) }));
  const site = {
    name: SITE_NAME, title: HOME_TITLE, description: DESCRIPTION, snippet: SNIPPET, origin: ORIGIN, picture: CARD.url, pictureAlt: CARD.alt, catalog: catalog.origin,
    daughter: { ...DAUGHTER, picture: HER_CARD.url, pictureAlt: HER_CARD.alt, icon: "/daughter.png", iconSvg: "/daughter.svg", iconTouch: "/daughter-touch.png" },
    defaultModel: DEFAULT_MODEL, order: MODEL_ORDER, builds, models, card,
    source: SOURCE, mcpName: MCP_NAME, mcpVersion: MCP_VERSION, instructions: AGENT_INSTRUCTIONS, tools,
  };
  // (A function, so a $& or $' in the JSON stays as it is.)
  return source.replace(slot, () => JSON.stringify(site));
}

/** The MCP server's name in reverse-DNS form (its Server Card's, and the MCP Registry's namespace for the domain), and
 *  its version: raise it when its tools change. */
const MCP_NAME = "com.neuron-lens/neuron-lens";
const MCP_VERSION = "2.2.0";

/** Which addresses reach unfurl.js: every one but the build's files (its assets and what sits at its root, About,
 *  the Guide and Credits among them), which are served as files and count as none of the account's Function requests.
 *  So the worker writes the words of the home page, a model, a layer and a unit, answers /mcp, /card/… and
 *  /.well-known/, and says 404 for an address that names nothing. Written once the build's root is complete (the
 *  pages rendered after the bundle included); Pages takes at most 100 rules. */
async function writeRoutes(config: ResolvedConfig) {
  const dir = path.resolve(config.root, config.build.outDir);
  const files = (await readdir(dir, { withFileTypes: true })).filter((entry) => entry.isFile() && !entry.name.startsWith("_") && entry.name !== "index.html");
  const exclude = ["/assets/*", "/cdn-cgi/*", ...files.map((entry) => `/${entry.name.replace(/\.html$/, "")}`).sort()];
  const routes = { version: 1, include: ["/*"], exclude };
  if (routes.include.length + exclude.length > 100) throw new Error(`_routes.json: ${routes.include.length + exclude.length} rules, over Pages' 100`);
  await writeFile(path.join(dir, "_routes.json"), JSON.stringify(routes, null, 2));
}

// ---------- the plugin

const FILES: Record<string, { type: string; make: () => string }> = {
  "llms.txt": { type: "text/markdown; charset=utf-8", make: llms },
  "sitemap.xml": { type: "application/xml; charset=utf-8", make: sitemap },
  "sitemap-pages.xml": { type: "application/xml; charset=utf-8", make: pages },
  ...Object.fromEntries(listed.map((id) => [`sitemap-${id}.xml`, { type: "application/xml; charset=utf-8", make: () => modelSitemap(id) }])),
  "manifest.webmanifest": { type: "application/manifest+json", make: manifest },
};

// ---------- About and Credits, written into the build

/** The pages that are prose, not a view of the catalog: each is rendered at build (svelte/server) into a page of its
 *  own, /about.html and /credits.html, which Pages serves at /about and /credits, so a reader that runs no script reads
 *  it whole and not the site's summary. The app replaces it as it mounts (main.ts) and draws the same page. */
const PROSE = [
  { file: "about.html", path: "/about", component: "/src/pages/About.svelte", title: `About · ${SITE_NAME}`, description: `How ${SITE_NAME} reads each neuron and attention head: what its labels say, the evidence beside them, the lenses that read the weights, and which reads to trust.` },
  { file: "guide.html", path: "/guide", component: "/src/pages/Guide.svelte", title: `Guide · ${SITE_NAME}`, description: `Using ${SITE_NAME} in interpretability research: what a neuron or head does, the units behind an idea, MCP and code access, labelling another model.` },
  { file: "credits.html", path: "/credits", component: "/src/pages/Credits.svelte", title: `Credits · ${SITE_NAME}`, description: `Who made ${SITE_NAME}, and the models, methods, data, collections and software it draws on, with their licences.` },
];

async function prerender(config: ResolvedConfig) {
  const out = (file: string) => path.resolve(config.root, config.build.outDir, file);
  const index = await readFile(out("index.html"), "utf8");
  const server = await createServer({ configFile: config.configFile, root: config.root, logLevel: "error", appType: "custom", server: { middlewareMode: true, hmr: false } });
  try {
    const { render } = (await server.ssrLoadModule("svelte/server")) as typeof import("svelte/server");
    for (const page of PROSE) {
      if (page.description.length > 160) throw new Error(`meta.ts: ${page.path}'s description is ${page.description.length} characters, over the 160 a search result shows`);
      const { default: component } = await server.ssrLoadModule(page.component);
      // (Without the comments Svelte marks its blocks with: nothing will hydrate this.)
      const body = render(component, { props: {} }).body.replace(/<!--[\s\S]*?-->/g, "").trim();
      if (body.length < 500) throw new Error(`${page.component} rendered to almost nothing (${body.length} characters)`);
      // (A function, so a $ in the page's text stays as it is.)
      const swap = (html: string, from: RegExp, to: string) => {
        if (!from.test(html)) throw new Error(`index.html: no ${from} for ${page.file}`);
        return html.replace(from, () => to);
      };
      let html = swap(index, /<title>[^<]*<\/title>/, `<title>${page.title}</title>`);
      html = swap(html, /<meta name="description" content="[^"]*"/, `<meta name="description" content="${page.description}"`);
      html = swap(html, /<meta property="og:title" content="[^"]*"/, `<meta property="og:title" content="${page.title}"`);
      html = swap(html, /<meta property="og:description" content="[^"]*"/, `<meta property="og:description" content="${page.description}"`);
      html = swap(html, /<\/head>/, `  <link rel="canonical" href="${ORIGIN}${page.path}">\n  </head>`);
      html = swap(html, /<div id="app">[\s\S]*<\/div>(?=\s*<\/body>)/, `<div id="app">\n      <div class="summary">${body}</div>\n    </div>`);
      await writeFile(out(page.file), html);
    }
  } finally {
    await server.close();
  }
}

export function siteMeta(): Plugin {
  let config: ResolvedConfig;
  return {
    name: "neuron-lens:site-meta",
    configResolved(resolved) {
      config = resolved;
    },
    // (Vite also calls closeBundle as a dev server closes, the one prerender starts included: the build only.)
    async closeBundle() {
      if (config.command !== "build" || config.build.ssr) return;
      await prerender(config);
      await writeRoutes(config);
    },
    transformIndexHtml(html) {
      const app = '<div id="app"></div>';
      if (!html.includes(app)) throw new Error(`index.html: no ${app} for the summary`);
      if (!html.includes(`<title>${SITE_NAME}</title>`)) throw new Error(`index.html: no <title>${SITE_NAME}</title> to name the home page`);
      return { html: html.replace(app, `<div id="app">\n      ${summary()}\n    </div>`).replace(`<title>${SITE_NAME}</title>`, `<title>${HOME_TITLE}</title>`), tags: headTags() };
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const name = (req.url ?? "").split("?")[0].slice(1);
        // (Its own files only: /constructor would find Object's.)
        if (!Object.hasOwn(FILES, name)) return next();
        const file = FILES[name];
        res.setHeader("Content-Type", file.type);
        res.end(file.make());
      });
    },
    generateBundle(_options, bundle) {
      for (const [fileName, file] of Object.entries(FILES)) this.emitFile({ type: "asset", fileName, source: file.make() });
      // The card page's own chunk and style hang off a dynamic import: unfurl.js names them ahead of the page.
      const card = Object.keys(bundle).filter((name) => /^assets\/LinkCard-[^/]+\.(js|css)$/.test(name)).map((name) => `/${name}`).sort();
      this.emitFile({ type: "asset", fileName: "_worker.js", source: unfurlWorker(card) });
    },
  };
}
