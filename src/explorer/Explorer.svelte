<script lang="ts">
  import { onMount } from "svelte";
  import { MorphText, Segmented, Tabs } from "@stdlogits/ledger";
  import Search from "./Search.svelte";
  import ModelPicker from "./ModelPicker.svelte";
  import Atlas from "./Atlas.svelte";
  import Connections from "./graph/Connections.svelte";
  import UnitView from "./UnitView.svelte";
  import TokenMap from "./TokenMap.svelte";
  import TokenView from "./TokenView.svelte";
  import { Lens, provideLens } from "./lens.svelte";
  import { formatCount, type Unit } from "../lib/data";
  import { keys as hasKeys } from "../lib/keys.svelte";

  // The explorer: the model and a search, then the atlas of every layer, then the chosen layer's
  // list beside the chosen unit. Everything below the intro follows the address (lens.svelte.ts).
  const lens = new Lens();
  provideLens(lens);

  // The levels ("experts : neurons :: heads : attention neurons"): the switch picks the part of the model, the tabs
  // beside it the level within it. Tokens, read end to end, stand outside the layers.
  const units = $derived<{ value: Unit; label: string; hint: string }[]>([
    { value: "neurons", label: "Neurons", hint: lens.model.poles === 1 ? "MLP units" : "MLP units, each with two sides" },
    { value: "heads", label: "Heads", hint: lens.model.attn ? "What each looks back at and carries forward, and its attention neurons" : "What each looks back at, and carries forward" },
    ...(lens.hasTokens ? [{ value: "tokens" as const, label: "Tokens", hint: "Each token's embedding read forward, and its unembedding read back" }] : []),
  ]);
  // Until the index says how many, the count holds a four-figure count's width (figure and punctuation spaces), so the
  // toolbar doesn't rewrap when it arrives.
  const WAITING = "\u2007\u2008\u2007\u2007\u2007";
  const scopes = $derived(lens.unit === "tokens"
    ? [{ value: "tokens", label: "Kept", count: lens.totals.tokens === null ? WAITING : formatCount(lens.totals.tokens), hint: "Every token seen often enough to read, most often seen first" }]
    : (lens.unit === "heads" || lens.unit === "attn") && lens.model.attn
    ? [
      { value: "heads", label: "Heads", count: formatCount(lens.totals.heads), hint: "Every attention head of the model" },
      { value: "attn", label: "Attention neurons", count: formatCount(lens.totals.attn), hint: "Every head's output channels, each gated on its own" },
    ]
    : lens.unit === "heads"
    ? [{ value: "all", label: "All", count: formatCount(lens.totals.heads), hint: "Every attention head of the model" }]
    : !lens.model.labelled
    ? [{ value: "all", label: "All", count: formatCount(lens.totals.neurons), hint: "Every neuron of the model" }]
    : [
      { value: "easiest", label: "Easiest", count: lens.totals.easiest === null ? WAITING : formatCount(lens.totals.easiest), hint: "The 40 easiest to read in each layer" },
      { value: "all", label: "All", count: formatCount(lens.totals.neurons), hint: "Every neuron of the model" },
    ]);

  const scopeValue = $derived(lens.unit === "tokens" ? "tokens" : (lens.unit === "heads" || lens.unit === "attn") && lens.model.attn ? lens.unit : lens.unit === "heads" || lens.all ? "all" : "easiest");
  function pickScope(value: string) {
    if (value === "heads" || value === "attn") lens.setUnit(value);
    else if (value !== "tokens") lens.setAll(value === "all");
  }

  // j and k step through the layer; / finds the search. Not while the connections are full screen, which stepping would close.
  function keys(event: KeyboardEvent) {
    const target = event.target as HTMLElement | null;
    if (lens.graphOpen || event.metaKey || event.ctrlKey || event.altKey || target?.closest("input, textarea, select, [role='slider'], [contenteditable]")) return;
    if (event.key === "j" || event.key === "k") { event.preventDefault(); lens.step(event.key === "j" ? 1 : -1); }
  }
  onMount(() => {
    document.addEventListener("keydown", keys);
    return () => document.removeEventListener("keydown", keys);
  });
</script>

<div class="explorer" style:--tint={lens.tint}>
  <section class="intro" aria-labelledby="title">
    <h1 id="title" class="rise">Explorer</h1>
    <div class="pick rise" style:--i="1"><ModelPicker /></div>
    <p class="figures rise" style:--i="2">
      {#each lens.figures as figure (figure.label)}<span class="figure" data-tip={figure.tip}><b><MorphText text={figure.value} /></b> {figure.label}</span>{/each}
    </p>
    <div class="find rise" style:--i="3"><Search /></div>
  </section>

  <section class="map" aria-label="Every layer">
    <div class="toolbar">
      <div class="left">
        <Segmented options={units} value={lens.unit === "attn" ? "heads" : lens.unit} onchange={lens.setUnit} label="Units" />
        <Tabs options={scopes} value={scopeValue} onchange={pickScope} label="Which units" />
      </div>
    </div>
    {#if lens.unit === "tokens"}<TokenMap />{:else}<Atlas />{/if}
  </section>

  {#if lens.failed && lens.index?.id !== lens.modelId}
    <p class="notice" role="alert">This model's catalog didn't load. <button type="button" class="prose-link" onclick={() => lens.retry()}>Try again</button></p>
  {:else}
    <!-- The unit comes first, for the keyboard and screen readers as on a phone's screen; side by side the connections stand on its left. -->
    <section class="panes" class:single={lens.unit === "tokens"} id="layer">
      {#if lens.unit === "tokens"}<TokenView />{:else}<UnitView /><Connections />{/if}
    </section>
  {/if}

  <!-- Only when it has something to say: an empty line would still hold the page's gap above the footer. -->
  {#if hasKeys.on || lens.model.media.length}
    <p class="foot meta">
      {#if hasKeys.on}
        <span><kbd>j</kbd> <kbd>k</kbd> step through a layer</span>
        <span><kbd>/</kbd> search</span>
        <span><kbd>r</kbd> a random unit</span>
      {/if}
      {#if lens.model.media.length}<span>Images and sounds shown under their licences, listed in <a class="prose-link" href="/credits">Credits</a></span>{/if}
    </p>
  {/if}
</div>

<style>
  /* A container, so the panes below can lay themselves out by the width they have (Connections.svelte). */
  .explorer { container: explorer / inline-size; display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-section); min-width: 0; transition: --tint var(--glide) var(--ease); }
  .intro { display: grid; justify-items: start; gap: var(--space-item); }
  /* As wide as the intro, so the model picker knows the room it has (ModelPicker.svelte). */
  .pick { justify-self: stretch; display: grid; min-width: 0; }
  h1 { font: var(--type-title); letter-spacing: -0.04em; }
  .figures { display: flex; flex-wrap: wrap; gap: var(--s1) var(--s5); color: var(--ink3); font: var(--type-small); }
  /* A phone: the three figures across the row in one line, as wide as the model picker over them, rather than wrapping
     the last onto a line of its own. */
  @container explorer (max-width: 479.98px) {
    .figures { justify-self: stretch; display: grid; grid-template-columns: repeat(3, auto); justify-content: space-between; gap: var(--s3); }
    .figure { white-space: nowrap; }
  }
  .figure { cursor: help; }
  .figures b { color: var(--ink); font-weight: 600; font-variant-numeric: tabular-nums; }
  /* As wide as the atlas under it, so its results have room for what each says. */
  .find { width: 100%; }
  .map { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-item); min-width: 0; }
  .toolbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--space-group) var(--s4); min-width: 0; }
  .left { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-group) var(--s5); }
  /* A phone: Neurons or Heads across the row in equal parts, as the model picker over it. */
  @container explorer (max-width: 479.98px) {
    .left { flex: 1 1 100%; }
    .left > :global(.seg) { flex: 1 1 100%; display: flex; }
    .left > :global(.seg > button) { flex: 1 1 0; }
  }
  /* The chosen unit and its connections, by the width the explorer has. Narrow (a phone, a small window), one column:
     the unit first, under the atlas, its connections after it, and the page scrolls them. From 736 px, two: the
     connections at the width they have on a desktop (340 px, which their controls need) on the left, the unit on the
     right with all it has, side by side, both part of the page as it scrolls. From 1028 px the gap grows. */
  .panes { display: grid; grid-template-columns: minmax(0, 1fr); align-items: start; gap: var(--space-section); scroll-margin-top: var(--s5); }
  @container explorer (min-width: 736px) {
    .panes { grid-template-columns: 340px minmax(0, 1fr); column-gap: var(--s6); }
    .panes > :global(aside.rail) { order: -1; }
  }
  @container explorer (min-width: 1028px) { .panes { column-gap: var(--s7); } }
  /* A token's page has no connections beside it. */
  .panes.single { grid-template-columns: minmax(0, 1fr); }
  .notice { color: var(--ink2); }
  .notice button { border: 0; padding: 0; background: none; font: inherit; cursor: pointer; }
  .foot { display: flex; flex-wrap: wrap; gap: var(--s2) var(--s5); }
  kbd { display: inline-grid; place-items: center; min-width: 20px; height: 20px; padding: 0 var(--s1); border-radius: var(--r-chip); background: var(--wash); color: var(--ink2); font: var(--type-meta); }
</style>
