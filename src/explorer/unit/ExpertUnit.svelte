<script lang="ts">
  import type { ModelInfo } from "../../lib/models";
  import { Context, formatValue, stem } from "@stdlogits/ledger";
  import Basket from "./Basket.svelte";
  import BasketBar from "./BasketBar.svelte";
  import ExpertStream from "./ExpertStream.svelte";
  import Faces from "./Faces.svelte";
  import Facts from "./Facts.svelte";
  import Group from "./Group.svelte";
  import Reads from "./Reads.svelte";
  import RealTextGrid from "./RealTextGrid.svelte";
  import { percent, type ExpertDetail } from "../../lib/data";
  import { reading } from "../../lib/reading.svelte";
  import { WEIGHTS_BASKET, expertAgreement, headCopying, oftenFacts, oneOfEach, primaryTokens, tokenCell, type Fact } from "./evidence";

  // A sparse layer's expert, a unit as a head is: its labels (what it fires on, what the router chooses it for, what it
  // writes; unlabelled, its peak tokens and its two primary weight reads stand in), then its evidence. Weights: its
  // router row's margin over the experts' mean, read as a neuron's input is (through the S-lens early, the R-lens
  // after), and its neurons' maps added at their mean factors where it is chosen, read as a head's OV map is. Stream:
  // what enters its MLP where it fires, and what it and its MLP write there. Firings: where its output is largest,
  // where the router weighs it most, how often it fires and is chosen, and how much it writes. Its neurons are the
  // strip under the atlas.
  let { expert, model }: { expert: ExpertDetail; model: ModelInfo } = $props();

  const labelled = $derived(!!(expert.label.fires || expert.label.routed || expert.label.writes));
  const rows = $derived([{
    sign: "",
    name: labelled ? "Labels" : "Reads",
    cells: labelled
      ? [{ label: expert.label.fires, confidence: expert.label.fc }, { label: expert.label.routed, confidence: expert.label.rc }, { label: expert.label.writes, confidence: expert.label.wc }]
      : [tokenCell(expert.peaks.map(([token]) => token)), tokenCell(primaryTokens(expert.reads, "router_")), tokenCell(primaryTokens(expert.reads, "ov_"))],
  }]);
  const reads = $derived(oneOfEach(expert.reads, reading.distinctive));
  const routed = $derived(reads.filter((read) => read.col.startsWith("router_")));
  const map = $derived(reads.filter((read) => read.col.startsWith("ov_")));
  const agree = $derived(expertAgreement(expert));
  const lit = (token: string) => (agree.has(stem(token)) ? 1 : 0);
  const measured = (list: [string, number][] | undefined) => (list ?? []).map(([token, value]) => ({ token, value, flags: lit(token) }));
  const counted = (list: [string, number][]) => list.map(([token, times]) => ({ token, times, flags: lit(token) }));
  const size = (value: number | null) => (value === null ? "—" : formatValue(value));
  const much = $derived<Fact[]>([
    { k: "Typical output", v: size(expert.act.top), tip: "Typical size of its output at its top firings, its routing weight included" },
    { k: "Top", v: size(expert.act.max), tip: "The largest output seen" },
    { k: "Routing weight", v: expert.act.weight.toFixed(2), tip: "Its mean weight among the experts chosen, where the router chooses it" },
  ]);
  const FIRINGS = "What it does in real text";
  const STREAM = "The stream where it fires: entering its MLP, and what it and its MLP write";
  const MAP = "Its neurons' maps added at their mean strengths where it is chosen, read as a head's OV map is";
  const ROUTER = "Read from the router's row for it, less the experts' mean row: the margin that sets the routing";
  const hasStream = $derived((expert.stream?.length ?? 0) > 0);
  const baskets = $derived([
    { value: "weights", label: "Weights", hint: WEIGHTS_BASKET },
    ...(hasStream ? [{ value: "stream", label: "Stream", hint: STREAM }] : []),
    { value: "firings", label: "Firings", hint: FIRINGS },
  ]);
</script>

<div class="unit" data-link-scope>
  <Faces columns={["Fires on", "Chosen on", "Writes"]} {rows} {model} {labelled} note={expert.label.note} />
  <BasketBar {baskets} />

  <div class="stack">
    <Basket id="weights" title="Weights" tip={WEIGHTS_BASKET}>
      <div class="ev">
        <div class="col">
          <h3 class="col-head head">Chosen on</h3>
          {#if routed.length}<Group title="Where the router chooses it" tip={ROUTER}><Reads reads={routed} {agree} scope="the layer's experts" /></Group>{/if}
        </div>
        <div class="col">
          <h3 class="col-head head">Writes</h3>
          {#if map.length}<Group title="Its mean map" tip={MAP}><Reads reads={map} {agree} scope="the layer's experts" /></Group>{/if}
          <Group title="Copying" tip="How much its mean map copies what it reads"><Facts facts={headCopying(expert)} /></Group>
        </div>
      </div>
    </Basket>

    {#if hasStream}
      <Basket id="stream" title="Stream" tip={STREAM}>
        <ExpertStream reads={expert.stream ?? []} {agree} firings={expert.firings} />
      </Basket>
    {/if}

    <Basket id="firings" title="Firings" tip={FIRINGS}>
      <div class="fires">
        {#each expert.contexts as context, i (i)}<Context {context} {i} />{:else}<p class="meta none">No firings recorded</p>{/each}
      </div>
      <RealTextGrid>
        <Group title="In real text" tip="Tokens where its output is largest" items={measured(expert.drivers)} empty="None measured" />
        {#if expert.peaks.length}
          <Group title="Peaks on" tip="Where its top firings land" items={counted(expert.peaks)}
            share={{ value: expert.modes[0], label: `${percent(expert.modes[0])} of its top firings on one token` }} />
        {/if}
        <Group title="Routed on" tip="Tokens where the router weighs it most" items={measured(expert.routes)} empty="None measured" />
        {#if expert.next.length}
          <Group title="Comes next" tip="What comes right after its top firings" items={counted(expert.next)}
            share={{ value: expert.modes[1], label: `${percent(expert.modes[1])} of its top firings before one token` }} />
        {/if}
      </RealTextGrid>
      <div class="figures">
        <Group title="How often it fires" tip="Share of tokens where its output passes a quarter of its typical top output"><Facts facts={oftenFacts(expert.act, "where it fires")} /></Group>
        <Group title="How often it is chosen" tip="Share of tokens the router sends to it"><Facts facts={oftenFacts({ rate: expert.act.routed, slices: expert.act.routedSlices }, "the router sends to it")} /></Group>
        <Group title="How much" tip="How large its output gets, and its weight where it is chosen"><Facts facts={much} /></Group>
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
