<script lang="ts">
  import Facts from "./Facts.svelte";
  import Group from "./Group.svelte";
  import Reads from "./Reads.svelte";
  import type { LensRead, Pole } from "../../lib/data";
  import { reading } from "../../lib/reading.svelte";
  import { family, oneOfEach, sideReads, streamFacts } from "./evidence";

  // What the stream holds where a side fires, averaged over its top firings, under the same two
  // columns as its weights: what reaches it, then what its layer writes and what leaves the layer.
  // Each list reads the residual itself, so none of it reached the labeller. What the model says next
  // sits with the firings, beside what did come next (RealText).
  let { pole, reads, into = "its MLP" }: { pole: Pole; reads: LensRead[]; into?: string } = $props();
  const shown = $derived(oneOfEach(reads.filter((read) => family(read.col) !== "pred"), reading.distinctive));
  const inputs = $derived(sideReads(shown, "input"));
  const outputs = $derived(sideReads(shown, "output"));
  const facts = $derived(streamFacts(pole));
  const firings = $derived(pole.flow?.[2] ?? 0);
</script>

<div class="ev">
  <span aria-hidden="true"></span>
  <div class="col">
    <h4 class="col-head head">What reaches it</h4>
    <Group level={5} title="Where it fires" tip={`The stream entering ${into}, over ${firings} top firings`}><Reads reads={inputs} skipEmpty /></Group>
    {#if facts.length}<Group level={5} title="Against what it reads" tip="How much it scales its read, and adds off it"><Facts {facts} /></Group>{/if}
  </div>
  <div class="col">
    <h4 class="col-head head">What leaves it</h4>
    <Group level={5} title="Where it fires" tip={`Its layer's output, over ${firings} top firings`}><Reads reads={outputs} skipEmpty /></Group>
  </div>
</div>

<style>
  .ev { display: grid; grid-template-columns: 32px repeat(2, minmax(0, 1fr)); column-gap: var(--space-item); row-gap: var(--space-section); min-width: 0; }
  .col { display: grid; gap: var(--space-item); align-content: start; min-width: 0; }
  .col-head { display: none; }
  @container unit (max-width: 600px) {
    .ev { grid-template-columns: minmax(0, 1fr); }
    .ev > span { display: none; }
    .col-head { display: block; color: var(--ink); }
  }
</style>
