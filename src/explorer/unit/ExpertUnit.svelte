<script lang="ts">
  import type { ModelInfo } from "../../lib/models";
  import { Context } from "@stdlogits/ledger";
  import Basket from "./Basket.svelte";
  import BasketBar from "./BasketBar.svelte";
  import Faces from "./Faces.svelte";
  import Facts from "./Facts.svelte";
  import Group from "./Group.svelte";
  import Reads from "./Reads.svelte";
  import type { ExpertDetail } from "../../lib/data";
  import { reading } from "../../lib/reading.svelte";
  import { WEIGHTS_BASKET, headCopying, oftenFacts, oneOfEach, primaryTokens, tokenCell, type Fact } from "./evidence";

  // A sparse layer's expert, a unit as a head is: one row of what stands in for labels (where its output peaked, where
  // the router chooses it, what its mean map writes), then its evidence. Weights: its router row, read as a neuron's
  // input is (through the S-lens early, the R-lens after), and its neurons' maps added at their mean factors where it
  // is chosen, read as a head's OV map is. Firings: where its output was largest, how often the router chooses it, and
  // how much weight it gets there. Its neurons are the strip under the atlas.
  let { expert, model }: { expert: ExpertDetail; model: ModelInfo } = $props();

  const rows = $derived([{
    sign: "",
    name: "Reads",
    cells: [tokenCell(expert.peaks.map(([token]) => token)), tokenCell(primaryTokens(expert.reads, "router_")), tokenCell(primaryTokens(expert.reads, "ov_"))],
  }]);
  const reads = $derived(oneOfEach(expert.reads, reading.distinctive));
  const routed = $derived(reads.filter((read) => read.col.startsWith("router_")));
  const map = $derived(reads.filter((read) => read.col.startsWith("ov_")));
  const weight = $derived<Fact[]>([{ k: "Routing weight", v: expert.act.weight.toFixed(2), tip: "Its mean share of the layer's output where the router chooses it" }]);
  const FIRINGS = "What it does in real text";
  const MAP = "Its neurons' maps added at their mean strengths where it is chosen, read as a head's OV map is";
  const baskets = [
    { value: "weights", label: "Weights", hint: WEIGHTS_BASKET },
    { value: "firings", label: "Firings", hint: FIRINGS },
  ];
</script>

<div class="unit" data-link-scope>
  <Faces columns={["Fires on", "Chosen on", "Writes"]} {rows} {model} labelled={false} />
  <BasketBar {baskets} />

  <div class="stack">
    <Basket id="weights" title="Weights" tip={WEIGHTS_BASKET}>
      <div class="ev">
        <div class="col">
          <h3 class="col-head head">Chosen on</h3>
          {#if routed.length}<Group title="Where the router chooses it" tip="Read from the router's row for it"><Reads reads={routed} scope="the layer's experts" /></Group>{/if}
        </div>
        <div class="col">
          <h3 class="col-head head">Writes</h3>
          {#if map.length}<Group title="Its mean map" tip={MAP}><Reads reads={map} scope="the layer's experts" /></Group>{/if}
          <Group title="Copying" tip="How much its mean map copies what it reads"><Facts facts={headCopying(expert)} /></Group>
        </div>
      </div>
    </Basket>

    <Basket id="firings" title="Firings" tip={FIRINGS}>
      <div class="fires">
        {#each expert.contexts as context, i (i)}<Context {context} {i} />{:else}<p class="meta none">No firings recorded</p>{/each}
      </div>
      <div class="figures">
        <Group title="How often" tip="Share of tokens the router sends to it"><Facts facts={oftenFacts(expert.act, "the router sends to it")} /></Group>
        <Group title="How much" tip="What it is given where it is chosen"><Facts facts={weight} /></Group>
      </div>
    </Basket>
  </div>
</div>

<style>
  .unit { display: grid; gap: var(--space-item); min-width: 0; }
  .stack { display: grid; gap: var(--space-section); min-width: 0; }
  .fires { display: grid; gap: var(--space-item); min-width: 0; }
  .none { font-weight: 400; }
  .figures { display: flex; flex-wrap: wrap; align-items: start; gap: var(--space-item) var(--s7); min-width: 0; }
  .ev { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); column-gap: var(--space-item); row-gap: var(--space-section); min-width: 0; }
  .col { display: grid; gap: var(--space-item); align-content: start; min-width: 0; }
  .col-head { display: none; }
  @container unit (max-width: 600px) {
    .ev { grid-template-columns: minmax(0, 1fr); }
    .col-head { display: block; color: var(--ink); }
  }
</style>
