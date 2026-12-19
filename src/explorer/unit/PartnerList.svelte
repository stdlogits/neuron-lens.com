<script lang="ts">
  import { LabelText, Meter } from "@stdlogits/ledger";
  import UnitMark from "../UnitMark.svelte";
  import { useLens } from "../lens.svelte";
  import { kqId, type KQUnit } from "../../lib/data";
  import { depthColor2 } from "../../lib/models";

  // A K or Q neuron's partners on the other side of the logit, as the rail lists a unit's connections: through M (its
  // pairs, a value each, signed: the partner's pole that raises the logit with this one), or in context (the other
  // side's neurons its matches ran through, a share each). Titles come from the layer's rows of the other kind.
  let { kind, layer, items }: { kind: KQUnit; layer: number; items: { n: number; pole: number; value: number; share?: boolean }[] } = $props();
  const lens = useLens();
  const rows = $derived(lens.kqRowsOf(kind, layer));
  const titleOf = (n: number, pole: number) => {
    const row = rows.find((r) => r[1] === n);
    return row ? (pole >= 0 ? row[2] : row[3]) : "";
  };
  const top = $derived(Math.max(1e-9, ...items.map((item) => Math.abs(item.value))));
  const shown = (item: { value: number; share?: boolean }) => (item.share ? `${Math.round(item.value * 100)}%` : `M ${item.value.toFixed(3)}`);
</script>

<div class="rows">
  {#each items as item (`${item.n}${item.pole}`)}
    <a class="row" href={lens.unitHref(kind, layer, item.n)}>
      <span class="id"><UnitMark kind={kind} color={depthColor2(lens.model, layer)} />{kqId(kind, layer, item.n)}{item.pole ? ` ${item.pole > 0 ? "+" : "−"}` : ""}</span>
      <span class="value"><Meter value={Math.abs(item.value) / top} label="" />{shown(item)}</span>
      {#if titleOf(item.n, item.pole)}<span class="title"><LabelText text={titleOf(item.n, item.pole)} /></span>{/if}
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
