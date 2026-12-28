// The words of a view, for readers that run no script (unfurl.js puts them in the page): a unit's, a layer's and a
// model's title, description, link preview, Discord embed and page, read from the catalog as the explorer reads it.
//
// Crawlers and the fetchers of AI assistants run no script (and skip what a script block holds), so every view of the
// explorer would read as the site's summary. These pages carry what the explorer shows first there instead, as plain
// HTML with links to the views around it. It is never more than the explorer shows, and it says the labels are Claude
// Haiku's. A page asks to be indexed only where the labels are the model's own and sure: a model's, its layers' MLP
// neurons and heads, its easiest MLP neurons' (the ones the labeller was surest of) and its heads whose labels it was
// SURE of. A borrower's units and layers (lent labels), an unlabelled model's, and every other unit ask not to be, and
// are still followed.
import SITE from "virtual:site";
import { linksOf, lenderOf, titled } from "../../src/lib/data.ts";
import { DEFAULT_MODEL, MODELS, MODEL_ORDER, bandOf, hubHomes } from "../../src/lib/models.ts";
import { ATTENTION_SITES, SITE as KIND, SITES, atOf, blockId, blockOf, blocksAt, countAt, deltaNetAt, syntheticAt, isNeuron, nameAt, totalOf, unitId } from "../../src/lib/units.ts";
import { indexOf, labelsOf, readBlocks, readEasiest, readRows, readTitle, readUnit } from "./reader.js";

const WIRED = 1200;                   // ms for the names of what a unit is wired to, after which its words go without them
const TITLE = 70, DESCRIPTION = 350;  // bytes: what Discord shows of each
const SNIPPET = 160;                  // bytes: the most of a page's own description a search result shows (Bing flags more)
const PAGE_TITLE = 70;                // characters: the longest page title Bing doesn't flag
const COMPONENT = 3000;               // bytes: the most Discord takes of a component embed, as it is written in the page
const SURE = 60;                      // the labeller's confidence (of 100) at which a head's page asks to be indexed
const LISTED = 30;                    // attention neurons a layer's page names: the ones the labeller was surest of

// ---------- setting text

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
  return `${(bytes(words) >= 0.7 * most ? words : out).replace(/[\s;:,.(·→←]+$/, "")}…`;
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

/** A firing as a line: a few words either side of the token it fired on, which is in brackets, as is the other token
 *  it turned on where it has one (what a head looked at, before it; what found a K neuron, after it). In English where
 *  the catalog has it translated. (With MARKS, for Discord's Markdown: the token in bold, the other underlined.) */
function firing(context, mark = BRACKETS) {
  const text = context?.[1] ?? context?.[0];
  const at = typeof text === "string" ? text.match(/^([\s\S]*)⟦([\s\S]*?)⟧([\s\S]*)$/) : null;
  if (!at || !at[2]) return null;
  const [before, token, after] = [at[1], at[2].replace(/[⟪⟫]/g, ""), at[3]];
  const words = (part, from, to) => tidy(part).trim().split(" ").filter(Boolean).slice(from, to).join(" ");
  const shown = (part) => tidy(part).trim() || (/[⏎\n]/.test(part) ? "↵" : "");      // a token that is only a line's end
  if (!shown(token)) return null;                                                   // or one with nothing to show
  const gap = (side) => (/\s/.test(side) ? " " : ""), plain = (part) => part.replace(/[⟪⟫]/g, "");
  const middle = (part) => { const list = tidy(part).trim().split(" ").filter(Boolean); return mark.plain(list.length > 4 ? `${list[0]} … ${list.at(-1)}` : list.join(" ")); };
  const other = (part) => { const found = part.match(/^([\s\S]*)⟪([\s\S]*?)⟫([\s\S]*)$/); return found && shown(found[2]) ? found : null; };
  const [back, ahead] = [other(before), other(after)];
  const lead = !back ? mark.plain(words(plain(before), -6))
    : `${mark.plain(words(back[1], -2))}${gap(back[2].charAt(0) + back[1].slice(-1))}${mark.key(shown(back[2]))}${gap(back[2].slice(-1) + back[3].charAt(0))}${middle(back[3])}`;
  const tail = !ahead ? mark.plain(words(plain(after), 0, 3))
    : `${middle(ahead[1])}${gap(ahead[2].charAt(0) + ahead[1].slice(-1))}${mark.key(shown(ahead[2]))}${gap(ahead[2].slice(-1) + ahead[3].charAt(0))}${mark.plain(words(ahead[3], 0, 2))}`;
  const open = gap(token.charAt(0) + plain(before).slice(-1)), close = gap(token.slice(-1) + plain(after).charAt(0));
  return lead || tail ? `…${lead}${open}${mark.token(shown(token))}${close}${tail}`.trim() : null;
}

/** A layer's place on the depth ramp, as the explorer colours it (depthColor, src/lib/models.ts), in Logprob's light
 *  tokens so it reads on a light or a dark chat: --deep to --late mixed in oklch, or for a synthetic neuron the second
 *  ramp, --deep2 to --late2. */
const RAMPS = [["#6a4fe0", "#0b87ad"], ["#ad7c0e", "#bea32b"]];
function depthColour(layer, layers, synthetic) {
  const linear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4), gamma = (v) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
  const oklch = (hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => linear(parseInt(hex.slice(i, i + 2), 16) / 255));
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
    return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, Math.hypot(A, B), Math.atan2(B, A)];
  };
  const [deep, late] = RAMPS[Number(synthetic)].map(oklch), t = layers > 1 ? layer / (layers - 1) : 0;
  const [L, C, H] = deep.map((v, i) => v + (late[i] - v) * t), a = C * Math.cos(H), b = C * Math.sin(H);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const rgb = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
  return `#${rgb.map((v) => Math.round(Math.min(1, Math.max(0, gamma(v))) * 255).toString(16).padStart(2, "0")).join("")}`;
}

/** How sure the labeller was, out of 100: a label holds it as a fraction. */
const percent = (value) => (value <= 1 ? value * 100 : value);
const confident = (value) => (typeof value === "number" && value > 0 ? ` <small>(the labeller was ${Math.round(percent(value))}% sure)</small>` : "");
const count = (n) => n.toLocaleString("en-US");
const link = (path, text) => `<a href="${esc(path)}">${esc(text)}</a>`;

// ---------- addresses

/** A unit's address, as the explorer's router writes it (a block's too: /qwen3-8b/L20/KV3). */
const pathFor = (id, name) => `/${id}/${name.replace(/^(L\d+)/, "$1/")}`;
export const addressOf = ({ id, model, site, layer, index }) => pathFor(id, unitId(model, site, layer, index));
/** A kind's place under a layer's address, or a model's. */
const levelOf = (site) => (site === "mlp" ? "" : site === "head" ? "/heads" : site === "expert" ? "/experts" : `/${KIND[site].letters}`);
const modelPath = (id) => (id === DEFAULT_MODEL ? "/" : `/${id}`);

// ---------- a unit

/** What each side's connections are called, by kind: the relations of its record (src/lib/data.ts) named in its words. A
 *  K or Q neuron drives nothing by itself: it is matched. */
const WIRING = {
  mlp: [["Driven by", "driven:read"], ["Drives", "driven:out"]],
  ov: [["Driven by", "driven:v"], ["Drives", "driven:out"]],
  head: [["Driven by", "driven:v"], ["Drives", "driven:out"]],
  expert: [["Driven by", "driven:o"]],
  qk: [["Driven by", "driven:q"], ["Feeds", "feeds"]],
  k: [["Driven by", "driven:k"], ["Q neurons it matches", "pairs"]],
  q: [["Driven by", "driven:q"], ["K neurons it matches", "pairs"]],
};
const termOf = (site, facet, name) => (site === "mlp" && facet === "writes" ? "Makes the model say" : name);

/** What a preview and a page say of a unit, on the side the explorer opens it on (its clearer one: lens.svelte.ts). */
export async function unitWords({ id, model, layer, site, index }, signal) {
  // Whether its page asks to be indexed: only a model's own labels, and only where they are sure.
  const own = labelsOf(model) === id;
  const easy = own && site === "mlp" ? readEasiest(id, signal).then((rows) => rows.some((row) => row.layer === layer && row.unit === index), () => false) : null;
  const { wires, detail } = await readUnit(id, site, layer, index, signal);
  const [plus, minus] = detail?.poles ?? [], at = minus && !minus.silent && (plus.silent || minus.score > plus.score) ? 1 : 0;
  const pole = detail?.poles[at], wire = wires[at], other = wires[1 - at], labels = pole?.labels ?? {}, silent = pole ? pole.silent : wire.silent;
  const noun = nameAt(model, site, layer), name = unitId(model, site, layer, index), signs = wires.length > 1, sign = at ? "−" : "+", wide = at ? "−" : "＋";
  const band = bandOf(model, layer), lender = lenderOf(id, site, layer), said = KIND[site].faces.filter(([facet]) => labels[facet]?.[0]);
  const credit = !model.labelled || (!said.length && !silent) ? "Not labelled yet" : lender ? `Labels by Claude Haiku 5.5, written for ${MODELS[lender].name}` : "Labels by Claude Haiku 5.5";
  const where = `${model.name} · layer ${layer} of ${model.layers - 1} · ${band.short.toLowerCase()} layers`;
  const what = silent ? `near-silent ${noun}` : titled(model, site, labels) || wire.title || noun;
  const lines = [[`${where} · ${noun}${signs ? ` · ${sign} side` : ""}`]];      // [text, kept only while the whole fits]
  const body = [];                                                              // the same for Discord's embed, in its Markdown
  const doc = { facts: [], peaks: [], wired: [] };                              // what the page's body says (pageOf)
  let foot = "", wiring = "";
  if (silent) {
    lines.push(["Near-silent: it almost never fires."]);
    body.push(["**Near-silent.** It almost never fires."]);
  } else {
    const tell = (term, text, sure, spare = false) => { lines.push([`${term}: ${text}`, spare]); body.push([`**${term}** ${md(text)}`, spare]); doc.facts.push([term, text, sure]); };
    const peaks = [...new Set(pole ? pole.peaks.map(([token]) => token.trim()).filter(Boolean) : [])].slice(0, 5), context = pole?.contexts[0], example = firing(context);
    const show = () => { if (example) lines.push([`e.g. ${example}`, true]), body.push([`> ${firing(context, MARKS)}`, true]), doc.example = example; };
    if (!said.length && wire.title) tell("Its tokens", wire.title, null);
    said.forEach(([facet, face], i) => {
      const [text, sure] = labels[facet], term = termOf(site, facet, face);
      // The firing goes before what it writes, which the firing led to.
      if (facet === "writes") show();
      // (Of a head's three, the two its card shows matter most: the ones that held up when checked blind.)
      tell(term, facet === "fires" || site === "mlp" ? text : lower(text), sure, site === "head" && !model.headCard.includes(facet));
      if (i === 0 && peaks.length) body.push([chips(peaks), true]);
    });
    if (!doc.example) show();
    doc.peaks = peaks.map((token) => tidy(token).trim()).filter(Boolean);
    // Its strongest connections on the side shown: two of each list, by name.
    const soon = AbortSignal.any([signal, AbortSignal.timeout(WIRED)]);
    doc.wired = (await Promise.all(WIRING[site].map(async ([title, relation]) => [title, (await Promise.allSettled(linksOf(wire, relation).slice(0, 2).map((item) => wiredTo(id, model, item, soon)))).flatMap((row) => (row.status === "fulfilled" ? [row.value] : []))]))).filter(([, rows]) => rows.length);
    wiring = doc.wired.map(([title, rows]) => `**${title}**\n${rows.map(asMarkdown).join("\n")}`).join("\n");
  }
  if (other?.title && !other.silent) lines.push([`${at ? "+" : "−"} side: ${other.title}`, true]), foot = `${at ? "＋" : "−"} side: ${md(other.title)} · `, doc.other = [at ? "+" : "−", other.title];
  lines.push([credit]);
  // What may go leaves, the first of it first, until the whole fits what a preview shows.
  const text = () => lines.map(([line]) => line).join("\n");
  while (bytes(text()) > DESCRIPTION && lines.some(([, spare]) => spare)) lines.splice(lines.findIndex(([, spare]) => spare), 1);
  const highest = Math.max(0, ...said.map(([facet]) => percent(labels[facet][1])));
  return {
    title: unitTitle(name, what, model.name),
    heading: cut(`${name} · ${what}`, TITLE),
    description: cut(text(), DESCRIPTION),
    // A search result's lines: what its labels say, without the example or its other side; a unit with no labels to say
    // that is described by where it is and what it has instead.
    summary: cut(snippetOf(lines, name, model), SNIPPET),
    accent: depthColour(layer, model.layers, syntheticAt(model, site, layer)),
    alt: `${SITE.name}: ${name} of ${model.name}, ${what}, ${silent ? "with the tokens its weights read" : site === "head" || site === "expert" ? "with the tokens it writes" : isMatch(site) ? "with the tokens it fires on and those it matches" : "with the tokens it fires on and those it makes the model say"}, and its layer lit in the model's atlas.`,
    // For Discord's embed: where it is, what it is, its lines, its connections, the small print, and where its buttons go.
    embed: {
      where, what, name: `**${name}** · ${noun}${signs ? `, ${wide} side` : ""}`, body, wiring, foot: `${foot}${credit}`, path: `/${id}/L${layer}`, at: name.replace(/^L\d+/, ""), layer, level: levelOf(site), noun,
      circuit: !silent && Object.keys(wire.links).some((relation) => relation.startsWith("driven:")),
    },
    page: pageOf({ id, model, layer, site, index, name, what, band, sign: signs ? sign : null, noun, credit, doc }),
    canonical: `${SITE.origin}${pathFor(id, name)}`,
    indexed: own && !silent && (site === "mlp" ? await easy : site === "head" && highest >= SURE),
  };
}
const isMatch = (site) => site === "k" || site === "q" || site === "qk";

/** A connection: which way it pushes, the other unit's ID, address and title. */
async function wiredTo(id, model, { id: number, value }, signal) {
  const { site, layer, unit } = atOf(model, number), name = unitId(model, site, layer, unit);
  return { against: value < 0, name, path: pathFor(id, name), title: await readTitle(id, number, signal) };
}
/** One as a line of Discord's Markdown: which way it pushes, its ID as a link to it, and its title. */
const asMarkdown = (row) => `${row.against ? "−" : "＋"} [${row.name}](${SITE.origin}${row.path})${row.title ? ` ${md(cut(row.title, 60))}` : ""}`;

/** Discord's component embed for a unit, as the JSON its page carries: what leaves first when it is too long is the
 *  connections, then the lines that can be spared; and if it still is, there is none, since Discord shows nothing at
 *  all for one it can't take. Its keys are Discord's, and one it doesn't know loses the whole embed. */
export function component({ accent, alt, embed }, picture, origin) {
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
      { type: 1, components: [button(`Open ${embed.noun}`, `${here}/${embed.at}`), button("Its graph", `${here}/${embed.at}?graph`), button(`Layer ${embed.layer}`, `${here}${embed.level}`)] },
    ] } }).replace(/</g, "\\u003c");
    if (bytes(json) <= COMPONENT) return json;
  }
  return null;
}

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

/** Who labelled a model's units, in a sentence; `bare` names the kinds it has no labels for yet, `they` a page's own
 *  units, which it has. */
function labelling(model, bare, they = false) {
  const name = esc(model.name), yet = bare.length ? listOf(bare.map((site) => KIND[site].plural)) : "";
  if (!model.labelled) return `${name} isn't labelled yet: the explorer lists every neuron of each layer with its evidence.`;
  if (model.labelsFrom) return `${name} is shown with the labels Claude Haiku 5.5 wrote for ${link(modelPath(model.labelsFrom), MODELS[model.labelsFrom].name)}, over its own evidence.${yet && !they ? ` Its ${yet} aren't labelled yet.` : ""}`;
  const by = "labelled by Claude Haiku 5.5 from the evidence the explorer shows beside each";
  return they ? `They are ${by}.` : yet ? `Its units are ${by}, but for its ${yet}, which aren't yet.` : `Every neuron and head of ${name} is ${by.replace(/each$/, "it")}.`;
}
const listOf = (words) => (words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words.at(-1)}` : words[0]);
/** The kinds of a model's units its build has no labels for. */
const bareOf = async (id, model, signal) => { const { sites } = await indexOf(id, signal); return SITES.filter((site) => totalOf(model, site) && sites[site]?.labelled === false); };
/** A page's way back: the site, the model, and the layer at the level it is on. */
const crumbs = (id, model, layer, site = "mlp") => `<nav aria-label="Breadcrumb">${[link("/", SITE.name), link(modelPath(id), model.name), ...(layer === null ? [] : [link(`/${id}/L${layer}${levelOf(site)}`, `Layer ${layer}${site === "mlp" ? "" : ` ${KIND[site].plural}`}`)])].join(" › ")}</nav>`;
/** The line closing a model's pages: where its data is (its family's dataset on the Hub), and the site's guides. */
const footer = (model) => `<p>Every unit's data is in the ${link(hubHomes(model.family).catalog, "neuron-lens catalog")} on Hugging Face (CC BY 4.0). ${link("/guide", "Guide: using Neuron Lens in research, from an AI assistant (MCP) or from code")} · ${link("/about", "How to read a unit")} · ${link("/llms.txt", "the method and findings")}</p>`;
const plusMinus = ({ plus, minus }) => [plus && `+ ${esc(plus)}`, minus && `− ${esc(minus)}`].filter(Boolean).join("; ");

/** What a unit is, for a reader who has only its page: its place in its layer and in the block that holds it. */
function introOf(id, model, site, layer, index) {
  const within = KIND[site].block ? blockOf(model, site, layer, index) : null, name = within && blockId(model, KIND[site].block, layer, within.block);
  const held = within && `channel ${within.channel} of ${nameOfBlock(model, KIND[site].block, layer)} ${link(pathFor(id, name), name)}`;
  const synthetic = syntheticAt(model, site, layer) ? ", synthetic: a direction fitted to the layer's activations, the model having no channels of its own there" : "";
  if (site === "head") return deltaNetAt(model, layer) ? "a value head of the layer's Gated DeltaNet" : "a query head of the layer's softmax attention";
  if (site === "expert") return "one of the experts the layer's router chooses among for each token";
  if (site === "mlp") return `${esc(lower(bandOf(model, layer).summary)).replace(/\.$/, "")}${held ? `. It is ${held}` : ""}`;
  return `${held}, ${{ ov: "part of what the head carries", qk: "a slot of the layer's memory that its key side writes and its query side reads", k: "part of what a position can be found by", q: "part of what a position looks for" }[site]}${synthetic}`;
}
const nameOfBlock = (model, block, layer) => (block === "expert" ? "expert" : block === "head" ? nameAt(model, "head", layer) : `${block.toUpperCase()} head`);

/** A unit's page: where it is, its labels with how sure the labeller was, a firing, its peak tokens, its other side,
 *  and the units it is wired to most strongly. */
function pageOf({ id, model, layer, site, index, name, what, band, sign, noun, credit, doc }) {
  // (A connection that pushes against is said so; the explorer draws it grey and dashed.)
  const rows = (list) => list.map((row) => `<li>${link(row.path, row.name)}${row.title ? ` ${esc(row.title)}` : ""}${row.against ? " (pushes against)" : ""}</li>`).join("");
  return [
    crumbs(id, model, layer, site),
    `<h1>${esc(name)}: ${esc(what)}</h1>`,
    `<p>${noun[0].toUpperCase()}${noun.slice(1)} ${index} of layer ${layer} (of ${model.layers}) in ${esc(model.name)}, among its ${esc(band.name.toLowerCase())}: ${introOf(id, model, site, layer, index)}.${sign ? ` Read here on its ${sign} side.` : ""}</p>`,
    doc.facts.length ? `<dl>${doc.facts.map(([term, text, sure]) => `<dt>${esc(term)}</dt><dd>${esc(text)}${confident(sure)}</dd>`).join("")}</dl>` : "",
    doc.example ? `<p>Where it fires: <q>${esc(doc.example)}</q></p>` : "",
    doc.peaks.length ? `<p>Tokens it fires on hardest: ${doc.peaks.map((token) => `<code>${esc(token)}</code>`).join(", ")}</p>` : "",
    doc.other ? `<p>Its ${doc.other[0]} side: ${esc(doc.other[1])}</p>` : "",
    ...doc.wired.map(([title, list]) => `<h2>${title}</h2><ul>${rows(list)}</ul>`),
    `<p>${esc(credit)}. The explorer shows this ${noun}'s weight reads, firings and connections beside the labels.</p>`,
    footer(model),
  ].filter(Boolean).join("\n");
}

// ---------- a layer

/** What a layer's units of a kind are, in a few words after their count. */
const ABOUT = {
  mlp: (model, layer) => lower(bandOf(model, layer).summary),
  head: (model, layer) => (deltaNetAt(model, layer) ? "V heads, the value heads of its Gated DeltaNet." : "Q heads, the query heads of its softmax attention."),
  expert: () => "its router chooses among them for each token, and each holds its own MLP neurons.",
  ov: (model, layer) => `what its ${countAt(model, "head", layer)} heads carry, a channel each.`,
  k: () => "what a position can be found by.",
  q: () => "what a position looks for.",
  qk: () => "the slots of its Gated DeltaNet's memory, a key and a query each.",
};
const layerNoun = (site) => (site === "head" ? "attention heads" : KIND[site].plural);

/** A layer's page: its band, and its units of a kind, each with its labels, linked: every head or expert, or the
 *  neurons the labeller was surest of. */
export async function layerWords({ id, model, layer, site }, signal) {
  const band = bandOf(model, layer), many = countAt(model, site, layer), what = layerNoun(site), items = [], bare = await bareOf(id, model, signal);
  const item = (unit, said) => { const name = unitId(model, site, layer, unit); items.push(`<li>${link(pathFor(id, name), name)}${said ? `: ${said}` : ""}</li>`); };
  const blocks = !isNeuron(site);
  if (blocks) {
    for (const row of (await readBlocks(id, site, signal)).filter((row) => row.layer === layer).sort((a, b) => a.unit - b.unit)) {
      item(row.unit, KIND[site].faces.filter(([facet]) => row.labels[facet]?.[0]).map(([facet, name]) => `${name.toLowerCase()} ${esc(lower(row.labels[facet][0]))}`).join("; "));
    }
  } else if (site === "mlp") {
    if (model.labelled) for (const row of (await readEasiest(id, signal)).filter((row) => row.layer === layer).sort((a, b) => a.unit - b.unit)) item(row.unit, plusMinus(row));
  } else {
    const rows = (await readRows(id, site, layer, signal)).filter((row) => row.plusConf > 0 || row.minusConf > 0);
    for (const row of rows.sort((a, b) => b.score - a.score).slice(0, LISTED).sort((a, b) => a.unit - b.unit)) item(row.unit, plusMinus(row));
  }
  const lead = `The ${count(many)} ${what} of layer ${layer} (of ${model.layers}) in ${model.name}, among its ${band.name.toLowerCase()}: ${ABOUT[site](model, layer)}`;
  const near = [
    layer > 0 && link(`/${id}/L${layer - 1}${levelOf(site)}`, `Layer ${layer - 1}`),
    layer < model.layers - 1 && link(`/${id}/L${layer + 1}${levelOf(site)}`, `Layer ${layer + 1}`),
    ...SITES.filter((other) => other !== site && countAt(model, other, layer)).map((other) => link(`/${id}/L${layer}${levelOf(other)}`, `Layer ${layer}'s ${KIND[other].plural}`)),
  ].filter(Boolean).join(" · ");
  return {
    title: `${model.name} layer ${layer} ${what} · ${SITE.name}`,
    heading: cut(`${model.name} · layer ${layer} ${what}`, TITLE),
    summary: cut(lead, SNIPPET),
    description: cut(lead, DESCRIPTION),
    canonical: `${SITE.origin}/${id}/L${layer}${levelOf(site)}`,
    indexed: labelsOf(model) === id && (site === "mlp" || site === "head"),
    accent: null,
    page: [
      crumbs(id, model, layer, site),
      `<h1>${esc(model.name)}, layer ${layer}: ${what}</h1>`,
      `<p>${esc(lead)} ${model.labelled && bare.includes(site) ? `The ${KIND[site].plural} aren't labelled yet: the explorer lists each with its evidence.` : labelling(model, bare, true)}</p>`,
      !blocks && items.length ? `<h2>The ${KIND[site].plural} the labeller was surest of</h2>` : "",
      items.length ? `<ul>${items.join("")}</ul>` : "",
      `<p>${near}</p>`,
      footer(model),
    ].filter(Boolean).join("\n"),
  };
}

// ---------- a model

/** A model's page (and the home page, the default model's): its shape, its depth bands, its layers, and the units the
 *  labeller was surest of. */
export async function modelWords({ id, model, site, home }, signal) {
  const heads = site === "head", level = levelOf(site), own = labelsOf(model) === id, best = [];
  home ||= id === DEFAULT_MODEL && !heads;    // the default model's page is the home page, whose address is /
  const across = [...new Set(model.shape.map((_, layer) => blocksAt(model, "ov", layer)))].sort((a, b) => a - b);
  const shape = `${model.name} has ${model.layers} layers, with ${count(model.mlp)} MLP neurons and ${across.join(" or ")} attention heads a layer: ${count(totalOf(model, "mlp"))} MLP neurons and ${count(totalOf(model, "head"))} heads.`;
  const kinds = ATTENTION_SITES.filter((kind) => totalOf(model, kind)).map((kind) => `${count(totalOf(model, kind))} ${KIND[kind].plural}`);
  const bands = model.bands.map((b) => `<li>${link(`/${id}/L${b.first}${level}`, `Layers ${b.first}–${b.last}`)}, ${esc(b.name.toLowerCase())}: ${esc(lower(b.summary))}</li>`).join("");
  const layers = Array.from({ length: model.layers }, (_, layer) => link(`/${id}/L${layer}${level}`, `L${layer}`)).join(" · ");
  if (own && heads) {
    const sure = (row) => Math.max(0, ...Object.values(row.labels).map((label) => percent(label[1])));
    for (const row of (await readBlocks(id, "head", signal)).filter((row) => sure(row) >= SURE).sort((a, b) => sure(b) - sure(a)).slice(0, 20)) {
      const [text] = Object.values(row.labels).sort((a, b) => b[1] - a[1])[0], name = unitId(model, "head", row.layer, row.unit);
      best.push(`<li>${link(pathFor(id, name), name)}: ${esc(text)}</li>`);
    }
  } else if (own) {
    for (const row of [...await readEasiest(id, signal)].sort((a, b) => b.score - a.score).slice(0, 20)) { const name = unitId(model, "mlp", row.layer, row.unit); best.push(`<li>${link(pathFor(id, name), name)}: ${plusMinus(row)}</li>`); }
  }
  const others = MODEL_ORDER.filter((other) => other !== id).map((other) => link(modelPath(other), MODELS[other].name)).join(" · ");
  const lead = heads ? `Every attention head of ${model.name}: where it looks and what it copies, read from its weights and its firings.` : `What each neuron and attention head of ${model.name} responds to, and what it makes the model say.`;
  return {
    title: home ? SITE.title : `${model.name} ${heads ? "attention heads" : "neurons and attention heads"} · ${SITE.name}`,
    heading: home ? SITE.name : cut(`${model.name} · ${heads ? "attention heads" : "neurons and attention heads"}`, TITLE),
    summary: home ? SITE.snippet : cut(lead, SNIPPET),
    description: cut(home ? SITE.description : `${lead} ${shape}`, DESCRIPTION),
    canonical: `${SITE.origin}${id === DEFAULT_MODEL && !heads ? "/" : `/${id}${level}`}`,
    indexed: true,
    accent: null,
    page: [
      home
        ? `<h1>${esc(SITE.name)}</h1>\n<p>${esc(SITE.description)} Every view has its own address: ${link("/qwen3-8b/L8/n344", "/qwen3-8b/L8/n344")} is MLP neuron 344 of layer 8 in Qwen3-8B, which fires on owls. The explorer opens on ${esc(model.name)}.</p>`
        : `${crumbs(id, model, null)}\n<h1>${esc(model.name)}: ${heads ? "its attention heads" : "its neurons and attention heads"}</h1>`,
      `<p>${esc(shape)} ${kinds.length ? `Its attention has ${listOf(kinds)}. ` : ""}${labelling(model, await bareOf(id, model, signal))} ${link(`https://huggingface.co/${model.hub}`, `${model.name} on Hugging Face`)}.</p>`,
      `<h2>Its layers by depth</h2><ul>${bands}</ul>`,
      `<h2>${heads ? "Each layer's heads" : "Each layer"}</h2><p>${layers}</p>`,
      best.length ? `<h2>${heads ? "The heads the labeller was surest of" : "The MLP neurons the labeller was surest of"}</h2><ul>${best.join("")}</ul>` : "",
      `<p>${link(heads ? modelPath(id) : `/${id}/heads`, heads ? `${model.name}'s MLP neurons` : `${model.name}'s attention heads`)}</p>`,
      `<h2>Other models</h2><p>${others}</p>`,
      footer(model),
    ].filter(Boolean).join("\n"),
  };
}
