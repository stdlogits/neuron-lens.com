<script lang="ts">
  import Column from "./Column.svelte";
  import Columns from "./Columns.svelte";
  import Contexts from "./Contexts.svelte";
  import Facts from "./Facts.svelte";
  import Figures from "./Figures.svelte";
  import Group from "./Group.svelte";
  import Links from "./Links.svelte";
  import Reads from "./Reads.svelte";
  import RealText from "./RealText.svelte";
  import UnitPage from "./UnitPage.svelte";
  import type { Detail } from "../../lib/data";
  import type { ModelInfo } from "../../lib/models";
  import { reading } from "../../lib/reading.svelte";
  import { WEIGHTS, directionFacts, oneOfEach, readsFrom } from "./evidence";

  // A K or a Q neuron: one side of what softmax attention matches. A Q neuron is a direction of a head's queries, what a
  // position looks for; a K neuron one of a KV head's keys, what a position can be found by. Neither is a channel of the
  // model's own (attention mixes them freely), so both are directions fitted to its activations. Each fires where its own
  // token drives it and means something only against the other kind: its second face is what that position found, or was
  // found from, and beside its reads stand the neurons it matches, by weight and then in real text. It writes only
  // through what its matches bring, which the stream reads.
  let { detail, model }: { detail: Detail; model: ModelInfo } = $props();
  const key = $derived(detail.site === "k"), second = $derived(key ? "Found by" : "Looks for"), other = $derived(key ? "Q" : "K");
</script>

<UnitPage {detail} {model}>
  {#snippet weights(pole)}
    <Columns count={2} named>
      <Column title="Fires on">
        <Group title="From its weights" tip={WEIGHTS}><Reads reads={oneOfEach(pole.reads, reading.distinctive)} /></Group>
        <Group title="Its direction" tip={`Fitted to its head's ${key ? "keys" : "queries"}, which have no channels of their own`}><Facts facts={directionFacts(detail, pole)} /></Group>
      </Column>
      <Column title={second}>
        <Group title={`${other} neurons it matches`} tip={`The ${other} neurons that raise its attention most, from the weights`}><Links wire={pole.wire} relation="pairs" {model} /></Group>
      </Column>
    </Columns>
  {/snippet}
  {#snippet firings(pole)}
    <Contexts side={pole} site={detail.site} />
    <Columns count={2} gutter={false} named>
      <Column title="Fires on"><RealText {detail} {pole} only="left" /></Column>
      <Column title={second}>
        <RealText {detail} {pole} only="right" />
        <Group title={`${other} neurons it met`} tip={`The ${other} neurons its top firings matched most, and their share`}><Links wire={pole.wire} relation="matches" {model} /></Group>
      </Column>
    </Columns>
    <Figures side={pole} site={detail.site} />
  {/snippet}
</UnitPage>
