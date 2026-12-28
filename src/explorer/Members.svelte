<script lang="ts">
  import { untrack } from "svelte";
  import { expand } from "@stdlogits/logprob";
  import PixelField from "./PixelField.svelte";
  import { strength } from "./atlas/levels";
  import { useLens, type Group } from "./lens.svelte";
  import { waiting } from "./hold.svelte";
  import { go } from "../lib/router.svelte";
  import type { ModelInfo } from "../lib/models";
  import { formatCount, loadRows, type Row } from "../lib/data";
  import { blockId, nounOf, tintAt, unitId } from "../lib/units";
  import Mark from "./UnitMark.svelte";

  // The level under a head or an expert, opened beneath the atlas when one is chosen: its units as a field of cells in
  // index order, each as strong as the labeller was sure of it, as the atlas draws them, the one shown dotted. Its name
  // over them goes back up to it. A head opens one for each kind of neuron it holds (a softmax head's Q and OV neurons),
  // then the KV or QK head it reads through, shared by every head reading it, as one of that head's neurons opens it
  // alone; an expert opens its MLP neurons (lens.strips).
  let { group: here, width }: { group: Group; width: number } = $props();
  const lens = useLens();

  // A layer's rows, or null where they didn't load (a build without the layer's units).
  let rows = $state.raw<{ key: string; rows: Row[] | null } | null>(null);
  const keyOf = () => `${lens.modelId}/${here.site}/L${here.layer}`;
  $effect(() => {
    const key = keyOf();
    if (rows?.key === key) return;
    const [model, { site, layer }] = [lens.modelId, here];
    untrack(() => {
      const known = lens.rowsOf(site);
      if (known) { rows = { key, rows: known }; return; }
      loadRows(model, site, layer).then((loaded) => { if (keyOf() === key) rows = { key, rows: loaded }; }, () => { if (keyOf() === key) rows = { key, rows: null }; });
    });
  });
  const arrived = $derived(rows?.key === keyOf() ? rows : null);
  // What the strip shows: this place's group with its layer's rows, once they are in. Until then the last one stays as it
  // was, as its own model has it, not to be pressed (its cells are the last place's) and faint once the wait is a long one
  // (hold.svelte.ts), so a strip doesn't blank while a layer's rows are on their way. A first one, with nothing to keep,
  // opens on a wash.
  interface Shown { group: Group; loaded: { rows: Row[] | null } | null; model: ModelInfo; labelled: boolean }
  let kept: Shown | null = null;
  const shown = $derived.by<Shown>(() => {
    const now = { group: here, loaded: arrived, model: lens.model, labelled: lens.labelled(here.site) };
    return arrived ? (kept = now) : kept ?? now;
  });
  const stale = $derived(shown.group !== here && !arrived);
  const wait = waiting(() => stale);
  const { group, model, loaded, labelled } = $derived(shown);
  const cells = $derived(loaded?.rows ? loaded.rows.slice(group.first, group.first + group.count) : null);
  // A shared expert has no page to go up to, and a KV or QK head none of its own.
  const shared = $derived(group.block === "expert" && group.index >= (model.experts?.count ?? 0));
  const groupId = $derived(shared ? `L${group.layer}'s shared expert` : blockId(model, group.block, group.layer, group.index));
  const up = $derived(group.member === null || shared || (group.block !== "head" && group.block !== "expert") ? null : lens.blockHref(group.block, group.layer, group.index));
  const noun = $derived(nounOf(group.site, group.count));
  const tint = $derived(tintAt(model, group.site, group.layer));
  // The heads reading a KV or QK head: one in Olmicro's DeltaNet layers, two in its softmax ones, four in Qwen3-8B.
  const readers = $derived(group.readers ?? []);
  /** The head these strips stand under, named already by its own: it is no link among the readers. */
  const shownHead = $derived(lens.kind === "head" ? lens.selected : null);
  // Square cells of one size whatever the head or expert holds, so more units only make the field taller: as many to a
  // row as fit at 10 px or more, a power of two up to 64 (a head's 128 channels in two rows of 64 on a wide screen). The
  // width comes from what the strips stand in, known before one opens, so it opens to the height it keeps.
  const columns = $derived(width > 0 ? Math.min(64, 2 ** Math.floor(Math.log2(Math.max(1, width / 10)))) : 64);
  const tall = $derived(Math.ceil(group.count / columns) * (width > 0 ? width / columns : 15));

  const shade = (i: number) => (cells?.[i] ? strength(model, group.site, cells[i].score, labelled) : NaN);
  const tip = (i: number) => {
    const { plus, minus } = cells![i];
    return { title: `${unitId(model, group.site, group.layer, group.first + i)} · channel ${i}`, body: plus ? `+ ${plus}` : "+ no firings recorded", sub: minus ? `− ${minus}` : undefined };
  };
  function open(i: number, step: boolean) {
    const { site, layer, first } = group;
    if (step) go(lens.unitHref(site, layer, first + i), { replace: true });
    else lens.open(site, layer, first + i);
  }
</script>

<section class="members" class:faint={stale && wait.long} inert={stale} aria-label={`${groupId}'s ${noun}`} aria-busy={stale} transition:expand>
  <p class="meta line">
    <!-- Its name beside the mark of the units it holds, as close as a name sits to its mark in the rail's lists; a
         head or an expert whose member is shown links back up to it. -->
    <span class="name">
      <Mark site={group.site} color={tint} />
      {#if up}<a href={up}>{groupId}</a>{:else}<b>{groupId}</b>{/if}
    </span>
    <span>{group.member === null ? `${formatCount(group.count)} ${noun}` : `${nounOf(group.site, 1)}, channel ${formatCount(group.member - group.first)} of ${formatCount(group.count)}`}</span>
    {#if readers.length}
      <span class="quiet">· read by {#each readers as h, i (h)}{i ? ", " : ""}{#if h === shownHead}{unitId(model, "head", group.layer, h)}{:else}<a href={lens.blockHref("head", group.layer, h)}>{unitId(model, "head", group.layer, h)}</a>{/if}{/each}</span>
    {/if}
    {#if loaded && !loaded.rows}<span>· not in this build</span>{/if}
  </p>
  {#if cells}
    <PixelField n={cells.length} strength={shade} color={tint} selected={group.member === null ? null : group.member - group.first}
      {tall} {columns} {tip} {open} label={`${groupId}'s ${noun}`} />
  {:else if !loaded}
    <div class="waiting" style:height="{tall}px" aria-hidden="true"></div>
  {/if}
</section>

<style>
  .members { display: grid; gap: var(--s2); min-width: 0; margin-top: calc(-1 * var(--space-item)); transition: opacity var(--glide) var(--ease); }
  /* The room over a strip is the strip's own, so it opens and closes with it: as the plots' gap it came and went at once,
     and the page under the atlas dropped and climbed back. */
  .members::before { content: ""; height: calc(var(--space-item) - var(--s2)); }
  /* The last place's strip, once this one's has been long in coming. */
  .faint { opacity: 0.4; }
  .line { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--s2); font-weight: 400; }
  .line b { color: var(--ink); font-weight: 600; }
  .line a { color: var(--ink); font-weight: 600; text-decoration: underline; text-decoration-color: var(--wash2); text-decoration-thickness: 2px; text-underline-offset: 4px; transition: text-decoration-color var(--fast) var(--ease); }
  @media (hover: hover) { .line a:hover { text-decoration-color: var(--ink3); } }
  .waiting { border-radius: 2px; background: var(--wash); }
  .name { display: inline-flex; align-items: center; gap: var(--s1); }
  .quiet { margin-inline-start: calc(-1 * var(--s1)); color: var(--ink3); }
  .quiet a { color: var(--ink2); font-weight: 400; }
</style>
