<script lang="ts">
  import { untrack } from "svelte";
  import { Swap, reducedMotion } from "@stdlogits/logprob";
  import UnitBar from "./unit/UnitBar.svelte";
  import MlpUnit from "./unit/MlpUnit.svelte";
  import OvUnit from "./unit/OvUnit.svelte";
  import MatchUnit from "./unit/MatchUnit.svelte";
  import QkUnit from "./unit/QkUnit.svelte";
  import HeadUnit from "./unit/HeadUnit.svelte";
  import ExpertUnit from "./unit/ExpertUnit.svelte";
  import Pending from "./unit/Pending.svelte";
  import { useLens } from "./lens.svelte";
  import { waiting } from "./hold.svelte";
  import type { Detail } from "../lib/data";
  import type { ModelInfo } from "../lib/models";
  import { SITE, tintAt, type Site } from "../lib/units";

  // The chosen unit, on its kind's page. Its header stays put (the ID morphs); below it one unit gives way to
  // the next: stepping down the list it rises into place, stepping up it falls. While the next one
  // loads the last stays where it is, so stepping never flashes empty and the pane never changes height twice: it
  // is the last unit's, though, so nothing in it can be pointed at or followed (inert), and past half a second
  // (hold.svelte.ts) it goes faint, as the rail's graph does. Only a first load, with nothing to keep, shows still washes; a failed one offers to try
  // again. A unit arrives as soon as its record is in, its token chips blank until the model's vocabulary is (`early`,
  // lib/data.ts), and they fill where they stand; with the vocabulary close behind, it arrives once, whole.
  const lens = useLens();

  /** Each kind's page: a K and a Q neuron are two sides of one. */
  const PAGE = { mlp: MlpUnit, ov: OvUnit, k: MatchUnit, q: MatchUnit, qk: QkUnit, head: HeadUnit, expert: ExpertUnit } satisfies Record<Site, unknown>;
  const { detail } = $derived(lens);
  const phase = $derived(detail ? "ready" : lens.detailFailed ? "failed" : "pending");
  const unitKey = $derived(lens.unitKey ?? "");

  // What was last on screen, for as long as it takes the next to arrive.
  interface Held { key: string; detail: Detail; model: ModelInfo }
  let lastHeld: Held | null = null;
  const held = $derived.by<Held | null>(() => (detail ? (lastHeld = { key: unitKey, detail, model: lens.model }) : lastHeld));
  const wait = waiting(() => phase === "pending");
  const showing = $derived(phase === "failed" ? "failed" : phase === "ready" || held ? "unit" : "pending");
  const key = $derived(showing === "unit" ? held!.key : showing);
  /** What is shown is the last unit, while this one's record is on its way. */
  const stale = $derived(phase === "pending" && !!held);
  /** What is shown was read before its vocabulary: its tokens are blank chips until it is in. */
  const early = $derived(!!held?.detail.early);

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
    const list = `${lens.modelId}/${lens.kind}/${lens.layer}/${lens.grouped}`;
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
      <!-- In its own colour, which it keeps while the next one's record is on its way. -->
      <div class="shown" class:faint={stale && wait.long} class:early inert={stale} style:--tint={held && tintAt(held.model, held.detail.site, held.detail.layer)}>
        {#if held}{@const Page = PAGE[held.detail.site]}<Page detail={held.detail} model={held.model} />{/if}
      </div>
    {:else}
      <Pending columns={lens.site ? SITE[lens.site].faces.length : 2} />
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
