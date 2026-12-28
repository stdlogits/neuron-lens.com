<script lang="ts">
  import { Context } from "@stdlogits/logprob";
  import ContextKeys from "./ContextKeys.svelte";
  import type { Side } from "../../lib/data";
  import { percent } from "../../lib/data";
  import type { Site } from "../../lib/units";
  import { TURNS } from "./evidence";

  // A unit's top firings, in their text. Where its kind turns on another position (what a Q neuron found, where an OV
  // neuron looked), that is marked too, with a key over the list, and under each firing how far off it was, its share, and
  // for a K neuron the head that looked. A QK neuron's key marks the token its convolution reads instead (`lag`).
  let { side, site, key = false }: { side: Side; site: Site; /** This is a QK neuron's key. */ key?: boolean } = $props();

  const turns = $derived(key ? undefined : TURNS[site]);
  const marked = $derived(side.contexts.some(([text]) => text.includes("⟪")));
  const back = $derived(side.lag === 1 ? "one token back" : `${side.lag} tokens back`);
  const captions = $derived(side.contexts.map((_, i) => {
    const at = side.elsewhere?.at?.[i];
    if (!at || !turns) return "";
    const [distance, share, head] = at;
    return [distance === 0 ? "at itself" : `${distance} ${site === "k" ? "ahead" : "back"}`, share === null ? "" : `${share < 0 ? "−" : ""}${percent(Math.abs(share))}`, head === undefined ? "" : `Q${head}`].filter(Boolean).join(" · ");
  }));
</script>

<div class="fires">
  {#if marked && turns}<ContextKeys hitLabel={turns.hit[0]} hit={turns.hit[1]} srcLabel={turns.src[0]} src={turns.src[1]} />
  {:else if marked && key && side.lag}<ContextKeys hitLabel="written here" hit="Its key wrote the slot" srcLabel="the token it holds" src={`The token its convolution reads, ${back}`} />{/if}
  {#each side.contexts as context, i (i)}
    <div class="firing">
      <Context {context} {i} />
      {#if captions[i]}<!-- svelte-ignore a11y_no_noninteractive_tabindex --><span class="meta at" data-tip={turns!.at} tabindex="0">{captions[i]}</span>{/if}
    </div>
  {:else}<p class="meta none">No firings recorded</p>{/each}
</div>

<style>
  .fires { display: grid; gap: var(--space-item); min-width: 0; }
  .firing { display: grid; gap: var(--s1); min-width: 0; }
  .at { justify-self: end; padding-right: var(--s2); font-weight: 400; font-variant-numeric: tabular-nums; cursor: help; }
  .none { font-weight: 400; }
</style>
