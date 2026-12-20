<script lang="ts">
  import { hideTip, showTip, type TipContent } from "@stdlogits/logprob";
  import { FAINT, field } from "./atlas/levels";
  import { theme } from "../lib/theme";

  // A field of cells, a unit each in index order, drawn on a canvas as the atlas's All mode draws a layer, here across
  // the whole width: each cell in one colour, as strong as `strength` says (NaN: nothing there, left blank), and while
  // a search lights some, those at full strength and the rest faint. Cells big enough to tell apart keep a pixel
  // between them. The unit shown wears an ink dot; pointing names a cell in a tip, a click or tap opens it, and from
  // the keyboard the arrows open the one beside it.
  let { n, strength, color, selected = null, tall, columns = null, tip, open, label, lit = null }: {
    n: number;
    /** Each cell's strength, 0 to 1; NaN leaves it blank. */
    strength: (i: number) => number;
    /** Any CSS colour, read where the field stands (so `var(--tint)` works). */
    color: string;
    selected?: number | null;
    /** The field's height in px: the cells share it, about square. */
    tall: number;
    /** Cells to a row, where the caller sets them (and sizes `tall` to match); else as many as keep them about square. */
    columns?: number | null;
    tip: (i: number) => TipContent;
    /** Open a cell's unit; `step` when the keyboard moved to it, so the move can replace the history entry. */
    open: (i: number, step: boolean) => void;
    label: string;
    lit?: Set<number> | null;
  } = $props();

  let width = $state(0);
  // A few hundred cells take a row length that divides them where one is near, so the rows come out even (a head's
  // 128 channels in two rows of 64, not 66 and 62).
  const grid = $derived.by(() => {
    const w = Math.max(1, width);
    if (columns) return { g: columns, r: Math.ceil(n / columns), cw: w / columns, ch: tall / Math.max(1, Math.ceil(n / columns)) };
    let { g } = field(n, w, tall);
    if (n <= 4096) {
      let best = g, off = Infinity;
      for (let d = 1; d <= n; d += 1) if (n % d === 0 && Math.abs(Math.log(d / g)) < off) [best, off] = [d, Math.abs(Math.log(d / g))];
      if (off <= Math.log(1.5)) g = best;
    }
    const r = Math.ceil(n / g);
    return { g, r, cw: w / g, ch: tall / r };
  });
  const gapped = $derived(grid.cw >= 6 && grid.ch >= 6);
  const centre = (i: number) => ({ x: ((i % grid.g) + 0.5) * grid.cw, y: (Math.floor(i / grid.g) + 0.5) * grid.ch });
  const opacity = (i: number, s: number) => (lit ? (lit.has(i) ? 1 : FAINT) : FAINT + (1 - FAINT) * s);

  let canvas = $state<HTMLCanvasElement>();
  let probe = $state<HTMLSpanElement>();
  let host = $state<HTMLDivElement>();
  let dpr = $state(window.devicePixelRatio || 1);
  $effect(() => {
    const query = matchMedia(`(resolution: ${dpr}dppx)`);
    const changed = () => (dpr = window.devicePixelRatio || 1);
    query.addEventListener("change", changed, { once: true });
    return () => query.removeEventListener("change", changed);
  });
  let swatch: CanvasRenderingContext2D | null = null;
  /** The colour as RGB, read through the page's own CSS. */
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

  // Every cell, at its strength; where cells are finer than the screen's pixels, a pixel takes the strongest of them.
  $effect(() => {
    if (!canvas || !probe || width === 0) return;
    void theme.mode;
    const W = Math.round(width * dpr);
    const H = Math.round(tall * dpr);
    canvas.width = W;
    canvas.height = H;
    const image = new ImageData(W, H);
    const px = image.data;
    const [r, g, b] = rgb(color);
    const { g: across, cw, ch } = grid;
    const gap = gapped ? Math.max(1, Math.round(dpr)) : 0;
    for (let i = 0; i < n; i += 1) {
      const s = strength(i);
      if (Number.isNaN(s)) continue;
      const a = Math.round(255 * opacity(i, s));
      const cx = i % across;
      const cy = (i - cx) / across;
      const xa = Math.floor(cx * cw * dpr);
      const xb = Math.max(xa + 1, Math.floor((cx + 1) * cw * dpr) - gap);
      const ya = Math.floor(cy * ch * dpr);
      const yb = Math.max(ya + 1, Math.floor((cy + 1) * ch * dpr) - gap);
      for (let y = ya; y < yb && y < H; y += 1) {
        for (let x = xa; x < xb && x < W; x += 1) {
          const at = (y * W + x) * 4;
          if (px[at + 3] >= a) continue;
          px[at] = r;
          px[at + 1] = g;
          px[at + 2] = b;
          px[at + 3] = a;
        }
      }
    }
    // Cells finer than 3 px: what a search lit is drawn 3 px across over the rest, so a few among thousands still show.
    if (lit?.size && (cw < 3 || ch < 3)) {
      const half = 1.5 * dpr;
      for (const i of lit) {
        if (i >= n || Number.isNaN(strength(i))) continue;
        const cx = ((i % across) + 0.5) * cw * dpr, cy = (Math.floor(i / across) + 0.5) * ch * dpr;
        for (let y = Math.max(0, Math.floor(cy - half)); y < Math.min(H, Math.ceil(cy + half)); y += 1) {
          for (let x = Math.max(0, Math.floor(cx - half)); x < Math.min(W, Math.ceil(cx + half)); x += 1) {
            const at = (y * W + x) * 4;
            px[at] = r;
            px[at + 1] = g;
            px[at + 2] = b;
            px[at + 3] = 255;
          }
        }
      }
    }
    canvas.getContext("2d")?.putImageData(image, 0, 0);
  });

  // ---------- pointing

  let pointed = $state<number | null>(null);
  let press: { x: number; y: number; slop: number } | null = null;
  const SLOP = { touch: 10, pen: 6, mouse: 3 } as Record<string, number>;
  function cellAt(clientX: number, clientY: number): number | null {
    const box = host!.getBoundingClientRect();
    const x = clientX - box.left, y = clientY - box.top;
    if (x < 0 || y < 0 || x >= box.width || y >= tall) return null;
    const i = Math.floor(y / grid.ch) * grid.g + Math.min(grid.g - 1, Math.floor(x / grid.cw));
    return i < n && !Number.isNaN(strength(i)) ? i : null;
  }
  function point(i: number | null) {
    if (i === pointed) return;
    pointed = i;
    if (i === null) { hideTip(); return; }
    const box = host!.getBoundingClientRect();
    const { x, y } = centre(i);
    showTip(new DOMRect(box.left + x - 3, box.top + y - 3, 6, 6), tip(i), { wait: true });
  }
  function down(event: PointerEvent) {
    if (event.button !== 0) return;
    press = { x: event.clientX, y: event.clientY, slop: SLOP[event.pointerType] ?? 3 };
  }
  function move(event: PointerEvent) {
    if (event.pointerType === "touch") return;
    point(cellAt(event.clientX, event.clientY));
  }
  function up(event: PointerEvent) {
    if (!press) return;
    const { x, y, slop } = press;
    press = null;
    if (Math.hypot(event.clientX - x, event.clientY - y) > slop) return;
    const i = cellAt(x, y);
    if (i !== null) { point(null); open(i, false); }
  }
  function leave() {
    press = null;
    point(null);
  }
  $effect(() => {
    const scrolled = () => point(null);
    window.addEventListener("scroll", scrolled, { passive: true });
    return () => window.removeEventListener("scroll", scrolled);
  });
  $effect(() => () => { if (pointed !== null) hideTip(); });

  // ---------- keys: the arrows open the next cell with a unit that way (up and down a row), Home and End the ends.

  function key(event: KeyboardEvent) {
    if (event.altKey || event.metaKey || event.ctrlKey) return;
    const from = selected ?? -1;
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -grid.g, ArrowDown: grid.g }[event.key];
    let to: number | null = null;
    if (step !== undefined) {
      for (let i = from < 0 ? (step > 0 ? 0 : n - 1) : from + step; i >= 0 && i < n; i += step) if (!Number.isNaN(strength(i))) { to = i; break; }
    } else if (event.key === "Home" || event.key === "End") {
      const dir = event.key === "Home" ? 1 : -1;
      for (let i = dir > 0 ? 0 : n - 1; i >= 0 && i < n; i += dir) if (!Number.isNaN(strength(i))) { to = i; break; }
    } else return;
    event.preventDefault();
    point(null);
    if (to !== null && to !== selected) open(to, true);
  }

  const mark = $derived(selected === null || selected >= n || width === 0 ? null : centre(selected));
  const spot = $derived(pointed === null || pointed === selected ? null : centre(pointed));
</script>

<div class="pixels" role="slider" tabindex="0" aria-label={label} aria-valuemin={0} aria-valuemax={Math.max(0, n - 1)} aria-valuenow={selected ?? undefined}
  bind:this={host} bind:clientWidth={width} style:height="{tall}px"
  onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={leave} onpointerleave={leave} onkeydown={key}>
  <canvas bind:this={canvas} style:width="{width}px" style:height="{tall}px" aria-hidden="true"></canvas>
  {#if mark}<span class="dot on" style:transform="translate({mark.x}px, {mark.y}px)"></span>{/if}
  {#if spot}<span class="dot" style:transform="translate({spot.x}px, {spot.y}px)"></span>{/if}
  <span class="probe" bind:this={probe} aria-hidden="true"></span>
</div>

<style>
  .pixels {
    position: relative;
    min-width: 0;
    border-radius: 2px;
    cursor: pointer;
    touch-action: manipulation;
    user-select: none;
    -webkit-user-select: none;
    -webkit-tap-highlight-color: transparent;
  }
  .pixels:focus-visible { outline: 2px solid var(--ink); outline-offset: var(--s1); }
  canvas { position: absolute; left: 0; top: 0; }
  /* The unit shown, and the one pointed at: a small ink dot over its cell, the shown one ringed in paper so it holds on
     a dense field. */
  .dot {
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
  .dot.on { box-shadow: 0 0 0 2px var(--paper); transition-duration: var(--glide); }
  .probe { position: absolute; width: 0; height: 0; overflow: hidden; }
  @media (forced-colors: active) { .dot { background: Highlight; } }
</style>
