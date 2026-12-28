<script lang="ts">
  import Column from "./Column.svelte";
  import Columns from "./Columns.svelte";
  import Facts from "./Facts.svelte";
  import Group from "./Group.svelte";
  import Reads from "./Reads.svelte";
  import type { LensRead, Pole } from "../../lib/data";
  import { reading } from "../../lib/reading.svelte";
  import { ORTH, WEIGHTS, oneOfEach, readsFrom, weightFacts } from "./evidence";
  import type { Snippet } from "svelte";

  // An MLP neuron side's weights under its two columns: under Fires on every read of what it reads, under Writes every
  // read of what it writes and of what it adds beyond that. The About page draws it with its columns named and what the
  // side fires on in real text under the first (`children`), without the figures.
  let { pole, sharedGate, about = false, children }: { pole: Pole; sharedGate?: LensRead[]; about?: boolean; children?: Snippet } = $props();

  const of = (...starts: string[]) => oneOfEach(readsFrom(pole.reads, ...starts), reading.distinctive);
  const outputs = $derived(of("write_").filter((read) => !read.col.startsWith("write_orth_")));
  const orth = $derived(of("write_orth_"));
  const shared = $derived(oneOfEach(sharedGate ?? [], reading.distinctive));
  const facts = $derived(weightFacts(pole));
</script>

<Columns count={2} named={about} gutter={!about}>
  <Column title="Fires on" level={about ? 3 : 4}>
    <Group title="From its weights" tip={WEIGHTS}><Reads reads={of("read_")} /></Group>
    {#if !about && shared.length}<Group title="Shared expert gate" tip="Its gate"><Reads reads={shared} scope="all layers" /></Group>{/if}
    {@render children?.()}
    {#if !about && facts.length}<Group title="Against what it reads" tip="Write against read"><Facts {facts} /></Group>{/if}
  </Column>
  <Column title="Writes" level={about ? 3 : 4}>
    <Group title="From its weights" tip={WEIGHTS}><Reads reads={outputs} /></Group>
    {#if !about && orth.length}<Group title="Beyond what it reads" tip={ORTH}><Reads reads={orth} /></Group>{/if}
  </Column>
</Columns>
