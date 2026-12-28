// The kinds of unit the site reads, in neuron-lens's own names for where each sits (its catalog's `site`): the same word
// names a kind in the code, the store's folders (scripts/catalog/FORMAT.md), the connections' records and the tools.
// Five are neurons, each with two signs: an MLP neuron, and in attention an OV neuron (what a head carries) with either
// the K and Q neurons of a softmax layer (what it is found by, what it looks for) or the QK neurons of a DeltaNet layer
// (its memory's slots, a key and a query each). Two are the blocks that hold them: a head, and a sparse layer's expert.
import { MODELS, depthColor, depthColor2, type ModelId, type ModelInfo } from "./models";

export type Site = "mlp" | "ov" | "qk" | "k" | "q" | "head" | "expert";
/** The kinds whose units are neurons, and so have two signs (one in an ungated MLP). */
export type NeuronSite = Exclude<Site, "head" | "expert">;
/** What an address can open: a unit of a site, or a token. */
export type Kind = Site | "token";
/** The tabs over the atlas. */
export type Tab = "mlp" | "attention" | "tokens";
/** The input a link reaches a unit through: an MLP neuron's one, an OV neuron's value or gate, a key or a query, a
 * head's value, query or key, an expert's output or its router. */
export type Input = "read" | "v" | "g" | "k" | "q" | "o" | "r";
/** What a label says of a unit. A kind's faces are these, in its own words. */
export type Facet = "fires" | "attends" | "routed" | "writes";
/** What holds a site's units as its channels: a head by the weights it owns (`head` a Q or V head, `qk` a DeltaNet's QK
 * head, `kv` a softmax layer's KV head), or an expert. */
export type Block = "head" | "qk" | "kv" | "expert";

export const SITES: readonly Site[] = ["mlp", "ov", "qk", "k", "q", "head", "expert"];
export const NEURON_SITES: readonly NeuronSite[] = ["mlp", "ov", "qk", "k", "q"];
/** Attention's neurons, in the order a layer runs them and the atlas stacks them: what finds a position over what it carries. */
export const ATTENTION_SITES: readonly NeuronSite[] = ["k", "q", "qk", "ov"];

export interface SiteInfo {
  /** As an ID and an address write it (a head's is its layer's: Q or V). */
  letters: string;
  name: string;
  plural: string;
  tab: Tab;
  block: Block | null;
  /** The inputs its links reach it through, its own firing's first. */
  inputs: readonly Input[];
  /** Its label card's columns: a facet and what it is called on this kind. */
  faces: readonly [Facet, string][];
}
export const SITE: Record<Site, SiteInfo> = {
  mlp: { letters: "n", name: "MLP neuron", plural: "MLP neurons", tab: "mlp", block: "expert", inputs: ["read"], faces: [["fires", "Fires on"], ["writes", "Writes"]] },
  ov: { letters: "ov", name: "OV neuron", plural: "OV neurons", tab: "attention", block: "head", inputs: ["v", "g"], faces: [["fires", "Fires on"], ["attends", "Attends to"], ["writes", "Writes"]] },
  qk: { letters: "qk", name: "QK neuron", plural: "QK neurons", tab: "attention", block: "qk", inputs: ["k", "q"], faces: [["fires", "Fires on"], ["attends", "Attends to"], ["writes", "Writes"]] },
  k: { letters: "k", name: "K neuron", plural: "K neurons", tab: "attention", block: "kv", inputs: ["k"], faces: [["fires", "Fires on"], ["attends", "Found by"], ["writes", "Writes"]] },
  q: { letters: "q", name: "Q neuron", plural: "Q neurons", tab: "attention", block: "head", inputs: ["q"], faces: [["fires", "Fires on"], ["attends", "Looks for"], ["writes", "Writes"]] },
  head: { letters: "Q", name: "head", plural: "heads", tab: "attention", block: null, inputs: ["v", "q", "k"], faces: [["fires", "Fires on"], ["attends", "Attends to"], ["writes", "Writes"]] },
  expert: { letters: "N", name: "expert", plural: "experts", tab: "mlp", block: null, inputs: ["o", "r"], faces: [["fires", "Fires on"], ["routed", "Chosen on"], ["writes", "Writes"]] },
};
export const INPUT_NAME: Record<Input, string> = { read: "Input", v: "Value", g: "Gate", k: "Key", q: "Query", o: "Output", r: "Router" };
export const isNeuron = (kind: Kind): kind is NeuronSite => kind !== "head" && kind !== "expert" && kind !== "token";
export const nounOf = (site: Site, count: number) => (count === 1 ? SITE[site].name : SITE[site].plural);

// ---------- how many, and where

/** A layer's units of a kind (none where it has none), and the blocks that hold them. */
export const countAt = (model: ModelInfo, site: Site, layer: number) => model.shape[layer]?.units[site] ?? 0;
export const blocksAt = (model: ModelInfo, site: Site, layer: number) => model.shape[layer]?.blocks[site] ?? 0;
/** Units of a kind to a block: a head's channels, an expert's MLP neurons. */
export const widthAt = (model: ModelInfo, site: Site, layer: number) => {
  const blocks = blocksAt(model, site, layer);
  return !blocks ? 0 : site === "mlp" ? model.experts!.width : countAt(model, site, layer) / blocks;
};
export const totalOf = (model: ModelInfo, site: Site) => model.shape.reduce((sum, layer) => sum + layer.units[site], 0);
export const hasSite = (model: ModelInfo, site: Site) => model.shape.some((layer) => layer.units[site] > 0);
export const polesOf = (model: ModelInfo, site: Site): 1 | 2 => (site === "mlp" ? model.poles : isNeuron(site) ? 2 : 1);
/** Whether a layer's units of a kind are synthetic: directions fitted to its activations, the model having no channels of
 * its own there (an ungated head's OV neurons, and K and Q neurons). */
export const syntheticAt = (model: ModelInfo, site: Site, layer: number) => isNeuron(site) && (model.shape[layer]?.synthetic.includes(site) ?? false);
/** A unit's colour, wherever it is drawn: which ramp says whether the model has it or it was fitted (yellow is
 * synthetic, Logprob's second ramp for a second kind), and its place there how deep it is. */
export const tintAt = (model: ModelInfo, kind: Kind, layer: number) => (kind !== "token" && syntheticAt(model, kind, layer) ? depthColor2 : depthColor)(model, layer);
/** Attention's neurons at a layer, top to bottom as the atlas stacks them. */
export const attentionAt = (model: ModelInfo, layer: number) => ATTENTION_SITES.filter((site) => countAt(model, site, layer) > 0);
/** The kind a layer shows where it lacks the one asked for: its QK neurons for K or Q neurons and the other way about
 * (what finds a position, whichever attention it has), else its OV neurons. */
export const standIn = (model: ModelInfo, kind: Kind, layer: number): Kind => {
  if (kind === "token" || kind === "mlp" || countAt(model, kind, layer)) return kind;
  if (kind === "qk" && countAt(model, "q", layer)) return "q";
  if ((kind === "k" || kind === "q") && countAt(model, "qk", layer)) return "qk";
  return kind === "expert" ? "mlp" : countAt(model, "ov", layer) ? "ov" : "head";
};
/** The block holding a unit: its number, and the unit's channel in it. A sparse layer's shared expert is one past the
 * routed ones, and may be wider or narrower than they are. */
export function blockOf(model: ModelInfo, site: Site, layer: number, unit: number): { block: number; channel: number; first: number; width: number } | null {
  const blocks = blocksAt(model, site, layer);
  if (!blocks) return null;
  const width = widthAt(model, site, layer), block = Math.min(Math.floor(unit / width), blocks - 1);
  return { block, channel: unit - block * width, first: block * width, width: block === blocks - 1 ? countAt(model, site, layer) - block * width : width };
}
/** The blocks of a kind a layer's heads share: how many heads read each KV head (softmax) or QK head (DeltaNet). */
export const sharedAt = (model: ModelInfo, layer: number): { site: "k" | "qk"; block: "kv" | "qk"; ratio: number } | null => {
  const site = countAt(model, "qk", layer) ? "qk" as const : countAt(model, "k", layer) ? "k" as const : null;
  return site && { site, block: site === "qk" ? "qk" as const : "kv" as const, ratio: Math.max(1, Math.round(countAt(model, "head", layer) / blocksAt(model, site, layer))) };
};

// ---------- a unit's number across the model, as the connections' records and the word index name it

/** A unit, and for a neuron its sign. */
export interface At { site: Site; layer: number; unit: number; pole: 1 | -1 }
interface Span { site: Site; layer: number; first: number; units: number }
const spans = new WeakMap<ModelInfo, { list: Span[]; at: Map<string, Span> }>();
/** Every unit's sign has one number across the model: site by site in SITES' order, layer by layer, the + signs before
 * the − ones (a head and an expert have one). The builder numbers them the same way. */
function spansOf(model: ModelInfo) {
  let known = spans.get(model);
  if (!known) {
    known = { list: [], at: new Map() };
    let first = 0;
    for (const site of SITES) for (let layer = 0; layer < model.layers; layer += 1) {
      const units = countAt(model, site, layer);
      if (!units) continue;
      const span = { site, layer, first, units };
      known.list.push(span);
      known.at.set(`${site}${layer}`, span);
      first += units * polesOf(model, site);
    }
    spans.set(model, known);
  }
  return known;
}
export const idOf = (model: ModelInfo, site: Site, layer: number, unit: number, pole = 1) => {
  const span = spansOf(model).at.get(`${site}${layer}`)!;
  return span.first + unit + (pole < 0 ? span.units : 0);
};
export function atOf(model: ModelInfo, id: number): At {
  const { list } = spansOf(model);
  let lo = 0, hi = list.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (list[mid].first <= id) lo = mid; else hi = mid - 1; }
  const { site, layer, first, units } = list[lo], n = id - first;
  return { site, layer, unit: n % units, pole: n >= units ? -1 : 1 };
}

// ---------- IDs

// IDs, as addresses end: a unit is in lower case (an MLP neuron n, an OV neuron ov, a QK, K or Q neuron qk, k or q) and
// a block, what owns the weights its units are channels of, in capitals (a9's call, 2026-12-18): a head by the weights
// it owns (Q in a softmax layer, V in a DeltaNet layer, with the KV and QK heads they share), and an expert N (Luna's
// call, 2026-12-23). An MLP neuron was mlp and an expert MLP between the two dates; 3.x and 4.0 wrote n, a and q for the
// units and h, e and k for the blocks. `parseRefs` still reads them all, but for a q or k that now names a neuron.

/** Whether a layer is a Gated DeltaNet's (it has a memory, and so QK neurons), not softmax attention. Its heads are V
 * heads (value heads: each owns its v, β, decay, gate and o) and its key heads QK heads; a softmax layer's heads are
 * Q heads (query heads), sharing KV heads. */
export const deltaNetAt = (model: ModelInfo, layer: number) => model.shape[layer]?.attention === "deltanet";
export const headLetter = (model: ModelInfo, layer: number) => (deltaNetAt(model, layer) ? "V" : "Q");
const lettersOf = (model: ModelInfo, site: Site, layer: number) => (site === "head" ? headLetter(model, layer) : SITE[site].letters);
/** A unit's ID (L8n344, L20ov12, L20k300, L20Q17). */
export const unitId = (model: ModelInfo, site: Site, layer: number, unit: number) => `L${layer}${lettersOf(model, site, layer)}${unit}`;
/** An unlabelled unit's name in words: "Q head", "OV neuron". */
export const nameAt = (model: ModelInfo, site: Site, layer: number) => (site === "head" ? `${headLetter(model, layer)} head` : SITE[site].name);
const BLOCK_LETTERS = { qk: "QK", kv: "KV" } as const;
/** A block's ID: a head's or an expert's own, or a QK or KV head's, which has no page of its own (its address opens its
 * neurons in it). */
export const blockId = (model: ModelInfo, block: Block, layer: number, index: number) =>
  block === "qk" || block === "kv" ? `L${layer}${BLOCK_LETTERS[block]}${index}` : unitId(model, block, layer, index);
export const blockName = (model: ModelInfo, block: Block, layer: number) => (block === "expert" ? "expert" : block === "head" ? `${headLetter(model, layer)} head` : `${BLOCK_LETTERS[block]} head`);

/** A unit an ID or address names: `block` a QK or KV head, `index` its number, opened as its neurons in it. */
export interface UnitRef { site: Site; layer: number; index: number; block?: "qk" | "kv"; /** A pasted address of another model's unit names that model. */ model?: ModelId }

/** The kind of unit an ID's or address's letters name at a layer, whether or not the layer has any. */
export function siteAt(model: ModelInfo, layer: number, letters: string): Site | null {
  const delta = deltaNetAt(model, layer);
  return letters === "n" || letters === "mlp" ? "mlp"
    : letters === "ov" || letters === "a" ? "ov"
    : letters === "qk" || (letters === "q" && delta) ? "qk"  // a DeltaNet layer's q<n> was its QK neuron's address
    : letters === "k" ? "k"
    : letters === "q" ? "q"
    : letters === "h" || letters === headLetter(model, layer) ? "head"
    : letters === "N" || letters === "MLP" || letters === "e" ? "expert" : null;
}
/** What an ID's or address's letters name at a layer, or null where the model has no such unit there. Case tells a unit
 * from a block (`n17` an MLP neuron, `N17` an expert; `qk9` a QK neuron, `QK9` a QK head). */
export function refAt(model: ModelInfo, layer: number, letters: string, index: number): UnitRef | null {
  if (layer >= model.layers) return null;
  if (letters === "QK" || letters === "KV") {
    const [site, block] = letters === "QK" ? ["qk" as const, "qk" as const] : ["k" as const, "kv" as const];
    return index < blocksAt(model, site, layer) ? { site, layer, index, block } : null;
  }
  const site = siteAt(model, layer, letters);
  return site && index < countAt(model, site, layer) ? { site, layer, index } : null;
}

/** What an ID or a pasted address names, in the model it names. Typed, an ID is read in any case: "L8 344", "l8/n344",
 * "8n344" an MLP neuron; "L20Q17" a head and "L20q17" a Q neuron. Where only case tells two apart, both, the one the
 * case typed names first. A unit's address pasted whole is read as the router reads it, case and all, in the model it
 * names. Bare numbers ("3.14", "9/11", "1,000") are words, not IDs: an ID needs its L or its kind. */
export function parseRefs(query: string, model: ModelInfo): UnitRef[] {
  const text = query.trim();
  const path = text.match(/(?:^|\/)([^/?#\s]+)\/L(\d{1,2})\/([A-Za-z]{1,3})(\d{1,6})(?:[?#].*)?$/);
  if (path) {
    const id = path[1].toLowerCase();
    const named = id !== model.id && Object.hasOwn(MODELS, id) ? id : undefined;
    const ref = refAt(named ? MODELS[named] : model, Number(path[2]), path[3], Number(path[4]));
    return ref ? [{ ...ref, ...(named ? { model: named } : {}) }] : [];
  }
  const typed = text.match(/^l?\s*(\d{1,2})\s*[\s./·:,_-]?\s*(mlp|ov|qk|kv|[nhaeqvk])\s*(\d{1,6})$/i)
    // "L8 344": a layer and a number, an MLP neuron.
    ?? text.match(/^l\s*(\d{1,2})\s*[\s./·:,_-]\s*()(\d{1,6})$/i);
  if (!typed) return [];
  const layer = Number(typed[1]), letters = typed[2] || "n", index = Number(typed[3]), low = letters.toLowerCase();
  const other = !typed[2] ? [] : low === "mlp" ? ["MLP"] : low === "n" ? ["N"] : low === "qk" ? ["QK"] : low === "kv" ? ["KV"] : low === "q" ? ["Q"] : low === "v" ? ["V"] : [];
  const readings = letters === low ? [low, ...other] : [...other, low];
  const refs = readings.map((as) => refAt(model, layer, as, index)).filter((ref): ref is UnitRef => ref !== null);
  return refs.filter((ref, i) => refs.findIndex((r) => r.site === ref.site && r.block === ref.block) === i);
}
/** The first thing an ID or address names (`parseRefs`), or null. */
export const parseRef = (query: string, model: ModelInfo): UnitRef | null => parseRefs(query, model)[0] ?? null;
