// The explorer's state. The address is the whole of where the viewer is (model, unit, layer, the
// neuron or head, and whether every neuron of the layer is listed); this class reads it from the
// router, loads what that place needs, and changes it only by going to another address. The filter,
// the side read and the search's matches are the only state outside the address.
import { getContext, setContext, untrack } from "svelte";
import {
  FLAG_AUDIO, FLAG_CROSSMODAL, FLAG_DETECTOR, FLAG_IMAGE, FLAG_PREDICTS, FLAG_SUPPRESSES, ROLES,
  ROLE_CARRIES, ROLE_DUPLICATE, ROLE_INDUCTION, ROLE_NAMES, ROLE_PREVIOUS, ROLE_SINK,
  formatCount, headId, loadHeadIndex, loadHeadLayer, loadIndex, loadLayerIndex, loadLineage, loadNeuron, loadScores, neuronId,
  type CatalogIndex, type HeadDetail, type HeadRow, type IndexRow, type Lineage, type NeuronDetail, type Unit,
} from "../lib/data";
import { DEFAULT_MODEL, MODELS, MODEL_ORDER, bandOf, depthColor, traced, type ModelId, type ModelInfo } from "../lib/models";
import { go, href, router, type ExploreRoute } from "../lib/router.svelte";
import { setTermsModel } from "../lib/translate.svelte";

export interface Filter { value: string; label: string; neurons?: number; heads?: number; hint?: string }

const NEURON_FILTERS: Filter[] = [
  { value: "all", label: "All", hint: "Every neuron, whatever it does" },
  { value: "predicts", label: "Predictors", neurons: FLAG_PREDICTS, hint: "Fires just before a word it pushes" },
  { value: "suppresses", label: "Suppressors", neurons: FLAG_SUPPRESSES, hint: "Holds back the word about to come" },
  { value: "detector", label: "One token", neurons: FLAG_DETECTOR, hint: "Most top firings land on one token" },
];
const MEDIA_FILTERS: Filter[] = [
  { value: "image", label: "Images", neurons: FLAG_IMAGE, hint: "Fires reliably on one kind of image" },
  { value: "audio", label: "Sound", neurons: FLAG_AUDIO, hint: "Fires reliably on one kind of sound" },
  { value: "crossmodal", label: "Text and media", neurons: FLAG_CROSSMODAL, hint: "Its image or sound label holds in text too" },
];
const HEAD_ROLES = [ROLE_INDUCTION, ROLE_DUPLICATE, ROLE_PREVIOUS, ROLE_SINK, ROLE_CARRIES, ROLE_NAMES];

/** Search matches, as "layer:index" keys, lit up on the atlas and in the list. */
export interface Matches { neurons: Set<string>; heads: Set<string>; /** The best match's layer, where the atlas's light spreads from. */ from?: number }
export const matchKey = (layer: number, index: number) => `${layer}:${index}`;

export class Lens {
  // ---------- where the viewer is

  readonly route = $derived<ExploreRoute>(router.route.page === "explore" ? router.route : { page: "explore", model: DEFAULT_MODEL, layer: null, unit: "neurons", index: null, all: false });
  readonly modelId = $derived<ModelId>(this.route.model);
  readonly model = $derived<ModelInfo>(MODELS[this.modelId]);
  readonly unit = $derived<Unit>(this.route.unit);
  readonly layer = $derived<number>(this.route.layer ?? this.model.start[this.unit]);
  /** Every neuron of the layer, not only the easiest (always, for an unlabelled model: it has no easiest). */
  readonly all = $derived<boolean>(this.unit === "neurons" && (this.route.all || !this.model.labelled));
  /** The unit's connections, full screen. */
  readonly graphOpen = $derived<boolean>(this.route.index !== null && this.route.graph === true);
  readonly band = $derived(bandOf(this.model, this.layer));
  readonly tint = $derived(depthColor(this.model, this.layer));
  /** Gemma 4's every sixth layer attends globally; the rest within a window. */
  readonly globalLayer = $derived(this.model.globalLayers.includes(this.layer));

  // ---------- what has loaded (each tagged with the model it belongs to)

  index = $state<CatalogIndex | null>(null);
  heads = $state<HeadRow[] | null>(null);
  /** All mode: per layer, one byte per neuron, its readability 0–255. */
  scores = $state<Uint8Array[] | null>(null);
  /** All mode: every neuron of the current layer. */
  layerRows = $state<{ model: ModelId; layer: number; rows: IndexRow[] } | null>(null);
  neuron = $state<{ model: ModelId; layer: number; n: number; detail: NeuronDetail } | null>(null);
  /** The selected neuron's counterpart across its model's pruning (a pruned model's parent, a parent's child), by its key. */
  lineage = $state<{ key: string; link: Lineage | null } | null>(null);
  headLayer = $state<{ model: ModelId; layer: number; heads: HeadDetail[] } | null>(null);
  /** The catalog itself failed to load. */
  failed = $state(false);
  /** Loads that failed, each by what it asked for (`model/L8/n344`, `model/L8/heads`, …). A failure
   * shows only while the viewer is still where it was asked for, so a late one can't mark another. */
  failures = $state<string[]>([]);

  // ---------- state outside the address

  filter = $state("all");
  matches = $state<Matches>({ neurons: new Set(), heads: new Set() });
  /** The search result being looked at (arrowed to or pointed at): the atlas picks out its bar. */
  peek = $state<{ unit: Unit; layer: number; index: number } | null>(null);

  // ---------- the list of the current layer

  readonly filters = $derived.by<Filter[]>(() => {
    if (this.unit === "heads") {
      const present = (this.heads ?? []).reduce((bits, row) => bits | row[9], 0);
      return [{ value: "all", label: "All", hint: "Every head, whatever it does" }, ...ROLES.filter((role) => HEAD_ROLES.includes(role.bit) && (present & role.bit)).map((role) => ({ value: String(role.bit), label: role.short, heads: role.bit, hint: role.describe }))];
    }
    const base = this.model.media.length ? [...NEURON_FILTERS, ...MEDIA_FILTERS] : NEURON_FILTERS;
    return this.index?.id === this.modelId && this.index.sharedStart !== undefined
      ? [...base, { value: "shared", label: "Shared expert", hint: "Neurons in the shared expert, gated by one row per layer" }]
      : base;
  });
  readonly activeFilter = $derived(this.filters.find((filter) => filter.value === this.filter) ?? this.filters[0]);

  /** Whether a neuron row or head row passes the filter. */
  passesNeuron = (row: IndexRow) =>
    this.activeFilter.value === "shared"
      ? this.index?.sharedStart !== undefined && row[1] >= this.index.sharedStart
      : !this.activeFilter.neurons || (row[5] & this.activeFilter.neurons) !== 0;
  passesHead = (row: HeadRow) => !this.activeFilter.heads || (row[9] & this.activeFilter.heads) !== 0;

  /** The layer's easiest neurons (or, in All mode, all of them), most readable first. */
  readonly neuronRows = $derived.by<IndexRow[]>(() => {
    if (this.all) return this.layerRows?.model === this.modelId && this.layerRows.layer === this.layer ? [...this.layerRows.rows].sort((a, b) => b[4] - a[4]) : [];
    return (this.index?.id === this.modelId ? this.index.neurons : []).filter((row) => row[0] === this.layer).sort((a, b) => b[4] - a[4]);
  });
  /** The layer's attention heads, in index order. */
  readonly headRows = $derived.by<HeadRow[]>(() => (this.heads ?? []).filter((row) => row[0] === this.layer).sort((a, b) => a[1] - b[1]));
  /** The list as shown: the filter applied. */
  readonly listNeurons = $derived(this.neuronRows.filter(this.passesNeuron));
  readonly listHeads = $derived(this.headRows.filter(this.passesHead));
  /** Neuron or head numbers in list order, for stepping. */
  readonly order = $derived<number[]>(this.unit === "heads" ? this.listHeads.map((row) => row[1]) : this.listNeurons.map((row) => row[1]));
  /** The unit shown: the one in the address, or the list's first. */
  readonly selected = $derived<number | null>(this.route.index ?? this.order[0] ?? (this.unit === "heads" ? this.headRows[0]?.[1] : this.neuronRows[0]?.[1]) ?? null);
  readonly position = $derived(this.selected === null ? -1 : this.order.indexOf(this.selected));
  readonly selectedId = $derived(this.selected === null ? null : this.unit === "heads" ? headId(this.layer, this.selected) : neuronId(this.layer, this.selected));
  /** The selected unit's row in its index, when listed. */
  readonly selectedNeuronRow = $derived(this.unit === "neurons" && this.selected !== null ? this.neuronRows.find((row) => row[1] === this.selected) ?? null : null);
  readonly selectedHeadRow = $derived(this.unit === "heads" && this.selected !== null ? this.headRows.find((row) => row[1] === this.selected) ?? null : null);

  readonly neuronDetail = $derived<NeuronDetail | null>(
    this.unit === "neurons" && this.neuron && this.neuron.model === this.modelId && this.neuron.layer === this.layer && this.neuron.n === this.selected ? this.neuron.detail : null,
  );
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
  /** The side of the selected neuron being read: the viewer's choice for this neuron, or else its clearer side. */
  private chosenSide = $state<{ key: string | null; side: 0 | 1 } | null>(null);
  readonly side = $derived.by<0 | 1>(() => {
    if (this.model.poles === 1) return 0;
    if (this.chosenSide && this.chosenSide.key === this.neuronKey) return this.chosenSide.side;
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
        href: this.hrefFor({ model: other, unit: "heads", layer: this.layer, index: this.selected, all: false }),
      };
    }
    const link = this.lineage?.key === this.neuronKey ? this.lineage.link : null;
    if (!link) return null;
    return {
      model: MODELS[other], role, unit: "neurons" as const, ...link, head: null as number | null,
      href: link.neuron === null ? null : this.hrefFor({ model: other, layer: this.layer, index: link.neuron, all: false }),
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

  readonly neuronKey = $derived(this.selected === null ? null : `${this.modelId}/L${this.layer}/n${this.selected}`);
  readonly rowsKey = $derived(`${this.modelId}/L${this.layer}/rows`);
  readonly headLayerKey = $derived(`${this.modelId}/L${this.layer}/heads`);
  readonly headIndexKey = $derived(`${this.modelId}/heads`);
  readonly scoresKey = $derived(`${this.modelId}/scores`);
  /** What the reading pane needs here failed to load: it offers to try again. */
  readonly detailFailed = $derived(
    this.unit === "heads"
      ? this.failures.includes(this.headLayerKey) || (!this.heads && this.failures.includes(this.headIndexKey))
      : (this.all && this.failures.includes(this.rowsKey)) || (this.neuronKey !== null && this.failures.includes(this.neuronKey)),
  );


  readonly totals = $derived({ neurons: this.model.layers * this.model.mlp, heads: this.model.totalHeads ?? this.model.layers * this.model.heads, easiest: this.index?.id === this.modelId ? this.index.neurons.length : null });
  readonly title = $derived(this.route.index !== null && this.selectedId ? `${this.selectedId} · ${this.model.name} · Neuron Lens` : this.route.layer !== null || this.modelId !== DEFAULT_MODEL ? `${this.model.name} · Neuron Lens` : "Neuron Lens");

  constructor() {
    // A new model: drop what belonged to the last one, then load its index and heads.
    $effect(() => {
      const model = this.modelId;
      untrack(() => {
        setTermsModel(model);
        this.matches = { neurons: new Set(), heads: new Set() };
        this.failed = false;
        this.scores = null;
        this.heads = null;
        this.loadIndex(model);
        this.loadHeadIndex(model);
      });
    });
    // A new unit: the filter starts over. A new model keeps it, showing All until (or unless) the model has it.
    $effect(() => {
      void this.unit;
      untrack(() => (this.filter = "all"));
    });
    $effect(() => { if (this.model.labelled && this.unit === "neurons") this.listedAll = this.route.all; });
    // All mode: every neuron's score (for the atlas) and the current layer's rows (for the list).
    $effect(() => {
      if (!this.all) return;
      const model = this.modelId;
      const layer = this.layer;
      untrack(() => {
        if (!this.scores) this.loadScores(model);
        this.loadRows(model, layer);
      });
    });
    // The selected neuron's detail. Where its record sits depends on the index's shape: loadNeuron waits for it.
    $effect(() => {
      if (this.unit !== "neurons" || this.selected === null) return;
      const model = this.modelId;
      const layer = this.layer;
      const n = this.selected;
      untrack(() => this.loadNeuron(model, layer, n));
    });
    // The layer's heads, all in one file.
    $effect(() => {
      if (this.unit !== "heads") return;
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
    // A neuron in the address that isn't among the layer's easiest opens in All mode.
    $effect(() => {
      const { route, index } = this;
      if (route.unit !== "neurons" || route.index === null || route.all || !this.model.labelled || route.layer === null || index?.id !== route.model) return;
      if (!index.neurons.some((row) => row[0] === route.layer && row[1] === route.index)) untrack(() => go({ ...route, all: true }, { replace: true }));
    });
    $effect(() => { document.title = this.title; });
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

  loadHeadIndex(model: ModelId) {
    const key = `${model}/heads`;
    this.settle(key);
    loadHeadIndex(model).then((heads) => { if (this.modelId === model) this.heads = heads; }, () => this.fail(key));
  }

  /** Ask again for whatever the current place is missing. */
  retry() {
    const model = this.modelId;
    if (this.index?.id !== model) this.loadIndex(model);
    if (this.all && !this.scores) this.loadScores(model);
    if (this.unit === "heads") {
      if (!this.heads) this.loadHeadIndex(model);
      this.loadHeads(model, this.layer);
      return;
    }
    if (this.all) this.loadRows(model, this.layer);
    if (this.selected !== null) this.loadNeuron(model, this.layer, this.selected);
  }

  // ---------- going places

  /** The address of a place in this model (or another). */
  /** Anywhere but the full-screen graph, unless it is asked for. */
  hrefFor = (place: Partial<Omit<ExploreRoute, "page">>) => {
    const route: ExploreRoute = { ...this.route, layer: this.layer, graph: false, ...place, page: "explore" };
    return href(MODELS[route.model].labelled ? route : { ...route, all: false }); // an unlabelled model lists every neuron anyway
  };
  unitHref = (unit: Unit, layer: number, index: number | null) => this.hrefFor({ unit, layer, index, all: unit === "neurons" && this.all });

  /** Another model, at the same place: a neuron of a pruned pair goes to its counterpart where one is traced (a9's
   * call: its parent or child, provisional or not), anything else to the same layer and unit number (clipped to
   * its shape, not matched to anything); listed the same way, the neuron read from the same side. */
  setModel = async (model: ModelId) => {
    if (model === this.modelId) return;
    const [from, key] = [this.modelId, this.neuronKey];
    const to = MODELS[model];
    const clip = (value: number | null, size: number) => (value === null ? null : Math.min(value, size - 1));
    const layer = clip(this.route.layer, to.layers);
    let index = clip(this.route.index, this.unit === "heads" ? to.heads : to.mlp);
    if (this.unit === "neurons" && this.route.index !== null && traced(from, model)) {
      const link = this.lineage?.key === key ? this.lineage.link : await loadLineage(from, this.layer, this.route.index).catch(() => null);
      if (this.modelId !== from || this.neuronKey !== key) return; // the viewer moved on meanwhile
      if (link?.neuron != null) index = link.neuron;
    }
    if (this.unit === "neurons" && index !== null) this.carrySide(model, layer ?? to.start.neurons, index);
    const all = this.unit === "neurons" && (this.model.labelled ? this.route.all : this.listedAll);
    go(this.hrefFor({ model, layer, index, all }));
  };
  /** Whether the last labelled model's neurons were all listed: an unlabelled model lists them all
   * anyway, so a trip through a base model and back keeps Easiest or All as it was. */
  private listedAll = false;
  setUnit = (unit: Unit) => {
    if (unit === this.unit) return;
    go(this.hrefFor({ unit, index: null, all: false }));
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
  setAll = (all: boolean) => {
    if (all === this.all) return;
    go(this.hrefFor({ all, index: all ? this.route.index : null }));
  };
  /** Choosing a layer adds a history entry; scrubbing across the atlas replaces it. */
  setLayer = (layer: number, commit = true) => {
    if (layer === this.layer && this.route.index === null && this.route.layer !== null) return;
    go(this.hrefFor({ layer, index: null }), { replace: !commit });
  };
  open = (unit: Unit, layer: number, index: number) => {
    const all = unit === "neurons" && (this.all || (this.index?.id === this.modelId && !this.index.neurons.some((row) => row[0] === layer && row[1] === index)));
    go(this.hrefFor({ unit, layer, index, all }));
  };
  /** The next or previous unit in the list (wrapping); from a unit the filter hides, the list's first. */
  stepTo = (delta: -1 | 1) => {
    if (!this.order.length) return null;
    if (this.position < 0) return this.order[delta === 1 ? 0 : this.order.length - 1];
    return this.order[(this.position + delta + this.order.length) % this.order.length];
  };
  step = (delta: -1 | 1) => {
    const next = this.stepTo(delta);
    if (next !== null) go(this.unitHref(this.unit, this.layer, next), { replace: true });
  };

  /** Figures for the intro: neurons, heads, layers. */
  readonly figures = $derived([
    {
      value: formatCount(this.totals.neurons),
      label: "neurons",
      tip: this.model.experts && this.model.expertWidth
        ? `${formatCount(this.model.mlp)} to a layer (${this.model.experts} experts × ${formatCount(this.model.expertWidth)}${this.model.mlp > this.model.experts * this.model.expertWidth ? ` + ${formatCount(this.model.mlp - this.model.experts * this.model.expertWidth)} shared` : ""})`
        : `${formatCount(this.model.mlp)} to a layer`,
    },
    { value: formatCount(this.totals.heads), label: "heads", tip: `${this.model.heads} to a layer` },
    { value: String(this.model.layers), label: "layers", tip: "Each: attention, then an MLP" },
  ]);
}

const KEY = Symbol("lens");
export const provideLens = (lens: Lens) => setContext(KEY, lens);
export const useLens = () => getContext<Lens>(KEY);
