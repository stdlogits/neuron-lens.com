<script lang="ts">
  import type { Snippet } from "svelte";
  import { Swap } from "@stdlogits/logprob";
  import Basket from "./Basket.svelte";
  import BasketBar from "./BasketBar.svelte";
  import Faces from "./Faces.svelte";
  import Stream from "./Stream.svelte";
  import { useLens } from "../lens.svelte";
  import type { Detail, Pole } from "../../lib/data";
  import type { ModelInfo } from "../../lib/models";
  import { SITE } from "../../lib/units";
  import { WEIGHTS_BASKET, facesOf, hasLabels } from "./evidence";

  // Every kind of unit's page: its faces (a row a sign, a column a facet: what it fires on, what it attends to or is
  // found by, what it writes), then the chosen sign's evidence in three baskets. Weights: what the lenses read of its rows.
  // Stream: what the residual holds where it fires. Firings: where and how it fires. The sign is the lens's, so the graph
  // beside it follows; while the next unit loads and this one is still on screen, it keeps the one it has.
  // `model` is the one the unit was read from, which stays on screen while another model's unit loads.
  let { detail, model, weights, firings }: { detail: Detail; model: ModelInfo; weights: Snippet<[Pole]>; firings: Snippet<[Pole]> } = $props();
  const lens = useLens();
  let held: 0 | 1 = 0;
  const side = $derived.by<0 | 1>(() => {
    if (lens.detail === detail) held = lens.side;
    return detail.poles.length === 1 ? 0 : held;
  });
  const pole = $derived(detail.poles[side] ?? detail.poles[0]);
  const rows = $derived(facesOf(detail));
  const signs = $derived(rows.length > 1);
  const panel = $props.id();
  const FIRINGS = "In real text";
  const STREAM = "Where it fires";
  const hasStream = $derived(!!(pole.stream?.length || pole.key?.stream?.length));
  const baskets = $derived([
    { value: "weights", label: "Weights", hint: WEIGHTS_BASKET },
    ...(hasStream ? [{ value: "stream", label: "Stream", hint: STREAM }] : []),
    { value: "firings", label: "Firings", hint: FIRINGS },
  ]);
</script>

<div class="unit" data-link-scope>
  <Faces columns={SITE[detail.site].faces.map(([, name]) => name)} {rows} bind:selected={() => side, (next) => lens.setSide(next as 0 | 1)} {model} labelled={detail.poles.some(hasLabels)} panel={signs ? panel : undefined} />
  <BasketBar {baskets} />

  <div class="side" id={panel} role={signs ? "tabpanel" : undefined} aria-label={signs ? rows[side].name : undefined}>
    <Swap key={side}>
      <div class="stack">
        <Basket id="weights" title="Weights" tip={WEIGHTS_BASKET}>{@render weights(pole)}</Basket>
        {#if hasStream}<Basket id="stream" title="Stream" tip={STREAM}><Stream {detail} {pole} /></Basket>{/if}
        <Basket id="firings" title="Firings" tip={FIRINGS}>{@render firings(pole)}</Basket>
      </div>
    </Swap>
  </div>
</div>

<style>
  .unit { display: grid; gap: var(--space-item); min-width: 0; }
  .stack { display: grid; gap: var(--space-section); min-width: 0; }
</style>
