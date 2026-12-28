// The models the explorer covers: their shape, and their depth bands. Every model's bands are neuron-lens's (its
// reading plans, arch.PLANS; findings §8), which scripts/neurons/bands.py copies into depth.json with the numbers each
// band's words cite: sensory layers, whose label cards read what drives a neuron through the S-lens (the literal token);
// association layers, through the R-lens, which there often names a concept associated with what it fires on; workspace
// layers; and motor layers, from where what a neuron writes often reads as the next word. A model's plan cuts all of
// them or skips one (Gemma 4 has no sensory band, Qwen3-1.7B no workspace band). The builder lights each read by the same
// plan. Every model's profile is in ladder.json (bands.py): who it is, whether it is labelled, and its layers' shapes, a
// letter a layer. The explorer lists the models with a build on R2 (catalog.json).
import catalog from "./catalog.json" with { type: "json" };
import depth from "./depth.json" with { type: "json" };
import ladder from "./ladder.json" with { type: "json" };
import type { Kind, NeuronSite, Site } from "./units";

export type ModelId = string;
export type Modality = "image" | "audio";

/** A read, and what it shows: the About page's line for one side of a neuron in a band. */
export type BandRead = [read: string, shows: string];

export interface BandInfo {
  key: "sensory" | "association" | "workspace" | "motor" | "q1" | "q2" | "q3" | "q4";
  first: number;
  last: number;
  name: string;
  /** One word, under the atlas. */
  short: string;
  summary: string;
  reading: string;
  /** Which read to use for what drives a neuron, and for what it writes. */
  drives: BandRead;
  writes: BandRead;
}

/** One layer: its attention's kind, and how many units of each kind it has and how many blocks hold them (heads, KV or QK
 * heads, experts; a dense MLP's neurons are in none). */
export interface LayerShape {
  attention: "softmax" | "deltanet";
  /** Attends within a window, in a model whose other layers see the whole text. */
  window: boolean;
  units: Record<Site, number>;
  blocks: Record<Site, number>;
  /** Synthetic neurons, directions fitted to its activations (an ICA basis) where the model has no channels of its own:
   * every K and Q neuron, and an ungated head's OV neurons. */
  synthetic: readonly NeuronSite[];
}

export interface ModelInfo {
  id: ModelId;
  name: string;
  /** The picker's rows: the family, then its size (always the parameter count), then how far it was trained (`kindOf`):
   * post-trained or base, or the training stage where the family names its stages. */
  family: "Qwen3" | "Qwen3.5" | "Gemma 4" | "OLMo 3" | "Olmo Hybrid" | "Olmicro" | "Pythia";
  size: string;
  /** Only pretrained, never post-trained (a Qwen3 -Base, Gemma 4 12B, OLMo 3's and Olmo Hybrid's bases, every Olmicro and Pythia). */
  base: boolean;
  /** Its training stage, in a family that names them (OLMo 3: Base, then Instruct and Think, each SFT, DPO and final;
   * Olmo Hybrid: Base, Instruct SFT and DPO, Think SFT). */
  stage?: string;
  /** Its Hugging Face id. */
  hub: string;
  /** Labelled by Claude Haiku (or shown with its labelled sibling's labels: labelsFrom); an unlabelled model lists
   * every neuron (no Most legible) and searches heads and addresses. */
  labelled: boolean;
  /** A model shown with its labelled sibling's labels, ratings, easiest and search (lib/data.ts), its own evidence
   * otherwise: the two are close enough that the labels hold (a9's call; neuron-lens findings §32). The sibling is
   * neuron-lens's (its labeller's inherit): a base model's post-trained model, OLMo 3 7B Instruct for OLMo 3's base and
   * other checkpoints, and Olmo Hybrid 7B Instruct DPO for Olmo Hybrid's. */
  labelsFrom?: ModelId;
  layers: number;
  /** Each layer's units (units.ts countAt, blocksAt and the rest read it). */
  shape: readonly LayerShape[];
  /** A layer's MLP neurons, the same in every layer. */
  mlp: number;
  /** A sparse model's routed experts to a layer and the neurons each holds (any past those belong to the shared expert). */
  experts?: { count: number; width: number };
  /** Poles per MLP neuron: two for a gated MLP (SwiGLU, GEGLU), one for an ungated MLP (Pythia's GELU). */
  poles: 1 | 2;
  bands: BandInfo[];
  /** Layers that see the whole text, in a model whose others attend within a window. */
  globalLayers: number[];
  media: Modality[];
  examples: string[];
  /** Where each kind opens: its starting layer (tokens have none). */
  start: Record<Kind, number>;
  /** The two labels a head's card in the layer strip shows: the ones that held up when checked blind. */
  headCard: ["fires" | "attends" | "writes", "fires" | "attends" | "writes"];
  /** The model this one was pruned from (neuron-lens findings §20), with the same layers and heads, and each neuron
   * traced to a parent there (lib/data.ts loadLineage); a base pairs with the parent's base. */
  prunedFrom?: ModelId;
  /** The model pruned from this one: each of its neurons traced to a child there, or cut. */
  prunedInto?: ModelId;
}

/** A band in depth.json: its layers, and the spans of the numbers its words cite (bands.py). */
interface DepthBand { key: BandInfo["key"]; first: number; last: number; read_s: number[]; read_r: number[]; next_r: number[]; write_r: number[] }

const share = ([a, b]: number[]) => `${Math.max(0, Math.round(a * 100))}–${Math.max(0, Math.round(b * 100))}%`;
const corr = ([a, b]: number[]) => `${a.toFixed(2)}–${b.toFixed(2)}`;
/** What each band's label cards read, in words, with its numbers: in·S names the firing token, in·R an exact driver,
 * out·R the next token, each for a share of the poles that fire, net of chance; and how closely out·R predicts what
 * pushing an MLP neuron does (median r). */
const BAND_WORDS: Record<BandInfo["key"], (b: DepthBand) => Omit<BandInfo, "key" | "first" | "last">> = {
  sensory: (b) => ({
    name: "Sensory layers", short: "Sensory",
    summary: "MLP neurons respond to the literal input token.",
    reading: `in·S names the firing token for ${share(b.read_s)} of the poles that fire, and out·R predicts what pushing an MLP neuron does (median r ${corr(b.write_r)}).`,
    drives: ["S-lens", "the literal token"], writes: ["R-lens", "what steering does"],
  }),
  association: (b) => ({
    name: "Association layers", short: "Association",
    summary: "What drives an MLP neuron reads as a concept near the tokens it fires on, more than as those tokens.",
    reading: `in·R often names an associated concept, a style or a script rather than what an MLP neuron fires on: it names an exact driver for ${share(b.read_r)} of the poles that fire, where in·S names the firing token for ${share(b.read_s)}. out·R predicts what pushing an MLP neuron does (median r ${corr(b.write_r)}).`,
    drives: ["R-lens", "an associated concept"], writes: ["R-lens", "what steering does"],
  }),
  workspace: (b) => ({
    name: "Workspace layers", short: "Workspace",
    summary: "What drives an MLP neuron and what it writes both read as concepts.",
    reading: `The R-lens reads both sides: in·R names an exact driver for ${share(b.read_r)} of the poles that fire, and out·R predicts what pushing an MLP neuron does (median r ${corr(b.write_r)}).`,
    drives: ["R-lens", "and the exact drivers"], writes: ["R-lens", "what steering does"],
  }),
  motor: (b) => ({
    name: "Motor layers", short: "Motor",
    summary: "What an MLP neuron writes often reads as the next word.",
    reading: `out·R names the next word for ${share(b.next_r)} of the poles that fire and predicts what pushing an MLP neuron does (median r ${corr(b.write_r)}); in·R names an exact driver for ${share(b.read_r)}.`,
    drives: ["R-lens", "and the exact drivers"], writes: ["R-lens", "the next word"],
  }),
  q1: (b) => ({
    name: "Early layers", short: "Early",
    summary: "First quarter of layers.",
    reading: `in·S names the firing token for ${share(b.read_s)} of the poles that fire, in·R an exact driver for ${share(b.read_r)}, and out·R predicts what pushing an MLP neuron does (median r ${corr(b.write_r)}).`,
    drives: ["S-lens", "the literal token"], writes: ["R-lens", "what steering does"],
  }),
  q2: (b) => ({
    name: "Early-mid layers", short: "Early-mid",
    summary: "Second quarter of layers.",
    reading: `in·S names the firing token for ${share(b.read_s)} of the poles that fire, in·R an exact driver for ${share(b.read_r)}, and out·R predicts what pushing an MLP neuron does (median r ${corr(b.write_r)}).`,
    drives: ["R-lens", "and the exact drivers"], writes: ["R-lens", "what steering does"],
  }),
  q3: (b) => ({
    name: "Late-mid layers", short: "Late-mid",
    summary: "Third quarter of layers.",
    reading: `in·R names an exact driver for ${share(b.read_r)} of the poles that fire, in·S the firing token for ${share(b.read_s)}, and out·R predicts what pushing an MLP neuron does (median r ${corr(b.write_r)}).`,
    drives: ["R-lens", "and the exact drivers"], writes: ["R-lens", "what steering does"],
  }),
  q4: (b) => ({
    name: "Late layers", short: "Late",
    summary: "Final quarter of layers.",
    reading: `out·R names the next word for ${share(b.next_r)} of the poles that fire and predicts what pushing an MLP neuron does (median r ${corr(b.write_r)}); in·R names an exact driver for ${share(b.read_r)}.`,
    drives: ["R-lens", "and the exact drivers"], writes: ["R-lens", "the next word"],
  }),
};
const DEPTH = depth as Record<ModelId, { bands: DepthBand[] }>;
/** A model's bands, from neuron-lens's reading plan, in words. */
const bandsOf = (id: ModelId): BandInfo[] => DEPTH[id].bands.map((b) => ({ key: b.key, first: b.first, last: b.last, ...BAND_WORDS[b.key](b) }));

/** A model's profile in ladder.json (bands.py): `layers` a letter a layer, and `shapes` what each letter stands for, a
 * kind's blocks and the units each holds. */
interface Shape { attention: LayerShape["attention"]; window?: true; ov: number[]; qk?: number[]; k?: number[]; q?: number[]; synthetic?: NeuronSite[] }
interface Ladder { name: string; hub: string; family: ModelInfo["family"]; size: string; base: boolean; stage?: string; labelled: boolean; self: number; mlp: number; poles?: 1; experts?: number[]; media?: Modality[]; layers: string; shapes: Record<string, Shape> }

function shapeOf(m: Ladder): LayerShape[] {
  const [experts, width] = m.experts ?? [0, 0];
  const byLetter = Object.fromEntries(Object.entries(m.shapes).map(([letter, shape]): [string, LayerShape] => {
    const units = { mlp: m.mlp, ov: 0, qk: 0, k: 0, q: 0, head: shape.ov[0], expert: experts };
    // A sparse layer's neurons past its routed experts' are one more block's, the shared expert.
    const blocks = { mlp: experts && experts + Number(m.mlp > experts * width), ov: 0, qk: 0, k: 0, q: 0, head: 0, expert: 0 };
    for (const site of ["ov", "qk", "k", "q"] as const) { const [n, w] = shape[site] ?? [0, 0]; blocks[site] = n; units[site] = n * w; }
    return [letter, { attention: shape.attention, window: !!shape.window, units, blocks, synthetic: shape.synthetic ?? [] }];
  }));
  return [...m.layers].map((letter) => byLetter[letter]);
}

/** Words to try and a home layer for the two models read first, by hand. */
const BY_HAND: Partial<Record<ModelId, { examples: string[]; mlp: number; attention: number }>> = {
  "qwen3-8b": { examples: ["owl", "Bible", "she", "money", "圣经", "L20Q17"], mlp: 8, attention: 20 },
  "gemma-4-12b": { examples: ["panda", "mosque", "Arabic", "rain", "熊猫", "L28Q6"], mlp: 23, attention: 28 },
};

function modelOf(id: ModelId, m: Ladder): ModelInfo {
  const shape = shapeOf(m), layers = shape.length, own = BY_HAND[id];
  const mlp = own?.mlp ?? Math.round((8 / 35) * (layers - 1)), attention = own?.attention ?? Math.round((20 / 35) * (layers - 1));
  // A kind some layers lack (a DeltaNet's QK neurons, a softmax layer's K and Q) opens at the nearest layer that has it.
  const nearest = (site: Site) => {
    for (let d = 0; d < layers; d += 1) for (const l of [attention - d, attention + d]) if (shape[l]?.units[site]) return l;
    return attention;
  };
  return {
    id, name: m.name, family: m.family, size: m.size, base: m.base, ...(m.stage ? { stage: m.stage } : {}), hub: m.hub, labelled: m.labelled,
    layers, shape, mlp: m.mlp, ...(m.experts ? { experts: { count: m.experts[0], width: m.experts[1] } } : {}), poles: m.poles ?? 2, bands: bandsOf(id),
    globalLayers: shape.some((layer) => layer.window) ? shape.flatMap((layer, l) => (layer.window ? [] : [l])) : [],
    media: m.media ?? [], examples: own?.examples ?? [],
    start: { mlp, expert: mlp, head: attention, ov: attention, qk: nearest("qk"), k: nearest("k"), q: nearest("q"), token: 0 },
    headCard: m.family === "Gemma 4" ? ["fires", "attends"] : ["attends", "writes"],
  };
}
export const MODELS: Record<ModelId, ModelInfo> = Object.fromEntries(Object.entries(ladder as Record<string, Ladder>).map(([id, m]) => [id, modelOf(id, m)]));
/** The labelled model whose labels this one shows (neuron-lens's 10_labels `sibling`). Gemma 4 12B and its IT are each
 * labelled on their own, as every Olmicro is (a family of base models). A borrower's own labels tables, its sibling's copied row for row, aren't read: lending keeps
 * whose labels they are in view. */
const siblingOf = (model: ModelInfo): ModelId | undefined =>
  model.family === "OLMo 3" ? "olmo-3-7b-instruct"
  : model.family === "Olmo Hybrid" ? "olmo-hybrid-instruct-dpo-7b"
  : model.base && model.family !== "Olmicro" ? model.id.replace(/-base$/, "") : undefined;
for (const model of Object.values(MODELS)) {
  const sibling = siblingOf(model), lender = sibling && sibling !== model.id ? MODELS[sibling] : undefined;
  if (lender?.labelled && !lender.labelsFrom && lender.id in catalog.builds) Object.assign(model, { labelled: true, labelsFrom: lender.id });
}

/** The pruned pairs (neuron-lens findings §20; scripts/neurons/lineage.py): the pruned model, then its parent. */
const PRUNED: [ModelId, ModelId][] = [["qwen3-4b", "qwen3-8b"], ["qwen3-0.6b", "qwen3-1.7b"], ["qwen3.5-4b", "qwen3.5-9b"], ["qwen3.5-0.8b", "qwen3.5-2b"]];
for (const [child, parent] of PRUNED) {
  for (const suffix of ["", "-base"]) {
    const [c, p] = [MODELS[child + suffix], MODELS[parent + suffix]];
    if (c && p) Object.assign(c, { prunedFrom: p.id }) && Object.assign(p, { prunedInto: c.id });
  }
}
/** The lineage file a model's neurons are traced in: its post-trained model's, since post-training keeps the indices. */
export const lineageFile = (model: ModelId) => model.replace(/-base$/, "");
/** Whether a neuron of one model traces to the other's: a pruned model and its parent, either way, post-trained or base. */
export const traced = (a: ModelId, b: ModelId) => {
  const [x, y] = [lineageFile(a), lineageFile(b)];
  return PRUNED.some(([child, parent]) => (x === child && y === parent) || (x === parent && y === child));
};

/** EIM-1's Daughter, which isn't among the models below: it has a page of its own (src/daughter). */
export const DAUGHTER = { layers: 2, mlp: 128, attention: 256, tokens: 383 };

const FAMILIES: ModelInfo["family"][] = ["Qwen3.5", "Qwen3", "Olmicro", "Olmo Hybrid", "OLMo 3", "Gemma 4", "Pythia"];
const STAGE_ORDER: Record<string, number> = { Base: 0, "Instruct SFT": 1, "Instruct DPO": 2, Instruct: 3, "Think SFT": 4, "Think DPO": 5, Think: 6 };
/** Parameter count in billions ("14M" -> 0.014, "6.9B" -> 6.9, "30B-A3B" -> 30). */
export const parseSize = (size: string) => {
  const head = size.split("-")[0];
  return parseFloat(head) * (head.endsWith("M") ? 1e-3 : 1);
};
const sizeOf = (model: ModelInfo) => parseSize(model.size);
/** How far a model was trained, as the picker's third row names it: its stage where its family names them, else
 * post-trained or base. Every model has one, so every model shows its size and this the same way. */
export const kindOf = (model: ModelInfo) => model.stage ?? (model.base ? "Base" : "Post-trained");
/** The order the third row lists them in: post-trained before base (the Qwen3 pairs), a family's stages as trained. */
export const kindRank = (model: ModelInfo) => (model.stage ? STAGE_ORDER[model.stage] ?? 99 : model.base ? 1 : 0);
/** The models with a build up, by family, then base after post-trained, then size. */
export const MODEL_ORDER: ModelId[] = Object.keys(catalog.builds).filter((id) => id in MODELS).sort((a, b) => {
  const [x, y] = [MODELS[a], MODELS[b]];
  return FAMILIES.indexOf(x.family) - FAMILIES.indexOf(y.family) || Number(x.base) - Number(y.base) || sizeOf(x) - sizeOf(y) || kindRank(x) - kindRank(y);
});
export const DEFAULT_MODEL: ModelId = "qwen3.5-9b";
/** The model a family opens on in the picker, where it isn't the family's first labelled one: the default, Qwen3-8B
 * (the Qwen3 read in most depth), Olmicro's largest, the one size with an association band, and Olmo Hybrid's
 * Instruct DPO, the stage labelled from its own cards and the one with a reading plan. */
export const FAMILY_HOME: Partial<Record<ModelInfo["family"], ModelId>> = {
  "Qwen3.5": DEFAULT_MODEL, Qwen3: "qwen3-8b", Olmicro: "olmicro-2.7b-base", "Olmo Hybrid": "olmo-hybrid-instruct-dpo-7b",
};
/** The models listed, in words: a phrase for each family with a model up, in the picker's order. */
export const COVERED: { family: ModelInfo["family"]; phrase: string }[] = FAMILIES.flatMap((family) => {
  const group = MODEL_ORDER.map((id) => MODELS[id]).filter((model) => model.family === family);
  if (!group.length) return [];
  if (group.length === 1) return [{ family, phrase: group[0].name }];
  if (group.every((model) => model.stage && model.size === group[0].size)) return [{ family, phrase: `${family} ${group[0].size} (${group.length} stages)` }];
  const sizes = group.map(sizeOf), bases = group.filter((model) => model.base).map(sizeOf);
  const label = (n: number) => group.find((model) => sizeOf(model) === n)!.size;
  const lo = label(Math.min(...sizes)), hi = label(Math.max(...sizes)), range = lo === hi ? `${family} ${lo}` : `${family} from ${lo} to ${hi}`;
  // Base models beside the post-trained ones: at every size, or up to the largest base up.
  const both = bases.length > 0 && bases.length < group.length;
  const kinds = !both ? "" : Math.max(...bases) === Math.max(...sizes) ? " (post-trained and base)" : ` (post-trained, and base to ${label(Math.max(...bases))})`;
  return [{ family, phrase: range + kinds }];
});
export const COVERAGE = new Intl.ListFormat("en").format(COVERED.map(({ phrase }) => phrase));

/** Each family's two repos on the Hugging Face Hub (neuron-lens's arch.homes), each with a card covering the family's
 * models: its catalog, a dataset, and its lenses. */
const HUB_NAME: Record<ModelInfo["family"], string> = {
  Qwen3: "qwen3", "Qwen3.5": "qwen3.5", "Gemma 4": "gemma-4", "OLMo 3": "olmo-3", "Olmo Hybrid": "olmo-hybrid", Olmicro: "olmicro", Pythia: "pythia",
};
export const hubHomes = (family: ModelInfo["family"]) => ({
  catalog: `https://huggingface.co/datasets/stdlogits/neuron-lens-${HUB_NAME[family]}`,
  lenses: `https://huggingface.co/stdlogits/rs-lenses-${HUB_NAME[family]}`,
});

export const isModelId = (value: string | null): value is ModelId => value !== null && MODEL_ORDER.includes(value);

export const bandOf = (model: ModelInfo, layer: number): BandInfo => model.bands.find((band) => layer <= band.last) ?? model.bands[model.bands.length - 1];
export const bandRange = (band: BandInfo) => (band.first === band.last ? `L${band.first}` : `L${band.first}–${band.last}`);

/** A layer's share of the deep end of the ramp, 0–100. */
export const depthShare = (model: ModelInfo, layer: number) => Math.round(100 - (layer / (model.layers - 1)) * 100);
/** Layer colour on the violet → cyan depth ramp: the site's one accent. */
export const depthColor = (model: ModelInfo, layer: number) => `color-mix(in oklch, var(--deep) ${depthShare(model, layer)}%, var(--late))`;
/** The same depth on Logprob's second ramp, brass → pale gold: a synthetic neuron's (units.ts, tintAt). */
export const depthColor2 = (model: ModelInfo, layer: number) => `color-mix(in oklch, var(--deep2) ${depthShare(model, layer)}%, var(--late2))`;

export const MODALITY_NAMES: Record<Modality, { noun: string; plural: string; title: string }> = {
  image: { noun: "image", plural: "images", title: "In images" },
  audio: { noun: "sound", plural: "sounds", title: "In sound" },
};
