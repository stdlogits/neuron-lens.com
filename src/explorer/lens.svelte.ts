// The explorer's state. The address is the whole of where the viewer is (model, unit, layer, the
// neuron or head, and whether a unit shows among every unit of its tab or in its head or expert); this class reads it from the
// router, loads what that place needs, and changes it only by going to another address. The side read
// and the search's matches are the only state outside the address.
import { getContext, setContext, untrack } from "svelte";
import {
  attnId, expertId, expertOf, expertSpan, headId, loadAttn, loadAttnRows, loadAttnScores, loadBuild, loadExpertIndex, loadExpertLayer, loadHeadIndex,
  loadHeadLayer, loadIndex, loadLayerIndex, loadLineage, loadNeuron, loadQuery, loadQueryRows, loadQueryScores, loadScores, loadToken, loadTokenIndex,
  loadVocabulary, neuronId, queryId, kqId, loadKQ, loadKQRows, loadKQScores, type KQDetail, type KQUnit,
  type AttnDetail, type AttnScores, type CatalogIndex, type ExpertDetail, type ExpertRow, type HeadDetail, type HeadRow, type IndexRow, type Lineage,
  type NeuronDetail, type QueryDetail, type QueryScores, type TokenDetail, type TokenIndex, type Unit,
} from "../lib/data";
import { DEFAULT_MODEL, MODELS, MODEL_ORDER, attnAt, attnTotal, bandOf, depthColor, depthColor2, keyHeadsAt, knAt, kvHeadsAt, qnAt, queryAt, queryTotal, traced, type ModelId, type ModelInfo } from "../lib/models";
const isKQ = (unit: Unit): unit is KQUnit => unit === "kn" || unit === "qn";
import { go, href, router, type ExploreRoute } from "../lib/router.svelte";
import { setTermsModel } from "../lib/translate.svelte";
import { HOME_TITLE, SITE_NAME } from "../lib/site";
import { dropSnapshot, showSnapshot } from "../lib/snapshot";

/** The title the page arrived with (index.html's, or for a unit the one scripts/site/unfurl.js wrote). */
const ARRIVED = typeof document === "undefined" ? "" : document.title;
const bytes = (text: string) => new TextEncoder().encode(text).length;
/** Cut to a number of UTF-8 bytes at a word's end, as scripts/site/unfurl.js's cut does, so a title reads the same
 * written there for readers that run no script and here. */
function clip(text: string, most: number) {
  if (bytes(text) <= most) return text;
  let out = "", room = most - bytes("…");
  for (const character of text) {
    if ((room -= bytes(character)) < 0) break;
    out += character;
  }
  const words = /^\s/.test(text.slice(out.length)) ? out : out.replace(/\s+\S*$/, "");
  return `${(bytes(words) >= 0.7 * most ? words : out).replace(/[\s;:,.(]+$/, "")}…`;
}

/** Search matches, as "layer:index" keys (a token's by its id), lit up on the atlas and the tokens' field. */
export interface Matches { neurons: Set<string>; heads: Set<string>; attn: Set<string>; query: Set<string>; kn: Set<string>; qn: Set<string>; experts: Set<string>; tokens: Set<number>; /** The best match's layer, where the atlas's light spreads from. */ from?: number }
export const noMatches = (): Matches => ({ neurons: new Set(), heads: new Set(), attn: new Set(), query: new Set(), kn: new Set(), qn: new Set(), experts: new Set(), tokens: new Set() });
export const anyMatch = (m: Matches) => m.neurons.size + m.heads.size + m.attn.size + m.query.size + m.kn.size + m.qn.size + m.experts.size + m.tokens.size > 0;
export const matchKey = (layer: number, index: number) => `${layer}:${index}`;
/** The tab a unit's kind sits under: experts with the neurons they hold, OV neurons and QK neurons with their
 * heads. */
/** How long a unit read before its vocabulary waits for the vocabulary before it is shown without it (ms). */
const EARLY_GRACE = 250;
const graced = () => new Promise<true>((done) => setTimeout(() => done(true), EARLY_GRACE));
export type Tab = "neurons" | "heads" | "tokens";
export const tabOf = (unit: Unit): Tab => (unit === "experts" ? "neurons" : unit === "attn" || unit === "query" || unit === "kn" || unit === "qn" ? "heads" : unit);
/** A tab's scope: All (its every unit; on a gated model's Attention tab, each layer's finest: its QK neurons and
 * OV neurons, or its heads where it has neither), or its experts or heads (`group`), each opening its units under
 * the atlas. */
export type Scope = "all" | "group";
/** A head or expert as the level above its units: its members are units `first` to `first + count − 1` of the layer, and
 * `member` the one of them shown (null when the head or expert itself is). A key head (`key`) holds a DeltaNet layer's
 * QK neurons, which every head reading it shares: `head` is the head the atlas picks out for it. */
export interface Group { kind: "head" | "expert" | "key" | "kv" | "qhead"; layer: number; index: number; first: number; count: number; member: number | null; head?: number; readers?: number[] }

export class Lens {
  // ---------- where the viewer is

  readonly route = $derived<ExploreRoute>(router.route.page === "explore" ? router.route : { page: "explore", model: DEFAULT_MODEL, layer: null, unit: "neurons", index: null, group: false });
  readonly modelId = $derived<ModelId>(this.route.model);
  /** The model's catalog index (declared here, as the level shown depends on it). */
  index = $state.raw<CatalogIndex | null>(null);
  readonly model = $derived<ModelInfo>(MODELS[this.modelId]);
  /** Whether the model is sparse, so that its experts are units of their own. */
  readonly expertPages = $derived<boolean>(!!this.model.experts);
  /** The level shown. */
  readonly unit = $derived<Unit>(this.route.unit);
  readonly tab = $derived<Tab>(tabOf(this.unit));
  readonly layer = $derived<number>(this.route.layer ?? this.model.start[this.unit]);
  /** Whether the viewer is in the Attention tab's All, kept for a head that both its scopes draw. A head's address
   * opened afresh is in Heads, as it always was. */
  private inAll = $state(false);
  /** The tab's second scope, beside All: a sparse model's experts (Neurons) or a gated model's heads (Heads), each
   * opening its units under the atlas. An ungated model's heads are its Attention tab's All, and so are a gated model's
   * at a layer with no OV neurons (Olmo Hybrid's softmax layers), which both scopes draw: there the scope is the
   * one the viewer was in (`inAll`), as the side being read is kept outside the address. */
  readonly grouped = $derived<boolean>(
    this.unit === "experts" || (this.unit === "heads" && !!this.model.attn && !(this.inAll && !attnAt(this.model, this.layer)))
    || ((this.unit === "neurons" || this.unit === "attn" || this.unit === "query" || isKQ(this.unit)) && this.route.group));
  readonly scope = $derived<Scope>(this.grouped ? "group" : "all");
  /** The unit's connections, full screen. */
  readonly graphOpen = $derived<boolean>(this.route.index !== null && this.route.graph === true);
  readonly band = $derived(bandOf(this.model, this.layer));
  /** The accent: a layer's place on the depth ramp, on Logprob's second ramp (brass) for a K or Q neuron. */
  readonly tint = $derived(isKQ(this.unit) ? depthColor2(this.model, this.layer) : depthColor(this.model, this.layer));
  /** Gemma 4's every sixth layer attends globally; the rest within a window. */
  readonly globalLayer = $derived(this.model.globalLayers.includes(this.layer));

  // ---------- what has loaded (each tagged with the model it belongs to)

  heads = $state.raw<HeadRow[] | null>(null);
  /** Per layer, one byte per neuron, its legibility 0–255 (the MLP tab's All). */
  scores = $state.raw<Uint8Array[] | null>(null);
  /** The same for OV neurons (the Attention tab's All on a gated model). */
  attnScores = $state.raw<{ model: ModelId; scores: AttnScores } | null>(null);
  /** Every neuron of the current layer. */
  layerRows = $state.raw<{ model: ModelId; layer: number; rows: IndexRow[] } | null>(null);
  neuron = $state<{ model: ModelId; layer: number; n: number; detail: NeuronDetail } | null>(null);
  /** The selected neuron's counterpart across its model's pruning (a pruned model's parent, a parent's child), by its key. */
  lineage = $state<{ key: string; link: Lineage | null } | null>(null);
  headLayer = $state<{ model: ModelId; layer: number; heads: HeadDetail[] } | null>(null);
  /** A sparse model's experts, every layer's, and the current layer's details. */
  experts = $state.raw<{ model: ModelId; rows: ExpertRow[] } | null>(null);
  expertLayer = $state<{ model: ModelId; layer: number; experts: ExpertDetail[] } | null>(null);
  /** Every OV neuron of the current layer, and the selected one's detail. */
  attnRows = $state.raw<{ model: ModelId; layer: number; rows: IndexRow[] } | null>(null);
  attnUnit = $state<{ model: ModelId; layer: number; n: number; detail: AttnDetail } | null>(null);
  /** A DeltaNet model's QK neurons: every one's shade (the Query scope's field), the current layer's, and the
   * selected one's detail. */
  queryScores = $state.raw<{ model: ModelId; scores: QueryScores } | null>(null);
  queryRows = $state.raw<{ model: ModelId; layer: number; rows: IndexRow[] } | null>(null);
  queryUnit = $state<{ model: ModelId; layer: number; n: number; detail: QueryDetail } | null>(null);
  /** A softmax layer's K or Q neurons (each kind's, as a page names the other's), and the selected one's detail. */
  kqRows = $state.raw<Record<KQUnit, { model: ModelId; layer: number; rows: IndexRow[] } | null>>({ kn: null, qn: null });
  kqUnit = $state<{ model: ModelId; layer: number; kind: KQUnit; n: number; detail: KQDetail } | null>(null);
  /** Every K and Q neuron's shade (the Attention tab's All, at its softmax layers). */
  kqScores = $state.raw<{ model: ModelId; kn: QueryScores; qn: QueryScores } | null>(null);
  /** The kept tokens by how often they're seen, and the selected one. */
  tokenIndex = $state.raw<{ model: ModelId; index: TokenIndex } | null>(null);
  token = $state<{ model: ModelId; id: number; detail: TokenDetail | null } | null>(null);
  /** The catalog itself failed to load. */
  failed = $state(false);
  /** Loads that failed, each by what it asked for (`model/L8/mlp344`, `model/L8/heads`, …). A failure
   * shows only while the viewer is still where it was asked for, so a late one can't mark another. */
  failures = $state<string[]>([]);

  // ---------- state outside the address

  matches = $state<Matches>(noMatches());
  /** The search result being looked at (arrowed to or pointed at): the atlas picks out its bar. */
  peek = $state<{ unit: Unit; layer: number; index: number } | null>(null);
  /** The next unit was chosen from its connections: the unit view brings it into view (UnitView.svelte). */
  revealing = false;

  // ---------- the list of the current layer

  /** Every neuron of the layer, most legible first: the order j and k step through. */
  readonly neuronRows = $derived<IndexRow[]>(this.layerRows?.model === this.modelId && this.layerRows.layer === this.layer ? [...this.layerRows.rows].sort((a, b) => b[4] - a[4]) : []);
  attnWidthAt = (layer: number) => (this.index?.id === this.modelId ? this.index.ov?.layerMeta[layer]?.width ?? 0 : 0);
  /** A DeltaNet layer's key heads and their width (QK neurons a key head), from the index; 0s elsewhere. */
  queryShapeAt = (layer: number) => {
    const meta = this.index?.id === this.modelId ? this.index.qk?.layerMeta[layer] : undefined;
    return { heads: meta?.heads ?? 0, width: meta?.width ?? 0 };
  };
  /** Heads to a key head in a DeltaNet layer (Qwen3.5's value heads outnumber its key heads two to one): head h reads key
   * head ⌊h ÷ ratio⌋. */
  keyRatio = (layer: number) => {
    const keys = this.queryShapeAt(layer).heads, heads = this.index?.id === this.modelId ? this.index.ov?.layerMeta[layer]?.heads ?? 0 : 0;
    return keys && heads ? Math.max(1, Math.round(heads / keys)) : 1;
  };
  /** The layer's experts, in index order. */
  readonly expertRows = $derived<ExpertRow[]>(this.experts?.model === this.modelId ? this.experts.rows.filter((row) => row[0] === this.layer) : []);
  /** Shown in its head or expert, the unit's head's or expert's span of units, which j and k step through. */
  private readonly memberSpan = $derived.by<[number, number] | null>(() => {
    const index = this.route.index;
    if (index === null || !this.grouped) return null;
    if (this.unit === "attn") { const width = this.attnWidthAt(this.layer); return width ? [Math.floor(index / width) * width, width] : null; }
    if (this.unit === "query") { const { width } = this.queryShapeAt(this.layer); return width ? [Math.floor(index / width) * width, width] : null; }
    if (isKQ(this.unit)) { const width = this.model.kqWidth ?? 0; return width ? [Math.floor(index / width) * width, width] : null; }
    if (this.unit === "neurons" && this.model.experts) return expertSpan(this.model, expertOf(this.model, index));
    return null;
  });
  /** The layer's attention heads, in index order. */
  readonly headRows = $derived.by<HeadRow[]>(() => (this.heads ?? []).filter((row) => row[0] === this.layer).sort((a, b) => a[1] - b[1]));
  /** The layer's OV neurons, most legible first. */
  readonly attnList = $derived<IndexRow[]>(this.attnRows?.model === this.modelId && this.attnRows.layer === this.layer ? [...this.attnRows.rows].sort((a, b) => b[4] - a[4]) : []);
  /** The layer's QK neurons, most legible first (unlabelled: the ones whose sides fire most often). */
  readonly queryList = $derived<IndexRow[]>(this.queryRows?.model === this.modelId && this.queryRows.layer === this.layer ? [...this.queryRows.rows].sort((a, b) => b[4] - a[4]) : []);
  /** A softmax layer's K or Q neurons, in index order (none is labelled, so none is more legible). */
  kqRowsOf = (kind: KQUnit, layer = this.layer) => { const got = this.kqRows[kind]; return got?.model === this.modelId && got.layer === layer ? got.rows : []; };
  readonly kqList = $derived<IndexRow[]>(isKQ(this.unit) ? this.kqRowsOf(this.unit) : []);
  /** The kept tokens by id, as their field draws them. */
  readonly tokenOrder = $derived<number[]>(this.tokenIndex?.model === this.modelId ? Array.from(this.tokenIndex.index.ids).sort((a, b) => a - b) : []);
  /** Unit numbers in list order, for stepping. */
  readonly order = $derived<number[]>(
    this.memberSpan ? Array.from({ length: this.memberSpan[1] }, (_, i) => this.memberSpan![0] + i)
    : this.unit === "heads" ? this.headRows.map((row) => row[1])
    : this.unit === "experts" ? this.expertRows.map((row) => row[1])
    : this.unit === "attn" ? this.attnList.map((row) => row[1])
    : this.unit === "query" ? this.queryList.map((row) => row[1])
    : isKQ(this.unit) ? this.kqList.map((row) => row[1])
    : this.unit === "tokens" ? this.tokenOrder
    : this.neuronRows.map((row) => row[1]),
  );
  /** The unit shown: the one in the address, or the list's first. */
  readonly selected = $derived<number | null>(this.route.index ?? this.order[0] ?? (this.unit === "heads" ? this.headRows[0]?.[1] : this.unit === "neurons" ? this.neuronRows[0]?.[1] : null) ?? null);
  readonly position = $derived(this.selected === null ? -1 : this.order.indexOf(this.selected));
  readonly selectedId = $derived(this.selected === null ? null
    : this.unit === "heads" ? headId(this.model, this.layer, this.selected)
    : this.unit === "attn" ? attnId(this.layer, this.selected)
    : this.unit === "query" ? queryId(this.layer, this.selected)
    : isKQ(this.unit) ? kqId(this.unit, this.layer, this.selected)
    : this.unit === "experts" ? expertId(this.layer, this.selected)
    : this.unit === "tokens" ? `t${this.selected}`
    : neuronId(this.layer, this.selected));
  /** The selected unit's row in its index, when listed. */
  readonly selectedNeuronRow = $derived(this.unit === "neurons" && this.selected !== null ? this.neuronRows.find((row) => row[1] === this.selected) ?? null : null);
  readonly selectedHeadRow = $derived(this.unit === "heads" && this.selected !== null ? this.headRows.find((row) => row[1] === this.selected) ?? null : null);

  readonly neuronDetail = $derived<NeuronDetail | null>(
    this.unit === "neurons" && this.neuron && this.neuron.model === this.modelId && this.neuron.layer === this.layer && this.neuron.n === this.selected ? this.neuron.detail : null,
  );
  readonly attnDetail = $derived<AttnDetail | null>(
    this.unit === "attn" && this.attnUnit && this.attnUnit.model === this.modelId && this.attnUnit.layer === this.layer && this.attnUnit.n === this.selected ? this.attnUnit.detail : null,
  );
  readonly queryDetail = $derived<QueryDetail | null>(
    this.unit === "query" && this.queryUnit && this.queryUnit.model === this.modelId && this.queryUnit.layer === this.layer && this.queryUnit.n === this.selected ? this.queryUnit.detail : null,
  );
  readonly kqDetail = $derived<KQDetail | null>(
    isKQ(this.unit) && this.kqUnit && this.kqUnit.kind === this.unit && this.kqUnit.model === this.modelId && this.kqUnit.layer === this.layer && this.kqUnit.n === this.selected ? this.kqUnit.detail : null,
  );
  /** The selected K or Q neuron's head and channel (a Q neuron's key-value head too), known from its number. */
  readonly kqPlace = $derived.by(() => {
    const width = this.model.kqWidth ?? 0;
    if (!isKQ(this.unit) || this.selected === null || !width) return null;
    const head = Math.floor(this.selected / width);
    const kv = knAt(this.model, this.layer) / width, q = qnAt(this.model, this.layer) / width;
    return { head, channel: this.selected % width, width, kv: this.unit === "kn" ? head : Math.floor(head / Math.max(1, Math.round(q / kv))), ratio: Math.max(1, Math.round(q / kv)), kvHeads: kv, qHeads: q };
  });
  /** The selected QK neuron's key head and channel, and the heads that read that key head, known from its number. */
  readonly queryPlace = $derived.by(() => {
    if (this.unit !== "query" || this.selected === null) return null;
    const { heads, width } = this.queryShapeAt(this.layer);
    if (!width || !heads) return null;
    const key = Math.floor(this.selected / width);
    return { key, channel: this.selected % width, keys: heads, width, readers: this.readersOf(key) };
  });
  /** The heads that read a DeltaNet layer's key head: those whose key-value head it is (a DeltaNet head's `kv` is the key
   * head whose keys and queries it uses), or before the heads are in, the ones the ratio of heads to key heads gives. */
  readersOf = (key: number) => {
    const listed = this.headRows.filter((row) => row[2] === key).map((row) => row[1]);
    if (listed.length) return listed;
    const ratio = this.keyRatio(this.layer);
    return Array.from({ length: ratio }, (_, i) => key * ratio + i);
  };
  /** The selected OV neuron's head and channel, known from its number before its detail loads. */
  readonly attnPlace = $derived.by(() => {
    if (this.unit !== "attn" || this.selected === null) return null;
    const meta = this.index?.id === this.modelId ? this.index.ov?.layerMeta[this.layer] : undefined;
    if (!meta?.width || !meta.heads) return null;
    return { head: Math.floor(this.selected / meta.width), channel: this.selected % meta.width, heads: meta.heads, width: meta.width };
  });
  /** Whether the selected OV neuron's head is a DeltaNet head (null until its layer's heads are in). */
  readonly attnHeadDelta = $derived.by<boolean | null>(() => {
    const place = this.attnPlace;
    if (!place || this.headLayer?.model !== this.modelId || this.headLayer.layer !== this.layer) return null;
    const head = this.headLayer.heads.find((h) => h.h === place.head);
    return head ? head.reads.some((r) => r.col.startsWith("beta_") || r.col.startsWith("decay_")) : null;
  });
  readonly expertDetail = $derived<ExpertDetail | null>(
    this.unit === "experts" && this.selected !== null && this.expertLayer?.model === this.modelId && this.expertLayer.layer === this.layer ? this.expertLayer.experts.find((x) => x.e === this.selected) ?? null : null,
  );
  /** The head or expert the strip under the atlas opens, in the Heads or Experts scope: the one shown, or the one
   * holding the unit shown. */
  readonly group = $derived.by<Group | null>(() => {
    const selected = this.selected;
    if (selected === null || !this.grouped) return null;
    const width = this.attnWidthAt(this.layer);
    if (this.unit === "heads" && this.model.attn && width) return { kind: "head", layer: this.layer, index: selected, first: selected * width, count: width, member: null };
    if (this.unit === "experts") { const [first, count] = expertSpan(this.model, selected); return { kind: "expert", layer: this.layer, index: selected, first, count, member: null }; }
    if (this.unit === "attn" && width) { const head = Math.floor(selected / width); return { kind: "head", layer: this.layer, index: head, first: head * width, count: width, member: selected }; }
    const place = this.queryPlace;
    if (this.unit === "query" && place) return { kind: "key", layer: this.layer, index: place.key, first: place.key * place.width, count: place.width, member: selected, head: place.readers[0], readers: place.readers };
    const kq = this.kqPlace;
    if (isKQ(this.unit) && kq) {
      const readers = Array.from({ length: kq.ratio }, (_, i) => kq.kv * kq.ratio + i);
      return { kind: this.unit === "kn" ? "kv" : "qhead", layer: this.layer, index: kq.head, first: kq.head * kq.width, count: kq.width, member: selected, head: this.unit === "kn" ? readers[0] : kq.head, readers };
    }
    if (this.unit === "neurons" && this.model.experts) {
      const expert = expertOf(this.model, selected);
      const [first, count] = expertSpan(this.model, expert);
      return { kind: "expert", layer: this.layer, index: expert, first, count, member: selected };
    }
    return null;
  });
  /** In the Heads scope, a DeltaNet head's key head: a second strip under its OV neurons, of the QK neurons its
   * reads of its memory go through. */
  readonly keyGroup = $derived.by<Group | null>(() => {
    if (this.unit !== "heads" || !this.grouped || this.selected === null) return null;
    const { width } = this.queryShapeAt(this.layer);
    if (!width) return null;
    const key = this.selectedKv ?? Math.floor(this.selected / this.keyRatio(this.layer));
    return { kind: "key", layer: this.layer, index: key, first: key * width, count: width, member: null, head: this.selected, readers: this.readersOf(key) };
  });
  /** Whether this place has each strip, as far as the model's own shape says: so while its index is on its way (a
   * head's width is the build's to say), when `group` and `keyGroup` are still null. */
  readonly groupExpected = $derived(this.grouped && (this.unit === "experts" || (this.unit === "neurons" && !!this.model.experts)
    || ((this.unit === "heads" || this.unit === "attn") && attnAt(this.model, this.layer) > 0) || (this.unit === "query" && queryAt(this.model, this.layer) > 0)));
  readonly keyGroupExpected = $derived(this.grouped && this.unit === "heads" && queryAt(this.model, this.layer) > 0);
  /** In the Heads scope on a softmax head with K and Q neurons (on trial): its Q neurons, and its key-value head's K
   * neurons, which every Q head of its group reads. */
  readonly kqGroups = $derived.by<Group[]>(() => {
    const width = this.model.kqWidth ?? 0;
    if (this.unit !== "heads" || !this.grouped || this.selected === null || !width || !qnAt(this.model, this.layer)) return [];
    const ratio = Math.max(1, Math.round(qnAt(this.model, this.layer) / knAt(this.model, this.layer)));
    const kv = Math.floor(this.selected / ratio), readers = Array.from({ length: ratio }, (_, i) => kv * ratio + i);
    return [
      { kind: "qhead", layer: this.layer, index: this.selected, first: this.selected * width, count: width, member: null, head: this.selected, readers },
      { kind: "kv", layer: this.layer, index: kv, first: kv * width, count: width, member: null, head: this.selected, readers },
    ];
  });
  readonly tokenDetail = $derived<TokenDetail | null>(this.unit === "tokens" && this.token?.model === this.modelId && this.token.id === this.selected ? this.token.detail : null);
  readonly headDetail = $derived<HeadDetail | null>(
    this.unit === "heads" && this.selected !== null && this.headLayer?.model === this.modelId && this.headLayer.layer === this.layer ? this.headLayer.heads.find((head) => head.h === this.selected) ?? null : null,
  );
  readonly selectedExpert = $derived.by(() => {
    if (this.unit !== "neurons" || this.selected === null || !this.model.experts || !this.model.expertWidth) return null;
    const routedEnd = this.model.experts * this.model.expertWidth;
    if (this.selected < routedEnd) {
      return {
        kind: "routed" as const,
        expert: Math.floor(this.selected / this.model.expertWidth),
        local: this.selected % this.model.expertWidth,
        total: this.model.experts,
        width: this.model.expertWidth,
      };
    }
    return {
      kind: "shared" as const,
      local: this.selected - routedEnd,
      width: this.model.mlp - routedEnd,
    };
  });
  readonly isSharedNeuron = $derived(
    this.unit === "neurons" && this.selected !== null && (
      this.selectedExpert?.kind === "shared" ||
      (this.index?.id === this.modelId && this.index.sharedStart !== undefined && this.selected >= this.index.sharedStart)
    ),
  );
  readonly isDeltaNetHead = $derived(
    this.unit === "heads" && !!this.headDetail?.reads.some((r) => r.col.startsWith("beta_") || r.col.startsWith("decay_")),
  );
  /** The side of the selected neuron being read: the viewer's choice for this neuron, or else its clearer side (an
   * OV neuron's, with no labels to rate them yet, the one that fires harder). */
  private chosenSide = $state<{ key: string | null; side: 0 | 1 } | null>(null);
  readonly side = $derived.by<0 | 1>(() => {
    if (this.chosenSide && this.chosenSide.key === this.neuronKey) return this.chosenSide.side;
    if (this.unit === "attn") {
      const poles = this.attnDetail?.poles;
      return poles?.length === 2 && !poles[1].silent && (poles[0].silent || poles[1].act.top > poles[0].act.top) ? 1 : 0;
    }
    if (this.unit === "query") {
      const poles = this.queryDetail?.poles;
      return poles && !poles[1].silent && (poles[0].silent || poles[1].score > poles[0].score) ? 1 : 0;
    }
    if (isKQ(this.unit)) {
      const poles = this.kqDetail?.poles;
      return poles && !poles[1].silent && (poles[0].silent || poles[1].act.top > poles[0].act.top) ? 1 : 0;
    }
    if (this.model.poles === 1) return 0;
    const poles = this.neuronDetail?.poles;
    return poles?.length === 2 && poles[1].score > poles[0].score && !poles[1].silent ? 1 : 0;
  });
  setSide = (side: 0 | 1) => { this.chosenSide = { key: this.neuronKey, side }; };
  /** The selected unit across its model's pruning (neuron-lens findings §20): in a pruned model its parent, in a
   * parent its child, with how it is known; heads stayed one-for-one in the same layers and indices, and with them their
   * OV and QK neurons (their lineage records say how sure each is). */
  readonly lineagePlace = $derived.by(() => {
    const other = this.model.prunedFrom ?? this.model.prunedInto;
    if (!other || !MODEL_ORDER.includes(other) || this.selected === null) return null;
    const role = this.model.prunedFrom ? ("parent" as const) : ("child" as const);
    if (this.unit === "heads") {
      return {
        model: MODELS[other], role, unit: "heads" as const, status: "identified" as const,
        neuron: null as number | null, head: this.selected,
        href: this.hrefFor({ model: other, unit: "heads", layer: this.layer, index: this.selected, group: false }),
      };
    }
    const unit = this.unit;
    if (unit !== "neurons" && unit !== "attn" && unit !== "query") return null;
    const link = this.lineage?.key === this.neuronKey ? this.lineage.link : null;
    if (!link) return null;
    return {
      model: MODELS[other], role, unit, ...link, head: null as number | null,
      href: link.neuron === null ? null : this.hrefFor({ model: other, unit, layer: this.layer, index: link.neuron, group: unit === "neurons" ? false : this.route.group }),
    };
  });
  /** Going to another model's neuron from this one, read from the same side. */
  carrySide = (model: ModelId, layer: number, index: number) => {
    if (this.unit === "neurons" && (this.neuronDetail || this.chosenSide?.key === this.neuronKey)) this.chosenSide = { key: `${model}/L${layer}/n${index}`, side: this.side };
  };
  /** Key-value head read by the selected head, and every query head in this layer that shares it. */
  readonly selectedKv = $derived(this.unit === "heads" ? (this.selectedHeadRow?.[2] ?? this.headDetail?.kv ?? null) : null);
  readonly kvPeers = $derived(this.selectedKv === null ? [] : this.headRows.filter((row) => row[2] === this.selectedKv).map((row) => row[1]).sort((a, b) => a - b));
  /** Query heads sharing the selected head's key-value head (all 16 on Gemma 4's global layers). */
  readonly groupSize = $derived(this.kvPeers.length || 1);

  readonly neuronKey = $derived(this.selected === null ? null : `${this.modelId}/L${this.layer}/${this.unit === "attn" ? "a" : this.unit === "query" ? "q" : this.unit === "kn" ? "kn" : this.unit === "qn" ? "qn" : "n"}${this.selected}`);
  readonly kqRowsKey = $derived(`${this.modelId}/L${this.layer}/${this.unit}-rows`);
  readonly attnRowsKey = $derived(`${this.modelId}/L${this.layer}/attn`);
  readonly queryRowsKey = $derived(`${this.modelId}/L${this.layer}/query`);
  readonly queryScoresKey = $derived(`${this.modelId}/query-scores`);
  readonly tokenKey = $derived(`${this.modelId}/tokens/${this.selected}`);
  readonly rowsKey = $derived(`${this.modelId}/L${this.layer}/rows`);
  readonly headLayerKey = $derived(`${this.modelId}/L${this.layer}/heads`);
  readonly expertLayerKey = $derived(`${this.modelId}/L${this.layer}/experts`);
  readonly expertIndexKey = $derived(`${this.modelId}/experts`);
  readonly headIndexKey = $derived(`${this.modelId}/heads`);
  readonly scoresKey = $derived(`${this.modelId}/scores`);
  readonly attnScoresKey = $derived(`${this.modelId}/attn-scores`);
  /** What the reading pane needs here failed to load: it offers to try again. */
  readonly detailFailed = $derived(
    this.unit === "heads"
      ? this.failures.includes(this.headLayerKey) || (!this.heads && this.failures.includes(this.headIndexKey))
      : this.unit === "attn"
      ? this.failures.includes(this.attnRowsKey) || (this.neuronKey !== null && this.failures.includes(this.neuronKey))
      : this.unit === "query"
      ? this.failures.includes(this.queryRowsKey) || (this.neuronKey !== null && this.failures.includes(this.neuronKey))
      : isKQ(this.unit)
      ? this.failures.includes(this.kqRowsKey) || (this.neuronKey !== null && this.failures.includes(this.neuronKey))
      : this.unit === "experts"
      ? this.failures.includes(this.expertLayerKey)
      : this.unit === "tokens"
      ? this.failures.includes(`${this.modelId}/tokens`) || this.failures.includes(this.tokenKey)
      : this.failures.includes(this.rowsKey) || (this.neuronKey !== null && this.failures.includes(this.neuronKey)),
  );


  /** A gated model's Attention tab at All, which draws each layer's finest units. */
  readonly attnAll = $derived(this.tab === "heads" && !!this.model.attn && !this.grouped);
  readonly totals = $derived({
    neurons: this.model.layers * this.model.mlp, heads: this.model.totalHeads ?? this.model.layers * this.model.heads,
    attn: attnTotal(this.model),
    query: queryTotal(this.model),
    /** The Attention tab's All on a gated model: its OV neurons and QK neurons, and the heads of each layer
     * with neither (counted from the heads index once it's in). */
    attnAll: attnTotal(this.model) + queryTotal(this.model) + (this.heads ?? []).filter((row) => !attnAt(this.model, row[0])).length,
    experts: this.model.layers * (this.model.experts ?? 0),
    tokens: this.index?.id === this.modelId ? this.index.tokens?.kept ?? null : null,
  });
  /** Whether this model's build has a token level (every 3.0 build does). Until its index says, the tab stays as it
   * was (the last model's answer, or there from the start), so the tabs don't lose one and gain it back at each model. */
  readonly hasTokens = $derived(this.unit === "tokens" || (this.index ? !!this.index.tokens : true));
  /** What the selected unit is, in the words its page's title gives it: a neuron's first label on the side read, a
   * head's surer card label (headTitle in search/engine.ts). */
  readonly unitLabel = $derived.by(() => {
    if (this.unit === "heads") {
      const row = this.selectedHeadRow;
      if (!row) return null;
      const labels = { fires: [row[3], row[6]], attends: [row[4], row[7]], writes: [row[5], row[8]] } as const;
      const [a, b] = this.model.headCard.map((kind) => labels[kind]);
      return (b[1] > a[1] ? b : a)[0] || null;
    }
    if (this.unit === "tokens") return this.tokenDetail ? `“${this.tokenDetail.token}”` : null;
    if (isKQ(this.unit)) {
      const row = this.kqList.find((r) => r[1] === this.selected);
      return row ? (this.side ? row[3] : row[2]) || null : null;
    }
    if (this.unit === "query") {
      const pole = this.queryDetail?.poles[this.side];
      if (!pole) return null;
      if (pole.silent) return "near-silent QK neuron";
      return pole.label.key || pole.label.query ? `${pole.label.key || "…"} → ${pole.label.query || "…"}` : null;
    }
    const pole = (this.unit === "attn" ? this.attnDetail : this.neuronDetail)?.poles[this.side];
    return pole ? (pole.silent ? `near-silent ${this.unit === "attn" ? "OV neuron" : "MLP neuron"}` : pole.label.fires || null) : null;
  });
  /** The page's title, as scripts/site/unfurl.js writes it for readers that run no script. Until a unit's label has
   * loaded, the title its page arrived with stands if it is this unit's (unfurl.js wrote it, label and all), so a
   * reader whose catalog fetches fail keeps it. */
  readonly title = $derived.by(() => {
    const name = this.model.name, heads = this.unit === "heads";
    if (this.route.index !== null && this.selectedId) {
      if (this.unitLabel) return `${this.selectedId} · ${clip(this.unitLabel, Math.max(10, 70 - `${this.selectedId} ·  · ${name} · ${SITE_NAME}`.length))} · ${name} · ${SITE_NAME}`;
      return ARRIVED.startsWith(`${this.selectedId} · `) && ARRIVED.endsWith(` · ${name} · ${SITE_NAME}`) ? ARRIVED : `${this.selectedId} · ${name} · ${SITE_NAME}`;
    }
    if (this.unit === "tokens") return `${name} tokens · ${SITE_NAME}`;
    const units = heads ? "attention heads" : this.unit === "attn" ? "OV neurons" : this.unit === "query" ? "QK neurons" : this.unit === "kn" ? "K neurons" : this.unit === "qn" ? "Q neurons" : this.unit === "experts" ? "experts" : "MLP neurons";
    if (this.route.layer !== null) return `${name} layer ${this.route.layer} ${units} · ${SITE_NAME}`;
    if (this.unit === "attn" || this.unit === "query" || this.unit === "experts") return `${name} ${units} · ${SITE_NAME}`;
    if (this.modelId === DEFAULT_MODEL && !heads) return HOME_TITLE;
    return `${name} ${heads ? "attention heads" : "neurons and attention heads"} · ${SITE_NAME}`;
  });

  constructor() {
    // A new model: drop what belonged to the last one, then load its index and heads.
    $effect(() => {
      const model = this.modelId;
      untrack(() => {
        setTermsModel(model);
        this.matches = noMatches();
        this.failed = false;
        this.scores = null;
        this.attnScores = null;
        this.queryScores = null;
        this.kqScores = null;
        this.heads = null;
        this.experts = null;
        this.loadIndex(model);
        this.loadHeadIndex(model);
      });
    });
    // Neurons: every neuron's score (All's field), and the current layer's rows (j and k, and its titles).
    $effect(() => {
      if (this.unit !== "neurons") return;
      const [model, layer, all] = [this.modelId, this.layer, !this.grouped];
      untrack(() => {
        if (all && !this.scores) this.loadScores(model);
        this.loadRows(model, layer);
      });
    });
    // A gated model's Attention tab at All: every OV neuron's score and every QK neuron's, for the field.
    $effect(() => {
      if (!this.attnAll) return;
      const [model, query] = [this.modelId, !!this.model.query];
      untrack(() => {
        if (this.attnScores?.model !== model) this.loadAttnScores(model);
        if (query && this.queryScores?.model !== model) this.loadQueryScores(model);
        if (this.model.kqWidth && this.kqScores?.model !== model) this.loadKQScores(model);
      });
    });
    // Where each tab is, for coming back to it (setTab).
    $effect(() => {
      const { model, unit, layer, index, group, keyHead } = this.route;
      this.left.set(`${model}/${this.tab}`, { at: this.layer, place: { unit, layer, index, group, keyHead }, all: this.inAll });
    });
    // Which of the Attention tab's scopes the viewer is in, where the address says (a head at a layer without OV
    // neurons doesn't: it keeps the last).
    $effect(() => {
      if (this.tab !== "heads" || !this.model.attn) return;
      const all = this.unit === "attn" || this.unit === "query" || isKQ(this.unit) ? !this.route.group : this.unit === "heads" && attnAt(this.model, this.layer) ? false : null;
      if (all !== null) untrack(() => { this.inAll = all; });
    });
    // A sparse model's experts, once its index says it has them, and the current layer's.
    $effect(() => {
      if (this.index?.id !== this.modelId || !this.index.experts) return;
      const model = this.modelId;
      untrack(() => { if (this.experts?.model !== model) this.loadExpertIndex(model); });
    });
    $effect(() => {
      if (this.unit !== "experts") return;
      const [model, layer] = [this.modelId, this.layer];
      untrack(() => this.loadExperts(model, layer));
    });
    // The selected neuron's detail. Where its record sits depends on the index's shape: loadNeuron waits for it.
    $effect(() => {
      if (this.unit !== "neurons" || this.selected === null) return;
      const model = this.modelId;
      const layer = this.layer;
      const n = this.selected;
      untrack(() => this.loadNeuron(model, layer, n));
    });
    // OV neurons: the layer's rows (as a head's page lists its own), then the selected one's detail.
    $effect(() => {
      if (this.unit !== "attn" && !(this.unit === "heads" && this.model.attn)) return;
      const [model, layer] = [this.modelId, this.layer];
      untrack(() => this.loadAttnRows(model, layer));
    });
    $effect(() => {
      if (this.unit !== "attn" || this.selected === null) return;
      const [model, layer, n] = [this.modelId, this.layer, this.selected];
      untrack(() => this.loadAttn(model, layer, n));
    });
    // QK neurons: the layer's rows (as a DeltaNet head's page shows its key head's), then the selected one's detail.
    $effect(() => {
      if (this.unit !== "query" && !(this.unit === "heads" && this.model.query)) return;
      const [model, layer] = [this.modelId, this.layer];
      if (!queryAt(this.model, layer)) return;
      untrack(() => this.loadQueryRows(model, layer));
    });
    $effect(() => {
      if (this.unit !== "query" || this.selected === null) return;
      const [model, layer, n] = [this.modelId, this.layer, this.selected];
      untrack(() => this.loadQuery(model, layer, n));
    });
    // K and Q neurons: the layer's of both kinds (a page names its partners from the other's), then the selected one's detail.
    $effect(() => {
      if (!isKQ(this.unit)) return;
      const [model, layer] = [this.modelId, this.layer];
      untrack(() => { this.loadKQRows(model, "kn", layer); this.loadKQRows(model, "qn", layer); });
    });
    $effect(() => {
      const unit = this.unit;
      if (!isKQ(unit) || this.selected === null) return;
      const [model, layer, n] = [this.modelId, this.layer, this.selected];
      untrack(() => this.loadKQ(model, unit, layer, n));
    });
    // Tokens: the kept ones by frequency, then the selected one.
    $effect(() => {
      if (this.unit !== "tokens") return;
      const model = this.modelId;
      untrack(() => this.loadTokenIndex(model));
    });
    $effect(() => {
      if (this.unit !== "tokens" || this.selected === null) return;
      const [model, id] = [this.modelId, this.selected];
      untrack(() => this.loadToken(model, id));
    });
    // The layer's heads, all in one file (the OV neurons' and QK neurons' pages name their heads from them too).
    $effect(() => {
      if (this.unit !== "heads" && this.unit !== "attn" && this.unit !== "query" && !isKQ(this.unit)) return;
      const model = this.modelId;
      const layer = this.layer;
      untrack(() => this.loadHeads(model, layer));
    });
    // A neuron, OV neuron or QK neuron of a pruned pair: its counterpart in the other model.
    $effect(() => {
      const kind = this.unit;
      if ((kind !== "neurons" && kind !== "attn" && kind !== "query") || this.selected === null || !(this.model.prunedFrom || this.model.prunedInto)) return;
      const [key, model, layer, n] = [this.neuronKey!, this.modelId, this.layer, this.selected];
      untrack(() => {
        if (this.lineage?.key === key) return;
        // (One that doesn't load is none: the unit's bar keeps the last unit's until this one's is known.)
        loadLineage(model, layer, n, kind).then((link) => { if (this.neuronKey === key) this.lineage = { key, link }; }, () => { if (this.neuronKey === key) this.lineage = { key, link: null }; });
      });
    });
    // The units j and k step to from here, read ahead once this one is in, so a step finds its unit already read.
    $effect(() => {
      if (!(this.neuronDetail || this.attnDetail || this.queryDetail || this.kqDetail || this.tokenDetail) || this.selected === null) return;
      const [unit, layer, here, around] = [this.unit, this.layer, this.selected, [this.stepTo(1), this.stepTo(-1)]];
      untrack(() => { for (const n of around) if (n !== null && n !== here) this.warmUnit(unit, layer, n); });
    });
    $effect(() => { document.title = this.title; });
    // The page's own words (lib/snapshot.ts): let go once the first view has drawn, put back if it can't load.
    $effect(() => {
      if (this.failed || this.detailFailed) untrack(showSnapshot);
      else if (this.index && (this.selected === null || this.neuronDetail || this.headDetail || this.attnDetail || this.queryDetail || this.kqDetail || this.expertDetail || this.tokenDetail)) untrack(dropSnapshot);
    });
  }

  private fail = (key: string) => { if (!this.failures.includes(key)) this.failures = [...this.failures, key]; };
  private settle = (key: string) => { if (this.failures.includes(key)) this.failures = this.failures.filter((k) => k !== key); };

  loadIndex(model: ModelId) {
    this.failed = false;
    loadIndex(model).then((index) => { if (this.modelId === model) this.index = index; }, () => { if (this.modelId === model) this.failed = true; });
  }

  loadScores(model: ModelId) {
    const key = `${model}/scores`;
    this.settle(key);
    loadScores(model).then((scores) => { if (this.modelId === model) this.scores = scores; }, () => this.fail(key));
  }

  loadAttnScores(model: ModelId) {
    const key = `${model}/attn-scores`;
    this.settle(key);
    loadAttnScores(model).then((scores) => { if (this.modelId === model) this.attnScores = { model, scores }; }, () => this.fail(key));
  }

  // A unit's detail is asked for twice: as soon as its record is in (`early`: its tokens' texts blank until the model's
  // vocabulary is in, a megabyte where the record is a few kB), and whole, which takes its place. The early one is
  // shown only where the whole one is not close behind (`EARLY_GRACE`): its blank tokens stand lower than their
  // texts, so with the vocabulary a moment away the unit would change height twice. Where the vocabulary is already
  // read the first is the second. A whole one that fails takes the early one with it.
  loadNeuron(model: ModelId, layer: number, n: number) {
    if (this.neuron?.model === model && this.neuron.layer === layer && this.neuron.n === n) return;
    const key = `${model}/L${layer}/mlp${n}`;
    this.settle(key);
    const here = () => this.modelId === model && this.layer === layer && this.selected === n;
    const held = () => this.neuron?.model === model && this.neuron.layer === layer && this.neuron.n === n;
    loadNeuron(model, layer, n, true).then(async (detail) => { if (detail?.early && await graced() && here() && !held()) this.neuron = { model, layer, n, detail }; }, () => {});
    loadNeuron(model, layer, n).then((detail) => {
      if (!detail) return this.fail(key);
      if (here()) this.neuron = { model, layer, n, detail };
    }, () => { if (held() && this.neuron!.detail.early) this.neuron = null; this.fail(key); });
  }

  loadRows(model: ModelId, layer: number) {
    if (this.layerRows?.model === model && this.layerRows.layer === layer) return;
    const key = `${model}/L${layer}/rows`;
    this.settle(key);
    loadLayerIndex(model, layer).then(
      (rows) => { if (this.modelId === model && this.layer === layer) this.layerRows = { model, layer, rows }; },
      () => this.fail(key),
    );
  }

  loadHeads(model: ModelId, layer: number) {
    if (this.headLayer?.model === model && this.headLayer.layer === layer) return;
    const key = `${model}/L${layer}/heads`;
    this.settle(key);
    const here = () => this.modelId === model && this.layer === layer;
    const held = () => this.headLayer?.model === model && this.headLayer.layer === layer;
    loadHeadLayer(model, layer, true).then(async (heads) => { if (heads[0]?.early && await graced() && here() && !held()) this.headLayer = { model, layer, heads }; }, () => {});
    loadHeadLayer(model, layer).then(
      (heads) => { if (here()) this.headLayer = { model, layer, heads }; },
      () => { if (held() && this.headLayer!.heads[0]?.early) this.headLayer = null; this.fail(key); },
    );
  }

  loadExpertIndex(model: ModelId) {
    const key = `${model}/experts`;
    this.settle(key);
    loadExpertIndex(model).then((rows) => { if (this.modelId === model) this.experts = { model, rows }; }, () => this.fail(key));
  }

  loadExperts(model: ModelId, layer: number) {
    if (this.expertLayer?.model === model && this.expertLayer.layer === layer) return;
    const key = `${model}/L${layer}/experts`;
    this.settle(key);
    const here = () => this.modelId === model && this.layer === layer;
    const held = () => this.expertLayer?.model === model && this.expertLayer.layer === layer;
    loadExpertLayer(model, layer, true).then(async (experts) => { if (experts[0]?.early && await graced() && here() && !held()) this.expertLayer = { model, layer, experts }; }, () => {});
    loadExpertLayer(model, layer).then(
      (experts) => { if (here()) this.expertLayer = { model, layer, experts }; },
      () => { if (held() && this.expertLayer!.experts[0]?.early) this.expertLayer = null; this.fail(key); },
    );
  }

  loadAttnRows(model: ModelId, layer: number) {
    if (this.attnRows?.model === model && this.attnRows.layer === layer) return;
    const key = `${model}/L${layer}/attn`;
    this.settle(key);
    loadAttnRows(model, layer).then(
      (rows) => { if (this.modelId === model && this.layer === layer) this.attnRows = { model, layer, rows }; },
      () => this.fail(key),
    );
  }

  loadAttn(model: ModelId, layer: number, n: number) {
    if (this.attnUnit?.model === model && this.attnUnit.layer === layer && this.attnUnit.n === n) return;
    const key = `${model}/L${layer}/ov${n}`;
    this.settle(key);
    const here = () => this.modelId === model && this.layer === layer && this.selected === n;
    const held = () => this.attnUnit?.model === model && this.attnUnit.layer === layer && this.attnUnit.n === n;
    loadAttn(model, layer, n, true).then(async (detail) => { if (detail?.early && await graced() && here() && !held()) this.attnUnit = { model, layer, n, detail }; }, () => {});
    loadAttn(model, layer, n).then((detail) => {
      if (!detail) return this.fail(key);
      if (here()) this.attnUnit = { model, layer, n, detail };
    }, () => { if (held() && this.attnUnit!.detail.early) this.attnUnit = null; this.fail(key); });
  }

  loadQueryScores(model: ModelId) {
    const key = `${model}/query-scores`;
    this.settle(key);
    loadQueryScores(model).then((scores) => { if (this.modelId === model) this.queryScores = { model, scores }; }, () => this.fail(key));
  }

  loadQueryRows(model: ModelId, layer: number) {
    if (this.queryRows?.model === model && this.queryRows.layer === layer) return;
    const key = `${model}/L${layer}/query`;
    this.settle(key);
    loadQueryRows(model, layer).then(
      (rows) => { if (this.modelId === model && this.layer === layer) this.queryRows = { model, layer, rows }; },
      () => this.fail(key),
    );
  }

  loadQuery(model: ModelId, layer: number, n: number) {
    if (this.queryUnit?.model === model && this.queryUnit.layer === layer && this.queryUnit.n === n) return;
    const key = `${model}/L${layer}/qk${n}`;
    this.settle(key);
    const here = () => this.modelId === model && this.layer === layer && this.selected === n;
    const held = () => this.queryUnit?.model === model && this.queryUnit.layer === layer && this.queryUnit.n === n;
    loadQuery(model, layer, n, true).then(async (detail) => { if (detail?.early && await graced() && here() && !held()) this.queryUnit = { model, layer, n, detail }; }, () => {});
    loadQuery(model, layer, n).then((detail) => {
      if (!detail) return this.fail(key);
      if (here()) this.queryUnit = { model, layer, n, detail };
    }, () => { if (held() && this.queryUnit!.detail.early) this.queryUnit = null; this.fail(key); });
  }

  loadKQScores(model: ModelId) {
    const key = `${model}/kq-scores`;
    this.settle(key);
    Promise.all([loadKQScores(model, "kn"), loadKQScores(model, "qn")]).then(([kn, qn]) => { if (this.modelId === model) this.kqScores = { model, kn, qn }; }, () => this.fail(key));
  }

  loadKQRows(model: ModelId, kind: KQUnit, layer: number) {
    const got = this.kqRows[kind];
    if (got?.model === model && got.layer === layer) return;
    const key = `${model}/L${layer}/${kind}-rows`;
    this.settle(key);
    loadKQRows(model, kind, layer).then(
      (rows) => { if (this.modelId === model && this.layer === layer) this.kqRows = { ...this.kqRows, [kind]: { model, layer, rows } }; },
      () => this.fail(key),
    );
  }

  loadKQ(model: ModelId, kind: KQUnit, layer: number, n: number) {
    if (this.kqUnit?.model === model && this.kqUnit.kind === kind && this.kqUnit.layer === layer && this.kqUnit.n === n) return;
    const key = `${model}/L${layer}/${kind}${n}`;
    this.settle(key);
    const here = () => this.modelId === model && this.unit === kind && this.layer === layer && this.selected === n;
    const held = () => this.kqUnit?.model === model && this.kqUnit.kind === kind && this.kqUnit.layer === layer && this.kqUnit.n === n;
    loadKQ(model, kind, layer, n, true).then(async (detail) => { if (detail?.early && await graced() && here() && !held()) this.kqUnit = { model, layer, kind, n, detail }; }, () => {});
    loadKQ(model, kind, layer, n).then((detail) => {
      if (!detail) return this.fail(key);
      if (here()) this.kqUnit = { model, layer, kind, n, detail };
    }, () => { if (held() && this.kqUnit!.detail.early) this.kqUnit = null; this.fail(key); });
  }

  loadTokenIndex(model: ModelId) {
    if (this.tokenIndex?.model === model) return;
    const key = `${model}/tokens`;
    this.settle(key);
    loadTokenIndex(model).then((index) => { if (this.modelId === model) this.tokenIndex = { model, index }; }, () => this.fail(key));
  }

  loadToken(model: ModelId, id: number) {
    if (this.token?.model === model && this.token.id === id) return;
    const key = `${model}/tokens/${id}`;
    this.settle(key);
    loadToken(model, id).then((detail) => {
      if (!detail) return this.fail(key);
      if (this.modelId === model && this.selected === id) this.token = { model, id, detail };
    }, () => this.fail(key));
  }

  loadHeadIndex(model: ModelId) {
    const key = `${model}/heads`;
    this.settle(key);
    loadHeadIndex(model).then((heads) => { if (this.modelId === model) this.heads = heads; }, () => this.fail(key));
  }

  /** Ask again for whatever the current place is missing. */
  retry() {
    const model = this.modelId;
    if (this.index?.id !== model) this.loadIndex(model);
    if (this.unit === "neurons" && !this.grouped && !this.scores) this.loadScores(model);
    if (this.attnAll && this.attnScores?.model !== model) this.loadAttnScores(model);
    if (this.attnAll && this.model.query && this.queryScores?.model !== model) this.loadQueryScores(model);
    if (this.attnAll && this.model.kqWidth && this.kqScores?.model !== model) this.loadKQScores(model);
    if (this.unit === "heads") {
      if (!this.heads) this.loadHeadIndex(model);
      this.loadHeads(model, this.layer);
      return;
    }
    if (this.unit === "experts") {
      if (this.experts?.model !== model) this.loadExpertIndex(model);
      this.expertLayer = null;
      this.loadExperts(model, this.layer);
      return;
    }
    if (this.unit === "attn") {
      this.attnRows = null;
      this.loadAttnRows(model, this.layer);
      if (this.selected !== null) { this.attnUnit = null; this.loadAttn(model, this.layer, this.selected); }
      return;
    }
    if (this.unit === "query") {
      this.queryRows = null;
      this.loadQueryRows(model, this.layer);
      if (this.selected !== null) { this.queryUnit = null; this.loadQuery(model, this.layer, this.selected); }
      return;
    }
    if (isKQ(this.unit)) {
      this.kqRows = { kn: null, qn: null };
      this.loadKQRows(model, "kn", this.layer);
      this.loadKQRows(model, "qn", this.layer);
      if (this.selected !== null) { this.kqUnit = null; this.loadKQ(model, this.unit, this.layer, this.selected); }
      return;
    }
    if (this.unit === "tokens") {
      this.loadTokenIndex(model);
      if (this.selected !== null) { this.token = null; this.loadToken(model, this.selected); }
      return;
    }
    this.loadRows(model, this.layer);
    if (this.selected !== null) this.loadNeuron(model, this.layer, this.selected);
  }

  /** Whether a unit of this kind the viewer goes to shows in its head or expert: carried within its tab. */
  private groupFor = (unit: Unit) => (unit === "neurons" || unit === "attn" || unit === "query" || isKQ(unit)) && this.grouped && this.tab === tabOf(unit);

  // ---------- going places

  /** The address of a place in this model (or another). */
  /** Anywhere but the full-screen graph or a QK head's own address, unless it is asked for. */
  hrefFor = (place: Partial<Omit<ExploreRoute, "page">>) => {
    return href({ ...this.route, layer: this.layer, graph: false, keyHead: false, kvHead: false, ...place, page: "explore" });
  };
  /** A QK head's own address (its QK neurons in it, its first shown). */
  keyHeadHref = (layer: number, key: number) => this.hrefFor({ unit: "query", layer, index: key * (this.model.queryWidth ?? 0), group: true, keyHead: true });
  unitHref = (unit: Unit, layer: number, index: number | null) => this.hrefFor({ unit, layer, index, group: this.groupFor(unit) });

  /** Another model, at the same place: a neuron of a pruned pair goes to its counterpart where one is traced (a9's
   * call: its parent or child, provisional or not), anything else to the same layer and unit number (clipped to
   * its shape, not matched to anything); listed the same way, the neuron read from the same side. */
  setModel = async (model: ModelId) => {
    if (model === this.modelId) return;
    const [from, key] = [this.modelId, this.neuronKey];
    const { to, unit, layer, group, keyHead, kvHead } = this.placeIn(model);
    let { index } = this.placeIn(model);
    if (this.unit === "neurons" && this.route.index !== null && traced(from, model)) {
      const link = this.lineage?.key === key ? this.lineage.link : await loadLineage(from, this.layer, this.route.index).catch(() => null);
      if (this.modelId !== from || this.neuronKey !== key) return; // the viewer moved on meanwhile
      if (link?.neuron != null) index = link.neuron;
    }
    if (this.unit === "neurons" && index !== null) this.carrySide(model, layer ?? to.start.neurons, index);
    go(this.hrefFor({ model, unit, layer, index, group, keyHead, kvHead }));
  };
  /** This place in another model, but for a pruned pair's counterpart (setModel reads that as it goes). */
  private placeIn = (model: ModelId) => {
    const to = MODELS[model];
    const clip = (value: number | null, size: number) => (value === null ? null : Math.min(value, size - 1));
    const layer = clip(this.route.layer, to.layers);
    // A level the other model lacks (OV neurons, experts) gives way to the one above or beside it, and an ungated
    // model's heads (its Attention tab's All) to a gated one's OV neurons; a layer's, since a gated model may
    // have ungated layers (Olmo Hybrid's softmax attention). A token's id means nothing in another tokenizer.
    const gated = attnAt(to, layer ?? to.start.attn) > 0;
    // QK neurons give way, where the other model has none at that layer, to its OV neurons (or heads).
    const memory = queryAt(to, layer ?? to.start.query) > 0;
    // K and Q neurons do the same where the other model has none at that layer (all but a softmax layer of a model
    // that has them): without this its address was written as it stood, and read there as nothing, or at a DeltaNet
    // layer as 3.x's QK neuron of that number.
    const kq = isKQ(this.unit) && (this.unit === "kn" ? knAt : qnAt)(to, layer ?? to.start.attn) > 0;
    // (A head chosen there keeps its number, in the gated model's Heads scope: only the Attention tab's All with no
    // head chosen gives way to the OV neurons.)
    const unit: Unit = (this.unit === "query" && !memory) || (isKQ(this.unit) && !kq) ? (gated ? "attn" : "heads")
      : this.unit === "attn" && !gated ? "heads" : this.unit === "experts" && !to.experts ? "neurons"
      : this.unit === "heads" && this.scope === "all" && gated && this.route.index === null ? "attn" : this.unit;
    // An OV or QK neuron that gives way to the heads goes to its own: the head it is a channel of, or the first head
    // that reads its key head. A Q neuron's is its Q head, a K neuron's the first Q head of its key-value head.
    const place = this.kqPlace;
    const own = unit !== "heads" || this.route.index === null ? null : this.unit === "attn" ? this.attnPlace?.head ?? null
      : this.unit === "query" ? this.queryPlace?.readers[0] ?? null
      : place ? (this.unit === "kn" ? place.kv * place.ratio : place.head) : null;
    // A QK head's own address stays one: the same key head, by its number. So does a key-value head's.
    const keyHead = !!this.route.keyHead && unit === "query" && this.route.index !== null && !!this.model.queryWidth && !!to.queryWidth;
    const kvHead = !!this.route.kvHead && unit === "kn" && this.route.index !== null && !!this.model.kqWidth && !!to.kqWidth;
    const index = unit === "tokens" ? null : unit !== this.unit ? clip(own, to.heads)
      : keyHead ? Math.min(Math.floor(this.route.index! / this.model.queryWidth!), keyHeadsAt(to, layer ?? to.start.query) - 1) * to.queryWidth!
      : kvHead ? Math.min(Math.floor(this.route.index! / this.model.kqWidth!), kvHeadsAt(to, layer ?? to.start.attn) - 1) * to.kqWidth!
      : clip(this.route.index, unit === "heads" ? to.heads : unit === "attn" ? attnAt(to, layer ?? to.start.attn) || 1
        : unit === "query" ? queryAt(to, layer ?? to.start.query) || 1 : unit === "kn" ? knAt(to, layer ?? to.start.attn) : unit === "qn" ? qnAt(to, layer ?? to.start.attn)
        : unit === "experts" ? to.experts ?? 1 : to.mlp);
    const group = this.route.group && (unit === "neurons" ? !!to.experts : unit === "attn" || unit === "query" || isKQ(unit));
    return { to, unit, layer, index, group, keyHead, kvHead };
  };

  // ---------- reading ahead (the loaders keep what they read, so what is asked for here is in hand when it is shown)

  private ahead = (pending: Promise<unknown>) => void pending.catch(() => {});
  /** A unit the viewer may open next (the next and the last in the list, one pointed at among the connections): its
   * detail, a request or two of a few kB. */
  warmUnit = (unit: Unit, layer: number, index: number, model: ModelId = this.modelId) => {
    if (unit === "neurons") this.ahead(loadNeuron(model, layer, index));
    else if (unit === "attn") this.ahead(loadAttn(model, layer, index));
    else if (unit === "query") this.ahead(loadQuery(model, layer, index));
    else if (isKQ(unit)) this.ahead(loadKQ(model, unit, layer, index));
    else if (unit === "heads") this.ahead(loadHeadLayer(model, layer));
    else if (unit === "experts") this.ahead(loadExpertLayer(model, layer));
    else if (unit === "tokens") this.ahead(loadToken(model, index));
  };
  /** A model the viewer points at, focuses or presses in the picker: what this place reads first there (its index,
   * heads and vocabulary, the atlas's shades, the layer's rows and the unit), asked for before it is chosen. */
  warm = (model: ModelId) => {
    if (model === this.modelId) return;
    const { to, unit, layer, group } = this.placeIn(model);
    let { index } = this.placeIn(model);
    const at = layer ?? to.start[unit];
    for (const read of [loadIndex, loadHeadIndex, loadVocabulary]) this.ahead(read(model));
    this.warmPlace(model, unit, at, !!group);
    // A pruned pair's counterpart, where this neuron's is already known; else the unit waits for the choice.
    if (unit === "neurons" && this.route.index !== null && traced(this.modelId, model)) index = this.lineage?.key === this.neuronKey ? this.lineage.link?.neuron ?? index : null;
    if (index !== null || unit === "experts") this.warmUnit(unit, at, index ?? 0, model);
  };
  /** What a place's atlas and list read first: its shades and its layer's rows. */
  private warmPlace = (model: ModelId, unit: Unit, at: number, group: boolean) => {
    const to = MODELS[model];
    if (unit === "neurons") {
      if (!group) this.ahead(loadScores(model));
      this.ahead(loadLayerIndex(model, at));
    } else if (unit === "experts") this.ahead(loadExpertIndex(model));
    else if (unit === "tokens") this.ahead(loadTokenIndex(model));
    else {
      this.ahead(loadHeadLayer(model, at));
      if (attnAt(to, at)) this.ahead(loadAttnRows(model, at));
      if (queryAt(to, at)) this.ahead(loadQueryRows(model, at));
      if (isKQ(unit) && knAt(to, at)) for (const kind of ["kn", "qn"] as const) this.ahead(loadKQRows(model, kind, at));
      if (to.attn && !group && unit !== "heads") {
        this.ahead(loadAttnScores(model));
        if (to.query) this.ahead(loadQueryScores(model));
        if (to.kqWidth) for (const kind of ["kn", "qn"] as const) this.ahead(loadKQScores(model, kind));
      }
    }
  };
  /** A tab the viewer points at or presses: what it opens reads first, asked for before it is chosen, so the tab's
   * view is in hand when the last one gives way to it. The tokens' index and the token it shows (its lowest kept id,
   * or the one the tab was left at); another tab's shades, its layer's rows and the unit it was left at. */
  warmTab = (tab: Tab) => {
    if (tab === this.tab) return;
    const model = this.modelId;
    const was = this.left.get(`${model}/${tab}`);
    const back = was && (tab === "tokens" || this.unit === "tokens" || was.at === this.layer) ? was.place : null;
    if (tab === "tokens") {
      this.ahead(loadVocabulary(model));
      this.ahead(loadTokenIndex(model).then((index) => loadToken(model, back?.index ?? index.ids.reduce((least, id) => Math.min(least, id), Infinity))));
      return;
    }
    const unit: Unit = back?.unit ?? (tab === "heads" && this.model.attn ? "attn" : tab);
    const at = back?.layer ?? (this.unit === "tokens" ? this.model.start[unit] : this.layer);
    this.warmPlace(model, unit, at, !!back?.group);
    if (back?.index !== null && back?.index !== undefined) this.warmUnit(unit, at, back.index);
  };
  /** Only a model's manifest (a few kB): for a menu of models as it opens, where which will be chosen isn't known. */
  warmBuild = (model: ModelId) => { if (model !== this.modelId) this.ahead(loadBuild(model)); };
  /** Where each of a model's tabs was last (the unit and scope open in it), kept outside the address. */
  private left = new Map<string, { at: number; place: Partial<Omit<ExploreRoute, "page">>; all: boolean }>();
  /** Another tab: where it was left, while the layer is still the one it was left at (or coming from or going to the
   * tokens, which have no layer); else at its All: a gated model's Attention tab opens on its OV neurons, and from
   * the tokens a tab opens at its starting layer. */
  setTab = (tab: Tab) => {
    if (tab === this.tab) return;
    const was = this.left.get(`${this.modelId}/${tab}`);
    if (was && (tab === "tokens" || this.unit === "tokens" || was.at === this.layer)) {
      if (tab === "heads") this.inAll = was.all;
      go(this.hrefFor(was.place));
      return;
    }
    const unit: Unit = tab === "heads" && this.model.attn ? "attn" : tab;
    if (tab === "heads") this.inAll = true;
    go(this.hrefFor({ unit, index: null, group: false, ...(this.unit === "tokens" ? { layer: null } : {}) }));
  };
  /** Open the shown unit's connections full screen (naming it in the address, as a layer's page doesn't), or close them:
   * back to the entry they were opened from, or (opened by a link, or moved within) to the unit's page in their place. */
  private graphEntry: string | null = null;
  setGraph = (open: boolean) => {
    if (open === this.graphOpen || this.selected === null) return;
    const to = this.hrefFor({ index: this.selected, graph: open });
    if (!open && this.graphEntry === location.pathname + location.search) {
      this.graphEntry = null;
      history.back();
      return;
    }
    this.graphEntry = open ? to : null;
    go(to, { replace: !open });
  };
  /** All or the tab's experts or heads: a neuron, OV neuron, QK neuron, K neuron or Q neuron open stays open, shown in
   * its expert or head (a QK neuron in its key head) or among All; an expert or head open gives way to the layer's units, but
   * for a head both scopes draw (at a layer without OV neurons), which stays open and only the atlas changes. */
  setScope = (scope: Scope) => {
    if (scope === this.scope || this.tab === "tokens") return;
    if (this.tab === "neurons" ? !this.model.experts : !this.model.attn) return;
    const grouped = scope === "group";
    if (this.tab === "neurons") {
      const index = this.unit === "neurons" ? this.route.index : null;
      go(this.hrefFor(index !== null ? { unit: "neurons", index, group: grouped } : { unit: grouped ? "experts" : "neurons", index: null, group: false }));
      return;
    }
    this.inAll = !grouped;
    if (this.unit === "heads" && !attnAt(this.model, this.layer)) return;
    const member = this.unit === "attn" || this.unit === "query" || isKQ(this.unit) ? this.unit : null;
    const index = member ? this.route.index : null;
    go(this.hrefFor(member && index !== null ? { unit: member, index, group: grouped } : { unit: grouped ? "heads" : "attn", index: null, group: false }));
  };
  /** In the Attention tab's All, the kind a layer is shown by: the kind being browsed where the layer has it, else its
   * OV neurons, else its heads (a layer with neither). Elsewhere the kind open. */
  private kindAt = (layer: number, kind: Unit): Unit => {
    if (!this.attnAll) return this.unit;
    if (kind === "query" && queryAt(this.model, layer)) return "query";
    if (isKQ(kind) && (kind === "kn" ? knAt : qnAt)(this.model, layer)) return kind;
    return attnAt(this.model, layer) ? "attn" : "heads";
  };
  /** The kind a run of layer changes set out browsing, and the address it last went to: QK neurons scrubbed across a
   * full attention layer (its OV neurons standing in) come back on the next DeltaNet layer, and K or Q neurons
   * scrubbed across the DeltaNet layers on the next softmax layer. */
  private browsing: { kind: Unit; at: string } | null = null;
  /** Choosing a layer adds a history entry; scrubbing across the atlas replaces it. */
  setLayer = (layer: number, commit = true) => {
    if (layer === this.layer && this.route.index === null && this.route.layer !== null) return;
    const kind = this.browsing?.at === location.pathname + location.search ? this.browsing.kind : this.unit;
    const to = this.hrefFor({ layer, index: null, unit: this.kindAt(layer, kind) });
    this.browsing = { kind, at: to };
    go(to, { replace: !commit });
  };
  open = (unit: Unit, layer: number, index: number) => go(this.hrefFor({ unit, layer, index, group: this.groupFor(unit) }));
  /** The next or previous unit in the list (wrapping); from a unit not in it, the list's first. */
  stepTo = (delta: -1 | 1) => {
    if (!this.order.length) return null;
    if (this.position < 0) return this.order[delta === 1 ? 0 : this.order.length - 1];
    return this.order[(this.position + delta + this.order.length) % this.order.length];
  };
  step = (delta: -1 | 1) => {
    const next = this.stepTo(delta);
    if (next !== null) go(this.unitHref(this.unit, this.layer, next), { replace: true });
  };
}

const KEY = Symbol("lens");
export const provideLens = (lens: Lens) => setContext(KEY, lens);
export const useLens = () => getContext<Lens>(KEY);
