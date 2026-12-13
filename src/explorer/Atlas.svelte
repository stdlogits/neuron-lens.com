<script lang="ts">
  import { untrack } from "svelte";
  import Scale from "./atlas/Scale.svelte";
  import { anyMatch, matchKey, useLens } from "./lens.svelte";
  import { ALL_ROWS, FAINT, byteStrengths, field, queryStrengths, strength } from "./atlas/levels";
  import { GLIDE, IN, ease, fadeOut, glide, hideTip, showTip, type TipContent } from "@stdlogits/ledger";
  import { EXPERT_ROW, attnId, expertId, formatCount, headId, loadAttnRows, loadLayerIndex, loadQueryRows, neuronId, queryId, type ExpertRow, type HeadRow, type IndexRow, type Unit } from "../lib/data";
  import { attnAt, depthColor, queryAt, type ModelId, type ModelInfo } from "../lib/models";
  import { theme } from "../lib/theme";

  // The map of every layer, a column a layer. All draws every neuron of a layer (on the Attention tab of a gated model,
  // every attention neuron) as a field of cells in index order on a canvas, each as strong as the labeller was sure of
  // it (`atlas/levels.ts`). Experts are a field too, a cell each in expert order, as strong as the labeller was sure of
  // it (before labels, as often as it is chosen); so are a Gated DeltaNet's query neurons in the Query scope (findings
  // §34: the slots of each DeltaNet layer's memory, as strong as the labeller was sure of each, before labels as often
  // as both its sides fire), where a full attention layer, with no memory, stands empty. Heads are short bars, the
  // surest at the top. Click a unit to open it, a column to open its layer; press and drag to scrub through layers. As
  // a slider: ←/→ layer, ↑/↓ unit, Enter opens.
  const lens = useLens();

  // The plot's top and bottom padding (--s2) and the gap between bars, in px, for pointing.
  const PAD = 8;
  const GAP = 2;

  // ---------- what the bars stand for

  type Mode = "heads" | "all" | "easiest" | "experts" | "attn" | "query";
  /** The kind of unit a mode's bars stand for. */
  const UNIT_OF: Record<Mode, Unit> = { heads: "heads", all: "neurons", easiest: "neurons", experts: "experts", attn: "attn", query: "query" };
  /** The modes drawn as a field of cells, a unit each in index order: every neuron, attention neuron or query neuron of a
   * layer, or its experts. */
  const isField = (m: Mode) => m === "all" || m === "experts" || m === "attn" || m === "query";
  /** A bar: its unit, its opacity and its labels (for the tip). */
  interface Bar { unit: number; o: number; body?: string; sub?: string }
  /** What the plot draws: one model's units in one mode, and the place it marks (the selected unit's slot in its column). */
  interface View { modelId: ModelId; model: ModelInfo; mode: Mode; ready: boolean; columns: Bar[][]; rows: number; layer: number; unit: number | null; slot: number }

  const last = $derived(lens.model.layers - 1);
  const indexReady = $derived(lens.index?.id === lens.modelId);
  const headsReady = $derived(lens.heads?.length === lens.totals.heads);
  /** All: each confidence byte's strength, once every layer's scores and the model's top score are in. */
  const byteStrength = $derived<Float32Array | null>(lens.scores?.length === lens.model.layers && indexReady ? byteStrengths(lens.index!.neurons.reduce((top, row) => Math.max(top, row[4]), 0)) : null);
  const attnScores = $derived(lens.attnScores?.model === lens.modelId ? lens.attnScores.scores : null);
  const attnStrength = $derived<Float32Array | null>(attnScores ? byteStrengths(attnScores.top) : null);
  const queryScores = $derived(lens.queryScores?.model === lens.modelId ? lens.queryScores.scores : null);
  const queryStrength = $derived<Float32Array | null>(queryScores ? queryStrengths(queryScores.top, queryScores.by) : null);
  /** The mode asked for, whether its units are in, and whether they failed (so there is nothing to wait for). */
  // (All waits for the layer's rows too, which place its selected unit.)
  const expertsReady = $derived(lens.experts?.model === lens.modelId);
  const want = $derived<Mode>(
    lens.tab === "heads" ? (lens.grouped ? "heads" : lens.unit === "attn" ? "attn" : lens.unit === "query" ? "query" : "heads")
    : lens.grouped ? "experts" : "all");
  const wanted = $derived(want === "heads" ? headsReady : want === "experts" ? expertsReady
    : want === "all" ? byteStrength !== null && lens.selected !== null
    : want === "query" ? queryStrength !== null && lens.selected !== null : attnStrength !== null && lens.selected !== null);
  const failed = $derived(lens.failed || (want === "heads" ? lens.failures.includes(lens.headIndexKey) : want === "experts" ? lens.failures.includes(lens.expertIndexKey)
    : want === "all" ? lens.failures.some((key) => key === lens.scoresKey || key === lens.rowsKey)
    : want === "query" ? lens.failures.some((key) => key === lens.queryScoresKey || key === lens.queryRowsKey)
    : lens.failures.some((key) => key === lens.attnScoresKey || key === lens.attnRowsKey)));
  // All shows the neurons the labeller was surest of as bars until every layer's scores are in, then crossfades.
  const mode = $derived<Mode>(want === "all" && !byteStrength ? "easiest" : want);
  const ready = $derived(mode === "heads" ? headsReady : mode === "experts" ? expertsReady : mode === "attn" ? attnStrength !== null
    : mode === "query" ? queryStrength !== null : mode === "all" || indexReady);

  function byLayer<T extends IndexRow | HeadRow>(rows: T[], col: number, asc = false): T[][] {
    const out: T[][] = Array.from({ length: lens.model.layers }, () => []);
    for (const row of rows) out[row[0]]?.push(row);
    for (const column of out) column.sort((a, b) => asc ? (a[col] as number) - (b[col] as number) : (b[col] as number) - (a[col] as number));
    return out;
  }
  const neuronColumns = $derived(byLayer(indexReady ? lens.index!.neurons : [], 4));
  const headColumns = $derived(byLayer(headsReady ? lens.heads! : [], 1, true));
  const expertColumns = $derived(byLayer(expertsReady ? lens.experts!.rows as unknown as IndexRow[] : [], 1, true) as unknown as ExpertRow[][]);
  /** An expert's strength: once labelled, how sure the labeller was of it, as a head's; before, how often the router
   * chooses it against the model's busiest (square-rooted, so the rarely chosen show). */
  const busiest = $derived(expertsReady ? lens.experts!.rows.reduce((top, row) => Math.max(top, row[EXPERT_ROW.routed]), 0) : 0);
  const expertsLabelled = $derived(expertsReady && lens.experts!.rows.some((row) => row[EXPERT_ROW.score] > 0));
  const expertStrength = (row: ExpertRow) => (expertsLabelled ? strength("head", row[EXPERT_ROW.score]) : busiest > 0 ? Math.sqrt(row[EXPERT_ROW.routed] / busiest) : 0);

  // A search narrows the map: what it finds keeps its place at full strength, everything else fades.
  const matches = $derived(want === "heads" ? lens.matches.heads : want === "attn" ? lens.matches.attn : want === "query" ? lens.matches.query
    : want === "experts" ? lens.matches.experts : lens.matches.neurons);
  function opacity(s: number, matched: boolean) {
    if (matches.size) return matched ? 1 : FAINT;
    return FAINT + (1 - FAINT) * s;
  }

  // A field names a unit from its layer's full index (neurons', attention neurons' or query neurons'), loaded the first
  // time it's wanted.
  type Kind = "neurons" | "attn" | "query";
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
  function peek(kind: Kind, layer: number) {
    const model = lens.modelId;
    if (known[`${kind}:${layer}`] || asked.has(`${model}:${kind}:${layer}`)) return;
    asked.add(`${model}:${kind}:${layer}`);
    (kind === "attn" ? loadAttnRows : kind === "query" ? loadQueryRows : loadLayerIndex)(model, layer).then((rows) => {
      if (lens.modelId !== model) return;
      keep(kind, layer, rows);
      if (pointed?.layer === layer) point(pointed.layer, pointed.slot, pointed.along, pointed.x, pointed.y, true);
    }, () => asked.delete(`${model}:${kind}:${layer}`));
  }
  $effect(() => {
    void lens.modelId;
    untrack(() => { known = {}; order = []; asked.clear(); });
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
    // A unit shown in its head or expert marks that head's or expert's bar (a query neuron in its key head, the head that
    // stands for the key head).
    const unit = lens.group && UNIT_OF[mode] !== lens.unit ? lens.group.head ?? lens.group.index : lens.selected;
    const slot = unit === null || isField(mode) ? -1 : columns[lens.layer]?.findIndex((item) => item.unit === unit) ?? -1;
    // An unlabelled model has no easiest bars to show while its field loads: the plot stands at the field's height
    // meanwhile, rather than growing under the reader when it arrives.
    const rows = isField(mode) || (want === "all" && !lens.model.labelled) ? ALL_ROWS : usual(columns);
    return { modelId: lens.modelId, model: lens.model, mode, ready, columns, rows, layer: lens.layer, unit, slot };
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
  /** Cells to a layer: its neurons, attention neurons, query neurons or experts. */
  const perLayer = $derived(view.mode === "experts" ? view.model.experts ?? 0 : view.mode === "attn" ? view.model.attn ?? 0
    : view.mode === "query" ? view.model.query ?? 0 : view.model.mlp);
  const grid = $derived(field(perLayer, (width / count) * share, height - PAD * 2));
  const left = (L: number) => (L + (1 - share) / 2) * (width / count);
  /** A neuron's cell, in px from the plot's corner. */
  const cell = (L: number, i: number) => ({ x: left(L) + (i % grid.g) * grid.cw, y: PAD + Math.floor(i / grid.g) * grid.ch });
  /** The neuron whose cell holds a point of the plot, if any. Across its column's width (as a bar is), the nearest
   * cell of the row: the field fills only the middle of a column, and a point beside it is no less on that row. */
  function neuronAt(L: number, x: number, y: number): number | null {
    const cx = Math.max(0, Math.min(grid.g - 1, Math.floor((x - left(L)) / grid.cw)));
    const cy = Math.max(0, Math.floor((y - PAD) / grid.ch));
    const i = cy * grid.g + cx;
    return i < (view.mode === "attn" ? attnAt(view.model, L) : view.mode === "query" ? queryAt(view.model, L) : perLayer) ? i : null;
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
    if (view.mode === "all" ? !byteStrength || !lens.scores : view.mode === "attn" ? !attnStrength || !attnScores
      : view.mode === "query" ? !queryStrength || !queryScores : !expertsReady) return;
    void theme.mode;
    const scale = dpr;
    const W = Math.round(width * scale);
    const H = Math.round(height * scale);
    canvas.width = W;
    canvas.height = H;
    const hits = new Map<number, Set<number>>();
    for (const key of matches) {
      const [L, i] = key.split(":").map(Number);
      if (!hits.has(L)) hits.set(L, new Set());
      hits.get(L)!.add(i);
    }
    const image = new ImageData(W, H);
    const px = image.data;
    const { g, cw, ch } = grid;
    for (const L of layers) {
      // A neuron's, attention neuron's or query neuron's opacity is its legibility's (before labels, a query neuron's how
      // often it fires); an expert's, as `expertStrength` says. A full attention layer has no query neurons (no bytes).
      const bytes = view.mode === "all" ? lens.scores![L] : view.mode === "attn" ? attnScores!.layers[L] : view.mode === "query" ? queryScores!.layers[L] ?? new Uint8Array() : null;
      const byByte = view.mode === "all" ? byteStrength! : view.mode === "query" ? queryStrength! : attnStrength!;
      const experts = expertColumns[L] ?? [];
      const n = bytes ? bytes.length : experts.length;
      const [r, gr, b] = rgb(depthColor(view.model, L));
      const lit = hits.get(L);
      const x0 = left(L);
      for (let i = 0; i < n; i += 1) {
        const s = bytes ? byByte[bytes[i]] : expertStrength(experts[i]);
        const a = Math.round(255 * opacity(s, lit?.has(i) ?? false));
        const cx = i % g;
        const cy = (i - cx) / g;
        const xa = Math.floor((x0 + cx * cw) * scale);
        const xb = Math.max(xa + 1, Math.floor((x0 + (cx + 1) * cw) * scale));
        const ya = Math.floor((PAD + cy * ch) * scale);
        const yb = Math.max(ya + 1, Math.floor((PAD + (cy + 1) * ch) * scale));
        for (let y = ya; y < yb && y < H; y += 1) {
          for (let x = xa; x < xb && x < W; x += 1) {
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
    if (!p || p.unit !== lens.unit || !view.ready || holding) return null;
    if (isField(view.mode)) {
      if (p.index < 0 || p.index >= perLayer || width === 0) return { layer: p.layer, slot: -1, spot: null };
      const { x, y } = cell(p.layer, p.index);
      return { layer: p.layer, slot: -1, spot: { x: x + grid.cw / 2, y: y + grid.ch / 2 } };
    }
    const slot = view.columns[p.layer]?.findIndex((item) => item.unit === p.index) ?? -1;
    return { layer: p.layer, slot, spot: null };
  });

  /** A field: the selected unit's cell, marked by an ink dot ringed in paper, as the strip under the atlas marks its own. */
  const pin = $derived.by(() => {
    if (!isField(view.mode) || view.unit === null || view.unit >= perLayer || width === 0) return null;
    const { x, y } = cell(view.layer, view.unit);
    return { x: x + grid.cw / 2, y: y + grid.ch / 2 };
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
  function plotIn(_node: Element, arrive: boolean) {
    return arrive ? { duration: 0 } : { duration: IN, easing: ease, css: (t: number) => `opacity: ${t}` };
  }

  // ---------- pointing

  let host = $state<HTMLDivElement>();
  let area = $state<HTMLDivElement>();
  /** The column under a mouse, washed. */
  let hover = $state<number | null>(null);
  let pointed: { layer: number; slot: number; along: number; x: number; y: number; unit: number } | null = null;
  /** The pointed bar, lifted to full strength so the tip's subject is plain. */
  let lit = $state<{ layer: number; slot: number } | null>(null);
  /** All mode: the pointed neuron's cell. */
  let spotted = $state<{ x: number; y: number } | null>(null);
  let press = $state<{ from: number; moved: boolean; x: number; y: number; slop: number } | null>(null);
  // A run of layer changes (one drag, or keys while focused) adds one history entry, then replaces it.
  let pushed = false;

  function goLayer(L: number) {
    // Query neurons live in DeltaNet layers only: scrubbing across a full attention layer keeps to the nearest that has them.
    if (lens.unit === "query" && !queryAt(lens.model, L)) L = lens.nearestQueryLayer(L);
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
  function unitAt(L: number, slot: number | null, x: number, y: number): number | null {
    if (holding) return null;
    // An unlabelled model's field draws nothing until its scores are in; a tap there still means the neuron under it.
    if (isField(view.mode) || (want === "all" && !view.columns[L]?.length)) return y < height ? neuronAt(L, x, y) : null;
    return slot === null ? null : view.columns[L]?.[slot]?.unit ?? null;
  }

  /** A unit's ID over its labels, in italic where they were written for a sibling (labelsFrom). */
  function content(L: number, slot: number, unit: number): TipContent {
    const lent = view.model.labelsFrom ? "both" : undefined;
    if (view.mode === "experts") {
      const row = expertColumns[L]?.[unit];
      if (!row) return { title: expertId(L, unit) };
      return expertsLabelled
        ? { title: expertId(L, unit), body: row[EXPERT_ROW.title] || undefined, sub: row[EXPERT_ROW.chosenFor] || undefined }
        : { title: expertId(L, unit), body: row[EXPERT_ROW.title] || undefined, sub: `Chosen for ${formatShare(row[EXPERT_ROW.routed])} of tokens` };
    }
    if (view.mode === "query") {
      // Its ID with its place in the layer's key heads (the field reads a key head's channels, then the next's), and its
      // poles' titles as an attention neuron's (unlabelled: what its key holds → where its query reads).
      const row = known[`query:${L}`]?.[unit];
      if (!row) peek("query", L);
      const width = lens.queryShapeAt(L).width;
      const place = width ? ` · key head ${Math.floor(unit / width)}, channel ${unit % width}` : "";
      return { title: `${queryId(L, unit)}${place}`, body: row?.[2], sub: row?.[3] };
    }
    if (view.mode === "all" || view.mode === "attn") {
      const kind = view.mode === "attn" ? "attn" : "neurons";
      const row = known[`${kind}:${L}`]?.[unit];
      if (!row) peek(kind, L);
      return { title: (kind === "attn" ? attnId : neuronId)(L, unit), body: row?.[2], sub: row?.[3], lent: kind === "attn" ? undefined : lent };
    }
    const item = view.columns[L]?.[slot];
    const id = { heads: headId, experts: expertId, all: neuronId, easiest: neuronId }[view.mode];
    return { title: id(L, unit), body: item?.body, sub: item?.sub, lent };
  }

  /** A full attention layer in the Query scope: no cells, and a column that says why. */
  const empty = (L: number) => view.mode === "query" && !queryAt(view.model, L);
  const fieldWidth = $derived((width / count) * share);
  /** Name the unit under the pointer in the tip, which glides from bar to bar (or cell to cell). */
  function point(L: number, slot: number | null, along: number, x: number, y: number, refresh = false) {
    const unit = unitAt(L, slot, x, y);
    if (unit === null && empty(L) && !holding && y < height) {
      // (Unit −1: the layer itself, named once until the pointer leaves it.)
      if (!refresh && pointed?.unit === -1 && pointed.layer === L) return;
      pointed = { layer: L, slot: -1, along, x, y, unit: -1 };
      lit = null;
      spotted = null;
      const box = area!.getBoundingClientRect();
      showTip(new DOMRect(box.left + left(L), box.top + PAD, fieldWidth, height - PAD * 2), { title: `Layer ${L}`, body: "Full attention: no memory, no query neurons" }, { wait: true });
      return;
    }
    if (unit === null) { unpoint(); return; }
    if (!refresh && pointed?.unit === unit && pointed.layer === L) return;
    pointed = { layer: L, slot: slot ?? -1, along, x, y, unit };
    const box = area!.getBoundingClientRect();
    const column = box.width / count;
    let rect: DOMRect;
    if (isField(view.mode)) {
      const at = cell(L, unit);
      spotted = { x: at.x + grid.cw / 2, y: at.y + grid.ch / 2 };
      rect = new DOMRect(box.left + spotted.x - 3, box.top + spotted.y - 3, 6, 6);
    } else {
      if (lit?.layer !== L || lit.slot !== slot) lit = { layer: L, slot: slot! };
      const wide = L === view.layer && slot === view.slot ? 0.86 : 0.62;
      rect = new DOMRect(box.left + L * column + (column * (1 - wide)) / 2, box.top + PAD + slot! * pitchOf(L), column * wide, bar);
    }
    // The first waits for the pointer to rest, as every tip does; once one shows, the rest follow the pointer at once.
    showTip(rect, content(L, slot ?? -1, unit), { wait: true });
  }
  function unpoint() {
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
    const unit = unitAt(at.L, at.slot, at.x, at.y);
    if (unit !== null) lens.open(UNIT_OF[view.mode], at.L, unit);
    else if (!empty(at.L)) goLayer(Math.min(last, at.L));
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
      let next = Math.max(0, Math.min(last, to[event.key]));
      // Among query neurons, a step passes over full attention layers the way it was going.
      const dir = Math.sign(next - L) || 1;
      if (lens.unit === "query") while (!queryAt(lens.model, next) && next + dir >= 0 && next + dir <= last) next += dir;
      goLayer(next);
    }
    else if (event.key === "ArrowUp" || event.key === "ArrowDown") lens.step(event.key === "ArrowUp" ? -1 : 1);
    else if (event.key === "Enter" && lens.selected !== null) lens.open(lens.unit, L, lens.selected);
    else return;
    event.preventDefault();
    unpoint();
  }

  const NOUN: Record<Unit, string> = { heads: "head", attn: "attention neuron", query: "query neuron", experts: "expert", neurons: "neuron", tokens: "token" };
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
    {#key plotKey}
      <div class="bars" class:arrive={arriving} class:settled={settled === plotKey} in:plotIn={arriving} out:fadeOut>
        {#if isField(view.mode)}
          <canvas class="field" bind:this={canvas} style:width="{width}px" style:height="{height}px" aria-hidden="true"></canvas>
          {#if view.mode === "query"}
            {#each layers as L (L)}
              {#if !queryAt(view.model, L)}<span class="empty" style:left="{left(L)}px" style:top="{PAD}px" style:width="{fieldWidth}px" style:height="{height - PAD * 2}px"></span>{/if}
            {/each}
          {/if}
        {:else}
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

  .bars {
    position: absolute;
    inset: 0;
    pointer-events: none;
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
  /* The Query scope's full attention layers: no memory, so no cells, only the column's place held. */
  .empty { position: absolute; border-radius: 2px; background: var(--wash); }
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
