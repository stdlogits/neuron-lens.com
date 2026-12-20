<script lang="ts">
  import { untrack } from "svelte";
  import Scale from "./atlas/Scale.svelte";
  import { anyMatch, matchKey, useLens } from "./lens.svelte";
  import { ALL_ROWS, FAINT, byteStrengths, field, queryStrengths, strength } from "./atlas/levels";
  import { FAST, GLIDE, IN, TIP_DELAY, ease, fadeOut, glide, hideTip, reducedMotion, showTip, type TipContent } from "@stdlogits/logprob";
  import {
    EXPERT_ROW, attnId, attnPoleId, expertId, formatCount, headId, keyHeadId, kqId, kvHeadId, loadAttnRows, loadAttnWire, loadKQPoleWire, loadKQRows, loadLayerIndex, loadPoleWire, loadQueryRows, loadQueryWire, neuronId,
    poleId, queryId, queryPoleId, type ExpertRow, type HeadRow, type IndexRow, type Unit,
  } from "../lib/data";
  import { attnAt, depthColor, depthColor2, knAt, qnAt, queryAt, type ModelId, type ModelInfo } from "../lib/models";
  import { theme } from "../lib/theme";

  // The map of every layer, a column a layer. All draws every neuron of a layer as a field of cells in index order on a
  // canvas, each as strong as the labeller was sure of it (`atlas/levels.ts`). On the Attention tab of a gated model it
  // draws each layer's finest units (a9's idea, 2026-12-13): its OV neurons as a field, a Gated DeltaNet layer's
  // QK neurons as a field above them (findings §34: the slots of its memory, as strong as the labeller was sure of
  // each), and a layer with neither (Olmo Hybrid's softmax attention) its
  // heads as bars. Experts are a field too, a cell each in expert order, as strong as the labeller was sure of it. An unlabelled model's are all faint. Heads are short bars, the surest at the top. Click a unit to open it, a column to open its layer; press and drag to scrub through layers. As
  // a slider: ←/→ layer, ↑/↓ unit, Enter opens.
  const lens = useLens();

  // The plot's top and bottom padding (--s2) and the gap between bars, in px, for pointing.
  const PAD = 8;
  const GAP = 2;

  // ---------- what the bars stand for

  type Mode = "heads" | "all" | "easiest" | "experts" | "attn";
  /** The kind of unit a mode's bars stand for (the Attention tab's All, `attn`, draws three kinds: its own). */
  const UNIT_OF: Record<Mode, Unit> = { heads: "heads", all: "neurons", easiest: "neurons", experts: "experts", attn: "attn" };
  /** The modes drawn as a field of cells, a unit each in index order: every neuron or OV neuron (and QK neuron)
   * of a layer, or its experts. */
  const isField = (m: Mode) => m === "all" || m === "experts" || m === "attn";
  /** A unit of the plot, and its kind. */
  interface Hit { kind: Unit; index: number }
  /** A bar: its unit, its opacity and its labels (for the tip). */
  interface Bar { unit: number; o: number; body?: string; sub?: string }
  /** What the plot draws: one model's units in one mode, and the place it marks (the selected unit's slot in its column). */
  interface View { modelId: ModelId; model: ModelInfo; mode: Mode; ready: boolean; columns: Bar[][]; rows: number; layer: number; kind: Unit; unit: number | null; slot: number }

  const last = $derived(lens.model.layers - 1);
  const indexReady = $derived(lens.index?.id === lens.modelId);
  const headsReady = $derived(lens.heads?.length === lens.totals.heads);
  /** All: each confidence byte's strength, once every layer's scores and the model's top score are in. */
  const byteStrength = $derived<Float32Array | null>(lens.scores?.length === lens.model.layers && indexReady ? byteStrengths(lens.index!.neurons.reduce((top, row) => Math.max(top, row[4]), 0)) : null);
  const attnScores = $derived(lens.attnScores?.model === lens.modelId ? lens.attnScores.scores : null);
  const attnStrength = $derived<Float32Array | null>(attnScores ? byteStrengths(attnScores.top) : null);
  const queryScores = $derived(lens.queryScores?.model === lens.modelId ? lens.queryScores.scores : null);
  const queryStrength = $derived<Float32Array | null>(queryScores ? queryStrengths(queryScores.top, queryScores.by) : null);
  /** K and Q neurons (on trial), at a softmax layer where a DeltaNet layer has its QK neurons. */
  const kqScores = $derived(lens.kqScores?.model === lens.modelId ? lens.kqScores : null);
  const kqStrength = $derived({ kn: kqScores ? queryStrengths(kqScores.kn.top, kqScores.kn.by) : null, qn: kqScores ? queryStrengths(kqScores.qn.top, kqScores.qn.by) : null });
  /** The mode asked for, whether its units are in, and whether they failed (so there is nothing to wait for). */
  // (All waits for the layer's rows too, which place its selected unit.)
  const expertsReady = $derived(lens.experts?.model === lens.modelId);
  const want = $derived<Mode>(lens.tab === "heads" ? (lens.grouped || !lens.model.attn ? "heads" : "attn") : lens.grouped ? "experts" : "all");
  /** A gated model with layers that have no OV neurons, whose heads its All draws. */
  const headless = (model: ModelInfo) => !!model.attn && Array.from({ length: model.layers }, (_, L) => L).some((L) => !attnAt(model, L));
  /** The Attention tab's All: every OV neuron's shade, every QK neuron's (a DeltaNet model), and the heads of
   * a layer with neither. */
  const attnReady = $derived(attnStrength !== null && (!lens.model.query || queryStrength !== null) && (!lens.model.kqWidth || kqScores !== null) && (!headless(lens.model) || headsReady));
  const wanted = $derived(want === "heads" ? headsReady : want === "experts" ? expertsReady
    : want === "all" ? byteStrength !== null && lens.selected !== null : attnReady && lens.selected !== null);
  const failed = $derived(lens.failed || (want === "heads" ? lens.failures.includes(lens.headIndexKey) : want === "experts" ? lens.failures.includes(lens.expertIndexKey)
    : want === "all" ? lens.failures.some((key) => key === lens.scoresKey || key === lens.rowsKey)
    : lens.failures.some((key) => key === lens.attnScoresKey || key === lens.attnRowsKey || (!!lens.model.query && key === lens.queryScoresKey))));
  // All shows the neurons the labeller was surest of as bars until every layer's scores are in, then crossfades.
  const mode = $derived<Mode>(want === "all" && !byteStrength ? "easiest" : want);
  const ready = $derived(mode === "heads" ? headsReady : mode === "experts" ? expertsReady : mode === "attn" ? attnReady : mode === "all" || indexReady);

  function byLayer<T extends IndexRow | HeadRow>(rows: T[], col: number, asc = false): T[][] {
    const out: T[][] = Array.from({ length: lens.model.layers }, () => []);
    for (const row of rows) out[row[0]]?.push(row);
    for (const column of out) column.sort((a, b) => asc ? (a[col] as number) - (b[col] as number) : (b[col] as number) - (a[col] as number));
    return out;
  }
  const neuronColumns = $derived(byLayer(indexReady ? lens.index!.neurons : [], 4));
  const headColumns = $derived(byLayer(headsReady ? lens.heads! : [], 1, true));
  const expertColumns = $derived(byLayer(expertsReady ? lens.experts!.rows as unknown as IndexRow[] : [], 1, true) as unknown as ExpertRow[][]);
  /** An expert's strength: how sure the labeller was of it, as a head's; faint before labels, as every unit of an
   * unlabelled model is (its tip still says how often the router chooses it). */
  const expertsLabelled = $derived(expertsReady && lens.experts!.rows.some((row) => row[EXPERT_ROW.score] > 0));
  const expertStrength = (row: ExpertRow) => strength("head", row[EXPERT_ROW.score] || 0);

  // A search narrows the map: what it finds keeps its place at full strength, everything else fades.
  const matches = $derived(want === "heads" ? lens.matches.heads : want === "attn" ? lens.matches.attn
    : want === "experts" ? lens.matches.experts : lens.matches.neurons);
  /** Whether a search lights anything the plot draws (the Attention tab's All draws three kinds). */
  const searching = $derived(want === "attn" ? lens.matches.attn.size + lens.matches.query.size + lens.matches.kn.size + lens.matches.qn.size + lens.matches.heads.size > 0 : matches.size > 0);
  function opacity(s: number, matched: boolean) {
    if (searching) return matched ? 1 : FAINT;
    return FAINT + (1 - FAINT) * s;
  }

  // A field names a unit from its layer's full index (neurons', OV neurons' or QK neurons'), loaded the first
  // time it's wanted.
  type Kind = "neurons" | "attn" | "query" | "kn" | "qn";
  let known = $state.raw<Record<string, IndexRow[]>>({});
  const asked = new Set<string>();
  // A layer's rows are megabytes: the last few layers looked at are kept (and the current one), the rest read again if asked.
  const KNOWN = 8;
  let order: string[] = [];
  const keep = (kind: Kind, layer: number, rows: IndexRow[]) => {
    const byIndex: IndexRow[] = [];
    for (const row of rows) byIndex[row[1]] = row;
    const key = `${kind}:${layer}`, current = `${kind}:${lens.layer}`;
    const next = { ...known, [key]: byIndex };
    order = [...order.filter((k) => k !== key), key];
    while (order.length > KNOWN) {
      const old = order.find((k) => k !== current)!;
      order = order.filter((k) => k !== old);
      delete next[old];
      asked.delete(`${lens.modelId}:${old}`);
    }
    known = next;
  };
  /** Layers whose rows didn't load: a unit there is named by its own records, or by its ID alone. */
  const lost = new Set<string>();
  const again = (layer: number) => { if (pointed?.layer === layer) point(pointed.layer, pointed.slot, pointed.along, pointed.x, pointed.y, true); };
  function peek(kind: Kind, layer: number) {
    const model = lens.modelId;
    if (known[`${kind}:${layer}`] || asked.has(`${model}:${kind}:${layer}`)) return;
    asked.add(`${model}:${kind}:${layer}`);
    (kind === "attn" ? loadAttnRows(model, layer) : kind === "query" ? loadQueryRows(model, layer) : kind === "kn" || kind === "qn" ? loadKQRows(model, kind, layer) : loadLayerIndex(model, layer)).then((rows) => {
      if (lens.modelId !== model) return;
      lost.delete(`${kind}:${layer}`);
      keep(kind, layer, rows);
      again(layer);
    }, () => {
      asked.delete(`${model}:${kind}:${layer}`);
      if (lens.modelId !== model) return;
      lost.add(`${kind}:${layer}`);
      again(layer);
    });
  }
  // A layer's rows are a megabyte, and the first unit pointed at in a layer had only its ID to show until they came:
  // its tip opened on the ID and filled in a moment later. So a tip waits for its labels and opens once, whole; and
  // since the wait for a megabyte shows, the unit the pointer rests on is named meanwhile by its own two records (its
  // sides' labels, the same words, a few kB), which are in before the tip is due.
  const REST = 40;
  /** A unit's two labels by its own records, while its layer's rows are on their way: null once asked and until in
   * (or where they can't be had). */
  const lone = new Map<string, [string, string] | null>();
  function own(kind: Kind, layer: number, unit: number) {
    const model = lens.modelId, key = `${kind}:${layer}:${unit}`;
    if (known[`${kind}:${layer}`] || lone.has(key)) return;
    if (lone.size > 256) lone.clear();
    lone.set(key, null);
    const per = (of: "attn" | "query" | "kn" | "qn") => (lens.index?.id === model ? lens.index[({ attn: "ov", query: "qk", kn: "k", qn: "q" } as const)[of]]?.perLayer : undefined) ?? lens.model[of] ?? 1;
    const side = (sign: 1 | -1) => kind === "attn" ? loadAttnWire(model, attnPoleId(per("attn"), layer, unit, sign), true)
      : kind === "kn" || kind === "qn" ? loadKQPoleWire(model, kind, poleId(per(kind), layer, unit, sign), true)
      : kind === "query" ? loadQueryWire(model, queryPoleId(per("query"), layer, unit, sign), true) : loadPoleWire(model, poleId(lens.model.mlp, layer, unit, sign), true);
    // A neuron with one side has one record.
    Promise.all(kind === "neurons" && lens.model.poles === 1 ? [side(1)] : [side(1), side(-1)]).then(([plus, minus]) => {
      if (lens.modelId !== model) return;
      lone.set(key, [plus.title, minus?.title ?? ""]);
      if (pointed?.unit === unit && pointed.kind === kind) again(layer);
    }, () => {});
  }
  /** A field's unit's two labels: its layer's rows', its own records', or (null) still on their way. */
  function labelsOf(kind: Kind, layer: number, unit: number): [string | undefined, string | undefined] | null {
    const rows = known[`${kind}:${layer}`];
    if (rows) return [rows[unit]?.[2], rows[unit]?.[3]];
    peek(kind, layer);
    return lone.get(`${kind}:${layer}:${unit}`) ?? (lost.has(`${kind}:${layer}`) ? [undefined, undefined] : null);
  }
  $effect(() => {
    void lens.modelId;
    untrack(() => { known = {}; order = []; asked.clear(); lost.clear(); lone.clear(); });
  });
  // The current layer's rows, which the lens loads anyway.
  $effect(() => {
    const rows = lens.layerRows;
    if (rows?.model === lens.modelId && !untrack(() => known[`neurons:${rows.layer}`])) untrack(() => keep("neurons", rows.layer, rows.rows));
  });
  $effect(() => {
    const rows = lens.attnRows;
    if (rows?.model === lens.modelId && !untrack(() => known[`attn:${rows.layer}`])) untrack(() => keep("attn", rows.layer, rows.rows));
  });
  $effect(() => {
    const rows = lens.queryRows;
    if (rows?.model === lens.modelId && !untrack(() => known[`query:${rows.layer}`])) untrack(() => keep("query", rows.layer, rows.rows));
  });

  /** The plot's height in bars: the length most columns share. A column the catalog gives a unit more (Qwen3-8B's
   * L8 keeps the site's own owl among its most legible) packs its bars a little closer rather than standing taller. */
  function usual(columns: Bar[][]): number {
    const seen = new Map<number, number>();
    for (const column of columns) seen.set(column.length, (seen.get(column.length) ?? 0) + 1);
    let best = 1, most = 0;
    for (const [length, n] of seen) if (n > most || (n === most && length > best)) [best, most] = [length, n];
    // Only a pinned unit or two is packed in; columns of truly different lengths keep the tallest's height.
    const longest = Math.max(1, ...seen.keys());
    return longest - best <= 2 ? Math.max(1, best) : longest;
  }

  const formatShare = (share: number) => (share >= 0.1 ? `${Math.round(share * 100)}%` : share >= 0.001 ? `${(share * 100).toFixed(1)}%` : `1 in ${formatCount(Math.round(1 / share))}`);

  /** What there is to draw now, from what has loaded. */
  const fresh = $derived.by<View>(() => {
    let columns: Bar[][] = [];
    if (ready && mode === "heads") columns = headColumns.map((column) => column.map((row) => ({ unit: row[1], o: opacity(strength("head", row[10]), matches.has(matchKey(row[0], row[1]))), body: row[3], sub: row[4] })));
    else if (ready && mode === "easiest") columns = neuronColumns.map((column) => column.map((row) => ({ unit: row[1], o: opacity(strength("neuron", row[4]), matches.has(matchKey(row[0], row[1]))), body: row[2], sub: row[3] })));
    // The Attention tab's All: the heads of a layer with neither OV neurons nor QK neurons.
    else if (ready && mode === "attn") columns = headColumns.map((column, L) => attnAt(lens.model, L) ? [] : column.map((row) => ({ unit: row[1], o: opacity(strength("head", row[10]), lens.matches.heads.has(matchKey(row[0], row[1]))), body: row[3], sub: row[4] })));
    // A unit shown in its head or expert marks that head's or expert's bar (a QK neuron in its key head, the head that
    // stands for the key head).
    const unit = lens.group && UNIT_OF[mode] !== lens.unit ? lens.group.head ?? lens.group.index : lens.selected;
    const barred = !isField(mode) || (mode === "attn" && lens.unit === "heads");
    const slot = unit === null || !barred ? -1 : columns[lens.layer]?.findIndex((item) => item.unit === unit) ?? -1;
    // With nothing to draw yet (a first load, before the index or the heads are in; an unlabelled model, which has no
    // easiest bars to show while its field loads) the plot stands at the height it will have, rather than growing
    // under the reader when they arrive: All's is the field's, which its easiest bars share, and the heads' is a
    // layer's heads.
    const rows = isField(mode) || want === "all" ? ALL_ROWS : columns.some((column) => column.length) ? usual(columns) : lens.model.heads;
    return { modelId: lens.modelId, model: lens.model, mode, ready, columns, rows, layer: lens.layer, kind: lens.unit, unit, slot };
  });

  // Another model, or another mode, keeps the plot as it is until its units are in, so the bars move from
  // the old into the new rather than emptying between them. (A mode that draws the same model's units the same
  // way doesn't wait: All mode shows the easiest neurons while its scores load.)
  let kept: View | null = null;
  const view = $derived.by<View>(() => {
    const next = fresh;
    const same = kept?.modelId === next.modelId && kept.mode === next.mode;
    if (kept && !wanted && !failed && !(same && next.ready)) return kept;
    if (next.ready) kept = next;
    return next;
  });
  const holding = $derived(view !== fresh);
  const layers = $derived(Array.from({ length: view.model.layers }, (_, L) => L));
  const count = $derived(view.model.layers);

  // ---------- geometry

  let width = $state(0);
  // Phone widths: shorter, thinner bars so the whole map stays in view without scrolling sideways.
  const narrow = $derived(width > 0 && width / count < 14);
  const bar = $derived(narrow ? 2 : 3);
  const pitch = $derived(bar + GAP);
  const height = $derived(PAD * 2 + view.rows * pitch - GAP);
  /** The distance from one bar to the next in a column: closer where it holds more bars than the plot's rows. */
  const pitchOf = (L: number) => {
    const n = view.columns[L]?.length ?? 0;
    return n > view.rows ? (view.rows * pitch - GAP - bar) / (n - 1) : pitch;
  };

  // ---------- All mode: every neuron a cell, in neuron order, across the bars' width of its column

  const share = $derived(narrow ? 0.7 : 0.62);
  /** Cells to a layer: its neurons, OV neurons or experts. */
  const perLayer = $derived(view.mode === "experts" ? view.model.experts ?? 0 : view.mode === "attn" ? view.model.attn ?? 0 : view.model.mlp);
  const grid = $derived(field(perLayer, (width / count) * share, height - PAD * 2));
  const left = (L: number) => (L + (1 - share) / 2) * (width / count);
  /** A neuron's cell, in px from the plot's corner. */
  const cell = (L: number, i: number) => ({ x: left(L) + (i % grid.g) * grid.cw, y: PAD + Math.floor(i / grid.g) * grid.ch });
  // The Attention tab's All: a DeltaNet layer's QK neurons above its OV neurons, every cell of one size across
  // the atlas, a small gap between the two kinds. The OV neurons stand in one band at the same height in every
  // layer, a full attention layer leaving the QK neurons' band empty (a9's pick, 2026-12-13, over each layer drawn
  // from its top).
  const BAND_GAP = 4;
  // A softmax layer's K and Q neurons (on trial), on the second ramp, are bands of their own as QK and OV neurons are
  // (a9, 2026-12-19): K neurons in a band on top, which a DeltaNet layer leaves empty, and Q neurons in the QK neurons'
  // band, a query side level with a query side. Each band is as tall as the most any layer needs.
  const memory = $derived(view.mode === "attn" && ((view.model.query ?? 0) > 0 || !!view.model.kqWidth));
  const bands = $derived.by(() => {
    const most = (at: (model: ModelInfo, L: number) => number) => Math.max(0, ...Array.from({ length: view.model.layers }, (_, L) => at(view.model, L)));
    const k = memory && view.model.kqWidth ? most(knAt) : 0;
    const q = memory ? Math.max(view.model.query ?? 0, view.model.kqWidth ? most(qnAt) : 0) : 0;
    const h = height - PAD * 2 - (k ? BAND_GAP : 0) - (q ? BAND_GAP : 0);
    const { g, cw } = field(k + q + (view.model.attn ?? 0), (width / count) * share, h);
    const kRows = Math.ceil(k / g), qRows = Math.ceil(q / g);
    const ch = h / (kRows + qRows + Math.ceil((view.model.attn ?? 0) / g));
    const qTop = kRows ? kRows * ch + BAND_GAP : 0;
    return { g, cw, ch, kRows, qRows, qTop, attnTop: qTop + (qRows ? qRows * ch + BAND_GAP : 0) };
  });
  /** How far below the plot's padding a kind's band starts: K neurons on top, then QK or Q neurons, then OV neurons. */
  const topOf = (kind: Unit) => (kind === "kn" ? 0 : kind === "query" || kind === "qn" ? bands.qTop : bands.attnTop);
  /** A unit's cell in the Attention tab's All, in px from the plot's corner. */
  const cellOf = (kind: Unit, L: number, i: number) => ({ x: left(L) + (i % bands.g) * bands.cw, y: PAD + topOf(kind) + Math.floor(i / bands.g) * bands.ch });
  /** A field's cell size. */
  const cellSize = $derived(view.mode === "attn" ? { cw: bands.cw, ch: bands.ch } : { cw: grid.cw, ch: grid.ch });
  /** A unit's cell centre, in either kind of field. */
  const centre = (kind: Unit, L: number, i: number) => {
    const at = view.mode === "attn" ? cellOf(kind, L, i) : cell(L, i);
    return { x: at.x + cellSize.cw / 2, y: at.y + cellSize.ch / 2 };
  };
  /** How many units of a kind a layer has in the Attention tab's All. */
  const countOf = (kind: Unit, L: number) => (kind === "query" ? queryAt(view.model, L) : kind === "attn" ? attnAt(view.model, L) : kind === "kn" ? knAt(view.model, L) : kind === "qn" ? qnAt(view.model, L) : 0);
  /** The empty band a layer leaves under a point, if any: a DeltaNet layer's in the K neurons' band, a full attention
   * layer's in the QK neurons' band (where, on trial, a softmax layer has its Q neurons). */
  const emptyBand = (L: number, y: number) => {
    if (!memory) return null;
    const { kRows, qRows, qTop, ch } = bands;
    if (kRows && !knAt(view.model, L) && y >= PAD && y < PAD + kRows * ch)
      return { kind: "kn" as Unit, top: 0, rows: kRows, body: queryAt(view.model, L) ? "Gated DeltaNet: no K neurons; its keys are its QK neurons' key sides" : "No K neurons" };
    if (qRows && !queryAt(view.model, L) && !qnAt(view.model, L) && y >= PAD + qTop && y < PAD + qTop + qRows * ch)
      return { kind: "query" as Unit, top: qTop, rows: qRows, body: "Full attention: no memory, no QK neurons" };
    return null;
  };
  /** The unit whose cell holds a point of the plot, if any. Across its column's width (as a bar is), the nearest
   * cell of the row: the field fills only the middle of a column, and a point beside it is no less on that row. */
  function cellAt(L: number, x: number, y: number): Hit | null {
    if (view.mode === "attn") {
      const { g, cw, ch, kRows, qRows, qTop, attnTop } = bands;
      const cx = Math.max(0, Math.min(g - 1, Math.floor((x - left(L)) / cw)));
      const kind: Unit = kRows && y < PAD + qTop - BAND_GAP / 2 ? "kn" : qRows && y < PAD + attnTop - BAND_GAP / 2 ? (queryAt(view.model, L) ? "query" : "qn") : "attn";
      const i = Math.max(0, Math.floor((y - PAD - topOf(kind)) / ch)) * g + cx;
      return i < countOf(kind, L) ? { kind, index: i } : null;
    }
    const cx = Math.max(0, Math.min(grid.g - 1, Math.floor((x - left(L)) / grid.cw)));
    const cy = Math.max(0, Math.floor((y - PAD) / grid.ch));
    const i = cy * grid.g + cx;
    return i < perLayer ? { kind: UNIT_OF[view.mode], index: i } : null;
  }

  let canvas = $state<HTMLCanvasElement>();
  let probe = $state<HTMLSpanElement>();
  // The screen's pixel ratio, followed as the window moves to another screen (or the page is zoomed), so the field stays sharp.
  let dpr = $state(window.devicePixelRatio || 1);
  $effect(() => {
    const query = matchMedia(`(resolution: ${dpr}dppx)`);
    const changed = () => (dpr = window.devicePixelRatio || 1);
    query.addEventListener("change", changed, { once: true });
    return () => query.removeEventListener("change", changed);
  });
  let swatch: CanvasRenderingContext2D | null = null;
  /** A depth colour as RGB, read through the page's own CSS (it mixes theme colours in oklch). */
  function rgb(css: string): [number, number, number] {
    probe!.style.color = css;
    swatch ??= document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    if (!swatch) return [128, 128, 128];
    swatch.clearRect(0, 0, 1, 1);
    swatch.fillStyle = "#808080";
    swatch.fillStyle = getComputedStyle(probe!).color;
    swatch.fillRect(0, 0, 1, 1);
    const [r, g, b] = swatch.getImageData(0, 0, 1, 1).data;
    return [r, g, b];
  }

  // Each neuron's opacity, as the bars': lit by a search; a cell takes the brightest neuron that falls in it.
  $effect(() => {
    if (!isField(view.mode) || holding || !canvas || !probe || width === 0) return;
    if (view.mode === "all" ? !byteStrength || !lens.scores : view.mode === "attn" ? !attnStrength || !attnScores || (!!view.model.query && (!queryStrength || !queryScores)) || (!!view.model.kqWidth && !kqScores)
      : !expertsReady) return;
    void theme.mode;
    const scale = dpr;
    const W = Math.round(width * scale);
    const H = Math.round(height * scale);
    canvas.width = W;
    canvas.height = H;
    /** A search's matches of a kind, by layer. */
    const byLayer = (keys: Set<string>) => {
      const out = new Map<number, Set<number>>();
      for (const key of keys) {
        const [L, i] = key.split(":").map(Number);
        if (!out.has(L)) out.set(L, new Set());
        out.get(L)!.add(i);
      }
      return out;
    };
    const hits = byLayer(view.mode === "attn" ? lens.matches.attn : matches);
    const queryHits = view.mode === "attn" ? byLayer(lens.matches.query) : null;
    const kqHits = { kn: byLayer(lens.matches.kn), qn: byLayer(lens.matches.qn) };
    const image = new ImageData(W, H);
    const px = image.data;
    // A sparse model's field is five million cells: everything a cell needs is read here, once, and nothing in the
    // loops below reads the page's state (a read a cell held the page for half a second).
    /** A table of strengths as pixel alphas, for cells no search lights. */
    const alphas = (strengths: ArrayLike<number>) => Uint8Array.from(strengths, (s) => Math.round(255 * opacity(s, false)));
    const found = searching;
    /** Each cell's alpha: its byte's, or full where a search lights it. */
    const shade = (bytes: Uint8Array, table: Uint8Array, lit: Set<number> | undefined) => {
      const out = new Uint8Array(bytes.length);
      for (let i = 0; i < out.length; i += 1) out[i] = table[bytes[i]];
      if (found && lit) for (const i of lit) if (i < out.length) out[i] = 255;
      return out;
    };
    /** Cells from (x0, y0), g a row, each cw × ch, the i-th at alpha `cells[i]` (a pixel taking its brightest cell). */
    const paint = (cells: Uint8Array, x0: number, y0: number, g: number, cw: number, ch: number, [r, gr, b]: [number, number, number]) => {
      // Each column's span of pixels is the same down the field.
      const xs = new Int32Array(g + 1);
      for (let cx = 0; cx <= g; cx += 1) xs[cx] = Math.floor((x0 + cx * cw) * scale);
      for (let cy = 0, i = 0; i < cells.length; cy += 1) {
        const ya = Math.floor((y0 + cy * ch) * scale);
        const yb = Math.min(H, Math.max(ya + 1, Math.floor((y0 + (cy + 1) * ch) * scale)));
        for (let cx = 0; cx < g && i < cells.length; cx += 1, i += 1) {
          const a = cells[i];
          const xa = xs[cx];
          const xb = Math.min(W, Math.max(xa + 1, xs[cx + 1]));
          for (let y = ya; y < yb; y += 1) {
            for (let x = xa; x < xb; x += 1) {
              const at = (y * W + x) * 4;
              if (px[at + 3] >= a) continue;
              px[at] = r;
              px[at + 1] = gr;
              px[at + 2] = b;
              px[at + 3] = a;
            }
          }
        }
      }
    };
    const { mode, model } = view;
    const none = new Uint8Array();
    const byteAlpha = mode === "all" ? alphas(byteStrength!) : null;
    const attnAlpha = mode === "attn" ? alphas(attnStrength!) : null;
    const queryAlpha = mode === "attn" && memory && queryScores ? alphas(queryStrength!) : null;
    const kqAlpha = mode === "attn" && kqScores ? { kn: alphas(kqStrength.kn!), qn: alphas(kqStrength.qn!) } : null;
    const scores = mode === "all" ? lens.scores! : null;
    const { g, cw, ch } = mode === "attn" ? bands : grid;
    for (const L of layers) {
      // Every unit's opacity is its legibility's, faint before labels. A full attention layer has no QK neurons (no
      // bytes).
      const color = rgb(depthColor(model, L));
      const x0 = left(L);
      if (mode === "attn") {
        if (queryAlpha) paint(shade(queryScores!.layers[L] ?? none, queryAlpha, queryHits!.get(L)), x0, PAD + topOf("query"), g, cw, ch, color);
        if (kqAlpha && (qnAt(model, L) || knAt(model, L))) {
          const brass = rgb(depthColor2(model, L));
          for (const kind of ["qn", "kn"] as const) paint(shade(kqScores![kind].layers[L] ?? none, kqAlpha[kind], kqHits[kind].get(L)), x0, PAD + topOf(kind), g, cw, ch, brass);
        }
        paint(shade(attnScores!.layers[L] ?? none, attnAlpha!, hits.get(L)), x0, PAD + topOf("attn"), g, cw, ch, color);
      } else if (mode === "all") {
        paint(shade(scores![L], byteAlpha!, hits.get(L)), x0, PAD, g, cw, ch, color);
      } else {
        const lit = hits.get(L);
        paint(Uint8Array.from(expertColumns[L] ?? [], (row, i) => Math.round(255 * opacity(expertStrength(row), lit?.has(i) ?? false))), x0, PAD, g, cw, ch, color);
      }
    }
    canvas.getContext("2d")?.putImageData(image, 0, 0);
  });

  // A search changing what is lit: the change spreads out across the layers from the best match's
  // layer (or the current one), 10 ms a layer, rather than every bar changing at once. Set before the page is,
  // so the bars' new strengths and their delays arrive together; a bar pointed at or looked at never waits.
  const SWEEP_MOST = 300;
  let sweeping = $state(false);
  let sweepTimer = 0;
  const any = anyMatch;
  let litBy = untrack(() => lens.matches);
  $effect.pre(() => {
    const now = lens.matches;
    untrack(() => {
      const before = litBy;
      litBy = now;
      if (now === before || (!any(now) && !any(before))) return;
      sweeping = true;
      clearTimeout(sweepTimer);
      sweepTimer = window.setTimeout(() => (sweeping = false), GLIDE + SWEEP_MOST + 40);
    });
  });
  // Moving into another model's units, every bar moves at once, and a tip naming the last model's unit goes.
  let sweptIn = untrack(() => view.modelId);
  $effect.pre(() => {
    const model = view.modelId;
    if (model === sweptIn) return;
    sweptIn = model;
    untrack(() => { clearTimeout(sweepTimer); sweeping = false; unpoint(); });
  });
  $effect(() => () => clearTimeout(sweepTimer));
  const sweepFrom = $derived(lens.matches.from ?? lens.layer);
  const sweepOf = (L: number) => `${Math.min(SWEEP_MOST, Math.abs(L - sweepFrom) * 10)}ms`;

  // The search result being looked at: its bar lifted and its column washed, or in All mode a dot on its cell.
  const peeked = $derived.by(() => {
    const p = lens.peek;
    const drawn = view.mode === "attn" ? p?.unit === "attn" || p?.unit === "query" || p?.unit === "kn" || p?.unit === "qn" || p?.unit === "heads" : p?.unit === lens.unit;
    if (!p || !drawn || !view.ready || holding) return null;
    if (isField(view.mode) && p.unit !== "heads") {
      const n = view.mode === "attn" ? countOf(p.unit, p.layer) : perLayer;
      if (p.index < 0 || p.index >= n || width === 0) return { layer: p.layer, slot: -1, spot: null };
      return { layer: p.layer, slot: -1, spot: centre(p.unit, p.layer, p.index) };
    }
    const slot = view.columns[p.layer]?.findIndex((item) => item.unit === p.index) ?? -1;
    return { layer: p.layer, slot, spot: null };
  });

  /** A field: the selected unit's cell, marked by an ink dot ringed in paper, as the strip under the atlas marks its own. */
  const pin = $derived.by(() => {
    if (!isField(view.mode) || view.unit === null || width === 0 || view.slot >= 0) return null;
    if (view.unit >= (view.mode === "attn" ? countOf(view.kind, view.layer) : perLayer)) return null;
    return centre(view.kind, view.layer, view.unit);
  });

  // ---------- motion: the page's first plot arrives column by column. After it, the bars move into another
  // model's or mode's (stacks and bars a new model adds come in from the right; those it lacks fade), and the
  // All field crossfades.

  let arrived = $state(false);
  const arriving = $derived(!arrived && (isField(view.mode) || view.columns.some((column) => column.length > 0)));
  $effect(() => {
    if (!arriving) return;
    const timer = setTimeout(() => (arrived = true), untrack(() => count) * 16 + IN + 100);
    return () => clearTimeout(timer);
  });
  const plotKey = $derived(isField(view.mode) ? `${view.mode}:${view.modelId}` : "bars");
  // A plot's own first frame adds nothing (what it starts with is there at once); once drawn, it is settled.
  let settled = $state("");
  $effect(() => {
    const key = plotKey;
    const frame = requestAnimationFrame(() => (settled = key));
    return () => cancelAnimationFrame(frame);
  });
  // One plot gives way to the next over the time and curve the stacks and the layer numbers move in (--glide), the one
  // going as fast as the one coming and their inks added (.sheets), so the two add up to one plot throughout and it
  // never pales between them. Where
  // the next model has another count of layers, both are scaled across so that a layer's column is one column in both:
  // the old field's columns glide to where the new one's stand, as its numbers do, rather than two fields of different
  // columns showing through each other.
  /** The last plot's count of layers over this one's. */
  let ratio = 1;
  let drawnCount = untrack(() => count);
  $effect.pre(() => {
    void plotKey;
    const now = count;
    untrack(() => { ratio = drawnCount / now; drawnCount = now; });
  });
  function plotIn(_node: Element, arrive: boolean) {
    if (arrive) return { duration: 0 };
    if (reducedMotion()) return { duration: FAST, css: (t: number) => `opacity: ${t}` };
    const start = 1 / ratio;
    return { duration: GLIDE, easing: ease, css: (t: number) => `opacity: ${t}; transform-origin: 0 0; transform: scaleX(${start + (1 - start) * t})` };
  }
  function plotOut(_node: Element) {
    if (reducedMotion()) return { duration: 0 };
    const end = ratio;
    return { duration: GLIDE, easing: ease, css: (t: number) => `opacity: ${t}; transform-origin: 0 0; transform: scaleX(${1 + (end - 1) * (1 - t)})` };
  }

  // ---------- pointing

  let host = $state<HTMLDivElement>();
  let area = $state<HTMLDivElement>();
  /** The column under a mouse, washed. */
  let hover = $state<number | null>(null);
  let pointed: { layer: number; slot: number; along: number; x: number; y: number; unit: number; kind: Unit; since: number } | null = null;
  let resting = 0;
  /** The pointed bar, lifted to full strength so the tip's subject is plain. */
  let lit = $state<{ layer: number; slot: number } | null>(null);
  /** All mode: the pointed neuron's cell. */
  let spotted = $state<{ x: number; y: number } | null>(null);
  let press = $state<{ from: number; moved: boolean; x: number; y: number; slop: number } | null>(null);
  // A run of layer changes (one drag, or keys while focused) adds one history entry, then replaces it.
  let pushed = false;

  function goLayer(L: number) {
    if (L === lens.layer && lens.route.index === null && lens.route.layer !== null) return;
    lens.setLayer(L, !pushed);
    pushed = true;
  }

  function spot({ clientX, clientY }: { clientX: number; clientY: number }) {
    const box = area!.getBoundingClientRect();
    const column = box.width / count;
    const L = Math.max(0, Math.min(count - 1, Math.floor((clientX - box.left) / column)));
    const x = clientX - box.left;
    const y = clientY - box.top;
    const step = pitchOf(L);
    const i = Math.floor((y - PAD + (step - bar) / 2) / step);
    const slot = y - PAD + (step - bar) / 2 >= 0 && clientY < box.bottom && i < (view.columns[L]?.length ?? 0) ? i : null;
    const along = Math.max(0, Math.min(0.999, (x - L * column - column * 0.19) / (column * 0.62)));
    return { L, slot, along, x, y };
  }

  /** The unit under a point; none while the plot still shows the last model's or mode's. */
  function unitAt(L: number, slot: number | null, x: number, y: number): Hit | null {
    if (holding) return null;
    // The Attention tab's All draws a layer without OV neurons as its heads' bars.
    if (view.mode === "attn" && view.columns[L]?.length) return slot === null ? null : { kind: "heads", index: view.columns[L][slot].unit };
    // An unlabelled model's field draws nothing until its scores are in; a tap there still means the neuron under it.
    if (isField(view.mode) || (want === "all" && !view.columns[L]?.length)) return y < height ? cellAt(L, x, y) : null;
    const item = slot === null ? undefined : view.columns[L]?.[slot];
    return item ? { kind: UNIT_OF[view.mode], index: item.unit } : null;
  }

  /** A unit's ID over its labels, in italic where they were written for a sibling (labelsFrom); null while a field's
   * unit's labels are still on their way. */
  function content(L: number, slot: number, { kind, index: unit }: Hit): TipContent | null {
    const lent = view.model.labelsFrom ? "both" : undefined;
    if (kind === "experts") {
      const row = expertColumns[L]?.[unit];
      if (!row) return { title: expertId(L, unit) };
      return expertsLabelled
        ? { title: expertId(L, unit), body: row[EXPERT_ROW.title] || undefined, sub: row[EXPERT_ROW.chosenFor] || undefined }
        : { title: expertId(L, unit), body: row[EXPERT_ROW.title] || undefined, sub: `Chosen for ${formatShare(row[EXPERT_ROW.routed])} of tokens` };
    }
    if (kind === "query") {
      // Its ID with its place in the layer's QK heads (the field reads a QK head's channels, then the next's), and its
      // poles' titles as an OV neuron's (unlabelled: what its key holds → where its query reads).
      const labels = labelsOf("query", L, unit);
      if (!labels) return null;
      const width = lens.queryShapeAt(L).width;
      const place = width ? ` · ${keyHeadId(L, Math.floor(unit / width))}, channel ${unit % width}` : "";
      return { title: `${queryId(L, unit)}${place}`, body: labels[0] || undefined, sub: labels[1] || undefined };
    }
    if (kind === "kn" || kind === "qn") {
      // Its ID with its head and channel (a K neuron's key-value head, a Q neuron's query head), and its titles (query → key).
      const labels = labelsOf(kind, L, unit);
      if (!labels) return null;
      const w = view.model.kqWidth ?? 1, head = Math.floor(unit / w);
      const place = ` · ${kind === "kn" ? kvHeadId(L, head) : `L${L}Q${head}`}, channel ${unit % w}`;
      return { title: `${kqId(kind, L, unit)}${place}`, body: labels[0] || undefined, sub: labels[1] || undefined };
    }
    if (kind === "attn" || (kind === "neurons" && view.mode === "all")) {
      const labels = labelsOf(kind, L, unit);
      if (!labels) return null;
      return { title: (kind === "attn" ? attnId : neuronId)(L, unit), body: labels[0] || undefined, sub: labels[1] || undefined, lent: kind === "attn" ? undefined : lent };
    }
    const item = view.columns[L]?.[slot];
    return { title: kind === "heads" ? headId(lens.model, L, unit) : neuronId(L, unit), body: item?.body, sub: item?.sub, lent };
  }

  const fieldWidth = $derived((width / count) * share);
  /** Name the unit under the pointer in the tip, which glides from bar to bar (or cell to cell). */
  function point(L: number, slot: number | null, along: number, x: number, y: number, refresh = false) {
    const hit = unitAt(L, slot, x, y);
    const empty = hit === null && !holding ? emptyBand(L, y) : null;
    if (empty) {
      // An empty band, named once until the pointer leaves it (unit −1: the layer itself).
      if (!refresh && pointed?.unit === -1 && pointed.layer === L && pointed.kind === empty.kind) return;
      pointed = { layer: L, slot: -1, along, x, y, unit: -1, kind: empty.kind, since: performance.now() };
      lit = null;
      spotted = null;
      const box = area!.getBoundingClientRect();
      showTip(new DOMRect(box.left + left(L), box.top + PAD + empty.top, fieldWidth, empty.rows * bands.ch), { title: `Layer ${L}`, body: empty.body }, { wait: true });
      return;
    }
    if (hit === null) { unpoint(); return; }
    if (!refresh && pointed?.unit === hit.index && pointed.kind === hit.kind && pointed.layer === L) return;
    const since = refresh && pointed ? pointed.since : performance.now();
    pointed = { layer: L, slot: slot ?? -1, along, x, y, unit: hit.index, kind: hit.kind, since };
    const box = area!.getBoundingClientRect();
    const column = box.width / count;
    let rect: DOMRect;
    if (isField(view.mode) && hit.kind !== "heads") {
      spotted = centre(hit.kind, L, hit.index);
      rect = new DOMRect(box.left + spotted.x - 3, box.top + spotted.y - 3, 6, 6);
    } else {
      if (lit?.layer !== L || lit.slot !== slot) lit = { layer: L, slot: slot! };
      const wide = L === view.layer && slot === view.slot ? 0.86 : 0.62;
      rect = new DOMRect(box.left + L * column + (column * (1 - wide)) / 2, box.top + PAD + slot! * pitchOf(L), column * wide, bar);
    }
    const tip = content(L, slot ?? -1, hit);
    clearTimeout(resting);
    if (!tip) {
      // Its labels are on their way: no tip yet (and not the last unit's), and once the pointer has rested here, its
      // own records are asked for.
      hideTip();
      if (!refresh) { const [kind, unit] = [hit.kind as Kind, hit.index]; resting = window.setTimeout(() => own(kind, L, unit), REST); }
      return;
    }
    // The first waits for the pointer to rest, as every tip does; once one shows, the rest follow the pointer at once.
    // One that waited for its labels has rested already.
    showTip(rect, tip, { wait: !refresh || performance.now() - since < TIP_DELAY });
  }
  function unpoint() {
    clearTimeout(resting);
    if (!pointed) return;
    pointed = null;
    lit = null;
    spotted = null;
    hideTip();
  }

  // How far a press may wander and still be a tap: a fingertip wobbles across a phone's 10 px columns.
  const SLOP = { touch: 10, pen: 6, mouse: 3 } as Record<string, number>;
  function down(event: PointerEvent) {
    if (event.button !== 0) return;
    pushed = false;
    press = { from: spot(event).L, moved: false, x: event.clientX, y: event.clientY, slop: SLOP[event.pointerType] ?? 3 };
    if (event.pointerType !== "touch") host!.setPointerCapture(event.pointerId);
  }
  function move(event: PointerEvent) {
    const at = spot(event);
    if (press && (press.moved || (at.L !== press.from && Math.abs(event.clientX - press.x) > press.slop))) {
      press.moved = true;
      unpoint();
      goLayer(at.L);
    }
    if (event.pointerType === "touch") return;
    hover = at.L;
    if (!press?.moved) point(at.L, at.slot, at.along, at.x, at.y);
  }
  function up(event: PointerEvent) {
    if (!press) return;
    const { moved, x, y } = press;
    press = null;
    if (moved) return;
    // A click or tap opens the unit under where it began (a wobble doesn't move it); off the bars, the layer.
    const at = spot(event.pointerType === "touch" ? { clientX: x, clientY: y } : event);
    const hit = unitAt(at.L, at.slot, at.x, at.y);
    if (hit !== null) lens.open(hit.kind, at.L, hit.index);
    else goLayer(Math.min(last, at.L));
  }
  function leave() {
    if (press) return;
    hover = null;
    unpoint();
  }

  $effect(() => {
    const scrolled = () => unpoint();
    window.addEventListener("scroll", scrolled, { passive: true });
    return () => window.removeEventListener("scroll", scrolled);
  });

  // ---------- keys

  function key(event: KeyboardEvent) {
    // Alt+arrows are the browser's Back and Forward; any modifier is another shortcut's.
    if (event.altKey || event.metaKey || event.ctrlKey) return;
    const L = lens.layer;
    const to: Record<string, number> = { ArrowRight: L + 1, ArrowLeft: L - 1, PageUp: L + 5, PageDown: L - 5, Home: 0, End: last };
    if (event.key in to) {
      goLayer(Math.max(0, Math.min(last, to[event.key])));
    }
    else if (event.key === "ArrowUp" || event.key === "ArrowDown") lens.step(event.key === "ArrowUp" ? -1 : 1);
    else if (event.key === "Enter" && lens.selected !== null) lens.open(lens.unit, L, lens.selected);
    else return;
    event.preventDefault();
    unpoint();
  }

  const NOUN: Record<Unit, string> = { heads: "head", attn: "OV neuron", query: "QK neuron", kn: "K neuron", qn: "Q neuron", experts: "expert", neurons: "MLP neuron", tokens: "token" };
  const valueText = $derived(`Layer ${lens.layer}, ${lens.band.name}${lens.selected === null ? "" : `, ${NOUN[lens.unit]} ${lens.selected}`}`);
</script>

<div
  class="atlas"
  class:narrow
  class:scrubbing={press?.moved}
  role="slider"
  tabindex="0"
  aria-label="Layer"
  aria-valuemin={0}
  aria-valuemax={last}
  aria-valuenow={lens.layer}
  aria-valuetext={valueText}
  bind:this={host}
  bind:clientWidth={width}
  style:--count={count}
  style:--bar="{bar}px"
  onpointerdown={down}
  onpointermove={move}
  onpointerup={up}
  onpointercancel={() => { press = null; leave(); }}
  onpointerleave={leave}
  onkeydown={key}
  onfocus={() => (pushed = false)}
>
  <div class="plot" class:sweeping bind:this={area} use:glide style:height="{height}px">
    {#each layers as L (L)}
      <span class="col" class:hot={hover === L || peeked?.layer === L} aria-current={L === view.layer ? "true" : undefined}></span>
    {/each}
    <div class="sheets">
    {#key plotKey}
      <div class="bars" class:arrive={arriving} class:settled={settled === plotKey} in:plotIn={arriving} out:plotOut>
        {#if isField(view.mode)}
          <canvas class="field" bind:this={canvas} style:width="{width}px" style:height="{height}px" aria-hidden="true"></canvas>
        {/if}
        <!-- Bars: heads, the easiest neurons while All's field loads, or beside a field the heads of a layer it has none of. -->
        {#if !isField(view.mode) || view.columns.some((column) => column.length)}
          {#each view.columns as column, L (L)}
            <div class="stack" style:--c={depthColor(view.model, L)} style:--L={L} style:--sweep={sweepOf(L)} style:--gap={column.length > view.rows ? `${pitchOf(L) - bar}px` : undefined} out:fadeOut>
              {#each column as item, i (i)}
                <i class:sel={L === view.layer && i === view.slot} class:lit={lit?.layer === L && lit.slot === i} class:peek={peeked?.layer === L && peeked.slot === i} style:--o={item.o} out:fadeOut></i>
              {/each}
            </div>
          {/each}
        {/if}
      </div>
    {/key}
    </div>
    {#if pin}<span class="spot on" style:transform="translate({pin.x}px, {pin.y}px)"></span>{/if}
    {#if spotted && isField(view.mode)}<span class="spot" style:transform="translate({spotted.x}px, {spotted.y}px)"></span>{/if}
    {#if peeked?.spot && !spotted}<span class="spot" style:transform="translate({peeked.spot.x}px, {peeked.spot.y}px)"></span>{/if}
    <span class="probe" bind:this={probe} aria-hidden="true"></span>
  </div>
  <Scale model={view.model} layer={view.layer} {hover} {width} dots={view.mode === "heads"} />
</div>

<style>
  .atlas {
    display: grid;
    gap: var(--s1);
    min-width: 0;
    border-radius: var(--r-col);
    cursor: pointer;
    touch-action: pan-y;
    user-select: none;
    -webkit-user-select: none;
    -webkit-tap-highlight-color: transparent;
  }
  .atlas:focus-visible { outline-offset: var(--s1); }
  .scrubbing { cursor: ew-resize; }

  .plot {
    --glide-bg: var(--wash);
    --glide-radius: var(--r-col);
    position: relative;
    display: grid;
    grid-template-columns: repeat(var(--count), minmax(0, 1fr));
    overflow: clip;
    transition: height var(--glide) var(--ease);
  }
  /* The current column's wash spans the plot as its height glides, rather than chasing it. */
  .plot :global(.glide-thumb) { bottom: 0; height: auto !important; }
  .col { border-radius: var(--r-col); transition: background-color var(--fast) var(--ease); }
  .col.hot:not([aria-current]) { background: var(--wash); }

  /* One plot over the next while one gives way to the other: their inks are added (plus-lighter, within the sheets
     alone, so the columns' washes under them are left as they are), and as the one going fades as fast as the one
     coming, what both hold stays at its strength throughout. Laid one over the other as usual, two half-faded plots
     let the page through and the field paled between them. */
  .sheets {
    position: absolute;
    inset: 0;
    isolation: isolate;
    pointer-events: none;
  }
  .bars {
    position: absolute;
    inset: 0;
    mix-blend-mode: plus-lighter;
  }
  /* Each stack sits at its layer's share of the width, so another model's count of layers moves the stacks
     rather than reflowing them. */
  .stack {
    position: absolute;
    top: 0;
    left: calc(var(--L) * 100% / var(--count));
    width: calc(100% / var(--count));
    display: grid;
    align-content: start;
    justify-items: center;
    gap: var(--gap, 2px);
    padding: var(--s2) 0;
    transition: left var(--glide) var(--ease), width var(--glide) var(--ease);
  }
  /* What a new model adds once the plot is drawn: a layer comes in from the right edge, a bar fades in. */
  @starting-style {
    .settled:not(.arrive) .stack { left: 100%; }
    .settled:not(.arrive) .stack i { opacity: 0; }
  }
  /* 3 × 2 px bars (2 px on phones) and radius 2: finer than the space and radius scales go. */
  .stack i {
    display: block;
    width: 62%;
    height: var(--bar);
    border-radius: 2px;
    background: var(--c);
    opacity: var(--o);
    transition: width var(--glide) var(--ease), background-color var(--glide) var(--ease), opacity var(--glide) var(--ease);
  }
  .sweeping .stack i { transition-delay: 0ms, 0ms, var(--sweep); }
  .sweeping .stack i:is(.lit, .peek, .sel) { transition-delay: 0ms; }
  .stack i.lit { opacity: 1; transition-duration: var(--fast); }
  /* A search result looked at: full strength and as wide as a selected bar, in its depth colour. */
  .stack i.peek { width: 86%; opacity: 1; transition-duration: var(--fast); }
  .stack i.sel { width: 86%; background: var(--ink); opacity: 1; }
  .narrow .plot { --glide-radius: var(--s1); }
  .narrow .col { border-radius: var(--s1); }
  .narrow .stack i { width: 70%; border-radius: 1px; }
  .narrow .stack i.sel { width: 100%; }

  /* All mode: every neuron a cell. The field arrives as a wipe across the layers. */
  .field { position: absolute; left: 0; top: 0; }
  .arrive .field { animation: wipe calc(var(--count) * 16ms + var(--in)) var(--ease) backwards; }
  @keyframes wipe { from { clip-path: inset(0 100% 0 0); } }
  /* The pointed unit: a small ink dot over its cell; the selected one's is ringed in paper so it holds on a dense
     field, and glides as the selection moves. */
  .spot {
    position: absolute;
    left: -3px;
    top: -3px;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--ink);
    pointer-events: none;
    transition: transform var(--fast) var(--ease);
  }
  .spot.on { box-shadow: 0 0 0 2px var(--paper); transition-duration: var(--glide); }
  .probe { position: absolute; width: 0; height: 0; overflow: hidden; }

  /* Arriving: each column's bars fade in and grow from the left, 16 ms after the one before. */
  .arrive .stack i {
    transform-origin: left center;
    animation: arrive var(--in) var(--ease) backwards;
    animation-delay: calc(var(--L) * 16ms);
  }
  @keyframes arrive {
    from { opacity: 0; transform: scaleX(0.2); }
  }

  @media (prefers-reduced-motion: reduce) {
    .arrive .stack i, .arrive .field { animation: fade var(--fast) var(--ease) backwards; animation-delay: 0ms; }
    @keyframes fade { from { opacity: 0; } }
  }
  @media (forced-colors: active) {
    .stack i { background: CanvasText; }
    .stack i.sel { background: Highlight; }
  }
</style>
