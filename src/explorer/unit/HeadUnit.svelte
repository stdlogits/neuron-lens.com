<script lang="ts">
  import type { ModelInfo } from "../../lib/models";
  import { Context, stem } from "@stdlogits/ledger";
  import HeadMedia from "../media/HeadMedia.svelte";
  import Basket from "./Basket.svelte";
  import BasketBar from "./BasketBar.svelte";
  import Channels from "./Channels.svelte";
  import Faces from "./Faces.svelte";
  import Group from "./Group.svelte";
  import HeadColumns from "./HeadColumns.svelte";
  import HeadFigures from "./HeadFigures.svelte";
  import HeadRealText from "./HeadRealText.svelte";
  import HeadStream from "./HeadStream.svelte";
  import RealTextGrid from "./RealTextGrid.svelte";
  import type { HeadDetail } from "../../lib/data";
  import { WEIGHTS_BASKET, headAgreement, primaryTokens, tokenCell } from "./evidence";

  // An attention head, in the neuron's shape: one row of labels (what it fires on, what it attends
  // to, what it writes), then its evidence in the same three baskets. Weights: what the lenses read
  // of its QK and OV maps. Stream: what its output says where it fires. Firings: where it fires and
  // what it looks at there, how it handles images and sound, how often and how hard.
  let { head, model, labelled, groupSize, layer }: { head: HeadDetail; model: ModelInfo; labelled: boolean; groupSize: number; layer?: number } = $props();

  const rows = $derived([{
    sign: "",
    name: "Labels",
    // Unlabelled, its peak query tokens, the keys it attends to most and its OV map's primary read stand in.
    cells: labelled
      ? [{ label: head.label.fires, confidence: head.label.fc }, { label: head.label.attends, confidence: head.label.ac }, { label: head.label.writes, confidence: head.label.wc }]
      : [tokenCell(head.peaks.map(([token]) => token)), tokenCell(head.keys.map(([token]) => token)), tokenCell(primaryTokens(head.reads, "ov_"))],
  }]);
  const agree = $derived(headAgreement(head));
  const written = $derived(head.outRz.map(([token, count]) => ({ token, count, flags: agree.has(stem(token)) ? 1 : 0 })));

  const FIRINGS = "What it does in real text";
  const STREAM = "The stream where it fires, before, where it looks, and after its attention layer";
  const hasStream = $derived(written.length > 0 || (head.stream?.length ?? 0) > 0);
  const baskets = $derived([
    { value: "weights", label: "Weights", hint: WEIGHTS_BASKET },
    ...(hasStream ? [{ value: "stream", label: "Stream", hint: STREAM }] : []),
    { value: "firings", label: "Firings", hint: FIRINGS },
  ]);
</script>

<div class="unit" data-link-scope>
  <Faces columns={["Fires on", "Attends to", "Writes"]} {rows} {model} {labelled} note={head.label.note} />
  {#if model.attn && layer !== undefined}<Channels {model} {layer} head={head.h} />{/if}
  <BasketBar {baskets} />

  <div class="stack">
    <Basket id="weights" title="Weights" tip={WEIGHTS_BASKET}>
      <HeadColumns {head} {groupSize} measured={false} />
    </Basket>

    {#if hasStream}
      <Basket id="stream" title="Stream" tip={STREAM}>
        {#if head.stream?.length}
          <HeadStream reads={head.stream} {written} {agree} firings={head.firings} />
        {:else}
          <Group title="Pushes the model to say" tip="What its output pushes the model to say" items={written} />
        {/if}
      </Basket>
    {/if}

    <Basket id="firings" title="Firings" tip={FIRINGS}>
      <HeadMedia {head} />
      <div class="fires">
        <div class="keys">
          <span class="meta key hit" data-tip="Where its output peaked">fired here</span>
          <span class="meta key src" data-tip="What it looked at most from there">looked at</span>
        </div>
        {#each head.contexts as context, i (i)}<Context {context} {i} />{:else}<p class="meta none">No firings recorded</p>{/each}
      </div>
      <RealTextGrid><HeadRealText {head} /></RealTextGrid>
      <HeadFigures {head} {groupSize} weights={false} />
    </Basket>
  </div>
</div>

<style>
  .unit { display: grid; gap: var(--space-item); min-width: 0; }
  .stack { display: grid; gap: var(--space-section); min-width: 0; }
  .fires { display: grid; gap: var(--space-item); min-width: 0; }
  .keys { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s2) var(--s4); }
  .key { display: inline-flex; align-items: center; gap: 6px; font-weight: 400; cursor: help; }
  .key::before { content: ""; width: 12px; height: 8px; border-radius: 2px; background: color-mix(in oklch, var(--tint) 22%, transparent); }
  .key.src::before { background: color-mix(in oklch, var(--tint) 9%, transparent); }
  .none { font-weight: 400; }
</style>
