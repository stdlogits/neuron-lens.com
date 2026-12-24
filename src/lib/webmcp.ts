// The site's tools for an AI agent working in the reader's browser, through WebMCP (the W3C Web Machine Learning
// Community Group's draft, document.modelContext; Chrome ships it behind a flag and an origin trial). main.ts loads this
// only where the browser has document.modelContext. The tools are the ones lib/agent-tools.ts describes, which the MCP
// server at /mcp also offers (scripts/site/mcp.js); here they read the catalog through lib/data.ts as the explorer does,
// search with the explorer's own engine, and can show a view in the explorer. A tool's result is any JSON value: the
// browser hands it to the agent as JSON.
import { AGENT_TOOLS, UNIT_KINDS } from "./agent-tools";
import {
  PATTERN_NAMES, attnPoleId, expertId, headId, headKey, keyHeadId, loadAttn, loadAttnWire, loadHeadIndex, loadHeadLayer, loadHeadWire,
  loadIndex, loadLayerIndex, loadNeuron, loadPoleWire, loadQuery, loadQueryWire, loadWords, neuronId, poleId, poleOf,
  queryPoleId, rolesOf, type AttnLabel, type HeadDetail, type LensRead, type Link, type Pole, type QuerySide,
} from "./data";
import { DEFAULT_MODEL, MODELS, MODEL_ORDER, attnAt, attnTotal, bandOf, deltaNetAt, headLetter, headsAt, isModelId, queryAt, queryTotal, type ModelId, type ModelInfo } from "./models";
import { go, href, parse, router } from "./router.svelte";
import { ORIGIN } from "./site";
import type { ContextLine } from "@stdlogits/logprob";

/** The part of WebMCP this uses (its IDL: ModelContext.registerTool, waitForToolsUntil). */
export interface ModelContext {
  registerTool(tool: {
    name: string; title?: string; description: string; inputSchema?: object; outputSchema?: object;
    annotations?: { readOnlyHint?: boolean; untrustedContentHint?: boolean; consequentialHint?: boolean };
    execute: (input: Record<string, unknown>, options: { signal: AbortSignal }) => Promise<unknown>;
  }, options?: { signal?: AbortSignal }): Promise<void>;
  waitForToolsUntil?(promise: Promise<unknown>): void;
}

type Input = Record<string, unknown>;
class Refused extends Error {}

const pct = (value: number | undefined) => (typeof value === "number" ? Math.round(value <= 1 ? value * 100 : value) : null);
const address = (path: string) => `${ORIGIN}${path}`;
type Kind = (typeof UNIT_KINDS)[number];
/** Each kind's letters in a unit's id and address, its level's in a layer's, its name in words, and the kind each of
 *  the explorer's units (router.svelte.ts's Unit) is. */
/** What a search by id also finds: a sparse layer's experts and a DeltaNet layer's key heads (QK heads), which
 *  get_unit doesn't read. */
type Found = Kind | "expert" | "qk_head";
/** A unit's letters in lower case, a block's in capitals (an expert's N, a head's Q or V by its layer). */
const LETTER: Record<Exclude<Found, "head">, string> = { mlp_neuron: "n", ov_neuron: "ov", qk_neuron: "qk", expert: "N", qk_head: "QK" };
const LEVEL: Record<Kind, string> = { mlp_neuron: "", head: "/heads", ov_neuron: "/ov", qk_neuron: "/qk" };
const NOUN: Record<Kind, string> = { mlp_neuron: "MLP neuron", head: "attention head", ov_neuron: "OV neuron", qk_neuron: "QK neuron" };
const KIND_OF: Record<string, Kind> = { neurons: "mlp_neuron", heads: "head", attn: "ov_neuron", query: "qk_neuron" };
const letters = (model: ModelInfo, layer: number, kind: Found) => (kind === "head" ? headLetter(model, layer) : LETTER[kind]);
const unitPath = (model: ModelId, layer: number, kind: Found, index: number) => `/${model}/L${layer}/${letters(MODELS[model], layer, kind)}${index}`;
const unitId = (model: ModelInfo, layer: number, kind: Found, index: number) => `L${layer}${letters(model, layer, kind)}${index}`;
/** A head's kind of block: a softmax layer's Q head, a DeltaNet layer's V head. */
const headKind = (model: ModelInfo, layer: number) => `${headLetter(model, layer)} head`;
/** How many units of a kind a layer has. */
const countOf = (model: ModelInfo, layer: number, kind: Kind) => (kind === "head" ? headsAt(model, layer) : kind === "ov_neuron" ? attnAt(model, layer) : kind === "qk_neuron" ? queryAt(model, layer) : model.mlp);

function modelOf(input: Input): ModelInfo {
  const id = input.model ?? DEFAULT_MODEL;
  if (typeof id !== "string" || !isModelId(id)) throw new Refused(`No model "${String(id)}". list_models gives the ids: ${MODEL_ORDER.join(", ")}.`);
  return MODELS[id];
}
function layerOf(input: Input, model: ModelInfo): number {
  const layer = input.layer;
  if (typeof layer !== "number" || !Number.isInteger(layer) || layer < 0 || layer >= model.layers) throw new Refused(`${model.name} has layers 0 to ${model.layers - 1}.`);
  return layer;
}
/** The kind a tool is asked for, of those it takes (default the first); any other is refused, naming them. */
function kindIn<K extends string>(input: Input, kinds: readonly K[]): K {
  if (input.kind === undefined) return kinds[0];
  if (typeof input.kind === "string" && (kinds as readonly string[]).includes(input.kind)) return input.kind as K;
  throw new Refused(`No kind "${String(input.kind)}": kind is one of ${kinds.map((kind) => `"${kind}"`).join(", ")}.`);
}
const kindOf = (input: Input) => kindIn(input, ["mlp_neuron", "head"] as const);
const unitKindOf = (input: Input): Kind => kindIn(input, UNIT_KINDS);
const labelsOf = (model: ModelInfo) => (!model.labelled ? "none" : model.labelsFrom ? "lent" : "own");

/** A firing as text: the token it fires on marked ⟦ ⟧ (and a head's attended token ⟪ ⟫), with its English if translated. */
const firing = ([text, en]: ContextLine) => (en ? { text, english: en } : { text });
/** A unit's reads that the model's reading plan trusts there, each as its top tokens. */
const readsOf = (reads: LensRead[]) => reads.filter((read) => read.trust !== "weak").map((read) => ({ read: read.col, tokens: read.tokens.slice(0, 12).map(([token]) => token) }));

/** A unit's strongest links of one relation, by name, label and address. */
async function linked(model: ModelInfo, links: Link[], count = 5) {
  return Promise.all(links.slice(0, count).map(async ([id, value]) => {
    const { layer, neuron, pole } = poleOf(model.mlp, id);
    const title = await loadPoleWire(model.id, id).then((wire) => wire.title, () => "");
    return { id: neuronId(layer, neuron), side: pole < 0 ? "−" : "+", label: title, pushes: value < 0 ? "against" : "toward", address: address(unitPath(model.id, layer, "mlp_neuron", neuron)) };
  }));
}

async function listModels() {
  return {
    models: MODEL_ORDER.map((id) => {
      const model = MODELS[id];
      return {
        id, name: model.name, family: model.family, size: model.size, base: model.base, huggingFace: `https://huggingface.co/${model.hub}`,
        layers: model.layers, mlpNeuronsPerLayer: model.mlp, headsPerLayer: model.heads,
        mlpNeurons: model.layers * model.mlp, heads: model.totalHeads ?? model.layers * model.heads,
        ...(model.attn ? { ovNeurons: attnTotal(model) } : {}), ...(model.queryLayers ? { qkNeurons: queryTotal(model) } : {}),
        labels: labelsOf(model), ...(model.labelsFrom ? { labelsFrom: model.labelsFrom } : {}),
        bands: model.bands.map((band) => ({ name: band.name, layers: [band.first, band.last], summary: band.summary })),
        address: address(id === DEFAULT_MODEL ? "/" : `/${id}`),
      };
    }),
  };
}

async function searchUnits(input: Input) {
  const query = typeof input.query === "string" ? input.query.trim().slice(0, 200) : "";
  const kind = kindIn(input, ["any", "mlp_neuron", "head"] as const);
  const limit = Math.min(50, Math.max(1, Number.isInteger(input.limit) ? (input.limit as number) : 10));
  let model: ModelInfo;
  try {
    model = modelOf(input);
  } catch (error) {
    return { model: String(input.model ?? DEFAULT_MODEL), query, results: [], note: (error as Error).message };
  }
  if (!query) return { model: model.id, query, results: [], note: "Give some words to find, or a unit's id." };
  const { findId, findWords } = await import("../explorer/search/engine");
  const [index, heads] = await Promise.all([loadIndex(model.id), loadHeadIndex(model.id).catch(() => null)]);
  const found = findId(query, model, index, heads) ?? await findWords(query, model, index, heads, await loadWords(model.id), null);
  // (A token isn't a kind these tools read; an expert or a QK head is found only by its id.)
  const kindOfResult = (result: (typeof found.results)[number]): Found | null =>
    result.keyHead ? "qk_head" : result.unit === "experts" ? "expert" : Object.hasOwn(KIND_OF, result.unit) ? KIND_OF[result.unit] : null;
  const results = await Promise.all(found.results
    .filter((result) => { const unit = kindOfResult(result); return unit !== null && (kind === "any" || kind === unit); })
    .slice(0, limit)
    .map(async (result) => {
      const unit = kindOfResult(result)!, head = unit === "head" || unit === "expert" || unit === "qk_head", sign = result.side === 1 ? -1 : 1;
      // A unit outside the easiest has its label in its record, read when shown.
      const record = unit === "mlp_neuron" ? loadPoleWire(model.id, poleId(model.mlp, result.layer, result.index, sign))
        : unit === "ov_neuron" ? loadIndex(model.id).then((index) => loadAttnWire(model.id, attnPoleId(index.ov!.perLayer, result.layer, result.index, sign)))
        : unit === "qk_neuron" ? loadIndex(model.id).then((index) => loadQueryWire(model.id, queryPoleId(index.qk!.perLayer, result.layer, result.index, sign)))
        : null;
      const label = result.title || (record ? await record.then((wire) => wire.title, () => "") : "");
      return {
        id: unitId(model, result.layer, unit, result.index), model: model.id, kind: unit,
        layer: result.layer, index: result.index, ...(head ? {} : { side: sign < 0 ? "−" : "+" }), label,
        address: address(unitPath(model.id, result.layer, unit, result.index)),
      };
    }));
  const note = !model.labelled ? `${model.name} isn't labelled yet: its search finds heads and ids only.` : found.more ? "There are more matches than these." : found.partial ? "No unit matches every word; these match some." : undefined;
  return { model: model.id, query, results, ...(note ? { note } : {}) };
}

async function getUnit(input: Input) {
  const model = modelOf(input), layer = layerOf(input, model), kind = unitKindOf(input), index = input.index;
  const most = countOf(model, layer, kind), noun = NOUN[kind];
  if (!most) throw new Refused(`Layer ${layer} of ${model.name} has no ${noun}s.`);
  if (typeof index !== "number" || !Number.isInteger(index) || index < 0 || index >= most) throw new Refused(`Layer ${layer} of ${model.name} has ${noun}s 0 to ${most - 1}.`);
  const band = bandOf(model, layer);
  const base = {
    id: unitId(model, layer, kind, index), model: model.id, modelName: model.name, kind, layer, index,
    band: band.name, address: address(unitPath(model.id, layer, kind, index)),
    labelledBy: !model.labelled ? null : model.labelsFrom ? `Claude Haiku 5.5, written for ${MODELS[model.labelsFrom].name}` : "Claude Haiku 5.5",
  };
  if (kind === "head") {
    const head = (await loadHeadLayer(model.id, layer)).find((h) => h.h === index);
    if (!head) throw new Refused(`${base.id} of ${model.name} isn't in the catalog.`);
    const wire = await loadHeadWire(model.id, headKey(model.heads, layer, index)).catch(() => null);
    return { ...base, headKind: headKind(model, layer), ...headFacts(head), ...(deltaNetAt(model, layer) ? { keyHeadId: keyHeadId(layer, head.kv) } : {}), drivenBy: wire ? await linked(model, wire.links.driven) : [], drives: wire ? await linked(model, wire.links.drives) : [] };
  }
  if (kind === "ov_neuron") {
    const detail = await loadAttn(model.id, layer, index);
    if (!detail) return { ...base, sides: [], note: "A near-silent OV neuron: it almost never fires, so the catalog keeps no detail for it." };
    return {
      ...base, head: detail.h, headId: headId(model, layer, detail.h), channel: detail.c,
      sides: detail.poles.map((pole, i) => ({ side: i === 0 ? "+" : "−", ...(pole.silent ? { nearSilent: true } : { ...poleFacts(pole), ...labelled(pole.label), attendedTokens: (pole.sources ?? []).slice(0, 10).map(([token]) => token) }) })),
    };
  }
  if (kind === "qk_neuron") {
    const detail = await loadQuery(model.id, layer, index);
    if (!detail) return { ...base, sides: [], note: "A near-silent QK neuron: it almost never fires, so the catalog keeps no detail for it." };
    return {
      ...base, keyHead: detail.h, keyHeadId: keyHeadId(layer, detail.h), channel: detail.c,
      sides: detail.poles.map((pole, i) => ({
        side: i === 0 ? "+" : "−",
        ...(pole.silent ? { nearSilent: true } : {
          // Its faces (a9's call, 2026-12-14): it fires on what its query side reads, attends to what its key side wrote, writes what reading the slot writes.
          firesOn: pole.label.query, firesOnSure: pct(pole.label.qc), attendsTo: pole.label.key, attendsToSure: pct(pole.label.kc), writes: pole.label.writes, writesSure: pct(pole.label.wc),
          query: sideFacts(pole.q), key: sideFacts(pole.k), keyQueryCosine: pole.cos,
        }),
      })),
    };
  }
  const detail = await loadNeuron(model.id, layer, index);
  if (!detail) return { ...base, sides: [], note: "A near-silent MLP neuron: it almost never fires, so the catalog keeps no detail for it." };
  const sides = await Promise.all(detail.poles.map(async (pole, i) => {
    const sign = model.poles === 1 ? 1 : i === 0 ? 1 : -1;
    const wire = await loadPoleWire(model.id, poleId(model.mlp, layer, index, sign)).catch(() => null);
    return { side: sign > 0 ? "+" : "−", ...poleFacts(pole), drivenBy: wire ? await linked(model, wire.links.driven) : [], drives: wire ? await linked(model, wire.links.drives) : [] };
  }));
  return { ...base, sides };
}

function poleFacts(pole: Pole) {
  if (pole.silent) return { nearSilent: true };
  const { label } = pole;
  return {
    firesOn: label.fires, firesOnSure: pct(label.fc), makesTheModelSay: label.writes, makesTheModelSaySure: pct(label.wc),
    firesOnShareOfTokens: pole.act.rate,
    topTokens: pole.peaks.slice(0, 12).map(([token]) => token),
    firings: pole.contexts.slice(0, 5).map(firing),
    nextTokens: pole.next.slice(0, 8).map(([token]) => token),
    drivers: pole.drivers.slice(0, 10).map(([token]) => token),
    reads: readsOf(pole.reads),
  };
}

/** An OV neuron's labels: a head's three faces, in place of an MLP neuron's two. */
const labelled = (label: AttnLabel) => ({ firesOn: label.fires, firesOnSure: pct(label.fc), attendsTo: label.attends, attendsToSure: pct(label.ac), writes: label.writes, writesSure: pct(label.wc), makesTheModelSay: undefined, makesTheModelSaySure: undefined });
/** A QK neuron's side, its key side or its query side. */
function sideFacts(side: QuerySide) {
  if (side.silent) return { nearSilent: true };
  return {
    firesOnShareOfTokens: side.act.rate,
    topTokens: side.peaks.slice(0, 12).map(([token]) => token),
    firings: side.contexts.slice(0, 5).map(firing),
    nextTokens: side.next.slice(0, 8).map(([token]) => token),
    drivers: side.drivers.slice(0, 10).map(([token]) => token),
    ...(side.holds ? { holds: side.holds.slice(0, 8).map(([token]) => token) } : {}),
    reads: readsOf(side.reads),
  };
}

function headFacts(head: HeadDetail) {
  const { label } = head;
  return {
    firesOn: label.fires, firesOnSure: pct(label.fc), attendsTo: label.attends, attendsToSure: pct(label.ac), writes: label.writes, writesSure: pct(label.wc),
    roles: rolesOf(head.roles).map((role) => role.name),
    pattern: Object.fromEntries(PATTERN_NAMES.map((name, i) => [name.toLowerCase(), head.pattern[i]])),
    kvHead: head.kv,
    topTokens: head.peaks.slice(0, 12).map(([token]) => token),
    firings: head.contexts.slice(0, 5).map(firing),
    drivers: head.drivers.slice(0, 10).map(([token]) => token),
    attendedTokens: head.keys.slice(0, 10).map(([token]) => token),
    reads: readsOf(head.reads),
  };
}

async function getLayer(input: Input) {
  const model = modelOf(input), layer = layerOf(input, model), kind = kindOf(input), band = bandOf(model, layer);
  const facts = { model: model.id, modelName: model.name, layer, kind, band: band.name, bandSummary: band.summary, address: address(`/${model.id}/L${layer}${kind === "head" ? "/heads" : ""}`) };
  if (kind === "head") {
    const rows = (await loadHeadIndex(model.id)).filter((row) => row[0] === layer).sort((a, b) => a[1] - b[1]);
    return {
      ...facts,
      heads: rows.map(([, h, kv, fires, attends, writes, fc, ac, wc]) => ({
        id: headId(model, layer, h), headKind: headKind(model, layer), index: h, kvHead: kv, firesOn: fires, firesOnSure: fc, attendsTo: attends, attendsToSure: ac, writes, writesSure: wc,
        address: address(unitPath(model.id, layer, "head", h)),
      })),
    };
  }
  if (model.labelled) {
    const rows = (await loadIndex(model.id)).neurons.filter((row) => row[0] === layer).sort((a, b) => a[1] - b[1]);
    return {
      ...facts, listed: "the MLP neurons the labeller was surest of",
      mlpNeurons: rows.map(([, n, plus, minus, , , plusSure, minusSure]) => ({ id: neuronId(layer, n), index: n, plus, plusSure, minus, minusSure, address: address(unitPath(model.id, layer, "mlp_neuron", n)) })),
    };
  }
  // An unlabelled model's layer lists every MLP neuron; here, its first 30, titled by the tokens they fire on.
  const rows = (await loadLayerIndex(model.id, layer)).slice(0, 30);
  return {
    ...facts, listed: `not labelled yet: the first 30 of its ${model.mlp.toLocaleString("en-US")} MLP neurons, titled by the tokens they fire on; the explorer lists every one`,
    mlpNeurons: rows.map(([, n, plus, minus]) => ({ id: neuronId(layer, n), index: n, plus, minus, address: address(unitPath(model.id, layer, "mlp_neuron", n)) })),
  };
}

async function openInExplorer(input: Input) {
  const model = modelOf(input), kind = unitKindOf(input);
  let path = model.id === DEFAULT_MODEL && input.layer === undefined && kind === "mlp_neuron" ? "/" : `/${model.id}`;
  if (input.layer !== undefined) {
    const layer = layerOf(input, model);
    path = input.index !== undefined ? unitPath(model.id, layer, kind, Number(input.index)) : `/${model.id}/L${layer}${LEVEL[kind]}`;
  } else if (kind !== "mlp_neuron") path = `/${model.id}${LEVEL[kind]}`;
  const route = parse(path);
  if (route.page === "missing") throw new Refused(`${path} names nothing in ${model.name}.`);
  go(path);
  return { opened: address(href(route).split("?")[0]) };
}

async function currentView() {
  const route = router.route;
  if (route.page !== "explore") return { page: route.page, address: route.page === "missing" ? null : address(href(route)) };
  const model = MODELS[route.model];
  return {
    page: "explore", model: route.model, modelName: model.name, kind: route.keyHead ? "qk_head" : KIND_OF[route.unit] ?? (route.unit === "experts" ? "expert" : "token"),
    layer: route.layer ?? model.start[route.unit], index: route.index,
    ...(route.index !== null && route.layer !== null && route.keyHead && model.queryWidth ? { id: keyHeadId(route.layer, route.index / model.queryWidth) }
      : route.index !== null && route.layer !== null && Object.hasOwn(KIND_OF, route.unit) ? { id: unitId(model, route.layer, KIND_OF[route.unit], route.index) }
      : route.index !== null && route.layer !== null && route.unit === "experts" ? { id: expertId(route.layer, route.index) } : {}),
    address: address(href(route).split("?")[0]),
  };
}

const RUN: Record<string, (input: Input) => Promise<unknown>> = {
  list_models: listModels, search_units: searchUnits, get_unit: getUnit, get_layer: getLayer, open_in_explorer: openInExplorer, get_current_view: currentView,
};

/** Registers every tool with the page's model context. A tool given what names nothing answers { error } with why,
 * so the agent can correct itself; anything else that fails rejects, as WebMCP reports a failed tool. */
export function registerAgentTools(context: ModelContext): Promise<unknown> {
  return Promise.allSettled(AGENT_TOOLS.map((tool) => context.registerTool({
    name: tool.name,
    title: tool.title,
    description: tool.description,
    inputSchema: tool.inputSchema,
    ...(tool.outputSchema ? { outputSchema: tool.outputSchema } : {}),
    annotations: { readOnlyHint: tool.readOnly, untrustedContentHint: tool.untrusted, consequentialHint: false },
    execute: async (input) => {
      try {
        return await RUN[tool.name](input ?? {});
      } catch (error) {
        if (error instanceof Refused) return { error: error.message };
        throw error;
      }
    },
  })));
}
