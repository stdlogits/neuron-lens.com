<script lang="ts">
  import HeadMedia from "../media/HeadMedia.svelte";
  import Column from "./Column.svelte";
  import Columns from "./Columns.svelte";
  import Contexts from "./Contexts.svelte";
  import Group from "./Group.svelte";
  import HeadColumns from "./HeadColumns.svelte";
  import HeadFigures from "./HeadFigures.svelte";
  import Links from "./Links.svelte";
  import RealText from "./RealText.svelte";
  import UnitPage from "./UnitPage.svelte";
  import type { Detail } from "../../lib/data";
  import type { ModelInfo } from "../../lib/models";
  import { countAt } from "../../lib/units";

  // An attention head, in the neuron's shape with one row of labels: what the lenses read of its QK and OV maps, then where
  // it fires and what it looks at there, how it handles images and sound, how often and how hard, and the neurons its own
  // firings were read through (a softmax head's Q and K neurons, the slots of a DeltaNet head's memory).
  let { detail, model }: { detail: Detail; model: ModelInfo } = $props();
  const head = $derived(detail.head!);
  const memory = $derived(countAt(model, "qk", detail.layer) > 0);
</script>

<UnitPage {detail} {model}>
  {#snippet weights()}<HeadColumns {detail} {model} />{/snippet}
  {#snippet firings(pole)}
    <HeadMedia {head} />
    <Contexts side={pole} site="head" />
    <RealText {detail} {pole} />
    {#if pole.wire?.links.through?.length}
      <Columns count={2} gutter={false} named>
        {#if memory}
          <Column title="Reads its memory through"><Group title="QK neurons" tip="Its channels' firings split over its key head's QK neurons, exactly: each one's mean share"><Links wire={pole.wire} relation="through" {model} /></Group></Column>
        {:else}
          <Column title="Looks with"><Group title="Q neurons" tip="Its channels' firings split over its own Q neurons: each one's mean share"><Links wire={pole.wire} relation="through" site="q" {model} /></Group></Column>
          <Column title="Finds by"><Group title="K neurons" tip="Its channels' firings split over its KV head's K neurons: each one's mean share"><Links wire={pole.wire} relation="through" site="k" {model} /></Group></Column>
        {/if}
      </Columns>
    {/if}
    <HeadFigures {detail} {model} />
  {/snippet}
</UnitPage>
