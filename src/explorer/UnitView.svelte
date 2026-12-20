<script lang="ts">
  import { untrack } from "svelte";
  import { Swap, reducedMotion } from "@stdlogits/logprob";
  import UnitBar from "./unit/UnitBar.svelte";
  import NeuronUnit from "./unit/NeuronUnit.svelte";
  import HeadUnit from "./unit/HeadUnit.svelte";
  import AttnUnit from "./unit/AttnUnit.svelte";
  import ExpertUnit from "./unit/ExpertUnit.svelte";
  import QueryUnit from "./unit/QueryUnit.svelte";
  import KQUnit from "./unit/KQUnit.svelte";
  import Pending from "./unit/Pending.svelte";
  import { useLens } from "./lens.svelte";
  import { waiting } from "./hold.svelte";
  import { queryAt } from "../lib/models";

  // The chosen neuron or head. Its header stays put (the ID morphs); below it one unit gives way to
  // the next: stepping down the list it rises into place, stepping up it falls. While the next one
  // loads the last stays where it is, so stepping never flashes empty and the pane never changes height twice: it
  // is the last unit's, though, so nothing in it can be pointed at or followed (inert), and past half a second
  // (hold.svelte.ts) it goes faint, as the rail's graph does. Only a first load, with nothing to keep, shows still washes; a failed one offers to try
  // again. A unit arrives as soon as its record is in, its token chips blank until the model's vocabulary is (`early`,
  // lib/data.ts), and they fill where they stand; with the vocabulary close behind, it arrives once, whole.
  const lens = useLens();

  const detail = $derived(lens.unit === "heads" ? lens.headDetail : lens.unit === "attn" ? lens.attnDetail : lens.unit === "query" ? lens.queryDetail : lens.unit === "kn" || lens.unit === "qn" ? lens.kqDetail : lens.unit === "experts" ? lens.expertDetail : lens.neuronDetail);
  // A DeltaNet head lists the QK neurons it reads its memory through by their titles (unit/MemoryList.svelte), which
  // are the layer's rows' and come a moment after the head: it waits for them, the last unit staying meanwhile, since
  // they would double the list's height under the reader once the head was up.
  const whole = $derived(lens.unit !== "heads" || !lens.headDetail?.memory?.length || !lens.model.query || !queryAt(lens.model, lens.layer)
    || (lens.queryRows?.model === lens.modelId && lens.queryRows.layer === lens.layer) || lens.failures.includes(lens.queryRowsKey));
  const phase = $derived(detail && whole ? "ready" : lens.detailFailed ? "failed" : "pending");
  const unitKey = $derived(`${lens.modelId}/${lens.unit}/${lens.layer}/${lens.selected}`);

  // What was last on screen, for as long as it takes the next to arrive.
  interface Held { key: string; neuron: typeof lens.neuronDetail; head: typeof lens.headDetail; attn: typeof lens.attnDetail; query: typeof lens.queryDetail; kq: typeof lens.kqDetail; kqKind: "kn" | "qn" | null; expert: typeof lens.expertDetail; layer: number; model: typeof lens.model; labelled: boolean; groupSize: number }
  let lastHeld: Held | null = null;
  const held = $derived.by<Held | null>(() => {
    if (phase === "ready") lastHeld = { key: unitKey, neuron: lens.unit === "neurons" ? lens.neuronDetail : null, head: lens.unit === "heads" ? lens.headDetail : null, attn: lens.attnDetail, query: lens.queryDetail, kq: lens.kqDetail, kqKind: lens.unit === "kn" || lens.unit === "qn" ? lens.unit : null, expert: lens.expertDetail, layer: lens.layer, model: lens.model, labelled: lens.model.labelled, groupSize: lens.groupSize };
    return lastHeld;
  });
  const wait = waiting(() => phase === "pending");
  const showing = $derived(phase === "failed" ? "failed" : phase === "ready" || held ? "unit" : "pending");
  const key = $derived(showing === "unit" ? held!.key : showing);
  /** What is shown is the last unit, while this one's record is on its way. */
  const stale = $derived(phase === "pending" && !!held);
  /** What is shown was read before its vocabulary: its tokens are blank chips until it is in. */
  const early = $derived(!!(held && (held.neuron?.early || held.head?.early || held.attn?.early || held.query?.early || held.kq?.early || held.expert?.early)));

  // A unit chosen from below this one's top (its connections, under it on a phone): the page goes up to the new
  // unit's start, rather than leaving the reader among the last one's connections.
  let view = $state<HTMLElement>();
  let stopReveal = () => {};
  function reveal(node: HTMLElement) {
    stopReveal();
    const behavior = reducedMotion() ? "auto" : "smooth";
    node.scrollIntoView({ behavior, block: "start" });
    // What stands above it can still change height as the new place loads (the atlas, from neurons to heads), moving
    // the start from under the scroll: once the scroll rests it is put right, for a moment, unless the reader scrolls.
    const until = performance.now() + 1600;
    let last = window.scrollY, still = 0, tries = 0, frame = 0;
    const stop = () => {
      cancelAnimationFrame(frame);
      for (const type of ["wheel", "touchstart", "keydown"]) window.removeEventListener(type, stop);
    };
    const check = () => {
      if (performance.now() > until || tries > 2) return stop();
      still = window.scrollY === last ? still + 1 : 0;
      last = window.scrollY;
      if (still >= 6) {
        const off = node.getBoundingClientRect().top - (parseFloat(getComputedStyle(node).scrollMarginTop) || 0);
        if (Math.abs(off) > 8) { tries += 1; still = 0; node.scrollIntoView({ behavior, block: "start" }); }
      }
      frame = requestAnimationFrame(check);
    };
    for (const type of ["wheel", "touchstart", "keydown"]) window.addEventListener(type, stop, { passive: true });
    frame = requestAnimationFrame(check);
    stopReveal = stop;
  }
  $effect(() => () => stopReveal());
  $effect(() => {
    void unitKey;
    untrack(() => {
      if (!lens.revealing) return;
      lens.revealing = false;
      if (view && view.getBoundingClientRect().top < 0) reveal(view);
    });
  });

  // Which way the new unit moves in: by its place in the list against the last one's, within a list.
  let last = { unit: "", list: "", position: -1, direction: 1 as 1 | -1 };
  const direction = $derived.by<1 | -1>(() => {
    const unit = unitKey;
    const list = `${lens.modelId}/${lens.unit}/${lens.layer}/${lens.grouped}`;
    const position = lens.position;
    const total = lens.order.length;
    if (unit === last.unit) return last.direction;
    let delta = list === last.list && position >= 0 && last.position >= 0 ? position - last.position : 1;
    // Wrapping from the end to the start (or back) still moves the way the step went.
    if (total > 2 && Math.abs(delta) === total - 1) delta = -delta;
    last = { unit, list, position, direction: delta < 0 ? -1 : 1 };
    return last.direction;
  });
</script>

<article class="view" id="unit" aria-labelledby="unit-title" aria-busy={stale || early} bind:this={view}>
  <UnitBar known={phase !== "pending"} faint={wait.long} />
  <Swap {key} {direction}>
    {#if showing === "failed"}
      <div class="failed" role="alert">
        <p>This one didn't load.</p>
        <button type="button" class="retry" onclick={() => lens.retry()}>Try again</button>
      </div>
    {:else if showing === "unit" && held}
      <div class="shown" class:faint={stale && wait.long} class:early inert={stale}>
        {#if held.head}
          <HeadUnit head={held.head} model={held.model} labelled={held.labelled} groupSize={held.groupSize} layer={held.layer} />
        {:else if held.attn}
          <AttnUnit detail={held.attn} model={held.model} />
        {:else if held.query}
          <QueryUnit detail={held.query} model={held.model} />
        {:else if held.kq && held.kqKind}
          <KQUnit detail={held.kq} kind={held.kqKind} model={held.model} layer={held.layer} />
        {:else if held.expert}
          <ExpertUnit expert={held.expert} model={held.model} />
        {:else if held.neuron}
          <NeuronUnit detail={held.neuron} model={held.model} layer={held.layer} labelled={held.labelled} />
        {/if}
      </div>
    {:else}
      <Pending columns={lens.unit === "heads" || lens.unit === "query" ? 3 : 2} />
    {/if}
  </Swap>
</article>

<style>
  .view {
    container: unit / inline-size;
    display: grid;
    align-content: start;
    gap: var(--space-item);
    min-width: 0;
    scroll-margin-top: var(--s5);
  }
  /* The last unit, while the next one's record is on its way. */
  .shown { min-width: 0; transition: opacity var(--glide) var(--ease); }
  .faint { opacity: 0.4; }
  /* A unit shown before its vocabulary is in: each token a blank chip, about as wide as a token, where it will stand. */
  .early :global(.tok) { min-width: 5ch; background: var(--wash); color: transparent; pointer-events: none; }
  .early :global(.tok > *) { visibility: hidden; }
  .failed { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s2) var(--s4); padding: var(--s5) 0; color: var(--ink2); font: var(--type-body); }
  .retry {
    height: 36px;
    padding: 0 var(--s4);
    border: 0;
    border-radius: var(--r-pill);
    background: var(--wash);
    color: var(--ink);
    font: var(--type-control);
    cursor: pointer;
    transition: background-color var(--fast) var(--ease), scale var(--fast) var(--ease);
  }
  .retry:active { scale: 0.97; }
  @media (hover: hover) { .retry:hover { background: var(--wash2); } }
</style>
