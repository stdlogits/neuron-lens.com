<script lang="ts">
  import { stem } from "@stdlogits/ledger";
  import Facts from "./Facts.svelte";
  import Group from "./Group.svelte";
  import HeadRealText from "./HeadRealText.svelte";
  import MemoryList from "./MemoryList.svelte";
  import Reads from "./Reads.svelte";
  import type { HeadDetail } from "../../lib/data";
  import { reading } from "../../lib/reading.svelte";
  import { ATTENDING, COPYING, WEIGHTS, headAgreement, headAttending, headCopying, oneOfEach, sideReads } from "./evidence";

  // A head's evidence under its columns: under Attends to every read of where it looks, under Writes
  // every read of what it copies. With `measured` (the About page, naming them)
  // a Fires on column joins them and each opens with what it does in real text. Without it (the Weights
  // basket) the two columns close on how it attends and copies, and name themselves, since they no
  // longer line up with the three of the faces table.
  let { head, named = false, measured = true, groupSize = 1, layer }: { head: HeadDetail; named?: boolean; measured?: boolean; groupSize?: number; layer?: number } = $props();

  const agree = $derived(headAgreement(head));
  const lit = (token: string) => (agree.has(stem(token)) ? 1 : 0);
  const shown = $derived(oneOfEach(head.reads, reading.distinctive));
  const inputs = $derived(sideReads(shown, "input"));
  const qkInputs = $derived(inputs.filter((r) => !r.col.startsWith("beta_") && !r.col.startsWith("decay_") && !r.col.startsWith("gate_")));
  const gateInputs = $derived(inputs.filter((r) => r.col.startsWith("beta_") || r.col.startsWith("decay_")));
  /** A gated head's output gate (findings §31): the direction its channels' gates share, what opens them all at once. */
  const openInputs = $derived(inputs.filter((r) => r.col.startsWith("gate_")));
  const outputs = $derived(sideReads(shown, "output"));
</script>

<div class="ev" class:named class:weights={!measured} class:two={!measured && !gateInputs.length && !openInputs.length}>
  <span aria-hidden="true"></span>
  {#if measured}
    <div class="col">
      <h3 class="col-head head">Fires on</h3>
      <HeadRealText {head} input="query" />
    </div>
  {:else if gateInputs.length || openInputs.length}
    <div class="col">
      <h3 class="col-head head">Gates</h3>
      {#if gateInputs.length}<Group title="Memory gates" tip="Memory writes and forgetting"><Reads reads={gateInputs} {agree} scope="all heads" /></Group>{/if}
      {#if openInputs.length}<Group title="Output gate" tip="Its channels' shared gate"><Reads reads={openInputs} {agree} scope="all heads" /></Group>{/if}
    </div>
  {/if}
  <div class="col">
    <h3 class="col-head head">Attends to</h3>
    {#if measured}<HeadRealText {head} input="key" />{/if}
    {#if qkInputs.length}<Group title="From its weights" tip={WEIGHTS}><Reads reads={qkInputs} {agree} scope="all heads" /></Group>{/if}
    {#if measured && gateInputs.length}<Group title="Memory gates" tip="Memory writes and forgetting"><Reads reads={gateInputs} {agree} scope="all heads" /></Group>{/if}
    {#if !measured}<Group title="How it attends" tip={ATTENDING}><Facts facts={headAttending(head, groupSize)} /></Group>{/if}
    <!-- A DeltaNet head: the query neurons (its key head's channels) its reads of its memory go through most. -->
    {#if !measured && head.memory?.length && layer !== undefined}<Group title="Reads its memory through" tip="Its channels' firings split over its key head's query neurons, exactly: each one's mean share"><MemoryList {head} {layer} /></Group>{/if}
  </div>
  <div class="col">
    <h3 class="col-head head">Writes</h3>
    {#if measured && head.outRz.length}
      <Group title="In real text" tip="Its output"
        items={head.outRz.map(([token, count]) => ({ token, count, flags: lit(token) }))} />
    {/if}
    {#if outputs.length}<Group title="From its weights" tip={WEIGHTS}><Reads reads={outputs} {agree} scope="all heads" /></Group>{/if}
    {#if !measured}<Group title="Copying" tip={COPYING}><Facts facts={headCopying(head)} /></Group>{/if}
  </div>
</div>

<style>
  .ev { display: grid; grid-template-columns: 32px repeat(3, minmax(0, 1fr)); column-gap: var(--space-item); row-gap: var(--space-section); min-width: 0; }
  .col { display: grid; gap: var(--space-item); align-content: start; min-width: 0; }
  .col-head { display: none; }
  .weights.two { grid-template-columns: 32px repeat(2, minmax(0, 1fr)); }
  .weights .col-head { display: block; color: var(--ink); }
  /* Without the faces table above (on the About page), the columns name themselves and need no gutter for its signs. */
  .named { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .named > span { display: none; }
  .named .col-head { display: block; color: var(--ink); }
  @container unit (max-width: 600px) {
    .ev, .ev.weights.two { grid-template-columns: minmax(0, 1fr); }
    .ev > span { display: none; }
    .col-head { display: block; color: var(--ink); }
  }
</style>
