<script lang="ts">
  import { untrack } from "svelte";
  import { expand, fadeIn } from "@stdlogits/ledger";
  import { useLens } from "./lens.svelte";
  import { attnId, expertId, formatCount, headId, loadAttnRows, loadLayerIndex, neuronId, type IndexRow } from "../lib/data";

  // The level under a head or an expert, opened beneath the atlas when one is chosen: its units, a cell each in index
  // order (a gated head's attention neurons, findings §31, as an expert's neurons), the one shown marked and in Most
  // legible the listed ones shaded. Its name over them goes back up to it. Only models with the level have it: a dense model's neurons and an ungated model's heads
  // open nothing here. A cell names its unit and its titles in its tip; the keyboard reaches the strip once and moves
  // through it with the arrows.
  const lens = useLens();
  const group = $derived(lens.group);
  const memberUnit = $derived(group?.kind === "head" ? ("attn" as const) : ("neurons" as const));

  let rows = $state.raw<{ key: string; rows: IndexRow[] } | null>(null);
  const keyOf = () => (lens.group ? `${lens.modelId}/${lens.group.kind}/L${lens.group.layer}` : "");
  $effect(() => {
    const key = keyOf();
    if (!key || rows?.key === key) return;
    const [model, g] = [lens.modelId, lens.group!];
    untrack(() => {
      (g.kind === "head" ? loadAttnRows : loadLayerIndex)(model, g.layer).then((loaded) => { if (keyOf() === key) rows = { key, rows: loaded }; }, () => {});
    });
  });
  const cells = $derived(group && rows?.key === keyOf() ? rows.rows.slice(group.first, group.first + group.count) : []);
  // A shared expert has no row of its own in the experts tables, so no page to go up to.
  const shared = $derived(group?.kind === "expert" && group.index >= (lens.model.experts ?? 0));
  const groupId = $derived(!group ? "" : shared ? `L${group.layer}'s shared expert` : (group.kind === "head" ? headId : expertId)(group.layer, group.index));
  const idOf = (n: number) => (memberUnit === "attn" ? attnId : neuronId)(group!.layer, n);
  // In Most legible, the units on the list are shaded, so the list can be read against the head or expert holding them.
  const listed = $derived(lens.all ? null : new Set(lens.order));
  const noun = $derived(group?.kind === "head" ? (group.count === 1 ? "attention neuron" : "attention neurons") : group?.count === 1 ? "neuron" : "neurons");

  let strip = $state<HTMLElement>();
  function key(event: KeyboardEvent) {
    if (!strip) return;
    const across = getComputedStyle(strip).gridTemplateColumns.split(" ").length || 1;
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -across, ArrowDown: across, Home: -Infinity, End: Infinity }[event.key];
    if (step === undefined) return;
    const links = [...strip.querySelectorAll<HTMLAnchorElement>("a")];
    const at = links.indexOf(document.activeElement as HTMLAnchorElement);
    const to = Math.max(0, Math.min(links.length - 1, (at < 0 ? 0 : at) + step));
    event.preventDefault();
    links[to]?.focus();
  }
</script>

{#if group}
  <section class="members" aria-label={`${groupId}'s ${noun}`} transition:expand>
    <p class="meta line">
      {#if group.member === null || shared}
        <b>{groupId}</b> <span>{group.member === null ? `holds ${formatCount(group.count)} ${noun}` : `neuron ${formatCount(group.member - group.first)} of ${formatCount(group.count)}`}</span>
      {:else}
        <a href={lens.unitHref(group.kind === "head" ? "heads" : "experts", group.layer, group.index)}>{groupId}</a>
        <span>{memberUnit === "attn" ? "channel" : "neuron"} {formatCount(group.member - group.first)} of {formatCount(group.count)}</span>
      {/if}
    </p>
    {#if cells.length}
      <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
      <ol class="strip" bind:this={strip} onkeydown={key} in:fadeIn>
        {#each cells as row, i (row[1])}
          <li><a class="cell" class:on={row[1] === group.member} class:listed={listed?.has(row[1])} href={lens.unitHref(memberUnit, group.layer, row[1])} tabindex={row[1] === (group.member ?? group.first) ? 0 : -1}
            aria-current={row[1] === group.member ? "page" : undefined} aria-label={idOf(row[1])}
            data-tip={row[2] ? `+ ${row[2]}` : "+ no firings recorded"} data-tip-sub={row[3] ? `− ${row[3]}` : undefined}
            data-tip-title={`${idOf(row[1])} · ${memberUnit === "attn" ? "channel" : "neuron"} ${i}`}></a></li>
        {/each}
      </ol>
    {:else}
      <div class="strip waiting" style:--rows={Math.ceil(group.count / 64)} aria-hidden="true"></div>
    {/if}
  </section>
{/if}

<style>
  .members { container: members / inline-size; display: grid; gap: var(--s2); min-width: 0; }
  .line { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--s2); font-weight: 400; }
  .line b { color: var(--ink); font-weight: 600; }
  .line a { color: var(--ink); font-weight: 600; text-decoration: underline; text-decoration-color: var(--wash2); text-decoration-thickness: 2px; text-underline-offset: 4px; transition: text-decoration-color var(--fast) var(--ease); }
  @media (hover: hover) { .line a:hover { text-decoration-color: var(--ink3); } }
  /* 64 across, or 32 where that would make the cells too narrow to point at. */
  .strip { display: grid; grid-template-columns: repeat(64, minmax(0, 1fr)); gap: 2px; margin: 0; padding: 0; list-style: none; }
  @container members (max-width: 639.98px) { .strip { grid-template-columns: repeat(32, minmax(0, 1fr)); } }
  .strip li { display: contents; }
  .cell { display: block; height: 10px; border-radius: 2px; background: var(--wash2); transition: background-color var(--fast) var(--ease), scale var(--fast) var(--ease); }
  .cell.listed { background: color-mix(in oklch, var(--tint) 34%, var(--wash2)); }
  .cell.on { background: var(--tint); }
  .cell:active { scale: 0.9; }
  @media (hover: hover) {
    .cell:not(.on):hover { background: color-mix(in oklch, var(--tint) 26%, var(--wash2)); }
    .cell.listed:not(.on):hover { background: color-mix(in oklch, var(--tint) 55%, var(--wash2)); }
  }
  .waiting { height: calc(var(--rows) * 12px - 2px); border-radius: 2px; background: var(--wash); }
</style>
