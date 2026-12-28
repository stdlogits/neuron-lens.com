<script lang="ts">
  import Part from "../Part.svelte";
  import UnitLink from "./UnitLink.svelte";
  import { Swap } from "@stdlogits/logprob";
  import Faces from "../../explorer/unit/Faces.svelte";
  import { facesOf, flagsOf, neuronTags } from "../../explorer/unit/evidence";
  import { rolesOf, type Detail } from "../../lib/data";
  import { MODELS, depthColor } from "../../lib/models";
  import { SITE } from "../../lib/units";
  import { GROUPS, OWL, read } from "./specimens";

  // The top of a unit, as the explorer draws it: its ID, depth and tags, then its labels. The owl neuron's two sides are tabs, as there; the groups head has one row of three.
  const qwen = MODELS[OWL.model];
  const gemma = MODELS[GROUPS.model];
  let neuron = $state<Detail | null>(null);
  let head = $state<Detail | null>(null);
  let failed = $state(false);
  let side = $state(0);

  function load() {
    read(OWL).then((detail) => { neuron = detail; }, () => (failed = true));
    read(GROUPS).then((detail) => { head = detail; }, () => (failed = true));
  }
  const units = $derived(neuron && head ? [
    { at: OWL, model: qwen, detail: neuron, tags: neuronTags(flagsOf(neuron)) },
    { at: GROUPS, model: gemma, detail: head, tags: rolesOf(head.head!.roles).map((role) => ({ label: role.short, tip: role.describe })) },
  ] : null);
</script>

<Part id="labels" title="Labels" onnear={load}>
  {#snippet caption()}
    <p>Every unit is labeled with a plain description of what makes it fire, what it writes back, and for heads, what it attends to: which earlier tokens it points at.</p>
    <p>The labels were written by Claude Haiku 5.5 from a card of each unit's evidence: the reads that hold at its depth and the contexts where it fires most. The percentage is its certainty.</p>
    <p>A neuron can fire in two different directions, and each side can have a separate meaning. This neuron fires on owls in one direction and on rot in the other.</p>
  {/snippet}
  <div class="spec">
    <Swap key={units !== null}>
      {#if units}
        <div class="units">
          {#each units as { at, model, detail, tags } (at.site)}
            <div class="pg-unit" data-link-scope style:--tint={depthColor(model, at.layer)}>
              <div class="top">
                <UnitLink {at} />
                {#if tags.length}<p class="meta tags">{#each tags as tag (tag.label)}<span class="tag" data-tip={tag.tip}><span class="dot" aria-hidden="true">·</span>{tag.label}</span>{/each}</p>{/if}
              </div>
              <Faces columns={SITE[at.site].faces.map(([, name]) => name)} rows={facesOf(detail)} bind:selected={() => (at.site === "mlp" ? side : 0), (next) => (side = next)} />
            </div>
          {/each}
        </div>
      {:else}
        <div class="units">{#if failed}<p class="meta">These specimens didn't load.</p>{:else}<span class="ghost"></span><span class="ghost short"></span>{/if}</div>
      {/if}
    </Swap>
  </div>
</Part>

<style>
  .spec { display: grid; min-width: 0; }
  .units { display: grid; gap: var(--space-section); min-width: 0; }
  .top { display: grid; gap: var(--s1); }
  .tags { display: flex; flex-wrap: wrap; align-items: baseline; column-gap: var(--s2); }
  .tag { display: inline-flex; gap: var(--s2); cursor: help; }
  .dot { color: var(--ink3); }
  /* The band sits in the link above, so the first tag needs no dot before it. */
  .tag:first-child .dot { display: none; }
  .ghost { height: 240px; border-radius: var(--r-row); background: var(--wash); }
  .ghost.short { height: 160px; }
</style>
