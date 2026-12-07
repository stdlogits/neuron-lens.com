<script lang="ts">
  import type { ModelInfo } from "../../lib/models";
  import { Context, Swap } from "@stdlogits/ledger";
  import NeuronMedia from "../media/NeuronMedia.svelte";
  import Basket from "./Basket.svelte";
  import BasketBar from "./BasketBar.svelte";
  import Faces from "./Faces.svelte";
  import Facts from "./Facts.svelte";
  import Group from "./Group.svelte";
  import NeuronColumns from "./NeuronColumns.svelte";
  import RealText from "./RealText.svelte";
  import RealTextGrid from "./RealTextGrid.svelte";
  import Stream from "./Stream.svelte";
  import { useLens } from "../lens.svelte";
  import type { NeuronDetail } from "../../lib/data";
  import { WEIGHTS_BASKET, neuronStrength, oftenFacts, primaryTokens, tokenCell } from "./evidence";

  // A neuron: its two sides as the rows of the faces table, then the chosen side's evidence in three
  // baskets. Weights: what the lenses read of its wiring. Stream: what the residual holds where it
  // fires. Firings: where and how it fires. The side is the lens's, so the graph beside it follows;
  // while the next unit loads and this one is still on screen, it keeps the side it has.
  // `model` is the one the unit was read from, which stays on screen while another model's unit loads.
  let { detail, model, layer, labelled }: { detail: NeuronDetail; model: ModelInfo; layer: number; labelled: boolean } = $props();
  const lens = useLens();
  let held: 0 | 1 = 0;
  const side = $derived.by<0 | 1>(() => {
    if (lens.neuronDetail === detail) held = lens.side;
    return detail.poles.length === 1 ? 0 : held;
  });
  const pole = $derived(detail.poles[side] ?? detail.poles[0]);
  // The labeller may leave a side unlabelled: its tokens stand in, as an unlabelled model's do.
  const named = (p: NeuronDetail["poles"][number]) => labelled && !!(p.label.fires || p.label.writes);

  const rows = $derived(detail.poles.map((p) => ({
    sign: detail.poles.length > 1 ? (p.pole > 0 ? "+" : "−") : "",
    name: detail.poles.length > 1 ? (p.pole > 0 ? "Positive side" : "Negative side") : "Neuron",
    tip: detail.poles.length > 1 ? `Where its activation is ${p.pole > 0 ? "positive" : "negative"}` : undefined,
    // Unlabelled, its peak tokens and its write's primary read stand in.
    cells: named(p)
      ? [{ label: p.label.fires, confidence: p.label.fc }, { label: p.label.writes, confidence: p.label.wc }]
      : [tokenCell(p.peaks.map(([token]) => token)), tokenCell(primaryTokens(p.reads, "write_"))],
  })));
  const panel = $props.id();
  const FIRINGS = "What it does in real text";
  const STREAM = "The stream where it fires, before and after its layer";
  const baskets = $derived([
    { value: "weights", label: "Weights", hint: WEIGHTS_BASKET },
    ...(pole.stream ? [{ value: "stream", label: "Stream", hint: STREAM }] : []),
    { value: "firings", label: "Firings", hint: FIRINGS },
  ]);
</script>

<div class="unit" data-link-scope>
  <Faces columns={["Fires on", "Writes"]} {rows} bind:selected={() => side, (next) => lens.setSide(next as 0 | 1)} {model} labelled={detail.poles.some(named)} {panel} />
  <BasketBar {baskets} />

  <div class="side" id={panel} role={rows.length > 1 ? "tabpanel" : undefined} aria-label={rows.length > 1 ? rows[side].name : undefined}>
    <Swap key={side}>
      <div class="stack">
        <Basket id="weights" title="Weights" tip={WEIGHTS_BASKET}>
          <NeuronColumns {pole} sharedGate={detail.sharedGate} measured={false} />
        </Basket>

        {#if pole.stream}
          <Basket id="stream" title="Stream" tip={STREAM}>
            <Stream {pole} reads={pole.stream} />
          </Basket>
        {/if}

        <Basket id="firings" title="Firings" tip={FIRINGS}>
          <NeuronMedia {pole} model={model.id} />
          <div class="fires">
            {#each pole.contexts as context, i (i)}<Context {context} {i} />{:else}<p class="meta none">No firings recorded</p>{/each}
          </div>
          <RealTextGrid><RealText {pole} /></RealTextGrid>
          <div class="figures">
            <Group title="How often" tip="Share of tokens it fires on"><Facts facts={oftenFacts(pole.act, "it fires on")} /></Group>
            <Group title="How hard" tip="How large its activation gets"><Facts facts={neuronStrength(pole)} /></Group>
          </div>
        </Basket>
      </div>
    </Swap>
  </div>
</div>

<style>
  .unit { display: grid; gap: var(--space-item); min-width: 0; }
  .stack { display: grid; gap: var(--space-section); min-width: 0; }
  .fires { display: grid; gap: var(--space-item); min-width: 0; }
  .none { font-weight: 400; }
  .figures { display: flex; flex-wrap: wrap; align-items: start; gap: var(--space-item) var(--s7); min-width: 0; }
</style>
