<script lang="ts">
  import { Segmented } from "@stdlogits/ledger";
  import Picker from "./Picker.svelte";
  import { useLens } from "./lens.svelte";
  import { FAMILY_HOME, MODELS, MODEL_ORDER, kindOf, kindRank, parseSize, type ModelInfo } from "../lib/models";
  import { formatCount } from "../lib/data";

  // The model, in three rows, the same for every model: its family, its size, and how far it was trained (post-trained
  // or base, or a family's named stage). Where all three fit as Ledger's pills they are pills, a row with one option
  // a single pill; where any would run off the row (a phone), they stand as three rows of one width and height
  // (Picker.svelte). Whether they fit is measured once for every family's widest rows, so it changes with the width
  // the explorer has and never with the model picked.
  const lens = useLens();

  const listed = MODEL_ORDER.map((id) => MODELS[id]);
  // Its units a layer: neurons and attention neurons (or heads, where its attention has no gate).
  const shape = ({ layers, mlp, heads, attn, media }: ModelInfo) =>
    `${layers} layers of ${formatCount(mlp)} neurons and ${attn ? `${formatCount(attn)} attention neurons` : `${heads} heads`}${media.length ? ", with images and sound" : ""}`;
  const KIND_HINTS: Record<string, string> = {
    "Post-trained": "Trained to chat",
    Base: "Pretrained only",
  };
  const kindOption = (kind: string) => ({ value: kind, label: kind, hint: KIND_HINTS[kind] });
  const byKind = (a: ModelInfo, b: ModelInfo) => kindRank(a) - kindRank(b);

  const families = [...new Set(listed.map((model) => model.family))].map((family) => ({ value: family, label: family }));
  const kind = $derived(kindOf(lens.model));
  /** This family's sizes trained this far. */
  const sizes = $derived(listed.filter((model) => model.family === lens.model.family && kindOf(model) === kind).map((model) => ({ value: model.id, label: model.size, hint: shape(model) })));
  /** How far this family's model of this size was trained: every kind it comes in, one where there is one. */
  const kinds = $derived([...new Set(listed.filter((model) => model.family === lens.model.family && model.size === lens.model.size).sort(byKind).map(kindOf))].map(kindOption));

  function setFamily(family: string) {
    const group = listed.filter((model) => model.family === family);
    const home = FAMILY_HOME[family as ModelInfo["family"]];
    const chosen = (group.find((model) => model.id === home) ?? group.find((model) => model.labelled) ?? (family === "Pythia" ? group[group.length - 1] : group[0]))?.id;
    if (chosen) lens.setModel(chosen);
  }
  /** The other kind at the same size, or else at the nearest size there is. */
  function setKind(next: string) {
    const exact = listed.find((model) => model.family === lens.model.family && model.size === lens.model.size && kindOf(model) === next);
    if (exact) { lens.setModel(exact.id); return; }
    const size = Math.log(parseSize(lens.model.size));
    const near = listed.filter((model) => model.family === lens.model.family && kindOf(model) === next)
      .sort((a, b) => Math.abs(Math.log(parseSize(a.size)) - size) - Math.abs(Math.log(parseSize(b.size)) - size))[0];
    if (near) lens.setModel(near.id);
  }

  // ---------- whether the pills fit: each family's sizes and kinds at their widest, measured unseen

  const widest = [...new Set(listed.map((model) => model.family))].map((family) => {
    const group = listed.filter((model) => model.family === family);
    return {
      family,
      sizes: [...new Set(group.map((model) => model.size))].map((size) => ({ value: size, label: size })),
      kinds: [...new Set(group.sort(byKind).map(kindOf))].map(kindOption),
    };
  });
  const GAP = 16; // the row's gap between its sizes and kinds (--s4)
  let room = $state(0);
  let familiesNeed = $state(0);
  let sizesNeed = $state<number[]>([]);
  let kindsNeed = $state<number[]>([]);
  const measured = $derived(room > 0 && familiesNeed > 0 && sizesNeed.length === widest.length);
  const compact = $derived(measured && (familiesNeed > room || widest.some((_, i) => sizesNeed[i] + GAP + kindsNeed[i] > room)));
</script>

<div class="models" class:compact>
  <!-- The width there is, read off a line of no height, so the rows changing shape (and height) never measure again. -->
  <div class="room" aria-hidden="true" bind:clientWidth={room}></div>
  <div class="ruler" aria-hidden="true" inert>
    <div bind:clientWidth={familiesNeed}><Segmented options={families} value="" onchange={() => {}} label="" /></div>
    {#each widest as row, i (row.family)}
      <div bind:clientWidth={sizesNeed[i]}><Segmented options={row.sizes} value="" onchange={() => {}} label="" /></div>
      <div bind:clientWidth={kindsNeed[i]}><Segmented options={row.kinds} value="" onchange={() => {}} label="" /></div>
    {/each}
  </div>

  {#if compact}
    <Picker options={families} value={lens.model.family} onchange={setFamily} label="Model family" />
    <Picker options={sizes} value={lens.modelId} onchange={lens.setModel} label="Size" />
    <Picker options={kinds} value={kind} onchange={setKind} label="Training" buttons />
  {:else}
    <Segmented options={families} value={lens.model.family} onchange={setFamily} label="Model family" />
    <div class="row">
      <Segmented options={sizes} value={lens.modelId} onchange={lens.setModel} label="Size" />
      <Segmented options={kinds} value={kind} onchange={setKind} label="Training" />
    </div>
  {/if}
</div>

<style>
  .models { position: relative; justify-self: stretch; display: grid; justify-items: start; gap: var(--space-group); min-width: 0; }
  .row { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-group) var(--s4); min-width: 0; }
  /* Narrow: three rows of one width and height. */
  .compact { justify-items: stretch; }
  .room { position: absolute; inset: 0 0 auto 0; height: 0; pointer-events: none; }
  /* The unseen pills keep their full widths inside a box of none, so they never widen the page. */
  .ruler { position: absolute; top: 0; left: 0; width: 0; height: 0; overflow: hidden; visibility: hidden; pointer-events: none; }
  .ruler > div { width: max-content; }
</style>
