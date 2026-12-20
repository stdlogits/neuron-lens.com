<script lang="ts">
  import { fadeOut } from "@stdlogits/logprob";
  import { bandOf, type ModelInfo } from "../../lib/models";

  // Beneath the atlas: each column's layer number (a dot under Gemma 4's global-attention layers
  // while heads are shown), then the depth bands spanning their columns.
  let { model, layer, hover, width, dots }: {
    model: ModelInfo;
    layer: number;
    /** The column under the pointer, if any. */
    hover: number | null;
    /** The atlas's width in px. */
    width: number;
    dots: boolean;
  } = $props();

  // About what two two-digit numbers need side by side.
  const ROOM = 22;
  const GAP = 12;
  const layers = $derived(Array.from({ length: model.layers }, (_, L) => L));
  const column = $derived((width || 1280) / model.layers);
  const global = $derived(new Set(model.globalLayers));
  const current = $derived(bandOf(model, layer));

  // Narrow maps number every few columns, plus the current one, and drop the numbers crowding it.
  const step = $derived([1, 2, 3, 4, 6, 8, 12].find((s) => s * column >= ROOM) ?? 12);
  const numbered = (L: number) => L === layer || (L % step === 0 && Math.abs(L - layer) * column >= ROOM);

  // Another model's count of layers moves the numbers and the words with the columns, once the first frame has placed them.
  let placed = $state(false);
  $effect(() => {
    if (width === 0 || placed) return;
    const frame = requestAnimationFrame(() => (placed = true));
    return () => cancelAnimationFrame(frame);
  });

  // Each band's word sits centred under its columns and may overhang them. Where words would collide,
  // the current band's wins, then the one under the pointer, then the widest band: a narrow band
  // names itself whenever it is current, and its neighbours step aside.
  let words = $state<number[]>([]);
  const spans = $derived(model.bands.map((band, i) => {
    const left = band.first * column;
    const right = (band.last + 1) * column;
    const w = words[i] ?? 0;
    return { band, w, x: Math.max(0, Math.min((width || 1280) - w, (left + right) / 2 - w / 2)), room: right - left };
  }));
  const overlap = (a: { x: number; w: number }, b: { x: number; w: number }) => a.x < b.x + b.w + GAP && b.x < a.x + a.w + GAP;
  const named = $derived.by(() => {
    const now = model.bands.indexOf(current);
    const hot = hover === null ? -1 : model.bands.indexOf(bandOf(model, hover));
    const rank = (i: number) => (i === now ? 2 : i === hot ? 1 : 0);
    const order = spans.map((_, i) => i).sort((a, b) => rank(b) - rank(a) || spans[b].room - spans[a].room);
    const show = spans.map(() => false);
    for (const i of order) show[i] = spans.every((span, j) => !show[j] || !overlap(spans[i], span));
    return show;
  });
</script>

<div class="nums" class:placed class:dotted={model.globalLayers.length > 0} style:--count={model.layers} aria-hidden="true">
  {#each layers as L (L)}
    <span class="cell" class:on={L === layer} class:first={L === 0} class:last={L === model.layers - 1} style:--L={L} out:fadeOut>
      <span class="n" class:shown={numbered(L)}>{L}</span>
      {#if global.has(L)}<i class:shown={dots}></i>{/if}
    </span>
  {/each}
</div>
<div class="bands" class:placed aria-hidden="true">
  {#each spans as span, i (span.band.key)}
    <span class="band" class:on={span.band === current} class:shown={named[i]} style:translate="{span.x}px 0" bind:offsetWidth={words[i]}>{span.band.short}</span>
  {/each}
</div>

<style>
  /* (Clipped across: the numbers of layers another model lacks leave past the right edge as they fade.) */
  .nums { position: relative; height: 16px; overflow-x: clip; }
  .nums.dotted { height: 22px; }
  /* Each column's number sits at its layer's share of the width, as the atlas's stacks do. */
  .cell {
    position: absolute;
    top: 0;
    bottom: 0;
    left: calc(var(--L) * 100% / var(--count));
    width: calc(100% / var(--count));
    transition: left var(--glide) var(--ease), width var(--glide) var(--ease);
  }
  /* What another model adds once the numbers are placed: a layer's number comes in from the right edge with its
     stack, rather than standing where it will be while the others are still on their way past it. */
  @starting-style { .placed .cell { left: 100%; } }
  /* Numbers are centred on their column and may overhang it: narrow columns are thinned instead. */
  .n {
    position: absolute;
    left: 50%;
    top: 0;
    translate: -50% 0;
    color: var(--ink3);
    font: var(--type-meta);
    font-weight: 400;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    opacity: 0;
    transition: opacity var(--fast) var(--ease), color var(--glide) var(--ease);
  }
  /* The end numbers stay inside the map when their columns are narrower than they are. */
  .first .n { left: max(0px, 50% - 0.5ch); translate: none; }
  .last .n { left: auto; right: max(0px, 50% - 1ch); translate: none; }
  .n.shown { opacity: 1; }
  @starting-style { .n.shown, .cell i.shown { opacity: 0; } }
  .on .n { color: var(--ink); font-weight: 600; }
  .cell i {
    position: absolute;
    left: 50%;
    top: 18px;
    width: 4px;
    height: 4px;
    margin-left: -2px;
    border-radius: 50%;
    background: var(--ink3);
    opacity: 0;
    transition: opacity var(--in) var(--ease), background-color var(--glide) var(--ease);
  }
  .cell i.shown { opacity: 1; }
  .on i { background: var(--ink); }

  .bands { position: relative; height: 16px; margin-top: var(--s1); }
  .band {
    position: absolute;
    left: 0;
    top: 0;
    color: var(--ink3);
    font: var(--type-meta);
    font-weight: 400;
    white-space: nowrap;
    opacity: 0;
    transition: opacity var(--glide) var(--ease), color var(--glide) var(--ease);
  }
  .placed .band { transition: opacity var(--glide) var(--ease), color var(--glide) var(--ease), translate var(--glide) var(--ease); }
  .band.shown { opacity: 1; }
  .band.on { color: var(--ink); font-weight: 500; }
</style>
