// The catalog the explorer reads, prebuilt by scripts/neurons/build from the neuron-lens catalogs, in the format
// scripts/catalog/FORMAT.md sets out: every kind of unit (units.ts) stored and read the same way. The dev server
// serves the local copy (catalog/<model>) at /data/<model>; the site reads each model's build from R2 at the data
// origin: the build catalog.json names is a manifest, <model>/<build>.json, from each of its files' paths to the object
// holding it, o/<hash of its contents> (scripts/catalog/upload.sh writes both). Neither ever changes, so a page reads
// one build throughout, a new one starts with the deploy that names it, and a file that a new build shares with an old
// one is the same object, sent once. A base model whose post-trained model is labelled (models.ts labelsFrom) shows that
// model's labels, ratings, easiest and search over its own evidence: the loaders below merge the two builds, so nothing
// above them knows.

import type { ContextLine } from "@stdlogits/logprob";
import catalog from "./catalog.json";
import { lensOf, type LensInfo, type Trust } from "./lenses";
import { MODELS, lineageFile, type ModelId, type ModelInfo, type Modality } from "./models";
import { atOf, countAt, syntheticAt, idOf, polesOf, type Facet, type Input, type NeuronSite, type Site } from "./units";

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
/** A model's build asked for ahead of its files: its manifest, which every one of them waits for. */
export const loadBuild = (model: ModelId) => dataUrl(model, "index.json");


// ---------- what a build holds

/** [token, variants merged into it, flags: 1 another lens names it too, 2 confirmed by measurement]. */
export type LensToken = [string, number, number];
/** A read as a layer lists it: its column (neuron-lens's, with `_z` its distinctive version) and its trust at this depth. */
export interface ReadInfo { col: string; trust: Trust }
export interface LensRead extends ReadInfo {
  /** What it is called on this unit, and what it shows. */
  lens: LensInfo;
  /** Mean top-8 score as a percentile of the layer's units of its kind (of all heads, for heads). */
  pct: number;
  tokens: LensToken[];
}
/** A label and the labeller's confidence in it, 0 to 1. */
export type Label = [text: string, confidence: number];
export type Labels = Partial<Record<Facet, Label>>;

/** The other position a unit's top firings turn on: where an OV neuron or a head looked, what a Q neuron found, what
 * found a K neuron, what wrote the slot a QK neuron's query read. */
export interface Elsewhere {
  tokens: [string, number][];
  /** Per context: how many tokens away, its share (signed for a slot's writer), and for a K neuron the head that asked. */
  at?: ([distance: number, share: number | null, head?: number] | null)[];
  /** The share of firings on its commonest token. */
  share?: number | null;
  /** The share of the attention that stayed at its own position. */
  self?: number | null;
}
/** One reading of a unit: its reads, and where and how hard it fires. */
export interface Side {
  reads: LensRead[];
  /** The stream at its firings. */
  stream?: LensRead[];
  /** Typical and largest firing, the share of tokens it fires on (overall, then web, Chinese, code, chat), and the share of firings past position 0. */
  act: { top: number; max: number; rate: number; slices: [number, number, number, number]; pos?: number };
  peaks: [string, number][];
  /** The tokens that come right after its top firings, and how many times. */
  next: [string, number][];
  /** Top firings: the text with the token marked ⟦ ⟧ and the position it turns on ⟪ ⟫, then its English and language when translated. */
  contexts: ContextLine[];
  drivers: [string, number][];
  elsewhere?: Elsewhere;
  silent: boolean;
  detector?: "token" | "next" | null;
  /** A QK neuron's side: the convolution's tap it reads most (0 its own token, 1 the one before, …), that tap's share of
   * its row, and its mean gate at its top firings (a key's write strength β, a query's own size). */
  lag?: number;
  tap?: number | null;
  gate?: number | null;
  /** A key that reads a step or two back: the tokens its summed drivers name, the token it holds. */
  holds?: LensToken[];
}
/** One sign of a neuron, or a head or expert whole (`pole` 0). A QK neuron's is its query, with its `key` beside it. */
export interface Pole extends Side {
  pole: 1 | -1 | 0;
  labels: Labels;
  score: number;
  key?: Side;
  /** Cosines among its own rows: its write with what it reads (an MLP neuron's gate and up sides, an OV neuron's value
   * and gate), a QK neuron's query with its key. */
  cos?: { gate?: number | null; up?: number | null; value?: number | null; key?: number | null };
  /** How much its write amplifies what it reads, how much it adds off it, and over how many firings. */
  flow?: [number | null, number | null, number];
  /** An OV neuron: how much of its gate row is its head's shared direction. */
  gateShared?: number | null;
  /** What a K or Q neuron is matched with, and what a head's own firings were read through: its record's links. */
  wire?: Wire;
  /** A K neuron: how much the average query pulls toward it, whatever is asked. */
  beta?: number | null;
  shape?: { kurtPct: number; skew: number; kind: "predicts" | "suppresses" | null };
  /** Gemma 4: what the pole responds to in images and sound. */
  media?: Partial<Record<Modality, PoleMedia>>;
}
/** A synthetic unit's direction: whether it carries anything (the last few of a head's may not), how well a fit to half of the
 * data finds it again (0 to 1), how heavy its tails are, and whether position turns it (a rotary dimension). */
export interface Fit { live: boolean; stability: number | null; kurtosis: number | null; rotary?: boolean }
export interface HeadFacts {
  /** The KV or QK head it reads through. */
  kv: number;
  /** Attention to position 0, the previous token and itself; induction and duplicate-token scores on repeated text. */
  pattern: [number, number, number, number, number];
  roles: number;
  /** Copying scores of its OV map; its QK diagonal's median with the query through the S-lens and (from L1) the R-lens;
   * how well QK·S ranks what it attends to in real text, and what OV·R copies. */
  copy: { ovR: number | null; ovS: number | null; selfS: number | null; selfR: number | null; qkOv: number | null; qkCtx: number | null };
  /** As the key: tokens it attends to most. */
  keys: [string, number][];
  /** Share of top firings on one query token, and on one attended token. */
  modes: [number, number];
  firings?: number;
  media?: Record<Modality, HeadMedia>;
}
export interface ExpertFacts {
  /** The share of tokens the router sends it, overall and by corpus, and its mean routing weight there. */
  routed: number;
  routedSlices: [number, number, number, number];
  weight: number;
  copy: { ovR: number | null; ovS: number | null };
  /** Tokens where the router weighs it most. */
  routes: [string, number][];
  /** Share of top firings on one token, and before one next token. */
  modes: [number, number];
  firings?: number;
}
/** A unit. `early`: read before its model's vocabulary was in, so its tokens' texts are blank: everything else, its
 * labels, numbers and firings, is as it will be. */
export interface Detail {
  site: Site;
  layer: number;
  unit: number;
  poles: Pole[];
  fit?: Fit;
  /** A shared expert's MLP neuron: what opens the expert. */
  sharedGate?: LensRead[];
  head?: HeadFacts;
  expert?: ExpertFacts;
  early?: true;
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
/** Reading the media against an even spread; attention within it and to its neighbours; zeroing it, the z of what it costs the right label; the right class's mean percentile in its output, and that score's q. */
export interface HeadMedia { read: number | null; within: number | null; nbr: number | null; content: number | null; write: number | null; writeQ: number | null }


/** A neuron as its layer lists it: its signs' titles with their confidences (0–100), and how sure the labeller was of it. */
export interface Row { site: NeuronSite; layer: number; unit: number; plus: string; minus: string; plusConf: number; minusConf: number; score: number; flags: number }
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

/** A head or an expert as the atlas lists it. */
export interface BlockRow {
  site: "head" | "expert"; layer: number; unit: number; labels: Labels; score: number;
  /** The tokens it peaks on, before it is labelled. */
  title?: string;
  /** A head's. */
  kv?: number; roles?: number; pattern?: HeadFacts["pattern"];
  /** An expert's. */
  routed?: number; weight?: number; rate?: number;
}

type Header = { reads: ReadInfo[]; stream: ReadInfo[] };
export interface LayerSite extends Header {
  units: number;
  blocks: number;
  /** Bytes to a unit's record of links.bin, and whether its − signs' are a file of their own. */
  record: number;
  split?: true;
  key?: Header;
  /** Shares of its poles, and `conf` the labeller's mean confidence in their title labels. */
  stats: { silent: number; detector?: number; conf: number; image?: number; audio?: number };
  /** A sparse layer's gated shared expert, and the first of its MLP neurons. */
  shared?: { first: number; header: ReadInfo[]; reads: RawRead[] };
}
export interface SiteIndex { labelled: boolean; layers: (LayerSite | null)[]; easiest: Row[] }
export interface CatalogIndex {
  format: 5;
  model: string;
  id: ModelId;
  docBlock: number;
  labelled: boolean;
  media: Modality[];
  relations: Relation[];
  sites: Partial<Record<Site, SiteIndex>>;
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
/** A posting, a uint32: the unit's number, the word's weight for it, and whether the word is in its title. A word's
 * postings come best first. */
export const POSTING = { id: 2 ** 24 - 1, weightShift: 24, weightMask: 15, said: 1 << 28 } as const;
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
// A detail as stored, its tokens still ids: what is shown before the vocabulary is in and what is shown after are
// both made from one read of it.
const raws = recent(12);
const layers = recent(6);
const docs = recent(64);

const fetchJson = async <T>(model: ModelId, name: string) => fetch(await dataUrl(model, name)).then((response) => {
  if (!response.ok) throw new Error(`${name}: ${response.status}`);
  return response.json() as Promise<T>;
});
const load = <T>(model: ModelId, name: string) => memo(`${model}/${name}`, () => fetchJson<T>(model, name));
/** A file several builds hold as one object (a family's models share a vocabulary: six objects for the 46 models),
 * read and parsed once for all of them, by its address. Only for what nothing changes once read. */
const loadShared = <T>(model: ModelId, name: string) => memo(`${model}/${name}`, async () => {
  const url = await dataUrl(model, name);
  return memo(`@${url}`, () => fetch(url).then((response) => {
    if (!response.ok) throw new Error(`${name}: ${response.status}`);
    return response.json() as Promise<T>;
  }));
});

const pad = (value: number, width = 2) => String(value).padStart(width, "0");

type RawToken = number | [number, number, number];
type RawRead = [number, RawToken[]];
type RawPairs = [number, number][];
type RawMedia = Omit<PoleMedia, "write" | "writeZ"> & { write: RawToken[]; writeZ: RawToken[] };
export type RawSide = Omit<Side, "reads" | "stream" | "drivers" | "holds"> & { reads: RawRead[]; stream?: RawRead[]; drivers: RawPairs; holds?: RawToken[] };
export type RawPole = Omit<Pole, keyof Side | "key" | "media"> & RawSide & { key?: RawSide; media?: Partial<Record<Modality, RawMedia>> };
export type RawDetail = Omit<Detail, "site" | "layer" | "poles" | "sharedGate" | "early" | "head" | "expert"> & {
  poles: RawPole[]; head?: Omit<HeadFacts, "keys"> & { keys: RawPairs }; expert?: Omit<ExpertFacts, "routes"> & { routes: RawPairs };
};

// Details name tokens by id; vocab.json decodes every id once.
/** The vocabularies read so far. */
const vocabRead = new Map<ModelId, string[]>();
const loadVocab = (model: ModelId) => memo(`${model}/vocab`, async () => {
  const vocab = await loadShared<string[]>(model, "vocab.json");
  vocabRead.set(model, vocab);
  return vocab;
});
// A unit's detail can be asked for `early`: made as soon as its record is in, without waiting for the vocabulary (a
// megabyte, where the record is a few kB), its tokens' texts blank and itself marked `early`; the explorer shows that
// until the whole one arrives. Once the vocabulary has been read there is nothing to be early for, and the whole
// detail is what comes back. `words` below is the vocabulary on its way, or null for an early detail.
const NO_VOCAB: string[] = [];
const earlyFor = (model: ModelId, early: boolean) => early && !vocabRead.has(model);
const tokensOf = (raw: RawToken[], vocab: string[]): LensToken[] =>
  raw.map((t) => (typeof t === "number" ? [vocab[t] ?? "", 1, 0] : [vocab[t[0]] ?? "", t[1], t[2]]));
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
/** Whose labels a layer's units of a kind show, when not their own. Post-training keeps every unit's index, so a base
 * model's are its post-trained model's, unit for unit; a synthetic unit's index is its own model's fit, and lends to none. */
export const lenderOf = (model: ModelId, site: Site, layer: number) => (syntheticAt(MODELS[model], site, layer) ? null : lender(model));

const ownIndex = (model: ModelId) => load<CatalogIndex>(model, "index.json");
/** The model's index; a borrower's with the lender's easiest and its layers' label confidence. */
export const loadIndex = (model: ModelId): Promise<CatalogIndex> => {
  const from = lender(model);
  if (!from) return ownIndex(model);
  return memo(`${model}/index+`, async () => {
    const [own, lent] = await Promise.all([ownIndex(model), ownIndex(from)]);
    const sites = Object.fromEntries((Object.entries(own.sites) as [Site, SiteIndex][]).map(([site, mine]): [Site, SiteIndex] => {
      const theirs = lent.sites[site];
      if (!theirs?.labelled) return [site, mine];
      const lends = (layer: number) => lenderOf(model, site, layer) !== null;
      return [site, {
        labelled: true,
        easiest: [...mine.easiest.filter((row) => !lends(row.layer)), ...theirs.easiest.filter((row) => lends(row.layer))],
        layers: mine.layers.map((layer, l) => (layer && lends(l) && theirs.layers[l] ? { ...layer, stats: { ...layer.stats, conf: theirs.layers[l].stats.conf } } : layer)),
      }];
    }));
    return { ...own, labelled: true, labelsFrom: from, sites };
  });
};
/** A borrower's terms are its lender's: they translate the labels as well as the tokens (one tokenizer). */
export const loadTerms = (model: ModelId) => load<Terms>(labelled(model), "terms.json");

type RawRow = [plus: string, minus: string, score: number, flags: number, plusConf: number, minusConf: number];
const WRITES_FLAGS = FLAG_PLUS_WRITES | FLAG_MINUS_WRITES; // which label is each sign's title
const ownRows = async (model: ModelId, site: NeuronSite, layer: number) =>
  (await fetchJson<{ rows: RawRow[] }>(model, `${site}/L${pad(layer)}/rows.json`)).rows
    .map(([plus, minus, score, flags, plusConf, minusConf], unit): Row => ({ site, layer, unit, plus, minus, plusConf, minusConf, score, flags }));
/** Every neuron of a kind in a layer, by its number; a borrower's with the lender's titles, score and confidences, and
 * its own flags but for which label each title is. */
export const loadRows = (model: ModelId, site: NeuronSite, layer: number) => layers(`${model}/rows:${site}:${layer}`, async () => {
  const from = lenderOf(model, site, layer);
  const [own, lent] = await Promise.all([ownRows(model, site, layer), from ? ownRows(from, site, layer) : null]);
  return lent ? own.map((row, i) => ({ ...row, ...lent[i], flags: (row.flags & ~WRITES_FLAGS) | (lent[i].flags & WRITES_FLAGS) })) : own;
});
const ownBlocks = (model: ModelId, site: "head" | "expert") => load<{ rows: BlockRow[] }>(model, `${site}/rows.json`);
/** Every head's or expert's row; a borrower's with the lender's labels and score. */
export const loadBlocks = (model: ModelId, site: "head" | "expert") => memo(`${model}/blocks:${site}`, async () => {
  const from = lender(model);
  const [own, lent] = await Promise.all([ownBlocks(model, site), from ? ownBlocks(from, site) : null]);
  const theirs = new Map(lent?.rows.map((row) => [`${row.layer}:${row.unit}`, row]));
  return own.rows.map((row): BlockRow => {
    const t = theirs.get(`${row.layer}:${row.unit}`);
    return { ...row, site, ...(t ? { labels: t.labels, score: t.score, title: t.title } : {}) };
  });
});
/** How strongly the atlas draws each unit, a byte each, per layer (none where a layer has no units of the kind), and the
 * score the bytes are scaled to: labelled, how sure the labeller was (`by: "labels"`); before that, how often it fires. */
export interface Scores { top: number; by: "labels" | "firings"; layers: Uint8Array[] }
export const loadScores = (model: ModelId, site: NeuronSite) => memo(`${model}/scores:${site}`, async (): Promise<Scores> => {
  const read = async (from: ModelId) => {
    const { top, by, layers } = await load<{ top: number; by: Scores["by"]; layers: string[] }>(from, `${site}/scores.json`);
    return { top, by, layers: layers.map(decodeScores) };
  };
  const from = lender(model), lends = MODELS[model].shape.map((_, layer) => from !== null && lenderOf(model, site, layer) !== null);
  if (!from || !lends.includes(true)) return read(model);
  if (!lends.includes(false)) return read(from);
  const [own, lent] = await Promise.all([read(model), read(from)]);
  return { ...lent, layers: lent.layers.map((bytes, layer) => (lends[layer] ? bytes : own.layers[layer])) };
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

/** A neuron's counterpart across its model's pruning, or null where the model has none (or the lineage build holds no
 * file for its kind): its record, by range. OV and QK neurons keep their indices (heads and channels kept whole and in
 * order), so their records add how sure that is; a synthetic unit is its own model's and has none. */
export async function loadLineage(model: ModelId, site: NeuronSite, layer: number, unit: number): Promise<Lineage | null> {
  const info = MODELS[model];
  if (!(local || "lineage" in builds) || !(info.prunedFrom || info.prunedInto) || syntheticAt(info, site, layer)) return null;
  const url = await dataUrl("lineage", `${lineageFile(model)}/${site}.bin`).catch(() => null);
  if (!url) return null;
  let at = unit;
  for (let l = 0; l < layer; l += 1) at += countAt(info, site, l);
  const bytes = new DataView(await range(url, at * LINEAGE_RECORD, LINEAGE_RECORD));
  const other = bytes.getUint16(0, true);
  const status = LINEAGE_STATUS[bytes.getUint8(2)];
  return status ? { neuron: other === 0xffff ? null : other, status } : null;
}

const inflated = (bytes: ArrayBuffer) => new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate"))).text();

// ---------- connections: a record per sign (links.bin)

/** What a link is: a direct push between weights, a share of a firing in context, firing together, an OV neuron's read
 * through the K, Q or QK neurons that chose where it looked, those neurons' own feeding of it, and a K neuron with a Q
 * neuron, by the weight that pairs them and by the matches they made. */
export type Relation = `${"weight" | "driven" | "with"}:${Input}` | "weight:out" | "driven:out" | "through" | "feeds" | "pairs" | "matches";
/** One connection: the other unit's number, its value and its second value (NaN where it has none), and the input it
 * arrives through at whichever end receives it. */
export interface Link { id: number; value: number; aux: number; input: Input }
/** The share of a unit's input from MLP neurons, attention and the embedding. */
export type Mix = [number, number, number];
export interface Wire {
  /** The unit's clearest label, shortened, and its confidence 0–100. */
  title: string;
  conf: number;
  /** The title is what it writes, not what it fires on. */
  writes: boolean;
  silent: boolean;
  /** What each of its inputs is made of, in context. */
  mix: Partial<Record<Input, Mix>>;
  links: Partial<Record<Relation, Link[]>>;
  /** Where its unit's detail is: a units pack, an offset and a length. */
  detail: [number, number, number];
}
export const linksOf = (wire: Wire | null | undefined, relation: Relation): Link[] => wire?.links[relation] ?? [];

const INPUTS: readonly Input[] = ["read", "v", "g", "k", "q", "o", "r"];
const TITLE = { at: 16, bytes: 110 };
const SHARES_AT = 128;
const LINK_BYTES = 8;
const ID_BITS = 24;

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

/** A record as stored (links.bin): `relations` the build's, `inputs` the kind's (RECORD_INPUTS). */
export function wireOf(buffer: ArrayBuffer, relations: readonly Relation[], inputs: readonly Input[]): Wire {
  const view = new DataView(buffer), bytes = new Uint8Array(buffer);
  let end = TITLE.at;
  while (end < TITLE.at + TITLE.bytes && bytes[end] !== 0) end += 1;
  const groups = bytes[12], shares = bytes[13], f16 = (at: number) => half(view.getUint16(at, true));
  const mix: Wire["mix"] = {};
  for (let i = 0; i < shares; i += 1) { const at = SHARES_AT + 6 * i; mix[inputs[i]] = [f16(at), f16(at + 2), f16(at + 4)]; }
  const directory = SHARES_AT + 6 * shares;
  const links: Wire["links"] = {};
  let at = Math.ceil((directory + 2 * groups) / 4) * 4;
  for (let g = 0; g < groups; g += 1) {
    const list: Link[] = [];
    for (let n = bytes[directory + 2 * g + 1]; n > 0; n -= 1, at += LINK_BYTES) {
      const word = view.getUint32(at, true);
      list.push({ id: word % 2 ** ID_BITS, input: INPUTS[word >>> ID_BITS], value: f16(at + 4), aux: f16(at + 6) });
    }
    links[relations[bytes[directory + 2 * g]]] = list;
  }
  return {
    title: utf8.decode(bytes.subarray(TITLE.at, end)), conf: bytes[0], writes: (bytes[1] & 1) !== 0, silent: (bytes[1] & 2) !== 0,
    mix, links, detail: [view.getUint16(2, true), view.getUint32(4, true), view.getUint32(8, true)],
  };
}

/** The inputs a record gives shares for, in order: a kind's own (an OV neuron's gate only where its layer is gated, and
 * so has one). */
export const RECORD_INPUTS: Record<Site, readonly Input[]> = { mlp: ["read"], ov: ["v", "g"], qk: ["k", "q"], k: ["k"], q: ["q"], head: ["v", "q", "k"], expert: ["o", "r"] };

function ownWire(model: ModelId, id: number, early: boolean) {
  const key = `${model}/wire:${id}`;
  if (!early) promote(key);
  return records(key, async () => {
    if (early) ahead.add(key);
    const { sites, relations } = await ownIndex(model);
    const { site, layer, unit, pole } = atOf(MODELS[model], id), meta = sites[site]?.layers[layer];
    if (!meta) throw new Error(`${model} has no ${site} at L${layer}`);
    const apart = !!meta.split && pole < 0;
    const url = await dataUrl(model, `${site}/L${pad(layer)}/links${apart ? "-1" : ""}.bin`);
    const at = (unit + (pole < 0 && !apart ? meta.units : 0)) * meta.record;
    return wireOf(await range(url, at, meta.record, early ? key : undefined), relations, RECORD_INPUTS[site]);
  });
}
/** A unit's record, by its number: its title, where its detail is, and its connections; a borrower's with the lender's
 * title. `ahead`: not needed yet, so it waits for what is. */
export function loadWire(model: ModelId, id: number, ahead = false): Promise<Wire> {
  const { site, layer, unit, pole } = atOf(MODELS[model], id), from = lenderOf(model, site, layer);
  if (!from) return ownWire(model, id, ahead);
  const [mine, theirs] = [ownWire(model, id, ahead), ownWire(from, idOf(MODELS[from], site, layer, unit, pole), ahead)];
  return records(`${model}/wire+:${id}`, async () => {
    const [m, t] = await Promise.all([mine, theirs]);
    return { ...m, title: t.title, conf: t.conf, writes: t.writes };
  });
}

// ---------- a unit's detail

const readsOf = (site: Site, header: ReadInfo[], raw: RawRead[], vocab: string[], side?: "k" | "q"): LensRead[] =>
  header.map((info, i) => ({ ...info, lens: lensOf(site, info.col, side), pct: raw[i]?.[0] ?? 0, tokens: tokensOf(raw[i]?.[1] ?? [], vocab) }));
const sideOf = (site: Site, header: Header, raw: RawSide, vocab: string[], side?: "k" | "q"): Side & { stream: LensRead[] | undefined; holds: LensToken[] | undefined } => ({
  ...raw,
  reads: readsOf(site, header.reads, raw.reads, vocab, side),
  stream: raw.stream ? readsOf(site, header.stream, raw.stream, vocab, side) : undefined,
  drivers: pairsOf(raw.drivers, vocab),
  holds: raw.holds ? tokensOf(raw.holds, vocab) : undefined,
});

/** A unit's detail as stored, its tokens still ids (a lender's is read only for its labels and scores). */
const rawDetail = (model: ModelId, site: Site, layer: number, unit: number) => raws(`${model}/${site}:${layer}:${unit}`, async (): Promise<RawDetail | null> => {
  const [pack, offset, length] = (await ownWire(model, idOf(MODELS[model], site, layer, unit), false)).detail;
  if (!length) return null;
  return JSON.parse(await inflated(await range(await dataUrl(model, `${site}/L${pad(layer)}/units-${pad(pack)}.bin`), offset, length))) as RawDetail;
});
/** One unit's detail, from where its record says it is; a borrower's with its lender's labels and scores. A lender's read
 * that fails fails the whole detail (and so is asked again), rather than leave the unit with its own labels drawn as
 * lent. */
export const loadDetail = (model: ModelId, site: Site, layer: number, unit: number, early = false): Promise<Detail | null> =>
  earlyFor(model, early) ? detailOf(model, site, layer, unit, null) : details(`${model}/${site}:${layer}:${unit}`, () => detailOf(model, site, layer, unit, loadVocab(model)));
/** The kinds whose pages list neurons they are matched with. */
const LISTED: readonly Site[] = ["k", "q", "head"];
async function detailOf(model: ModelId, site: Site, layer: number, unit: number, words: Promise<string[]> | null): Promise<Detail | null> {
  const from = lenderOf(model, site, layer);
  const wires = LISTED.includes(site) ? Array.from({ length: polesOf(MODELS[model], site) }, (_, i) => ownWire(model, idOf(MODELS[model], site, layer, unit, i ? -1 : 1), false)) : [];
  const [index, raw, lent, read, ...linked] = await Promise.all([ownIndex(model), rawDetail(model, site, layer, unit), from ? rawDetail(from, site, layer, unit) : null, words, ...wires]);
  const meta = index.sites[site]?.layers[layer];
  if (!raw || !meta) return null;
  const vocab = read ?? NO_VOCAB, { shared } = meta;
  return {
    ...raw, site, layer,
    ...(read ? {} : { early: true as const }),
    ...(shared && unit >= shared.first ? { sharedGate: readsOf(site, shared.header, shared.reads, vocab) } : {}),
    ...(raw.head ? { head: { ...raw.head, keys: pairsOf(raw.head.keys, vocab) } } : {}),
    ...(raw.expert ? { expert: { ...raw.expert, routes: pairsOf(raw.expert.routes, vocab) } } : {}),
    poles: raw.poles.map((pole, i): Pole => ({
      ...pole,
      ...sideOf(site, meta, pole, vocab, site === "qk" ? "q" : undefined),
      key: pole.key && meta.key ? sideOf(site, meta.key, pole.key, vocab, "k") : undefined,
      ...(lent ? { labels: lent.poles[i].labels, score: lent.poles[i].score } : {}),
      media: mediaOf(pole.media, vocab),
      wire: linked[i],
    })),
  } as Detail;
}
/** A unit's labels, a sign each, read without its reads and so without the vocabulary they need: what the About page
 * shows of its specimens. */
export const loadLabels = async (model: ModelId, site: Site, layer: number, unit: number): Promise<Labels[] | null> =>
  (await rawDetail(lenderOf(model, site, layer) ?? model, site, layer, unit))?.poles.map((pole) => pole.labels) ?? null;

// ---------- tokens (findings §28): each kept token's embedding row read forward, its unembedding row read back

/** The kept tokens, most often seen first, with how often. */
export interface TokenIndex { ids: Int32Array; counts: Int32Array; block: number }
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
  const file = await fetchJson<{ ids: number[]; counts: number[]; block: number }>(model, "tokens/index.json");
  return { ids: Int32Array.from(file.ids), counts: Int32Array.from(file.counts), block: file.block };
});
type RawTokenRow = [number, number, RawToken[], RawToken[], RawToken[], RawToken[]];
/** A kept token, from its block; null for a token the catalog doesn't keep. */
export async function loadToken(model: ModelId, id: number): Promise<TokenDetail | null> {
  const [index, vocab] = await Promise.all([loadTokenIndex(model), loadVocab(model)]);
  const name = `tokens/b${pad(Math.floor(id / index.block), 3)}.json`;
  // (One that doesn't load isn't kept, so that asking again reads it again.)
  const file = await docs(`${model}/${name}`, () => fetchJson<{ first: number; tokens: RawTokenRow[] }>(model, name)).catch(() => ({ first: 0, tokens: [] as RawTokenRow[] }));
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

// ---------- heads

export const ROLE_INDUCTION = 1;
export const ROLE_DUPLICATE = 2;
export const ROLE_PREVIOUS = 4;
export const ROLE_SELF = 8;
export const ROLE_SINK = 16;
export const ROLE_CARRIES = 32;
export const ROLE_NAMES = 64;

/** What a unit is, in the words a title gives it: a head by the surer of its card's two labels, a QK, K or Q neuron by both
 * ends of its match, any other by what it fires on. Empty where it isn't labelled. */
export function titled(model: ModelInfo, site: Site, labels: Labels): string {
  const said = (facet: Facet) => labels[facet]?.[0] ?? "";
  if (site === "head") {
    const [a, b] = model.headCard.map((facet) => labels[facet] ?? ["", 0] as const);
    return (b[1] > a[1] ? b : a)[0];
  }
  const [fires, attends] = [said("fires"), said("attends")];
  if (site !== "qk" && site !== "k" && site !== "q") return fires;
  if (!fires && !attends) return "";
  return site === "qk" ? `${attends || "…"} → ${fires || "…"}` : `${fires || "…"} ${site === "k" ? "→" : "←"} ${attends || "…"}`;
}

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
