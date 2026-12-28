<script lang="ts">
  import Part from "../Part.svelte";
  import UnitLink from "./UnitLink.svelte";
  import { Swap } from "@stdlogits/logprob";
  import Contexts from "../../explorer/unit/Contexts.svelte";
  import type { Pole } from "../../lib/data";
  import { MODELS, depthColor } from "../../lib/models";
  import { GROUPS, GROUPS_FIRINGS, OWL, read } from "./specimens";

  // Where a unit fires, as the explorer draws it: the owl side's top firings with the token it fired
  // on marked, and the groups head's, which also mark the token it looked back at.
  const qwen = MODELS[OWL.model];
  const gemma = MODELS[GROUPS.model];
  let owl = $state<Pole | null>(null);
  let groups = $state<Pole | null>(null);
  let failed = $state(false);

  /** These of a side's firings alone. */
  const only = (pole: Pole, which: number[]): Pole =>
    ({ ...pole, contexts: which.map((i) => pole.contexts[i]).filter(Boolean), elsewhere: pole.elsewhere && { ...pole.elsewhere, at: which.map((i) => pole.elsewhere!.at?.[i] ?? null) } });
  function load() {
    read(OWL).then(({ poles }) => { owl = only(poles[0], [0, 1, 2]); }, () => (failed = true));
    read(GROUPS).then(({ poles }) => { groups = only(poles[0], GROUPS_FIRINGS); }, () => (failed = true));
  }
</script>

<Part id="firings" title="Where it fires" onnear={load}>
  {#snippet caption()}
    <p>The most direct pieces of evidence are the passages where a unit fires the hardest out of 15 million tokens of data. The token where it fired is highlighted, as are where the heads attended to.</p>
  {/snippet}
  <div class="spec">
    <Swap key={owl !== null && groups !== null}>
      {#if owl && groups}
        <div class="units">
          <div class="unit" style:--tint={depthColor(qwen, OWL.layer)}><UnitLink at={OWL} /><Contexts side={owl} site="mlp" /></div>
          <div class="unit" style:--tint={depthColor(gemma, GROUPS.layer)}><UnitLink at={GROUPS} /><Contexts side={groups} site="head" /></div>
        </div>
      {:else}
        <div class="units">{#if failed}<p class="meta">These specimens didn't load.</p>{:else}<span class="ghost"></span><span class="ghost"></span>{/if}</div>
      {/if}
    </Swap>
  </div>
</Part>

<style>
  .spec { display: grid; min-width: 0; }
  .units { display: grid; gap: var(--space-section); min-width: 0; }
  .unit { display: grid; gap: var(--s3); min-width: 0; }
  .ghost { height: 200px; border-radius: var(--r-row); background: var(--wash); }
</style>
