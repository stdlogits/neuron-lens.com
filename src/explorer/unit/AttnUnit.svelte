<script lang="ts">
  import type { ModelInfo } from "../../lib/models";
  import { Context, Swap } from "@stdlogits/ledger";
  import Basket from "./Basket.svelte";
  import ContextKeys from "./ContextKeys.svelte";
  import BasketBar from "./BasketBar.svelte";
  import Faces from "./Faces.svelte";
  import Facts from "./Facts.svelte";
  import Group from "./Group.svelte";
  import Reads from "./Reads.svelte";
  import RealText from "./RealText.svelte";
  import RealTextGrid from "./RealTextGrid.svelte";
  import Stream from "./Stream.svelte";
  import { useLens } from "../lens.svelte";
  import type { AttnDetail } from "../../lib/data";
  import { reading } from "../../lib/reading.svelte";
  import { WEIGHTS, WEIGHTS_BASKET, neuronStrength, oftenFacts, oneOfEach, primaryTokens, signed, tokenCell, type Fact } from "./evidence";

  // An attention neuron (findings §31): one output channel of a gated head, its gate applied, read as a neuron is.
  // Its two signs are the faces table's rows; under Fires on, what its value carries from where its head looks and
  // what opens its own gate; under Writes, what it pushes the model to say. Its head and the head's other channels are
  // the strip under the atlas. Its labels once it has them (attn_neurons/labels/), else its peak tokens and its write's
  // read stand in.
  let { detail, model }: { detail: AttnDetail; model: ModelInfo } = $props();
  const lens = useLens();
  let held: 0 | 1 = 0;
  const side = $derived.by<0 | 1>(() => {
    if (lens.attnDetail === detail) held = lens.side;
    return detail.poles.length === 1 ? 0 : held;
  });
  const pole = $derived(detail.poles[side] ?? detail.poles[0]);
  // A side the labeller left unlabelled (or a model without labels) shows its tokens instead.
  const named = (p: AttnDetail["poles"][number]) => !!(p.label?.fires || p.label?.writes);

  const rows = $derived(detail.poles.map((p) => ({
    sign: p.pole > 0 ? "+" : "−",
    name: p.pole > 0 ? "Positive side" : "Negative side",
    tip: `Where its output is ${p.pole > 0 ? "positive" : "negative"}`,
    cells: named(p)
      ? [{ label: p.label.fires, confidence: p.label.fc }, { label: p.label.writes, confidence: p.label.wc }]
      : [tokenCell(p.peaks.map(([token]) => token)), tokenCell(primaryTokens(p.reads, "write_"))],
  })));
  const reads = $derived(oneOfEach(pole.reads, reading.distinctive));
  const value = $derived(reads.filter((read) => read.col.startsWith("value_")));
  const gate = $derived(reads.filter((read) => read.col.startsWith("gate_")));
  const writes = $derived(reads.filter((read) => read.col.startsWith("write_")));
  const facts = $derived<Fact[]>([
    ...(pole.cos[0] === null ? [] : [{ k: "Toward its value", v: signed(pole.cos[0]), tip: "Cosine of its write with its value read" }]),
    ...(pole.cos[1] === null ? [] : [{ k: "Toward its gate", v: signed(pole.cos[1]), tip: "Cosine of its write with its gate read" }]),
    ...(pole.gateShared == null ? [] : [{ k: "Gate its head's", v: `${Math.round(pole.gateShared * 100)}%`, tip: "How much of its gate row is the direction its head's channels share" }]),
  ]);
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

  <div class="side" id={panel} role="tabpanel" aria-label={rows[side].name}>
    <Swap key={side}>
      <div class="stack">
        <Basket id="weights" title="Weights" tip={WEIGHTS_BASKET}>
          <div class="ev">
            <span aria-hidden="true"></span>
            <div class="col">
              <h3 class="col-head head">Fires on</h3>
              {#if value.length}<Group title="Its value carries" tip="Read from its value row: what it carries from where its head looks"><Reads reads={value} /></Group>{/if}
              {#if gate.length}<Group title="Its gate opens on" tip="Read from its own gate row, with its head's shared direction taken out"><Reads reads={gate} /></Group>{/if}
              {#if facts.length}<Group title="Against what it reads" tip="How its write lines up with its value and gate"><Facts {facts} /></Group>{/if}
            </div>
            <div class="col">
              <h3 class="col-head head">Writes</h3>
              {#if writes.length}<Group title="From its weights" tip={WEIGHTS}><Reads reads={writes} /></Group>{/if}
            </div>
          </div>
        </Basket>

        {#if pole.stream}
          <Basket id="stream" title="Stream" tip={STREAM}>
            <Stream {pole} reads={pole.stream} into="its attention layer" />
          </Basket>
        {/if}

        <Basket id="firings" title="Firings" tip={FIRINGS}>
          <div class="fires">
            {#if pole.sources?.length}<ContextKeys hit="Where it fired" src="Where its value came from most" />{/if}
            {#each pole.contexts as context, i (i)}<Context {context} {i} />{:else}<p class="meta none">No firings recorded</p>{/each}
          </div>
          <RealTextGrid rows={pole.sources?.length ? 3 : 2}><RealText {pole} /></RealTextGrid>
          <div class="figures">
            <Group title="How often" tip="Share of tokens it fires on"><Facts facts={oftenFacts(pole.act, "it fires on")} /></Group>
            <Group title="How hard" tip="How large its output gets"><Facts facts={neuronStrength(pole)} /></Group>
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
  .ev { display: grid; grid-template-columns: 32px repeat(2, minmax(0, 1fr)); column-gap: var(--space-item); row-gap: var(--space-section); min-width: 0; }
  .col { display: grid; gap: var(--space-item); align-content: start; min-width: 0; }
  .col-head { display: none; }
  @container unit (max-width: 600px) {
    .ev { grid-template-columns: minmax(0, 1fr); }
    .ev > span { display: none; }
    .col-head { display: block; color: var(--ink); }
  }
</style>
