<script lang="ts">
  import { untrack } from "svelte";
  import { expand } from "@stdlogits/ledger";
  import PixelField from "./PixelField.svelte";
  import { strength } from "./atlas/levels";
  import { useLens } from "./lens.svelte";
  import { waiting } from "./hold.svelte";
  import { go } from "../lib/router.svelte";
  import { depthColor, depthColor2, type ModelInfo } from "../lib/models";
  import { attnId, expertId, formatCount, headId, keyHeadId, kqId, kvHeadId, loadAttnRows, loadKQRows, loadLayerIndex, loadQueryRows, neuronId, queryId, type IndexRow } from "../lib/data";
  import type { Group } from "./lens.svelte";
  import Mark from "./UnitMark.svelte";

  // The level under a head or an expert, opened beneath the atlas when one is chosen: its units as a field of cells in
  // index order (a gated head's OV neurons, findings §31, as an expert's neurons), each as strong as the
  // labeller was sure of it, as the atlas draws them, the one shown dotted. Its name over them goes back up to it. Only
  // models with the level have it: a dense model's neurons and an ungated model's heads open nothing here. A DeltaNet head
  // opens a second, its key head's QK neurons (findings §34: the slots of the memory it reads, shared by every head
  // reading that key head), as a QK neuron shown in its key head opens that one alone. On trial, a softmax head opens its
  // Q neurons and its key-value head's K neurons, on the second ramp, as a Q or K neuron shown in its head opens its own.
  // `here` is this place's group, and `expected` whether the place has a strip as far as the model's shape says: a
  // head's width is the build's to say, so its group is unknown until the model's index is in.
  let { group: here, expected = false }: { group: Group | null; expected?: boolean } = $props();
  const lens = useLens();

  // A layer's rows, or null where they didn't load (a build without the layer's units).
  let rows = $state.raw<{ key: string; rows: IndexRow[] | null } | null>(null);
  const keyOf = () => (here ? `${lens.modelId}/${here.kind}/L${here.layer}` : "");
  $effect(() => {
    const key = keyOf();
    if (!key || rows?.key === key) return;
    const [model, g] = [lens.modelId, here!];
    untrack(() => {
      (g.kind === "head" ? loadAttnRows(model, g.layer) : g.kind === "key" ? loadQueryRows(model, g.layer) : g.kind === "kv" ? loadKQRows(model, "kn", g.layer) : g.kind === "qhead" ? loadKQRows(model, "qn", g.layer) : loadLayerIndex(model, g.layer)).then(
        (loaded) => { if (keyOf() === key) rows = { key, rows: loaded }; },
        () => { if (keyOf() === key) rows = { key, rows: null }; },
      );
    });
  });
  const arrived = $derived(here && rows?.key === keyOf() ? rows : null);
  // What the strip shows: this place's group with its layer's rows, once both are known. Until then the last strip
  // stays as it was, as its own model has it, not to be pressed (its cells are the last place's) and faint once the
  // wait is a long one (hold.svelte.ts), so a strip
  // neither closes and opens again while a model's index is on its way nor blanks while a layer's rows are. A place
  // with no strip closes it at once; a first strip, with nothing to keep, opens on a wash.
  interface Shown { group: Group; loaded: { rows: IndexRow[] | null } | null; model: ModelInfo }
  let kept: Shown | null = null;
  const shown = $derived.by<Shown | null>(() => {
    if (here && arrived) return (kept = { group: here, loaded: arrived, model: lens.model });
    if (!here && !expected) return (kept = null);
    return kept ?? (here ? { group: here, loaded: null, model: lens.model } : null);
  });
  const stale = $derived(!!shown && shown.group !== here);
  const wait = waiting(() => stale);
  const group = $derived(shown?.group ?? null);
  const model = $derived(shown?.model ?? lens.model);
  const loaded = $derived(shown?.loaded ?? null);
  const memberUnit = $derived(group?.kind === "head" ? ("attn" as const) : group?.kind === "key" ? ("query" as const) : group?.kind === "kv" ? ("kn" as const) : group?.kind === "qhead" ? ("qn" as const) : ("neurons" as const));
  const kq = $derived(memberUnit === "kn" || memberUnit === "qn");
  const color = $derived(group ? (kq ? depthColor2 : depthColor)(model, group.layer) : "");
  const cells = $derived(group && loaded?.rows ? loaded.rows.slice(group.first, group.first + group.count) : null);
  // A shared expert has no row of its own in the experts tables, so no page to go up to.
  const shared = $derived(group?.kind === "expert" && group.index >= (model.experts ?? 0));
  const groupId = $derived(!group ? "" : shared ? `L${group.layer}'s shared expert` : group.kind === "key" ? keyHeadId(group.layer, group.index) : group.kind === "kv" ? kvHeadId(group.layer, group.index)
    : group.kind === "head" || group.kind === "qhead" ? headId(model, group.layer, group.index) : expertId(group.layer, group.index));
  const idOf = (n: number) => (memberUnit === "kn" || memberUnit === "qn" ? kqId(memberUnit, group!.layer, n) : (memberUnit === "attn" ? attnId : memberUnit === "query" ? queryId : neuronId)(group!.layer, n));
  const noun = $derived(group?.kind === "head" ? (group.count === 1 ? "OV neuron" : "OV neurons")
    : group?.kind === "key" ? (group.count === 1 ? "QK neuron" : "QK neurons") : group?.kind === "kv" ? "K neurons" : group?.kind === "qhead" ? "Q neurons"
    : group?.count === 1 ? "MLP neuron" : "MLP neurons");
  // The V heads reading a QK head: one in Olmicro and Olmo Hybrid, two in Qwen3.5 (its value heads outnumber its key heads).
  // A key-value head's K neurons are read by every Q head of its group; a Q head's Q neurons read its key-value head's.
  const readers = $derived((group?.kind === "key" || group?.kind === "kv") && group.readers ? group.readers : []);
  const kvOf = $derived(group?.kind === "qhead" && group.readers?.length ? Math.floor(group.readers[0] / group.readers.length) : null);
  // Square cells of one size whatever the head or expert holds, so more units only make the field taller: as many to a
  // row as fit at 10 px or more, a power of two up to 64 (a head's 128 channels in two rows of 64 on a wide screen).
  let width = $state(0);
  const columns = $derived(width > 0 ? Math.min(64, 2 ** Math.floor(Math.log2(Math.max(1, width / 10)))) : 64);
  const tall = $derived(Math.ceil((group?.count ?? 0) / columns) * (width > 0 ? width / columns : 15));

  // Faint on an unlabelled model, as the atlas draws it: its rows' scores (a key head's QK neurons' how often they
  // fire) aren't the labeller's.
  const shade = (i: number) => (cells?.[i] ? (model.labelled ? strength("neuron", cells[i][4]) : 0) : NaN);
  const tip = (i: number) => {
    const row = cells![i];
    return { title: `${idOf(group!.first + i)} · channel ${i}`, body: row[2] ? `+ ${row[2]}` : "+ no firings recorded", sub: row[3] ? `− ${row[3]}` : undefined };
  };
  function open(i: number, step: boolean) {
    const g = group!;
    if (step) go(lens.unitHref(memberUnit, g.layer, g.first + i), { replace: true });
    else lens.open(memberUnit, g.layer, g.first + i);
  }
</script>

{#if group}
  <section class="members" class:faint={stale && wait.long} inert={stale} aria-label={`${groupId}'s ${noun}`} aria-busy={stale} bind:clientWidth={width} transition:expand>
    <p class="meta line">
      <!-- Its name beside the mark of the units it holds, as close as a name sits to its mark in the rail's lists; a
           head or an expert whose member is shown links back up to it (a QK head has no page of its own). -->
      <span class="name">
        <Mark kind={memberUnit === "neurons" ? "neuron" : memberUnit} {color} />
        {#if (group.member === null && group.kind !== "qhead") || shared || group.kind === "key" || group.kind === "kv"}<b>{groupId}</b>{:else}<a href={lens.unitHref(group.kind === "head" || group.kind === "qhead" ? "heads" : "experts", group.layer, group.index)}>{groupId}</a>{/if}
      </span>
      <span>{group.member === null ? `holds ${formatCount(group.count)} ${noun}` : `channel ${formatCount(group.member - group.first)} of ${formatCount(group.count)}`}</span>
      {#if readers.length}
        <span class="quiet">· read by {#each readers as h, i (h)}{i ? ", " : ""}{#if group.member === null && h === group.head}{headId(model, group.layer, h)}{:else}<a href={lens.unitHref("heads", group.layer, h)}>{headId(model, group.layer, h)}</a>{/if}{/each}</span>
      {/if}
      {#if kvOf !== null && model.kqWidth}
        <span class="quiet">· reads <a href={lens.hrefFor({ unit: "kn", layer: group.layer, index: kvOf * model.kqWidth, group: true, kvHead: true })}>{kvHeadId(group.layer, kvOf)}</a></span>
      {/if}
      {#if loaded && !loaded.rows}<span>· not in this build</span>{/if}
    </p>
    {#if cells}
      <PixelField n={cells.length} strength={shade} {color} selected={group.member === null ? null : group.member - group.first}
        {tall} {columns} {tip} {open} label={`${groupId}'s ${noun}`} />
    {:else if !loaded}
      <div class="waiting" style:height="{tall}px" aria-hidden="true"></div>
    {/if}
  </section>
{/if}

<style>
  .members { display: grid; gap: var(--s2); min-width: 0; transition: opacity var(--glide) var(--ease); }
  /* The last place's strip, once this one's has been long in coming. */
  .faint { opacity: 0.4; }
  .line { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--s2); font-weight: 400; }
  .line b { color: var(--ink); font-weight: 600; }
  .line a { color: var(--ink); font-weight: 600; text-decoration: underline; text-decoration-color: var(--wash2); text-decoration-thickness: 2px; text-underline-offset: 4px; transition: text-decoration-color var(--fast) var(--ease); }
  @media (hover: hover) { .line a:hover { text-decoration-color: var(--ink3); } }
  .waiting { border-radius: 2px; background: var(--wash); }
  .name { display: inline-flex; align-items: center; gap: var(--s1); }
  .quiet { color: var(--ink3); }
  .quiet a { color: var(--ink2); font-weight: 400; }
</style>
