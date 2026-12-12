// The explorer's state. The address is the whole of where the viewer is (model, unit, layer, the
// neuron or head, and whether a unit shows among every unit of its tab or in its head or expert); this class reads it from the
// router, loads what that place needs, and changes it only by going to another address. The side read
// and the search's matches are the only state outside the address.
import { getContext, setContext, untrack } from "svelte";
import {
  attnId, expertId, expertOf, expertSpan, headId, loadAttn, loadAttnRows, loadAttnScores, loadExpertIndex, loadExpertLayer, loadHeadIndex,
  loadHeadLayer, loadIndex, loadLayerIndex, loadLineage, loadNeuron, loadScores, loadToken, loadTokenIndex, neuronId,
  type AttnDetail, type AttnScores, type CatalogIndex, type ExpertDetail, type ExpertRow, type HeadDetail, type HeadRow, type IndexRow, type Lineage,
  type NeuronDetail, type TokenDetail, type TokenIndex, type Unit,
} from "../lib/data";
import { DEFAULT_MODEL, MODELS, MODEL_ORDER, attnAt, attnTotal, bandOf, depthColor, traced, type ModelId, type ModelInfo } from "../lib/models";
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
export interface Matches { neurons: Set<string>; heads: Set<string>; attn: Set<string>; experts: Set<string>; tokens: Set<number>; /** The best match's layer, where the atlas's light spreads from. */ from?: number }
export const noMatches = (): Matches => ({ neurons: new Set(), heads: new Set(), attn: new Set(), experts: new Set(), tokens: new Set() });
export const anyMatch = (m: Matches) => m.neurons.size + m.heads.size + m.attn.size + m.experts.size + m.tokens.size > 0;
export const matchKey = (layer: number, index: number) => `${layer}:${index}`;
/** The tab a unit's kind sits under: experts with the neurons they hold, attention neurons with their heads. */
export type Tab = "neurons" | "heads" | "tokens";
export const tabOf = (unit: Unit): Tab => (unit === "experts" ? "neurons" : unit === "attn" ? "heads" : unit);
/** A head or expert as the level above its units: its members are units `first` to `first + count − 1` of the layer, and
 * `member` the one of them shown (null when the head or expert itself is). */
export interface Group { kind: "head" | "expert"; layer: number; index: number; first: number; count: number; member: number | null }

export class Lens {
  // ---------- where the viewer is

  readonly route = $derived<ExploreRoute>(router.route.page === "explore" ? router.route : { page: "explore", model: DEFAULT_MODEL, layer: null, unit: "neurons", index: null, group: false });
  readonly modelId = $derived<ModelId>(this.route.model);
  /** The model's catalog index (declared here, as the level shown depends on it). */
  index = $state<CatalogIndex | null>(null);
  readonly model = $derived<ModelInfo>(MODELS[this.modelId]);
  /** Whether the model is sparse, so that its experts are units of their own. */
  readonly expertPages = $derived<boolean>(!!this.model.experts);
  /** The level shown. */
  readonly unit = $derived<Unit>(this.route.unit);
  readonly tab = $derived<Tab>(tabOf(this.unit));
  readonly layer = $derived<number>(this.route.layer ?? this.model.start[this.unit]);
  /** The tab's second scope, beside All: a sparse model's experts (Neurons) or a gated model's heads (Heads), each
   * opening its units under the atlas. An ungated model's heads are its Attention tab's All. */
  readonly grouped = $derived<boolean>(
    this.unit === "experts" || (this.unit === "heads" && !!this.model.attn) || ((this.unit === "neurons" || this.unit === "attn") && this.route.group));
  /** The unit's connections, full screen. */
  readonly graphOpen = $derived<boolean>(this.route.index !== null && this.route.graph === true);
  readonly band = $derived(bandOf(this.model, this.layer));
  readonly tint = $derived(depthColor(this.model, this.layer));
  /** Gemma 4's every sixth layer attends globally; the rest within a window. */
  readonly globalLayer = $derived(this.model.globalLayers.includes(this.layer));

  // ---------- what has loaded (each tagged with the model it belongs to)

  heads = $state<HeadRow[] | null>(null);
  /** Per layer, one byte per neuron, its legibility 0–255 (the MLP tab's All). */
  scores = $state<Uint8Array[] | null>(null);
  /** The same for attention neurons (the Attention tab's All on a gated model). */
  attnScores = $state<{ model: ModelId; scores: AttnScores } | null>(null);
  /** Every neuron of the current layer. */
  layerRows = $state<{ model: ModelId; layer: number; rows: IndexRow[] } | null>(null);
  neuron = $state<{ model: ModelId; layer: number; n: number; detail: NeuronDetail } | null>(null);
  /** The selected neuron's counterpart across its model's pruning (a pruned model's parent, a parent's child), by its key. */
  lineage = $state<{ key: string; link: Lineage | null } | null>(null);
  headLayer = $state<{ model: ModelId; layer: number; heads: HeadDetail[] } | null>(null);
  /** A sparse model's experts, every layer's, and the current layer's details. */
  experts = $state<{ model: ModelId; rows: ExpertRow[] } | null>(null);
  expertLayer = $state<{ model: ModelId; layer: number; experts: ExpertDetail[] } | null>(null);
  /** Every attention neuron of the current layer, and the selected one's detail. */
  attnRows = $state<{ model: ModelId; layer: number; rows: IndexRow[] } | null>(null);
  attnUnit = $state<{ model: ModelId; layer: number; n: number; detail: AttnDetail } | null>(null);
  /** The kept tokens by how often they're seen, and the selected one. */
  tokenIndex = $state<{ model: ModelId; index: TokenIndex } | null>(null);
  token = $state<{ model: ModelId; id: number; detail: TokenDetail | null } | null>(null);
  /** The catalog itself failed to load. */
  failed = $state(false);
  /** Loads that failed, each by what it asked for (`model/L8/n344`, `model/L8/heads`, …). A failure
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
  attnWidthAt = (layer: number) => (this.index?.id === this.modelId ? this.index.attn?.layerMeta[layer]?.width ?? 0 : 0);
  /** The layer's experts, in index order. */
  readonly expertRows = $derived<ExpertRow[]>(this.experts?.model === this.modelId ? this.experts.rows.filter((row) => row[0] === this.layer) : []);
  /** Shown in its head or expert, the unit's head's or expert's span of units, which j and k step through. */
  private readonly memberSpan = $derived.by<[number, number] | null>(() => {
    const index = this.route.index;
    if (index === null || !this.grouped) return null;
    if (this.unit === "attn") { const width = this.attnWidthAt(this.layer); return width ? [Math.floor(index / width) * width, width] : null; }
    if (this.unit === "neurons" && this.model.experts) return expertSpan(this.model, expertOf(this.model, index));
    return null;
  });
  /** The layer's attention heads, in index order. */
  readonly headRows = $derived.by<HeadRow[]>(() => (this.heads ?? []).filter((row) => row[0] === this.layer).sort((a, b) => a[1] - b[1]));
  /** The layer's attention neurons, most legible first. */
  readonly attnList = $derived<IndexRow[]>(this.attnRows?.model === this.modelId && this.attnRows.layer === this.layer ? [...this.attnRows.rows].sort((a, b) => b[4] - a[4]) : []);
  /** The kept tokens by id, as their field draws them. */
  readonly tokenOrder = $derived<number[]>(this.tokenIndex?.model === this.modelId ? Array.from(this.tokenIndex.index.ids).sort((a, b) => a - b) : []);
  /** Unit numbers in list order, for stepping. */
  readonly order = $derived<number[]>(
    this.memberSpan ? Array.from({ length: this.memberSpan[1] }, (_, i) => this.memberSpan![0] + i)
    : this.unit === "heads" ? this.headRows.map((row) => row[1])
    : this.unit === "experts" ? this.expertRows.map((row) => row[1])
    : this.unit === "attn" ? this.attnList.map((row) => row[1])
    : this.unit === "tokens" ? this.tokenOrder
    : this.neuronRows.map((row) => row[1]),
  );
  /** The unit shown: the one in the address, or the list's first. */
  readonly selected = $derived<number | null>(this.route.index ?? this.order[0] ?? (this.unit === "heads" ? this.headRows[0]?.[1] : this.unit === "neurons" ? this.neuronRows[0]?.[1] : null) ?? null);
  readonly position = $derived(this.selected === null ? -1 : this.order.indexOf(this.selected));
  readonly selectedId = $derived(this.selected === null ? null
    : this.unit === "heads" ? headId(this.layer, this.selected)
    : this.unit === "attn" ? attnId(this.layer, this.selected)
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
  /** The selected attention neuron's head and channel, known from its number before its detail loads. */
  readonly attnPlace = $derived.by(() => {
    if (this.unit !== "attn" || this.selected === null) return null;
    const meta = this.index?.id === this.modelId ? this.index.attn?.layerMeta[this.layer] : undefined;
    if (!meta?.width || !meta.heads) return null;
    return { head: Math.floor(this.selected / meta.width), channel: this.selected % meta.width, heads: meta.heads, width: meta.width };
  });
  /** Whether the selected attention neuron's head is a DeltaNet head (null until its layer's heads are in). */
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
    if (this.unit === "neurons" && this.model.experts) {
      const expert = expertOf(this.model, selected);
      const [first, count] = expertSpan(this.model, expert);
      return { kind: "expert", layer: this.layer, index: expert, first, count, member: selected };
    }
    return null;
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
   * attention neuron's, with no labels to rate them yet, the one that fires harder). */
  private chosenSide = $state<{ key: string | null; side: 0 | 1 } | null>(null);
  readonly side = $derived.by<0 | 1>(() => {
    if (this.chosenSide && this.chosenSide.key === this.neuronKey) return this.chosenSide.side;
    if (this.unit === "attn") {
      const poles = this.attnDetail?.poles;
      return poles?.length === 2 && !poles[1].silent && (poles[0].silent || poles[1].act.top > poles[0].act.top) ? 1 : 0;
    }
    if (this.model.poles === 1) return 0;
    const poles = this.neuronDetail?.poles;
    return poles?.length === 2 && poles[1].score > poles[0].score && !poles[1].silent ? 1 : 0;
  });
  setSide = (side: 0 | 1) => { this.chosenSide = { key: this.neuronKey, side }; };
  /** The selected unit across its model's pruning (neuron-lens findings §20): in a pruned model its parent, in a
   * parent its child, with how it is known; heads stayed one-for-one in the same layers and indices. */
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
    const link = this.lineage?.key === this.neuronKey ? this.lineage.link : null;
    if (!link) return null;
    return {
      model: MODELS[other], role, unit: "neurons" as const, ...link, head: null as number | null,
      href: link.neuron === null ? null : this.hrefFor({ model: other, layer: this.layer, index: link.neuron, group: false }),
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

  readonly neuronKey = $derived(this.selected === null ? null : `${this.modelId}/L${this.layer}/${this.unit === "attn" ? "a" : "n"}${this.selected}`);
  readonly attnRowsKey = $derived(`${this.modelId}/L${this.layer}/attn`);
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
      : this.unit === "experts"
      ? this.failures.includes(this.expertLayerKey)
      : this.unit === "tokens"
      ? this.failures.includes(`${this.modelId}/tokens`) || this.failures.includes(this.tokenKey)
      : this.failures.includes(this.rowsKey) || (this.neuronKey !== null && this.failures.includes(this.neuronKey)),
  );


  readonly totals = $derived({
    neurons: this.model.layers * this.model.mlp, heads: this.model.totalHeads ?? this.model.layers * this.model.heads,
    attn: attnTotal(this.model),
    experts: this.model.layers * (this.model.experts ?? 0),
    tokens: this.index?.id === this.modelId ? this.index.tokens?.kept ?? null : null,
  });
  /** Whether this model's build has a token level (every 3.0 build does). */
  readonly hasTokens = $derived(this.index?.id === this.modelId ? !!this.index.tokens : this.unit === "tokens");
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
    const pole = (this.unit === "attn" ? this.attnDetail : this.neuronDetail)?.poles[this.side];
    return pole ? (pole.silent ? `near-silent ${this.unit === "attn" ? "attention neuron" : "neuron"}` : pole.label.fires || null) : null;
  });
  /** The page's title, as scripts/site/unfurl.js writes it for readers that run no script. Until a unit's label has
   * loaded, the title its page arrived with stands if it is this unit's (unfurl.js wrote it, label and all), so a
   * reader whose catalog fetches fail keeps it. */
  readonly title = $derived.by(() => {
    const name = this.model.name, heads = this.unit === "heads";
    if (this.route.index !== null && this.selectedId) {
      if (this.unitLabel) return `${this.selectedId} · ${clip(this.unitLabel, Math.max(20, 70 - `${this.selectedId} ·  · ${name} · ${SITE_NAME}`.length))} · ${name} · ${SITE_NAME}`;
      return ARRIVED.startsWith(`${this.selectedId} · `) && ARRIVED.endsWith(` · ${name} · ${SITE_NAME}`) ? ARRIVED : `${this.selectedId} · ${name} · ${SITE_NAME}`;
    }
    if (this.unit === "tokens") return `${name} tokens · ${SITE_NAME}`;
    const units = heads ? "attention heads" : this.unit === "attn" ? "attention neurons" : this.unit === "experts" ? "experts" : "neurons";
    if (this.route.layer !== null) return `${name} layer ${this.route.layer} ${units} · ${SITE_NAME}`;
    if (this.unit === "attn" || this.unit === "experts") return `${name} ${units} · ${SITE_NAME}`;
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
    // Attention neurons in All: every one's score, for the field.
    $effect(() => {
      if (this.unit !== "attn" || this.grouped) return;
      const model = this.modelId;
      untrack(() => { if (this.attnScores?.model !== model) this.loadAttnScores(model); });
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
    // Attention neurons: the layer's rows (as a head's page lists its own), then the selected one's detail.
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
    // The layer's heads, all in one file (the attention neurons' page names its head from them too).
    $effect(() => {
      if (this.unit !== "heads" && this.unit !== "attn") return;
      const model = this.modelId;
      const layer = this.layer;
      untrack(() => this.loadHeads(model, layer));
    });
    // A neuron of a pruned pair: its counterpart in the other model.
    $effect(() => {
      if (this.unit !== "neurons" || this.selected === null || !(this.model.prunedFrom || this.model.prunedInto)) return;
      const [key, model, layer, n] = [this.neuronKey!, this.modelId, this.layer, this.selected];
      untrack(() => {
        if (this.lineage?.key === key) return;
        loadLineage(model, layer, n).then((link) => { if (this.neuronKey === key) this.lineage = { key, link }; }, () => {});
      });
    });
    $effect(() => { document.title = this.title; });
    // The page's own words (lib/snapshot.ts): let go once the first view has drawn, put back if it can't load.
    $effect(() => {
      if (this.failed || this.detailFailed) untrack(showSnapshot);
      else if (this.index && (this.selected === null || this.neuronDetail || this.headDetail || this.attnDetail || this.expertDetail || this.tokenDetail)) untrack(dropSnapshot);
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

  loadNeuron(model: ModelId, layer: number, n: number) {
    if (this.neuron?.model === model && this.neuron.layer === layer && this.neuron.n === n) return;
    const key = `${model}/L${layer}/n${n}`;
    this.settle(key);
    loadNeuron(model, layer, n).then((detail) => {
      if (!detail) return this.fail(key);
      if (this.modelId === model && this.layer === layer && this.selected === n) this.neuron = { model, layer, n, detail };
    }, () => this.fail(key));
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
    loadHeadLayer(model, layer).then(
      (heads) => { if (this.modelId === model && this.layer === layer) this.headLayer = { model, layer, heads }; },
      () => this.fail(key),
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
    loadExpertLayer(model, layer).then(
      (experts) => { if (this.modelId === model && this.layer === layer) this.expertLayer = { model, layer, experts }; },
      () => this.fail(key),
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
    const key = `${model}/L${layer}/a${n}`;
    this.settle(key);
    loadAttn(model, layer, n).then((detail) => {
      if (!detail) return this.fail(key);
      if (this.modelId === model && this.layer === layer && this.selected === n) this.attnUnit = { model, layer, n, detail };
    }, () => this.fail(key));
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
    if (this.unit === "attn" && !this.grouped && this.attnScores?.model !== model) this.loadAttnScores(model);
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
    if (this.unit === "tokens") {
      this.loadTokenIndex(model);
      if (this.selected !== null) { this.token = null; this.loadToken(model, this.selected); }
      return;
    }
    this.loadRows(model, this.layer);
    if (this.selected !== null) this.loadNeuron(model, this.layer, this.selected);
  }

  /** Whether a unit of this kind the viewer goes to shows in its head or expert: carried within its tab. */
  private groupFor = (unit: Unit) => (unit === "neurons" || unit === "attn") && this.grouped && this.tab === tabOf(unit);

  // ---------- going places

  /** The address of a place in this model (or another). */
  /** Anywhere but the full-screen graph, unless it is asked for. */
  hrefFor = (place: Partial<Omit<ExploreRoute, "page">>) => {
    return href({ ...this.route, layer: this.layer, graph: false, ...place, page: "explore" });
  };
  unitHref = (unit: Unit, layer: number, index: number | null) => this.hrefFor({ unit, layer, index, group: this.groupFor(unit) });

  /** Another model, at the same place: a neuron of a pruned pair goes to its counterpart where one is traced (a9's
   * call: its parent or child, provisional or not), anything else to the same layer and unit number (clipped to
   * its shape, not matched to anything); listed the same way, the neuron read from the same side. */
  setModel = async (model: ModelId) => {
    if (model === this.modelId) return;
    const [from, key] = [this.modelId, this.neuronKey];
    const to = MODELS[model];
    const clip = (value: number | null, size: number) => (value === null ? null : Math.min(value, size - 1));
    const layer = clip(this.route.layer, to.layers);
    // A level the other model lacks (attention neurons, experts) gives way to the one above or beside it, and an ungated
    // model's heads (its Attention tab's All) to a gated one's attention neurons; a layer's, since a gated model may
    // have ungated layers (Olmo Hybrid's softmax attention). A token's id means nothing in another tokenizer.
    const gated = attnAt(to, layer ?? to.start.attn) > 0;
    const unit = this.unit === "attn" && !gated ? "heads" : this.unit === "experts" && !to.experts ? "neurons"
      : this.unit === "heads" && !this.model.attn && gated ? "attn" : this.unit;
    let index = unit === "tokens" || unit !== this.unit ? null
      : clip(this.route.index, unit === "heads" ? to.heads : unit === "attn" ? attnAt(to, layer ?? to.start.attn) || 1 : unit === "experts" ? to.experts ?? 1 : to.mlp);
    if (this.unit === "neurons" && this.route.index !== null && traced(from, model)) {
      const link = this.lineage?.key === key ? this.lineage.link : await loadLineage(from, this.layer, this.route.index).catch(() => null);
      if (this.modelId !== from || this.neuronKey !== key) return; // the viewer moved on meanwhile
      if (link?.neuron != null) index = link.neuron;
    }
    if (this.unit === "neurons" && index !== null) this.carrySide(model, layer ?? to.start.neurons, index);
    const group = this.route.group && (unit === "neurons" ? !!to.experts : unit === "attn");
    go(this.hrefFor({ model, unit, layer, index, group }));
  };
  /** Another tab, at its All: a gated model's Attention tab opens on its attention neurons. Tokens have no layer, so from
   * them a tab opens at its starting layer. */
  setTab = (tab: Tab) => {
    if (tab === this.tab) return;
    const unit: Unit = tab === "heads" && this.model.attn ? "attn" : tab;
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
  /** All, or the tab's experts or heads: a neuron or attention neuron open stays open, shown in its expert or head
   * (or among every unit of the layer); an expert or head open gives way to the layer's units. */
  setScope = (grouped: boolean) => {
    if (grouped === this.grouped || this.tab === "tokens") return;
    const member = this.tab === "neurons" ? "neurons" : "attn", level = this.tab === "neurons" ? "experts" : "heads";
    if (this.tab === "neurons" ? !this.model.experts : !this.model.attn) return;
    const index = this.unit === member ? this.route.index : null;
    go(this.hrefFor(index !== null ? { unit: member, index, group: grouped } : { unit: grouped ? level : member, index: null, group: false }));
  };
  /** Choosing a layer adds a history entry; scrubbing across the atlas replaces it. */
  setLayer = (layer: number, commit = true) => {
    if (layer === this.layer && this.route.index === null && this.route.layer !== null) return;
    go(this.hrefFor({ layer, index: null }), { replace: !commit });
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
