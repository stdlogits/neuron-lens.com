<script lang="ts">
  import { Icon } from "@stdlogits/logprob";
  import { MODELS, bandOf } from "../../lib/models";
  import { unitId } from "../../lib/units";
  import type { Specimen } from "./specimens";

  // A specimen's name, which opens it in the explorer: its ID in the display face, then the model
  // and the depth it sits at.
  let { at }: { at: Specimen } = $props();

  const info = $derived(MODELS[at.model]);
  const id = $derived(unitId(info, at.site, at.layer, at.unit));
  const href = $derived(`/${at.model}/${id.replace(/^L(\d+)/, "L$1/")}`);
</script>

<a class="unit" {href}>
  <span class="id">{id}</span>
  <span class="where">{info.name} · {bandOf(info, at.layer).name}</span>
  <span class="go" aria-hidden="true"><Icon name="right" size={14} /></span>
</a>

<style>
  .unit {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-self: start;
    gap: var(--s1) var(--s3);
    color: var(--ink);
  }
  .id { font: 600 20px/28px var(--display); letter-spacing: -0.01em; font-variant-numeric: tabular-nums; }
  .where { color: var(--ink3); font: var(--type-meta); transition: color var(--fast) var(--ease); }
  .go { display: inline-grid; align-self: center; color: var(--ink3); transition: color var(--fast) var(--ease); }
  @media (hover: hover) {
    .unit:hover .where, .unit:hover .go { color: var(--ink); }
  }
</style>
