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
  import { agreeing, headCopying, oftenFacts, oneOfEach, readsFrom } from "./evidence";

  // A sparse layer's expert, a unit as a head is. Weights: its router row's margin over the experts' mean, read as a
  // neuron's input is (through the S-lens early, the R-lens after), and its neurons' maps added at their mean factors where
  // it is chosen, read as a head's OV map is. Firings: where its output is largest, where the router weighs it most, how
  // often it fires and is chosen, and how much it writes. Its neurons are the strip under the atlas.
  let { detail, model }: { detail: Detail; model: ModelInfo } = $props();
  const expert = $derived(detail.expert!);
  const MAP = "Its MLP neurons' maps added at their mean strengths where it is chosen, read as a head's OV map is";
  const ROUTER = "Read from the router's row for it, less the experts' mean row: the margin that sets the routing";
</script>

<UnitPage {detail} {model}>
  {#snippet weights(pole)}
    {@const of = (start: string) => oneOfEach(readsFrom(pole.reads, start), reading.distinctive)}
    {@const agree = agreeing(pole, expert.routes)}
    <Columns count={2} named>
      <Column title="Chosen on"><Group title="Where the router chooses it" tip={ROUTER}><Reads reads={of("router_")} {agree} scope="the layer's experts" /></Group></Column>
      <Column title="Writes">
        <Group title="Its mean map" tip={MAP}><Reads reads={of("ov_")} {agree} scope="the layer's experts" /></Group>
        <Group title="Copying" tip="From its mean map"><Facts facts={headCopying(expert)} /></Group>
      </Column>
    </Columns>
  {/snippet}
  {#snippet firings(pole)}
    <Contexts side={pole} site="expert" />
    <RealText {detail} {pole} />
    <Figures side={pole} site="expert" often="Output past a quarter of its peak" more={[{ k: "Routing weight", v: expert.weight.toFixed(2), tip: "Mean, where chosen" }]}>
      <Group title="How often it is chosen" tip="Routed share"><Facts facts={oftenFacts({ rate: expert.routed, slices: expert.routedSlices })} /></Group>
    </Figures>
  {/snippet}
</UnitPage>
