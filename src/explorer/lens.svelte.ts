// The explorer's state. The address is the whole of where the viewer is (model, layer, the kind of unit and the one
// open, and whether it shows among every unit of its tab or in its head or expert); this class reads it from the
// router, loads what that place needs, and changes it only by going to another address. The side read
// and the search's matches are the only state outside the address. Every kind of unit (lib/units.ts) loads and moves
// the same way: what one has that another doesn't is in the model's shape.
import { getContext, setContext, untrack } from "svelte";
import {
  loadBlocks, loadBuild, loadDetail, loadIndex, loadLineage, loadRows, loadScores, loadToken, loadTokenIndex, loadVocabulary, titled,
  type BlockRow, type CatalogIndex, type Detail, type Lineage, type Row, type Scores, type TokenDetail, type TokenIndex,
} from "../lib/data";
import { DEFAULT_MODEL, MODELS, MODEL_ORDER, bandOf, traced, type ModelId, type ModelInfo } from "../lib/models";
import { go, href, router, type ExploreRoute } from "../lib/router.svelte";
import { setTermsModel } from "../lib/translate.svelte";
import { HOME_TITLE, SITE_NAME } from "../lib/site";
import { dropSnapshot, showSnapshot } from "../lib/snapshot";
import {
  ATTENTION_SITES, SITE, SITES, blockOf, blocksAt, countAt, hasSite, isNeuron, sharedAt, standIn, totalOf, unitId, widthAt,
  type Block, type Kind, type NeuronSite, type Site, type Tab, tintAt,
} from "../lib/units";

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
export interface Matches { units: Record<Site, Set<string>>; tokens: Set<number>; /** The best match's layer, where the atlas's light spreads from. */ from?: number }
export const noMatches = (): Matches => ({ units: { mlp: new Set(), ov: new Set(), qk: new Set(), k: new Set(), q: new Set(), head: new Set(), expert: new Set() }, tokens: new Set() });
export const anyMatch = (m: Matches) => m.tokens.size > 0 || SITES.some((site) => m.units[site].size > 0);
export const matchKey = (layer: number, index: number) => `${layer}:${index}`;
/** A head's title among others: the clearer of the two labels this model's checks trust (its card's), or before it is
 * labelled the tokens it peaks on. */
export function headTitle(row: BlockRow, model: ModelInfo): string {
  return titled(model, "head", row.labels) || row.title || "";
}
/** How long a unit read before its vocabulary waits for the vocabulary before it is shown without it (ms). */
const EARLY_GRACE = 250;
const graced = () => new Promise<true>((done) => setTimeout(() => done(true), EARLY_GRACE));
/** The tab a kind sits under: experts with the neurons they hold, attention's neurons with their heads. */
export const tabOf = (kind: Kind): Tab => (kind === "token" ? "tokens" : SITE[kind].tab);
/** What a tab opens on. */
const OPENS: Record<Tab, Kind> = { mlp: "mlp", attention: "ov", tokens: "token" };
/** A tab's scope: All (its every neuron), or its experts or heads (`group`), each opening its units under the atlas. */
export type Scope = "all" | "group";
/** A block as the level above its units, a strip under the atlas: its members are `site`'s units `first` to
 * `first + count − 1` of the layer, and `member` the one of them shown (null when the block itself is). A QK or KV head
 * holds a layer's QK or K neurons for every head reading it (`readers`). */
export interface Group { block: Block; site: NeuronSite; layer: number; index: number; first: number; count: number; member: number | null; readers?: number[] }

const range = (n: number, first = 0) => Array.from({ length: n }, (_, i) => first + i);

export class Lens {
  // ---------- where the viewer is

  readonly route = $derived<ExploreRoute>(router.route.page === "explore" ? router.route : { page: "explore", model: DEFAULT_MODEL, layer: null, kind: "mlp", index: null, group: false });
  readonly modelId = $derived<ModelId>(this.route.model);
  readonly model = $derived<ModelInfo>(MODELS[this.modelId]);
  /** The kind of unit shown. */
  readonly kind = $derived<Kind>(this.route.kind);
  /** The same where it has layers (not a token). */
  readonly site = $derived<Site | null>(this.kind === "token" ? null : this.kind);
  readonly tab = $derived<Tab>(tabOf(this.kind));
  readonly layer = $derived<number>(this.route.layer ?? this.model.start[this.kind]);
  /** Whether the tab's second scope is open, beside All: its heads or experts, or a neuron shown in its own. */
  readonly grouped = $derived<boolean>(this.kind === "head" || this.kind === "expert" || (isNeuron(this.kind) && this.route.group));
  readonly scope = $derived<Scope>(this.grouped ? "group" : "all");
  /** The unit's connections, full screen. */
  readonly graphOpen = $derived<boolean>(this.route.index !== null && this.route.graph === true);
  readonly band = $derived(bandOf(this.model, this.layer));
  /** The accent: the colour of what is shown (units.ts), a synthetic neuron's from the second ramp. */
  readonly tint = $derived(tintAt(this.model, this.kind, this.layer));
  /** Gemma 4's every sixth layer attends globally; the rest within a window. */
  readonly globalLayer = $derived(this.model.globalLayers.includes(this.layer));

  // ---------- what has loaded (each tagged with the model it belongs to)

  index = $state.raw<CatalogIndex | null>(null);
  /** Per kind of neuron, every one's strength (the atlas's All), and the current layer's rows. */
  private scoresIn = $state.raw<Partial<Record<NeuronSite, { model: ModelId; scores: Scores }>>>({});
  private rowsIn = $state.raw<Partial<Record<NeuronSite, { model: ModelId; layer: number; rows: Row[] }>>>({});
  /** Every layer's heads, and a sparse model's experts. */
  private blocksIn = $state.raw<Partial<Record<"head" | "expert", { model: ModelId; rows: BlockRow[] }>>>({});
  /** The selected unit's detail, by its key. */
  private unitIn = $state<{ key: string; detail: Detail } | null>(null);
  /** The selected neuron's counterpart across its model's pruning (a pruned model's parent, a parent's child), by its key. */
  lineage = $state<{ key: string; link: Lineage | null } | null>(null);
  /** The kept tokens by how often they're seen, and the selected one. */
  tokenIndex = $state.raw<{ model: ModelId; index: TokenIndex } | null>(null);
  token = $state<{ model: ModelId; id: number; detail: TokenDetail | null } | null>(null);
  /** The catalog itself failed to load. */
  failed = $state(false);
  /** Loads that failed, each by what it asked for (`model/L8n344`, `model/rows:mlp:8`, …). A failure
   * shows only while the viewer is still where it was asked for, so a late one can't mark another. */
  failures = $state<string[]>([]);

  /** Whether a kind's units have words from the labeller, in this model's build. */
  labelled = (site: Site) => this.index?.id === this.modelId && !!this.index.sites[site]?.labelled;
  /** What has loaded of this model's, or null while it hasn't. */
  scoresOf = (site: NeuronSite) => { const got = this.scoresIn[site]; return got?.model === this.modelId ? got.scores : null; };
  rowsOf = (site: NeuronSite) => { const got = this.rowsIn[site]; return got?.model === this.modelId && got.layer === this.layer ? got.rows : null; };
  blockRows = (site: "head" | "expert") => { const got = this.blocksIn[site]; return got?.model === this.modelId ? got.rows : null; };
  /** A head's or expert's row (its labels, its pattern). */
  blockRow = (site: "head" | "expert", layer: number, unit: number) => {
    const row = this.blockRows(site)?.[layer * countAt(this.model, site, layer) + unit];
    return row?.layer === layer && row.unit === unit ? row : this.blockRows(site)?.find((r) => r.layer === layer && r.unit === unit) ?? null;
  };

  // ---------- state outside the address

  matches = $state<Matches>(noMatches());
  /** The search result being looked at (arrowed to or pointed at): the atlas picks out its bar. */
  peek = $state<{ kind: Kind; layer: number; index: number } | null>(null);
  /** The next unit was chosen from its connections: the unit view brings it into view (UnitView.svelte). */
  revealing = false;

  // ---------- the list of the current layer

  /** The kept tokens by id, as their field draws them. */
  readonly tokenOrder = $derived<number[]>(this.tokenIndex?.model === this.modelId ? Array.from(this.tokenIndex.index.ids).sort((a, b) => a - b) : []);
  /** Unit numbers in list order, for stepping: a head's or expert's by number, a neuron shown in its block with the
   * block's others, and else the layer's most legible first. */
  readonly order = $derived.by<number[]>(() => {
    const { kind, model, layer } = this;
    if (kind === "token") return this.tokenOrder;
    if (!isNeuron(kind)) return range(countAt(model, kind, layer));
    if (this.grouped && this.route.index !== null) {
      const own = blockOf(model, kind, layer, this.route.index);
      if (own) return range(own.width, own.first);
    }
    return [...this.rowsOf(kind) ?? []].sort((a, b) => b.score - a.score).map((row) => row.unit);
  });
  /** The unit shown: the one in the address, or the list's first. */
  readonly selected = $derived<number | null>(this.route.index ?? this.order[0] ?? null);
  readonly position = $derived(this.selected === null ? -1 : this.order.indexOf(this.selected));
  readonly selectedId = $derived(this.selected === null ? null : this.kind === "token" ? `t${this.selected}` : unitId(this.model, this.kind, this.layer, this.selected));
  /** The selected unit across every model: what its detail, lineage and side are kept by. */
  readonly unitKey = $derived(this.selectedId === null ? null : `${this.modelId}/${this.selectedId}`);
  /** The selected neuron's row in its layer's list, and the selected head's or expert's. */
  readonly selectedRow = $derived(isNeuron(this.kind) && this.selected !== null ? this.rowsOf(this.kind)?.[this.selected] ?? null : null);
  readonly selectedBlock = $derived((this.kind === "head" || this.kind === "expert") && this.selected !== null ? this.blockRow(this.kind, this.layer, this.selected) : null);
  readonly detail = $derived<Detail | null>(this.unitKey !== null && this.unitIn?.key === this.unitKey ? this.unitIn.detail : null);
  readonly tokenDetail = $derived<TokenDetail | null>(this.kind === "token" && this.token?.model === this.modelId && this.token.id === this.selected ? this.token.detail : null);

  /** The block holding the selected neuron, and its channel in it. */
  readonly place = $derived.by(() => {
    const { kind, model, layer, selected } = this;
    if (!isNeuron(kind) || selected === null) return null;
    const own = blockOf(model, kind, layer, selected), block = SITE[kind].block;
    return own && block ? { ...own, kind: block, readers: this.readersOf(layer, block, own.block) } : null;
  });
  /** The heads that read a layer's QK or KV head: those whose own it is, or before the heads are in, the ones the ratio
   * of heads to it gives. */
  readersOf = (layer: number, block: Block, index: number): number[] => {
    const shared = sharedAt(this.model, layer);
    if (!shared || (block !== "qk" && block !== "kv")) return [];
    const listed = this.blockRows("head")?.filter((row) => row.layer === layer && row.kv === index).map((row) => row.unit);
    return listed?.length ? listed : range(shared.ratio, index * shared.ratio);
  };
  /** The KV or QK head the selected head reads through, and every head of the layer that shares it. */
  readonly keyHead = $derived.by(() => {
    if (this.kind !== "head" || this.selected === null) return null;
    const shared = sharedAt(this.model, this.layer);
    if (!shared) return null;
    const index = this.selectedBlock?.kv ?? this.detail?.head?.kv ?? Math.floor(this.selected / shared.ratio);
    return { ...shared, index, readers: this.readersOf(this.layer, shared.block, index) };
  });
  /** The strips under the atlas in the Heads or Experts scope, each a block's units: a head's Q neurons and OV neurons,
   * then those of the KV or QK head it reads through; for one of a head's own neurons the head's still, and for one of a KV
   * or QK head's its alone; an expert's neurons. */
  readonly strips = $derived.by<Group[]>(() => {
    const { kind, model, layer, selected } = this;
    if (!this.grouped || selected === null || kind === "token") return [];
    const strip = (site: NeuronSite, index: number, readers?: number[]): Group => {
      const width = widthAt(model, site, layer), first = index * width, last = index === blocksAt(model, site, layer) - 1;
      return { block: SITE[site].block!, site, layer, index, first, count: last ? countAt(model, site, layer) - first : width, member: kind === site ? selected : null, readers };
    };
    if (kind === "expert") return [strip("mlp", selected)];
    const place = this.place;
    if (kind === "mlp") return place ? [strip("mlp", place.block)] : [];
    if (kind === "k" || kind === "qk") return place ? [strip(kind, place.block, place.readers)] : [];
    const head = kind === "head" ? selected : place!.block, key = this.keyHead;
    return [...(["q", "ov"] as const).filter((site) => countAt(model, site, layer)).map((site) => strip(site, head)), ...(key ? [strip(key.site, key.index, key.readers)] : [])];
  });
  /** The head or expert the atlas marks in that scope: the one shown, the one holding the neuron shown, or the first
   * reading its KV or QK head. */
  readonly marked = $derived.by<number | null>(() => {
    if (!this.grouped || this.selected === null) return null;
    if (!isNeuron(this.kind)) return this.selected;
    return this.place?.readers[0] ?? this.place?.block ?? null;
  });

  /** The side of the selected neuron being read: the viewer's choice for this neuron, or else its clearer side. */
  private chosenSide = $state<{ key: string | null; side: 0 | 1 } | null>(null);
  readonly side = $derived.by<0 | 1>(() => {
    if (this.chosenSide && this.chosenSide.key === this.unitKey) return this.chosenSide.side;
    const [plus, minus] = this.detail?.poles ?? [];
    return minus && !minus.silent && (plus.silent || minus.score > plus.score) ? 1 : 0;
  });
  setSide = (side: 0 | 1) => { this.chosenSide = { key: this.unitKey, side }; };
  /** The selected unit across its model's pruning (neuron-lens findings §20): in a pruned model its parent, in a
   * parent its child, with how it is known; heads stayed one-for-one in the same layers and indices, and with them their
   * own channels (their lineage records say how sure each is). A synthetic neuron has none: each model's basis is its own. */
  readonly lineagePlace = $derived.by(() => {
    const other = this.model.prunedFrom ?? this.model.prunedInto, { kind, layer, selected } = this;
    if (!other || !MODEL_ORDER.includes(other) || selected === null || kind === "token" || kind === "expert") return null;
    const role = this.model.prunedFrom ? ("parent" as const) : ("child" as const), model = MODELS[other];
    const link = kind === "head" ? { neuron: selected, status: "identified" as const } : this.lineage?.key === this.unitKey ? this.lineage.link : null;
    if (!link) return null;
    return {
      model, role, kind, ...link,
      href: link.neuron === null ? null : this.hrefFor({ model: other, kind, layer, index: link.neuron, group: kind !== "mlp" && this.route.group }),
    };
  });
  /** Going to another model's neuron from this one, read from the same side. */
  carrySide = (model: ModelId, layer: number, index: number) => {
    if (this.site && isNeuron(this.site) && (this.detail || this.chosenSide?.key === this.unitKey)) this.chosenSide = { key: `${model}/${unitId(MODELS[model], this.site, layer, index)}`, side: this.side };
  };

  // ---------- what this place needs, by the key each load is known by

  private keyOf = { rows: (site: Site, layer: number) => `${this.modelId}/rows:${site}:${layer}`, scores: (site: Site) => `${this.modelId}/scores:${site}`, blocks: (site: Site) => `${this.modelId}/blocks:${site}`, tokens: () => `${this.modelId}/tokens` };
  lost = (key: string | null) => key !== null && this.failures.includes(key);
  rowsLost = (site: NeuronSite) => this.lost(this.keyOf.rows(site, this.layer));
  scoresLost = (site: NeuronSite) => this.lost(this.keyOf.scores(site));
  blocksLost = (site: "head" | "expert") => this.lost(this.keyOf.blocks(site));
  /** What the reading pane needs here failed to load: it offers to try again. */
  readonly detailFailed = $derived(this.lost(this.unitKey) || (this.kind === "token" ? this.lost(this.keyOf.tokens()) : isNeuron(this.kind) && this.rowsLost(this.kind)));
  /** The kinds of neuron the atlas draws in the tab's All: the MLP's, or all of attention's the model has. */
  readonly fields = $derived<NeuronSite[]>(this.tab === "mlp" ? ["mlp"] : this.tab === "attention" ? ATTENTION_SITES.filter((site) => hasSite(this.model, site)) : []);

  readonly totals = $derived({
    mlp: totalOf(this.model, "mlp"), attention: ATTENTION_SITES.reduce((sum, site) => sum + totalOf(this.model, site), 0),
    heads: totalOf(this.model, "head"), experts: totalOf(this.model, "expert"),
    tokens: this.index?.id === this.modelId ? this.index.tokens?.kept ?? null : null,
  });
  /** Whether this model's build has a token level. Until its index says, the tab stays as it
   * was (the last model's answer, or there from the start), so the tabs don't lose one and gain it back at each model. */
  readonly hasTokens = $derived(this.kind === "token" || (this.index ? !!this.index.tokens : true));
  /** What the selected unit is, in the words its page's title gives it: a neuron's first label on the side read (both
   * ends of a QK, K or Q neuron's match), a head's surer card label. */
  readonly unitLabel = $derived.by(() => {
    const { kind } = this;
    if (kind === "token") return this.tokenDetail ? `“${this.tokenDetail.token}”` : null;
    if (kind === "head") return (this.selectedBlock && headTitle({ ...this.selectedBlock, title: "" }, this.model)) || null;
    const pole = this.detail?.poles[this.side];
    if (!pole) return null;
    if (pole.silent) return `near-silent ${SITE[kind].name}`;
    return titled(this.model, kind, pole.labels) || null;
  });
  /** The page's title, as scripts/site/unfurl.js writes it for readers that run no script. Until a unit's label has
   * loaded, the title its page arrived with stands if it is this unit's (unfurl.js wrote it, label and all), so a
   * reader whose catalog fetches fail keeps it. */
  readonly title = $derived.by(() => {
    const name = this.model.name, { kind } = this;
    if (this.route.index !== null && this.selectedId) {
      if (this.unitLabel) return `${this.selectedId} · ${clip(this.unitLabel, Math.max(10, 70 - `${this.selectedId} ·  · ${name} · ${SITE_NAME}`.length))} · ${name} · ${SITE_NAME}`;
      return ARRIVED.startsWith(`${this.selectedId} · `) && ARRIVED.endsWith(` · ${name} · ${SITE_NAME}`) ? ARRIVED : `${this.selectedId} · ${name} · ${SITE_NAME}`;
    }
    if (kind === "token") return `${name} tokens · ${SITE_NAME}`;
    const units = kind === "head" ? "attention heads" : SITE[kind].plural;
    if (this.route.layer !== null) return `${name} layer ${this.route.layer} ${units} · ${SITE_NAME}`;
    if (kind !== "mlp" && kind !== "head") return `${name} ${units} · ${SITE_NAME}`;
    if (this.modelId === DEFAULT_MODEL && kind === "mlp") return HOME_TITLE;
    return `${name} ${kind === "head" ? "attention heads" : "neurons and attention heads"} · ${SITE_NAME}`;
  });

  constructor() {
    // Moved on from the graph that was opened (to another unit's, say), Back no longer leads to where it was opened from.
    $effect(() => { void router.route; untrack(() => { if (this.graphEntry !== location.pathname + location.search) this.graphEntry = null; }); });
    // A new model: drop what belonged to the last one, then load its index and its heads (and experts).
    $effect(() => {
      const model = this.modelId;
      untrack(() => {
        setTermsModel(model);
        this.matches = noMatches();
        this.failed = false;
        this.scoresIn = {};
        this.blocksIn = {};
        this.readIndex(model);
        this.readBlocks(model, "head");
        if (this.model.experts) this.readBlocks(model, "expert");
      });
    });
    // All: every neuron's strength, of each kind the tab draws.
    $effect(() => {
      if (this.grouped) return;
      const [model, fields] = [this.modelId, this.fields];
      untrack(() => { for (const site of fields) if (!this.scoresOf(site)) this.readScores(model, site); });
    });
    // The layer's rows of the kind shown (j and k step through them, and they are its titles).
    $effect(() => {
      const { kind, modelId, layer } = this;
      if (isNeuron(kind)) untrack(() => this.readRows(modelId, kind, layer));
    });
    // The selected unit's detail.
    $effect(() => {
      const { site, modelId, layer, selected } = this;
      if (site && selected !== null) untrack(() => this.readUnit(modelId, site, layer, selected));
    });
    // Where each tab is, for coming back to it (setTab).
    $effect(() => {
      const { model, kind, layer, index, group, block } = this.route;
      this.left.set(`${model}/${this.tab}`, { at: this.layer, place: { kind, layer, index, group, block } });
    });
    // Tokens: the kept ones by frequency, then the selected one.
    $effect(() => {
      if (this.kind !== "token") return;
      const model = this.modelId;
      untrack(() => this.readTokenIndex(model));
    });
    $effect(() => {
      if (this.kind !== "token" || this.selected === null) return;
      const [model, id] = [this.modelId, this.selected];
      untrack(() => this.readToken(model, id));
    });
    // A neuron of a pruned pair: its counterpart in the other model.
    $effect(() => {
      const { kind, modelId, layer, selected, unitKey } = this;
      if (!isNeuron(kind) || selected === null || !(this.model.prunedFrom || this.model.prunedInto)) return;
      untrack(() => {
        if (this.lineage?.key === unitKey) return;
        const known = (link: Lineage | null) => { if (this.unitKey === unitKey) this.lineage = { key: unitKey!, link }; };
        // (One that doesn't load is none: the unit's bar keeps the last unit's until this one's is known.)
        loadLineage(modelId, kind, layer, selected).then(known, () => known(null));
      });
    });
    // The units j and k step to from here, read ahead once this one is in, so a step finds its unit already read.
    $effect(() => {
      if (!(this.detail || this.tokenDetail) || this.selected === null) return;
      const [kind, layer, here, around] = [this.kind, this.layer, this.selected, [this.stepTo(1), this.stepTo(-1)]];
      untrack(() => { for (const n of around) if (n !== null && n !== here) this.warmUnit(kind, layer, n); });
    });
    // (Laid out behind Daughter's page, it leaves the title to that.)
    $effect(() => { if (router.route.page !== "daughter") document.title = this.title; });
    // The page's own words (lib/snapshot.ts): let go once the first view has drawn, put back if it can't load.
    $effect(() => {
      if (this.failed || this.detailFailed) untrack(showSnapshot);
      else if (this.index && (this.selected === null || this.detail || this.tokenDetail)) untrack(dropSnapshot);
    });
  }

  private fail = (key: string) => { if (!this.failures.includes(key)) this.failures = [...this.failures, key]; };
  private settle = (key: string) => { if (this.failures.includes(key)) this.failures = this.failures.filter((k) => k !== key); };
  /** Ask for one of this model's files: `keep` it if the viewer is still in the model when it comes, or mark it failed. */
  private read<T>(model: ModelId, key: string, pending: Promise<T>, keep: (value: T) => void) {
    this.settle(key);
    pending.then((value) => { if (this.modelId === model) keep(value); }, () => this.fail(key));
  }

  private readIndex(model: ModelId) {
    this.failed = false;
    loadIndex(model).then((index) => { if (this.modelId === model) this.index = index; }, () => { if (this.modelId === model) this.failed = true; });
  }
  private readScores = (model: ModelId, site: NeuronSite) =>
    this.read(model, this.keyOf.scores(site), loadScores(model, site), (scores) => { this.scoresIn = { ...this.scoresIn, [site]: { model, scores } }; });
  private readBlocks = (model: ModelId, site: "head" | "expert") =>
    this.read(model, this.keyOf.blocks(site), loadBlocks(model, site), (rows) => { this.blocksIn = { ...this.blocksIn, [site]: { model, rows } }; });
  private readRows(model: ModelId, site: NeuronSite, layer: number) {
    if (this.rowsOf(site)) return;
    this.read(model, this.keyOf.rows(site, layer), loadRows(model, site, layer), (rows) => { if (this.layer === layer) this.rowsIn = { ...this.rowsIn, [site]: { model, layer, rows } }; });
  }
  // A unit's detail is asked for twice: as soon as its record is in (`early`: its tokens' texts blank until the model's
  // vocabulary is in, a megabyte where the record is a few kB), and whole, which takes its place. The early one is
  // shown only where the whole one is not close behind (`EARLY_GRACE`): its blank tokens stand lower than their
  // texts, so with the vocabulary a moment away the unit would change height twice. Where the vocabulary is already
  // read the first is the second. A whole one that fails takes the early one with it.
  private readUnit(model: ModelId, site: Site, layer: number, unit: number) {
    const key = `${model}/${unitId(MODELS[model], site, layer, unit)}`;
    if (this.unitIn?.key === key && !this.unitIn.detail.early) return;
    this.settle(key);
    const here = () => this.unitKey === key, held = () => this.unitIn?.key === key;
    loadDetail(model, site, layer, unit, true).then(async (detail) => { if (detail?.early && await graced() && here() && !held()) this.unitIn = { key, detail }; }, () => {});
    loadDetail(model, site, layer, unit).then((detail) => {
      if (!detail) return this.fail(key);
      if (here()) this.unitIn = { key, detail };
    }, () => { if (held() && this.unitIn!.detail.early) this.unitIn = null; this.fail(key); });
  }
  private readTokenIndex(model: ModelId) {
    if (this.tokenIndex?.model !== model) this.read(model, this.keyOf.tokens(), loadTokenIndex(model), (index) => { this.tokenIndex = { model, index }; });
  }
  private readToken(model: ModelId, id: number) {
    if (this.token?.model === model && this.token.id === id) return;
    const key = `${model}/t${id}`;
    this.settle(key);
    loadToken(model, id).then((detail) => {
      if (!detail) return this.fail(key);
      if (this.modelId === model && this.selected === id) this.token = { model, id, detail };
    }, () => this.fail(key));
  }

  /** Ask again for whatever the current place is missing. */
  retry() {
    const { modelId, kind, site, layer, selected } = this;
    if (this.index?.id !== modelId) this.readIndex(modelId);
    if (!this.blockRows("head")) this.readBlocks(modelId, "head");
    if (this.model.experts && !this.blockRows("expert")) this.readBlocks(modelId, "expert");
    if (!this.grouped) for (const field of this.fields) if (!this.scoresOf(field)) this.readScores(modelId, field);
    if (kind === "token") {
      this.readTokenIndex(modelId);
      if (selected !== null) { this.token = null; this.readToken(modelId, selected); }
      return;
    }
    if (isNeuron(kind)) this.readRows(modelId, kind, layer);
    if (site && selected !== null) { this.unitIn = null; this.readUnit(modelId, site, layer, selected); }
  }

  // ---------- going places

  /** The address of a place in this model (or another), anywhere but the full-screen graph or a QK or KV head's own address, unless it is asked for. */
  hrefFor = (place: Partial<Omit<ExploreRoute, "page">>) => {
    return href({ ...this.route, layer: this.layer, graph: false, block: undefined, ...place, page: "explore" });
  };
  /** Whether a unit of this kind the viewer goes to shows in its head or expert: carried within its tab. */
  private groupFor = (kind: Kind) => isNeuron(kind) && this.grouped && this.tab === tabOf(kind);
  unitHref = (kind: Kind, layer: number, index: number | null) => this.hrefFor({ kind, layer, index, group: this.groupFor(kind) });
  /** A block's address: a head's or an expert's page, or a QK or KV head's neurons in it, the first shown. */
  blockHref = (block: Block, layer: number, index: number) =>
    block === "head" || block === "expert" ? this.hrefFor({ kind: block, layer, index, group: false })
    : this.hrefFor({ kind: block === "qk" ? "qk" : "k", layer, index: index * widthAt(this.model, block === "qk" ? "qk" : "k", layer), group: true, block });

  /** Another model, at the same place: a neuron of a pruned pair goes to its counterpart where one is traced (a9's
   * call: its parent or child, provisional or not), anything else to the same layer and unit number (clipped to
   * its shape, not matched to anything); listed the same way, the neuron read from the same side. */
  setModel = async (model: ModelId) => {
    if (model === this.modelId) return;
    const [from, key] = [this.modelId, this.unitKey];
    const { to, kind, layer, group, block } = this.placeIn(model);
    let { index } = this.placeIn(model);
    if (this.kind === "mlp" && this.route.index !== null && traced(from, model)) {
      const link = this.lineage?.key === key ? this.lineage.link : await loadLineage(from, "mlp", this.layer, this.route.index).catch(() => null);
      if (this.modelId !== from || this.unitKey !== key) return; // the viewer moved on meanwhile
      if (link?.neuron != null) index = link.neuron;
    }
    if (kind === this.kind && isNeuron(kind) && index !== null) this.carrySide(model, layer ?? to.start[kind], index);
    go(this.hrefFor({ model, kind, layer, index, group, block }));
  };
  /** This place in another model, but for a pruned pair's counterpart (setModel reads that as it goes). A kind the other
   * model lacks there gives way to the one in its place (units.ts's standIn: QK neurons for K or Q ones and the other way
   * about, an expert's neurons for experts), and with it the unit's number; a token's id means nothing in another
   * tokenizer. A KV or QK head's own address stays one, by its number. */
  private placeIn = (model: ModelId) => {
    const to = MODELS[model], from = this.kind;
    const layer = this.route.layer === null ? null : Math.min(this.route.layer, to.layers - 1);
    const at = layer ?? to.start[from];
    const kind = standIn(to, from, at);
    const block = this.route.block && (kind === "k" || kind === "qk") ? (kind === "k" ? "kv" as const : "qk" as const) : undefined;
    const index = this.route.index === null || kind === "token" ? null
      : block ? Math.min(this.place!.block, blocksAt(to, kind as Site, at) - 1) * widthAt(to, kind as Site, at)
      : kind === from ? Math.min(this.route.index, countAt(to, kind, at) - 1) : null;
    return { to, kind, layer, index, block, group: this.route.group && isNeuron(kind) && index !== null && (kind !== "mlp" || !!to.experts) };
  };

  // ---------- reading ahead (the loaders keep what they read, so what is asked for here is in hand when it is shown)

  private ahead = (pending: Promise<unknown>) => void pending.catch(() => {});
  /** A unit the viewer may open next (the next and the last in the list, one pointed at among the connections): its
   * detail, a request or two of a few kB. */
  warmUnit = (kind: Kind, layer: number, index: number, model: ModelId = this.modelId) =>
    this.ahead(kind === "token" ? loadToken(model, index) : loadDetail(model, kind, layer, index));
  /** A model the viewer points at, focuses or presses in the picker: what this place reads first there (its index,
   * heads and vocabulary, the atlas's shades, the layer's rows and the unit), asked for before it is chosen. */
  warm = (model: ModelId) => {
    if (model === this.modelId) return;
    const { to, kind, layer, group } = this.placeIn(model);
    let { index } = this.placeIn(model);
    const at = layer ?? to.start[kind];
    this.ahead(loadIndex(model));
    this.ahead(loadBlocks(model, "head"));
    this.ahead(loadVocabulary(model));
    this.warmPlace(model, kind, at, group);
    // A pruned pair's counterpart, where this neuron's is already known; else the unit waits for the choice.
    if (kind === "mlp" && this.route.index !== null && traced(this.modelId, model)) index = this.lineage?.key === this.unitKey ? this.lineage.link?.neuron ?? index : null;
    if (index !== null || kind === "head" || kind === "expert") this.warmUnit(kind, at, index ?? 0, model);
  };
  /** What a place's atlas and list read first: its shades and its layer's rows. */
  private warmPlace = (model: ModelId, kind: Kind, at: number, group: boolean) => {
    const to = MODELS[model];
    if (kind === "token") return this.ahead(loadTokenIndex(model));
    if (!isNeuron(kind)) return this.ahead(loadBlocks(model, kind));
    this.ahead(loadRows(model, kind, at));
    if (!group) for (const site of kind === "mlp" ? ["mlp" as const] : ATTENTION_SITES.filter((s) => hasSite(to, s))) this.ahead(loadScores(model, site));
  };
  /** A tab the viewer points at or presses: what it opens reads first, asked for before it is chosen, so the tab's
   * view is in hand when the last one gives way to it. The tokens' index and the token it shows (its lowest kept id,
   * or the one the tab was left at); another tab's shades, its layer's rows and the unit it was left at. */
  warmTab = (tab: Tab) => {
    if (tab === this.tab) return;
    const model = this.modelId, back = this.leftAt(tab);
    if (tab === "tokens") {
      this.ahead(loadVocabulary(model));
      this.ahead(loadTokenIndex(model).then((index) => loadToken(model, back?.index ?? index.ids.reduce((least, id) => Math.min(least, id), Infinity))));
      return;
    }
    const kind = back?.kind ?? OPENS[tab];
    const at = back?.layer ?? (this.kind === "token" ? this.model.start[kind] : this.layer);
    this.warmPlace(model, kind, at, !!back?.group);
    if (back?.index !== null && back?.index !== undefined) this.warmUnit(kind, at, back.index);
  };
  /** Only a model's manifest (a few kB): for a menu of models as it opens, where which will be chosen isn't known. */
  warmBuild = (model: ModelId) => { if (model !== this.modelId) this.ahead(loadBuild(model)); };
  /** Where each of a model's tabs was last (the unit and scope open in it), kept outside the address. */
  private left = new Map<string, { at: number; place: Partial<Omit<ExploreRoute, "page">> }>();
  /** Where a tab was left, while the layer is still the one it was left at (or coming from or going to the tokens, which
   * have no layer). */
  private leftAt = (tab: Tab) => {
    const was = this.left.get(`${this.modelId}/${tab}`);
    return was && (tab === "tokens" || this.kind === "token" || was.at === this.layer) ? was.place : null;
  };
  /** Another tab: where it was left, or else its All: the Attention tab opens on its OV neurons, and from the tokens a
   * tab opens at its starting layer. */
  setTab = (tab: Tab) => {
    if (tab === this.tab) return;
    const kind = OPENS[tab];
    go(this.hrefFor(this.leftAt(tab) ?? { kind, index: null, group: false, ...(this.kind === "token" ? { layer: null } : {}) }));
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
  /** All or the tab's experts or heads: a neuron open stays open, shown in its expert or head or among All; an expert
   * or head open gives way to the layer's neurons. */
  setScope = (scope: Scope) => {
    if (scope === this.scope || this.tab === "tokens" || (this.tab === "mlp" && !this.model.experts)) return;
    const group = scope === "group", { kind } = this;
    if (isNeuron(kind) && this.route.index !== null) return go(this.hrefFor({ group }));
    go(this.hrefFor({ kind: group ? (this.tab === "mlp" ? "expert" : "head") : OPENS[this.tab], index: null, group: false }));
  };
  /** The kind a run of layer changes set out browsing, and the address it last went to: K neurons scrubbed across a
   * DeltaNet layer (its QK neurons standing in) come back on the next softmax layer. */
  private browsing: { kind: Kind; at: string } | null = null;
  /** Choosing a layer adds a history entry; scrubbing across the atlas replaces it. (The tokens have no layers: one
   * chosen from them is its MLP neurons.) */
  setLayer = (layer: number, commit = true) => {
    if (layer === this.layer && this.route.index === null && this.route.layer !== null) return;
    const kind = this.browsing?.at === location.pathname + location.search ? this.browsing.kind : this.kind;
    const to = this.hrefFor({ layer, index: null, group: false, kind: this.kind === "token" ? "mlp" : standIn(this.model, kind, layer) });
    this.browsing = { kind, at: to };
    go(to, { replace: !commit });
  };
  open = (kind: Kind, layer: number, index: number) => go(this.unitHref(kind, layer, index));
  /** The next or previous unit in the list (wrapping); from a unit not in it, the list's first. */
  stepTo = (delta: -1 | 1) => {
    if (!this.order.length) return null;
    if (this.position < 0) return this.order[delta === 1 ? 0 : this.order.length - 1];
    return this.order[(this.position + delta + this.order.length) % this.order.length];
  };
  step = (delta: -1 | 1) => {
    const next = this.stepTo(delta);
    if (next !== null) go(this.unitHref(this.kind, this.layer, next), { replace: true });
  };
}

const KEY = Symbol("lens");
export const provideLens = (lens: Lens) => setContext(KEY, lens);
export const useLens = () => getContext<Lens>(KEY);
