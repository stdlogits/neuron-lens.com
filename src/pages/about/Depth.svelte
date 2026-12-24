<script lang="ts">
  import Part from "../Part.svelte";
  import Picker from "../../explorer/Picker.svelte";
  import { Segmented, Swap, Tabs, glide } from "@stdlogits/logprob";
  import { loadIndex, percent, type LayerMeta } from "../../lib/data";
  import { MODELS, MODEL_ORDER, bandOf, bandRange, depthColor, kindOf, type ModelId, type ModelInfo } from "../../lib/models";

  // The depth ramp itself: one bar a layer, coloured by depth and as tall as the labeller's mean
  // confidence in its neurons' labels, grouped into the model's bands. Pointing at a layer (or
  // choosing a band below) slides the band's wash under it and says what reading there is like.
  // The bars are pointer shortcuts into the explorer; keyboards go by the band tabs and their link.
  let modelId = $state<ModelId>("qwen3-8b");
  const model = $derived(MODELS[modelId]);
  // The labelled models (the bars are the labeller's confidence), picked as the explorer picks them:
  // the family, then its size.
  const labelled = MODEL_ORDER.map((id) => MODELS[id]).filter((m) => m.labelled && !m.labelsFrom);
  const families = [...new Set(labelled.map((m) => m.family))].map((family) => ({ value: family, label: family }));
  /** A model's size, and its kind too where its family has two of that size (Gemma 4 12B). */
  const sized = (m: ModelInfo) => (labelled.some((n) => n !== m && n.family === m.family && n.size === m.size) ? `${m.size} ${kindOf(m).toLowerCase()}` : m.size);
  const sizes = $derived(labelled.filter((m) => m.family === model.family).map((m) => ({ value: m.id, label: sized(m) })));
  const setFamily = (family: string) => { const first = labelled.find((m) => m.family === family); if (first) modelId = first.id; };
  // Where the pills would run off the row (a phone), they stand as the explorer's narrow pickers (Picker.svelte), measured
  // unseen for every family's sizes, so it changes with the width there is and never with the model picked.
  const everySize = families.map(({ value }) => labelled.filter((m) => m.family === value).map((m) => ({ value: m.id, label: sized(m) })));
  let room = $state(0);
  let familiesNeed = $state(0);
  let sizesNeed = $state<number[]>([]);
  const compact = $derived(room > 0 && familiesNeed > 0 && (familiesNeed > room || sizesNeed.some((need) => need > room)));

  let chosen = $state<Record<ModelId, string>>({ "qwen3-8b": "association", "gemma-4-12b": "association" });
  const band = $derived(model.bands.find((b) => b.key === chosen[modelId]) ?? model.bands[0]);
  const choose = (key: string) => { chosen[modelId] = key; };

  let wanted = $state(false);
  let layers = $state<Partial<Record<ModelId, LayerMeta[]>>>({});
  let failed = $state(false);
  $effect(() => {
    const id = modelId;
    if (!wanted || layers[id]) return;
    loadIndex(id).then((index) => { layers[id] = index.layerMeta; }, () => { failed = true; });
  });

  const isLens = (read: string) => /lens/.test(read);
  const tabs = $derived(model.bands.map((b) => ({ value: b.key, label: b.short, hint: `${b.name}, ${bandRange(b)}` })));
</script>

<Part id="depth" title="Depth" onnear={() => (wanted = true)}>
  {#snippet caption()}
    <p>No one kind of evidence works everywhere. Each model's layers fall into bands by which read its labels rest on: at each depth, the read two raters found most coherent, blind to the lens.</p>
    <p>In sensory layers, the stream is mostly the input token, so the S-lens reads what drives an MLP neuron: the literal token.</p>
    <p>In association layers, the R-lens reads what drives it, but often as a concept associated with what it fires on, a style or a script, rather than those tokens: read it beside the firings.</p>
    <p>In workspace layers, the R-lens reads both sides as concepts. Many MLP neurons there respond to wider context, and no single token says much about them: read the lenses alongside the firings.</p>
    <p>In motor layers, what an MLP neuron writes often reads as the next word. At every depth the R-lens reads its write: what pushing the neuron makes the model say.</p>
  {/snippet}
  <div class="spec">
    <div class="pick" class:compact>
      <div class="room" aria-hidden="true" bind:clientWidth={room}></div>
      <div class="ruler" aria-hidden="true" inert>
        <div bind:clientWidth={familiesNeed}><Segmented options={families} value="" onchange={() => {}} label="" /></div>
        {#each everySize as options, i (i)}<div bind:clientWidth={sizesNeed[i]}><Segmented {options} value="" onchange={() => {}} label="" /></div>{/each}
      </div>
      {#if compact}
        <Picker options={families} value={model.family} onchange={setFamily} label="Model family" />
        {#if sizes.length > 1}<Picker options={sizes} value={modelId} onchange={(id) => (modelId = id as ModelId)} label="Size" />{/if}
      {:else}
        <Segmented options={families} value={model.family} onchange={setFamily} label="Model family" />
        {#if sizes.length > 1}<Segmented options={sizes} value={modelId} onchange={(id) => (modelId = id)} label="Size" />{/if}
      {/if}
    </div>
    <div class="figure">
      <Swap key={modelId}>
        {#if layers[modelId]}
          <div class="ramp" style:--n={model.layers} use:glide={".span.on"}>
            {#each model.bands as b (b.key)}<span class="span" class:on={b.key === band.key} style:grid-column="{b.first + 1} / {b.last + 2}"></span>{/each}
            {#each layers[modelId] ?? [] as meta (meta.layer)}
              {@const inBand = bandOf(model, meta.layer).key === band.key}
              {@const conf = meta.stats?.conf ?? 0}
              <a
                class="col"
                class:in={inBand}
                href="/{modelId}/L{meta.layer}"
                tabindex="-1"
                style:grid-column={meta.layer + 1}
                style:--c={depthColor(model, meta.layer)}
                style:--h={conf}
                style:--d="{meta.layer * 16}ms"
                aria-label="Layer {meta.layer}: the labeller {percent(conf)} sure on average"
                data-tip-title="Layer {meta.layer}"
                data-tip="Mean label confidence: {percent(conf)}"
                onpointerenter={() => choose(bandOf(model, meta.layer).key)}
              ><i></i></a>
            {/each}
          </div>
        {:else}
          <div class="ramp waiting">{#if failed}<p class="meta">The layers didn't load.</p>{/if}</div>
        {/if}
      </Swap>
      <p class="axis meta" aria-hidden="true"><span>Layer 0</span><span>{model.layers - 1}</span></p>
    </div>
    <Tabs options={tabs} value={band.key} onchange={choose} label="Depth" />
    <Swap key="{modelId}:{band.key}">
      <div class="band" style:--tint={depthColor(model, Math.round((band.first + band.last) / 2))}>
        <p class="name">{band.name}<span class="meta">{bandRange(band)}</span></p>
        <p class="lead">{band.summary}</p>
        <div class="trust">
          {#each [{ half: "What drives it", read: band.drives }, { half: "What it writes", read: band.writes }] as cell (cell.half)}
            <div class="cell">
              <p class="meta">{cell.half}</p>
              <p><b class="read" class:lens={isLens(cell.read[0])}>{cell.read[0]}</b> {cell.read[1]}</p>
            </div>
          {/each}
        </div>
        <a class="prose-link open" href="/{modelId}/L{band.first}">Open layer {band.first}</a>
      </div>
    </Swap>
  </div>
</Part>

<style>
  .spec { display: grid; justify-items: stretch; gap: var(--space-item); min-width: 0; }
  .pick { position: relative; display: grid; justify-items: start; gap: var(--s2); max-width: 100%; min-width: 0; }
  .compact { justify-items: stretch; }
  .room { position: absolute; inset: 0 0 auto 0; height: 0; pointer-events: none; }
  /* The unseen pills keep their full widths inside a box of none, so they never widen the page. */
  .ruler { position: absolute; top: 0; left: 0; width: 0; height: 0; overflow: hidden; visibility: hidden; pointer-events: none; }
  .ruler > div { width: max-content; }
  .figure { display: grid; gap: var(--s2); min-width: 0; }
  .ramp {
    --glide-bg: var(--wash);
    --glide-radius: var(--r-col);
    display: grid;
    grid-template-columns: repeat(var(--n), minmax(0, 1fr));
    height: 176px;
  }
  .waiting { border-radius: var(--r-box); background: var(--wash); place-items: center; }
  .span { grid-row: 1; pointer-events: none; }
  .col { grid-row: 1; display: flex; align-items: flex-end; justify-content: center; min-width: 0; padding: var(--s2) 0; border-radius: var(--r-col); }
  .col i {
    display: block;
    width: 62%;
    height: max(3px, calc(var(--h) * 100%));
    border-radius: 2px;
    background: var(--c);
    opacity: 0.4;
    transform-origin: bottom;
    transition: opacity var(--glide) var(--ease);
  }
  .col.in i { opacity: 1; }
  @media (hover: hover) { .col:hover i { opacity: 1; } }
  .col:focus-visible { outline-offset: -2px; }
  /* The bars grow in, 16 ms apart, as the ramp comes into view and whenever the model changes. */
  :global(.rv-in) .col i { animation: grow var(--glide) var(--ease) backwards; animation-delay: var(--d); }
  @keyframes grow { from { transform: scaleY(0); } }
  .axis { display: flex; justify-content: space-between; }
  .band { display: grid; justify-items: start; gap: var(--s2); max-width: 72ch; }
  .name { display: flex; align-items: baseline; gap: var(--s3); font: var(--type-label); }
  .lead { font: var(--type-lead); }
  .trust { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--s3) var(--s5); width: 100%; margin-top: var(--s2); }
  .cell { display: grid; align-content: start; gap: var(--s1); color: var(--ink2); }
  .read { display: inline-block; margin-right: var(--s1); padding: 0 var(--s2); border-radius: var(--r-chip); background: var(--wash); color: var(--ink); font: var(--type-control); line-height: 24px; }
  .read.lens { background: color-mix(in oklch, var(--tint) 14%, var(--paper)); }
  .open { margin-top: var(--s2); font: var(--type-control); }
  @media (max-width: 600px) { .ramp { height: 128px; } .col i { width: 72%; } .trust { grid-template-columns: minmax(0, 1fr); } }
  @media (prefers-reduced-motion: reduce) { :global(.rv-in) .col i { animation: none; } }
</style>
