<script lang="ts">
  import NeuronMedia from "../media/NeuronMedia.svelte";
  import Contexts from "./Contexts.svelte";
  import Figures from "./Figures.svelte";
  import MlpColumns from "./MlpColumns.svelte";
  import RealText from "./RealText.svelte";
  import UnitPage from "./UnitPage.svelte";
  import type { Detail } from "../../lib/data";
  import type { ModelInfo } from "../../lib/models";

  // An MLP neuron: what its rows read and write, and where it fires.
  let { detail, model }: { detail: Detail; model: ModelInfo } = $props();
</script>

<UnitPage {detail} {model}>
  {#snippet weights(pole)}<MlpColumns {pole} sharedGate={detail.sharedGate} />{/snippet}
  {#snippet firings(pole)}
    <NeuronMedia {pole} model={model.id} />
    <Contexts side={pole} site="mlp" />
    <RealText {detail} {pole} />
    <Figures side={pole} site="mlp" />
  {/snippet}
</UnitPage>
