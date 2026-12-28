// What the agents' tools answer (lib/agent-tools.ts describes them), written once for both places they run: in the page
// (lib/webmcp.ts, reading as the explorer does) and in the MCP server at Cloudflare (scripts/site/mcp.js, reading by
// range from R2). Each hands these its own way of reading the catalog, an AgentReader. A tool given what names nothing
// throws Refused, whose message says why, so the agent can correct itself.
import { PATTERN_NAMES, linksOf, rolesOf, type BlockRow, type Labels, type LensRead, type Link, type RawDetail, type RawSide, type Relation, type Row, type Wire } from "./data";
import { DEFAULT_MODEL, MODELS, MODEL_ORDER, bandOf, isModelId, type ModelId, type ModelInfo } from "./models";
import { ORIGIN } from "./site";
import { UNIT_KINDS, type UnitKind } from "./agent-tools";
import { INPUT_NAME, SITE, SITES, atOf, blockId, blockOf, blocksAt, countAt, syntheticAt, isNeuron, nameAt, parseRefs, totalOf, unitId, type Block, type Facet, type Site, type UnitRef } from "./units";
import type { ContextLine } from "@stdlogits/logprob";

export type Input = Record<string, unknown>;
export class Refused extends Error {}

/** A unit as stored, with the labels it is shown with; in the page, with its reads and drivers in words too. */
export interface AgentUnit { detail: RawDetail; wires: Wire[]; words?: { reads: LensRead[]; drivers: [string, number][] }[] }
/** A unit found by its label's words. */
export interface Hit { site: Site; layer: number; unit: number; pole?: 1 | -1; label: string }
export interface AgentReader {
  /** Null where the catalog keeps no detail for it. */
  unit(model: ModelInfo, site: Site, layer: number, unit: number): Promise<AgentUnit | null>;
  /** Units by their numbers, with their titles: null for one that couldn't be read in time. */
  titles(model: ModelInfo, ids: number[]): Promise<(string | null)[]>;
  blocks(model: ModelInfo, site: "head" | "expert"): Promise<BlockRow[]>;
  /** A layer's neurons of a kind. */
  rows(model: ModelInfo, site: Exclude<Site, "head" | "expert">, layer: number): Promise<Row[]>;
  words(model: ModelInfo, query: string, sites: readonly Site[], most: number): Promise<{ hits: Hit[]; note?: string }>;
}

const SITE_OF: Record<UnitKind, Site> = { mlp_neuron: "mlp", head: "head", ov_neuron: "ov", k_neuron: "k", q_neuron: "q", qk_neuron: "qk", expert: "expert" };
export const KIND_OF = Object.fromEntries(Object.entries(SITE_OF).map(([kind, site]) => [site, kind])) as Record<Site, UnitKind>;
const BLOCK_KIND: Record<Block, string> = { head: "head", kv: "kv_head", qk: "qk_head", expert: "expert" };
const LABELLER = "Claude Haiku 5.5";
const LISTED = 30;

const sure = (value: number | undefined) => (typeof value === "number" ? Math.round(value <= 1 ? value * 100 : value) : null);
const tokens = (list: [string, ...unknown[]][] | undefined, most: number) => (list ?? []).slice(0, most).map(([token]) => token);
export const addressOf = (path: string) => `${ORIGIN}${path}`;
export const pathOf = (model: ModelInfo, site: Site, layer: number, unit: number) => `/${model.id}/${unitId(model, site, layer, unit).replace(/^(L\d+)/, "$1/")}`;
const listPath = (model: ModelInfo, site: Site, layer: number) => `/${model.id}/L${layer}${site === "mlp" ? "" : site === "head" ? "/heads" : site === "expert" ? "/experts" : `/${SITE[site].letters}`}`;

// ---------- what a tool is asked for

export function modelOf(input: Input): ModelInfo {
  const id = input.model ?? DEFAULT_MODEL;
  if (typeof id !== "string" || !isModelId(id)) throw new Refused(`No model "${String(id)}". list_models gives the ids: ${MODEL_ORDER.join(", ")}.`);
  return MODELS[id];
}
export function layerOf(input: Input, model: ModelInfo): number {
  const { layer } = input;
  if (typeof layer !== "number" || !Number.isInteger(layer) || layer < 0 || layer >= model.layers) throw new Refused(`${model.name} has layers 0 to ${model.layers - 1}.`);
  return layer;
}
/** The kind of unit asked for (an MLP neuron if none is); one the tools don't take is refused, naming those they do. */
export function siteOf(input: Input): Site {
  const { kind = UNIT_KINDS[0] } = input;
  if (typeof kind === "string" && Object.hasOwn(SITE_OF, kind)) return SITE_OF[kind as UnitKind];
  throw new Refused(`No kind "${String(kind)}": kind is one of ${UNIT_KINDS.map((name) => `"${name}"`).join(", ")}.`);
}
/** A unit asked for by its layer, kind and number. */
export function placeOf(input: Input) {
  const model = modelOf(input), layer = layerOf(input, model), site = siteOf(input), { index } = input;
  const most = countAt(model, site, layer), noun = nameAt(model, site, layer);
  if (!most) throw new Refused(`Layer ${layer} of ${model.name} has no ${noun}s.`);
  if (typeof index !== "number" || !Number.isInteger(index) || index < 0 || index >= most) throw new Refused(`Layer ${layer} of ${model.name} has ${noun}s 0 to ${most - 1}.`);
  return { model, layer, site, unit: index };
}

// ---------- the answers

export function listModels() {
  return {
    models: MODEL_ORDER.map((id) => {
      const model = MODELS[id], total = (site: Site) => totalOf(model, site);
      const heads = [...new Set(model.shape.map((_, layer) => countAt(model, "head", layer)))].sort((a, b) => a - b);
      return {
        id, name: model.name, family: model.family, size: model.size, base: model.base, huggingFace: `https://huggingface.co/${model.hub}`,
        layers: model.layers, mlpNeuronsPerLayer: model.mlp, headsPerLayer: heads[0], ...(heads.length > 1 ? { headsPerLayerAtMost: heads.at(-1) } : {}),
        mlpNeurons: total("mlp"), heads: total("head"),
        ...Object.fromEntries(([["ov", "ovNeurons"], ["k", "kNeurons"], ["q", "qNeurons"], ["qk", "qkNeurons"], ["expert", "experts"]] as const).flatMap(([site, name]) => (total(site) ? [[name, total(site)]] : []))),
        labels: !model.labelled ? "none" : model.labelsFrom ? "lent" : "own", ...(model.labelsFrom ? { labelsFrom: model.labelsFrom } : {}),
        bands: model.bands.map((band) => ({ name: band.name, layers: [band.first, band.last], summary: band.summary })),
        address: addressOf(id === DEFAULT_MODEL ? "/" : `/${id}`),
      };
    }),
  };
}

export async function searchUnits(input: Input, reader: AgentReader) {
  const query = typeof input.query === "string" ? input.query.trim().slice(0, 200) : "";
  const most = Math.min(50, Math.max(1, Number.isInteger(input.limit) ? (input.limit as number) : 10));
  const any = input.kind === undefined || input.kind === "any", sites = any ? SITES : [siteOf(input)];
  const model = modelOf(input);
  const answer = (model: ModelInfo, results: unknown[], note?: string) => ({ model: model.id, query, results, ...(note ? { note } : {}) });
  if (!query) return answer(model, [], "Give some words to find, or a unit's id.");
  const refs = parseRefs(query, model);
  if (refs.length) {
    const there = refs[0].model ? MODELS[refs[0].model] : model, clear = refs.length > 1 ? "Only case tells these apart: a unit is written in lower case, and a block, which owns the weights its units are channels of, in capitals. " : "";
    return answer(there, refs.map((ref) => named(there, ref)), `${clear}Matched by its id: read it with get_unit.`);
  }
  if (/^l?\s*\d{1,2}\s*[\s./·:,_-]?\s*[a-z]{1,3}\s*\d{1,6}$/i.test(query)) return answer(model, [], `${model.name} has no unit ${query}.`);
  const { hits, note } = await reader.words(model, query, sites, most);
  return answer(model, hits.map(({ site, layer, unit, pole, label }) => ({
    id: unitId(model, site, layer, unit), model: model.id, kind: KIND_OF[site], layer, index: unit, ...(pole ? { side: pole < 0 ? "−" : "+" } : {}), label, address: addressOf(pathOf(model, site, layer, unit)),
  })), note);
}
/** What an id names, as a result: a unit, or a KV or QK head, which has no label and opens as its neurons. */
function named(model: ModelInfo, { site, layer, index, block }: UnitRef) {
  const id = block ? blockId(model, block, layer, index) : unitId(model, site, layer, index);
  return { id, model: model.id, kind: block ? BLOCK_KIND[block] : KIND_OF[site], layer, index, label: "", address: addressOf(`/${model.id}/${id.replace(/^(L\d+)/, "$1/")}`) };
}

/** What each of a kind's labels is called in an answer. */
const SAID: Partial<Record<Site, Partial<Record<Facet, string>>>> = { mlp: { writes: "makesTheModelSay" }, k: { attends: "foundBy" }, q: { attends: "looksFor" } };
const SAYS: Record<Facet, string> = { fires: "firesOn", attends: "attendsTo", routed: "chosenOn", writes: "writes" };
const labelsOf = (site: Site, labels: Labels) => Object.fromEntries(SITE[site].faces.flatMap(([facet]) => {
  const label = labels[facet], name = SAID[site]?.[facet] ?? SAYS[facet];
  return label?.[0] ? [[name, label[0]], [`${name}Sure`, sure(label[1])]] : [];
}));
/** What a unit's other position is, by kind (data.ts, Elsewhere). */
const ELSEWHERE: Partial<Record<Site, string>> = { ov: "attendedTokens", head: "attendedTokens", k: "foundFrom", q: "finds", qk: "writtenBy" };
const firing = ([text, en]: ContextLine) => (en ? { text, english: en } : { text });
/** What a unit, or one side of it, fires on and what follows. */
const evidence = (site: Site, side: RawSide) => side.silent ? { nearSilent: true } : {
  firesOnShareOfTokens: side.act.rate,
  topTokens: tokens(side.peaks, 12),
  firings: side.contexts.slice(0, 5).map(firing),
  nextTokens: tokens(side.next, 8),
  ...(side.elsewhere && ELSEWHERE[site] ? { [ELSEWHERE[site]]: tokens(side.elsewhere.tokens, 10) } : {}),
};
const readsOf = (reads: LensRead[]) => reads.filter((read) => read.trust !== "weak").map((read) => ({ read: read.col, tokens: tokens(read.tokens, 12) }));

/** A side's strongest connections, by what they are. */
async function connections(model: ModelInfo, site: Site, wire: Wire | undefined, reader: AgentReader) {
  if (!wire) return {};
  const lists: [string, Relation[]][] = [
    ["drivenBy", SITE[site].inputs.map((input): Relation => `driven:${input}`)], ["drives", ["driven:out"]],
    ["feeds", ["feeds"]], ["pairsWith", ["pairs"]], ["matches", ["matches"]], ["readThrough", ["through"]],
  ];
  // (Few of each: every one's title is a read of its own, and a request at Cloudflare may make only so many.)
  const one = async ([name, relations]: [string, Relation[]]) => {
    const links = relations.flatMap((relation) => linksOf(wire, relation)).sort((a, b) => Math.abs(b.value) - Math.abs(a.value)).slice(0, name.startsWith("driv") ? 5 : 3);
    if (!links.length) return [];
    const titles = await reader.titles(model, links.map(({ id }) => id));
    return [[name, links.map((link, i) => connection(model, name === "drives" ? null : site, name, link, titles[i]))]];
  };
  return Object.fromEntries((await Promise.all(lists.map(one))).flat());
}
/** One: the other unit, which way it pushes, and its share (of a firing, or of the match), or how strongly two match by
 * weight; and, where the unit it arrives at has more than one input, which. */
function connection(model: ModelInfo, into: Site | null, list: string, { id, value, input }: Link, label: string | null) {
  const { site, layer, unit, pole } = atOf(model, id), at = into ?? site;
  return {
    id: unitId(model, site, layer, unit), kind: KIND_OF[site], ...(isNeuron(site) ? { side: pole < 0 ? "−" : "+" } : {}), label: label ?? "",
    pushes: value < 0 ? "against" : "toward", ...(list === "pairsWith" ? { strength: value } : { share: Math.abs(value) }),
    ...((list === "drivenBy" || list === "drives") && SITE[at].inputs.length > 1 ? { into: INPUT_NAME[input].toLowerCase() } : {}),
    address: addressOf(pathOf(model, site, layer, unit)),
  };
}

export async function getUnit(input: Input, reader: AgentReader) {
  const { model, layer, site, unit } = placeOf(input), noun = nameAt(model, site, layer), band = bandOf(model, layer), within = SITE[site].block ? blockOf(model, site, layer, unit) : null;
  const got = await reader.unit(model, site, layer, unit);
  const labelled = got?.detail.poles.some((pole) => Object.values(pole.labels).some((label) => label[0])) ?? false;
  const base = {
    id: unitId(model, site, layer, unit), model: model.id, modelName: model.name, kind: KIND_OF[site], name: noun, layer, index: unit, band: band.name,
    address: addressOf(pathOf(model, site, layer, unit)),
    labelledBy: !labelled ? null : model.labelsFrom && !syntheticAt(model, site, layer) ? `${LABELLER}, written for ${MODELS[model.labelsFrom].name}` : LABELLER,
    ...(within ? { block: { id: blockId(model, SITE[site].block!, layer, within.block), kind: BLOCK_KIND[SITE[site].block!], channel: within.channel } } : {}),
    ...(syntheticAt(model, site, layer) ? { synthetic: true, stability: got?.detail.fit?.stability ?? null } : {}),
  };
  if (!got) return { ...base, sides: [], note: `A near-silent ${noun}: it almost never fires, so the catalog keeps no detail for it.` };
  const { detail, wires, words } = got;
  const sides = await Promise.all(detail.poles.map(async (pole, i) => ({
    ...(isNeuron(site) ? { side: pole.pole < 0 ? "−" : "+" } : {}),
    ...(pole.silent ? { nearSilent: true } : {
      ...labelsOf(site, pole.labels),
      ...evidence(site, pole),
      ...(words ? { drivers: tokens(words[i].drivers, 10), reads: readsOf(words[i].reads) } : {}),
      ...(pole.key ? { key: evidence(site, pole.key), keyQueryCosine: pole.cos?.key ?? null } : {}),
      ...await connections(model, site, wires[i], reader),
    }),
  })));
  if (isNeuron(site)) return { ...base, sides, ...(words ? {} : { note: `The explorer shows each side's weight reads and drivers too: ${base.address}` }) };
  const { head, expert } = detail, shared = head && layerShares(model, layer, head.kv);
  return {
    ...base, ...sides[0],
    ...(head ? { roles: rolesOf(head.roles).map((role) => role.name), pattern: Object.fromEntries(PATTERN_NAMES.map((name, i) => [name.toLowerCase(), head.pattern[i]])), ...shared } : {}),
    ...(expert ? { routedShareOfTokens: expert.routed, meanWeight: expert.weight } : {}),
  };
}
/** The KV or QK head a head reads its keys from. */
function layerShares(model: ModelInfo, layer: number, kv: number) {
  const block = blocksAt(model, "qk", layer) ? "qk" as const : blocksAt(model, "k", layer) ? "kv" as const : null;
  return block ? { keyHeadId: blockId(model, block, layer, kv) } : {};
}

export async function getLayer(input: Input, reader: AgentReader) {
  const model = modelOf(input), layer = layerOf(input, model), site = siteOf(input), band = bandOf(model, layer), many = countAt(model, site, layer);
  if (!many) throw new Refused(`Layer ${layer} of ${model.name} has no ${nameAt(model, site, layer)}s.`);
  const facts = { model: model.id, modelName: model.name, layer, kind: KIND_OF[site], name: nameAt(model, site, layer), count: many, band: band.name, bandSummary: band.summary, address: addressOf(listPath(model, site, layer)) };
  const unit = (index: number) => ({ id: unitId(model, site, layer, index), index });
  if (site === "head" || site === "expert") {
    const rows = (await reader.blocks(model, site)).filter((row) => row.layer === layer).sort((a, b) => a.unit - b.unit);
    return { ...facts, units: rows.map((row) => ({ ...unit(row.unit), ...labelsOf(site, row.labels), address: addressOf(pathOf(model, site, layer, row.unit)) })) };
  }
  const rows = await reader.rows(model, site, layer), labelled = rows.some((row) => row.plusConf > 0 || row.minusConf > 0);
  const shown = [...rows].sort((a, b) => b.score - a.score).slice(0, LISTED);
  return {
    ...facts,
    listed: labelled ? `the ${shown.length} the labeller was surest of` : `not labelled yet: the ${shown.length} whose top firings agree most, titled by the tokens they fire on`,
    units: shown.map((row) => ({
      ...unit(row.unit), plus: row.plus, ...(labelled ? { plusSure: row.plusConf } : {}), ...(row.minus ? { minus: row.minus, ...(labelled ? { minusSure: row.minusConf } : {}) } : {}), address: addressOf(pathOf(model, site, layer, row.unit)),
    })),
  };
}

export type { ModelId };
