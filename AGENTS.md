# AGENTS.md

## What this is

The source of [neuron-lens.com](https://neuron-lens.com): the Neuron Lens explorer of the MLP neurons, OV neurons,
QK neurons and attention heads of Qwen3 from 0.6B to 14B and Qwen3.5 from 0.8B to 9B (post-trained and base), their mixtures of
experts Qwen3-30B-A3B and Qwen3.5-35B-A3B, Gemma 4 12B (base and IT), OLMo 3 7B's and Olmo Hybrid 7B's checkpoints, Olmicro from 275M to 2.7B
(base) and Pythia from 14M to 6.9B (`src/lib/catalog.json` names each build; every model but Pythia and the mixtures of
experts carries labels, the Qwen bases and OLMo 3's and Olmo Hybrid's other checkpoints a sibling's),
with its About, Guide and Credits pages. A static single-page app
(Vite 8, Svelte 5 runes, TypeScript; no SvelteKit, and no server code but `scripts/site/unfurl.js` and the MCP
server joined to it, below) over a prebuilt catalog of static files.
It left [drowse.ai](https://drowse.ai) (`stdlogits/drowse.ai`), which now redirects its old
`/neuron-lens` and `/neurons` links here; `src/lib/router.svelte.ts` rewrites their queries to paths.

## Layout

- `src/main.ts`, `src/App.svelte`: the shell (header, footer, page switch). About, the Guide, Credits, the missing
  page, the link card and the full-screen graph are chunks of their own, imported when shown and fetched ahead once the
  browser is idle; so are the agent tools, imported only where the browser offers WebMCP (below, "What the site says
  about itself").
- `src/explorer/`: the explorer. `lens.svelte.ts` is its state (get it with `useLens()`): it reads the
  address, loads what that place needs and changes place only by going to another address. The tables the
  catalog gives (the index, a layer's rows, the shades) are held as they come (`$state.raw`), replaced whole
  and never changed in place: behind a deep proxy, sorting a sparse model's layer held the page for a third of a
  second. The rest are its parts: `Atlas` (and `atlas/`), `graph/` (the unit's connections: `trace.ts` walks them,
  `layout.ts` places them, `stage.ts` moves them, `Graph` draws them (its links on a canvas, `ink.ts`), `Connections` is the rail, `Navigator` the same graph full
  screen with its Find (`find.ts`), `Card` a tapped unit's card), `UnitView` (and `unit/`), `Search`
  (and `search/`), `media/`, `ModelPicker` (the model's three rows, each a `Picker` row on a phone), `hold.svelte.ts`
  (a box keeping its height while what replaces it loads), and `LinkCard`, a unit drawn as the picture its shared link carries.
- `src/pages/`: About, the Guide (how to use the site in research: finding what a unit does, the units behind an
  idea, the MCP server, the data, labelling another model), Credits, the missing page (`NotFound.svelte`, its kinds in
  `missing/`: below, "The missing page").
- `src/daughter/`: the page of EIM-1's Daughter, an Easter egg (below, "Daughter").
- `src/lib/`: `data.ts` (the catalog's types and loaders), `models.ts` (each model's shape, its depth
  ramp and the words for its depth bands; the models listed are those with a build in `catalog.json`), `depth.json`
  (every model's reading plan and bands, with the numbers their words cite) and `ladder.json` (every other
  model's profile, beside Qwen3-8B's and Gemma 4 12B's own), both written by `bands.py` (below), `router.svelte.ts` (every view is a path), `missing.ts` (why an
  address has none), `site.ts` (the
  name and origin), `translate.svelte.ts` (the translations, and the site's `Translator` for Logprob),
  `theme.ts` (the theme, from Logprob's `createTheme`), `media.ts`, `keys.svelte.ts` (whether the viewer has keys,
  so the page names shortcuts only then), `snapshot.ts` (the words a page arrives with, kept until its first view
  draws), `agent-tools.ts` (the tools agents get, described once) and `webmcp.ts` (the page's WebMCP tools).
- `src/styles/site.css`: the site's own rules over Logprob's: the spacing's three steps (below, "Design"), the tip
  letting presses through, and the no-script summary.
- `@stdlogits/logprob` (below, "Design"): the tokens, faces and base styles, motion, the tip, the
  theme and the shared pieces (`Segmented`, `Tabs`, `Token`, `Swap`, `MorphText`, `Icon`, …).
- `public/`: copied into the build as is. `_headers` (CSP, security headers, caching), `robots.txt`,
  the mark (`favicon.svg`) and the images drawn from it and the card (below). `vite.config.ts` serves Logprob's `theme-preflight.js` beside them
  (it applies the stored theme before first paint; a file, not inline, because the CSP allows no inline
  script); `index.html` gives it the theme's key.
- `catalog/` (gitignored): the built catalog, which the dev server serves at `/data` and the site reads
  from R2 (below, "The catalog").
- `scripts/neurons/`: the catalog's build (below). `scripts/catalog/`: its upload to R2 and the prune of
  builds no longer named, the bucket's CORS rules and robots.txt, and the dev server's `/data`. `scripts/site/`: what the site says about
  itself (below: `meta.ts`, `unfurl.js`, `mcp.js`, `sitemap.mjs`), and `absent.mjs`, the missing page's 404 neurons.
  `scripts/deploy.sh`, `scripts/verify-deployment.mjs`: deploy and the live check;
  `scripts/wrangler.sh`: the account and sign-in every Wrangler call uses.
- `e2e/`: Playwright specs on a mock catalog (`e2e/fixtures/catalog`, committed: a few units cut from
  `catalog/` by `e2e/fixtures/build.mjs`, ~0.5 MB); `agents.spec.ts` runs the page's WebMCP tools.
- `CONTRIBUTING.md`, `SECURITY.md`, `.github/` (CI, the issue forms, Dependabot for CI's actions): what
  the repository tells people outside it. CONTRIBUTING repeats this file's conventions that CI can't
  check, so the two drift apart unless a change to one reaches the other. Security reports go through private advisories only, with no email. The
  issue forms send the analysis to `stdlogits/neuron-lens` and the design to `stdlogits/logprob`.

Addresses: `/`, `/<model>`, `/<model>/L<layer>`, `/<model>/L<layer>/n<neuron>`, `/<model>/heads`,
`/<model>/L<layer>/heads`, `/<model>/L<layer>/Q<head>` or `/V<head>` (and the levels past them, below: "Units past
neurons and heads"), `/about`, `/guide`, `/credits`. In an address and an ID, a **unit** is in lower case: `n` for an
MLP neuron (`L8n344`), `ov` for an OV neuron (`L3ov17`) and `qk` for a QK neuron (`L7qk440`). A **block**, which owns the
weights its units are channels of, is in capitals (a9's call, 2026-12-18): an expert is `N`, for the neurons `n` it holds
(`L24N17`; `n` and `N` are Luna's call, 2026-12-23), and a head is named by the weights it owns. A softmax
attention layer's head (a query head) is a Q head (`L20Q17`), a Gated DeltaNet layer's head (a value head, owning its
value, write strength, decay, gate and output) a V head (`L21V19`), a DeltaNet key head (owning the query and key its
V heads share) a QK head (`L21QK9`). So `/L24/n17` is MLP neuron 17 and `/L24/N17` expert 17, `/L21/qk9` is QK neuron 9
and `/L21/QK9` QK head 9, and matching is case-sensitive. The catalog's folders and columns, and
the tools' `mlp_neuron`, keep `mlp`. A head's letter is its layer's kind (`deltaNetAt` in `models.ts`: a layer is a DeltaNet's where it has QK neurons), and the other letter names nothing there: Qwen3.5, Olmicro
and Olmo Hybrid mix the two. `KV<k>` (a softmax layer's shared key and value head) and lower-case `k<k>` are kept free
for K neurons, not built. An MLP neuron's `mlp<k>` and an expert's `MLP<k>` (2026-12-18 to 23), 3.x's `a<k>`, `q<k>`,
`/attn` and `/query`, and 3.x's and 4.0's `h<k>` (a head, Q or V by its layer) and `e<k>` (an expert) still read, rewritten
to them: `parse` reads both and `href` writes the new, and the worker answers an old address with a 301 to its new one, but
for `mlp<k>` (below, "What the site says about itself"). So
lower-case `q440` is still the old QK neuron, and `Q17` the new Q head. A key head had no address before; its strip's
name (`L13k7`) was never one. A unit's address with `?graph` opens its connections full screen, and with `?card` is its link card alone (below, "What the site says about itself"). The worker also answers `/mcp` (the MCP server), `/mcp/server-card`, `/.well-known/ai-catalog.json` and `/.well-known/api-catalog`. Anything else is the missing page, which says what is wrong with it (below, "The missing page"), answered with a 404. Bare addresses are Qwen3-8B.

## Design

The site is drawn in Logprob, the design language of every Standard Logits product, which lives in
[`stdlogits/logprob`](https://github.com/stdlogits/logprob): the package `@stdlogits/logprob`, pinned in
`package.json` to a tag. Its `DESIGN.md` (`node_modules/@stdlogits/logprob/DESIGN.md` at the pinned
version) is the design, and its tokens, faces, motion, tip, theme and pieces are the only ones the site
uses. A change to Logprob lands in that repository first, as a new tag, and reaches the site as a pin
bump; a piece copied into the site to change it would split the site from every other Standard Logits
surface. This repository's `DESIGN.md` lists what the site
draws for itself.

The site follows Logprob exactly: flat and borderless, the depth tint as the one accent and only as fill, Wix
Madefor only with tabular numbers, motion on one curve through its actions and `Swap`/`MorphText`, show
rather than tell (no explanatory paragraphs or provenance in the explorer; tips and the About page
hold the words). The only credit in the explorer is "Labels by Claude Haiku 5.5" (on a borrower, "…, written for
Qwen3-8B" or whichever sibling lent them); above it sits the
labeller's note on the chosen labels, which is evidence for them, not an explanation of the site. A
unit's view shows all of its evidence on one page, with nothing behind a "more" button, sorted into
baskets under a bar that stays in reach, in this order: Weights (every read the labeller saw, and what it adds
beyond what it reads), Stream (what the residual holds where it fires, which never reached the labeller) and
Firings (its images and sounds, its firings, what it does in real text, what the model says next there,
how often and how hard).
A head has the same three: Weights holds its QK and OV reads with how it attends and copies, Stream what its own output says where it fires, and Firings also what it attends to and its attention pattern.
A head's QK diagonal, a token at the query seeking an earlier copy of itself, is read twice: with the query through the S-lens
(the token it holds: duplicate-token heads) and through the R-lens (the token it is about to say: copy suppression's lookup).
Each model trusts the first up to a layer and the second from the next (`self` in the builder's profile, from neuron-lens findings §10 and §15).
Each read shows its normal list, or with the Distinctive switch beside English its layer-contrastive (z) list; a
normal list left with nothing once hub tokens are gone shows its distinctive list instead (most of Stream's early reads).
Every model's depth bands are neuron-lens's, cut from its reading plan (`arch.PLANS`, findings §8: which read a label card
shows at each depth, set by blind ratings of each read's coherence), in order: sensory layers, whose cards read what drives
a neuron through the S-lens; association layers, through the R-lens, which there often names a concept associated with
what it fires on; workspace layers; and motor layers, from where a write often reads as the next word. A plan may skip one
(Gemma 4 has no sensory band, Qwen3-1.7B no workspace band). The same plan says which read is lit on each side: the
card's input read, the R-lens write read at every depth, and a head's OV read by the plan's head line. Any other read is
quiet until pointed at, and comes last; so is a read the findings say fails on that model. The catalog keeps no per-unit test of a read
(neuron-lens: a read that misses a unit's firings isn't wrong for it), so the site shows none and nothing lifts a read out of quiet.
Left is always what comes in and right what goes out. Beside them the rail holds its connections: a
directed graph at true depth, and its strongest links in words. The graph opens at Near (only the units most
of its flow passes through); Far and All follow it further. Wired to, driven by and fires with are
three relations and stay three views (findings §12) on every kind of neuron and on heads; on a head, both Driven by and Wired to
split over its three inputs (Value, Query, Key), with Wired to shown once the model's build carries head weight edges.
Each view but Fires with also shows the unit's siblings, beside it in its own row (a9's idea, 2026-11-17): units of its layer (heads for
a head) that share both what feeds it and what it feeds in that view's relation. They are a kind of node, like what is above and below it,
and not a fourth relation, so Wired to and Driven by each have their own. `siblings` in `trace.ts` reads them from the unit's first parents'
and children's records, already on the page: each parent's links down into the row and each child's up from it, weighted as the walk
weighs the unit's own, summed per unit, a sibling sharing both the same way (their geometric mean). Fires with has none: its lists hold
only earlier MLP neurons, one way. On Qwen3-8B their labels share a word with the unit's about half the time, against 6% for random units of the layer. A link's sign has no colour of its own, since the one
hue is depth: a link that pushes against is grey and dashed. Full screen, the graph moves like a map, held over the
graph whatever its shape, and keeps its titles one size on screen, each placed where it covers no mark and no other
title; one without room waits for a closer zoom. Its Find (`find.ts`) narrows it to the units an ID or a word finds.
A touch has no hover, so a tap on a unit in either graph opens its card rather than going there.
The model is picked in three rows, the same for every model (`ModelPicker.svelte`): its family, its size (always the
parameter count), and how far it was trained (`kindOf` in `models.ts`: post-trained or base, or the stage where a family
names its stages, as OLMo 3's and Olmo Hybrid's Base, Instruct and Think do), a row with one option showing it as a single pill (Luna's
call, 2026-12-01). Where every family's rows fit as Logprob's pills they are pills; where any would run off the row (a
phone), all three stand as rows of one width and height, family and size as the system's menu and the training row as
a segmented pill across the row (`Picker.svelte`). About's depth figure picks among the labelled ones as the pills do. Another model keeps the place (a9's call): the same layer and neuron or
head number, clipped to its shape and never matched to a similar unit, in the scope it was in where the other model has
it, and the side being read. Where the other model has only heads, an OV or QK neuron goes to its own (the head it is
a channel of, or the first head that reads its key head), and a QK head's own address stays one. A head chosen on an
ungated model keeps its number in a gated one's Heads scope; with none chosen, the Attention tab's All there is its OV
neurons. The one exception is a pruning
(neuron-lens findings §20): Qwen3-4B and Qwen3-0.6B were pruned from Qwen3-8B and Qwen3-1.7B, and Qwen3.5-4B and
Qwen3.5-0.8B from Qwen3.5-9B and Qwen3.5-2B, so between a pruned model and
its parent, post-trained or base, an MLP neuron goes to its traced counterpart, provisional or not, and to the same number only
where none is traced (a near-silent neuron, or one the pruning cut) (a9's call, 2026-11-16). Heads keep their numbers,
which are the parent's, and so do a gated head's OV and QK neurons (Qwen3.5 kept heads and channels whole and
in order). A pruned model's MLP neuron, OV neuron or QK neuron also names its parent at the end of its meta line,
and a parent's its child or that it was cut (`UnitBar.svelte`; DESIGN.md); an OV or QK neuron does once the
lineage build holds its kind's file (neuron-lens's twin tables, with how sure each index is).
A model with a labelled sibling (`labelsFrom` in `models.ts`, neuron-lens's 10_labels `sibling`: a base model's post-trained model, OLMo 3 7B Instruct for OLMo 3's base and other stages, Olmo Hybrid 7B Instruct DPO for Olmo Hybrid's) shows that model's labels, ratings
and search over its own evidence (a9's call: the two are empirically close enough that the labels hold), its labels in
italic wherever they show, as lent (Logprob's `lent`; a9's call). Its build stays
unlabelled; `src/lib/data.ts`'s loaders merge the lender's build into it (titles, scores and confidences in the rows,
graph records and details; the easiest list, the scores texture, the terms and the word index), so nothing above them
knows, and a borrower's graph reads two records a node. Its OV neurons and QK neurons are the exception:
their loaders read the model's own build, which carries the label tables the pipeline copied from the sibling
(`fetch.py` always takes them).
An unlabelled model (a size whose labels aren't released yet, and its base) draws every unit faint, and its search finds
heads, tokens and addresses only (a9's calls).
Phone widths down to 320 px must not scroll sideways.
Spacing between blocks takes one of the site's three steps (`src/styles/site.css`; DESIGN.md), on every page alike
(Luna's call, 2026-12-01): `--space-group` between a group's rows (a picker's, a field and its hint, a label and its
tokens), `--space-item` between the things in a section, `--space-section` between sections (the header and a page's
title, the explorer's intro, atlas and unit, a unit's baskets and the columns they stack into on a phone, a page's
parts). Phones take the smaller steps on their own. A new block takes one of the three, rather than a raw `--sN` or a
breakpoint of its own for its gaps, which is what keeps every page's rhythm the same; Logprob's raw steps stay for
gutters between columns side by side, a control's own padding and spacing within a line.
Keys are named only where there are keys: a hint or tip that names a shortcut shows only while `keys.on`
(`src/lib/keys.svelte.ts`: a fine pointer, or a key pressed outside a text field).
The unit and its rail are laid out by the width the explorer has (container queries in `Explorer.svelte`'s panes, not
the screen's width). Under 736 px (a phone, a narrow window, a tablet upright) the unit comes first, its number and
labels in the first screen under the atlas, then its baskets, then the rail, and the basket bar then ends with a fourth
entry, Connections, that goes to the rail (`unit/BasketBar.svelte`). From 736 px the rail stands on the left beside
the unit at 340 px, graph above lists, both part of the page and scrolling with it, the shorter leaving blank space
under it (Luna's call, 2026-11-23: neither column scrolls on its own).

`main.ts` loads `@stdlogits/logprob/logprob.css`, then `site.css`, and installs `translator` with
`setTranslator` before mounting. The dev server serves Logprob as source rather than pre-bundling it
(`optimizeDeps.exclude`), because vite-plugin-svelte's pre-bundling hands its `.svelte.ts` modules to
Svelte with their types still in; that also needs vite-plugin-svelte 7.3.1 or newer, which finds a
`node_modules` component's CSS under Vite's `?v=` query.

## What the site says about itself

Every view's address is served the same `index.html`, and the explorer draws each view in the browser, so
crawlers, link previews and language models that run no script see only what the build and the worker write into
it. `scripts/site/meta.ts`, a Vite plugin, writes the build's part, from `src/lib/models.ts`, `src/lib/site.ts` and
`src/lib/agent-tools.ts`: the description, Open Graph and Twitter tags, icons and JSON-LD (the site, the
explorer, the catalog as a schema.org `Dataset` with its Hub release as its id, a9lim under a9l.im's
person id, and treetown and Standard Logits under standardlogits.com's); a short summary in `#app` for readers without
script, with a link to every model and the Guide (hidden by `@media (scripting: enabled)`); `/llms.txt` from
`scripts/site/llms.md`; the sitemaps (below); and the web app manifest. About, the Guide and Credits are prose, not
views of the catalog, so `meta.ts` renders each at build (`PROSE`: `svelte/server` through Vite's SSR loader) into
`about.html`, `guide.html` and `credits.html`, which Pages serves at `/about`, `/guide` and `/credits`, and a reader
without script reads the page whole. `main.ts` takes the words a page arrives with out of `#app` as it mounts
(`holdSnapshot`, `src/lib/snapshot.ts`) and puts them back where the view would be only if its first view can't load
(the catalog unreachable, or refused to a crawler's renderer), so that reader is left with the page's words rather
than an empty explorer. `App.svelte` keeps one canonical link, the one the page arrives with, changed as the view
changes (its query dropped), and marks the missing page `noindex`. There is no `og:url`: every address is
served this page, so a static one would name the home page for all of them.

The site describes the project and points at the Hub release. Until 2026-12-01 it wrote no unit's data as text (a9's
call: anyone who wants the data uses `stdlogits/neuron-lens`) but the words of a shared link to a unit; since then
(Luna's call), a model's, a layer's and a unit's page each carry their own words for readers that run no script
(next), since a search engine or an assistant's fetcher otherwise reads every view as the site's summary. Those words
are what the explorer shows first there, never more, as plain HTML with links to the views around it, and they say
the labels are Claude Haiku's. A page asks to be indexed only where its labels are its model's own and sure: every
model's page, a labelled model's layers, its most legible MLP neurons and its heads labelled at 60 of 100 or more (`SURE` in
`unfurl.js`). A base model's layers and units (lent labels), an unlabelled model's, and every other unit ask not to
be (`noindex, follow`), and are still followed. `/sitemap.xml` is an index of `sitemap-pages.xml` (the home page,
About, the Guide, Credits, every model's page and heads page) and a `sitemap-<model>.xml` for each model labelled
with its own labels (its layers and the units that ask to be indexed), whose units come from
`scripts/site/sitemap.json`: `node scripts/site/sitemap.mjs` writes it from the builds on R2, so it needs a rerun
when a labelled model's build changes. `robots.txt` welcomes every crawler, and its `Content-Signal` line
(contentsignals.org) says search, AI answers and AI training may all use the pages (Luna's call, 2026-12-01). ClaudeBot
has a group of its own with `Crawl-delay: 2` (Luna's call, 2026-12-01): its first crawl came at some 40,000 pages an
hour, each a worker request against the free plan's 100,000 a day, and Anthropic documents that it keeps to the delay.
A crawler reads only the group that names it, so that group repeats the rest. GPTBot documents no such setting, and
on the free plan its crawl alone (some 160,000 pages a day on 2026-12-01) passes the allowance. The catalog's own host,
`data.neuron-lens.com`, lets Googlebot and bingbot read it and keeps every other crawler out
(`scripts/catalog/robots.txt`, which `deploy.sh` puts there): Google and Bing draw a page by running its script, and a
robots.txt that kept them out of the catalog would keep them from every file the page reads. Its files are no search
result, though: a Response Header Transform Rule on the zone ("Keep catalog files out of search results") sets
`X-Robots-Tag: noindex` on every answer of that host. A page's title fits a search result's 70 characters and its
own description 160 (Bing flags more): `unfurl.js` cuts a unit's label to fit its title, as the explorer does, and
writes a shorter description than its link preview's, and `meta.ts` refuses a build whose home page or prose page
describes itself in more.

`scripts/site/unfurl.js` writes those words, and is, with the MCP server joined to it (below), the site's one piece
of server code: Pages runs it (advanced mode: `meta.ts` joins `scripts/site/mcp.js` to it and writes both into the
build as `_worker.js`, one file with no imports, filled in from `src/lib/models.ts`, `src/lib/catalog.json` and
`src/lib/agent-tools.ts`) in front of every address but the build's own files. `_routes.json`, also written by
`meta.ts` once the build's root is complete (`writeRoutes`), excludes those one by one (`/assets/*`, `/cdn-cgi/*`
and every file at the root, About, the Guide and Credits among them; Pages takes at most 100 rules), so they are
served as files and count as none of the account's Function requests. The worker reads an address as the router
does (`viewAt`, which mirrors `parse` in `src/lib/router.svelte.ts`): one that names no view, or the missing page,
goes out with a 404 that is kept nowhere (at a picture's address it would come with a picture's `Cache-Control`, and
Cloudflare go on saying so for four hours after a deploy had brought the picture), but for `/` with a query and `/neurons` and `/neuron-lens` (drowse.ai's old links, which the
router reads). An address in an earlier form that names a view in its new one (`a<k>`, `q<k>`, `h<k>`, `e<k>` or `MLP<k>` after
a layer, or a model's or layer's `/attn` or `/query`; `h<k>` to `Q<k>` or `V<k>` by its layer) is answered, for every
reader and method, with a 301 to that form (`renamed` in
`unfurl.js`; its query kept, cached a day so the names can still change), and one that names nothing keeps its 404; a
card's address in an old form is read as the new. An MLP neuron's `mlp<k>` is answered as `n<k>` is, with `n<k>` for its
canonical link, and the router rewrites it: from 2026-12-18 to 23 the worker sent `n<k>` to `mlp<k>`, and a browser that
still had that kept would go round in a circle. Under `/.well-known/` it answers only the AI Catalog and the API catalog (below). A person's browser opening a view
(`Sec-Fetch-Dest: document` from no crawler `BOTS` knows) isn't kept waiting for the catalog: its page goes out with
nothing rewritten but preloads in its head of what the explorer reads first (`first`: the build's manifest, and the
index, vocabulary and heads index once this isolate holds the manifest). For anyone else it writes a model's page
(`modelWords`: its shape, its depth bands, its layers and the units the labeller was surest of), a layer's
(`layerWords`: its band, and its most legible MLP neurons or its heads with their labels) or a unit's (`describe`), and
rewrites the page's `<title>` (as the explorer sets it), its description, robots, `og:title`, `og:description`, its
canonical link and `#app`'s summary. It reads a unit from the catalog as the explorer does (an MLP neuron's two sides in
its layer's `mlp/L<layer>/graph.bin` (or `graph-1.bin`, where it is split) and its detail in the units pack; a head's record and its layer's `heads/L<layer>.json`;
an OV neuron's or a QK neuron's two records' headers in its layer's `ov/` or `qk/` `graph.bin`, whose
record width it learns from the file's size, and its detail in that folder's units pack, from the model's own build, as
`data.ts` reads them). An OV neuron's and a QK neuron's words are its three faces (a QK neuron's its query,
its key and its write, a9's call of 2026-12-14) with one firing (a QK neuron's its query's, the read's top writer
marked) and its other side; its picture is the site's card, since `LinkCard.svelte` draws only MLP neurons and heads. A
unit's page also gets its last `theme-color` (the one `meta.ts` writes for Discord's bar), and its words are, within
the 70 and 350 bytes Discord shows, the model, layer and band, what it fires on with one firing, what it makes the
model say, its other side and the labels' credit, and its layer's colour on the depth ramp in Logprob's light tokens.
A neuron is described on the side the explorer opens it on, and a base model's unit with its post-trained model's
labels. The picture is the unit's own card (next paragraph). If the catalog is slow (2.5 s), changed or missing, the
page goes out untouched; it returns what `env.ASSETS.fetch` gives it, so `_headers` still applies. It gives up if
`graph.bin` isn't the size its record widths expect, so it changes with the builder's `WIRE` and `HEAD_WIRE` and with
`src/lib/data.ts`. On the Workers Free plan it has 100,000 requests a day and 10 ms of CPU a request; the Pages
project is set to fail open, so past the allowance a page is served without its words.

A shared link to a unit also carries the unit's own picture since 2026-11-23 (Luna's call), where the
project is set up to draw them, and the site's card otherwise. `src/explorer/LinkCard.svelte` is the
picture: a unit's address with `?card` draws only its link card, 1200 × 630
in the dark tokens (DESIGN.md), and sets `data-card="drawn"` once it has, or `failed` if it hasn't in 6 s. `unfurl.js` names
`/card/<the unit's address>.webp?v=<version>` as the page's `og:image` for a link preview's fetcher (`PREVIEWS`), and
answers it. The first request from a link preview has Cloudflare's hosted browser (Browser Run's REST screenshot endpoint; Pages Functions get no browser
binding) photograph the card page at 2× as a WebP at quality 75 (70 to 115 kB), sends that, and keeps it
in Workers KV for 60 days; every later request is served what was kept, and the zone's edge caches that
answer, so a unit costs the browser's time once. The version is the card's look (`DRAWN` in `unfurl.js`:
it goes up when `LinkCard.svelte` or the photograph's settings change) and the builds the card reads, so a
new look or build is a new address and a new key; a picture not kept yet is named with `-new` after its
version, so whatever a preview fetched under that address never stands in the kept card's way. Only a link preview's
fetcher has KV asked whether the picture is kept, and only Discord's whether its connections' card is. Anyone else is
named the site's card, so a crawl reads KV not at all (GPTBot's and ClaudeBot's first, on 2026-12-01, read it some
160,000 times in a day, past the free plan's 100,000, while it asked for every page) and draws nothing; and a card's
address fetched by anyone else (one named before, in a crawler's queue) is answered with what is kept or the site's
card, never drawn. Until 2026-12-15 every reader was named the card's address and every fetch of it drew: image
crawlers (Exa's, Amazonbot, GPTBot) followed it from every unit's page, and once the account was on Workers Paid,
with no daily cap on the browser, that came to some 50,000 drawings and 40 browser hours a day. A version not shaped as
`versionOf` writes it (`VERSION`) is answered with the site's card; a HEAD never draws; and a unit whose drawing failed
isn't tried again for 10 minutes (`FAILED`), the site's card going out meanwhile. If the
browser takes over 7.5 s, is busy (it is then asked once more, in the background), is out of its day's
time, or hands back a blank page, the site's card goes out under the unit's address, uncached, and a
drawing still under way is kept for the next request. The card page goes out with preloads in its head naming
its own chunk and style, the build's manifest and the catalog files a card reads first (`ahead` in
`unfurl.js`), so the browser fetches them alongside the script (in the head and not a `Link` header, which Cloudflare
would send as an Early Hint to everyone opening the unit); a drawing takes about 3 s of the hosted
browser. `scripts/site/unit-cards/` holds the prototypes the card was drawn from, and one of a card for
Discord alone (a unit's connections) that nothing serves.

The project's settings hold what the pictures need, for Production only: the KV namespace
`neuron-lens-cards` bound as `CARDS`, the variable `BROWSER_ACCOUNT` (the account's ID) and the secret
`BROWSER_TOKEN` (the account API token `neuron-lens-cards`: Browser Run, Edit). Without all three every
unit keeps the site's card, as on a preview deployment. KV and not R2, because the catalog is already well past
R2's free 10 GB and KV's free plan holds 1 GB, some ten thousand cards. On the Workers Free plan the
hosted browser has 10 minutes a day and takes one request every 10 seconds, and KV has 100,000 reads and
1,000 writes a day. On Workers Paid neither has a daily cap: the browser bills each hour past 10 a month, and KV each
GB stored past 1, so what bounds the cards' cost is that only link previews draw them.

Agents get the catalog as tools, since 2026-12-01 (Luna's call), described once in `src/lib/agent-tools.ts`
(`AGENT_TOOLS`, with the instructions an agent reads first): `list_models`, `search_units`, `get_unit` and `get_layer`
everywhere, and in the page also `open_in_explorer` and `get_current_view`. The worker is an MCP server at `/mcp`
(`scripts/site/mcp.js`): Streamable HTTP, public and read-only, with no sign-in, session or storage, so it costs only
the project's Function requests. It speaks both eras of the protocol, as the 2026-07-28 revision lets a server: a
request carrying its version in `_meta` (2026-07-28) is served statelessly, its `MCP-Protocol-Version`, `Mcp-Method`
and `Mcp-Name` headers checked against its body; an `initialize` (2025-11-25, 2025-06-18, 2025-03-26) is answered and
that client served the same, without a session. Each answer is one JSON object (GET is 405). Any https origin may
call it, and a localhost page. Within the 10 ms of CPU, its search reads only the labels of each model's most legible
MLP neurons and of its heads (any unit is found by its id, in any case, in its new form or the first ones, and where
only case tells two apart it returns both: `qk9` in a DeltaNet layer is QK neuron 9 and QK head 9, whose `kind` is
`qk_head`, and `n17` in a sparse layer MLP neuron 17 and expert 17, `expert`; MCP 2.1.0,
and an MLP neuron's id is `L8n344` and an expert's `L24N17` from 2.2.0), and a unit's reads, which need the model's vocabulary, are left
to the explorer. `get_unit` reads every kind but experts and tokens (`kind`: `mlp_neuron`, `head`, `ov_neuron`,
`qk_neuron`; 3.x's `neuron`, `attention_neuron` and `query_neuron` are refused with the kinds named, MCP 2.0.0), an OV
neuron's and a QK neuron's without their connections, each id in its new form (a head's `headKind` is `Q head` or
`V head`; a V head and a QK neuron name their QK head, `keyHeadId`); `get_layer` lists MLP neurons (`mlpNeurons`) or heads, and
`list_models` counts each kind (`mlpNeuronsPerLayer`, `mlpNeurons`, `heads`, `ovNeurons`, `qkNeurons`). Its Server
Card is at `/mcp/server-card`, named by `/.well-known/ai-catalog.json`, where the Server Card extension's discovery
puts them (it advises against a card under `/.well-known/`, which some scanners, Cloudflare's Agent Readiness among
them, still look for); the server's name is `com.neuron-lens/neuron-lens`, and its version `MCP_VERSION` in
`meta.ts`. `/.well-known/api-catalog` (RFC 9727) names the server as the site's one API, with its card and the
Guide's part on assistants, and the home page's `Link` header (`public/_headers`) points there and at `/llms.txt`. In the page, the same tools are offered
through WebMCP (`src/lib/webmcp.ts`, on the explorer's own loaders and search): `main.ts` imports it only where the
browser has `document.modelContext`, so no other visitor loads it. Chrome offers that only behind its testing flag,
or to a site with an origin trial token (`WEBMCP_ORIGIN_TRIAL` in `src/lib/site.ts`, Chrome 149 to 162; `meta.ts`
writes it into every page, and none is set yet). A change to a tool changes both sides and raises `MCP_VERSION`.

`node scripts/site/render.mjs` draws the mark's images into `public/`: from `favicon.svg`, `favicon.ico`,
`apple-touch-icon.png` and the manifest's icons, so they follow the mark only when it is rerun. The social card (`card.webp`: WebP at
quality 92, as a9l.im's cards are) is a picture kept as it is, which `render.mjs` leaves alone: a still from the title
slide of a Standard Logits talk, every one of Qwen3.5-2B's 233,472 neurons as a light on Logprob's dark paper,
placed along a river by its layer and coloured by the depth ramp, with the name over it and nothing else. The card's
alt text (`scripts/site/meta.ts`) describes it, so it changes with the picture. `scripts/site/card.html` and `scripts/site/card/` drew
the card before it (six of Qwen3-8B's MLP neurons as figures of what they fire on, drawn in dots, each threaded down to
its layer in the model's atlas; `card/figures.py` made the figures in Blender and `card/atlas.mjs` took the atlas from
the site), and `scripts/site/paint/lens.py` painted the one before that (a lens held up to the atlas, an owl through
it); both are kept, unused.

## Daughter

`/daughter` is a page apart: a tribute to EIM-1's Daughter, a model of 256 MLP neurons, with its own paper, faces and
colours (Luna, 2026-12-23). It has five views, each with its units at addresses of their own: the MLP neurons
(`/daughter`, `/daughter/L<0-1>/n<k>`), the OV, Q and K neurons of its attention (`/daughter/ov`, `/daughter/L0/ov41`) and
the characters it knows (`/daughter/tokens`, `/daughter/tokens/15`). `/daughter/whole` shows all of it at once. Eight clicks in a row on the site's name on the home page open it, and a
click on the name there goes back (`src/lib/passage.svelte.ts`). Nothing on the site links to it, and it asks not to be
indexed (`daughterWords` in `scripts/site/unfurl.js`). It is kept out of the sitemap, `llms.txt` and `PAGES` too, since
any of them would point readers and crawlers at what is meant to be found.

- Its code and data are one chunk, fetched on the second click or at its own address, and in no other visit.
  `neurons.json` and `heads.json` are written by `scripts/daughter/neurons.py` from the Hub's dataset, and
  `attention.json`, `lines.json` and `tokens.json` by `scripts/daughter/attention.py`; the English of its lines is Claude
  Sonnet's and the labels are Gemini 4 Neon's.
- Its Chinese is set in the device's own Song face. One that has none, as an iPhone, or only SimSun, which comes in one
  weight, as Windows, is sent `song.woff2` (140 kB): Noto Serif TC cut to the page's characters by `scripts/daughter/song.py`, which also matches its weights and
  height to the Mac's Songti. It is fetched with the page and waited for (`lettered`), since a canvas writes with whatever
  is there. After new labels, the specs are what catch a character the face lacks: one names them.
- `director.svelte.ts` runs the passage and the page's motion. Everything drawn is a function of `film` (0 at the site, 4 at
  the page), so it can turn round at any point; `stage.ts` draws it in one WebGL canvas, and without WebGL or with reduced
  motion the page changes plainly.
- The tree is grown to the window (`tree.ts`): a bough round the page from 1180 px, and below that a trunk down the left with
  a branch for each kind of neuron. A resize moves the flowers from one to the other. Attention hangs from it as wisteria
  (`vine.ts`) and the characters lie on water (`pond.ts`); `beds.svelte.ts` holds what each view plants. From one view to
  another every petal is blown off and lands as the next one's (`Stage.sow`), on a clock of its own (`SWEEP`) that can be
  turned round or sent on elsewhere half way.
- A flower's colour is its neuron's kind (`kinds.ts`), and so are the pointer's, the hover card's and the accents' below the
  tree. Its rules are under `.daughter` or `:root[data-daughter]`, so none reaches the rest of the site.
- The pointer there is a leaf (`cursor.ts`). The wind takes the visitor's own arrow off the page and sweeps it home on the
  way back, as a likeness drawn in a canvas. The last 9 px home are flown by the real pointer, in cursor pictures that close
  in on its point, because changing a likeness for the real one as it lands shows as a jump (Luna, 2026-12-24). A hand that clicks the name eight times may never move, so each click says where it is (`see`);
  known only by its moves, it couldn't be drawn, and the pointer vanished and the leaf popped in.
- By night the moon is the real one, worked out from the reader's date (`moon.ts`). The tab's icon is a flower of the
  chosen unit's sort, in its kind's colour (`favicon.ts`), and the site's own icons are put back on the way out. The last
  icon's link is taken out before the next is put in: Chrome chooses as a link comes in, and would keep the old one. Until
  the page draws its own, an address of Daughter's arrives with a blossom (`public/daughter.svg`; the worker writes it in).
- Its colour is the chosen neuron's kind everywhere at rest, the site's name and the seal at the top too; both go back to
  red for the passage. The leaf changes colour by the new one soaking up it from the tip, with no shade between the two,
  which could be taken for a third kind's. Each part of the page has its own copy of the leaf (`give` in `cursor.ts`).
- When another neuron is chosen the old words dry away before the new ones soak in, the big flower closes and opens in its
  new colour, and headings glide to their new places (`Unit.svelte`). State that a `MorphText` shows is changed in a task,
  not inside an animation frame, or the new text shows for a frame before its letters turn.
- The search (`Find.svelte`, `search.ts`) works as the site's own does, in all five beds at once. It opens into frosted glass
  over the tree, each result shown by its own flower and washed in its kind's colour when looked at. A character can be
  typed in its simplified form.
- What a Q or K neuron "steers" is measured from its own side: each OV neuron's share of all that it steers (`links.feeds`).
  It is not a share of that OV neuron's firing, which is what "Steered by" gives; the two are never mixed in a list.
- In a circuit each sort of unit has a flower of its own: an open blossom for an MLP neuron, a hanging pea flower for OV, a
  cup for Q and a bell for K. A leaf is a whole head, and is drawn only where none of its own neurons is listed in its place
  (`sources` and `targets` in `circuit.ts`).
- The whole model (`Whole.svelte`) is every neuron, and a vine for each link the tables keep between two of them (22,402;
  Q-K matches and whole heads' shares are left out). `whole.ts` gathers them. It has two forms. `thicket.ts` is the main one:
  one circuit from top to bottom with the two layers as its only parts, where the flowers of a layer change places until those
  that are linked are close. `plait` in `whole.ts` is a circle that fits the window. `garland.ts` draws either in a WebGL canvas
  of its own, which borrows the tree's flowers for the way in and out (`director.lend`). All that takes long is spread over
  frames (`breath`), and is begun when the button is pointed at. Under 700 px the faintest 45% of the vines are drawn only
  for a chosen flower. A flower lights only under a pointer or by a press, never by itself (Luna, 2026-12-23).
- Phones (gone through in the iOS simulator, 2026-12-24, which shows what an emulated one doesn't). Safari paints what is
  behind its clock and address bar from the body's background, and draws nothing there that is `position: fixed`, so the
  full-screen drawings go into the paper at the foot. A page that scrolls as a finger comes down takes the tap away: the search
  opens on focus. Of quick taps it makes one click for two, or none, so the eight on the site's name are counted as the finger
  lifts (`knock`). Two fingers are told by touch events, not pointers. What a keyboard leaves of the window is measured with
  `visualViewport.pageTop` (Safari counts its `offsetTop` in the page's scroll too). The page keeps to `--gutter-left` and
  `--gutter-right`, the tree too, since a phone on its side has its camera there.
- Its specs (`e2e/daughter.spec.ts`) run without WebGL, which is slow on a machine with no graphics card. They wait for
  `.daughter.resting` first: until then the page takes no key and no press.
- `daughter.css` puts each accent's easing on the element that shows it. An inherited custom property that eases restyles
  the page on every frame.
- Its links carry a card of their own (`public/card-daughter.webp`), which `node scripts/daughter/card.mjs <dev server>`
  draws with the page's own petals: a river of them, where the site's card has its river of neurons. Its alt text
  (`HER_CARD` in `scripts/site/meta.ts`) describes it, so it changes with the picture.

## The missing page

An address with no page shows what is wrong with it. `parse` in `src/lib/router.svelte.ts` returns
`{ page: "missing", why }` wherever it turns an address down, so the page and the router can't disagree; `why` is one
of five kinds (`src/lib/missing.ts`). A page the router can't read (`/abuot`, a fourth part) gets the 404 neurons:
404 of Qwen3-8B's MLP neurons whose labels name an absence, drawn as "404" (`src/pages/missing/absent.json`, written by
`scripts/site/absent.mjs` from the word index of the build `catalog.json` names), with the nearest real address
offered when a fix is small. A first part that is no model the site has, but looks like one or is followed by a layer
(`/qwen-8b/L18/n9459`, `/Gemma-4-12B/…`), gets the models ranked by a softmax of minus their edit distance from it, as
the Standard Logits hero lists its tokens, and a way back that keeps the place, clipped to the model's shape. A layer,
MLP neuron or head at or past the model's shape (`/qwen3-8b/L52/n344`, `/qwen3-8b/L18/n30255`, `/gemma-4-12b/L28/h22`)
gets a ride along that axis into the part that isn't there, from the files the explorer already reads (the index,
`scores.json`, the heads index), loaded only then. Each kind plays once and lands; reduced motion shows where it
lands. `NotFound.svelte` loads only for a missing address, so none of it weighs on other pages. DESIGN.md describes
what each draws. The worker reads an address as `parse` does, so the same addresses go out with a 404 and the page
still draws (above, "What the site says about itself"). A layer of up to four digits, or an MLP neuron or head of up to seven, past the model's shape is read as one;
a longer number is a page.

## The catalog

The explorer reads static JSON (and Gemma 4's media packs), built into `catalog/<model>/` from neuron-lens's release
on the Hugging Face Hub, a dataset per family (`stdlogits/neuron-lens-<family>`, the model's folder in it), and
gitignored (a few GB a model). The dev server serves it at
`/data/<model>/`; the site reads it from R2 (below, "On R2"), and so does the dev server started with
`VITE_CATALOG=live` (`src/lib/data.ts`), for work that needs real units but not a local build. Stages, from the repository root (each
script's docstring has the full invocation):

0. `scripts/neurons/fetch.py <model> ... [--labels]` downloads a model's tables and tokenizer from its family's
   dataset into `.neuron-lens/hub/<model>` (gitignored), skipping files already here as the Hub holds them. A model
   labelled on its own is fetched with `--labels`; one the pipeline gave its sibling's labels (`labelled_on`: a base
   model, OLMo 3's and Olmo Hybrid's other checkpoints) is built without them and lends its sibling's (`labelsFrom`, below),
   but for its OV and QK neurons' tables, which come either way.
1. `scripts/neurons/translate.py` machine-translates non-English tokens, label terms, example contexts
   and media captions with Claude Haiku 5.5 on the Batch API (`collect`, `pilot`, `submit --cap`,
   `results`, then `fill` for what Haiku skipped). Each run keeps its state in its own folder,
   `.neuron-lens/<model>` by default (gitignored); `--parts` and `--known` let a later run (a model's
   labels, once labelled, as in `.neuron-lens/gemma-4-12b-labels`) skip what earlier runs sent. 3.0's run,
   `.neuron-lens/3.0`, is every model's collect with `--known` set to every earlier run's items, merged into one
   folder: each model's new contexts, its labels' terms and each tokenizer's vocabulary, all but Pythia's contexts
   (mostly byte fragments, a9's call). The mixtures of experts, unlabelled, have no run of their own: their contexts
   are shown untranslated, except those an earlier run already translated (a9's call). 3.1's run, `.neuron-lens/3.1`
   (2026-12-14, a9's go-ahead), read straight from the Hub (`--catalog hub:<model>,…`), is what 3.0 left: every gated
   model's OV neuron and QK neuron contexts and label terms (`--units attn,query`, now `ov,qk`), Olmo Hybrid's MLP
   neurons and heads (`--units neurons,heads`, now `mlp,heads`; its first run), and every context an earlier run answered unusably
   (`--parts again`: 461,000, mostly Haiku's echoes, of which the pilot got 90% back usable): 1.81 million contexts and
   11,500 terms, $28.64 with its `fill`, 1.44 million of the contexts usable. A rerun costs money and finds new work only when a catalog's vocabulary, labels or contexts change. A model
   appended to 3.0 later gets a run of its own, `.neuron-lens/3.0-<model>`, collected the same way (with `3.0`'s items
   among the known): Qwen3-14B-Base's contexts were 608,000, of which 58,000 no earlier run had sent.
   A pilot is a sanity check of the prompt and the parse, and one a model family is enough: a model's requests
   cost about what its family's do, so `submit` prices a run without a pilot of its own from its family's newest
   (Olmicro 275M's pilot priced the 2.7B 17% above the 2.7B's own, and Qwen3-8B's priced
   Qwen3-14B-Base within 6%). A new family, a new kind of item or a changed prompt is what earns a new one.
2. Gemma 4 only: `scripts/neurons/media.py <catalog> catalog/gemma-4-12b` packs the images and
   sounds of the collections whose licences allow showing them (its `ALLOWED` table), matched to the
   catalog by SHA-1, and their credits. The synthetic images come from the catalog folder's `media/image_synth.parquet`,
   which the Hub release leaves out. Others are linked, never hosted. `hosted.json` is keyed by document number,
   so it goes stale whenever a catalog's `media/*_docs.parquet` change. The builder (3) reads it from its output
   folder, so a build into a fresh folder needs `media.py`'s output (`media/credits.json`, `media/<modality>/hosted.json`
   and the packs) there first, or its media documents list nothing as shown.
3. `scripts/neurons/build-neuron-catalog.py <catalog> <tokenizer.json> catalog
   <translations.jsonl,...>` writes every neuron and head into `catalog/<model>/`, given every
   translation run under `.neuron-lens/` (a term or a context means the same whichever model's run translated it,
   so every run reaches every model that shows the item; a run's contexts sit in the detail files, so a new one
   means rebuilding every model). The
   model's profile (geometry, the reads that fail on it, its QK switch) sits at the top of the builder, and
   its reading plan and bands in `src/lib/depth.json`, which `scripts/neurons/bands.py <neuron-lens data/summary>
   [<model>]` copies from neuron-lens's `depth.json` (which follows changed plans only after `python -m neuron_lens.arch`
   reruns there) for every model with a build, with the spans of the census's and steering's numbers each band's words
   cite in `models.ts`. Every model but Qwen3-8B and Gemma 4 12B takes the rest of its profile from `ladder.json`, which the same
   run writes (its QK switch is the 8B's at the same relative depth), after neuron-lens's catalog queue has run its
   reads-at-firings and steering checks. A change to a plan changes which reads are lit, so every build it covers
   needs rebuilding. It is
   labelled once its release record lists labels of both sides (`labelled` in `ladder.json`). A profile's `size` is always the parameter count,
   `base` whether the model was only pretrained (every Olmicro and Pythia, OLMo 3's 1025 release and Olmo Hybrid 7B, a Qwen3 -Base), and `stage`
   its training stage where a family names them (OLMo 3: Base, Instruct and Think, each SFT, DPO and final; Olmo Hybrid: Base,
   Instruct SFT and DPO, Think SFT), all from
   its Hub id (`model_identity` in `bands.py`); the picker's third row reads them (`kindOf` in `models.ts`). Where gated
   layers differ in width (Olmicro's attention layers have half the channels of its DeltaNet layers; Olmo Hybrid's softmax
   layers, ungated, have none), `attnLayers` lists
   each layer's OV neurons, counted from the fetched `ov_neurons/acts`, and `attn` is the widest. A layer's count
   comes from `attnAt` and the model's from `attnTotal` (`models.ts`); `attn` times the layers overcounts there.
   `NEURON_LAYERS=8,21` builds a subset for development.
4. `scripts/catalog/upload.sh <model>` puts the build on R2 and names it in `src/lib/catalog.json`;
   commit that, deploy, then prune the build it replaced (below, "On R2"). A build too big for this machine (the mixtures of
   experts' fetches are 130-140 GB and their builds 26-33 GB, against 1-5 GB for a dense model's) can be fetched, built
   and uploaded on another, with its own R2 token in `scripts/wrangler.sh`'s env file and the repository's `npm ci`;
   the build id it writes into that checkout's `catalog.json` is the one to commit here. The builder's peak memory
   there is about 40 GB with `BUILD_JOBS=2` (it builds six layers at once by default). A new Qwen3-8B build also needs `node scripts/site/absent.mjs` rerun,
   since the missing page's 404 neurons carry that build's labels, and a new build of any model labelled with its own
   labels needs `node scripts/site/sitemap.mjs`, since the sitemap lists its most legible MLP neurons and surest heads.
5. The pruned pairs' links, once, apart from any model's build: `scripts/neurons/lineage.py <catalog>...
   catalog/lineage` turns the `lineage` tables of the eight models in pruned pairs (Qwen3-4B, 0.6B, 8B, 1.7B; Qwen3.5-4B,
   0.8B, 9B, 2B), each read from the first catalog folder holding it (a neuron-lens catalog, or the tables downloaded
   from the families' Hub datasets, `<model>/{mlp_neurons,ov_neurons,qk_neurons}/lineage/`), into `catalog/lineage/<model>.bin`, a 4-byte record per MLP neuron (the other
   model's MLP neuron and how it is known), and `<model>.ov.bin` and `<model>.qk.bin` the same for OV and QK
   neurons where their twin tables exist (each layer as wide as `ladder.json` says, which it checks; a kind the model's
   build doesn't carry yet, as the Qwen3.5-0.8B's and 2B's QK neurons, is skipped until a rerun), read by range
   (`loadLineage` in `data.ts`, which reads nothing for a kind the build lacks); a base reads its post-trained model's file
   (`models.ts`: `prunedFrom`, `prunedInto`, `traced`). A rerun writes the same bytes for the pairs that didn't change, so
   their objects on R2 stay as they are. `scripts/catalog/upload.sh lineage` puts it on R2 as a build of its own (`lineage/<build>.json`) and
   names it in `catalog.json`'s `lineage`, so no model's build changes with it; `deploy.sh` and the deployment check
   cover it.

Labels come from neuron-lens's `scripts/10_labels.py`, per model. The builder also works without them:
titles then fall back to a unit's media label or its peak tokens.

Each layer's MLP neurons are two kinds of file in `mlp/L<layer>/`, both read by HTTP range. `graph.bin` holds a fixed-width
record per pole (`WIRE` in the builder, 992 bytes; 1376 where the model has OV neurons, 288 more with
experts and 192 more with QK neurons): its title, where its detail is, and its 16 strongest
links per relation (including head weight edges), ids and half-floats, so a pole's record costs one small request and the graph can follow
links as far as it likes. A layer whose records outgrow an R2 object (wrangler's 300 MiB; Qwen3.5-35B-A3B's are 438 MB)
is split by sign, `graph.bin` the + poles and `graph-1.bin` the − poles, and the index says so (`graphParts`); the
explorer, the unfurler and the MCP server read either. `units-<pack>.bin` holds each MLP neuron's detail as deflated JSON, end to end, in
packs of at most 20 MiB. The builder writes JSON that refuses NaN, which a browser can't parse: a list a model pads
(a mixture of experts' drivers end in −1 and NaN) is cut at its padding. The builder inverts every `sources` table for what each pole and head drives (the
catalog lists only what drives a unit). `heads/graph.bin` holds a record per head (`HEAD_WIRE`, 1772 bytes; 2156 with OV neurons, 480 more with
experts and 96 more with QK neurons): what drives it through its value, its query and its key, what fires with it, what it drives, and its direct
weight edges per channel. OV neurons have records of their own (`ATTN_WIRE`, 96 bytes more with experts and 288
with QK neurons), and so do experts (`EXPERT_WIRE`, 1670 bytes) and QK neurons (`QUERY_WIRE`, 1382 bytes, in
`qk/L<l>/graph.bin`; OV neurons' in `ov/L<l>/`). A record's expert links come after its own, and its QK neuron links after those. Some widths
coincide (a head's 2252 is both OV neurons with QK neurons and no OV neurons with experts), so
`data.ts` reads a record by the index's `experts` and `query` and not by its width alone.
The graph's walk (`trace.ts`) goes by the finest units a build has (a layer's OV neurons in place of its heads,
an expert's MLP neurons in place of the expert), and settles a layer before the next, so it reads ahead: what already clears the floor
a few layers on is asked for at once, as a read that waits behind any needed now (`range` in `data.ts`) and
moves up when it is. The graph comes out the same; All settles in about a third of the time. A walk that ends drops the reads it asked
ahead for (`dropAhead`). A long visit stays light: `data.ts` keeps only the most recent records, details, layers and
media documents it read (`recent`), and the atlas the rows of its 8 most recent layers.

The explorer reads ahead of the next choice too (`warm`, `warmUnit` and `warmBuild` in `lens.svelte.ts`; the loaders
keep what they read, so what was asked for is in hand, or on its way, when it is shown): a model's index, heads index,
vocabulary and atlas shades, this layer's rows and this place's unit there, once its pill is pointed at (the pointer
resting 100 ms), focused or pressed (`ModelPicker.svelte`); the manifests of the builds a press away (each family's
first model, this family's sizes and kinds) once the page is idle, and of a menu's options as it opens on a phone; the
units `j` and `k` step to, once the unit shown is in; a connection the pointer rests on, in the graph or the lists;
and what a tab opens (`warmTab`: the tokens' index and the token it shows, or another tab's shades, its layer's rows
and the unit it was left at), once the tab is pointed at, focused or pressed (`Explorer.svelte`).
A viewer whose browser asks to save data (`navigator.connection.saveData`) gets only what a press asks for. A
family's models share a vocabulary (six objects for the 46 models): `loadShared` reads and parses one once for all of
them, by the address its manifest gives. The page's head opens the connection to the catalog's host (`preconnect`, in
`scripts/site/meta.ts`), as the worker's preloads do where it runs.
A unit's detail is asked for twice (`early`, on `data.ts`'s unit loaders): as soon as its record is in, without the
vocabulary (a megabyte, where a record is a few kB), its tokens' texts blank and itself marked `early`; and whole,
which takes its place. The early one is shown only if the whole one is more than `EARLY_GRACE` (250 ms,
`lens.svelte.ts`) behind it. Where the vocabulary is already read the first is the second. `UnitView` draws an early one
with a blank chip where each token will stand; whatever needs a unit's tokens (the link card) waits for the whole one.

The search reads the word index (`search/`, `write_search` in the builder): `words.json` lists every word a unit is found
by, as `stem()` keys it, sorted and front-coded, with how many units each has and how it shows; it loads whole on the
search's first hover or focus (0.6–1.2 MB gzipped). `p<NN>.bin` packs (4 MiB) hold each word's postings, a uint32 each
(the unit's id, whether the word is in its title, the word's weight, and two bits for what the unit is: an MLP neuron's pole,
a head, an OV neuron's pole or an expert; bit 29 alone marks a QK neuron's pole), a word's best first, so a search reads only the head of a long list by
range (the engine's `EXACT` and `NEAR`). A labelled model indexes every MLP neuron's and OV neuron's pole by its
label words and every expert by its labels', and its most legible MLP neurons' poles and its heads by all their words
(reads, peaks, translations); an unlabelled one, its heads. A result without a title in the index (an MLP neuron outside the
most legible, an OV neuron, an expert) gets its title from its graph record as it shows. The same field finds kept
tokens by their text (`findTokens`), lit in the tokens' field. An MLP neuron's ID needs its L or its n (`L8 344`, `8n344`; the old `8mlp344` too) and a
head's its letter, so a bare number
(`3.14`) is searched as a word; a unit's address pasted whole opens in the model it names, case and all (`parseRefs` in
`data.ts`). A typed ID is read in any case, and where only case tells two apart the search lists both, the one the case
typed names first (Enter opens it): `L21 qk9` in a DeltaNet layer is QK neuron 9 and QK head 9 (a QK head's
row opens its address), and `L24 n17` in a sparse layer MLP neuron 17 and expert 17. `q<k>` is a Q head in a softmax layer and
the old QK neuron in a DeltaNet layer, `h<k>` a head either way and `e<k>` an expert; `k` reads as nothing. The graph's
Find reads IDs the same way.

The types in `src/lib/data.ts` mirror the builder's output, so a change to one is a change to both, and the e2e mock
catalog (`node e2e/fixtures/build.mjs`) needs regenerating after it, or the specs go on testing the old shape.

A build's folders name the kinds as the addresses do: `mlp/`, `ov/` (and `ov/scores.json`) and `qk/` (and
`qk/scores.json`), with `heads/`, `experts/`, `tokens/` and `search/` beside them, and the lineage build's
`<model>.bin`, `<model>.ov.bin` and `<model>.qk.bin` (2026-12-18; 3.x's builds had `neurons/`, `attn/`, `query/` and
`.attn.bin`/`.query.bin`, which the loaders no longer read, so every model's build is from after the rename). The
formats inside keep 3.x's names, since no reader outside the site sees them: `data.ts`'s `Unit` (`"neurons"`, `"attn"`,
`"query"`), the index's `neuronsPerLayer`, `neurons`, `attn` and `query`, `ladder.json`'s `attn`, `attnLayers`,
`query` and `queryLayers`, the records' relation names and the code's identifiers. The reading plan's last S-lens
depth for an OV neuron's value is `ov_s_last` in `depth.json` (neuron-lens's `arch.Plan.ov_s_last`; the builder
refuses a `depth.json` still holding 3.x's `attn_s_last`). The builder's `stem()`
keys the word index and the variants a unit agrees on; the explorer computes the same keys with
Logprob's `stem()`, so the two must stay the same.

### Units past neurons and heads

The units form a hierarchy, experts : MLP neurons :: heads : OV neurons, and a Gated DeltaNet's key heads hold its
QK neurons. The main units are MLP neurons and OV neurons, heads only where a model's attention has no gate
(a9's call). The toolbar has three tabs, MLP, Attention and Tokens (named for the sublayer, so Attention keeps its name
through the OV/QK rename: it holds a model's heads, OV neurons and QK neurons), and beside them the tab's scopes:

| Tab | Scopes | All |
| --- | --- | --- |
| MLP | All · Experts (a sparse model) | every MLP neuron |
| Attention | All · Heads (a gated model) | each layer's finest: its QK neurons above its OV neurons, or its heads where it has neither; an ungated model's heads |
| Tokens | All | every kept token (models whose release has `tokens/reads.parquet`) |

- **All** draws every unit of each layer as a field of cells in index order, each as strong as the labeller was sure
  of it (MLP neurons from `scores.json`, OV neurons from `ov/scores.json`); j/k step through the layer most
  legible first. There is no list of the most legible (a9's call); `index.json`'s easiest MLP neurons remain for the
  search, the sitemap and the worker's words. On a gated model's Attention tab it draws each layer's finest units (a9's
  idea, 2026-12-13), as the graph's walk goes by them: a DeltaNet layer's QK neurons (from `qk/scores.json`) in a
  band above its OV neurons, cells of one size across the atlas, a full attention layer leaving that band empty,
  and a layer with neither (Olmo Hybrid's softmax attention) its heads as bars. j/k step through the kind open, and
  scrubbing across a full attention layer from a QK neuron lands on its OV neurons and comes back to QK
  neurons on the next DeltaNet layer. A head at a layer without OV neurons is drawn by both scopes, so its
  address keeps the scope the viewer was in (opened afresh, Heads). The OV neurons stand at the same height in
  every layer (a9's pick over drawing each layer from its top).
- **Experts and Heads.** The second scope draws a sparse model's experts (a field) or a gated model's heads (bars).
  Choosing one opens a field of its units under the atlas, square cells of one size (64 to a row on a wide screen, so
  a head of 256 channels stands twice as tall as one of 128), each as strong as its legibility, in index order.
  Pointing at a cell names it; a click opens it, shown in its expert or head (`?expert`, `?head`), where j/k step within
  it. Switching scope keeps an MLP neuron or OV neuron open; the strip shows in this scope only. A DeltaNet head (a V
  head) gets a second strip under its own, its QK head's QK neurons ("L21V19 holds 128 OV neurons", then "L21QK9 holds
  128 QK neurons · read by L21V18, L21V19": several V heads share one QK head on Qwen3.5, and the strip names every
  one that reads it).
- **Coming back to a tab** opens it where it was left (its unit and scope, kept outside the address as the side being
  read is: `left` in `lens.svelte.ts`), while the layer is still the one it was left at, or coming from or going to the
  tokens, which have no layer. At another layer a tab opens at its All there, as it does the first time.
- **An expert** is `/<model>/L<l>/N<k>` (`MLP<k>` before 2026-12-23, and 3.x's and 4.0's `e<k>`; an MLP neuron is `n<k>`);
  the level is `/<model>/experts` or `/<model>/L<l>/experts`. In the atlas each
  layer's experts are a field of cells, shaded by how legible each is, as heads are; an unlabelled model's are faint,
  as its other units are (a9's nit, 2026-12-14: a shade means the labeller's confidence and nothing else, so neither
  how often the router chooses an expert nor how often a QK neuron fires stands in). Its page has a row of faces (labelled: what it fires on, what the router chooses it
  for, what it writes; unlabelled: its peak tokens and its two primary weight reads), then three baskets:
  - Weights: its router row's margin over the experts' mean row, read as an MLP neuron's input is (the S-lens through
    `s_last`, then the R-lens), and its mean map read as a head's OV map is, with its copying scores;
  - Stream: at its top firings, the stream entering its MLP and the next word, then its own write and its whole MLP's;
  - Firings: its contexts; where its output is largest and where the router weighs it most; where its top firings land
    and what comes next; how often it fires and how often it is chosen (overall and by corpus slice); its typical and
    top output and its mean routing weight.

  Its bar says how often it fires and is chosen, and its weight. An MLP neuron's bar names its expert, and links to it.
- **An OV neuron** is `/<model>/L<l>/ov<n>` (3.x's `a<n>`), with `n = head · width + channel` (`?head` shows it in its head);
  the level, the Attention tab's All, is `/<model>/ov` or `/<model>/L<l>/ov` (3.x's `attn`). Its page is laid out like an MLP neuron's (its two signs, the stream
  at its firings, its contexts), with a gated head's three columns (a9's call, 2026-12-13): Fires on, what opens its gate
  (read at its own token); Attends to, what its value carries (read at the tokens its head looks at: where it looks is its
  head's choice, what it picks up there its own); Writes, its write. Each face is the labeller's label (`attends` since
  the attention relabel of 2026-12-14); a model labelled before it has no attends label, and that face shows the tokens
  its value looked at most (`sources`), else its value read's, never lent. Its bar names its head (a link) and channel, and
  whether the layer is DeltaNet or full attention. A gated head's page shows its gates (the memory gates, and the
  output gate's shared direction) beside QK and OV, and a DeltaNet head's Weights end with the QK neurons its reads of
  its memory go through most ("Reads its memory through": its OV neurons' firings split exactly over its key
  head's channels, each one's mean share).
- **A QK neuron** (findings §34) is `/<model>/L<l>/qk<n>` (3.x's `q<n>`), with `n = key head · width + channel` (`?head` shows it in
  its key head); the level, the Attention tab's All with its QK neurons listed, is `/<model>/qk` or
  `/<model>/L<l>/qk` (3.x's `query`; a full attention layer's OV neurons stand in). Its key head, a **QK head**, has no
  page of its own: its address `/<model>/L<l>/QK<k>` opens its QK neurons in it, its first shown (`/qk<k·width>?head`,
  as a layer's address shows its first unit), and stays that address until another is chosen (`keyHead` on the
  route). The router needs the width before the index loads, so it is `queryWidth` in `ladder.json` (128, or 96 on
  Olmo Hybrid; `bands.py` reads it from the fetched `qk_neurons/reads`' `channel` column). `KV<k>` and lower-case `k<k>`
  are kept free for a softmax attention's K neurons, if they are built: neuron-lens reserves Q and K neurons for a
  softmax split, so a QK neuron's two sides are its key side and its query side, never "K neuron" and "Q neuron". It is a slot of a DeltaNet layer's memory: its key writes the slot and its query
  reads it, so each sign has two sides, its key side (`k`) and its query side (`q`). Its mark is the OV neuron's tile
  turned a quarter, a rounded diamond. Its page:
  - faces: an OV neuron's three columns (a9's call, 2026-12-14), the poles as tabs: Fires on, its query (read
    at its own token, as a gate is); Attends to, its key (what the read picks up from the positions before, as a value
    is); Writes, what reading the slot writes. Unlabelled, its query's peaks, the tokens its key holds and its read's
    write tokens stand in;
  - every basket in the same order, Fires on (the query) and Attends to (the key), each column's tip naming its side,
    and Stream a third column, Writes;
  - Weights: each side's row read, its convolution's taps summed, and how far its query points toward its key;
  - Stream: where each side fires, where a read was written, and what each side's write becomes;
  - Firings: its contexts, a read's marking its top writer (⟪ ⟫) with how far back and its exact share (signed, so one
    can pass 100%), and a key's that reads a token or two back (its convolution's largest tap) marking the token it holds
    (`mark_held` in the builder retokenizes the text left of the hit, which neuron-lens decoded from whole tokens); what
    such a key holds in place of its drivers; how often and how hard, with its tap and its head's write strength or its
    query's own size.

  Its title is key → query (the slot's story), and its − sign's tip says that it reads its slot negated, mostly what the
  + key wrote (§34's population finding, not a claim about the unit). Its bar names its QK head (linked to the first
  V head reading it), its channel, DeltaNet, and where each side's convolution reads. It has no weight edges out: what it
  feeds is its own layer's OV neurons, through their value, in context.
- **Tokens.** `/<model>/tokens` draws every kept token as one wide field, a cell each in id order, as strong as its
  rank by how often it's seen (a token the catalog doesn't keep leaves its cell blank). The search finds tokens by their
  text and lights them there. `/<model>/tokens/<id>` is one token's page, its cell dotted:
  - its embedding row read forward ("Leads the model to say", `write_R`);
  - its unembedding row read back ("Said after", `read_S`);
  - each with a Distinctive switch for the `_z` lists;
  - every token in those lists links to its own page.
- **Connections.** OV neurons are a third kind of unit: pole and head records list the OV neurons they
  are driven by, are wired to and drive. An OV neuron's own record lists its links through its value and through
  its gate. Experts are a fourth: pole, head and OV neuron records list the experts they are wired from, are
  wired to and drive, each named with the input it reaches (output or router). An expert's record lists what drives its
  output and its router in context and by weight, what it is wired to, and what fires with it; nothing lists an expert
  as what drives a unit in context (its MLP neurons do), so it has no Drives, and its graph in context has nothing below it.
  Every kind of unit has its graph, with its inputs to switch between (a head's Value/Query/Key, an OV neuron's
  Value/Gate, an expert's Output/Router). The walk (`trace.ts`) goes by the finest units the build has: where a layer's
  heads have OV neurons it follows those in place of the heads, in every record that lists both (in context
  all do; by weight an MLP neuron's and an OV neuron's), and it never steps through an expert, following its MLP neurons
  instead. A path down into an OV neuron's gate ends there, as one into a head's query or key does. OV
  neurons are dots in their layer's attention row; an expert is an oblong in its MLP row. The lists beside the graph
  drop heads the same way, and keep the experts a unit is wired to, with the input each is reached through. QK
  neurons are a fifth: pole, head and OV neuron records list the QK neurons they are wired to (into their key
  or query row) and drive, and an OV neuron's the QK neurons its firings are read through. A QK neuron's
  own record lists what drives and is wired into each side (Key/Query) and the OV neurons its reads feed. A
  DeltaNet layer's graph has a third row, its QK neurons above its OV neurons. In context (a9's idea,
  2026-12-13) a path goes through them: input → QK neuron → OV neuron → output beside the value's input →
  OV neuron → output, since the read is its query × its keys × its values and splits exactly over its slots. Each
  factor gets an equal share (integrated gradients from zero): an OV neuron there passes a third of its flow to its
  value and two thirds to its slots, and a slot half of its part to its key and half to its query (`spread` in
  `trace.ts`). By weight a slot wires to nothing, and a path into its key or query ends there.

### What a build reads

Paths are relative to the model's folder in `stdlogits/neuron-lens-<family>`. Since 2026-12-18 the folders name the
three kinds of neuron, `mlp_neurons/`, `ov_neurons/` and `qk_neurons/` (3.x's `neurons/`, `attn_neurons/` and
`query_neurons/`), and every list of units names its kind in its columns (`driven_mlp_*`, `in_ov_*`, `out_qk_*`,
`mlp_share`; neuron-lens's rename spec, `renamed()`); the builder reads only these. Lists of heads (`*_head_*`) and
experts (`*_expert_*`), `heads_share`, `emb_share` and the key columns are as they were.

- **MLP neurons and heads**: `mlp_neurons/<table>/L<l>.parquet` and `heads/<table>.parquet`, the penultimate R-lens in
  every `_R` read; an MLP neuron's lists are `driven_mlp_*`, `with_mlp_*`, `in_mlp_*` and `out_mlp_*`. Where a model has
  OV neurons the builder also reads:
  - MLP neuron `sources`: `driven_ov_{layer,neuron,pole,share}`;
  - MLP neuron `edges`: `in_ov_*`, plus `v_out_ov_*` and `g_out_ov_*`;
  - head `sources`: `{v,q,k}_driven_ov_*`;
  - `heads/reads`: the `gate_*` reads.
- **OV neurons**: `ov_neurons/{reads,acts,drivers,firings,sources,edges}/L<l>.parquet`, row for row in the
  order MLP neurons use (the + poles, then the − poles).
  - `reads`: `neuron, pole, head, channel, vocab_skew, vocab_kurt, gate_shared, cos_write_value, cos_write_gate`, plus
    `{value,gate,write}_{S,R}{,_z}_{ids,val}`;
  - `acts`: an MLP neuron's columns (`act_top`, `rate*`, `pos_share`, `peak_tokens`, `next_tokens`, `contexts`, the modes);
  - `drivers`: `drivers_{ids,val}`;
  - `firings`: the stream reads `{before,attn}_{R,S}{,_z}` and `pred{,_z}`;
  - `sources`, for each of `v` and `g`:
    - `{v,g}_driven_mlp_*`, `{v,g}_driven_head_*` and `{v,g}_driven_ov_*`;
    - `{v,g}_{mlp,heads,emb}_share`;
    - `{v,g}_with_mlp_*`;
  - `edges`: `{v,g}_in_mlp_*`, `{v,g}_in_ov_*` and `out_mlp_*`.

  Which reads are lit follows `attn_gate_last` in neuron-lens's reading plan (`depth.json`). `value_S` and the write
  are lit at every depth, and `gate_S` is lit through `attn_gate_last`.
- **QK neurons** (a Gated DeltaNet): `qk_neurons/{reads,acts,drivers,firings,sources,edges}/L<l>.parquet`, row
  for row in the order MLP neurons use, each column but the unit's (`layer, neuron, pole, head, channel`) under `k_`
  (its key side) or `q_` (its query side). A model's QK neurons are complete once `edges` is up.
  - `reads`: `{k,q}_read_{S,R}{,_z}_{ids,val}`, `{k,q}_{lag,tap}` (its convolution's largest tap) and `cos_key_query`;
  - `acts`: an MLP neuron's columns per side, with `{k,q}_top_gate` (the key's β, the query's own size);
  - `drivers`: `{k,q}_drivers_{ids,val}`, and `k_drivers_sum_*`, what a key a token back holds;
  - `firings`: `{k,q}_{before,attn,write}_{R,S}{,_z}`, `{k,q}_pred{,_z}` and `q_src_{R,S}{,_z}` (the stream at a read's
    top writer);
  - `sources`: per side `driven_mlp_*`, `driven_head_*`, `driven_ov_*`, the shares (`mlp_share`, …) and `with_mlp_*`;
    and the read's `q_feeds_ov_*` (the OV neurons it feeds), `q_src_{pos,share,tokens,contexts}` (its top writer at
    each firing);
  - `edges`: `{k,q}_in_mlp_*` and `{k,q}_in_ov_*`.

  Where a model has them `mlp_neurons/edges` and `ov_neurons/edges` add `{k,q}_out_qk_*`, and `ov_neurons/sources`
  `driven_qk_*` (the QK neurons an OV neuron's firings are read through, which also give a DeltaNet head
  its memory list). `queryLayers` in a profile counts each layer's from the fetched `qk_neurons/acts` (`bands.py`).
- **Tokens**: `tokens/reads.parquet`, with `token`, `count`, `write_R{,_z}_ids` and `read_S{,_z}_ids`; and the model's
  tokenizer (`tokenizer.json`).
- **Experts** (a sparse model): `experts/{acts,reads}.parquet`, and where they exist `experts/{drivers,firings,sources,
  edges,labels}.parquet`, a row per routed expert in (`layer`, `expert`) order. An expert's activation is its output's
  norm.
  - `acts`: `routed`, `routed_{dclm,zh,code,chat}` (the share the router sends it), `rate`, `rate_{…}` (the share
    where it fires: past a quarter of `out_top`), `weight`, `out_top`, `out_max`, `peak_tokens`, `next_tokens`,
    `contexts`, `cur_mode`, `next_mode`, and `mean_cg`, whose list size is the expert's width in MLP neurons;
  - `reads`: `router_{S,R}{,_z}_{ids,val}` (the router's row less the experts' mean row), `ov_{R,S}{,_neg}{,_z}_{ids,val}`,
    and `ov_{R,S}_copy`;
  - `drivers`: `drivers_{ids,val}` (where its output is largest) and `routes_{ids,val}` (where the router weighs it most);
  - `firings`: `n_firings`, `{before,out,mlp}_{R,S}{,_z}_{ids,val}` and `pred{,_z}_{ids,val}`;
  - `sources`: per input, `o` its output and `r` its router: `{o,r}_{mlp,heads,emb}_share`, `{o,r}_driven_mlp_*`,
    `{o,r}_driven_head_*`, `{o,r}_driven_ov_*` (a gated model); and `with_mlp_*`;
  - `edges`: `{o,r}_in_mlp_*`, `{o,r}_in_head_*`, `{o,r}_in_expert_*`, `out_mlp_*`, `{v,q,k}_out_head_*`,
    `{o,r}_out_expert_*`; an expert list is `<side>_layer`, `<side>` (the expert), `<side>_push`, as a head list is;
  - `labels`: `fires`, `routed`, `writes`, each with `_conf`, and `labelled_on`.

  With experts, `mlp_neurons/edges` adds `in_expert_*` and `{o,r}_out_expert_*`, and `heads/edges` `{v,q,k}_in_expert_*`
  and `{o,r}_out_expert_*`. The shared expert has no row, so it has no unit; its MLP neurons are listed after the routed
  experts' in each layer.
- **Labels**: `mlp_neurons/labels/L<l>.parquet`, `heads/labels.parquet`, `ov_neurons/labels/L<l>.parquet` and
  `qk_neurons/labels/L<l>.parquet` (`key`, `query`, `writes`), row for row as the unit's other tables: `fires` and
  `writes` (a head's `attends` too, an expert's `routed`), each with its `_conf`, and `labelled_on`; no `note`. A unit
  the labeller left has empty labels and NaN confidences, and shows its tokens as an unlabelled model's units do. With
  them an OV neuron's titles are its labels, its legibility goes to `ov/scores.json` and its label words to
  the word index, as an MLP neuron's do; a QK neuron's title is key → query, its legibility goes to `qk/scores.json`
  and its label words to the word index (bit 29).

### Not yet

- **Qwen3.5-35B-A3B's QK neurons' labels.** Every other model with QK neurons has them (the Qwen3.5 bases,
  Olmo Hybrid's other checkpoints, their sibling's); the mixture of experts is unlabelled, so its QK neurons show
  their tokens.
- **Agents and pages, for experts and tokens.** The unfurl worker, the MCP and WebMCP tools and About describe
  OV neurons and QK neurons (since 2026-12-14) but not experts or tokens; `llms.md` describes OV
  neurons, QK neurons and tokens (not experts) and gives their addresses. The worker answers 200 for an expert's and
  a token's address (as the router reads them) but has no words for them, nor for a layer's OV neurons or QK
  neurons: crawlers and link previews get those pages as they are. No OV neuron or QK neuron has a link card
  of its own, and none asks to be indexed.
- **Gemma 4 12B IT's images and sounds** are held: its media tables were measured in a raw prompt the IT doesn't
  engage with, and may be measured again in its chat template. Until then the release holds none (no media tables,
  optimised inputs or media lenses under `gemma-4-12b-it/`, no media summaries or configs in its record), so
  `fetch.py` finds nothing to fetch and `bands.py` leaves `media` off its profile. Gemma 4 12B's are shown.
- **Translations.** Haiku at low effort hands back about one context in ten as a copy of itself, or (an OV
  neuron's or a QK neuron's) without its ⟪ ⟫ mark, which the builder drops: 311,000 of 3.1's answers. Another run
  with `--parts again` would recover most of them, as 3.1 did 3.0's. Pythia's contexts weren't sent.

### On R2

The site reads each model's catalog from the R2 bucket `neuron-lens-data` in a9's account, served at
`https://data.neuron-lens.com` (a custom domain on the zone), through the build that `src/lib/catalog.json`
names. Every file is an object named by its contents, `/o/<the first 20 hex digits of its SHA-256><its
extension>`, and a build is a manifest from each of its files' paths to its object, `/<model>/<build>.json`,
the build being the first 12 hex digits of the manifest's hash (`dataUrl` in `src/lib/data.ts` reads it first,
then the objects it names). Neither ever changes once up, so both are cached for good (`immutable`), a page
reads one build throughout (a graph record and the units pack it points into always agree), and a new build
goes live with the deploy that names it. A file a new build shares with any earlier build (most layers of a
rebuild, and the Qwen3 builds' vocabularies) is the same object, so `scripts/catalog/upload.sh` sends only
the objects not up yet (8 at a time, logged in `catalog/.uploads/objects.log`, so an interrupted upload
resumes), then checks that every object the manifest names answers (dropping from the log any that doesn't, to send again),
puts the manifest, checks it answers, and names it; `deploy.sh` refuses to deploy a
`catalog.json` whose manifests aren't up. Older builds, and the objects only they name, stay in the bucket
until `node scripts/catalog/prune.mjs --apply` deletes them. It keeps every build `catalog.json` names at a branch's tip
(but Dependabot's, which name whatever main did when they opened) or in a worktree, every build the live site's bundle names, and every build put after all its model's named builds (an
upload from another clone, waiting for the deploy that names it); everything else goes at once, a build older than its
model's newest named build being superseded however new it is. Without `--apply` it only lists what would go
(`catalog/.uploads/prune.tsv`); it has something to do after a deploy that moves a model to a new build. An upload in flight elsewhere
loses the objects it has sent, which `upload.sh`'s check before the manifest catches (it stops; a rerun sends them). Storage is billed at R2's price (10 GB free, then $0.015/GB-month; reads past 10 million a
month $0.36 a million; no egress fees), and the catalog is well past the free 10 GB. The catalog is public, so any page may read it: the bucket's CORS
rules (`scripts/catalog/cors.json`) allow any origin, with ranges. They must stay `*`. The edge caches a
file with the headers of the answer that filled it, and only with `*` does R2 put
`Access-Control-Allow-Origin` on every answer (with a list of origins it echoes the asker's, or sends
none to a request without an Origin, which then poisons the cached copy). A Transform Rule can't set
that header. A change to the CORS rules reaches cached files only once the hostname's cache is purged. Its robots.txt lets only Googlebot and
bingbot in, and a Transform Rule marks every answer `noindex` (above, "What the site says about itself"). Both
`upload.sh` and `deploy.sh` put `scripts/catalog/robots.txt` there, so an upload from a checkout older than that file
puts the old one back (it did on 2026-12-01, shutting Google out of the catalog), which is why uploads go from an
up-to-date `main`. Cloudflare's edge caches the `.bin` files (ranges cut from its copy); JSON goes to R2 each time
unless a cache rule for the hostname says otherwise. There must be no top-level `404.html`: Pages
serves `index.html` for every path without a file only while there isn't one.

## Images and sounds, and the CSP

Each image and sound shown is cut from a media pack by an HTTP range request (R2 answers 206) and
shown from a `blob:` URL; optimised patches come inline as `data:` images, and optimised sounds are
made into `blob:` WAVs. The CSP in `public/_headers` allows exactly that (`connect-src` the catalog's
origin, `img-src 'self' data: blob:`, `media-src 'self' blob:`). The dev server sends no CSP, so a page that breaks under it only breaks once
deployed: any new way of showing fetched bytes (another scheme, another origin, a worker, inline
script) needs `_headers` changed with it, and a check of the deployed page's console.
`scripts/verify-deployment.mjs` reads `_headers` itself, so the two can't drift.

Pages caps a site at 20,000 files (Free plan) and a file at 25 MiB, which the build no longer comes near;
the builder still keeps units packs under 20 MiB, so a range is cut from a file the edge caches whole.

## Testing

CI (`.github/workflows/ci.yml`) runs `npm ci`, `check`, `build`, `node --check` on the built `_worker.js` and the
e2e specs on every push to `main` and every pull request to it, with its actions pinned to commits. It never deploys: deploys stay manual (below).

- `npm run check` (svelte-check) must be clean.
- `npm run test:e2e` runs the specs in `e2e/` against the dev server on port 5195, with every `/data`
  request answered from `e2e/fixtures/catalog` (`e2e/fixtures/catalog.mjs`, which also makes up
  `scores.json`, answers range requests and blanks the `graph.bin` records of units the mock doesn't keep, and refuses
  as R2 does a record past a file's end, with a 416, and a layer a model hasn't, with a 404). The mock's media bytes are made up, not the collections'.
  Specs test the address and the shell through roles and names. A local `.env.local` with `VITE_CATALOG=live` (for
  developing against R2 without a local catalog) would point the spec server at R2 too. `VITE_CATALOG=local npm run
  test:e2e` overrides it; moving the file instead restarts a dev server already running, and its rebuild of Vite's
  dependency cache takes the spec server down mid-run.
  `e2e/agents.spec.ts` runs the page's WebMCP tools in a Chromium started with `--enable-features=WebMCPTesting`
  (Playwright's Chromium takes a tool's input as JSON text, where Chrome takes an object).
- The worker and the MCP server run on Pages alone: neither the dev server nor the specs run them. Try them with
  `npm run build`, then `npx wrangler pages dev dist` and `node scripts/verify-deployment.mjs http://localhost:8788
  --http-only`.
- `node scripts/verify-deployment.mjs <origin>` checks a deployed site: status codes (a 404 for an address that names
  nothing and for the missing page, a 200 for drowse.ai's old links, a 301 for earlier
  addresses, GET and HEAD, to their new form), the headers from
  `_headers`, the JSON-LD and the files the site serves about itself (icons, card, manifest, llms.txt,
  the sitemaps; byte for byte against `dist` when deploying), About and the Guide as the build rendered them, the home
  page's, a layer's and a unit's address carrying its own words, title, canonical link and robots and otherwise the
  same page, each title within 70 characters and description within 25 to 160,
  and a unit's picture answering with a WebP, its own card or the site's standing in
  (`unfurl.js`), immutable assets; the MCP server in both eras, its Server Card, the AI Catalog and the API catalog
  (a HEAD too); on the data
  origin each named build's `index.json`, CORS (a range's preflight too), immutable caching, a 404 for a missing
  file, robots.txt exactly as `scripts/catalog/robots.txt` and `X-Robots-Tag: noindex`, and 206 ranges on graph
  records, units packs and media packs; then a
  Chromium smoke that a Gemma MLP neuron's images load, a sound plays and a unit's card page draws, with no
  CSP violation. Its
  selectors are constants at the top of its browser section.

## Deploy

`scripts/deploy.sh` (`npm run deploy`) deploys to the Cloudflare Pages project `neuron-lens` in a9's
own Cloudflare account, production branch `main`, then verifies `https://neuron-lens.com`. The
Cloudflare user logged in on this machine reaches that account and also the one that hosts drowse.ai,
so `scripts/wrangler.sh` (which `deploy.sh` and `scripts/catalog/upload.sh` source) pins every Wrangler
call to `CLOUDFLARE_ACCOUNT_ID`, which it requires (from the environment or
`~/.config/cloudflare/neuron-lens.env`, outside the repo). It signs in with `CLOUDFLARE_API_TOKEN` when
set (then Wrangler gets an empty home), else with the machine's `wrangler login`, and passes Wrangler no
other credential variable and an empty `.env`. A Wrangler command for this site without that account ID can land
in drowse.ai's account instead.

It refuses a dirty tree, a HEAD not on `origin/main`, or a `catalog.json` build that isn't on R2; runs `npm ci`, `check` and
`build`; checks `dist` against Pages' file limits; uploads with the pinned Wrangler
(`--commit-hash` HEAD); puts `scripts/catalog/robots.txt` on the catalog's host where it differs from what is there
(the edge's copy follows within four hours); and waits for the live site to serve this build before verifying it. `dist`
carries `_worker.js` and `_routes.json` (above, "What the site says about itself"), which the upload
takes with the files. The binding, variable and secret the pictures need (same section) are set in the
dashboard, not by a deploy, and a change to them waits for the next one.
`--dry-run` stops before the upload. The Pages project and the custom domain must exist in that
account first. Cloudflare Web Analytics is on (a9's choice): the CSP allows its beacon from
`static.cloudflareinsights.com` and its reports to `cloudflareinsights.com`. Rocket Loader and email
obfuscation are off, since they add inline scripts the CSP blocks. Speed Brain and Early Hints are off too (Luna's call,
2026-11-23): Speed Brain's speculation kept every unit's detached page alive in Chrome, and Early Hints would send a
page's preloads to everyone who opens it. The zone's security-headers transform
sets `Referrer-Policy: same-origin` and `X-Frame-Options: SAMEORIGIN`, so `_headers` says the same
(the CSP's `frame-ancestors 'none'` still forbids framing), and its HSTS setting (a9's) replaces the
header with `max-age=31536000; includeSubDomains; preload`, which `_headers` repeats (a year is the
least the preload list accepts). Its Browser Cache TTL (4 hours) raises a
shorter `max-age` (and `no-cache` on images), so the site's images ask for 4 hours themselves.

The search engines and the crawlers (Luna's setup, 2026-12-01): Google Search Console and Bing Webmaster Tools hold
the site under Standard Logits' Google and Microsoft accounts (Search Console by a DNS TXT record on the domain, Bing
by its CNAME record, DNS only), and each has `sitemap.xml`. On the zone, every AI crawler and agent is allowed (AI
Crawl Control), Crawler Hints is on, and Bot Fight Mode and AI Labyrinth are off: each would challenge or mislead the
crawlers the site wants.
