<script lang="ts">
  import { LabelText, Meter } from "@stdlogits/logprob";
  import UnitMark from "../UnitMark.svelte";
  import { useLens } from "../lens.svelte";
  import { queryId, type HeadDetail, type IndexRow } from "../../lib/data";
  import { MODELS, depthColor } from "../../lib/models";

  // A DeltaNet head's reads of its memory, split exactly over its key head's channels (findings §34): the QK neurons
  // its OV neurons' firings go through most, each with its mean share, as the rail lists a unit's connections.
  // Their titles come from the layer's QK neurons, which the lens reads for a DeltaNet head's page. They are its own
  // model's (the one the lens was at when the head was shown) and are kept once read: a head held while the next place
  // loads (UnitView) keeps them when the lens has gone on to that place, and never takes another model's.
  let { head, layer }: { head: HeadDetail; layer: number } = $props();
  const lens = useLens();
  const own = lens?.modelId;
  let kept: IndexRow[] | null = null;
  const rows = $derived.by(() => {
    const read = lens?.queryRows;
    if (read && read.model === own && read.layer === layer) kept = read.rows;
    return kept;
  });
  const titleOf = (n: number, pole: number) => {
    const row = rows?.find((r) => r[1] === n);
    return row ? (pole > 0 ? row[2] : row[3]) : "";
  };
  const items = $derived((head.memory ?? []).map(([n, pole, share]) => ({ n, pole, share, title: titleOf(n, pole) })));
  const top = $derived(Math.max(1e-9, ...items.map((item) => Math.abs(item.share))));
  const shown = (value: number) => `${value >= 0 ? "+" : "−"}${Math.round(Math.abs(value) * 100)}%`;
</script>

<div class="rows">
  {#each items as item (`${item.n}${item.pole}`)}
    <a class="row" href={lens?.unitHref("query", layer, item.n)}>
      <span class="id"><UnitMark kind="query" color={depthColor(own ? MODELS[own] : lens.model, layer)} />{queryId(layer, item.n)} {item.pole > 0 ? "+" : "−"}</span>
      <span class="value"><Meter value={Math.abs(item.share) / top} label="" />{shown(item.share)}</span>
      {#if item.title}<span class="title"><LabelText text={item.title} /></span>{/if}
    </a>
  {:else}
    <p class="meta none">None measured</p>
  {/each}
</div>

<style>
  .rows { display: grid; gap: 2px; min-width: 0; margin-inline: calc(-1 * var(--s3)); }
  .row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 2px var(--s2);
    padding: var(--s2) var(--s3);
    border-radius: var(--r-box);
    color: var(--ink);
    text-decoration: none;
    transition: background-color var(--fast) var(--ease), scale var(--fast) var(--ease);
  }
  .row:active { scale: 0.99; }
  @media (hover: hover) { .row:hover { background: var(--wash); } }
  .id { display: inline-flex; align-items: center; gap: var(--s1); color: var(--ink3); font: var(--type-meta); font-variant-numeric: tabular-nums; }
  .value { display: inline-flex; align-items: center; gap: var(--s2); color: var(--ink2); font: var(--type-meta); font-weight: 400; font-variant-numeric: tabular-nums; }
  .title { grid-column: 1 / -1; font: var(--type-small); text-wrap: pretty; }
  .none { padding: 0 var(--s3); font-weight: 400; }
</style>
