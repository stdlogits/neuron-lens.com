<script lang="ts">
  import Group from "./Group.svelte";
  import Reads from "./Reads.svelte";
  import type { LensRead } from "../../lib/data";
  import { reading } from "../../lib/reading.svelte";
  import { family, oneOfEach } from "./evidence";

  // What the stream holds where an expert fires, averaged over its top firings, under two columns as a head's: what
  // reaches it (the stream entering its MLP, and what the model then says next), and what leaves it (its own output,
  // then its whole MLP's, the other experts chosen there included).
  let { reads, agree, firings = 0 }: { reads: LensRead[]; agree: Set<string>; firings?: number } = $props();

  const shown = $derived(oneOfEach(reads, reading.distinctive));
  const pick = (name: string) => shown.filter((read) => family(read.col).startsWith(name));
  const over = $derived(firings ? `, over ${firings} top firings` : "");
</script>

<div class="ev">
  <span aria-hidden="true"></span>
  <div class="col">
    <h4 class="col-head head">Where it fires</h4>
    {#if pick("before_").length}<Group level={5} title="Entering its MLP" tip={`The stream entering its MLP where it fires${over}`}><Reads reads={pick("before_")} {agree} scope="the layer's experts" skipEmpty /></Group>{/if}
    {#if pick("pred").length}<Group level={5} title="Next token" tip={`The model's mean prediction where it fires${over}`}><Reads reads={pick("pred")} {agree} scope="the layer's experts" skipEmpty /></Group>{/if}
  </div>
  <div class="col">
    <h4 class="col-head head">What leaves it</h4>
    {#if pick("out_").length}<Group level={5} title="This expert writes" tip={`Its own output where it fires${over}`}><Reads reads={pick("out_")} {agree} scope="the layer's experts" skipEmpty /></Group>{/if}
    {#if pick("mlp_").length}<Group level={5} title="Its whole MLP" tip={`The whole MLP's output where it fires, every expert chosen there${over}`}><Reads reads={pick("mlp_")} {agree} scope="the layer's experts" skipEmpty /></Group>{/if}
  </div>
</div>

<style>
  .ev { display: grid; grid-template-columns: 32px repeat(2, minmax(0, 1fr)); column-gap: var(--space-item); row-gap: var(--space-section); min-width: 0; }
  .col { display: grid; gap: var(--space-item); align-content: start; min-width: 0; }
  .col-head { color: var(--ink); }
  @container unit (max-width: 600px) {
    .ev { grid-template-columns: minmax(0, 1fr); }
    .ev > span { display: none; }
  }
</style>
