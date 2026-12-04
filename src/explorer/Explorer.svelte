<script lang="ts">
  import { onMount } from "svelte";
  import { MorphText, Segmented, Tabs } from "@stdlogits/ledger";
  import Search from "./Search.svelte";
  import ModelPicker from "./ModelPicker.svelte";
  import Atlas from "./Atlas.svelte";
  import Members from "./Members.svelte";
  import Connections from "./graph/Connections.svelte";
  import UnitView from "./UnitView.svelte";
  import TokenMap from "./TokenMap.svelte";
  import TokenView from "./TokenView.svelte";
  import { LEGIBLE } from "./atlas/levels";
  import { Lens, provideLens, type Tab } from "./lens.svelte";
  import { formatCount } from "../lib/data";
  import { keys as hasKeys } from "../lib/keys.svelte";

  // The explorer: the model and a search, then the atlas of every layer, then the chosen layer's
  // list beside the chosen unit. Everything below the intro follows the address (lens.svelte.ts).
  const lens = new Lens();
  provideLens(lens);

  // The tabs: neurons, heads and tokens. Experts hold neurons as a gated model's heads hold attention neurons: where a
  // model has that level, All opens on the experts or heads, and choosing one opens its units under the atlas
  // (Members.svelte). Tokens, read end to end, stand outside the layers.
  const units = $derived<{ value: Tab; label: string; hint: string }[]>([
    { value: "neurons", label: "Neurons", hint: lens.model.experts ? "MLP units, held by the layer's experts" : lens.model.poles === 1 ? "MLP units" : "MLP units, each with two sides" },
    { value: "heads", label: "Heads", hint: lens.model.attn ? "What each looks back at and carries forward, and its attention neurons" : "What each looks back at, and carries forward" },
    ...(lens.hasTokens ? [{ value: "tokens" as const, label: "Tokens", hint: "Each token's embedding read forward, and its unembedding read back" }] : []),
  ]);
  // Until the index says how many, the count holds a four-figure count's width (figure and punctuation spaces), so the
  // toolbar doesn't rewrap when it arrives.
  const WAITING = "\u2007\u2008\u2007\u2007\u2007";
  // Beside them, Most legible (once labelled) and All. All counts the units the tab holds, and says how they are held.
  /** A build with experts' records: an expert's page has its connections beside it. */
  const expertLinks = $derived(lens.index?.id === lens.modelId && !!lens.index.experts?.wire);
  const allNeurons = $derived(lens.model.experts
    ? { value: "all", label: "All", count: formatCount(lens.totals.neurons), hint: `Every neuron of the model, by its ${formatCount(lens.totals.experts)} experts` }
    : { value: "all", label: "All", count: formatCount(lens.totals.neurons), hint: "Every neuron of the model" });
  const allHeads = $derived(lens.model.attn
    ? { value: "all", label: "All", count: formatCount(lens.totals.heads), hint: `Every attention head of the model, and its ${formatCount(lens.totals.attn)} attention neurons` }
    : { value: "all", label: "All", count: formatCount(lens.totals.heads), hint: "Every attention head of the model" });
  const scopes = $derived(lens.tab === "tokens"
    ? [{ value: "tokens", label: "Kept", count: lens.totals.tokens === null ? WAITING : formatCount(lens.totals.tokens), hint: "Every token seen often enough to read, most often seen first" }]
    : lens.tab === "heads"
    ? [
      ...(lens.attnLegible ? [{ value: "legible", label: "Most legible", count: formatCount(lens.totals.attnLegible ?? 0), hint: `The ${LEGIBLE} most legible attention neurons in each layer, by head` }] : []),
      allHeads,
    ]
    : !lens.model.labelled
    ? [allNeurons]
    : [
      { value: "legible", label: "Most legible", count: lens.totals.easiest === null ? WAITING : formatCount(lens.totals.easiest), hint: `The ${LEGIBLE} most legible neurons in each layer${lens.model.experts ? ", by expert" : ""}` },
      allNeurons,
    ]);

  const scopeValue = $derived(lens.tab === "tokens" ? "tokens" : lens.all ? "all" : "legible");
  function pickScope(value: string) {
    if (value !== "tokens") lens.setAll(value === "all");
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
        <Segmented options={units} value={lens.tab} onchange={lens.setTab} label="Units" />
        <Tabs options={scopes} value={scopeValue} onchange={pickScope} label="Which units" />
      </div>
    </div>
    {#if lens.unit === "tokens"}<TokenMap />{:else}<Atlas /><Members />{/if}
  </section>

  {#if lens.failed && lens.index?.id !== lens.modelId}
    <p class="notice" role="alert">This model's catalog didn't load. <button type="button" class="prose-link" onclick={() => lens.retry()}>Try again</button></p>
  {:else}
    <!-- The unit comes first, for the keyboard and screen readers as on a phone's screen; side by side the connections stand on its left. -->
    <!-- A token, an expert (whose links are its neurons'), or a layer with nothing on its list has no connections beside it. -->
    <section class="panes" class:single={lens.unit === "tokens" || (lens.unit === "experts" && !expertLinks) || lens.emptyList} id="layer">
      {#if lens.unit === "tokens"}<TokenView />{:else}<UnitView />{#if (lens.unit !== "experts" || expertLinks) && !lens.emptyList}<Connections />{/if}{/if}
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
  /* A token's page and an expert's have no connections beside them. */
  .panes.single { grid-template-columns: minmax(0, 1fr); }
  .notice { color: var(--ink2); }
  .notice button { border: 0; padding: 0; background: none; font: inherit; cursor: pointer; }
  .foot { display: flex; flex-wrap: wrap; gap: var(--s2) var(--s5); }
  kbd { display: inline-grid; place-items: center; min-width: 20px; height: 20px; padding: 0 var(--s1); border-radius: var(--r-chip); background: var(--wash); color: var(--ink2); font: var(--type-meta); }
</style>
