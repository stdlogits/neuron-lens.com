// How the site describes itself to search engines, link previews and language models, written at
// build: the head's tags and JSON-LD, a summary in #app for readers that run no script (main.ts
// clears it as the app mounts), /llms.txt (from llms.md), /sitemap.xml and the web app manifest.
// The models' facts come from src/lib/models.ts and the name and address from src/lib/site.ts, so
// none of it can drift from the explorer. Every view is drawn in the browser; no unit's data is
// written here. The one place a unit's words reach a page is unfurl.js, which runs at Cloudflare in
// front of a neuron's or a head's address and puts its label in the head for link previews; the build
// emits it as _worker.js, with _routes.json naming the addresses it runs on (below).
/// <reference types="node" />
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { HtmlTagDescriptor, Plugin } from "vite";
import catalog from "../../src/lib/catalog.json" with { type: "json" };
import { COVERAGE, DEFAULT_MODEL, MODELS, MODEL_ORDER, bandRange, type ModelId } from "../../src/lib/models.ts";
import { ORIGIN, SITE_NAME } from "../../src/lib/site.ts";

const DESCRIPTION = `What each neuron and attention head inside ${COVERAGE} responds to, and what it makes the model say.`;
const CATALOG = "https://huggingface.co/datasets/stdlogits/neuron-lens";
const RESEARCH = "https://github.com/stdlogits/neuron-lens";
const LENSES = "https://huggingface.co/stdlogits/rs-lenses";
const SOURCE = "https://github.com/stdlogits/neuron-lens.com";
// public/card.webp, drawn by scripts/site/render.mjs. Its address carries a version made from its bytes, so a new
// card has a new address: link previews (Discord's, Slack's, X's) keep a copy of the image they fetched under its
// address, out of reach of any purge on our side, and a new address is the only way past those copies.
const CARD_VERSION = createHash("sha256").update(readFileSync(new URL("../../public/card.webp", import.meta.url))).digest("hex").slice(0, 10);
const CARD = {
  url: `${ORIGIN}/card.webp?v=${CARD_VERSION}`,
  width: 2400,
  height: 1260,
  alt: "Neuron Lens: six of Qwen3-8B's neurons, each drawn in dots as what it fires on (a cup of coffee, an owl, a tree, a bell, a crescent moon and a cat), with the tokens it fires on and its ID beneath, and a thread from each down to its own layer, lit in the model's atlas.",
};

const count = (n: number) => n.toLocaleString("en-US");
const neurons = (id: ModelId) => MODELS[id].layers * MODELS[id].mlp;
const heads = (id: ModelId) => MODELS[id].totalHeads ?? MODELS[id].layers * MODELS[id].heads;

// ---------- JSON-LD

// The people and Standard Logits under the ids standardlogits.com gives them, so the two sites name
// the same organisation and members.
const A9LIM = { "@type": "Person", "@id": "https://a9l.im/#person", name: "a9lim", url: "https://a9l.im/", sameAs: ["https://github.com/a9lim", "https://x.com/_a9lim"] };
const TREETOWN = { "@type": "Person", "@id": "https://standardlogits.com/#treetown", name: "treetown", url: "https://logits.ml", sameAs: ["https://x.com/treetowntree"] };
const STDLOGITS = { "@type": "Organization", "@id": "https://standardlogits.com/#organization", name: "Standard Logits", url: "https://standardlogits.com/", sameAs: ["https://github.com/stdlogits", "https://huggingface.co/stdlogits"] };
const CREDIT = "Made by a9lim and treetown with Claude (Anthropic). Labels and translations by Claude Haiku 5.5.";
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
        url: CATALOG,
        name: "neuron-lens",
        alternateName: "The Neuron Lens catalog",
        // The release's main holds the labelled models; the other Qwen3 sizes are on its qwen3-ladder branch until released.
        description: `Every MLP neuron and attention head of ${models.filter((m) => m.labelled).map((m) => `${m.name} (${count(neurons(m.id))} neurons, ${count(heads(m.id))} heads)`).join(" and ")}, read three ways: from the weights through the R-lens and S-lens, from activations over 15M tokens of web, Chinese, Python and chat text, and from the exact tokens that drive each unit. Gemma 4 12B's neurons are also read through 49,694 images and 46,932 sounds. Every neuron pole and head has labels in words by Claude Haiku 5.5.`,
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
          { "@type": "CreativeWork", "@id": LENSES, url: LENSES, name: "rs-lenses", description: "The R-lens and S-lens for each model", license: "https://creativecommons.org/licenses/by/4.0/" },
        ],
        citation: RESEARCH,
        measurementTechnique: ["R-lens and S-lens reads of weights", "activation statistics over 15M tokens", "exact token drivers by substitution", "labels by Claude Haiku 5.5"],
        variableMeasured: ["weight-only lens reads", "activations and top contexts", "exact token drivers", "tests of each read", "labels"],
        distribution: [{ "@type": "DataDownload", contentUrl: CATALOG, encodingFormat: "application/vnd.apache.parquet" }],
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
    meta({ name: "description", content: DESCRIPTION }),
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
    // and index.html's two (light, dark) always do. So this one, written after them, is Discord's alone: Ledger's
    // --tint in its light tokens (70% --deep, #6a4fe0, to --late, #0b87ad, in oklch), which reads on a light or a
    // dark chat.
    meta({ name: "theme-color", content: "#4667da" }),
    link({ rel: "icon", href: "/favicon.ico", sizes: "32x32" }),
    link({ rel: "icon", href: "/favicon.svg", type: "image/svg+xml" }),
    link({ rel: "apple-touch-icon", href: "/apple-touch-icon.png" }),
    link({ rel: "manifest", href: "/manifest.webmanifest" }),
    link({ rel: "alternate", type: "text/markdown", href: "/llms.txt", title: "Neuron Lens, for language models" }),
    // A data block, not a script: the CSP's script-src doesn't apply to it.
    { tag: "script", attrs: { type: "application/ld+json" }, children: JSON.stringify(jsonLd()).replace(/</g, "\\u003c"), injectTo: "head" },
  ];
}

/** What a reader that runs no script finds at any address. */
function summary() {
  return `<div class="summary">
        <h1>${SITE_NAME}</h1>
        <p>${DESCRIPTION}</p>
        <p>Every address names a view: /qwen3-8b/L8/n344 is neuron 344 of layer 8 in Qwen3-8B, and /gemma-4-12b/L35/h14 head 14 of layer 35 in Gemma 4 12B. The explorer draws them in the browser, with JavaScript.</p>
        <ul>
          <li><a class="prose-link" href="/llms.txt">Neuron Lens for language models</a>: the method and the findings</li>
          <li><a class="prose-link" href="${CATALOG}">The catalog</a> on Hugging Face, every unit's data</li>
          <li><a class="prose-link" href="${RESEARCH}">Research and findings</a></li>
          <li><a class="prose-link" href="/about">About</a> and <a class="prose-link" href="/credits">Credits</a></li>
        </ul>
      </div>`;
}

// ---------- llms.txt

function llms() {
  const models = MODEL_ORDER.map((id) => MODELS[id]);
  const fill: Record<string, string> = {
    description: DESCRIPTION,
    models: [
      "| model | layers | neurons a layer | heads a layer | neurons | heads |",
      "| --- | --- | --- | --- | --- | --- |",
      ...models.map((m) => `| [${m.name}](https://huggingface.co/${m.hub}) | ${m.layers} | ${count(m.mlp)} | ${m.heads} | ${count(neurons(m.id))} | ${count(heads(m.id))} |`),
    ].join("\n"),
    ladder: [
      ...(models.some((m) => m.labelsFrom)
        ? [`- \`/${models.find((m) => m.labelsFrom)!.id}\`, …: the base models (${models.filter((m) => m.labelsFrom).map((m) => m.name).join(", ")}), shown with their post-trained models' labels, easiest and search over their own evidence\n`]
        : []),
      ...(models.some((m) => !m.labelled)
        ? [`- \`/${models.find((m) => !m.labelled)!.id}\`, …: ${models.filter((m) => !m.labelled).map((m) => m.name).join(", ")}, unlabelled: their layers list every neuron, and their search finds heads and addresses\n`]
        : []),
    ].join(""),
    links: `${new Intl.ListFormat("en").format(models.map((m) => `[${m.name}](https://huggingface.co/${m.hub})`))}: the models, ${models.length > 2 ? "all" : "both"} Apache 2.0`,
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

function sitemap() {
  // The default model's page is /.
  const paths = ["/", "/about", "/credits", ...MODEL_ORDER.flatMap((id) => [...(id === DEFAULT_MODEL ? [] : [`/${id}`]), `/${id}/heads`])];
  const urls = paths.map((path) => `  <url><loc>${ORIGIN}${path}</loc></url>`).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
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
      name: model.name, layers: model.layers, mlp: model.mlp, heads: model.heads, poles: model.poles,
      bands: model.bands.map((band) => ({ name: band.short, last: band.last })),
      labels: model.labelled ? model.labelsFrom ?? id : null,
    }];
  }));
  const builds = Object.fromEntries(MODEL_ORDER.map((id) => [id, (catalog.builds as Record<string, string>)[id]]));
  const source = readFileSync(new URL("./unfurl.js", import.meta.url), "utf8"), slot = "/*SITE*/null";
  if (source.split(slot).length !== 2) throw new Error(`scripts/site/unfurl.js: expected one ${slot}`);
  // (A function, so a $& or $' in the JSON stays as it is.)
  return source.replace(slot, () => JSON.stringify({ name: SITE_NAME, origin: ORIGIN, picture: CARD.url, catalog: catalog.origin, builds, models, card }));
}

/** Which addresses reach unfurl.js: a neuron's or a head's, in each model, and a unit's picture (/card/…). Every
 *  other request is served as a file and counts as none of the account's Function requests. (A layer's `heads` list
 *  matches the second pattern; unfurl.js hands it on untouched.) */
function unfurlRoutes(): string {
  return JSON.stringify({ version: 1, include: [...MODEL_ORDER.flatMap((id) => [`/${id}/L*/n*`, `/${id}/L*/h*`]), "/card/*"], exclude: [] }, null, 2);
}

// ---------- the plugin

const FILES: Record<string, { type: string; make: () => string }> = {
  "llms.txt": { type: "text/markdown; charset=utf-8", make: llms },
  "sitemap.xml": { type: "application/xml; charset=utf-8", make: sitemap },
  "manifest.webmanifest": { type: "application/manifest+json", make: manifest },
};

export function siteMeta(): Plugin {
  return {
    name: "neuron-lens:site-meta",
    transformIndexHtml(html) {
      const app = '<div id="app"></div>';
      if (!html.includes(app)) throw new Error(`index.html: no ${app} for the summary`);
      return { html: html.replace(app, `<div id="app">\n      ${summary()}\n    </div>`), tags: headTags() };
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
      this.emitFile({ type: "asset", fileName: "_routes.json", source: unfurlRoutes() });
    },
  };
}
