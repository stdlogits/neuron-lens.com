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
  // Its two signs are the faces table's rows, and its three columns its three rows of weights, as a gated head's are
  // (a9's call): under Fires on, what opens its gate (read at its own token); under Attends to, what its value carries
  // (read at the tokens its head looks at: where it looks is its head's choice, what it picks up there its own); under
  // Writes, what it pushes the model to say. Its head and the head's other channels are the strip under the atlas. Its
  // labels once it has them (attn_neurons/labels/: fires, attends and writes since their relabel), else its peak tokens
  // and its write's read stand in. A model labelled before the relabel has no attends label: the tokens its value looked
  // at most stand in for it (or its value read's), its own and never lent.
  let { detail, model }: { detail: AttnDetail; model: ModelInfo } = $props();
  const lens = useLens();
  let held: 0 | 1 = 0;
  const side = $derived.by<0 | 1>(() => {
    if (lens.attnDetail === detail) held = lens.side;
    return detail.poles.length === 1 ? 0 : held;
  });
  const pole = $derived(detail.poles[side] ?? detail.poles[0]);
  // A side the labeller left unlabelled (or a model without labels) shows its tokens instead.
  type AttnPole = AttnDetail["poles"][number];
  const named = (p: AttnPole) => !!(p.label?.fires || p.label?.attends || p.label?.writes);
  /** Its Attends to cell: its label where it has one, else the tokens its value looked at most, else its value read's. */
  const attends = (p: AttnPole) => p.label?.attends
    ? { label: p.label.attends, confidence: p.label.ac }
    : { ...tokenCell(p.sources?.length ? p.sources.map(([token]) => token) : primaryTokens(p.reads, "value_")), lent: false };

  const rows = $derived(detail.poles.map((p) => ({
    sign: p.pole > 0 ? "+" : "−",
    name: p.pole > 0 ? "Positive side" : "Negative side",
    tip: `${p.pole > 0 ? "Positive" : "Negative"} output`,
    cells: named(p)
      ? [{ label: p.label.fires, confidence: p.label.fc }, attends(p), { label: p.label.writes, confidence: p.label.wc }]
      : [tokenCell(p.peaks.map(([token]) => token)), attends(p), tokenCell(primaryTokens(p.reads, "write_"))],
  })));
  const reads = $derived(oneOfEach(pole.reads, reading.distinctive));
  const value = $derived(reads.filter((read) => read.col.startsWith("value_")));
  const gate = $derived(reads.filter((read) => read.col.startsWith("gate_")));
  const writes = $derived(reads.filter((read) => read.col.startsWith("write_")));
  const facts = $derived<Fact[]>([
    ...(pole.cos[0] === null ? [] : [{ k: "Toward its value", v: signed(pole.cos[0]), tip: "Cosine with its value read" }]),
    ...(pole.cos[1] === null ? [] : [{ k: "Toward its gate", v: signed(pole.cos[1]), tip: "Cosine with its gate read" }]),
    ...(pole.gateShared == null ? [] : [{ k: "Gate its head's", v: `${Math.round(pole.gateShared * 100)}%`, tip: "Shared with its head's channels" }]),
  ]);
  const panel = $props.id();
  const FIRINGS = "In real text";
  const STREAM = "Where it fires";
  const baskets = $derived([
    { value: "weights", label: "Weights", hint: WEIGHTS_BASKET },
    ...(pole.stream ? [{ value: "stream", label: "Stream", hint: STREAM }] : []),
    { value: "firings", label: "Firings", hint: FIRINGS },
  ]);
</script>

<div class="unit" data-link-scope>
  <Faces columns={["Fires on", "Attends to", "Writes"]} {rows} bind:selected={() => side, (next) => lens.setSide(next as 0 | 1)} {model} labelled={detail.poles.some(named)} {panel} />
  <BasketBar {baskets} />

  <div class="side" id={panel} role="tabpanel" aria-label={rows[side].name}>
    <Swap key={side}>
      <div class="stack">
        <Basket id="weights" title="Weights" tip={WEIGHTS_BASKET}>
          <div class="ev">
            <span aria-hidden="true"></span>
            <div class="col">
              <h3 class="col-head head">Fires on</h3>
              {#if gate.length}<Group title="Its gate opens on" tip="Its gate row, less its head's"><Reads reads={gate} /></Group>{/if}
            </div>
            <div class="col">
              <h3 class="col-head head">Attends to</h3>
              {#if value.length}<Group title="Its value carries" tip="Its value row"><Reads reads={value} /></Group>{/if}
            </div>
            <div class="col">
              <h3 class="col-head head">Writes</h3>
              {#if writes.length}<Group title="From its weights" tip={WEIGHTS}><Reads reads={writes} /></Group>{/if}
              {#if facts.length}<Group title="Against what it reads" tip="Write against value and gate"><Facts {facts} /></Group>{/if}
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
            {#if pole.sources?.length}<ContextKeys hit="It fired" src="Its value's source" />{/if}
            {#each pole.contexts as context, i (i)}<Context {context} {i} />{:else}<p class="meta none">No firings recorded</p>{/each}
          </div>
          <RealTextGrid rows={pole.sources?.length ? 3 : 2}><RealText {pole} /></RealTextGrid>
          <div class="figures">
            <Group title="How often" tip="Share of tokens"><Facts facts={oftenFacts(pole.act)} /></Group>
            <Group title="How hard" tip="Output size"><Facts facts={neuronStrength(pole)} /></Group>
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
  .ev { display: grid; grid-template-columns: 32px repeat(3, minmax(0, 1fr)); column-gap: var(--space-item); row-gap: var(--space-section); min-width: 0; }
  .col { display: grid; gap: var(--space-item); align-content: start; min-width: 0; }
  .col-head { display: none; }
  @container unit (max-width: 600px) {
    .ev { grid-template-columns: minmax(0, 1fr); }
    .ev > span { display: none; }
    .col-head { display: block; color: var(--ink); }
  }
</style>
