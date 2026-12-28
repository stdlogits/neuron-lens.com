<script lang="ts">
  import { formatValue } from "@stdlogits/logprob";
  import Column from "./Column.svelte";
  import Columns from "./Columns.svelte";
  import Contexts from "./Contexts.svelte";
  import Facts from "./Facts.svelte";
  import Figures from "./Figures.svelte";
  import Group from "./Group.svelte";
  import Reads from "./Reads.svelte";
  import RealText from "./RealText.svelte";
  import UnitPage from "./UnitPage.svelte";
  import { percent, type Detail, type LensRead, type Side } from "../../lib/data";
  import type { ModelInfo } from "../../lib/models";
  import { reading } from "../../lib/reading.svelte";
  import { agreeing, oneOfEach, signed, type Fact } from "./evidence";

  // A QK neuron (findings §34): one channel of a Gated DeltaNet's key head, a slot of its memory. Its key writes the
  // slot and its query reads it, so each sign has two sides. Its faces read as an OV neuron's and a gated head's do (a9's
  // call): Fires on, its query (read at its own token, as a gate is); Attends to, its key (what the read picks up from the
  // positions before, as a value is); Writes, what reading the slot writes. Its baskets stand in the same order. A query's
  // top firings mark the position that wrote most of what it read, how far back and its exact share; a key that reads a
  // token or two back (its convolution) shows the token it holds.
  let { detail, model }: { detail: Detail; model: ModelInfo } = $props();
  const QUERY = "Its query: where the slot is read";
  const KEY = "Its key: where the slot is written";
  const shown = (reads: LensRead[]) => oneOfEach(reads, reading.distinctive);
  const at = (lag: number) => (lag === 0 ? "its own token" : `${lag} back`);
  const more = (side: Side, key: boolean): Fact[] => [
    ...(side.tap == null ? [] : [{ k: "Its tap", v: percent(side.tap), tip: `Share of its convolution at ${at(side.lag ?? 0)}` }]),
    ...(side.gate == null ? [] : [key
      ? { k: "Write strength", v: formatValue(side.gate), tip: "Its head's β at its top firings" }
      : { k: "Its asking", v: formatValue(side.gate), tip: "Its query's own size at its top firings" }]),
  ];
</script>

<UnitPage {detail} {model}>
  {#snippet weights(pole)}
    <Columns count={2} named>
      <Column title="Fires on" tip={QUERY}>
        <Group title="From its weights" tip="Its query row, its convolution's taps summed"><Reads reads={shown(pole.reads)} agree={agreeing(pole)} /></Group>
        {#if pole.cos?.key != null}<Group title="Against its key" tip="From their rows"><Facts facts={[{ k: "Toward its key", v: signed(pole.cos.key), tip: "Cosine of its query row with its key row" }]} /></Group>{/if}
      </Column>
      <Column title="Attends to" tip={KEY}>
        <Group title="From its weights" tip="Its key row, its convolution's taps summed"><Reads reads={shown(pole.key!.reads)} agree={agreeing(pole.key!)} /></Group>
      </Column>
    </Columns>
  {/snippet}
  {#snippet firings(pole)}
    <Columns count={2} named>
      {#each [[pole, false], [pole.key!, true]] as const as [side, key] (key)}
        <Column title={key ? "Attends to" : "Fires on"} tip={key ? KEY : QUERY}>
          <Contexts {side} site="qk" {key} />
          <RealText {detail} {pole} {side} only="all" />
          <Figures {side} site="qk" hard={key ? "Its write" : "Its read"} more={more(side, key)} />
        </Column>
      {/each}
    </Columns>
  {/snippet}
</UnitPage>
