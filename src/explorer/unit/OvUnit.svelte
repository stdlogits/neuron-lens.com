<script lang="ts">
  import Column from "./Column.svelte";
  import Columns from "./Columns.svelte";
  import Contexts from "./Contexts.svelte";
  import Facts from "./Facts.svelte";
  import Figures from "./Figures.svelte";
  import Group from "./Group.svelte";
  import Reads from "./Reads.svelte";
  import RealText from "./RealText.svelte";
  import UnitPage from "./UnitPage.svelte";
  import type { Detail } from "../../lib/data";
  import type { ModelInfo } from "../../lib/models";
  import { reading } from "../../lib/reading.svelte";
  import { WEIGHTS, carryFacts, directionFacts, oneOfEach, readsFrom } from "./evidence";

  // An OV neuron (findings §31): one channel of what a head carries. In a gated head it is an output channel with a gate of
  // its own, and its weights are three rows under the three faces (a9's call): under Fires on what opens its gate (read at
  // its own token), under Attends to what its value carries (read at the tokens its head looks at), under Writes what it
  // pushes the model to say. An ungated head has no channels of its own: its OV neurons are directions fitted to what it
  // carries, with a value and a write and no gate, so their weights say nothing of where they fire. Where a head looks is
  // its head's choice; the head and its other channels are the strip under the atlas.
  let { detail, model }: { detail: Detail; model: ModelInfo } = $props();
  const gated = $derived(!detail.fit);
</script>

<UnitPage {detail} {model}>
  {#snippet weights(pole)}
    {@const of = (start: string) => oneOfEach(readsFrom(pole.reads, start), reading.distinctive)}
    {@const facts = carryFacts(pole)}
    <Columns count={gated ? 3 : 2} named={!gated}>
      {#if gated}<Column title="Fires on"><Group title="Its gate opens on" tip="Its gate row, less its head's"><Reads reads={of("gate_")} /></Group></Column>{/if}
      <Column title="Attends to">
        <Group title="Its value carries" tip={gated ? "Its value row" : "Its direction, read through its head's values"}><Reads reads={of("value_")} /></Group>
        {#if !gated}<Group title="Its direction" tip="Fitted to what its head carries, which has no channels of its own"><Facts facts={directionFacts(detail, pole)} /></Group>{/if}
      </Column>
      <Column title="Writes">
        <Group title="From its weights" tip={WEIGHTS}><Reads reads={of("write_")} /></Group>
        {#if facts.length}<Group title="Against what it reads" tip={gated ? "Write against value and gate" : "Write against value"}><Facts {facts} /></Group>{/if}
      </Column>
    </Columns>
  {/snippet}
  {#snippet firings(pole)}
    <Contexts side={pole} site="ov" />
    <RealText {detail} {pole} />
    <Figures side={pole} site="ov" />
  {/snippet}
</UnitPage>
