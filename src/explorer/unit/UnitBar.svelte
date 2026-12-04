<script lang="ts">
  import { onDestroy } from "svelte";
  import { IconButton, MorphText, Switch, fadeIn } from "@stdlogits/ledger";
  import { useLens } from "../lens.svelte";
  import { formatCount, headId, neuronId, percent, rolesOf } from "../../lib/data";
  import { reading, setDistinctive } from "../../lib/reading.svelte";
  import { setTranslate, translation } from "../../lib/translate.svelte";
  import { keys } from "../../lib/keys.svelte";
  import { bandRange } from "../../lib/models";
  import { flagsOf, neuronTags } from "./evidence";

  // The top of the unit: its ID over its depth and tags, then the tools: English, where it sits in
  // the list, previous and next, and a link to it. It stays in place while the unit below changes;
  // the ID morphs from one to the next.
  const lens = useLens();

  const noun = $derived(lens.unit === "heads" ? "head" : lens.unit === "attn" ? "attention neuron" : lens.unit === "experts" ? "expert" : "neuron");
  /** A tag: its words and tip, and where it goes when it names a unit above this one (its head, its expert). */
  interface Tag { label: string; tip: string; href?: string }
  const tags = $derived.by<Tag[]>(() => {
    if (lens.unit === "experts") {
      const expert = lens.expertDetail;
      return expert ? [
        { label: `Fires on ${percent(expert.act.rate)} of tokens`, tip: "Share of tokens where its output passes a quarter of its typical top output" },
        { label: `Chosen for ${percent(expert.act.routed)}`, tip: "Share of tokens the router sends to it" },
        { label: `Weight ${expert.act.weight.toFixed(2)}`, tip: "Its mean routing weight where it is chosen" },
        ...(expert.modes[0] >= 1 / 3 ? [{ label: "Fires on one token", tip: "A third or more of its top firings land on one token" }] : []),
      ] : [];
    }
    if (lens.unit === "attn") {
      const place = lens.attnPlace;
      const pole = lens.attnDetail?.poles.find((p) => p.detector);
      return [
        ...(place ? [{ label: `Head ${place.head}, channel ${place.channel}`, tip: `Output channel ${place.channel} of head ${place.head}, one of its ${place.width}, its gate applied`,
          href: lens.unitHref("heads", lens.layer, place.head) }] : []),
        ...(lens.attnHeadDelta === null ? [] : [lens.attnHeadDelta
          ? { label: "DeltaNet", tip: "A Gated DeltaNet layer: linear attention whose memory each head writes and forgets" }
          : { label: "Full attention", tip: "A gated full-attention layer" }]),
        ...(pole ? [{ label: "Fires on one token", tip: "Most top firings land on one token" }] : []),
      ];
    }
    if (lens.unit === "heads") {
      const row = lens.selectedHeadRow;
      const roles = row ? rolesOf(row[9]).map((role) => ({ label: role.short, tip: role.describe })) : [];
      const kvTag = (() => {
        if (lens.selectedKv === null || lens.groupSize <= 1) return [];
        const others = lens.kvPeers.filter((h) => h !== lens.selected);
        const shared = others.length === lens.headRows.length - 1
          ? `all ${others.length} other heads in this layer`
          : others.map((h) => `h${h}`).join(", ");
        return [{ label: `KV head ${lens.selectedKv}`, tip: `Grouped-query attention: shares key-value head ${lens.selectedKv} with ${shared}` }];
      })();
      const headTags = [
        ...(lens.globalLayer ? [{ label: "Global attention", tip: "Sees the whole text; other layers see the last 1,024 tokens" }] : []),
        ...(lens.isDeltaNetHead ? [{ label: "DeltaNet", tip: "Gated linear attention head with per-position write strength (β) and decay (α)" }] : []),
        ...kvTag,
      ];
      return [...headTags, ...roles];
    }
    // A base model's listed rows carry its post-trained model's flags (lib/data.ts): its tags, which are
    // measurements and not labels, come from its own detail.
    const nTags = lens.model.labelsFrom
      ? (lens.neuronDetail ? neuronTags(flagsOf(lens.neuronDetail)) : [])
      : (lens.selectedNeuronRow ? neuronTags(lens.selectedNeuronRow[5]) : []);
    const expert = lens.selectedExpert;
    if (expert?.kind === "routed") {
      const hasPage = lens.index?.id === lens.modelId && !!lens.index.experts;
      return [{ label: `Expert ${expert.expert}`, tip: `Routed expert ${expert.expert} of ${expert.total} (neuron ${expert.local} of ${expert.width} in this expert)`,
        ...(hasPage ? { href: lens.unitHref("experts", lens.layer, expert.expert) } : {}) }, ...nTags];
    }
    if (expert?.kind === "shared") {
      return [{ label: "Shared expert", tip: `Always-on shared expert (neuron ${expert.local} of ${expert.width}), scaled by this layer's shared expert gate` }, ...nTags];
    }
    return lens.isSharedNeuron
      ? [{ label: "Shared expert", tip: "Always-on shared expert neuron, scaled by this layer's shared expert gate" }, ...nTags]
      : nTags;
  });
  // Across a pruning (neuron-lens findings §20): a pruned model's neuron or head names its parent, a parent's its child or
  // that it was cut. Heads stayed one-for-one in the same layers and indices.
  const lineage = $derived.by(() => {
    const place = lens.lineagePlace;
    if (!place) return null;
    const [child, parent] = place.role === "parent" ? [lens.model.name, place.model.name] : [place.model.name, lens.model.name];
    const pruned = `${child} was pruned from ${parent}.`;
    if (place.unit === "heads" && place.head !== null) {
      const id = headId(lens.layer, place.head);
      const tip = `${pruned} Heads stayed one-for-one in the same layers and indices.`;
      return place.role === "parent"
        ? { text: `From ${place.model.name} `, id, href: place.href, go: null, tip }
        : { text: `Kept in ${place.model.name} as `, id, href: place.href, go: null, tip };
    }
    const sure = place.status === "identified";
    const id = place.neuron === null ? "" : neuronId(lens.layer, place.neuron);
    if (place.status === "cut") return { text: `Cut from ${place.model.name}`, tip: `${pruned} It didn't keep this neuron.` };
    if (place.status === "near-silent") {
      return place.role === "parent"
        ? { text: `From ${place.model.name}, near-silent`, tip: `${pruned} Its near-silent neurons match ${parent}'s as a group, not one by one.` }
        : { text: `Kept in ${place.model.name} or cut`, tip: `${pruned} It kept some of this layer's near-silent neurons and cut the rest; which ones isn't traced.` };
    }
    const how = sure ? "matched by their weights, and how the two fire or what they write agrees"
      : "matched by their weights alone; how the two fire and what they write don't confirm it yet";
    return place.role === "parent"
      ? { text: `${sure ? "From" : "Likely from"} ${place.model.name} `, id, href: place.href, go: [place.model.id, place.neuron] as const,
          tip: `${pruned} Its ${sure ? "" : "likeliest "}neuron there, ${how}.` }
      : { text: `${sure ? "Kept" : "Likely kept"} in ${place.model.name} as `, id, href: place.href, go: [place.model.id, place.neuron] as const,
          tip: `${pruned} This neuron's ${sure ? "" : "likeliest "}counterpart there, ${how}.` };
  });

  const prev = $derived(lens.stepTo(-1));
  const next = $derived(lens.stepTo(1));
  const where = $derived(lens.position >= 0 ? `${formatCount(lens.position + 1)} / ${formatCount(lens.order.length)}` : "");

  let copied = $state(false);
  let timer = 0;
  async function copy() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      copied = true;
      clearTimeout(timer);
      timer = window.setTimeout(() => (copied = false), 1600);
    } catch { /* clipboard blocked: the address bar still has the link */ }
  }
  onDestroy(() => clearTimeout(timer));
</script>

<header class="bar">
  <div class="name">
    <h2 id="unit-title"><MorphText text={lens.selectedId ?? ""} /></h2>
    <p class="meta tags">
      <!-- svelte-ignore a11y_no_noninteractive_tabindex --><span class="band" tabindex="0" data-tip={lens.band.summary} data-tip-title={bandRange(lens.band)}><MorphText text={lens.band.name} numbers={false} /></span>
      {#each tags as tag (tag.label)}
        {#if tag.href}<span class="tag up" in:fadeIn><span class="dot" aria-hidden="true">·</span><a href={tag.href} data-tip={tag.tip}>{tag.label}</a></span>
        {:else}<!-- svelte-ignore a11y_no_noninteractive_tabindex --><span class="tag" tabindex="0" data-tip={tag.tip} in:fadeIn><span class="dot" aria-hidden="true">·</span>{tag.label}</span>{/if}
      {/each}
      {#if lineage}<span class="tag lineage" data-tip={lineage.tip} in:fadeIn><span class="dot" aria-hidden="true">·</span>{lineage.text}{#if lineage.href}<a href={lineage.href} onclick={() => { if (lineage.go && lineage.go[1] !== null) lens.carrySide(lineage.go[0], lens.layer, lineage.go[1]); }}>{lineage.id}</a>{/if}</span>{/if}
    </p>
  </div>
  <div class="tools">
    <Switch checked={reading.distinctive} onchange={setDistinctive} label="Distinctive" hint="Score each read against the layer's other units, so what they all share drops out" />
    <Switch checked={translation.on} onchange={setTranslate} label="English" hint="Show text in other languages in English" />
    <span class="gap" aria-hidden="true"></span>
    {#if where}<span class="meta where" data-tip={keys.on ? "Its place in this list (j, k to step)" : "Its place in this list"}><span aria-hidden="true"><MorphText text={where} /></span><span class="sr-only">{lens.position + 1} of {lens.order.length}</span></span>{/if}
    <IconButton icon="up" label={`Previous ${noun}`} href={prev === null ? undefined : lens.unitHref(lens.unit, lens.layer, prev)} replace disabled={prev === null} />
    <IconButton icon="down" label={`Next ${noun}`} href={next === null ? undefined : lens.unitHref(lens.unit, lens.layer, next)} replace disabled={next === null} />
    <IconButton icon={copied ? "check" : "link"} label={copied ? "Link copied" : "Copy link"} onclick={copy} />
  </div>
</header>

<style>
  .bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--space-item); min-width: 0; }
  .name { display: grid; gap: var(--s1); min-width: 0; }
  h2 { font: var(--type-heading); letter-spacing: -0.02em; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
  /* Each tag's dot hangs in the gap before it, so a tag that wraps to the start of a line leaves its dot clipped off
     at the edge (4 px in, clear of a focus ring) rather than opening the line with it. */
  .tags { display: flex; flex-wrap: wrap; align-items: baseline; column-gap: var(--s4); clip-path: inset(-6px -6px -6px -4px); }
  .tag { position: relative; display: inline-flex; cursor: help; }
  .tag > .dot { position: absolute; left: -10px; }
  .band, .where { cursor: help; }
  .dot { color: var(--ink3); }
  .tag.up { cursor: pointer; }
  .lineage a, .up a { text-decoration: underline; text-decoration-color: var(--wash2); text-decoration-thickness: 2px; text-underline-offset: 4px; transition: color var(--fast) var(--ease), text-decoration-color var(--fast) var(--ease); }
  @media (hover: hover) { .lineage a:hover, .up a:hover { color: var(--ink); text-decoration-color: var(--ink3); } }
  .tools { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s2); }
  .gap { width: var(--s2); }
  .where { margin-right: var(--s1); }
  /* Narrow, the switches take a row and the place in the list, previous, next and the link the next, together, rather
     than the link wrapping onto a row of its own. */
  @container unit (max-width: 600px) {
    .tools { flex: 1 1 100%; row-gap: 0; }
    .gap { flex-basis: 100%; width: auto; height: 0; }
    .where { margin-right: auto; }
  }
</style>
