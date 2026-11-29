<script lang="ts">
  import Group from "./Group.svelte";
  import Reads from "./Reads.svelte";
  import type { LensRead } from "../../lib/data";
  import { reading } from "../../lib/reading.svelte";
  import { family, oneOfEach } from "./evidence";

  // What the stream holds where a head fires, averaged over its top firings, under three columns:
  // at the query position (entering attention and what the model predicts next), at the attended
  // source position, and what leaves the layer (this head's own output and the whole attention layer's).
  let { reads, written, agree, firings = 0 }: {
    reads: LensRead[];
    written: { token: string; count: number; flags: number }[];
    agree: Set<string>;
    firings?: number;
  } = $props();

  const shown = $derived(oneOfEach(reads, reading.distinctive));
  const before = $derived(shown.filter((read) => family(read.col).startsWith("before_")));
  const pred = $derived(shown.filter((read) => family(read.col) === "pred"));
  const src = $derived(shown.filter((read) => family(read.col).startsWith("src_")));
  const attn = $derived(shown.filter((read) => family(read.col).startsWith("attn_")));
  const over = $derived(firings ? `, over ${firings} top firings` : "");
</script>

<div class="ev">
  <span aria-hidden="true"></span>
  <div class="col">
    <h4 class="col-head head">Where it fires</h4>
    {#if before.length}<Group level={5} title="Entering attention" tip={`The stream entering attention at the query position${over}`}><Reads reads={before} {agree} scope="all heads" skipEmpty /></Group>{/if}
    {#if pred.length}<Group level={5} title="Next token" tip={`The model's mean prediction where it fires${over}`}><Reads reads={pred} {agree} scope="all heads" skipEmpty /></Group>{/if}
  </div>
  <div class="col">
    <h4 class="col-head head">Where it looks</h4>
    {#if src.length}<Group level={5} title="At the attended token" tip={`The stream entering attention at the attended position${over}`}><Reads reads={src} {agree} scope="all heads" skipEmpty /></Group>{/if}
  </div>
  <div class="col">
    <h4 class="col-head head">What leaves it</h4>
    {#if written.length}<Group level={5} title="This head writes" tip="What this head's own output pushes the model to say" items={written} />{/if}
    {#if attn.length}<Group level={5} title="Its whole attention layer" tip={`The whole attention layer's output where this head fires${over}`}><Reads reads={attn} {agree} scope="all heads" skipEmpty /></Group>{/if}
  </div>
</div>

<style>
  .ev { display: grid; grid-template-columns: 32px repeat(3, minmax(0, 1fr)); column-gap: var(--s5); row-gap: var(--s6); min-width: 0; }
  .col { display: grid; gap: var(--s5); align-content: start; min-width: 0; }
  .col-head { color: var(--ink); }
  @container unit (max-width: 600px) {
    .ev { grid-template-columns: minmax(0, 1fr); }
    .ev > span { display: none; }
    .col { gap: var(--s4); }
  }
</style>
