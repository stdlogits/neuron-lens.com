<script lang="ts">
  import Facts from "./Facts.svelte";
  import Figures from "./Figures.svelte";
  import Group from "./Group.svelte";
  import Pattern from "./Pattern.svelte";
  import type { Detail } from "../../lib/data";
  import type { ModelInfo } from "../../lib/models";
  import { sharedAt } from "../../lib/units";
  import { ATTENDING, COPYING, headAttending, headCopying } from "./evidence";

  // A head's figures in one row: how often and how hard it fires, where it looks, and on the About page (`weights`) how it
  // attends and how much it copies, which its own page has under its weights.
  let { detail, model, weights = false }: { detail: Detail; model: ModelInfo; weights?: boolean } = $props();
  const head = $derived(detail.head!);
</script>

<Figures side={detail.poles[0]} site="head">
  <div class="pattern"><Group title="Pattern" tip="Known patterns"><Pattern pattern={head.pattern} /></Group></div>
  {#if weights}
    <Group title="How it attends" tip={ATTENDING}><Facts facts={headAttending(head, sharedAt(model, detail.layer))} /></Group>
    <Group title="Copying" tip={COPYING}><Facts facts={headCopying(head)} /></Group>
  {/if}
</Figures>

<style>
  .pattern { flex: 0 1 240px; min-width: 200px; }
</style>
