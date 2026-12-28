<script lang="ts">
  import { fadeIn, fadeOut } from "@stdlogits/logprob";
  import Mark from "../UnitMark.svelte";
  import { useLens } from "../lens.svelte";
  import { ATTENTION_SITES, SITE, countAt, hasSite, syntheticAt, tintAt, type NeuronSite } from "../../lib/units";

  // Attention's kinds of neuron, in the order the atlas stacks them: which band is which, and a way to browse each at this
  // layer. A model with both kinds of attention lists all four, those its other layers have standing faint, so the row
  // keeps still as the layer moves.
  const lens = useLens();
  const kinds = $derived(ATTENTION_SITES.filter((site) => hasSite(lens.model, site)));
  const TIPS: Partial<Record<NeuronSite, string>> = {
    k: "What a position can be found by",
    q: "What a position looks for",
    qk: "A slot of a DeltaNet layer's memory",
    ov: "What a head carries from where it looks",
  };
</script>

<nav class="kinds" aria-label="Attention neurons" in:fadeIn out:fadeOut>
  {#each kinds as site (site)}
    {#if countAt(lens.model, site, lens.layer)}
      <a href={lens.hrefFor({ kind: site, layer: lens.layer, index: null, group: false })} aria-current={lens.kind === site ? "true" : undefined} data-tip={TIPS[site]}>{#key syntheticAt(lens.model, site, lens.layer)}<span class="mark" in:fadeIn><Mark {site} color={tintAt(lens.model, site, lens.layer)} /></span>{/key}{SITE[site].letters.toUpperCase()}</a>
    {:else}
      <span data-tip="Not in this layer"><Mark {site} color="var(--ink3)" />{SITE[site].letters.toUpperCase()}</span>
    {/if}
  {/each}
</nav>

<style>
  .kinds { --mark-glide: var(--glide); display: flex; align-items: center; gap: var(--s4); font: var(--type-meta); }
  .kinds > * { display: inline-flex; align-items: center; gap: var(--s1); padding-block: var(--s1); color: var(--ink3); font-weight: 500; text-decoration: none; transition: color var(--fast) var(--ease); }
  .kinds > [aria-current] { color: var(--ink); font-weight: 600; }
  .kinds > span { opacity: 0.5; }
  .mark { display: inline-flex; }
  @media (hover: hover) { .kinds > a:hover { color: var(--ink); } }
</style>
