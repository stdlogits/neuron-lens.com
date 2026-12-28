<script lang="ts">
  import LinkRow from "../graph/LinkRow.svelte";
  import { partnersOf } from "../graph/lists";
  import { useLens } from "../lens.svelte";
  import { loadWire, type Wire } from "../../lib/data";
  import type { ModelInfo } from "../../lib/models";
  import type { Site } from "../../lib/units";

  // What a unit is matched with, as the rail lists its connections: a K or Q neuron's partners across its layer, and the
  // neurons a head's own firings were read through. The links come with the unit's record; their titles follow, each on
  // the one line it was given, so nothing under the list moves as they fill.
  let { wire, relation, site, model }: { wire: Wire | undefined; relation: "pairs" | "matches" | "through"; /** Only this kind's. */ site?: Site; model: ModelInfo } = $props();
  const lens = useLens();

  const rows = $derived(wire ? partnersOf(model, wire, relation, site) : []);
  const top = $derived(Math.max(1e-9, ...rows.map((row) => Math.abs(row.value))));
  let titles = $state.raw(new Map<number, { title: string; conf: number }>());
  $effect(() => {
    const from = model.id;
    let live = true;
    for (const { id } of rows) loadWire(from, id, true).then(({ title, conf }) => { if (live) titles = new Map(titles).set(id, { title, conf }); }, () => {});
    return () => { live = false; };
  });
</script>

<div class="rows">
  {#each rows as row, i (row.key)}
    <LinkRow {row} {i} {model} {top} clip title={titles.get(row.id)?.title ?? ""} low={(titles.get(row.id)?.conf ?? 100) < 25} href={lens.unitHref(row.site, row.layer, row.unit)} />
  {:else}
    <p class="meta none">None measured</p>
  {/each}
</div>

<style>
  .rows { display: grid; gap: 2px; min-width: 0; margin-inline: calc(-1 * var(--s3)); }
  .none { padding: 0 var(--s3); font-weight: 400; }
</style>
