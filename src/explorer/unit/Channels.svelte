<script lang="ts">
  import { untrack } from "svelte";
  import { fadeIn } from "@stdlogits/ledger";
  import { useLens } from "../lens.svelte";
  import { attnId, headId, loadAttnRows, type IndexRow } from "../../lib/data";
  import type { ModelInfo } from "../../lib/models";

  // A gated head's attention neurons (findings §31): its output channels, a cell each in channel order, as experts
  // hold their neurons. On a head's page it is the way down to them; on an attention neuron's, the way across to its
  // siblings and up to its head, the one shown marked. A cell names its channel and peak tokens in its tip. The keyboard
  // reaches the strip once and moves through it with the arrows.
  let { model, layer, head, current = null }: { model: ModelInfo; layer: number; head: number; current?: number | null } = $props();
  const lens = useLens();
  const ACROSS = 32;

  let rows = $state.raw<IndexRow[] | null>(null);
  $effect(() => {
    const [id, L] = [model.id, layer];
    untrack(() => {
      rows = null;
      loadAttnRows(id, L).then((loaded) => { if (model.id === id && layer === L) rows = loaded; }, () => {});
    });
  });
  const meta = $derived(lens.index?.id === model.id ? lens.index.attn?.layerMeta[layer] : undefined);
  const width = $derived(meta?.width ?? 0);
  const cells = $derived(width && rows ? rows.slice(head * width, (head + 1) * width) : []);
  const channel = $derived(current === null || !width ? null : current % width);

  let strip = $state<HTMLElement>();
  function key(event: KeyboardEvent) {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -ACROSS, ArrowDown: ACROSS, Home: -Infinity, End: Infinity }[event.key];
    if (step === undefined || !strip) return;
    const links = [...strip.querySelectorAll<HTMLAnchorElement>("a")];
    const at = links.indexOf(document.activeElement as HTMLAnchorElement);
    const to = Math.max(0, Math.min(links.length - 1, (at < 0 ? 0 : at) + step));
    event.preventDefault();
    links[to]?.focus();
  }
</script>

{#if width && meta?.heads}
  <section class="channels" aria-label={`${headId(layer, head)}'s attention neurons`}>
    <p class="meta line">
      {#if current === null}
        <span>Its {width} attention neurons</span>
      {:else}
        <span>Channel {channel} of {width} in</span> <a href={lens.unitHref("heads", layer, head)}>{headId(layer, head)}</a>
      {/if}
    </p>
    {#if cells.length}
      <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
      <ol class="strip" style:--across={ACROSS} bind:this={strip} onkeydown={key} in:fadeIn>
        {#each cells as row, c (row[1])}
          <li><a class="cell" class:on={row[1] === current} href={lens.unitHref("attn", layer, row[1])} tabindex={row[1] === (current ?? cells[0][1]) ? 0 : -1}
            aria-current={row[1] === current ? "page" : undefined} aria-label={attnId(layer, row[1])} data-tip={row[2] ? `+ ${row[2]}` : "+ no firings recorded"} data-tip-sub={row[3] ? `− ${row[3]}` : undefined} data-tip-title={`${attnId(layer, row[1])} · channel ${c}`}></a></li>
        {/each}
      </ol>
    {:else}
      <div class="strip waiting" style:--across={ACROSS} style:--rows={Math.ceil(width / ACROSS)} aria-hidden="true"></div>
    {/if}
  </section>
{/if}

<style>
  .channels { display: grid; gap: var(--s2); min-width: 0; }
  .line { font-weight: 400; }
  .line a { color: var(--ink2); text-decoration: underline; text-decoration-color: var(--wash2); text-decoration-thickness: 2px; text-underline-offset: 4px; transition: color var(--fast) var(--ease), text-decoration-color var(--fast) var(--ease); }
  @media (hover: hover) { .line a:hover { color: var(--ink); text-decoration-color: var(--ink3); } }
  .strip { display: grid; grid-template-columns: repeat(var(--across), minmax(0, 1fr)); gap: 2px; margin: 0; padding: 0; list-style: none; }
  .strip li { display: contents; }
  .cell { display: block; height: 10px; border-radius: 2px; background: var(--wash2); transition: background-color var(--fast) var(--ease), scale var(--fast) var(--ease); }
  .cell.on { background: var(--tint); }
  .cell:active { scale: 0.9; }
  @media (hover: hover) { .cell:not(.on):hover { background: color-mix(in oklch, var(--tint) 26%, var(--wash2)); } }
  .waiting { height: calc(var(--rows) * 12px - 2px); }
</style>
