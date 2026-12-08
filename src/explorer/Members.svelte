<script lang="ts">
  import { untrack } from "svelte";
  import { expand } from "@stdlogits/ledger";
  import PixelField from "./PixelField.svelte";
  import { strength } from "./atlas/levels";
  import { useLens } from "./lens.svelte";
  import { go } from "../lib/router.svelte";
  import { depthColor } from "../lib/models";
  import { attnId, expertId, formatCount, headId, loadAttnRows, loadLayerIndex, neuronId, type IndexRow } from "../lib/data";

  // The level under a head or an expert, opened beneath the atlas when one is chosen: its units as a field of cells in
  // index order (a gated head's attention neurons, findings §31, as an expert's neurons), each as strong as the
  // labeller was sure of it, as the atlas draws them, the one shown dotted. Its name over them goes back up to it. Only
  // models with the level have it: a dense model's neurons and an ungated model's heads open nothing here.
  const lens = useLens();
  const group = $derived(lens.group);
  const memberUnit = $derived(group?.kind === "head" ? ("attn" as const) : ("neurons" as const));

  // A layer's rows, or null where they didn't load (a build without the layer's units).
  let rows = $state.raw<{ key: string; rows: IndexRow[] | null } | null>(null);
  const keyOf = () => (lens.group ? `${lens.modelId}/${lens.group.kind}/L${lens.group.layer}` : "");
  $effect(() => {
    const key = keyOf();
    if (!key || rows?.key === key) return;
    const [model, g] = [lens.modelId, lens.group!];
    untrack(() => {
      (g.kind === "head" ? loadAttnRows : loadLayerIndex)(model, g.layer).then(
        (loaded) => { if (keyOf() === key) rows = { key, rows: loaded }; },
        () => { if (keyOf() === key) rows = { key, rows: null }; },
      );
    });
  });
  const loaded = $derived(group && rows?.key === keyOf() ? rows : null);
  const cells = $derived(group && loaded?.rows ? loaded.rows.slice(group.first, group.first + group.count) : null);
  /** No unit here has a score: labels haven't come, so every cell draws faint. */
  const unlabelled = $derived(!!cells?.length && cells.every((row) => !(row[4] > 0)));
  // A shared expert has no row of its own in the experts tables, so no page to go up to.
  const shared = $derived(group?.kind === "expert" && group.index >= (lens.model.experts ?? 0));
  const groupId = $derived(!group ? "" : shared ? `L${group.layer}'s shared expert` : (group.kind === "head" ? headId : expertId)(group.layer, group.index));
  const idOf = (n: number) => (memberUnit === "attn" ? attnId : neuronId)(group!.layer, n);
  const noun = $derived(group?.kind === "head" ? (group.count === 1 ? "attention neuron" : "attention neurons") : group?.count === 1 ? "neuron" : "neurons");
  const part = $derived(memberUnit === "attn" ? "channel" : "neuron");
  // The field grows with its units, so each cell keeps about the area a head's 128 channels get on a wide screen, from a
  // short field up to twice its height: 40 to 80 px for a head's channels, 64 to 128 for an expert's hundreds of neurons.
  const CELL = 300;
  let width = $state(0);
  const short = $derived((group?.count ?? 0) > 256 ? 64 : 40);
  const tall = $derived(Math.round(Math.min(2 * short, Math.max(short, width > 0 ? ((group?.count ?? 0) * CELL) / width : 0))));

  const shade = (i: number) => (cells?.[i] ? strength("neuron", cells[i][4]) : NaN);
  const tip = (i: number) => {
    const row = cells![i];
    return { title: `${idOf(group!.first + i)} · ${part} ${i}`, body: row[2] ? `+ ${row[2]}` : "+ no firings recorded", sub: row[3] ? `− ${row[3]}` : undefined };
  };
  function open(i: number, step: boolean) {
    const g = group!;
    if (step) go(lens.unitHref(memberUnit, g.layer, g.first + i), { replace: true });
    else lens.open(memberUnit, g.layer, g.first + i);
  }
</script>

{#if group}
  <section class="members" aria-label={`${groupId}'s ${noun}`} bind:clientWidth={width} transition:expand>
    <p class="meta line">
      {#if group.member === null || shared}
        <b>{groupId}</b> <span>{group.member === null ? `holds ${formatCount(group.count)} ${noun}` : `${part} ${formatCount(group.member - group.first)} of ${formatCount(group.count)}`}</span>
      {:else}
        <a href={lens.unitHref(group.kind === "head" ? "heads" : "experts", group.layer, group.index)}>{groupId}</a>
        <span>{part} {formatCount(group.member - group.first)} of {formatCount(group.count)}</span>
      {/if}
      {#if loaded && !loaded.rows}<span>· not in this build</span>{:else if unlabelled}<span>· shaded by how legible each is, once labelled</span>{/if}
    </p>
    {#if cells}
      <PixelField n={cells.length} strength={shade} color={depthColor(lens.model, group.layer)} selected={group.member === null ? null : group.member - group.first}
        {tall} {tip} {open} label={`${groupId}'s ${noun}`} />
    {:else if !loaded}
      <div class="waiting" style:height="{tall}px" aria-hidden="true"></div>
    {/if}
  </section>
{/if}

<style>
  .members { display: grid; gap: var(--s2); min-width: 0; }
  .line { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--s2); font-weight: 400; }
  .line b { color: var(--ink); font-weight: 600; }
  .line a { color: var(--ink); font-weight: 600; text-decoration: underline; text-decoration-color: var(--wash2); text-decoration-thickness: 2px; text-underline-offset: 4px; transition: text-decoration-color var(--fast) var(--ease); }
  @media (hover: hover) { .line a:hover { text-decoration-color: var(--ink3); } }
  .waiting { border-radius: 2px; background: var(--wash); }
</style>
