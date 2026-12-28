<script lang="ts">
  import { untrack } from "svelte";
  import Scale from "./atlas/Scale.svelte";
  import { anyMatch, headTitle, matchKey, useLens } from "./lens.svelte";
  import { ALL_ROWS, FAINT, byteStrengths, stack, strength } from "./atlas/levels";
  import { FAST, GLIDE, IN, TIP_DELAY, ease, fadeOut, glide, hideTip, reducedMotion, showTip, type TipContent } from "@stdlogits/logprob";
  import { formatCount, loadRows, loadWire, percent, type BlockRow, type Row } from "../lib/data";
  import { depthColor, type ModelId, type ModelInfo } from "../lib/models";
  import { NEURON_SITES, SITE, attentionAt, blockId, blockOf, countAt, idOf, isNeuron, polesOf, tintAt, unitId, type Kind, type NeuronSite, type Site } from "../lib/units";
  import { theme } from "../lib/theme";

  // The map of every layer, a column a layer. All draws every neuron of a layer as a field of cells in index order on a
  // canvas, each as strong as the labeller was sure of it (`atlas/levels.ts`): the MLP tab a layer's MLP neurons, the
  // Attention tab its attention's in the order it runs them, what it matches by (K over Q neurons, or a DeltaNet layer's
  // QK neurons) over what it carries (OV neurons), which starts at one height in every layer. Experts are a field too, a
  // cell each in expert order. A kind not labelled yet draws by how far its firings agree, at half strength. Heads are short bars, in head order. Click a unit to
  // open it, a column to open its layer; press and drag to scrub through layers. As a slider: ←/→ layer, ↑/↓ unit, Enter
  // opens.
  const lens = useLens();

  // The plot's top and bottom padding (--s2) and the gap between bars, in px, for pointing.
  const PAD = 8;
  const GAP = 2;

  // ---------- what the plot draws

  /** Fields (every MLP neuron, attention neuron or expert a cell) or bars (heads, or the easiest MLP neurons). */
  type Mode = "mlp" | "attention" | "expert" | "head" | "easiest";
  const isField = (m: Mode) => m === "mlp" || m === "attention" || m === "expert";
  /** The kind of unit a mode's bars stand for. */
  const BARS: Record<"head" | "easiest", Site> = { head: "head", easiest: "mlp" };
  /** The kinds a layer's column stacks in a mode, top to bottom. */
  const kindsAt = (m: Mode, model: ModelInfo, L: number): Site[] => (m === "attention" ? attentionAt(model, L) : m === "mlp" || m === "expert" ? (countAt(model, m, L) ? [m] : []) : []);
  /** A unit of the plot, and its kind. */
  interface Hit { kind: Site; index: number }
  /** A bar: its unit, its opacity and its labels (for the tip). */
  interface Bar { unit: number; o: number; body?: string; sub?: string }
  /** What the plot draws: one model's units in one mode, and the place it marks (the selected unit's slot in its column). */
  interface View { modelId: ModelId; model: ModelInfo; mode: Mode; ready: boolean; columns: Bar[][]; rows: number; layer: number; kind: Kind; unit: number | null; slot: number }

  const last = $derived(lens.model.layers - 1);
  const indexReady = $derived(lens.index?.id === lens.modelId);
  const heads = $derived(lens.blockRows("head"));
  const experts = $derived(lens.blockRows("expert"));
  /** Each kind of neuron the tab draws, once its scores are in: every layer's bytes, and what a byte draws as. One of
   * attention's kinds whose scores don't load stays a wash, and the others draw beside it. */
  const shades = $derived.by(() => {
    const out: Partial<Record<NeuronSite, { layers: Uint8Array[]; table: Float32Array }>> = {};
    for (const site of lens.fields) {
      const scores = lens.scoresOf(site);
      if (scores) out[site] = { layers: scores.layers, table: byteStrengths(lens.model, site, scores) };
      else if (lens.tab === "attention" && lens.scoresLost(site)) out[site] = { layers: [], table: new Float32Array(256) };
    }
    return out;
  });
  const shaded = $derived(lens.fields.length > 0 && lens.fields.every((site) => shades[site]));
  /** The mode asked for, whether its units are in, and whether they failed (so there is nothing to wait for). */
  const want = $derived<Mode>(lens.tab === "attention" ? (lens.grouped ? "head" : "attention") : lens.grouped ? "expert" : "mlp");
  // (All waits for the layer's rows too, which place its selected unit.)
  const wanted = $derived(want === "head" ? heads !== null : want === "expert" ? experts !== null : shaded && lens.selected !== null);
  const failed = $derived(lens.failed || (want === "head" || want === "expert" ? lens.blocksLost(want)
    : lens.fields.some(lens.scoresLost) || (isNeuron(lens.kind) && lens.rowsLost(lens.kind))));
  // The MLP tab's All shows the neurons the labeller was surest of as bars until every layer's scores are in. On most
  // connections those come a moment later, so the bars stand in only once the field has been waited for a while (or won't
  // come at all): else one plot began to arrive and gave way to another at once.
  const PATIENCE = 400;
  const mode = $derived<Mode>(want === "mlp" && !shaded ? "easiest" : want);
  let waited = $state(false);
  $effect(() => {
    if (mode !== "easiest" || !indexReady || waited) return;
    const timer = setTimeout(() => (waited = true), PATIENCE);
    return () => clearTimeout(timer);
  });
  const ready = $derived(mode === "head" ? heads !== null : mode === "expert" ? experts !== null : mode === "easiest" ? indexReady && (waited || failed) : shaded);

  /** Rows by layer, in the order given. */
  function byLayer<T extends { layer: number }>(rows: T[]): T[][] {
    const out: T[][] = Array.from({ length: lens.model.layers }, () => []);
    for (const row of rows) out[row.layer]?.push(row);
    return out;
  }
  const easiest = $derived(byLayer([...(indexReady ? lens.index!.sites.mlp?.easiest ?? [] : [])].sort((a, b) => b.score - a.score)));
  const headColumns = $derived(byLayer(heads ?? []));
  const expertColumns = $derived(byLayer(experts ?? []));
  const shadeOf = (row: BlockRow) => strength(lens.model, row.site, row.score || 0, lens.labelled(row.site));

  // A search narrows the map: what it finds keeps its place at full strength, everything else fades.
  const matches = $derived(lens.matches.units);
  /** The kinds the plot draws, and whether a search lights any of them. */
  const drawn = $derived<Site[]>(want === "head" || want === "expert" ? [want] : lens.fields);
  const searching = $derived(drawn.some((site) => matches[site].size > 0));
  function opacity(s: number, matched: boolean) {
    if (searching) return matched ? 1 : FAINT;
    return FAINT + (1 - FAINT) * s;
  }

  // A field names a neuron from its layer's rows, loaded the first time they're wanted.
  let known = $state.raw<Record<string, Row[]>>({});
  const asked = new Set<string>();
  // A layer's rows are megabytes: the last few layers looked at are kept (and the current one), the rest read again if asked.
  const KNOWN = 8;
  let order: string[] = [];
  const keep = (site: NeuronSite, layer: number, rows: Row[]) => {
    const key = `${site}:${layer}`, current = `${site}:${lens.layer}`;
    const next = { ...known, [key]: rows };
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
  function peek(site: NeuronSite, layer: number) {
    const model = lens.modelId, key = `${site}:${layer}`;
    if (known[key] || asked.has(`${model}:${key}`)) return;
    asked.add(`${model}:${key}`);
    loadRows(model, site, layer).then((rows) => {
      if (lens.modelId !== model) return;
      lost.delete(key);
      keep(site, layer, rows);
      again(layer);
    }, () => {
      asked.delete(`${model}:${key}`);
      if (lens.modelId !== model) return;
      lost.add(key);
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
  function own(site: NeuronSite, layer: number, unit: number) {
    const { modelId, model } = lens, key = `${site}:${layer}:${unit}`;
    if (known[`${site}:${layer}`] || lone.has(key)) return;
    if (lone.size > 256) lone.clear();
    lone.set(key, null);
    const signs = polesOf(model, site) === 1 ? [1] : [1, -1];
    Promise.all(signs.map((sign) => loadWire(modelId, idOf(model, site, layer, unit, sign), true))).then(([plus, minus]) => {
      if (lens.modelId !== modelId) return;
      lone.set(key, [plus.title, minus?.title ?? ""]);
      if (pointed?.unit === unit && pointed.kind === site) again(layer);
    }, () => {});
  }
  /** A field's unit's two labels: its layer's rows', its own records', or (null) still on their way. */
  function labelsOf(site: NeuronSite, layer: number, unit: number): [string | undefined, string | undefined] | null {
    const rows = known[`${site}:${layer}`];
    if (rows) return [rows[unit]?.plus, rows[unit]?.minus];
    peek(site, layer);
    return lone.get(`${site}:${layer}:${unit}`) ?? (lost.has(`${site}:${layer}`) ? [undefined, undefined] : null);
  }
  $effect(() => {
    void lens.modelId;
    untrack(() => { known = {}; order = []; asked.clear(); lost.clear(); lone.clear(); });
  });
  // The current layer's rows, which the lens loads anyway.
  $effect(() => {
    for (const site of NEURON_SITES) {
      const rows = lens.rowsOf(site);
      if (rows && !untrack(() => known[`${site}:${lens.layer}`])) untrack(() => keep(site, lens.layer, rows));
    }
  });

  /** The plot's height in bars: the length most columns share. A column the catalog gives a unit more packs its bars a
   * little closer rather than standing taller. */
  function usual(columns: Bar[][]): number {
    const seen = new Map<number, number>();
    for (const column of columns) seen.set(column.length, (seen.get(column.length) ?? 0) + 1);
    let best = 1, most = 0;
    for (const [length, n] of seen) if (n > most || (n === most && length > best)) [best, most] = [length, n];
    // Only a pinned unit or two is packed in; columns of truly different lengths keep the tallest's height.
    const longest = Math.max(1, ...seen.keys());
    return longest - best <= 2 ? Math.max(1, best) : longest;
  }

  const formatShare = (share: number) => (share >= 0.1 ? percent(share) : share >= 0.001 ? `${(share * 100).toFixed(1)}%` : `1 in ${formatCount(Math.round(1 / share))}`);

  /** What there is to draw now, from what has loaded. */
  const fresh = $derived.by<View>(() => {
    const { model, modelId, layer, kind } = lens;
    let columns: Bar[][] = [];
    if (ready && mode === "head") columns = headColumns.map((column) => column.map((row) => ({
      unit: row.unit, o: opacity(shadeOf(row), matches.head.has(matchKey(row.layer, row.unit))),
      body: row.labels.fires?.[0] || headTitle(row, model), sub: row.labels.attends?.[0],
    })));
    else if (ready && mode === "easiest") columns = easiest.map((column) => column.map((row) => ({
      unit: row.unit, o: opacity(strength(model, "mlp", row.score, true), matches.mlp.has(matchKey(row.layer, row.unit))), body: row.plus, sub: row.minus,
    })));
    // A neuron shown in its head or expert marks that head or expert (a K or QK neuron, the first head reading it).
    const unit = lens.grouped ? lens.marked : lens.selected;
    const slot = unit === null || isField(mode) ? -1 : columns[layer]?.findIndex((item) => item.unit === unit) ?? -1;
    // With nothing to draw yet (a first load, before the index or the heads are in; an unlabelled model, which has no
    // easiest bars to show while its field loads) the plot stands at the height it will have, rather than growing
    // under the reader when they arrive: All's is the field's, which its easiest bars share, and the heads' is a
    // layer's heads.
    const rows = want !== "head" ? ALL_ROWS : columns.some((column) => column.length) ? usual(columns) : Math.max(...model.shape.map((at) => at.units.head));
    return { modelId, model, mode, ready, columns, rows, layer, kind: lens.grouped ? want as Site : kind, unit, slot };
  });

  // Another model, or another mode, keeps the plot as it is until its units are in, so the bars move from
  // the old into the new rather than emptying between them. (A mode that draws the same model's units the same
  // way doesn't wait: the easiest neurons show while All's scores load.)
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

  // The fields: every unit a cell, in index order, across the bars' width of its layer's column.
  const share = $derived(narrow ? 0.7 : 0.62);
  /** The mode the fields are laid out for: while All's is still to come, the one a tap already opens units of. */
  const laid = $derived(view.mode === "easiest" ? "mlp" as const : view.mode);
  const plan = $derived(stack(layers.map((L) => kindsAt(laid, view.model, L).map((site) => ({ site, n: countAt(view.model, site, L) }))), (width / count) * share, height - PAD * 2));
  const left = (L: number) => (L + (1 - share) / 2) * (width / count);
  /** A unit's cell centre, in px from the plot's corner, or null where the field has none. */
  function centre(kind: Kind, L: number, i: number) {
    const band = plan.layers[L]?.find(({ site }) => site === kind);
    if (!band || i < 0 || i >= band.n || width === 0) return null;
    return { x: left(L) + ((i % plan.g) + 0.5) * plan.cw, y: PAD + band.y + (Math.floor(i / plan.g) + 0.5) * plan.ch };
  }
  /** The unit whose cell holds a point of the plot, if any. Across its column's width (as a bar is), the nearest
   * cell of the row: the field fills only the middle of a column, and a point beside it is no less on that row. */
  function cellAt(L: number, x: number, y: number): Hit | null {
    const { g, cw, ch } = plan;
    const cx = Math.max(0, Math.min(g - 1, Math.floor((x - left(L)) / cw)));
    for (const { site, n, y: top } of plan.layers[L] ?? []) {
      const cy = Math.floor((y - PAD - top) / ch), i = cy * g + cx;
      if (cy >= 0 && i < n) return { kind: site, index: i };
    }
    return null;
  }

  /** A field's canvases, one a layer. */
  let sheet = $state<HTMLDivElement>();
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

  // Each unit's opacity, as the bars': lit by a search; a pixel takes the brightest unit that falls in it.
  $effect(() => {
    if (!isField(view.mode) || holding || !sheet || !probe || width === 0) return;
    if (view.mode === "expert" ? !experts : !shaded) return;
    void theme.mode;
    const scale = dpr;
    const H = Math.round(height * scale);
    // A sparse model's field is five million cells: everything a cell needs is read here, once, and nothing in the
    // loops below reads the page's state (a read a cell held the page for half a second).
    const { mode } = view, model = view.model, { g, cw, ch, layers: bands } = plan, found = searching;
    /** A search's matches of each kind the plot draws, by layer. */
    const hits = new Map<string, Set<number>>();
    for (const site of drawn) for (const key of matches[site]) {
      const [L, i] = key.split(":"), at = `${site}${L}`;
      if (!hits.has(at)) hits.set(at, new Set());
      hits.get(at)!.add(Number(i));
    }
    /** Each kind's strengths as pixel alphas, for cells no search lights. */
    const alphas = Object.fromEntries(Object.entries(shades).map(([site, { table }]) => [site, Uint8Array.from(table, (s) => Math.round(255 * opacity(s, false)))]));
    /** Each cell's alpha: its byte's, or full where a search lights it. */
    const cellsOf = (site: Site, L: number): Uint8Array => {
      const lit = found ? hits.get(`${site}${L}`) : undefined;
      if (mode === "expert") return Uint8Array.from(expertColumns[L] ?? [], (row, i) => Math.round(255 * opacity(shadeOf(row), lit?.has(i) ?? false)));
      const bytes = shades[site as NeuronSite]!.layers[L] ?? new Uint8Array(), table = alphas[site], out = new Uint8Array(bytes.length);
      for (let i = 0; i < out.length; i += 1) out[i] = table[bytes[i]];
      if (lit) for (const i of lit) if (i < out.length) out[i] = 255;
      return out;
    };
    /** Cells down from y0, a row of them across the spans of pixels `xs`, the i-th at alpha `cells[i]` (a pixel taking
     *  its brightest cell). */
    const paint = ({ data: px, width: W }: ImageData, cells: Uint8Array, xs: number[], y0: number, [r, gr, b]: [number, number, number]) => {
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
    // A canvas starts and ends on whole CSS pixels where those are whole pixels of the screen (a browser may round it to
    // them, and blur its cells), else on the screen's own.
    const grain = Number.isInteger(scale) ? scale : 1;
    for (const L of layers) {
      const start = Math.floor((left(L) * scale) / grain) * grain;
      const xs = Array.from({ length: g + 1 }, (_, cx) => Math.floor((left(L) + cx * cw) * scale) - start);
      const image = new ImageData(Math.ceil(Math.max(xs[g], xs[g - 1] + 1) / grain) * grain, H);
      for (const { site, y } of bands[L]) paint(image, cellsOf(site, L), xs, PAD + y, rgb(tintAt(model, site, L)));
      const canvas = sheet.children[L] as HTMLCanvasElement;
      canvas.width = image.width;
      canvas.height = H;
      canvas.style.left = `${start / scale}px`;
      canvas.style.width = `${image.width / scale}px`;
      canvas.style.height = `${H / scale}px`;
      canvas.getContext("2d")?.putImageData(image, 0, 0);
    }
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
    if (!p || !view.ready || holding || !(isField(view.mode) ? kindsAt(view.mode, view.model, p.layer) : [BARS[view.mode as "head" | "easiest"]]).includes(p.kind as Site)) return null;
    if (isField(view.mode)) return { layer: p.layer, slot: -1, spot: centre(p.kind, p.layer, p.index) };
    return { layer: p.layer, slot: view.columns[p.layer]?.findIndex((item) => item.unit === p.index) ?? -1, spot: null };
  });

  /** A field: the selected unit's cell, marked by an ink dot ringed in paper, as the strip under the atlas marks its own. */
  const pin = $derived(isField(view.mode) && view.unit !== null ? centre(view.kind, view.layer, view.unit) : null);

  // ---------- motion: the page's first plot arrives column by column, from the left (where easiest bars stood in for
  // All's field, it arrives over them, each layer's bars giving way as its cells come). After it, the bars move into
  // another model's or mode's (stacks and bars a new model adds come in from the right; those it lacks fade), and a
  // field crossfades.

  let arrived = $state(false);
  const arriving = $derived(!arrived && (isField(view.mode) || view.columns.some((column) => column.length > 0)));
  /** The easiest bars, while All's field is still to come. */
  const standIn = $derived(want === "mlp" && view.mode === "easiest" && !failed);
  // It has arrived once nothing in it moves, however late a busy page let it start: cut short, it popped in.
  $effect(() => {
    if (!arriving || standIn || !area) return;
    void plotKey;
    let live = true;
    const moving = area.querySelector(".bars:last-child")!.getAnimations({ subtree: true });
    void Promise.allSettled(moving.map((motion) => motion.finished)).then(() => { if (live) arrived = true; });
    return () => { live = false; };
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
    if (reducedMotion() || lens.route.card) return { duration: 0 };
    // Under one that arrives, its columns go one by one (.arrive:has(+ *)).
    if (arriving) return { duration: count * 16 + IN };
    const end = ratio;
    return { duration: GLIDE, easing: ease, css: (t: number) => `opacity: ${t}; transform-origin: 0 0; transform: scaleX(${1 + (end - 1) * (1 - t)})` };
  }

  // ---------- pointing

  let host = $state<HTMLDivElement>();
  let area = $state<HTMLDivElement>();
  /** The column under a mouse, washed. */
  let hover = $state<number | null>(null);
  let pointed: { layer: number; slot: number; along: number; x: number; y: number; unit: number; kind: Site; since: number } | null = null;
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
    // An unlabelled model's field draws nothing until its scores are in; a tap there still means the neuron under it.
    if (isField(view.mode) || (want === "mlp" && !view.columns[L]?.length)) return y < height ? cellAt(L, x, y) : null;
    const item = slot === null ? undefined : view.columns[L]?.[slot];
    return item ? { kind: BARS[view.mode as "head" | "easiest"], index: item.unit } : null;
  }

  /** A unit's ID over its labels, in italic where they were written for a sibling (labelsFrom); null while a field's
   * unit's labels are still on their way. */
  function content(L: number, slot: number, { kind, index: unit }: Hit): TipContent | null {
    const { model } = view, lent = model.labelsFrom ? "both" as const : undefined, id = unitId(model, kind, L, unit);
    if (kind === "expert") {
      const row = expertColumns[L]?.[unit];
      return row ? { title: id, body: row.labels.fires?.[0] || row.title || undefined, sub: row.labels.routed?.[0] || `Chosen for ${formatShare(row.routed!)} of tokens` } : { title: id };
    }
    if (!isField(view.mode)) {
      const item = view.columns[L]?.[slot];
      return { title: id, body: item?.body, sub: item?.sub, lent };
    }
    const labels = labelsOf(kind as NeuronSite, L, unit);
    if (!labels) return null;
    // An attention neuron's ID with its place among the layer's heads: a field reads one head's channels, then the next's.
    const own = kind === "mlp" ? null : blockOf(model, kind, L, unit), block = SITE[kind].block;
    return { title: own && block ? `${id} · ${blockId(model, block, L, own.block)}, channel ${own.channel}` : id, body: labels[0] || undefined, sub: labels[1] || undefined, lent };
  }

  /** Name the unit under the pointer in the tip, which glides from bar to bar (or cell to cell). */
  function point(L: number, slot: number | null, along: number, x: number, y: number, refresh = false) {
    const hit = unitAt(L, slot, x, y);
    if (hit === null) { unpoint(); return; }
    if (!refresh && pointed?.unit === hit.index && pointed.kind === hit.kind && pointed.layer === L) return;
    const since = refresh && pointed ? pointed.since : performance.now();
    pointed = { layer: L, slot: slot ?? -1, along, x, y, unit: hit.index, kind: hit.kind, since };
    const box = area!.getBoundingClientRect();
    const column = box.width / count;
    let rect: DOMRect;
    if (isField(view.mode)) {
      spotted = centre(hit.kind, L, hit.index)!;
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
      if (!refresh) { const { kind, index } = hit; resting = window.setTimeout(() => own(kind as NeuronSite, L, index), REST); }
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
    // (Labels still on their way would otherwise ask for a tip once the atlas has gone.)
    return () => { window.removeEventListener("scroll", scrolled); unpoint(); };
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
    else if (event.key === "Enter" && lens.selected !== null) lens.open(lens.kind, L, lens.selected);
    else return;
    event.preventDefault();
    unpoint();
  }

  const valueText = $derived(`Layer ${lens.layer}, ${lens.band.name}${lens.selected === null ? "" : `, ${lens.site ? SITE[lens.site].name : "token"} ${lens.selected}`}`);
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
          <div class="field" bind:this={sheet} aria-hidden="true">{#each layers as L (L)}<canvas style:--L={L}></canvas>{/each}</div>
        {/if}
        <!-- Bars: heads, or the easiest neurons while All's field loads. -->
        {#if !isField(view.mode)}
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
    {#if pin}<span class="spot on" class:arrive={arriving} style:--L={view.layer} style:transform="translate({pin.x}px, {pin.y}px)"></span>{/if}
    {#if spotted && isField(view.mode)}<span class="spot" style:transform="translate({spotted.x}px, {spotted.y}px)"></span>{/if}
    {#if peeked?.spot && !spotted}<span class="spot" style:transform="translate({peeked.spot.x}px, {peeked.spot.y}px)"></span>{/if}
    <span class="probe" bind:this={probe} aria-hidden="true"></span>
  </div>
  <Scale model={view.model} layer={view.layer} {hover} {width} dots={view.mode === "head"} />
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

  /* A field: every unit a cell, a layer a canvas. */
  .field canvas { position: absolute; top: 0; }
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

  /* Arriving: each layer's column fades in and grows from the left, 16 ms after the one before, and the selected unit's
     dot comes with its own. An animation a column rather than a bar, and of opacity and transform alone, which the
     browser runs apart from the page's scripts: what else is loading then can't hold it up. */
  .arrive :is(.stack, canvas) {
    transform-origin: 19% 50%;
    animation: arrive var(--in) var(--ease) calc(var(--L) * 16ms) backwards;
  }
  .arrive canvas { transform-origin: 0 50%; }
  .arrive:global(:has(+ *)) :is(.stack, canvas) { animation: arrive var(--in) var(--ease) calc(var(--L) * 16ms) backwards, give var(--in) var(--ease) calc(var(--L) * 16ms) forwards; }
  .spot.arrive { animation: fade var(--in) var(--ease) calc(var(--L) * 16ms) backwards; }
  @keyframes arrive {
    from { opacity: 0; transform: scaleX(0.2); }
  }
  @keyframes give {
    to { opacity: 0; }
  }
  @keyframes fade {
    from { opacity: 0; }
  }

  @media (prefers-reduced-motion: reduce) {
    .arrive :is(.stack, canvas), .spot.arrive { animation: fade var(--fast) var(--ease) backwards; }
  }
  @media (forced-colors: active) {
    .stack i { background: CanvasText; }
    .stack i.sel { background: Highlight; }
  }
</style>
