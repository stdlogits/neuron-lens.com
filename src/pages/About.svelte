<script lang="ts">
  import "./pages.css";
  import Units from "./about/Units.svelte";
  import Labels from "./about/Labels.svelte";
  import Media from "./about/Media.svelte";
  import Firings from "./about/Firings.svelte";
  import Lenses from "./about/Lenses.svelte";
  import Columns from "./about/Columns.svelte";
  import Numbers from "./about/Numbers.svelte";
  import Depth from "./about/Depth.svelte";
  import Languages from "./about/Languages.svelte";
  import { reveal } from "./reveal";
  import { APPLE, BRITISH, GROUPS, INDUCTION, OWL } from "./about/specimens";
  import { COVERAGE, MODELS, MODEL_ORDER, attnTotal, queryTotal } from "../lib/models";
  import { formatCount } from "../lib/data";
  import { ensureTerms, translation } from "../lib/translate.svelte";

  // What Neuron Lens shows and how far to trust it, for a reader who knows AI but not interpretability,
  // told through real units from the catalog. First what neurons and heads are, then a walk through
  // what a unit's view shows, drawn with the explorer's own pieces: labels, images and sound, firings,
  // the lenses that read the weights, the evidence in its columns, numbers. Then how far to trust it:
  // depth, and other languages. Each specimen opens in the explorer.
  const neurons = MODEL_ORDER.reduce((sum, id) => sum + MODELS[id].layers * MODELS[id].mlp, 0);
  const heads = MODEL_ORDER.reduce((sum, id) => sum + (MODELS[id].totalHeads ?? MODELS[id].layers * MODELS[id].heads), 0);
  const channels = MODEL_ORDER.reduce((sum, id) => sum + attnTotal(MODELS[id]), 0);
  const slots = MODEL_ORDER.reduce((sum, id) => sum + queryTotal(MODELS[id]), 0);
  // Images and sound appear where the media specimen's model has them in its build (Gemma 4 12B).
  const media = MODELS[APPLE.model].media.length > 0;
  const figures = [
    { value: formatCount(neurons), label: "neurons" },
    { value: formatCount(heads), label: "heads" },
    ...(channels ? [{ value: formatCount(channels), label: "attention neurons" }] : []),
    ...(slots ? [{ value: formatCount(slots), label: "query neurons" }] : []),
    { value: "15 million", label: "tokens of text" },
    ...(media ? [{ value: "50,000", label: "images" }, { value: "50,000", label: "sounds" }] : []),
  ];

  $effect(() => { document.title = "About · Neuron Lens"; });
  // With English on, the terms of the models its specimens come from load, and no others: no other model's words show.
  const specimenModels = [...new Set([OWL, APPLE, INDUCTION, GROUPS, BRITISH].map((s) => s.model))];
  $effect(() => { if (translation.on) for (const id of specimenModels) void ensureTerms(id); });
</script>

<article class="pg">
  <header class="pg-hero" use:reveal>
    <h1>About</h1>
    <p class="pg-lead">Neuron Lens shows what each neuron and attention head inside {COVERAGE} responds to and what it makes the model say. This page explains how they work.</p>
    <p class="figures">{#each figures as figure (figure.label)}<span><b>{figure.value}</b> {figure.label}</span>{/each}</p>
  </header>

  <Units />
  <Labels />
  {#if media}<Media />{/if}
  <Firings />
  <Lenses />
  <Columns />
  <Numbers />
  <Depth />
  <Languages />

  <footer class="end" use:reveal>
    <a class="pg-go" href="/">Open the explorer</a>
    <a class="prose-link" href="https://github.com/stdlogits/neuron-lens" rel="external noreferrer">Research and findings</a>
    <a class="prose-link" href="/credits">Credits</a>
  </footer>
</article>

<style>
  .figures { display: flex; flex-wrap: wrap; gap: var(--s1) var(--s5); color: var(--ink3); font: var(--type-small); }
  .figures b { color: var(--ink); font-weight: 600; font-variant-numeric: tabular-nums; }
  .end { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s5); }
</style>
