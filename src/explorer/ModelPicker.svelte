<script lang="ts">
  import { Segmented } from "@stdlogits/logprob";
  import Picker from "./Picker.svelte";
  import { useLens } from "./lens.svelte";
  import { FAMILY_HOME, MODELS, MODEL_ORDER, kindOf, kindRank, parseSize, type ModelId, type ModelInfo } from "../lib/models";
  import { formatCount } from "../lib/data";
  import { ATTENTION_SITES, totalOf } from "../lib/units";

  // The model, in three rows, the same for every model: its family, its size, and how far it was trained (post-trained
  // or base, or a family's named stage). Where all three fit as Logprob's pills they are pills, a row with one option
  // a single pill; where any would run off the row (a phone), they stand as three rows of one width and height
  // (Picker.svelte). Whether they fit is measured once for every family's widest rows, so it changes with the width
  // the explorer has and never with the model picked.
  const lens = useLens();

  const listed = MODEL_ORDER.map((id) => MODELS[id]);
  // Its neurons: a layer's MLP's (each layer has as many), and every layer's attention's.
  const shape = (model: ModelInfo) =>
    `${model.layers} layers of ${formatCount(model.mlp)} MLP neurons, ${formatCount(ATTENTION_SITES.reduce((sum, site) => sum + totalOf(model, site), 0))} attention neurons${model.media.length ? ", with images and sound" : ""}`;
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

  /** The model a family opens at. */
  function homeOf(family: string): ModelId | undefined {
    const group = listed.filter((model) => model.family === family);
    const home = FAMILY_HOME[family as ModelInfo["family"]];
    return (group.find((model) => model.id === home) ?? group.find((model) => model.labelled) ?? (family === "Pythia" ? group[group.length - 1] : group[0]))?.id;
  }
  /** The other kind at the same size, or else at the nearest size there is. */
  function kindModel(next: string): ModelId | undefined {
    const exact = listed.find((model) => model.family === lens.model.family && model.size === lens.model.size && kindOf(model) === next);
    if (exact) return exact.id;
    const size = Math.log(parseSize(lens.model.size));
    return listed.filter((model) => model.family === lens.model.family && kindOf(model) === next)
      .sort((a, b) => Math.abs(Math.log(parseSize(a.size)) - size) - Math.abs(Math.log(parseSize(b.size)) - size))[0]?.id;
  }
  function setFamily(family: string) {
    const chosen = homeOf(family);
    if (chosen) lens.setModel(chosen);
  }
  function setKind(next: string) {
    const chosen = kindModel(next);
    if (chosen) lens.setModel(chosen);
  }

  // ---------- reading ahead: a model's files are asked for once its pill is pointed at (the pointer resting there),
  // focused or pressed, so they are in hand or on their way when it is chosen; a menu's options (a phone) have only
  // their builds' manifests asked for as it opens, since which one will be chosen isn't known. A viewer who has asked
  // their browser to save data gets only what a press asks for.
  const saving = !!(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;

  /** The model a pill would choose, by its row and its place in it. */
  function modelAt(target: EventTarget | null): ModelId | undefined {
    const button = (target as Element | null)?.closest?.("button");
    const group = button?.closest("[role=group]");
    if (!button || !group) return undefined;
    const at = [...group.querySelectorAll("button")].indexOf(button as HTMLButtonElement);
    const row = group.getAttribute("aria-label");
    return row === "Model family" ? homeOf(families[at]?.value ?? "") : row === "Size" ? sizes[at]?.value : row === "Training" ? kindModel(kinds[at]?.value ?? "") : undefined;
  }
  // The models a press away (each family's first, this family's sizes and kinds): their builds' manifests, a few kB
  // each, are asked for once the page is idle, so a model chosen later starts at its files and not at its build. Not
  // where the viewer has asked their browser to save data.
  $effect(() => {
    const near = [...families.map((option) => homeOf(option.value)), ...sizes.map((option) => option.value), ...kinds.map((option) => kindModel(option.value))];
    if (saving) return;
    const idle = window.requestIdleCallback ?? ((run: () => void) => window.setTimeout(run, 2000));
    const handle = idle(() => { for (const id of near) if (id) lens.warmBuild(id); }, { timeout: 5000 });
    return () => (window.cancelIdleCallback ?? window.clearTimeout)(handle);
  });
  let picker = $state<HTMLElement>();
  $effect(() => {
    if (!picker) return;
    let rest = 0;
    const over = (event: PointerEvent) => {
      clearTimeout(rest);
      const model = event.pointerType === "mouse" && !saving ? modelAt(event.target) : undefined;
      if (model) rest = window.setTimeout(() => lens.warm(model), 100);
    };
    const out = () => clearTimeout(rest);
    const press = (event: Event) => {
      const model = modelAt(event.target);
      if (model) lens.warm(model);
      if (!(event.target instanceof HTMLSelectElement)) return;
      const family = event.target.getAttribute("aria-label") === "Model family";
      for (const option of family ? families : sizes) { const id = family ? homeOf(option.value) : (option.value as ModelId); if (id) lens.warmBuild(id); }
    };
    picker.addEventListener("pointerover", over);
    picker.addEventListener("pointerout", out);
    picker.addEventListener("pointerdown", press);
    picker.addEventListener("focusin", press);
    return () => {
      clearTimeout(rest);
      picker?.removeEventListener("pointerover", over);
      picker?.removeEventListener("pointerout", out);
      picker?.removeEventListener("pointerdown", press);
      picker?.removeEventListener("focusin", press);
    };
  });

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

<div class="models" class:compact bind:this={picker}>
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
