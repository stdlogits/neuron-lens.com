<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { GLIDE, Segmented, Tabs, reducedMotion } from "@stdlogits/logprob";
  import Search from "./Search.svelte";
  import ModelPicker from "./ModelPicker.svelte";
  import Atlas from "./Atlas.svelte";
  import Members from "./Members.svelte";
  import Connections from "./graph/Connections.svelte";
  import UnitView from "./UnitView.svelte";
  import TokenMap from "./TokenMap.svelte";
  import TokenView from "./TokenView.svelte";
  import { Lens, provideLens, type Scope, type Tab } from "./lens.svelte";
  import { formatCount } from "../lib/data";
  import { keys as hasKeys } from "../lib/keys.svelte";

  // The explorer: the model and a search, then the atlas of every layer, then the chosen layer's
  // list beside the chosen unit. Everything below the intro follows the address (lens.svelte.ts).
  const lens = new Lens();
  provideLens(lens);

  // The tabs: the MLPs, attention and tokens. Beside them the tab's scopes: All, its every unit (the MLPs' neurons; on a
  // gated model each layer's finest attention units, its QK neurons (the slots of a Gated DeltaNet's memory, findings
  // §34) above its OV neurons, or its heads where it has neither; an ungated model's heads), and where a model has
  // them its experts or heads, each opening its units under the atlas (Members.svelte; a DeltaNet head's key head too).
  // Tokens, read end to end, stand outside the layers.
  const units = $derived<{ value: Tab; label: string }[]>([
    { value: "neurons", label: "MLP" },
    { value: "heads", label: "Attention" },
    ...(lens.hasTokens ? [{ value: "tokens" as const, label: "Tokens" }] : []),
  ]);
  // Until the index says how many, the count holds a four-figure count's width (figure and punctuation spaces), so the
  // toolbar doesn't rewrap when it arrives.
  const WAITING = "\u2007\u2008\u2007\u2007\u2007";
  /** A build with experts' records: an expert's page has its connections beside it. */
  const expertLinks = $derived(lens.index?.id === lens.modelId && !!lens.index.experts?.wire);
  const scopes = $derived(
    lens.tab === "tokens" ? [{ value: "all", label: "All", count: lens.totals.tokens === null ? WAITING : formatCount(lens.totals.tokens) }]
    : lens.tab === "heads" ? (lens.model.attn
      ? [{ value: "all", label: "All", count: formatCount(lens.totals.attnAll), hint: lens.model.query ? "OV neurons, and QK neurons above them" : undefined },
        { value: "group", label: "Heads", count: formatCount(lens.totals.heads) }]
      : [{ value: "all", label: "All", count: formatCount(lens.totals.heads) }])
    : lens.model.experts
    ? [{ value: "all", label: "All", count: formatCount(lens.totals.neurons) }, { value: "group", label: "Experts", count: formatCount(lens.totals.experts) }]
    : [{ value: "all", label: "All", count: formatCount(lens.totals.neurons) }]);
  const scopeValue = $derived(lens.scope);
  const pickScope = (value: string) => lens.setScope(value as Scope);

  // ---------- the layers' view and the tokens', one for the other
  // The layers' view (the atlas and its strips, then the unit and its connections) and the tokens' (their map, then the
  // token) share nothing on screen, and each starts as washes until its first files are in: put one in the other's
  // place as the address changes and the page under the tabs went blank, then filled. So the last view stays, as it
  // was (Svelte pauses what is leaving, which `linger` keeps in the page), over the next one's place until the next
  // has its first screen (the tokens' index and the token shown; the unit shown) or HOLD ms have gone; then the two
  // crossfade, their inks added so that neither pales the other (as the atlas's plots are), while each part's height
  // glides from the last view's to the next one's. Pointing at a tab reads ahead what it opens (lens.warmTab), so the
  // wait is seldom seen. Under reduced motion one view replaces the other at once.
  const HOLD = 600;
  const EASE = "cubic-bezier(0.2, 0, 0, 1)";
  const onTokens = $derived(lens.unit === "tokens");
  /** Which view, and a new one each time it changes: a view on its way out is never taken up again (as a key that came
   * back would have it), since by then it has been laid aside. */
  const view = $derived({ tokens: onTokens });
  const unitIn = $derived(lens.unit === "heads" ? lens.headDetail : lens.unit === "attn" ? lens.attnDetail : lens.unit === "query" ? lens.queryDetail : lens.unit === "kn" || lens.unit === "qn" ? lens.kqDetail : lens.unit === "experts" ? lens.expertDetail : lens.neuronDetail);
  const ready = $derived(lens.failed || lens.detailFailed || (onTokens ? lens.tokenIndex?.model === lens.modelId && lens.tokenDetail !== null : unitIn !== null));
  let mapCell = $state<HTMLElement>(), paneCell = $state<HTMLElement>();
  let mapStage = $state<HTMLElement>(), paneStage = $state<HTMLElement>();
  /** The next view is in its place but not yet shown: the last is still over it. */
  let veiled = $state(false);
  let swapping = $state(false);
  let swap: { last: HTMLElement[]; began: number; shown: boolean; done: number } | null = null;
  let lingering = false;
  const linger = (_node: Element) => (lingering ? { duration: HOLD + GLIDE + 200, css: () => "pointer-events: none" } : { duration: 0 });
  const parts = () => [[mapCell, mapStage], [paneCell, paneStage]] as const;
  function settle() {
    if (!swap) return;
    clearTimeout(swap.done);
    // The last view has given way: it leaves the page now (its `linger` is ended, which is what kept it there),
    // rather than staying out of sight with the ids the next view has too.
    for (const stage of swap.last) {
      stage.style.display = "none";
      for (const run of stage.getAnimations()) run.finish();
    }
    for (const [cell] of parts()) {
      if (!cell) continue;
      for (const run of cell.getAnimations()) run.cancel();
      cell.style.height = "";
    }
    swap = null;
    veiled = swapping = false;
  }
  function reveal() {
    if (!swap || swap.shown) return;
    swap.shown = true;
    veiled = false;
    for (const stage of swap.last) stage.classList.add("gone");
    for (const [cell, stage] of parts()) {
      if (!cell || !stage) continue;
      const [from, to] = [cell.offsetHeight, stage.offsetHeight];
      cell.style.height = "";
      if (from !== to) cell.animate([{ height: `${from}px` }, { height: `${to}px` }], { duration: GLIDE, easing: EASE });
    }
    swap.done = window.setTimeout(settle, GLIDE + 40);
  }
  let wasTokens = untrack(() => onTokens);
  $effect.pre(() => {
    const now = onTokens;
    untrack(() => {
      if (now === wasTokens) return;
      wasTokens = now;
      lingering = false;
      const stages = [mapStage, paneStage].filter((stage): stage is HTMLElement => !!stage);
      if (swap && !swap.shown) {
        // Another change before the last view gave way: it stays, and the view that was never shown is dropped.
        for (const stage of stages) stage.style.display = "none";
        return;
      }
      settle();
      if (!stages.length || reducedMotion() || document.hidden) return;
      for (const [cell] of parts()) if (cell) cell.style.height = `${cell.offsetHeight}px`;
      for (const stage of stages) { stage.classList.add("last"); stage.inert = true; }
      swap = { last: stages, began: performance.now(), shown: false, done: 0 };
      lingering = veiled = swapping = true;
    });
  });
  $effect(() => {
    if (!veiled) return;
    if (ready) {
      // Two frames, for the view to draw what has just come in (the token map its cells) before it is shown.
      let frame = requestAnimationFrame(() => { frame = requestAnimationFrame(reveal); });
      return () => cancelAnimationFrame(frame);
    }
    const timer = setTimeout(reveal, Math.max(0, HOLD - (performance.now() - untrack(() => swap?.began ?? 0))));
    return () => clearTimeout(timer);
  });
  // A tab pointed at (a mouse resting on it) or pressed: what it opens is read ahead.
  let tabs = $state<HTMLElement>();
  $effect(() => {
    if (!tabs) return;
    let rest = 0;
    const tabAt = (target: EventTarget | null) => {
      const button = target instanceof Element ? target.closest("button") : null;
      const group = button?.closest("[aria-label='Units']");
      return button && group ? units[[...group.querySelectorAll("button")].indexOf(button)]?.value : undefined;
    };
    const over = (event: PointerEvent) => {
      clearTimeout(rest);
      const tab = event.pointerType === "mouse" ? tabAt(event.target) : undefined;
      if (tab) rest = window.setTimeout(() => lens.warmTab(tab), 100);
    };
    const out = () => clearTimeout(rest);
    const press = (event: Event) => { const tab = tabAt(event.target); if (tab) lens.warmTab(tab); };
    tabs.addEventListener("pointerover", over);
    tabs.addEventListener("pointerout", out);
    tabs.addEventListener("pointerdown", press);
    tabs.addEventListener("focusin", press);
    return () => {
      clearTimeout(rest);
      tabs!.removeEventListener("pointerover", over);
      tabs!.removeEventListener("pointerout", out);
      tabs!.removeEventListener("pointerdown", press);
      tabs!.removeEventListener("focusin", press);
    };
  });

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
    <div class="find rise" style:--i="2"><Search /></div>
  </section>

  <section class="map" aria-label="Every layer">
    <div class="toolbar">
      <div class="left" bind:this={tabs}>
        <Segmented options={units} value={lens.tab} onchange={lens.setTab} label="Units" />
        <Tabs options={scopes} value={scopeValue} onchange={pickScope} label="Which units" />
      </div>
    </div>
    <div class="cell" class:swapping bind:this={mapCell}>
      {#key view}
        <div class="stage plots" class:veiled bind:this={mapStage} out:linger>
          {#if view.tokens}<TokenMap />{:else}<Atlas /><Members group={lens.group} expected={lens.groupExpected} /><Members group={lens.keyGroup} expected={lens.keyGroupExpected} />{#each lens.kqGroups as g (g.kind)}<Members group={g} />{/each}{/if}
        </div>
      {/key}
    </div>
  </section>

  {#if lens.failed && lens.index?.id !== lens.modelId}
    <p class="notice" role="alert">This model's catalog didn't load. <button type="button" class="prose-link" onclick={() => lens.retry()}>Try again</button></p>
  {:else}
    <!-- The unit comes first, for the keyboard and screen readers as on a phone's screen; side by side the connections stand on its left. -->
    <!-- A token, an expert (whose links are its neurons'), or a layer with nothing on its list has no connections beside it. -->
    <section class="panes cell" class:swapping id="layer" bind:this={paneCell}>
      {#key view}
        <div class="stage cols" class:single={view.tokens || (lens.unit === "experts" && !expertLinks)} class:veiled bind:this={paneStage} out:linger>
          {#if view.tokens}<TokenView />{:else}<UnitView />{#if lens.unit !== "experts" || expertLinks}<Connections />{/if}{/if}
        </div>
      {/key}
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
  /* As wide as the atlas under it, so its results have room for what each says. */
  .find { width: 100%; }
  .map { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-item); min-width: 0; }
  .toolbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--space-group) var(--s4); min-width: 0; }
  .left { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-group) var(--s5); }
  /* A phone: the tabs (MLP, Attention, Tokens) across the row in equal parts, as the model picker over it. */
  @container explorer (max-width: 479.98px) {
    .left { flex: 1 1 100%; }
    .left > :global(.seg) { flex: 1 1 100%; display: flex; }
    .left > :global(.seg > button) { flex: 1 1 0; }
  }
  /* The chosen unit and its connections, by the width the explorer has. Narrow (a phone, a small window), one column:
     the unit first, under the atlas, its connections after it, and the page scrolls them. From 736 px, two: the
     connections at the width they have on a desktop (340 px, which their controls need) on the left, the unit on the
     right with all it has, side by side, both part of the page as it scrolls. From 1028 px the gap grows. */
  .panes { scroll-margin-top: var(--s5); }
  .cols { display: grid; grid-template-columns: minmax(0, 1fr); align-items: start; gap: var(--space-section); }
  @container explorer (min-width: 736px) {
    .cols { grid-template-columns: 340px minmax(0, 1fr); column-gap: var(--s6); }
    .cols > :global(aside.rail) { order: -1; }
  }
  @container explorer (min-width: 1028px) { .cols { column-gap: var(--s7); } }
  /* A token's page and an expert's have no connections beside them. */
  .cols.single { grid-template-columns: minmax(0, 1fr); }
  /* The layers' view and the tokens', one in the other's place (the script's swap). While one gives way, the last is
     laid over the cell (which keeps the last one's height, then glides to the next one's) and their inks are added
     (plus-lighter, within the cell alone), so what the two share in strength stays level as one fades for the other. */
  .cell { position: relative; display: grid; grid-template-columns: minmax(0, 1fr); min-width: 0; }
  .cell.swapping { isolation: isolate; overflow: clip; }
  .cell.swapping > .stage { mix-blend-mode: plus-lighter; }
  .stage { min-width: 0; transition: opacity var(--glide) var(--ease); }
  .plots { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-item); }
  .stage.veiled { opacity: 0; }
  .stage:global(.last) { position: absolute; inset: 0 0 auto 0; }
  .stage:global(.gone) { opacity: 0; }
  .notice { color: var(--ink2); }
  .notice button { border: 0; padding: 0; background: none; font: inherit; cursor: pointer; }
  .foot { display: flex; flex-wrap: wrap; gap: var(--s2) var(--s5); }
  kbd { display: inline-grid; place-items: center; min-width: 20px; height: 20px; padding: 0 var(--s1); border-radius: var(--r-chip); background: var(--wash); color: var(--ink2); font: var(--type-meta); }
</style>
