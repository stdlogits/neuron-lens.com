// The models the explorer covers: their shape, and their depth bands. Every model's bands are neuron-lens's (its
// reading plans, arch.PLANS; findings §8), which scripts/neurons/bands.py copies into depth.json with the numbers each
// band's words cite: sensory layers, whose label cards read what drives a neuron through the S-lens (the literal token);
// association layers, through the R-lens, which there often names a concept associated with what it fires on; workspace
// layers; and motor layers, from where what a neuron writes often reads as the next word. A model's plan cuts all of
// them or skips one (Gemma 4 has no sensory band, Qwen3-1.7B no workspace band). The builder lights each read by the same
// plan. The other Qwen3 sizes' shapes are in ladder.json (bands.py, which also says whether one is labelled). The
// explorer lists the models with a build on R2 (catalog.json).
import catalog from "./catalog.json" with { type: "json" };
import depth from "./depth.json" with { type: "json" };
import ladder from "./ladder.json" with { type: "json" };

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
   * neuron-lens's (10_labels' inherit): a base model's post-trained model, OLMo 3 7B Instruct for OLMo 3's base and
   * other checkpoints, and Olmo Hybrid 7B Instruct DPO for Olmo Hybrid's. */
  labelsFrom?: ModelId;
  layers: number;
  mlp: number;
  heads: number;
  /** Actual total heads when layers vary in head count (Qwen3.5 DeltaNet vs full attention); defaults to layers * heads. */
  totalHeads?: number;
  /** For sparse MoE layers: routed expert count and neurons per routed expert (any neurons past experts * expertWidth belong to the shared expert). */
  experts?: number;
  expertWidth?: number;
  /** OV neurons to a layer, where attention is gated (Qwen3.5, Olmicro, Olmo Hybrid's DeltaNet layers; findings
   * §31): its heads' output channels as units. Where layers differ in width, the widest layer's (the grid poles are
   * numbered on), and `attnLayers` each layer's own (Olmicro's global layers have half its DeltaNet layers'; Olmo
   * Hybrid's softmax layers, ungated, have none). */
  attn?: number;
  attnLayers?: number[];
  /** QK neurons (findings §34): a Gated DeltaNet's key heads' channels, each a slot of its memory, in its DeltaNet
   * layers only. The widest layer's count (the grid poles are numbered on), and each layer's own, 0 at a full attention
   * layer. Set only once the model's build has them. */
  query?: number;
  queryLayers?: number[];
  /** QK neurons to a key head (a QK head's channels: 128 in Qwen3.5 and Olmicro, 96 in Olmo Hybrid), which counts a
   * DeltaNet layer's QK heads. */
  queryWidth?: number;
  /** K and Q neurons (synthetic, on trial): a softmax attention layer's keys and queries in an ICA basis fitted per
   * key-value head and per query head, so the logit splits exactly into Q neuron × K neuron pairs through a matrix M
   * (neuron-lens kq_neurons). Each kind's widest layer's count (the grid poles are numbered on) and each layer's own,
   * 0 where a layer has none (a DeltaNet layer, or a layer with RoPE). `kqWidth` is a head's channels. Set only once
   * the model's build has them. */
  kn?: number;
  knLayers?: number[];
  qn?: number;
  qnLayers?: number[];
  kqWidth?: number;
  /** Poles per neuron: two for a gated MLP (SwiGLU, GEGLU), one for an ungated MLP (Pythia's GELU). */
  poles: 1 | 2;
  bands: BandInfo[];
  /** Every sixth layer of Gemma 4 attends globally; the others within a window. */
  globalLayers: number[];
  media: Modality[];
  examples: string[];
  /** Where each level opens: its starting layer (tokens have none). */
  start: { neurons: number; heads: number; attn: number; query: number; experts: number; tokens: number; kn: number; qn: number };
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

export const MODELS: Record<ModelId, ModelInfo> = {
  "qwen3-8b": {
    id: "qwen3-8b",
    name: "Qwen3-8B",
    family: "Qwen3", size: "8B", base: false, hub: "Qwen/Qwen3-8B", labelled: true,
    layers: 36,
    mlp: 12288,
    heads: 32,
    poles: 2,
    bands: bandsOf("qwen3-8b"),
    globalLayers: [],
    media: [],
    examples: ["owl", "Bible", "she", "money", "圣经", "L20Q17"],
    start: { neurons: 8, heads: 20, attn: 20, query: 20, experts: 8, tokens: 0, kn: 20, qn: 20 },
    headCard: ["attends", "writes"],
  },
  "gemma-4-12b": {
    id: "gemma-4-12b",
    name: "Gemma 4 12B",
    family: "Gemma 4", size: "12B", base: true, hub: "google/gemma-4-12B", labelled: true,
    layers: 48,
    mlp: 15360,
    heads: 16,
    poles: 2,
    bands: bandsOf("gemma-4-12b"),
    globalLayers: [5, 11, 17, 23, 29, 35, 41, 47],
    media: ["image", "audio"],
    examples: ["panda", "mosque", "Arabic", "rain", "熊猫", "L28Q6"],
    start: { neurons: 23, heads: 28, attn: 28, query: 28, experts: 23, tokens: 0, kn: 28, qn: 28 },
    headCard: ["fires", "attends"],
  },
};

/** A model's profile in ladder.json (bands.py). */
interface Ladder { name: string; hub: string; family: ModelInfo["family"]; size: string; base: boolean; stage?: string; labelled: boolean; layers: number; mlp: number; heads: number; totalHeads?: number; attn?: number; attnLayers?: number[]; query?: number; queryLayers?: number[]; queryWidth?: number; kn?: number; knLayers?: number[]; qn?: number; qnLayers?: number[]; kqWidth?: number; experts?: number; expertWidth?: number; self: number; poles?: 1 | 2; global?: number[]; media?: Modality[] }

function fromLadder(id: ModelId, m: Ladder): ModelInfo {
  const at = (share: number) => Math.round(share * (m.layers - 1));
  // QK neurons open at the DeltaNet layer nearest the heads' start (a full attention layer has none).
  const memory = (layer: number, layers = m.queryLayers) => {
    for (let d = 0; layers && d < m.layers; d += 1) for (const l of [layer - d, layer + d]) if (layers[l]) return l;
    return layer;
  };
  return {
    id, name: m.name, family: m.family, size: m.size, base: m.base, ...(m.stage ? { stage: m.stage } : {}), hub: m.hub, labelled: m.labelled,
    layers: m.layers, mlp: m.mlp, heads: m.heads, ...(m.totalHeads ? { totalHeads: m.totalHeads } : {}), ...(m.attn ? { attn: m.attn } : {}), ...(m.attnLayers ? { attnLayers: m.attnLayers } : {}),
    ...(m.query && m.queryLayers ? { query: m.query, queryLayers: m.queryLayers, ...(m.queryWidth ? { queryWidth: m.queryWidth } : {}) } : {}),
    ...(m.kn && m.knLayers && m.qn && m.qnLayers && m.kqWidth ? { kn: m.kn, knLayers: m.knLayers, qn: m.qn, qnLayers: m.qnLayers, kqWidth: m.kqWidth } : {}),
    ...(m.experts && m.expertWidth ? { experts: m.experts, expertWidth: m.expertWidth } : {}), poles: m.poles ?? 2, bands: bandsOf(id),
    globalLayers: m.global ?? [], media: m.media ?? [], examples: [],
    start: { neurons: at(8 / 35), heads: at(20 / 35), attn: at(20 / 35), query: memory(at(20 / 35)), experts: at(8 / 35), tokens: 0,
      kn: memory(at(20 / 35), m.knLayers), qn: memory(at(20 / 35), m.qnLayers) },
    headCard: m.family === "Gemma 4" ? ["fires", "attends"] : ["attends", "writes"],
  };
}
for (const [id, m] of Object.entries(ladder as Record<string, Ladder>)) MODELS[id] ??= fromLadder(id, m);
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
/** Total heads across all layers (equals layers * heads unless head count varies by layer). */
export const totalHeads = (model: ModelInfo) => model.totalHeads ?? model.layers * model.heads;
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

/** A layer's OV neurons, and the model's in all. */
export const attnAt = (model: ModelInfo, layer: number) => model.attnLayers?.[layer] ?? model.attn ?? 0;
export const attnTotal = (model: ModelInfo) => model.attnLayers?.reduce((sum, n) => sum + n, 0) ?? model.layers * (model.attn ?? 0);
/** A layer's QK neurons (none at a full attention layer, or in a model without them), and the model's in all. */
export const queryAt = (model: ModelInfo, layer: number) => model.queryLayers?.[layer] ?? 0;
export const queryTotal = (model: ModelInfo) => model.queryLayers?.reduce((sum, n) => sum + n, 0) ?? 0;
/** Whether a layer is a Gated DeltaNet's (it has a memory, and so QK neurons), not softmax attention. Its heads are V
 * heads (value heads: each owns its v, β, decay, gate and o) and its key heads QK heads; a softmax layer's heads are
 * Q heads (query heads). */
export const deltaNetAt = (model: ModelInfo, layer: number) => queryAt(model, layer) > 0;
/** A head's letter in its ID and address: V in a DeltaNet layer, Q in a softmax layer. */
export const headLetter = (model: ModelInfo, layer: number) => (deltaNetAt(model, layer) ? "V" : "Q");
/** A softmax layer's K neurons and Q neurons (none elsewhere), and its key-value heads and query heads as they hold them. */
export const knAt = (model: ModelInfo, layer: number) => model.knLayers?.[layer] ?? 0;
export const qnAt = (model: ModelInfo, layer: number) => model.qnLayers?.[layer] ?? 0;
export const kvHeadsAt = (model: ModelInfo, layer: number) => (model.kqWidth ? Math.floor(knAt(model, layer) / model.kqWidth) : 0);
/** A DeltaNet layer's key heads (QK heads), each holding `queryWidth` QK neurons; none elsewhere. */
export const keyHeadsAt = (model: ModelInfo, layer: number) => (model.queryWidth ? Math.floor(queryAt(model, layer) / model.queryWidth) : 0);

export const isModelId = (value: string | null): value is ModelId => value !== null && MODEL_ORDER.includes(value);

export const bandOf = (model: ModelInfo, layer: number): BandInfo => model.bands.find((band) => layer <= band.last) ?? model.bands[model.bands.length - 1];
export const bandRange = (band: BandInfo) => (band.first === band.last ? `L${band.first}` : `L${band.first}–${band.last}`);

/** A layer's share of the deep end of the ramp, 0–100. */
export const depthShare = (model: ModelInfo, layer: number) => Math.round(100 - (layer / (model.layers - 1)) * 100);
/** Layer colour on the violet → cyan depth ramp: the site's one accent. */
export const depthColor = (model: ModelInfo, layer: number) => `color-mix(in oklch, var(--deep) ${depthShare(model, layer)}%, var(--late))`;
/** The same depth on Logprob's second ramp, brass to pale gold: the colour of a second kind of unit, the synthetic K
 * and Q neurons (a thing's tint comes from one ramp, never mixed across the two). */
export const depthColor2 = (model: ModelInfo, layer: number) => `color-mix(in oklch, var(--deep2) ${depthShare(model, layer)}%, var(--late2))`;

export const MODALITY_NAMES: Record<Modality, { noun: string; plural: string; title: string }> = {
  image: { noun: "image", plural: "images", title: "In images" },
  audio: { noun: "sound", plural: "sounds", title: "In sound" },
};
