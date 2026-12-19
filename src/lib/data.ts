// The catalog the explorer reads, prebuilt by scripts/neurons/build-neuron-catalog.py from the
// neuron-lens catalogs. The dev server serves the local copy (catalog/<model>) at /data/<model>; the
// site reads each model's build from R2 at the data origin: the build catalog.json names is a manifest,
// <model>/<build>.json, from each of its files' paths to the object holding it, o/<hash of its contents>
// (scripts/catalog/upload.sh writes both). Neither ever changes, so a page reads one build throughout,
// a new one starts with the deploy that names it, and a file that a new build shares with an old one is
// the same object, sent once. A base model whose post-trained model
// is labelled (models.ts labelsFrom) shows that model's labels, ratings, easiest and search over its own
// evidence: the loaders below merge the two builds, so nothing above them knows.

import type { ContextLine } from "@stdlogits/ledger";
import catalog from "./catalog.json";
import { MODELS, attnAt, deltaNetAt, headLetter, keyHeadsAt, lineageFile, queryAt, type ModelId, type ModelInfo, type Modality } from "./models";

/** Where a model's catalog files are. `VITE_CATALOG=live npm run dev` reads the live builds on R2 instead of a local copy. */
const local = import.meta.env.DEV && import.meta.env.VITE_CATALOG !== "live";
const { lineage } = catalog as { lineage?: string };
const builds: Record<string, string> = { ...catalog.builds, ...(lineage ? { lineage } : {}) };
const manifests = new Map<string, Promise<Record<string, string>>>();
/** A catalog file's address, for a model's build or the pruned pairs' lineage: on the dev server its path, on R2 the
 * object its build's manifest names for it. */
export async function dataUrl(set: ModelId | "lineage", path: string): Promise<string> {
  if (local) return `/data/${set}/${path}`;
  let manifest = manifests.get(set);
  if (!manifest) {
    manifest = fetch(`${catalog.origin}/${set}/${builds[set]}.json`).then((response) => {
      if (!response.ok) throw new Error(`${set}'s manifest: ${response.status}`);
      return response.json() as Promise<Record<string, string>>;
    });
    manifest.catch(() => manifests.delete(set));  // retried when next asked, rather than failing forever
    manifests.set(set, manifest);
  }
  const object = (await manifest)[path];
  if (!object) throw new Error(`${set}/${path}: not in its build`);
  return `${catalog.origin}/o/${object}`;
}

/** The levels of the catalog: MLP neurons, heads, the OV neurons a gated head holds (findings §31; heads are to them
 * as experts are to MLP neurons), and the tokens, each kept one's embedding and unembedding rows read end to end (§28). */
/** A unit's kind. Experts hold MLP neurons as gated heads hold OV neurons (findings §31): two levels each, under one tab.
 * A Gated DeltaNet's QK neurons (§34) are its key heads' channels, each a slot of its memory, beside its OV neurons under
 * the Attention tab. The kinds keep their 3.x names in the code and the built catalog's records ("neurons" the MLP
 * neurons, "attn" the OV neurons, "query" the QK neurons); the addresses, IDs and the catalog's folders say mlp, ov and qk. */
export type Unit = "neurons" | "heads" | "attn" | "query" | "experts" | "tokens" | "kn" | "qn";
/** The synthetic softmax units (on trial): K neurons, a key-value head's keys in an ICA basis, and Q neurons, a query
 * head's queries in theirs; the logit splits exactly into Q neuron × K neuron pairs through M (neuron-lens kq_neurons). */
export type KQUnit = "kn" | "qn";
export type Trust = "primary" | "trusted" | "weak";
export type NeuronColumn =
  | "read_S" | "read_S_z" | "read_R" | "read_R_z"
  | "write_S" | "write_S_z" | "write_R" | "write_R_z";
export type HeadColumn =
  | "ov_R" | "ov_R_z" | "ov_R_neg" | "ov_R_neg_z" | "ov_S" | "ov_S_z" | "ov_S_neg" | "ov_S_neg_z"
  | "qk_S" | "qk_S_z" | "qk_S_neg" | "qk_S_neg_z" | "qk_self_S" | "qk_self_S_z" | "qk_self_R" | "qk_self_R_z"
  | "beta_S" | "beta_S_z" | "beta_S_neg" | "beta_S_neg_z" | "beta_R" | "beta_R_z" | "beta_R_neg" | "beta_R_neg_z"
  | "decay_S" | "decay_S_z" | "decay_S_neg" | "decay_S_neg_z" | "decay_R" | "decay_R_z" | "decay_R_neg" | "decay_R_neg_z";
/** A sparse layer's gated shared expert row (`mlp.shared_expert_gate`). */
export type SharedColumn =
  | "shared_R" | "shared_R_z" | "shared_R_neg" | "shared_R_neg_z"
  | "shared_S" | "shared_S_z" | "shared_S_neg" | "shared_S_neg_z";
/** What a pole adds beyond what it reads: the write's reads with its gate and up rows removed (findings §6). */
export type OrthColumn = "write_orth_R" | "write_orth_R_z" | "write_orth_S" | "write_orth_S_z";
/** What the stream holds at a unit's firings: entering its sublayer, at the attended token, written by its layer (and by
 * an expert itself, `out`), and the model's next word. */
export type StreamColumn =
  | "before_R" | "before_R_z" | "before_S" | "before_S_z"
  | "src_R" | "src_R_z" | "src_S" | "src_S_z"
  | "mlp_R" | "mlp_R_z" | "mlp_S" | "mlp_S_z"
  | "attn_R" | "attn_R_z" | "attn_S" | "attn_S_z"
  | "out_R" | "out_R_z" | "out_S" | "out_S_z"
  | "pred" | "pred_z";
/** An OV neuron's two inputs (findings §31): its value row (what it carries from where its head looks) and its
 * own gate (what opens it, its head's shared direction taken out); a gated head's shared gate direction adds `_neg`. */
export type GateColumn =
  | "value_S" | "value_S_z" | "value_R" | "value_R_z"
  | "gate_S" | "gate_S_z" | "gate_R" | "gate_R_z" | "gate_S_neg" | "gate_S_neg_z" | "gate_R_neg" | "gate_R_neg_z";
/** A sparse layer's expert: its router row (where the router chooses it) and its mean map, read as a head's OV map is. */
export type ExpertColumn = "router_S" | "router_S_z" | "router_R" | "router_R_z";
/** A QK neuron's reads (findings §34), a side each: its key (`k_`, where its slot is written) and its query (`q_`,
 * where it is read). The catalog names a side's columns as a neuron's are; the loader prefixes them with the side, so
 * each has its own name. */
type QueryBase = "read_S" | "read_R" | "before_R" | "before_S" | "src_R" | "src_S" | "attn_R" | "attn_S" | "write_R" | "write_S" | "pred";
export type QuerySideKey = "k" | "q";
export type QueryColumn = `${QuerySideKey}_${QueryBase}` | `${QuerySideKey}_${QueryBase}_z`;
export type ReadColumn = NeuronColumn | HeadColumn | SharedColumn | OrthColumn | StreamColumn | GateColumn | ExpertColumn | QueryColumn;

/** [token, variants merged into it, flags: 1 another lens names it too, 2 confirmed by measurement]. */
export type LensToken = [string, number, number];
export interface ReadInfo {
  col: ReadColumn;
  trust: Trust;
}
export interface LensRead extends ReadInfo {
  /** Mean top-8 score as a percentile of the layer's poles (of all heads, for heads). */
  pct: number;
  tokens: LensToken[];
}

export interface NeuronLabel { fires: string; fc: number; writes: string; wc: number }
export interface Pole {
  pole: 1 | -1;
  reads: LensRead[];
  /** Variant keys two lens families name. */
  shared: string[];
  /** Variant keys a lens names and the pole's drivers or peaks confirm. */
  measured: string[];
  label: NeuronLabel;
  /** Typical and largest firing, the share of tokens it fires on (overall, then web, Chinese, code, chat), and the share of firings past position 0. */
  act: { top: number; max: number; rate: number; slices: [number, number, number, number]; pos: number };
  peaks: [string, number][];
  /** The tokens that come right after its top firings, and how many times. */
  next: [string, number][];
  /** Top firings: the text with the token marked ⟦ ⟧ (an OV neuron's, where it looked marked ⟪ ⟫), then its English and language when translated. */
  contexts: ContextLine[];
  drivers: [string, number][];
  /** An OV neuron: what its top firings looked at (where its value came from most) and how many times, and the
   * share of them that looked at the commonest; absent before its sources ran with them. */
  sources?: [string, number][];
  sourceShare?: number;
  /** Its write with what it reads removed. */
  orth: LensRead[];
  /** The stream at its firings; absent where the model has no `firings` table yet. */
  stream?: LensRead[];
  /** How much its write amplifies what it reads, how much it adds off it, and over how many firings. */
  flow?: [number | null, number | null, number];
  /** The cosine of its write with the gate and up sides of what it reads (an OV neuron's: with its value and gate rows). */
  cos: [number | null, number | null];
  /** An OV neuron: how much of its gate row is its head's shared direction. */
  gateShared?: number | null;
  silent: boolean;
  detector: "token" | "next" | null;
  shape?: { kurtPct: number; skew: number; kind: "predicts" | "suppresses" | null };
  score: number;
  /** Gemma 4: what the pole responds to in images and sound. */
  media?: Partial<Record<Modality, PoleMedia>>;
}
/** Optimised read (findings §16): a patch or 40 ms frame that raises the pole, and its held-out gain over the base activation. */
export interface Optimised { gain: number | null; lens: number | null; base: number | null; png?: string; wave?: string }
export interface PoleMedia {
  /** The label whose documents it fires on most, its z over all documents, and its held-out AUROC. */
  label: string;
  z: number | null;
  auroc: number | null;
  /** Past the shuffled-label null and in the top 5 of both halves of the documents. */
  reliable: boolean;
  labels: string[];
  /** Top documents: [document, mean activation]. */
  top: [number, number][];
  /** The media R-lens read of its write: what it makes the model say in image or audio contexts. */
  write: LensToken[];
  writeZ: LensToken[];
  /** The label's rank on the text side (findings §17): its words fire it, the text S-lens reads it, the text R-lens writes it. */
  ranks: [number | null, number | null, number | null] | null;
  opt?: Optimised;
}
export interface NeuronDetail { n: number; poles: [Pole] | [Pole, Pole]; sharedGate?: LensRead[] }
/** An OV neuron: channel `c` of head `h`, n = h · width + c, read as a neuron is. */
/** An OV neuron's labels: a neuron's, and (once the labeller writes one) what it attends to. */
export interface AttnLabel extends NeuronLabel { attends?: string; ac?: number }
export interface AttnDetail extends NeuronDetail { h: number; c: number; poles: [Pole & { label: AttnLabel }] | [Pole & { label: AttnLabel }, Pole & { label: AttnLabel }] }

/** A QK neuron's side: its key (where the slot is written: its write strength's firings) or its query (where it is read:
 * the read's size). */
export interface QuerySide {
  reads: LensRead[];
  shared: string[];
  /** The convolution's tap it reads most (0 its own token, 1 the one before, …), and that tap's share of its row. */
  lag: number;
  tap: number | null;
  act: Pole["act"];
  /** Its mean gate at its top firings (a key's write strength β, a query's output gate). */
  gate: number | null;
  peaks: [string, number][];
  next: [string, number][];
  /** Top firings. A query's mark its read's top writer ⟪ ⟫ (the position that wrote the slot most) and where it read ⟦ ⟧. */
  contexts: ContextLine[];
  drivers: [string, number][];
  silent: boolean;
  detector: "token" | "next" | null;
  /** A key that reads a step or two back: the tokens its summed drivers name, the token it holds. */
  holds?: LensToken[];
  /** A query: each context's top writer, how many tokens back and its exact share of the read (signed). */
  src?: ([number, number] | null)[];
  /** A query: the tokens that wrote what its top firings read, and how many times. */
  sources?: [string, number][];
  stream?: LensRead[];
}
export interface QueryLabel { key: string; kc: number; query: string; qc: number; writes: string; wc: number }

/** A K or Q neuron's pole. Its match at each shown context is the other side of its strongest pairing there: for a Q
 * neuron the earlier key it drew on most, for a K neuron the later query that drew on it most ([how far, its share of
 * that query's work through the pair]); `partners` are the other kind's poles it pairs with through M, by |M|, and
 * `via` the other kind's neurons its matches ran through, by share of its matches. */
export interface KQPole {
  pole: 1 | -1;
  reads: LensRead[];
  stream?: LensRead[];
  act: Pole["act"];
  peaks: [string, number][];
  next: [string, number][];
  /** Exact token drivers (`k_neurons/drivers`, `q_neurons/drivers`), when built. */
  drivers?: [string, number][];
  contexts: Pole["contexts"];
  /** Per shown firing: [distance, share] for a Q neuron, or [distance, share, queryHead] for a K neuron. */
  match: ([number, number] | [number, number, number] | null)[];
  matchTokens: [string, number][];
  self: number | null;
  partners: [number, number, number][];
  /** The other kind's poles its top firings' matches ran through: [neuron, pole, share]. */
  via: [number, number, number][];
  silent: boolean;
  score: number;
  detector: "token" | "next" | null;
}
/** A K neuron (channel `c` of key-value head `h`) or a Q neuron (channel `c` of query head `h`, reading key-value head
 * `g`): how stable its direction is across halves of the corpus, how heavy-tailed, and a K neuron's pull from the
 * average query (β, through its pairs). */
export interface KQDetail { n: number; h: number; c: number; g?: number; live: boolean; stability: number; kurtosis: number; beta?: number; poles: [KQPole, KQPole] }
export interface KQLayerMeta { layer: number; band?: string; missing?: boolean; heads?: number; width?: number; reads?: ReadInfo[]; stream?: ReadInfo[] | null; stats?: LayerMeta["stats"] }
export interface QueryPole {
  pole: 1 | -1;
  k: QuerySide;
  q: QuerySide;
  /** The cosine of its key row with its query row. */
  cos: number | null;
  label: QueryLabel;
  silent: boolean;
  score: number;
}
/** A QK neuron: channel `c` of key head `h`, n = h · width + c; a pole each sign, each with a key and a query. */
export interface QueryDetail { n: number; h: number; c: number; poles: [QueryPole, QueryPole] }

export interface HeadLabel { fires: string; fc: number; attends: string; ac: number; writes: string; wc: number }
export interface HeadDetail {
  h: number;
  kv: number;
  label: HeadLabel;
  /** Attention to position 0, the previous token and itself; induction and duplicate-token scores on repeated text. */
  pattern: [number, number, number, number, number];
  roles: number;
  act: { top: number; max: number; rate: number; slices: [number, number, number, number] };
  /** Copying scores of its OV map; its QK diagonal's median with the query through the S-lens and (from L1) the R-lens; how well QK·S ranks what it attends to in real text, and what OV·R copies. */
  copy: { ovR: number | null; ovS: number | null; selfS: number | null; selfR: number | null; qkOv: number | null; qkCtx: number | null };
  reads: LensRead[];
  /** What the stream holds at its top firings (before, at the attended token, full attention layer write, next prediction); absent without `heads/firings.parquet`. */
  stream?: LensRead[];
  /** How many top firings `stream` averages over. */
  firings?: number;
  /** What its firings write in context (the R-lens read of its actual output, layer-contrastive). */
  outRz: LensToken[];
  /** As the query: tokens that make its output largest. */
  drivers: [string, number][];
  /** As the key: tokens it attends to most. */
  keys: [string, number][];
  peaks: [string, number][];
  sources: [string, number][];
  /** Top firings: the text with the token marked ⟦ ⟧ and the attended token ⟪ ⟫, then its English and language when translated. */
  contexts: ContextLine[];
  /** Share of top firings on one query token, and on one attended token. */
  modes: [number, number];
  score: number;
  /** Gemma 4: the head in image and audio contexts (findings §18). */
  media?: Record<Modality, HeadMedia>;
  /** A DeltaNet head: the QK neurons its reads of its memory go through most, [neuron, pole, share], by size. */
  memory?: [number, 1 | -1, number][];
}
/** Reading the media against an even spread; attention within it and to its neighbours; zeroing it, the z of what it costs the right label; the right class's mean percentile in its output, and that score's q. */
export interface HeadMedia { read: number | null; within: number | null; nbr: number | null; content: number | null; write: number | null; writeQ: number | null }

/** [layer, neuron, title of the + pole, title of the − pole, score, flags, each title's confidence 0–100]. */
export type IndexRow = [number, number, string, string, number, number, number, number];
export const FLAG_DETECTOR = 1;
export const FLAG_PREDICTS = 2;
export const FLAG_SUPPRESSES = 4;
/** The + (or −) title is the pole's writes label rather than its fires label. */
export const FLAG_PLUS_WRITES = 8;
export const FLAG_MINUS_WRITES = 16;
/** A pole with a reliable image or sound label, or one that holds a concept across text and media. */
export const FLAG_IMAGE = 32;
export const FLAG_AUDIO = 64;
export const FLAG_CROSSMODAL = 128;

/** [layer, head, kv head, fires, attends, writes, their confidences 0–100, roles, score, pattern]. */
export type HeadRow = [number, number, number, string, string, string, number, number, number, number, number, HeadDetail["pattern"]];

export interface LayerMeta {
  layer: number;
  band: string;
  missing?: boolean;
  global?: boolean;
  count?: number;
  /** Shares of its poles, and `conf` the labeller's mean confidence in their title labels. */
  stats?: { silent: number; detector: number; conf: number; image?: number; audio?: number };
  /** The reads every neuron of the layer lists, in order. */
  reads?: ReadInfo[];
  orth?: ReadInfo[];
  stream?: ReadInfo[];
  /** A sparse layer's gated shared expert reads (`experts/shared.parquet`), decoded on shared-expert neurons. */
  shared?: { header: ReadInfo[]; reads: RawRead[] };
}

/** A layer's OV neurons: its heads, each this many channels wide, and the reads every one lists. */
export interface AttnLayerMeta { layer: number; band?: string; missing?: boolean; heads?: number; width?: number; reads?: ReadInfo[]; stream?: ReadInfo[]; stats?: LayerMeta["stats"] }
/** A DeltaNet layer's QK neurons: its key heads, each this many channels wide, the reads each side lists (the same
 * header for both), and each side's stream reads. A full attention layer has none (`missing`). */
export interface QueryLayerMeta { layer: number; band?: string; missing?: boolean; heads?: number; width?: number; reads?: ReadInfo[]; stream?: Record<QuerySideKey, ReadInfo[]> | null; stats?: LayerMeta["stats"] }

export interface CatalogIndex {
  model: string;
  id: ModelId;
  docBlock: number;
  labelled: boolean;
  media: Modality[];
  layers: number;
  neuronsPerLayer: number;
  headsPerLayer: number;
  /** First neuron index of the shared expert in each layer, where one has a gate. */
  sharedStart?: number;
  /** Bytes in a pole's record of a graph.bin file, and in a head's. */
  wire: number;
  /** 2 where a layer's pole records outgrew one R2 object and are split by sign: graph.bin the + poles, graph-1.bin the
   * − poles (the builder's GRAPH_CAP). */
  graphParts?: number;
  headWire: number;
  /** Connections each record keeps per relation. */
  connections: number;
  layerMeta: LayerMeta[];
  /** The easiest neurons to read: the ones the labeller was surest of. */
  neurons: IndexRow[];
  /** A gated-attention model's OV neurons: as many to a layer as its widest attention layer has, their records'
   * width, and each layer's shape and reads. */
  attn?: { perLayer: number; wire: number; layerMeta: AttnLayerMeta[] };
  /** A Gated DeltaNet's QK neurons: as many to a layer as its widest DeltaNet layer has, their records' width (whose
   * presence also says pole, head and OV neuron records end with their links to them), whether the labeller has
   * read them, and each layer's shape and reads. */
  query?: { perLayer: number; wire: number; labelled: boolean; layerMeta: QueryLayerMeta[] };
  /** K and Q neurons (synthetic, on trial): as QK neurons are listed, a kind each. */
  kn?: { perLayer: number; wire: number; layerMeta: KQLayerMeta[] };
  qn?: { perLayer: number; wire: number; layerMeta: KQLayerMeta[] };
  /** A sparse model's experts: how many to a layer, how many neurons each holds, the bytes in an expert's record of
   * `experts/graph.bin` (whose presence also says neuron, head and OV neuron records end with their links to
   * experts), and whether the labeller has read them. */
  experts?: { perLayer: number; width: number; wire: number; labelled: boolean };
  /** The tokens read end to end: how many are kept, and how many ids to a block file. */
  tokens?: { kept: number; block: number };
  /** Whose labels these are, when not the model's own (set here, not by the builder). */
  labelsFrom?: ModelId;
}

/** The word index as stored (search/words.json; write_search in the builder): every word as stem() keys it,
 * sorted as its postings are laid out and front-coded, a line each; how many units each has; how each shows, a
 * line each (shown_as); and the word each postings pack (search/p<NN>.bin) starts at. */
interface WordFile { forms: string; counts: number[]; shown: string; packs: number[] }
/** A model's word index: each word, how many units it has, how it shows, and where its postings start (its
 * pack, and its byte offset there). */
export interface Words { source: ModelId; forms: string[]; counts: number[]; shown: string[]; pack: Uint16Array; offset: Float64Array }
/** A posting, a uint32: the unit's id (a neuron's pole as in graph.bin, a head's layer × heads + head, an OV
 * neuron's pole as attnPoleId numbers it, an expert's layer × experts + expert, a QK neuron's pole as queryPoleId
 * does), whether the word is in its title, the word's weight for it, and what it is: `head` alone a head, `unit` alone
 * an OV neuron's pole, both an expert, `query` alone a QK neuron's pole, none a neuron's pole. A word's
 * postings come best first. */
export const POSTING = { id: (1 << 22) - 1, head: 1 << 22, said: 1 << 23, weightShift: 24, weightMask: 15, unit: 1 << 28, query: 1 << 29 } as const;
/** Token or quoted term -> [English, romanization, ISO 639-1 language]. */
export type Terms = Record<string, [string, string, string]>;
/** An image or sound: its collection, labels, caption, link; a translated caption ([English, language]); and,
 * when this site can show it, where scripts/neurons/media.py packed it ([pack, offset, length]). */
export interface MediaDoc { s: string; l: string[]; c: string; u: string; en?: [string, string]; h?: [number, number, number] }
/** Per modality and collection: the name, licence and credit of each one whose images or sounds are shown. */
export type MediaCredits = Record<Modality, Record<string, { name: string; license: string; credit: string }>>;

// ---------- loading

const cache = new Map<string, Promise<unknown>>();

function memo<T>(key: string, make: () => Promise<T>): Promise<T> {
  let pending = cache.get(key) as Promise<T> | undefined;
  if (!pending) {
    pending = make();
    // A failed request can be retried later instead of failing forever.
    pending.catch(() => cache.delete(key));
    cache.set(key, pending);
  }
  return pending;
}

/** A memo for what a visit reads by the thousand (records, details, a layer's rows): it keeps only the `most`
 * recently used, so a long visit doesn't hold every unit it passed. What it lets go is read again if asked for,
 * mostly from the browser's cache (the catalog's files never change). */
function recent(most: number) {
  const kept = new Map<string, Promise<unknown>>();
  const use = <T>(key: string, make: () => Promise<T>): Promise<T> => {
    let pending = kept.get(key) as Promise<T> | undefined;
    if (pending) kept.delete(key);
    else {
      pending = make();
      const made = pending;
      made.catch(() => { if (kept.get(key) === made) kept.delete(key); });
    }
    kept.set(key, pending);
    if (kept.size > most) kept.delete(kept.keys().next().value!);
    return pending;
  };
  return Object.assign(use, { forget: (key: string) => kept.delete(key) });
}
// A record is a few kB parsed; a neuron's detail or a layer's heads tens to hundreds; a layer's rows a few MB.
const records = recent(4000);
const details = recent(48);
const layers = recent(6);
const docs = recent(64);

const fetchJson = async <T>(model: ModelId, name: string) => fetch(await dataUrl(model, name)).then((response) => {
  if (!response.ok) throw new Error(`${name}: ${response.status}`);
  return response.json() as Promise<T>;
});
const load = <T>(model: ModelId, name: string) => memo(`${model}/${name}`, () => fetchJson<T>(model, name));

const pad = (value: number, width = 2) => String(value).padStart(width, "0");

type RawToken = number | [number, number, number];
type RawRead = [number, RawToken[]];
type RawPairs = [number, number][];
type RawMedia = Omit<PoleMedia, "write" | "writeZ"> & { write: RawToken[]; writeZ: RawToken[] };
type RawPole = Omit<Pole, "reads" | "orth" | "stream" | "drivers" | "media"> & { reads: RawRead[]; orth: RawRead[]; stream?: RawRead[]; drivers: RawPairs; media?: Partial<Record<Modality, RawMedia>> };
type RawHead = Omit<HeadDetail, "reads" | "stream" | "drivers" | "keys" | "outRz"> & { reads: RawRead[]; stream?: RawRead[]; drivers: RawPairs; keys: RawPairs; outRz: RawToken[] };

// Details name tokens by id; vocab.json decodes every id once.
const loadVocab = (model: ModelId) => load<string[]>(model, "vocab.json");
const tokensOf = (raw: RawToken[], vocab: string[]): LensToken[] =>
  raw.map((t) => (typeof t === "number" ? [vocab[t] ?? "", 1, 0] : [vocab[t[0]] ?? "", t[1], t[2]]));
const readsOf = (header: ReadInfo[], raw: RawRead[], vocab: string[]): LensRead[] =>
  header.map((info, i) => ({ ...info, pct: raw[i]?.[0] ?? 0, tokens: tokensOf(raw[i]?.[1] ?? [], vocab) }));
const pairsOf = (raw: RawPairs, vocab: string[]): [string, number][] => raw.map(([t, value]) => [vocab[t] ?? "", value]);
function mediaOf(raw: RawPole["media"], vocab: string[]): Pole["media"] {
  if (!raw) return undefined;
  const out: Partial<Record<Modality, PoleMedia>> = {};
  for (const [modality, m] of Object.entries(raw) as [Modality, RawMedia][]) out[modality] = { ...m, write: tokensOf(m.write, vocab), writeZ: tokensOf(m.writeZ, vocab) };
  return out;
}

/** Whose labels a model shows, when not its own. */
const lender = (model: ModelId) => MODELS[model]?.labelsFrom ?? null;
/** Where what follows the labels is read from: the lender's build, or the model's own. */
const labelled = (model: ModelId) => lender(model) ?? model;

const ownIndex = (model: ModelId) => load<CatalogIndex>(model, "index.json");
/** The model's index; a borrower's with the lender's easiest and its layers' label confidence. */
export const loadIndex = (model: ModelId): Promise<CatalogIndex> => {
  const from = lender(model);
  if (!from) return ownIndex(model);
  return memo(`${model}/index+`, async () => {
    const [own, lent] = await Promise.all([ownIndex(model), ownIndex(from)]);
    return {
      ...own, labelled: true, labelsFrom: from, neurons: lent.neurons,
      layerMeta: own.layerMeta.map((meta, layer) => {
        const theirs = lent.layerMeta[layer];
        return { ...meta, count: theirs?.count ?? meta.count, ...(meta.stats && theirs?.stats ? { stats: { ...meta.stats, conf: theirs.stats.conf } } : {}) };
      }),
    };
  });
};
/** A borrower's terms are its lender's: they translate the labels as well as the tokens (one tokenizer). */
export const loadTerms = (model: ModelId) => load<Terms>(labelled(model), "terms.json");
type RawRow = [number, string, string, number, number, number, number];
const ownRows = (model: ModelId, layer: number) => fetchJson<{ layer: number; neurons: RawRow[] }>(model, `mlp/L${pad(layer)}/index.json`);
const WRITES_FLAGS = 8 | 16; // FLAG_PLUS_WRITES | FLAG_MINUS_WRITES: which label is each pole's title
/** Every neuron of a layer: [neuron, title +, title −, score, flags, confidence +, confidence −]; a borrower's
 * with the lender's titles, score and confidences, and its own flags but for which label each title is. */
export const loadLayerIndex = (model: ModelId, layer: number) => layers(`${model}/rows:${layer}`, async () => {
  const from = lender(model);
  const [own, lent] = await Promise.all([ownRows(model, layer), from ? ownRows(from, layer) : null]);
  const theirs = new Map(lent?.neurons.map((row) => [row[0], row]));
  return own.neurons.map((row): IndexRow => {
    const t = theirs.get(row[0]);
    return t ? [layer, row[0], t[1], t[2], t[3], (row[4] & ~WRITES_FLAGS) | (t[4] & WRITES_FLAGS), t[5], t[6]] : [layer, ...row];
  });
});
/** Every OV neuron of a layer, as a layer's neurons are listed: [neuron, title +, title −, …]. */
export const loadAttnRows = (model: ModelId, layer: number) => layers(`${model}/attn-rows:${layer}`, async () =>
  (await fetchJson<{ layer: number; neurons: RawRow[] }>(model, `ov/L${pad(layer)}/index.json`)).neurons.map((row): IndexRow => [layer, ...row]));
/** Per layer, a base64 string of one byte per neuron: its readability, 0–255 (a borrower's are its lender's). */
export const loadScores = (model: ModelId) => memo(`${model}/scores`, async () => (await load<{ layers: string[] }>(labelled(model), "scores.json")).layers.map(decodeScores));
/** A gated model's OV neurons' legibility, as `loadScores` gives the neurons': a byte each, per layer (none
 * where a layer has no OV neurons), and the score the bytes are scaled to. Its own, as its titles are. */
export interface AttnScores { top: number; layers: Uint8Array[] }
export const loadAttnScores = (model: ModelId) => memo(`${model}/attn-scores`, async (): Promise<AttnScores> => {
  const { top, layers } = await load<{ top: number; layers: string[] }>(model, "ov/scores.json");
  return { top, layers: layers.map(decodeScores) };
});
/** Every QK neuron of a DeltaNet layer, as a layer's neurons are listed: [neuron, title +, title −, …]; an
 * unlabelled title is what its key holds → where its query reads. */
export const loadQueryRows = (model: ModelId, layer: number) => layers(`${model}/query-rows:${layer}`, async () =>
  (await fetchJson<{ layer: number; neurons: RawRow[] }>(model, `qk/L${pad(layer)}/index.json`)).neurons.map((row): IndexRow => [layer, ...row]));
/** A DeltaNet's QK neurons' shade, as `loadAttnScores` gives the OV neurons': labelled, how sure the labeller
 * was (`by: "labels"`); before that, how often both sides fire (`by: "rate"`). */
export interface QueryScores extends AttnScores { by: "labels" | "rate" }
export const loadQueryScores = (model: ModelId) => memo(`${model}/query-scores`, async (): Promise<QueryScores> => {
  const { top, by, layers } = await load<{ top: number; by: "labels" | "rate"; layers: string[] }>(model, "qk/scores.json");
  return { top, by, layers: layers.map(decodeScores) };
});
/** K or Q neurons' shades, as QK neurons' (unlabelled: all faint). */
export const loadKQScores = (model: ModelId, kind: "kn" | "qn") => memo(`${model}/${kind}-scores`, async (): Promise<QueryScores> => {
  const { top, by, layers } = await load<{ top: number; by: "labels" | "rate"; layers: string[] }>(model, `${kind === "kn" ? "k" : "q"}/scores.json`);
  return { top, by, layers: layers.map(decodeScores) };
});
const ownHeadRows = (model: ModelId) => load<{ heads: HeadRow[] }>(model, "heads/index.json");
/** Every head's row; a borrower's with the lender's labels, confidences and score, and its own roles and pattern. */
export const loadHeadIndex = (model: ModelId) => memo(`${model}/heads`, async () => {
  const from = lender(model);
  const [own, lent] = await Promise.all([ownHeadRows(model), from ? ownHeadRows(from) : null]);
  if (!lent) return own.heads;
  const theirs = new Map(lent.heads.map((row) => [`${row[0]}:${row[1]}`, row]));
  return own.heads.map((row): HeadRow => {
    const t = theirs.get(`${row[0]}:${row[1]}`);
    return t ? [row[0], row[1], row[2], t[3], t[4], t[5], t[6], t[7], t[8], row[9], t[10], row[11]] : row;
  });
});

/** [layer, expert, what it fires on (unlabelled: its peak tokens), what the router chooses it for, what it writes, those
 * three labels' confidences (0–100), the share of tokens routed to it, its mean routing weight there, the share of
 * tokens where it fires, and how sure the labeller was of it (0 unlabelled)]. */
export type ExpertRow = [number, number, string, string, string, number, number, number, number, number, number, number];
/** An expert row's fields, by name. */
export const EXPERT_ROW = { title: 2, chosenFor: 3, writes: 4, routed: 8, weight: 9, rate: 10, score: 11 } as const;
export interface ExpertLabel { fires: string; fc: number; routed: string; rc: number; writes: string; wc: number }
export interface ExpertDetail {
  e: number;
  label: ExpertLabel;
  /** Its activation is its output's norm: `rate` the share of tokens where it fires (past a quarter of its typical top
   * output), `routed` the share the router sends it, each also over the four corpora; its mean routing weight where
   * routed; its typical top output and its largest. */
  act: { rate: number; slices: [number, number, number, number]; routed: number; routedSlices: [number, number, number, number]; weight: number; top: number | null; max: number | null };
  /** Copying scores of its mean map, as a head's OV map's. */
  copy: { ovR: number | null; ovS: number | null };
  reads: LensRead[];
  /** What the stream holds at its top firings (entering its MLP, its own write, its whole MLP's, the next word). */
  stream?: LensRead[];
  /** How many top firings `stream` averages over. */
  firings?: number;
  /** Tokens where its output is largest, and where the router weighs it most. */
  drivers?: [string, number][];
  routes?: [string, number][];
  peaks: [string, number][];
  /** The tokens that came next at its top firings. */
  next: [string, number][];
  contexts: ContextLine[];
  /** Share of top firings on one token, and before one next token. */
  modes: [number, number];
  score: number;
}
type RawExpert = Omit<ExpertDetail, "reads" | "stream" | "drivers" | "routes"> & { reads: RawRead[]; stream?: RawRead[]; drivers?: RawPairs; routes?: RawPairs };
interface ExpertFile { layer: number; reads: ReadInfo[]; stream?: ReadInfo[]; experts: RawExpert[] }
/** Every expert's row, for the atlas. */
export const loadExpertIndex = (model: ModelId) => memo(`${model}/experts`, async () => (await load<{ experts: ExpertRow[] }>(model, "experts/index.json")).experts);
/** A layer's experts, in one file as its heads are. */
export const loadExpertLayer = (model: ModelId, layer: number) => details(`${model}/experts:${layer}`, async () => {
  const [file, vocab] = await Promise.all([fetchJson<ExpertFile>(model, `experts/L${pad(layer)}.json`), loadVocab(model)]);
  return file.experts.map((expert): ExpertDetail => ({
    ...expert,
    reads: readsOf(file.reads, expert.reads, vocab),
    stream: file.stream && expert.stream ? readsOf(file.stream, expert.stream, vocab) : undefined,
    drivers: expert.drivers ? pairsOf(expert.drivers, vocab) : undefined,
    routes: expert.routes ? pairsOf(expert.routes, vocab) : undefined,
  }));
});

// ---------- the word index: read whole, and each word's postings by range

/** A model's word index (a borrower's is its lender's), with where each word's postings start. */
export const loadWords = (model: ModelId) => memo(`${model}/words`, async (): Promise<Words> => {
  const source = labelled(model);
  const file = await load<WordFile>(source, "search/words.json");
  const lines = file.forms.split("\n");
  const forms = new Array<string>(lines.length);
  let before = "";
  lines.forEach((line, k) => { before = forms[k] = before.slice(0, line.charCodeAt(0) - 48) + line.slice(1); });
  const shown = file.shown.split("\n").map((line, k) => {
    if (!line) return forms[k];
    if (line[0] === "~") return line.slice(1);
    const whole = forms[k] + line.slice(1);
    return line[0] === "!" ? whole.toUpperCase() : line[0] === "^" ? whole.charAt(0).toUpperCase() + whole.slice(1) : whole;
  });
  const pack = new Uint16Array(forms.length);
  const offset = new Float64Array(forms.length);
  for (let p = 0; p < file.packs.length; p += 1) {
    let at = 0;
    for (let k = file.packs[p]; k < (file.packs[p + 1] ?? forms.length); k += 1) { pack[k] = p; offset[k] = at; at += 4 * file.counts[k]; }
  }
  return { source, forms, counts: file.counts, shown, pack, offset };
});
const read = new Map<string, { n: number; postings: Promise<Uint32Array> }>();
/** The first `n` postings of each of these words, best first. Each word is read once at the most asked of
 * it, and words close together in a pack share a range. */
export async function loadPostings(words: Words, wanted: Map<number, number>): Promise<Map<number, Uint32Array>> {
  const out = new Map<number, Uint32Array>();
  const fresh: { form: number; n: number }[] = [];
  for (const [form, asked] of wanted) {
    const n = Math.min(asked, words.counts[form]);
    const held = read.get(`${words.source}:${form}`);
    if (!held || held.n < n) fresh.push({ form, n });
  }
  fresh.sort((a, b) => words.pack[a.form] - words.pack[b.form] || words.offset[a.form] - words.offset[b.form]);
  const GAP = 4096, MOST = 256 * 1024;
  for (let i = 0; i < fresh.length;) {
    const first = fresh[i];
    let j = i + 1;
    let end = words.offset[first.form] + 4 * first.n;
    while (j < fresh.length && words.pack[fresh[j].form] === words.pack[first.form] && words.offset[fresh[j].form] - end <= GAP
      && words.offset[fresh[j].form] + 4 * fresh[j].n - words.offset[first.form] <= MOST) {
      end = Math.max(end, words.offset[fresh[j].form] + 4 * fresh[j].n);
      j += 1;
    }
    const start = words.offset[first.form];
    const bytes = dataUrl(words.source, `search/p${pad(words.pack[first.form])}.bin`).then((url) => range(url, start, end - start));
    for (const { form, n } of fresh.slice(i, j)) {
      const postings = bytes.then((buffer) => new Uint32Array(buffer, words.offset[form] - start, n));
      const key = `${words.source}:${form}`;
      read.set(key, { n, postings });
      postings.catch(() => { if (read.get(key)?.postings === postings) read.delete(key); });
    }
    i = j;
  }
  await Promise.all([...wanted.keys()].map(async (form) => out.set(form, (await read.get(`${words.source}:${form}`)!.postings).subarray(0, Math.min(wanted.get(form)!, words.counts[form])))));
  return out;
}

// ---------- ranges: every unit's record is read out of a larger file

// At most MAX_RANGES at once. A read asked for ahead of need (`later`, named by its memo key: the graph's
// walk fetching what it will probably want next) takes a slot only while RESERVE stay free for reads needed
// now and nothing needed now is waiting, and moves up the moment something needs it (`promote`), so looking
// ahead never holds up a read that matters now.
const MAX_RANGES = 16;
const RESERVE = 4;
let active = 0;
const waiting: (() => void)[] = [];
const later = new Map<string, { go: () => void; stop: (reason: Error) => void }>();
/** Reads asked for ahead that haven't started: one needed before it is parked in `later` is read as needed now. */
const ahead = new Set<string>();

function promote(key: string) {
  if (!ahead.delete(key)) return;
  const read = later.get(key);
  if (!read) return;
  later.delete(key);
  if (active < MAX_RANGES) { active += 1; read.go(); }
  else waiting.push(read.go);
}

/** Let go of every read asked for ahead that hasn't started: the walk that wanted them has moved on. Each is
 * forgotten and fails, so a later ask reads it afresh; a walk still going asks again for what it still wants. */
export function dropAhead() {
  for (const [key, read] of later) {
    ahead.delete(key);
    records.forget(key);
    read.stop(new Error("No longer wanted"));
  }
  later.clear();
}

async function range(url: string, offset: number, length: number, key?: string): Promise<ArrayBuffer> {
  // Asked for ahead, unless something needed it before it got here.
  const early = key !== undefined && ahead.has(key);
  const room = early ? MAX_RANGES - RESERVE : MAX_RANGES;
  if (active >= room || (early && waiting.length)) await new Promise<void>((go, stop) => (early ? later.set(key, { go, stop }) : waiting.push(go)));
  else active += 1;
  if (key !== undefined) ahead.delete(key);
  try {
    // A server that ignores the range sends the whole file: kept (as media packs are), so the next record is cut from it.
    const whole = wholePacks.get(url);
    if (whole) return (await whole).slice(offset, offset + length);
    const response = await fetch(url, { headers: { Range: `bytes=${offset}-${offset + length - 1}` } });
    if (!response.ok) throw new Error(`${url}: ${response.status}`);
    if (response.status === 206) return await response.arrayBuffer();
    return (await wholePack(url, response)).slice(offset, offset + length);
  } finally {
    // Hand the slot straight on: to a read needed now, else to one asked for ahead while the reserve holds.
    const now = waiting.shift();
    const first = now ? undefined : later.entries().next().value;
    if (now) now();
    else if (first && active <= MAX_RANGES - RESERVE) { later.delete(first[0]); first[1].go(); }
    else active -= 1;
  }
}

// ---------- lineage: a pruned model's units traced to their parents, and back (scripts/neurons/lineage.py)

/** How a neuron's counterpart across a pruning is known (neuron-lens findings §20): `identified` when the weights' match
 * is also what the two neurons' activations or writes pick, `supported` when it is among their next few, `provisional`
 * on the weights alone; `near-silent` for a near-silent neuron, which matches the other model's near-silent neurons as a
 * class but not one by one; `cut` for a parent's neuron the pruned model didn't keep. */
export type LineageStatus = "identified" | "supported" | "provisional" | "near-silent" | "cut";
/** In a pruned model a neuron's parent, in its parent its child: the other model's neuron, null where no one neuron is traced. */
export interface Lineage { neuron: number | null; status: LineageStatus }
const LINEAGE_STATUS = [null, "identified", "supported", "provisional", "near-silent", "cut"] as const;
const LINEAGE_RECORD = 4;

/** The kinds of unit traced across a pruning, and where each one's record is: an MLP neuron's at layer × mlp + neuron, an
 * OV or QK neuron's past the layers before it, each as wide as the model's shape says. OV and QK
 * neurons keep their indices (heads and channels kept whole and in order), so their records add how sure that is. */
export type LineageKind = "neurons" | "attn" | "query";
const LINEAGE_FILE: Record<LineageKind, string> = { neurons: "", attn: ".ov", query: ".qk" };
const lineageAt = (info: ModelInfo, kind: LineageKind, layer: number, n: number) => {
  if (kind === "neurons") return layer * info.mlp + n;
  let at = n;
  for (let l = 0; l < layer; l += 1) at += kind === "attn" ? attnAt(info, l) : queryAt(info, l);
  return at;
};

/** A unit's counterpart across its model's pruning, or null where the model has none (or the lineage build holds no
 * file for its kind yet): its record, by range. */
export async function loadLineage(model: ModelId, layer: number, n: number, kind: LineageKind = "neurons"): Promise<Lineage | null> {
  const info = MODELS[model];
  if (!(local || "lineage" in builds) || !(info.prunedFrom || info.prunedInto)) return null;
  const url = await dataUrl("lineage", `${lineageFile(model)}${LINEAGE_FILE[kind]}.bin`).catch(() => null);
  if (!url) return null;
  const bytes = new DataView(await range(url, lineageAt(info, kind, layer, n) * LINEAGE_RECORD, LINEAGE_RECORD));
  const other = bytes.getUint16(0, true);
  const status = LINEAGE_STATUS[bytes.getUint8(2)];
  return status ? { neuron: other === 0xffff ? null : other, status } : null;
}

const inflated = (bytes: ArrayBuffer) => new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate"))).text();

// ---------- connections: a fixed-width record per pole (graph.bin, see WIRE in the builder)

export type Relation = "in" | "out" | "inHeads" | "outHeads" | "driven" | "drives" | "heads" | "with" | "drivesHeads"
  | "inAttn" | "outAttn" | "drivenAttn" | "drivesAttn" | "inExperts" | "outExperts" | "drivesExperts"
  | "outQuery" | "drivesQuery" | "drivenQuery"
  /** A K or Q neuron's partners on the other side of the logit (on trial): through M, and in its matches. */
  | "kqPairs" | "kqMatched";
const ALL_RELATIONS: Relation[] = ["in", "out", "inHeads", "outHeads", "driven", "drives", "heads", "with", "drivesHeads", "inAttn", "outAttn", "drivenAttn",
  "drivesAttn", "inExperts", "outExperts", "drivesExperts", "outQuery", "drivesQuery", "drivenQuery", "kqPairs", "kqMatched"];
const POLE_RELATIONS_BASE = ["in", "out", "driven", "drives", "heads", "with", "drivesHeads"] as const;
const POLE_RELATIONS_EXT = [...POLE_RELATIONS_BASE, "inHeads", "outHeads"] as const;
/** Where a model has OV neurons, a pole's record ends with its links to them; where it has experts, after those
 * with its links to experts. */
const POLE_RELATIONS_ATTN = [...POLE_RELATIONS_EXT, "inAttn", "outAttn", "drivenAttn", "drivesAttn"] as const;
const POLE_EXPERT_RELATIONS = ["inExperts", "outExperts", "drivesExperts"] as const;
/** Where a model has QK neurons, a pole's record ends (past its expert links, if any) with the weight edges into their
 * key and query rows and what it drives there in context; a head's with what it drives there; an OV neuron's
 * also with the QK neurons its firings are read through. */
const POLE_QUERY_RELATIONS = ["outQuery", "drivesQuery"] as const;
const HEAD_QUERY_RELATIONS = ["drivesQuery"] as const;
const ATTN_QUERY_RELATIONS = ["drivenQuery", "outQuery", "drivesQuery"] as const;
const RELATIONS = [...POLE_RELATIONS_ATTN, ...POLE_EXPERT_RELATIONS, ...POLE_QUERY_RELATIONS, "drivenQuery"] as const;
const HEAD_RELATIONS_BASE = ["driven", "heads", "qDriven", "qHeads", "kDriven", "kHeads", "drives", "drivesHeads", "with"] as const;
const HEAD_WEIGHT_RELATIONS = ["in", "inHeads", "qIn", "qInHeads", "kIn", "kInHeads", "out", "outHeads"] as const;
const HEAD_ATTN_RELATIONS = ["drivenAttn", "qDrivenAttn", "kDrivenAttn", "drivesAttn"] as const;
const HEAD_EXPERT_RELATIONS = ["inExperts", "qInExperts", "kInExperts", "outExperts", "drivesExperts"] as const;
/** An OV neuron's record (ATTN_WIRE in the builder): its value's links, then its gate's (`g`), then its write's;
 * where the model has experts, after its gate's mix, the experts it drives. */
const ATTN_RELATIONS = ["driven", "heads", "drivenAttn", "gDriven", "gHeads", "gDrivenAttn", "in", "inAttn", "gIn", "gInAttn",
  "out", "outAttn", "drives", "drivesHeads", "drivesAttn", "with"] as const;
const ATTN_EXPERT_RELATIONS = ["drivesExperts"] as const;
/** An expert's record (EXPERT_WIRE): its output's links, then its router's (`r`), then its write's. Nothing lists an
 * expert among what drives a unit in context (its neurons do), so it has no `drives`. */
const EXPERT_RELATIONS = ["driven", "heads", "drivenAttn", "in", "inHeads", "inExperts", "rDriven", "rHeads", "rDrivenAttn", "rIn", "rInHeads", "rInExperts",
  "out", "outHeads", "outExperts", "with"] as const;
/** A QK neuron's record (QUERY_WIRE): its key's links, then its query's (`q`), then the OV neurons its reads
 * feed (through their value: a DeltaNet's value path is its memory's read) and the poles firing with each side. */
const QUERY_RELATIONS = ["driven", "heads", "drivenAttn", "qDriven", "qHeads", "qDrivenAttn", "in", "inAttn", "qIn", "qInAttn",
  "drivesAttn", "with", "qWith"] as const;
/** Links that name the input they reach their unit through, in the id's top bits. */
const THROUGH_RELATIONS = new Set(["drivesHeads", "outHeads", "outAttn", "drivesAttn", "outExperts", "drivesExperts", "outQuery", "drivesQuery"]);
/** The input a link reaches a unit through: 0 its value (an expert's output), 1 a head's or QK neuron's query, 2 its
 * key, 3 an OV neuron's gate, 4 an expert's router. */
export type Through = 0 | 1 | 2 | 3 | 4;
export const QUERY: Through = 1;
export const KEY: Through = 2;
export const GATE: Through = 3;
export const ROUTER: Through = 4;
/** One connection: the other unit's id and its value (a push, a share, or the share of firings in common); into a head, the input it arrives through. */
export type Link = [id: number, value: number, through?: Through];
/** The share of a unit's input from neurons, heads and the embedding. */
export type Mix = [number, number, number];
/** A head's query or key, an OV neuron's gate or an expert's router: what drives it there in context and by
 * weight, as the top-level links say for its value (an expert's output). */
export interface HeadInput { driven: Link[]; heads: Link[]; in: Link[]; inHeads: Link[]; drivenAttn: Link[]; inAttn: Link[]; inExperts: Link[]; mix: Mix;
  /** A QK neuron's query: the poles firing with it. */
  with?: Link[] }
export interface Wire {
  /** The unit's clearest label, shortened, and its confidence 0–100. */
  title: string;
  conf: number;
  /** The title is what it writes, not what it fires on. */
  writes: boolean;
  silent: boolean;
  /** The share of its activation (a head's: of what it writes) from neurons, heads and the embedding. */
  mix: Mix;
  links: Record<Relation, Link[]>;
  /** Where its neuron's detail is: a units pack, an offset and a length. */
  detail: [number, number, number];
  /** Whether this record's build carries head weight edges (true for poles; true for heads when headWire includes them). */
  hasWeightEdges: boolean;
  /** A head's other inputs. */
  query?: HeadInput;
  key?: HeadInput;
  /** An OV neuron's gate. */
  gate?: HeadInput;
  /** An expert's router. */
  router?: HeadInput;
  /** A QK neuron's query side (its key's links are the top-level ones). */
  read?: HeadInput;
}

const NO_LINK = 0xffffffff;
const TITLE_START = 18;
const TITLE_BYTES = 110;
const LINKS_START = 128;
const ENTRY_BYTES = 6;
const THROUGH_SHIFT = 28;

/** A half-precision float, which DataView can't read everywhere yet. */
function half(bits: number): number {
  const sign = bits & 0x8000 ? -1 : 1;
  const exponent = (bits >> 10) & 31;
  const fraction = bits & 1023;
  if (exponent === 0) return sign * fraction * 2 ** -24;
  if (exponent === 31) return fraction ? NaN : sign * Infinity;
  return sign * (1 + fraction / 1024) * 2 ** (exponent - 15);
}

const utf8 = new TextDecoder();

function readLinks(view: DataView, start: number, perRelation: number, relations: readonly string[]): Map<string, Link[]> {
  return new Map(relations.map((relation, r) => {
    const list: Link[] = [];
    for (let i = 0; i < perRelation; i += 1) {
      const at = start + (r * perRelation + i) * ENTRY_BYTES;
      const id = view.getUint32(at, true);
      if (id === NO_LINK) break;
      const value = half(view.getUint16(at + 4, true));
      list.push(THROUGH_RELATIONS.has(relation) ? [id % 2 ** THROUGH_SHIFT, value, (id >>> THROUGH_SHIFT) as Through] : [id, value]);
    }
    return [relation, list] as const;
  }));
}

/** A unit's record. Its lists are read off its length, and off whether its model has experts (`experts`: then a pole's,
 * a head's and an OV neuron's records end with their links to experts, a fixed block) and QK neurons (`query`:
 * then they end, past those, with their links to QK neurons, another). */
type WireKind = "pole" | "head" | "attn" | "expert" | "query";
function wireOf(buffer: ArrayBuffer, perRelation: number, kind: WireKind, experts: boolean, query = false): Wire {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  let end = TITLE_START;
  while (end < TITLE_START + TITLE_BYTES && bytes[end] !== 0) end += 1;
  const block = perRelation * ENTRY_BYTES;
  const isHead = kind === "head";
  const plain = kind === "expert" || kind === "query";
  const expertBlock = !experts || plain ? 0 : (kind === "pole" ? POLE_EXPERT_RELATIONS : isHead ? HEAD_EXPERT_RELATIONS : ATTN_EXPERT_RELATIONS).length * block;
  const queryRelations = !query || plain ? [] : kind === "pole" ? POLE_QUERY_RELATIONS : isHead ? HEAD_QUERY_RELATIONS : ATTN_QUERY_RELATIONS;
  // The record's length without its expert and query links, which decides which of the earlier lists it has.
  const bare = buffer.byteLength - expertBlock - queryRelations.length * block;
  const fits = (relations: readonly string[]) => bare >= LINKS_START + relations.length * block;
  const baseRelations = kind === "query" ? QUERY_RELATIONS : kind === "expert" ? EXPERT_RELATIONS : kind === "attn" ? ATTN_RELATIONS : isHead ? HEAD_RELATIONS_BASE
    : fits(POLE_RELATIONS_ATTN) ? POLE_RELATIONS_ATTN : fits(POLE_RELATIONS_EXT) ? POLE_RELATIONS_EXT : POLE_RELATIONS_BASE;
  const lists = readLinks(view, LINKS_START, perRelation, baseRelations);
  const inputs = LINKS_START + baseRelations.length * block;
  const headWeightsStart = inputs + 12;
  const hasHeadWeights = isHead && bare >= headWeightsStart + HEAD_WEIGHT_RELATIONS.length * block;
  if (hasHeadWeights) {
    for (const [k, v] of readLinks(view, headWeightsStart, perRelation, HEAD_WEIGHT_RELATIONS)) lists.set(k, v);
    const attnStart = headWeightsStart + HEAD_WEIGHT_RELATIONS.length * block;
    if (bare >= attnStart + HEAD_ATTN_RELATIONS.length * block) {
      for (const [k, v] of readLinks(view, attnStart, perRelation, HEAD_ATTN_RELATIONS)) lists.set(k, v);
    }
  }
  if (expertBlock) {
    const relations = kind === "pole" ? POLE_EXPERT_RELATIONS : isHead ? HEAD_EXPERT_RELATIONS : ATTN_EXPERT_RELATIONS;
    for (const [k, v] of readLinks(view, bare, perRelation, relations)) lists.set(k, v);
  }
  if (queryRelations.length) for (const [k, v] of readLinks(view, bare + expertBlock, perRelation, queryRelations)) lists.set(k, v);
  const list = (relation: string) => lists.get(relation) ?? [];
  const mixAt = (at: number): Mix => [half(view.getUint16(at, true)), half(view.getUint16(at + 2, true)), half(view.getUint16(at + 4, true))];
  const links = Object.fromEntries(RELATIONS.map((relation) => [relation, list(relation)])) as Record<Relation, Link[]>;
  const input = (prefix: string, mix: number): HeadInput => ({
    driven: list(`${prefix}Driven`), heads: list(`${prefix}Heads`), in: list(`${prefix}In`), inHeads: list(`${prefix}InHeads`),
    drivenAttn: list(`${prefix}DrivenAttn`), inAttn: list(`${prefix}InAttn`), inExperts: list(`${prefix}InExperts`), mix: mixAt(mix),
    ...(kind === "query" ? { with: list(`${prefix}With`) } : {}),
  });
  return {
    title: utf8.decode(bytes.subarray(TITLE_START, end)),
    conf: bytes[0],
    writes: (bytes[1] & 1) !== 0,
    silent: (bytes[1] & 2) !== 0,
    mix: mixAt(12),
    links,
    detail: [bytes[2], view.getUint32(4, true), view.getUint32(8, true)],
    hasWeightEdges: !isHead || hasHeadWeights,
    ...(isHead ? { query: input("q", inputs), key: input("k", inputs + 6) } : {}),
    ...(kind === "attn" ? { gate: input("g", inputs) } : {}),
    ...(kind === "expert" ? { router: input("r", inputs) } : {}),
    ...(kind === "query" ? { read: input("q", inputs) } : {}),
  };
}

/** A pole's id across the model, as its links name it. */
export const poleId = (mlp: number, layer: number, neuron: number, pole: number) => layer * 2 * mlp + neuron + (pole < 0 ? mlp : 0);
export const poleOf = (mlp: number, id: number) => {
  const inLayer = id % (2 * mlp);
  return { layer: Math.floor(id / (2 * mlp)), neuron: inLayer % mlp, pole: inLayer >= mlp ? (-1 as const) : (1 as const) };
};
export const headKey = (heads: number, layer: number, head: number) => layer * heads + head;
/** An OV neuron pole's id, as a pole's over the model's widest attention layer (`perLayer`). */
export const attnPoleId = (perLayer: number, layer: number, neuron: number, pole: number) => layer * 2 * perLayer + neuron + (pole < 0 ? perLayer : 0);
export const attnPoleOf = poleOf;
/** A QK neuron pole's id, as a pole's over the model's widest DeltaNet layer (`perLayer`). */
export const queryPoleId = attnPoleId;
export const queryPoleOf = poleOf;
export const headOf = (heads: number, id: number) => ({ layer: Math.floor(id / heads), head: id % heads });
/** An expert's id across the model, as its links name it, and back. */
export const expertKey = (experts: number, layer: number, expert: number) => layer * experts + expert;
export const expertOfKey = (experts: number, id: number) => ({ layer: Math.floor(id / experts), expert: id % experts });

function ownPoleWire(model: ModelId, id: number, early: boolean) {
  const key = `${model}/wire:${id}`;
  if (!early) promote(key);
  return records(key, async () => {
    if (early) ahead.add(key);
    const { wire, neuronsPerLayer: mlp, connections, experts, query, graphParts } = await ownIndex(model);
    const { layer, neuron, pole } = poleOf(mlp, id), split = graphParts === 2 && pole < 0;
    const path = `mlp/L${pad(layer)}/graph${split ? "-1" : ""}.bin`;
    return wireOf(await range(await dataUrl(model, path), (neuron + (pole < 0 && !split ? mlp : 0)) * wire, wire, early ? key : undefined), connections, "pole", !!experts?.wire, !!query?.wire);
  });
}
function ownHeadWire(model: ModelId, id: number, early: boolean) {
  const key = `${model}/head-wire:${id}`;
  if (!early) promote(key);
  return records(key, async () => {
    if (early) ahead.add(key);
    const { headWire, connections, experts, query } = await ownIndex(model);
    return wireOf(await range(await dataUrl(model, "heads/graph.bin"), id * headWire, headWire, early ? key : undefined), connections, "head", !!experts?.wire, !!query?.wire);
  });
}
/** An OV neuron pole's record. Its layer's file holds as many records as that layer has OV neurons. */
export function loadAttnWire(model: ModelId, id: number, early = false): Promise<Wire> {
  const key = `${model}/attn-wire:${id}`;
  if (!early) promote(key);
  return records(key, async () => {
    if (early) ahead.add(key);
    const { attn, connections, experts, query } = await ownIndex(model);
    if (!attn) throw new Error(`${model} has no OV neurons`);
    const { layer, neuron, pole } = poleOf(attn.perLayer, id);
    const meta = attn.layerMeta[layer];
    const width = (meta?.heads ?? 0) * (meta?.width ?? 0);
    return wireOf(await range(await dataUrl(model, `ov/L${pad(layer)}/graph.bin`), (neuron + (pole < 0 ? width : 0)) * attn.wire, attn.wire, early ? key : undefined), connections, "attn", !!experts?.wire, !!query?.wire);
  });
}
/** A QK neuron pole's record. Its layer's file holds as many records as that layer has QK neurons. */
export function loadQueryWire(model: ModelId, id: number, early = false): Promise<Wire> {
  const key = `${model}/query-wire:${id}`;
  if (!early) promote(key);
  return records(key, async () => {
    if (early) ahead.add(key);
    const { query, connections } = await ownIndex(model);
    if (!query) throw new Error(`${model} has no QK neurons`);
    const { layer, neuron, pole } = poleOf(query.perLayer, id);
    const meta = query.layerMeta[layer];
    const width = (meta?.heads ?? 0) * (meta?.width ?? 0);
    return wireOf(await range(await dataUrl(model, `qk/L${pad(layer)}/graph.bin`), (neuron + (pole < 0 ? width : 0)) * query.wire, query.wire, early ? key : undefined), connections, "query", false);
  });
}
/** An expert's record, by its id (layer × experts + expert). */
export function loadExpertWire(model: ModelId, id: number, early = false): Promise<Wire> {
  const key = `${model}/expert-wire:${id}`;
  if (!early) promote(key);
  return records(key, async () => {
    if (early) ahead.add(key);
    const { experts, connections } = await ownIndex(model);
    if (!experts?.wire) throw new Error(`${model} has no expert records`);
    return wireOf(await range(await dataUrl(model, "experts/graph.bin"), id * experts.wire, experts.wire, early ? key : undefined), connections, "expert", true);
  });
}
/** A borrower's record: its own, with the lender's title. */
function withLenderTitle(model: ModelId, id: number, kind: string, own: (model: ModelId, id: number, ahead: boolean) => Promise<Wire>, ahead: boolean) {
  const from = lender(model);
  if (!from) return own(model, id, ahead);
  const [mine, theirs] = [own(model, id, ahead), own(from, id, ahead)];
  return records(`${model}/${kind}+:${id}`, async () => {
    const [m, t] = await Promise.all([mine, theirs]);
    return { ...m, title: t.title, conf: t.conf, writes: t.writes };
  });
}
/** A pole's record: its title, where its detail is, and its connections. `ahead`: not needed yet, so it waits for what is. */
export const loadPoleWire = (model: ModelId, id: number, ahead = false) => withLenderTitle(model, id, "wire", ownPoleWire, ahead);
export const loadHeadWire = (model: ModelId, id: number, ahead = false) => withLenderTitle(model, id, "head-wire", ownHeadWire, ahead);

/** One neuron's detail, from where its record says it is; a borrower's with its lender's labels and scores. */
// A lender's read that fails fails the whole detail (and so is asked again), rather than leave the unit with its own
// labels drawn as lent.
export const loadNeuron = (model: ModelId, layer: number, neuron: number): Promise<NeuronDetail | null> => details(`${model}/neuron:${layer}:${neuron}`, async () => {
  const from = lender(model);
  const [own, theirs] = await Promise.all([ownNeuron(model, layer, neuron), from ? rawNeuron(from, layer, neuron) : null]);
  if (!own || !theirs) return own;
  return { ...own, poles: own.poles.map((pole, i) => ({ ...pole, label: theirs.poles[i].label, score: theirs.poles[i].score })) as [Pole] | [Pole, Pole] };
});
type RawNeuron = { n: number; poles: [RawPole] | [RawPole, RawPole] };
/** A neuron's detail as stored, its tokens still ids (a lender's is read only for its labels and scores). */
const rawNeuron = async (model: ModelId, layer: number, neuron: number): Promise<RawNeuron | null> => {
  const index = await ownIndex(model);
  const [pack, offset, length] = (await ownPoleWire(model, poleId(index.neuronsPerLayer, layer, neuron, 1), false)).detail;
  if (!length) return null;
  return JSON.parse(await inflated(await range(await dataUrl(model, `mlp/L${pad(layer)}/units-${pad(pack)}.bin`), offset, length))) as RawNeuron;
};
const ownNeuron = async (model: ModelId, layer: number, neuron: number): Promise<NeuronDetail | null> => {
  const [index, raw, vocab] = await Promise.all([ownIndex(model), rawNeuron(model, layer, neuron), loadVocab(model)]);
  if (!raw) return null;
  const { reads = [], orth = [], stream = [], shared } = index.layerMeta[layer];
  const sharedGate = shared && index.sharedStart !== undefined && raw.n >= index.sharedStart
    ? readsOf(shared.header, shared.reads, vocab)
    : undefined;
  return {
    n: raw.n,
    ...(sharedGate ? { sharedGate } : {}),
    poles: raw.poles.map((pole) => ({
      ...pole,
      reads: readsOf(reads, pole.reads, vocab),
      orth: readsOf(orth, pole.orth, vocab),
      stream: pole.stream ? readsOf(stream, pole.stream, vocab) : undefined,
      drivers: pairsOf(pole.drivers, vocab),
      media: mediaOf(pole.media, vocab),
    })) as [Pole] | [Pole, Pole],
  };
};
/** An OV neuron's detail, from where its record says it is. */
export const loadAttn = (model: ModelId, layer: number, neuron: number): Promise<AttnDetail | null> => details(`${model}/attn:${layer}:${neuron}`, async () => {
  const index = await ownIndex(model);
  if (!index.attn) return null;
  const [[pack, offset, length], vocab] = await Promise.all([
    loadAttnWire(model, attnPoleId(index.attn.perLayer, layer, neuron, 1)).then((wire) => wire.detail), loadVocab(model),
  ]);
  if (!length) return null;
  const raw = JSON.parse(await inflated(await range(await dataUrl(model, `ov/L${pad(layer)}/units-${pad(pack)}.bin`), offset, length))) as RawNeuron & { h: number; c: number };
  const { reads = [], stream = [] } = index.attn.layerMeta[layer] ?? {};
  return {
    n: raw.n, h: raw.h, c: raw.c,
    poles: raw.poles.map((pole) => ({
      ...pole,
      reads: readsOf(reads, pole.reads, vocab),
      orth: [],
      stream: pole.stream ? readsOf(stream, pole.stream, vocab) : undefined,
      drivers: pairsOf(pole.drivers, vocab),
      media: undefined,
    })) as unknown as [Pole] | [Pole, Pole],
  };
});

type RawQuerySide = Omit<QuerySide, "reads" | "stream" | "drivers" | "holds"> & { reads: RawRead[]; stream?: RawRead[]; drivers: RawPairs; holds?: RawToken[] };
type RawQuery = { n: number; h: number; c: number; poles: (Omit<QueryPole, "k" | "q"> & { k: RawQuerySide; q: RawQuerySide })[] };
/** A side's reads under its own names: the catalog's column, prefixed with the side. */
const sided = (side: QuerySideKey, header: ReadInfo[]) => header.map((info) => ({ ...info, col: `${side}_${info.col}` as ReadColumn }));
/** A QK neuron's detail, from where its record says it is. */
export const loadQuery = (model: ModelId, layer: number, neuron: number): Promise<QueryDetail | null> => details(`${model}/query:${layer}:${neuron}`, async () => {
  const index = await ownIndex(model);
  if (!index.query) return null;
  const [[pack, offset, length], vocab] = await Promise.all([
    loadQueryWire(model, queryPoleId(index.query.perLayer, layer, neuron, 1)).then((wire) => wire.detail), loadVocab(model),
  ]);
  if (!length) return null;
  const raw = JSON.parse(await inflated(await range(await dataUrl(model, `qk/L${pad(layer)}/units-${pad(pack)}.bin`), offset, length))) as RawQuery;
  const { reads = [], stream } = index.query.layerMeta[layer] ?? {};
  const sideOf = (side: QuerySideKey, rawSide: RawQuerySide): QuerySide => ({
    ...rawSide,
    reads: readsOf(sided(side, reads), rawSide.reads, vocab),
    stream: stream && rawSide.stream ? readsOf(sided(side, stream[side]), rawSide.stream, vocab) : undefined,
    drivers: pairsOf(rawSide.drivers, vocab),
    holds: rawSide.holds ? tokensOf(rawSide.holds, vocab) : undefined,
  });
  return { n: raw.n, h: raw.h, c: raw.c, poles: raw.poles.map((pole) => ({ ...pole, k: sideOf("k", pole.k), q: sideOf("q", pole.q) })) as [QueryPole, QueryPole] };
});

// ---------- K and Q neurons (synthetic, on trial): `k/` and `q/`, laid out as QK neurons' `qk/`

const KQ_DIR: Record<KQUnit, string> = { kn: "k", qn: "q" };
/** Every K or Q neuron of a softmax layer, as a layer's neurons are listed: [neuron, title +, title −, …]; a title
 * reads query → key, its peaks and the tokens its matches land on. */
export const loadKQRows = (model: ModelId, kind: KQUnit, layer: number) => layers(`${model}/${kind}-rows:${layer}`, async () =>
  (await fetchJson<{ layer: number; neurons: RawRow[] }>(model, `${KQ_DIR[kind]}/L${pad(layer)}/index.json`)).neurons.map((row): IndexRow => [layer, ...row]));
/** A K or Q neuron pole's record: its header (title, where its detail is) and its links, `pairs` through M and
 * `matched` in context, ids on the other kind's grid. */
export interface KQWire { title: string; silent: boolean; detail: [number, number, number]; pairs: Link[]; matched: Link[] }
export function loadKQWire(model: ModelId, kind: KQUnit, layer: number, neuron: number, pole: number): Promise<KQWire> {
  return records(`${model}/${kind}-wire:${layer}:${neuron}:${pole}`, async () => {
    const meta = (await ownIndex(model))[kind];
    if (!meta) throw new Error(`${model} has no ${kind === "kn" ? "K" : "Q"} neurons`);
    const layerMeta = meta.layerMeta[layer];
    const width = (layerMeta?.heads ?? 0) * (layerMeta?.width ?? 0);
    const buffer = await range(await dataUrl(model, `${KQ_DIR[kind]}/L${pad(layer)}/graph.bin`), (neuron + (pole < 0 ? width : 0)) * meta.wire, meta.wire);
    const view = new DataView(buffer), bytes = new Uint8Array(buffer);
    let end = TITLE_START;
    while (end < TITLE_START + TITLE_BYTES && bytes[end] !== 0) end += 1;
    const per = (meta.wire - LINKS_START) / 2 / ENTRY_BYTES;
    const lists = readLinks(view, LINKS_START, per, ["pairs", "matched"]);
    return { title: utf8.decode(bytes.subarray(TITLE_START, end)), silent: (bytes[1] & 2) !== 0, detail: [bytes[2], view.getUint32(4, true), view.getUint32(8, true)],
      pairs: lists.get("pairs") ?? [], matched: lists.get("matched") ?? [] };
  });
}
/** A K or Q neuron pole's record as the connections graph reads a unit's (trace.ts), by its id on its kind's grid
 * (`layer · 2N + n`, `+ N` for its − pole): its partners through M (`kqPairs`) and in its matches (`kqMatched`), every
 * other list empty. */
export async function loadKQPoleWire(model: ModelId, kind: KQUnit, id: number): Promise<Wire> {
  const meta = (await ownIndex(model))[kind];
  if (!meta) throw new Error(`${model} has no ${kind === "kn" ? "K" : "Q"} neurons`);
  const { layer, neuron, pole } = poleOf(meta.perLayer, id);
  const wire = await loadKQWire(model, kind, layer, neuron, pole);
  const links = Object.fromEntries(ALL_RELATIONS.map((relation) => [relation, [] as Link[]])) as Record<Relation, Link[]>;
  links.kqPairs = wire.pairs;
  links.kqMatched = wire.matched;
  return { title: wire.title, conf: 0, writes: false, silent: wire.silent, mix: [0, 0, 0], links, detail: wire.detail, hasWeightEdges: true };
}
type RawKQPole = Omit<KQPole, "reads" | "stream" | "drivers" | "via"> & { reads: RawRead[]; stream?: RawRead[]; drivers?: RawPairs; via?: ([number, number, number] | [number, number])[] };
/** A K or Q neuron's detail, from where its record says it is. */
export const loadKQ = (model: ModelId, kind: KQUnit, layer: number, neuron: number): Promise<KQDetail | null> => details(`${model}/${kind}:${layer}:${neuron}`, async () => {
  const index = await ownIndex(model);
  const meta = index[kind];
  if (!meta) return null;
  const [[pack, offset, length], vocab] = await Promise.all([loadKQWire(model, kind, layer, neuron, 1).then((wire) => wire.detail), loadVocab(model)]);
  if (!length) return null;
  const raw = JSON.parse(await inflated(await range(await dataUrl(model, `${KQ_DIR[kind]}/L${pad(layer)}/units-${pad(pack)}.bin`), offset, length))) as Omit<KQDetail, "poles"> & { poles: RawKQPole[] };
  const { reads = [], stream } = meta.layerMeta[layer] ?? {};
  return {
    ...raw,
    poles: raw.poles.map((pole) => ({
      ...pole,
      reads: readsOf(reads, pole.reads, vocab),
      stream: stream && pole.stream ? readsOf(stream, pole.stream, vocab) : undefined,
      drivers: pole.drivers ? pairsOf(pole.drivers, vocab) : undefined,
      via: (pole.via ?? []).map((v): [number, number, number] => (v.length === 3 ? v : [v[0], 0, v[1]])),
    })) as [KQPole, KQPole],
  };
});
/** A K or Q neuron's ID: lower case, its kind's letter (`L9k513`, `L9q1154`). */
export const kqId = (kind: KQUnit, layer: number, neuron: number) => `L${layer}${kind === "kn" ? "k" : "q"}${neuron}`;
/** A softmax layer's key-value head as a block (`L9KV4`), and a query head is its Q head (`L9Q12`). */
export const kvHeadId = (layer: number, head: number) => `L${layer}KV${head}`;

/** An OV neuron's or a QK neuron's labels, a pole each, read without its reads and so without the
 * vocabulary they need: what the About page shows of its specimens. */
export async function loadChannelLabels(model: ModelId, kind: "attn" | "query", layer: number, neuron: number): Promise<(AttnLabel | QueryLabel)[] | null> {
  const index = await ownIndex(model), meta = kind === "attn" ? index.attn : index.query;
  if (!meta) return null;
  const wire = await (kind === "attn" ? loadAttnWire : loadQueryWire)(model, attnPoleId(meta.perLayer, layer, neuron, 1));
  const [pack, offset, length] = wire.detail;
  if (!length) return null;
  const raw = JSON.parse(await inflated(await range(await dataUrl(model, `${kind === "attn" ? "ov" : "qk"}/L${pad(layer)}/units-${pad(pack)}.bin`), offset, length))) as { poles: { label: AttnLabel | QueryLabel }[] };
  return raw.poles.map((pole) => pole.label);
}

// ---------- tokens (findings §28): each kept token's embedding row read forward, its unembedding row read back

/** The kept tokens, most often seen first, with how often. */
export interface TokenIndex { ids: Int32Array; counts: Int32Array; block: number; reads: string[] }
/** A token in a token's read: its id (each links to its own page), text, variants merged into it, and flags (1: both
 * of the token's reads name it). */
export interface TokenItem { id: number; token: string; count: number; flags: number }
/** A token: its id and text, how often it was seen, and its four reads: where its embedding row leads (write_R, and
 * against every token's, write_R_z), and what its unembedding row is said after (read_S, read_S_z). */
export interface TokenDetail { id: number; token: string; count: number; reads: (ReadInfo & { items: TokenItem[] })[] }
export const TOKEN_READS: ReadInfo[] = [
  { col: "write_R", trust: "primary" }, { col: "write_R_z", trust: "trusted" },
  { col: "read_S", trust: "primary" }, { col: "read_S_z", trust: "trusted" },
];
export const loadTokenIndex = (model: ModelId) => memo(`${model}/tokens`, async (): Promise<TokenIndex> => {
  const file = await fetchJson<{ ids: number[]; counts: number[]; block: number; reads: string[] }>(model, "tokens/index.json");
  return { ids: Int32Array.from(file.ids), counts: Int32Array.from(file.counts), block: file.block, reads: file.reads };
});
type RawTokenRow = [number, number, RawToken[], RawToken[], RawToken[], RawToken[]];
/** A kept token, from its block; null for a token the catalog doesn't keep. */
export async function loadToken(model: ModelId, id: number): Promise<TokenDetail | null> {
  const [index, vocab] = await Promise.all([loadTokenIndex(model), loadVocab(model)]);
  const name = `tokens/b${pad(Math.floor(id / index.block), 3)}.json`;
  const file = await docs(`${model}/${name}`, () => fetchJson<{ first: number; tokens: RawTokenRow[] }>(model, name).catch(() => ({ first: 0, tokens: [] })));
  const row = file.tokens.find((t) => t[0] === id);
  if (!row) return null;
  const items = (raw: RawToken[]): TokenItem[] => raw.map((t) => {
    const [tid, count, flags] = typeof t === "number" ? [t, 1, 0] : t;
    return { id: tid, token: vocab[tid] ?? "", count, flags };
  });
  return { id, token: vocab[id] ?? "", count: row[1], reads: TOKEN_READS.map((info, i) => ({ ...info, items: items(row[2 + i] as RawToken[]) })) };
}
/** Every token's text, by id. */
export const loadVocabulary = (model: ModelId) => loadVocab(model);

type HeadFile = { layer: number; reads: ReadInfo[]; stream?: ReadInfo[]; heads: RawHead[] };
/** A layer's heads in detail; a borrower's with its lender's labels and scores. */
export const loadHeadLayer = (model: ModelId, layer: number) => details(`${model}/heads:${layer}`, async () => {
  const from = lender(model);
  const [file, vocab, lent] = await Promise.all([fetchJson<HeadFile>(model, `heads/L${pad(layer)}.json`), loadVocab(model), from ? fetchJson<HeadFile>(from, `heads/L${pad(layer)}.json`) : null]);
  const theirs = new Map(lent?.heads.map((head) => [head.h, head]));
  return file.heads.map((head): HeadDetail => ({
    ...head,
    ...(theirs.has(head.h) ? { label: theirs.get(head.h)!.label, score: theirs.get(head.h)!.score } : {}),
    reads: readsOf(file.reads, head.reads, vocab),
    stream: file.stream && head.stream ? readsOf(file.stream, head.stream, vocab) : undefined,
    outRz: tokensOf(head.outRz, vocab),
    drivers: pairsOf(head.drivers, vocab),
    keys: pairsOf(head.keys, vocab),
  }));
});
/** An image or sound by number, from its block of the media document files. */
export async function loadMediaDoc(model: ModelId, modality: Modality, doc: number, block: number): Promise<MediaDoc | null> {
  const name = `media/${modality}/d${pad(Math.floor(doc / block), 3)}.json`;
  const file = await docs(`${model}/${name}`, () => fetchJson<{ first: number; docs: MediaDoc[] }>(model, name));
  return file.docs[doc - file.first] ?? null;
}
export const loadMediaCredits = (model: ModelId) => load<MediaCredits>(model, "media/credits.json");

// Shown images and sounds live end to end in pack files, one fetched by an HTTP range. A server that
// ignores the range sends the whole pack, which is then sliced; the last few such packs are kept.
//
// Each image or sound becomes a blob: URL, shared by everyone showing it. Whoever calls mediaUrl holds
// it until they call releaseMedia with the same place; once nobody holds it, it waits among the most
// recently used for a while (going back to a unit is instant) and is revoked when pushed out.
const KEEP_IDLE = 48;
const KEEP_PACKS = 2;
const wholePacks = new Map<string, Promise<ArrayBuffer>>();
interface Held { url: Promise<string>; holders: number; failed: boolean }
const mediaUrls = new Map<string, Held>();
const mediaKey = (model: ModelId, modality: Modality, [pack, offset]: [number, number, number]) => `${model}/${modality}/${pack}#${offset}`;

function wholePack(url: string, response: Response): Promise<ArrayBuffer> {
  const buffer = response.arrayBuffer();
  wholePacks.set(url, buffer);
  while (wholePacks.size > KEEP_PACKS) wholePacks.delete(wholePacks.keys().next().value!);
  buffer.catch(() => wholePacks.delete(url));
  return buffer;
}

export function mediaUrl(model: ModelId, modality: Modality, where: [number, number, number]): Promise<string> {
  const key = mediaKey(model, modality, where);
  let held = mediaUrls.get(key);
  if (held && !held.failed) {
    // Most recently used last, so eviction walks from the front.
    mediaUrls.delete(key);
    mediaUrls.set(key, held);
  } else {
    const [pack, offset, length] = where;
    const address = dataUrl(model, `media/${modality}/p${pad(pack, 3)}.bin`);
    const type = modality === "image" ? "image/webp" : "audio/mpeg";
    const made = (async () => {
      const url = await address;
      let whole = wholePacks.get(url);
      if (!whole) {
        const response = await fetch(url, { headers: { Range: `bytes=${offset}-${offset + length - 1}` } });
        if (!response.ok) throw new Error(`${url}: ${response.status}`);
        if (response.status === 206) return URL.createObjectURL(new Blob([await response.arrayBuffer()], { type }));
        whole = wholePack(url, response);
      }
      return URL.createObjectURL(new Blob([(await whole).slice(offset, offset + length)], { type }));
    })();
    // A failed one stays listed until asked for again, then is fetched afresh under the same entry:
    // whoever held the failure still holds it, so their release can't free someone else's copy.
    const entry: Held = held ?? { url: made, holders: 0, failed: false };
    entry.url = made;
    entry.failed = false;
    made.catch(() => { if (entry.url === made) entry.failed = true; });
    mediaUrls.delete(key);
    mediaUrls.set(key, entry);
    held = entry;
  }
  held.holders += 1;
  return held.url;
}

/** Let go of an image or sound from mediaUrl. Unheld ones past the most recent few are revoked. */
export function releaseMedia(model: ModelId, modality: Modality, where: [number, number, number]) {
  const held = mediaUrls.get(mediaKey(model, modality, where));
  if (held) held.holders = Math.max(0, held.holders - 1);
  let idle = 0;
  for (const entry of mediaUrls.values()) if (entry.holders === 0) idle += 1;
  for (const [key, entry] of mediaUrls) {
    if (idle <= KEEP_IDLE) break;
    if (entry.holders > 0) continue;
    mediaUrls.delete(key);
    idle -= 1;
    entry.url.then((url) => URL.revokeObjectURL(url), () => undefined);
  }
}

function decodeScores(encoded: string): Uint8Array {
  const binary = atob(encoded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

// ---------- lenses

export interface LensInfo { short: string; name: string; side: "input" | "output"; describe: string }

/** A QK neuron side's reads: what its row reads, the stream where it fires (a query's also at its read's top writer),
 * what its whole mixer writes there, its own write and the next word. */
const QUERY_SIDE: Record<QuerySideKey, Partial<Record<QueryBase, [short: string, name: string, side: LensInfo["side"], describe: string, distinctive: string]>>> = {
  k: {
    read_S: ["key·S", "Words that make it write", "input", "Input tokens that write its slot.", "Distinctive words that make it write"],
    read_R: ["key·R", "Ideas when it writes", "input", "What the model is about to say as it writes its slot.", "Distinctive ideas when it writes"],
    before_R: ["before·R", "Ideas in the stream", "input", "What the model is about to say where it writes.", "Distinctive ideas in the stream"],
    before_S: ["before·S", "Words that put them there", "input", "Input tokens the stream looks like where it writes.", "Distinctive words that put them there"],
    attn_R: ["attn·R", "Its attention layer writes", "output", "Its whole mixer's write where it writes.", "Its attention layer distinctively writes"],
    attn_S: ["attn·S", "Footprints its attention layer writes", "output", "Tokens its mixer's write imitates there.", "Distinctive footprints its attention layer writes"],
    write_R: ["write·R", "Its writes push the model to say", "output", "What later reads of its slot write, from its writes.", "Its writes distinctively push the model to say"],
    write_S: ["write·S", "Footprints its writes leave", "output", "Tokens later reads of its slot imitate.", "Distinctive footprints its writes leave"],
    pred: ["pred", "The model says next", "output", "What the model guesses next where it writes.", "The model distinctively says next"],
  },
  q: {
    read_S: ["query·S", "Words that make it read", "input", "Input tokens that read its slot.", "Distinctive words that make it read"],
    read_R: ["query·R", "Ideas when it reads", "input", "What the model is about to say as it reads its slot.", "Distinctive ideas when it reads"],
    before_R: ["before·R", "Ideas in the stream", "input", "What the model is about to say where it reads.", "Distinctive ideas in the stream"],
    before_S: ["before·S", "Words that put them there", "input", "Input tokens the stream looks like where it reads.", "Distinctive words that put them there"],
    src_R: ["src·R", "Ideas where it was written", "input", "About to say at each read's top writer.", "Distinctive ideas where it was written"],
    src_S: ["src·S", "Words where it was written", "input", "Tokens the stream looks like at each read's top writer.", "Distinctive words where it was written"],
    attn_R: ["attn·R", "Its attention layer writes", "output", "Its whole mixer's write where it reads.", "Its attention layer distinctively writes"],
    attn_S: ["attn·S", "Footprints its attention layer writes", "output", "Tokens its mixer's write imitates there.", "Distinctive footprints its attention layer writes"],
    write_R: ["write·R", "Reading it pushes the model to say", "output", "What its reads write, through the output projection.", "Reading it distinctively pushes the model to say"],
    write_S: ["write·S", "Footprints reading it leaves", "output", "Tokens its reads' write imitates.", "Distinctive footprints reading it leaves"],
    pred: ["pred", "The model says next", "output", "What the model guesses next where it reads.", "The model distinctively says next"],
  },
};
const queryLenses = () => Object.fromEntries((Object.entries(QUERY_SIDE) as [QuerySideKey, (typeof QUERY_SIDE)["k"]][]).flatMap(([side, table]) =>
  Object.entries(table).flatMap(([col, [short, name, lensSide, describe, distinctive]]) => [
    [`${side}_${col}`, { short, name, side: lensSide, describe }],
    [`${side}_${col}_z`, { short: `${short} z`, name: distinctive, side: lensSide, describe: "The same, against the layer's other QK neurons." }],
  ]))) as Record<QueryColumn, LensInfo>;

export const LENSES: Record<ReadColumn, LensInfo> = {
  ...queryLenses(),
  read_S: { short: "in·S", name: "Words that trigger it", side: "input", describe: "Input tokens that drive it." },
  read_S_z: { short: "in·S z", name: "Distinctive words that trigger it", side: "input", describe: "The same, against the layer's other MLP neurons." },
  read_R: { short: "in·R", name: "Ideas that trigger it", side: "input", describe: "What the model is about to say when it's driven." },
  read_R_z: { short: "in·R z", name: "Distinctive ideas that trigger it", side: "input", describe: "The same, against the layer's other MLP neurons." },
  write_S: { short: "out·S", name: "Words it acts like", side: "output", describe: "Input tokens its push looks like to later layers." },
  write_S_z: { short: "out·S z", name: "Distinctive words it acts like", side: "output", describe: "The same, against the layer's other MLP neurons." },
  write_R: { short: "out·R", name: "Pushes the model to say", side: "output", describe: "What its push makes the model say." },
  write_R_z: { short: "out·R z", name: "Distinctive words it pushes the model to say", side: "output", describe: "Its push, less what every MLP neuron promotes." },
  write_orth_R: { short: "orth·R", name: "Adds beyond what it reads", side: "output", describe: "What its push says once its read is taken out." },
  write_orth_R_z: { short: "orth·R z", name: "Distinctively adds beyond what it reads", side: "output", describe: "The same, against the layer's other MLP neurons." },
  write_orth_S: { short: "orth·S", name: "Footprints it adds beyond what it reads", side: "output", describe: "Input tokens its push imitates, its read taken out." },
  write_orth_S_z: { short: "orth·S z", name: "Distinctive footprints it adds", side: "output", describe: "The same, against the layer's other MLP neurons." },
  before_R: { short: "before·R", name: "Ideas in the stream", side: "input", describe: "What the model is about to say where it fires." },
  before_R_z: { short: "before·R z", name: "Distinctive ideas in the stream", side: "input", describe: "The same, against the layer's other sides." },
  before_S: { short: "before·S", name: "Words that put them there", side: "input", describe: "Input tokens the stream looks like where it fires." },
  before_S_z: { short: "before·S z", name: "Distinctive words that put them there", side: "input", describe: "The same, against the layer's other units." },
  src_R: { short: "src·R", name: "Ideas where it looks", side: "input", describe: "About to say where it looks." },
  src_R_z: { short: "src·R z", name: "Distinctive ideas where it looks", side: "input", describe: "The same, against the layer's other heads." },
  src_S: { short: "src·S", name: "Words where it looks", side: "input", describe: "Tokens the stream looks like where it looks." },
  src_S_z: { short: "src·S z", name: "Distinctive words where it looks", side: "input", describe: "The same, against the layer's other heads." },
  mlp_R: { short: "mlp·R", name: "Its layer writes", side: "output", describe: "What its whole layer writes where it fires." },
  mlp_R_z: { short: "mlp·R z", name: "Its layer distinctively writes", side: "output", describe: "The same, against the layer's other sides." },
  mlp_S: { short: "mlp·S", name: "Footprints its layer writes", side: "output", describe: "Input tokens its layer's output imitates there." },
  mlp_S_z: { short: "mlp·S z", name: "Distinctive footprints its layer writes", side: "output", describe: "The same, against the layer's other sides." },
  attn_R: { short: "attn·R", name: "Its attention layer writes", side: "output", describe: "Its whole attention layer's write." },
  attn_R_z: { short: "attn·R z", name: "Its attention layer distinctively writes", side: "output", describe: "The same, against the layer's other heads." },
  attn_S: { short: "attn·S", name: "Footprints its attention layer writes", side: "output", describe: "Tokens its attention layer's write imitates." },
  attn_S_z: { short: "attn·S z", name: "Distinctive footprints its attention layer writes", side: "output", describe: "The same, against the layer's other heads." },
  out_R: { short: "out·R", name: "It writes", side: "output", describe: "What its own output makes the model say where it fires." },
  out_R_z: { short: "out·R z", name: "It distinctively writes", side: "output", describe: "The same, against the layer's other experts." },
  out_S: { short: "out·S", name: "Footprints it writes", side: "output", describe: "Input tokens its own output imitates where it fires." },
  out_S_z: { short: "out·S z", name: "Distinctive footprints it writes", side: "output", describe: "The same, against the layer's other experts." },
  pred: { short: "pred", name: "The model says next", side: "output", describe: "What the model guesses next where it fires." },
  pred_z: { short: "pred z", name: "The model distinctively says next", side: "output", describe: "The same, against the layer's other sides." },
  ov_R: { short: "OV·R", name: "Copies", side: "output", describe: "What it makes the model say, reading each token." },
  ov_R_z: { short: "OV·R z", name: "Distinctively copies", side: "output", describe: "The same, against the layer's other heads." },
  ov_R_neg: { short: "OV·R −", name: "Suppresses", side: "output", describe: "What it pushes the model away from saying." },
  ov_R_neg_z: { short: "OV·R − z", name: "Distinctively suppresses", side: "output", describe: "The same, against the layer's other heads." },
  ov_S: { short: "OV·S", name: "Copies the footprint of", side: "output", describe: "Tokens its write makes look present." },
  ov_S_z: { short: "OV·S z", name: "Distinctively copies the footprint of", side: "output", describe: "The same, against the layer's other heads." },
  ov_S_neg: { short: "OV·S −", name: "Erases the footprint of", side: "output", describe: "Tokens whose footprint its write removes." },
  ov_S_neg_z: { short: "OV·S − z", name: "Distinctively erases", side: "output", describe: "The same, against the layer's other heads." },
  qk_S: { short: "QK·S", name: "Attends to", side: "input", describe: "Key tokens its queries favour." },
  qk_S_z: { short: "QK·S z", name: "Distinctively attends to", side: "input", describe: "The same, against the layer's other heads." },
  qk_S_neg: { short: "QK·S −", name: "Avoids", side: "input", describe: "Key tokens its queries avoid." },
  qk_S_neg_z: { short: "QK·S − z", name: "Distinctively avoids", side: "input", describe: "The same, against the layer's other heads." },
  qk_self_S: { short: "QK self·S", name: "Seeks itself", side: "input", describe: "Tokens that look back for an earlier copy of themselves." },
  qk_self_S_z: { short: "QK self·S z", name: "Distinctively seeks itself", side: "input", describe: "The same, against the layer's other heads." },
  qk_self_R: { short: "QK self·R", name: "Seeks what it's about to say", side: "input", describe: "Tokens it looks back for when about to say them." },
  qk_self_R_z: { short: "QK self·R z", name: "Distinctively seeks what it's about to say", side: "input", describe: "The same, against the layer's other heads." },
  beta_R: { short: "β·R", name: "Writes harder when about to say", side: "input", describe: "About to say as it writes harder." },
  beta_R_z: { short: "β·R z", name: "Distinctively writes harder when about to say", side: "input", describe: "The same, against the layer's other heads." },
  beta_R_neg: { short: "β·R −", name: "Holds back writing when about to say", side: "input", describe: "About to say as it writes less." },
  beta_R_neg_z: { short: "β·R − z", name: "Distinctively holds back writing when about to say", side: "input", describe: "The same, against the layer's other heads." },
  beta_S: { short: "β·S", name: "Writes harder on", side: "input", describe: "Tokens that make it write harder." },
  beta_S_z: { short: "β·S z", name: "Distinctively writes harder on", side: "input", describe: "The same, against the layer's other heads." },
  beta_S_neg: { short: "β·S −", name: "Holds back writing on", side: "input", describe: "Tokens that make it write less." },
  beta_S_neg_z: { short: "β·S − z", name: "Distinctively holds back writing on", side: "input", describe: "The same, against the layer's other heads." },
  decay_R: { short: "α·R", name: "Forgets faster when about to say", side: "input", describe: "About to say as it forgets faster." },
  decay_R_z: { short: "α·R z", name: "Distinctively forgets faster when about to say", side: "input", describe: "The same, against the layer's other heads." },
  decay_R_neg: { short: "α·R −", name: "Keeps memory when about to say", side: "input", describe: "About to say as it keeps its memory." },
  decay_R_neg_z: { short: "α·R − z", name: "Distinctively keeps memory when about to say", side: "input", describe: "The same, against the layer's other heads." },
  decay_S: { short: "α·S", name: "Forgets faster on", side: "input", describe: "Tokens that make it forget faster." },
  decay_S_z: { short: "α·S z", name: "Distinctively forgets faster on", side: "input", describe: "The same, against the layer's other heads." },
  decay_S_neg: { short: "α·S −", name: "Keeps memory on", side: "input", describe: "Tokens that make it keep its memory." },
  decay_S_neg_z: { short: "α·S − z", name: "Distinctively keeps memory on", side: "input", describe: "The same, against the layer's other heads." },
  value_S: { short: "value·S", name: "Carries", side: "input", describe: "Tokens it carries from where its head looks." },
  value_S_z: { short: "value·S z", name: "Distinctively carries", side: "input", describe: "The same, against the layer's other OV neurons." },
  value_R: { short: "value·R", name: "Carries what is about to be said", side: "input", describe: "About to say where its value comes from." },
  value_R_z: { short: "value·R z", name: "Distinctively carries what is about to be said", side: "input", describe: "The same, against the layer's other OV neurons." },
  gate_S: { short: "gate·S", name: "Opens on", side: "input", describe: "Tokens that open its gate." },
  gate_S_z: { short: "gate·S z", name: "Distinctively opens on", side: "input", describe: "The same, against the layer's other units." },
  gate_R: { short: "gate·R", name: "Opens when about to say", side: "input", describe: "About to say as its gate opens." },
  gate_R_z: { short: "gate·R z", name: "Distinctively opens when about to say", side: "input", describe: "The same, against the layer's other units." },
  gate_S_neg: { short: "gate·S −", name: "Closes on", side: "input", describe: "Tokens that close its gate." },
  gate_S_neg_z: { short: "gate·S − z", name: "Distinctively closes on", side: "input", describe: "The same, against the layer's other heads." },
  gate_R_neg: { short: "gate·R −", name: "Closes when about to say", side: "input", describe: "About to say as its gate closes." },
  gate_R_neg_z: { short: "gate·R − z", name: "Distinctively closes when about to say", side: "input", describe: "The same, against the layer's other heads." },
  shared_R: { short: "shared·R", name: "Opens when about to say", side: "input", describe: "About to say as the shared expert opens." },
  shared_R_z: { short: "shared·R z", name: "Distinctively opens when about to say", side: "input", describe: "The same, against the layer's routed experts." },
  shared_R_neg: { short: "shared·R −", name: "Closes when about to say", side: "input", describe: "About to say as the shared expert closes." },
  shared_R_neg_z: { short: "shared·R − z", name: "Distinctively closes when about to say", side: "input", describe: "The same, against the layer's routed experts." },
  shared_S: { short: "shared·S", name: "Opens on", side: "input", describe: "Tokens that open the shared expert." },
  shared_S_z: { short: "shared·S z", name: "Distinctively opens on", side: "input", describe: "The same, against the layer's routed experts." },
  shared_S_neg: { short: "shared·S −", name: "Closes on", side: "input", describe: "Tokens that close the shared expert." },
  shared_S_neg_z: { short: "shared·S − z", name: "Distinctively closes on", side: "input", describe: "The same, against the layer's routed experts." },
  router_S: { short: "router·S", name: "Chosen on", side: "input", describe: "Tokens that get it chosen." },
  router_S_z: { short: "router·S z", name: "Distinctively chosen on", side: "input", describe: "The same, against the layer's other experts." },
  router_R: { short: "router·R", name: "Chosen when about to say", side: "input", describe: "About to say where it's chosen." },
  router_R_z: { short: "router·R z", name: "Distinctively chosen when about to say", side: "input", describe: "The same, against the layer's other experts." },
};

// ---------- heads

export const ROLE_INDUCTION = 1;
export const ROLE_DUPLICATE = 2;
export const ROLE_PREVIOUS = 4;
export const ROLE_SELF = 8;
export const ROLE_SINK = 16;
export const ROLE_CARRIES = 32;
export const ROLE_NAMES = 64;

export interface RoleInfo { bit: number; name: string; short: string; describe: string }

/** In order of precedence. */
export const ROLES: RoleInfo[] = [
  { bit: ROLE_INDUCTION, name: "Induction head", short: "Induction", describe: "After A B … A, looks at B and predicts it." },
  { bit: ROLE_DUPLICATE, name: "Duplicate-token head", short: "Duplicate", describe: "Looks at earlier copies of the current token." },
  { bit: ROLE_PREVIOUS, name: "Previous-token head", short: "Previous", describe: "Looks mostly at the token just before." },
  { bit: ROLE_SELF, name: "Self-attending head", short: "Self", describe: "Looks mostly at its own position." },
  { bit: ROLE_SINK, name: "Sink head", short: "Sink", describe: "Puts most of its attention on the first token." },
  { bit: ROLE_CARRIES, name: "Carries the image", short: "Carries image", describe: "Zeroing it blurs which image is which." },
  { bit: ROLE_NAMES, name: "Names the image", short: "Names image", describe: "After an image, it promotes that image's label." },
];

export const rolesOf = (bits: number) => ROLES.filter((role) => (bits & role.bit) !== 0);
export const primaryRole = (bits: number) => ROLES.find((role) => (bits & role.bit) !== 0) ?? null;
export const PATTERN_NAMES = ["Sink", "Previous", "Self", "Induction", "Duplicate"] as const;
/** The thresholds the catalog names a pattern at. */
export const PATTERN_THRESHOLDS = [0.9, 0.5, 0.5, 0.3, 0.3] as const;

// ---------- ids

/** A sparse layer's routed experts, the units its experts tables list (a shared expert, where there is one, has no row:
 * its neurons are listed together as if it were one more, and its gate's reads are on the layer). */
export const expertCount = (model: ModelInfo) => (model.experts && model.expertWidth ? model.experts : 0);
/** The neurons an expert holds: `[first, count]`, expert `experts` being the shared expert's, past the routed ones'. */
export function expertSpan(model: ModelInfo, expert: number): [number, number] {
  const width = model.expertWidth ?? 0, routed = (model.experts ?? 0) * width;
  return expert < (model.experts ?? 0) ? [expert * width, width] : [routed, model.mlp - routed];
}
/** The expert a sparse layer's neuron belongs to. */
export const expertOf = (model: ModelInfo, neuron: number) => Math.min(Math.floor(neuron / (model.expertWidth ?? 1)), model.experts ?? 0);

// IDs, as addresses end: a unit (a neuron of some kind) in lower case, a block (what owns the weights its units are
// channels of) in upper case, named by the weights it owns (a9's call, 2026-12-18). 3.x and 4.0 wrote n, a and q for
// the units and h, e and k for the blocks, which `parseRefs` still reads.
/** An MLP neuron's ID: `mlp`, as an OV neuron's is `ov` and a QK neuron's `qk`. */
export const neuronId = (layer: number, neuron: number) => `L${layer}mlp${neuron}`;
/** A head's ID by its layer's kind: a softmax layer's Q head (a query head), a DeltaNet layer's V head (a value head,
 * owning its v, β, decay, gate and o). */
export const headId = (model: ModelInfo, layer: number, head: number) => `L${layer}${headLetter(model, layer)}${head}`;
/** An OV neuron's ID, n = head · width + channel. */
export const attnId = (layer: number, neuron: number) => `L${layer}ov${neuron}`;
/** An expert's ID: an MLP, the block its MLP neurons are channels of (`MLP`, as its MLP neurons are `mlp`). */
export const expertId = (layer: number, expert: number) => `L${layer}MLP${expert}`;
/** A QK neuron's ID, n = key head · width + channel. */
export const queryId = (layer: number, neuron: number) => `L${layer}qk${neuron}`;
/** A DeltaNet layer's key head, a QK head (it owns q and k, and holds the QK neurons; the V heads reading it share it). */
export const keyHeadId = (layer: number, head: number) => `L${layer}QK${head}`;

export type UnitRef = { unit: "neurons" | "heads" | "attn" | "query" | "experts"; layer: number; index: number } & {
  /** A QK head (a DeltaNet key head), `index` its number: it has no page of its own, and its address (/L21/QK9) opens
   * its QK neurons in it. */
  keyHead?: boolean;
  /** A pasted address of another model's unit names that model. */
  model?: ModelId;
};

/** A kind's letters as an ID or address writes them (a unit's in lower case, a block's in capitals) or as 3.x and 4.0
 * wrote them, each with what it is: an address reads them case by case (`mlp17` an MLP neuron, `MLP17` an expert). */
const ADDRESS_KINDS: Record<string, "mlp" | "ov" | "qk" | "head" | "QK" | "MLP"> = {
  mlp: "mlp", n: "mlp", ov: "ov", a: "ov", qk: "qk", q: "qk", Q: "head", V: "head", h: "head", QK: "QK", MLP: "MLP", e: "MLP",
};

/** What an ID or a pasted address names, in the model it names. Typed, an ID is read in any case: "L8 344", "l8/mlp344",
 * "8mlp344" an MLP neuron; "L20Q17", "l20 q17" a Q head (a softmax layer's), "L21V19" a V head (a DeltaNet layer's);
 * "L3ov17" an OV neuron; "L7qk440" a QK neuron; and 3.x's and 4.0's forms ("L8n344", 3.0's "L8·n344", "L20h17",
 * "L3a17", "L7q440" in a DeltaNet layer, "L24e17"). Where only case tells two apart, both, the one the case typed
 * names first: "L24mlp17" in a sparse layer is MLP neuron 17 and expert 17 (L24MLP17), "L21qk9" in a DeltaNet layer
 * QK neuron 9 and QK head 9 (L21QK9). A unit's address pasted whole is read as the router reads it, case and all, in
 * the model it names. Bare numbers ("3.14", "9/11", "1,000") are words, not IDs: an ID needs its L or its kind. A bare
 * k is no QK head's (its letter is QK; lower-case k is kept for K neurons). */
export function parseRefs(query: string, model: ModelInfo): UnitRef[] {
  const text = query.trim();
  // A unit's address pasted whole (this site's, or any path ending /L8/mlp344 or /L20/Q17), in the model it names.
  const path = text.match(/(?:^|\/)([^/?#\s]+)\/L(\d{1,2})\/(mlp|ov|qk|QK|MLP|[nhaeqQV])(\d{1,6})(?:[?#].*)?$/);
  if (path) {
    const id = path[1].toLowerCase();
    const named = id !== model.id && Object.hasOwn(MODELS, id) ? (id as ModelId) : undefined;
    const ref = refAt(named ? MODELS[named] : model, Number(path[2]), ADDRESS_KINDS[path[3]], path[3], Number(path[4]));
    return ref ? [{ ...ref, ...(named ? { model: named } : {}) }] : [];
  }
  const typed = text.match(/^l?\s*(\d{1,2})\s*[\s./·:,_-]?\s*(mlp|ov|qk|[nhaeqv])\s*(\d{1,6})$/i)
    // "L8 344": a layer and a number, an MLP neuron.
    ?? text.match(/^l\s*(\d{1,2})\s*[\s./·:,_-]\s*()(\d{1,6})$/i);
  if (!typed) return [];
  const layer = Number(typed[1]), index = Number(typed[3]), letters = typed[2], kind = letters.toLowerCase();
  if (layer >= model.layers) return [];
  // Read in any case: the letters' lower-case reading and their capitals' where both name something; the case typed first.
  const readings: ["mlp" | "ov" | "qk" | "head" | "QK" | "MLP", string][] =
    kind === "" || kind === "n" ? [["mlp", "mlp"]]
    : kind === "mlp" ? [["mlp", "mlp"], ["MLP", "MLP"]]
    : kind === "qk" ? [["qk", "qk"], ["QK", "QK"]]
    : kind === "ov" || kind === "a" ? [["ov", "ov"]]
    : kind === "q" ? [deltaNetAt(model, layer) ? ["qk", "q"] : ["head", "Q"]]
    : kind === "v" ? [["head", "V"]]
    : kind === "h" ? [["head", "h"]]
    : [["MLP", "e"]];
  if (letters !== kind && readings.length > 1) readings.reverse();
  return readings.map(([what, as]) => refAt(model, layer, what, as, index)).filter((ref): ref is UnitRef => ref !== null);
}
/** The first thing an ID or address names (`parseRefs`), or null. */
export const parseRef = (query: string, model: ModelInfo): UnitRef | null => parseRefs(query, model)[0] ?? null;

/** A unit or block at a layer, if the model has it: a head's letter must be its layer's (Q in a softmax layer, V in a
 * DeltaNet layer; 3.x's h is either). */
function refAt(model: ModelInfo, layer: number, what: "mlp" | "ov" | "qk" | "head" | "QK" | "MLP", letters: string, index: number): UnitRef | null {
  if (layer >= model.layers) return null;
  if (what === "head") {
    if ((letters === "Q" && deltaNetAt(model, layer)) || (letters === "V" && !deltaNetAt(model, layer))) return null;
    return index < model.heads ? { unit: "heads", layer, index } : null;
  }
  if (what === "ov") return index < attnAt(model, layer) ? { unit: "attn", layer, index } : null;
  if (what === "qk") return index < queryAt(model, layer) ? { unit: "query", layer, index } : null;
  if (what === "QK") return index < keyHeadsAt(model, layer) ? { unit: "query", layer, index, keyHead: true } : null;
  if (what === "MLP") return index < expertCount(model) ? { unit: "experts", layer, index } : null;
  return index < model.mlp ? { unit: "neurons", layer, index } : null;
}

// ---------- tokens and text

/** A token worth showing as a word: not a byte piece, whitespace or bare punctuation. */
export const wordy = (token: string) => !token.startsWith("\u0001") && /[\p{L}\p{N}]/u.test(token);

/** The first few tokens of a list for a summary: words first, or the raw tokens when a unit reads only punctuation. */
export function headline<T extends [string, ...unknown[]]>(list: T[], count = 5): T[] {
  const words = list.filter(([token]) => wordy(token));
  return (words.length ? words : list.filter(([token]) => !token.startsWith("\u0001"))).slice(0, count);
}

export function percent(value: number | undefined, digits = 0): string {
  if (value == null || !Number.isFinite(value)) return "–";
  const pct = value * 100;
  if (pct === 0) return "0%";
  if (pct < 0.001) return "<0.001%";
  // Firing rates are often hundredths of a percent: keep two significant figures there.
  if (pct < 1) return `${Number(pct.toPrecision(2))}%`;
  return `${pct.toFixed(digits)}%`;
}

/** A count with thousands separators. */
export const formatCount = (value: number) => value.toLocaleString("en-US");
