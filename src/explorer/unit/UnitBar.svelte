<script lang="ts">
  import { onDestroy, untrack } from "svelte";
  import { IconButton, MorphText, Switch, fadeIn } from "@stdlogits/logprob";
  import { useLens } from "../lens.svelte";
  import { waiting } from "../hold.svelte";
  import { attnId, formatCount, headId, neuronId, percent, queryId, rolesOf } from "../../lib/data";
  import { reading, setDistinctive } from "../../lib/reading.svelte";
  import { setTranslate, translation } from "../../lib/translate.svelte";
  import { keys } from "../../lib/keys.svelte";
  import { bandRange, deltaNetAt, headLetter } from "../../lib/models";
  import { flagsOf, neuronTags } from "./evidence";

  // The top of the unit: its ID over its depth and tags, then the tools: English, where it sits in
  // the list, previous and next, and a link to it. It stays in place while the unit below changes;
  // the ID morphs from one to the next.
  const lens = useLens();
  /** Whether the unit under the bar is this place's (or failed to load), and no longer the last one's; and whether
   * the last one, still under it, has gone faint (a long wait). */
  let { known, faint }: { known: boolean; faint: boolean } = $props();

  const noun = $derived(lens.unit === "heads" ? `${headLetter(lens.model, lens.layer)} head` : lens.unit === "attn" ? "OV neuron" : lens.unit === "query" ? "QK neuron" : lens.unit === "experts" ? "expert" : "MLP neuron");
  /** A tag: its words and tip, and where it goes when it names a unit above this one (its head, its expert). */
  interface Tag { label: string; tip: string; href?: string }
  const tags = $derived.by<Tag[]>(() => {
    if (lens.unit === "experts") {
      const expert = lens.expertDetail;
      return expert ? [
        { label: `Fires on ${percent(expert.act.rate)} of tokens`, tip: "Output past a quarter of its peak" },
        { label: `Chosen for ${percent(expert.act.routed)}`, tip: "Routed share" },
        { label: `Weight ${expert.act.weight.toFixed(2)}`, tip: "Mean routing weight" },
      ] : [];
    }
    if (lens.unit === "attn") {
      const place = lens.attnPlace;
      return [
        ...(place ? [{ label: `${headLetter(lens.model, lens.layer)} head ${place.head}, channel ${place.channel}`, tip: `Channel ${place.channel} of ${place.width}`,
          href: lens.unitHref("heads", lens.layer, place.head) }] : []),
        ...(lens.attnHeadDelta === null ? [] : [lens.attnHeadDelta
          ? { label: "DeltaNet", tip: "Linear attention with memory" }
          : { label: "Full attention", tip: "Gated" }]),
      ];
    }
    if (lens.unit === "query") {
      // Its key head, a QK head (whose own address opens its QK neurons; the first V head reading it shows it whole) and
      // channel; that it is a DeltaNet's; and where its convolution reads each side, on the pole shown.
      const place = lens.queryPlace, pole = lens.queryDetail?.poles[lens.side];
      const readers = place ? place.readers.map((h) => headId(lens.model, lens.layer, h)).join(", ") : "";
      return [
        ...(place ? [{ label: `QK head ${place.key}, channel ${place.channel}`, tip: `Channel ${place.channel} of ${place.width}, read by ${readers}`,
          href: lens.unitHref("heads", lens.layer, place.readers[0]) }] : []),
        { label: "DeltaNet", tip: "Linear attention with memory" },
        ...(pole ? [{ label: `Key ${pole.k.lag === 0 ? "at its token" : `${pole.k.lag} back`}, query ${pole.q.lag === 0 ? "at its token" : `${pole.q.lag} back`}`, tip: "Its convolution's largest tap, each side" }] : []),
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
          : others.map((h) => headId(lens.model, lens.layer, h)).join(", ");
        // A V head's keys and queries are its QK head's; a Q head's keys and values its KV head's.
        return [{ label: `${deltaNetAt(lens.model, lens.layer) ? "QK" : "KV"} head ${lens.selectedKv}`, tip: `Shared with ${shared}` }];
      })();
      const headTags = [
        ...(lens.globalLayer ? [{ label: "Global attention", tip: "Sees the whole text" }] : []),
        ...(lens.isDeltaNetHead ? [{ label: "DeltaNet", tip: "Linear attention with memory" }] : []),
        ...kvTag,
      ];
      return [...headTags, ...roles];
    }
    // A borrower's listed rows carry its sibling's flags (lib/data.ts): its tags, which are
    // measurements and not labels, come from its own detail. So do any neuron's whose detail is in before its
    // layer's rows are (the same flags, read from a few kB in place of the layer's megabyte).
    const nTags = lens.model.labelsFrom || !lens.selectedNeuronRow
      ? (lens.neuronDetail ? neuronTags(flagsOf(lens.neuronDetail)) : [])
      : neuronTags(lens.selectedNeuronRow[5]);
    const expert = lens.selectedExpert;
    if (expert?.kind === "routed") {
      const hasPage = lens.index?.id === lens.modelId && !!lens.index.experts;
      return [{ label: `Expert ${expert.expert}, channel ${expert.local}`, tip: `Channel ${expert.local} of ${expert.width}`,
        ...(hasPage ? { href: lens.unitHref("experts", lens.layer, expert.expert) } : {}) }, ...nTags];
    }
    if (expert?.kind === "shared") {
      return [{ label: `Shared expert, channel ${expert.local}`, tip: `Always on; channel ${expert.local} of ${expert.width}` }, ...nTags];
    }
    return lens.isSharedNeuron
      ? [{ label: "Shared expert", tip: "Always on" }, ...nTags]
      : nTags;
  });
  // Across a pruning (neuron-lens findings §20): a pruned model's unit names its parent, a parent's its child or that it
  // was cut. Heads stayed one-for-one in the same layers and indices, and so did their OV and QK neurons.
  const lineage = $derived.by(() => {
    const place = lens.lineagePlace;
    if (!place) return null;
    const [child, parent] = place.role === "parent" ? [lens.model.name, place.model.name] : [place.model.name, lens.model.name];
    const pruned = `${child} was pruned from ${parent}.`;
    if (place.unit === "heads" && place.head !== null) {
      const id = headId(lens.model, lens.layer, place.head);
      const tip = pruned;
      return place.role === "parent"
        ? { text: `From ${place.model.name} `, id, href: place.href, go: null, tip }
        : { text: `Kept in ${place.model.name} as `, id, href: place.href, go: null, tip };
    }
    const sure = place.status === "identified";
    const id = place.neuron === null ? "" : (place.unit === "attn" ? attnId : place.unit === "query" ? queryId : neuronId)(lens.layer, place.neuron);
    if (place.status === "cut") return { text: `Cut from ${place.model.name}`, tip: pruned };
    if (place.status === "near-silent") {
      return place.role === "parent"
        ? { text: `From ${place.model.name}, near-silent`, tip: `${pruned} Matched as a group.` }
        : { text: `Kept in ${place.model.name} or cut`, tip: `${pruned} Not traced one by one.` };
    }
    const tip = sure ? pruned : `${pruned} Matched by weights alone.`;
    const go = place.unit === "neurons" ? ([place.model.id, place.neuron] as const) : null;
    return place.role === "parent"
      ? { text: `${sure ? "From" : "Likely from"} ${place.model.name} `, id, href: place.href, go, tip }
      : { text: `${sure ? "Kept" : "Likely kept"} in ${place.model.name} as `, id, href: place.href, go, tip };
  });

  // The tags, a pruned pair's counterpart and the place in the list stay the last unit's (faint once the unit under
  // them is), until this one's are known, and change once: they come from its record, its row, its layer's heads, its
  // lineage and its layer's list, which arrive one after another, and each would leave and come back by itself.
  const tagsKnown = $derived(known);
  let lastTags: Tag[] = [];
  const shownTags = $derived.by(() => (tagsKnown ? (lastTags = tags) : lastTags));
  // The depth band's name leads the tags and changes with them: a shorter or longer one by itself moves the tools
  // between the bar's rows, under a unit that is still the last one.
  let lastBand = untrack(() => lens.band);
  const shownBand = $derived.by(() => (tagsKnown ? (lastBand = lens.band) : lastBand));
  const lineageKnown = $derived(tagsKnown && (lens.selected === null || !["neurons", "attn", "query"].includes(lens.unit) || !(lens.model.prunedFrom ?? lens.model.prunedInto) || lens.lineage?.key === lens.neuronKey));
  let lastLineage: typeof lineage = null;
  const shownLineage = $derived.by(() => (lineageKnown ? (lastLineage = lineage) : lastLineage));
  const lineageWait = waiting(() => !lineageKnown);
  // A place whose address names no unit (a tab, a layer) has none until its layer's list is in, which picks its first:
  // the ID stays the last unit's until then, as what is under it does, rather than standing empty.
  let lastId = untrack(() => lens.selectedId ?? "");
  const shownId = $derived.by(() => (lens.selectedId !== null || known ? (lastId = lens.selectedId ?? "") : lastId));

  const prev = $derived(lens.stepTo(-1));
  const next = $derived(lens.stepTo(1));
  let lastWhere = "";
  const where = $derived.by(() => (lens.order.length || lens.detailFailed ? (lastWhere = lens.position >= 0 ? `${formatCount(lens.position + 1)} / ${formatCount(lens.order.length)}` : "") : lastWhere));
  const whereWait = waiting(() => !lens.order.length);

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
    <h2 id="unit-title" class:last={faint && shownId !== (lens.selectedId ?? "")}><MorphText text={shownId} /></h2>
    <p class="meta tags">
      <!-- svelte-ignore a11y_no_noninteractive_tabindex --><span class="band" class:last={faint && shownBand !== lens.band} tabindex="0" data-tip={shownBand.summary} data-tip-title={bandRange(shownBand)}><MorphText text={shownBand.name} numbers={false} /></span>
      {#each shownTags as tag (tag.label)}
        {#if tag.href}<span class="tag up" class:last={!tagsKnown && faint} inert={!tagsKnown} in:fadeIn><span class="dot" aria-hidden="true">·</span><a href={tag.href} data-tip={tag.tip}>{tag.label}</a></span>
        {:else}<!-- svelte-ignore a11y_no_noninteractive_tabindex --><span class="tag" class:last={!tagsKnown && faint} inert={!tagsKnown} tabindex="0" data-tip={tag.tip} in:fadeIn><span class="dot" aria-hidden="true">·</span>{tag.label}</span>{/if}
      {/each}
      {#if shownLineage}{@const lineage = shownLineage}<span class="tag lineage" class:last={!lineageKnown && (faint || lineageWait.long)} inert={!lineageKnown} data-tip={lineage.tip} in:fadeIn><span class="dot" aria-hidden="true">·</span><span>{lineage.text}{#if lineage.href}<a href={lineage.href} onclick={() => { if (lineage.go && lineage.go[1] !== null) lens.carrySide(lineage.go[0], lens.layer, lineage.go[1]); }}>{lineage.id}</a>{/if}</span></span>{/if}
    </p>
  </div>
  <div class="tools">
    <Switch checked={reading.distinctive} onchange={setDistinctive} label="Distinctive" hint="Against the rest of the layer" />
    <Switch checked={translation.on} onchange={setTranslate} label="English" hint="Translate other languages" />
    <span class="gap" aria-hidden="true"></span>
    {#if where}<span class="meta where" class:last={!lens.order.length && whereWait.long} data-tip={keys.on ? "j, k to step" : undefined}><span aria-hidden="true"><MorphText text={where} /></span>{#if lens.order.length}<span class="sr-only">{lens.position + 1} of {lens.order.length}</span>{/if}</span>{/if}
    <IconButton icon="up" label={`Previous ${noun}`} href={prev === null ? undefined : lens.unitHref(lens.unit, lens.layer, prev)} replace disabled={prev === null} />
    <IconButton icon="down" label={`Next ${noun}`} href={next === null ? undefined : lens.unitHref(lens.unit, lens.layer, next)} replace disabled={next === null} />
    <IconButton icon={copied ? "check" : "link"} label={copied ? "Link copied" : "Copy link"} onclick={copy} />
  </div>
</header>

<style>
  .bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--space-item); min-width: 0; }
  .name { display: grid; gap: var(--s1); min-width: 0; }
  h2 { font: var(--type-heading); letter-spacing: -0.02em; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; transition: opacity var(--glide) var(--ease); }
  /* Each tag's dot hangs in the gap before it, so a tag that wraps to the start of a line leaves its dot clipped off
     at the edge (4 px in, clear of a focus ring) rather than opening the line with it. */
  .tags { display: flex; flex-wrap: wrap; align-items: baseline; column-gap: var(--s4); clip-path: inset(-6px -6px -6px -4px); }
  /* A tag's words and its link share one inline span: a flex item's trailing space would collapse ("asL12mlp1954"). */
  .tag { position: relative; display: inline-flex; cursor: help; transition: opacity var(--glide) var(--ease); }
  /* The last unit's, once this one's have been long in coming. */
  .last { opacity: 0.4; }
  .tag > .dot { position: absolute; left: -10px; }
  .band, .where[data-tip] { cursor: help; }
  .band { transition: opacity var(--glide) var(--ease); }
  .dot { color: var(--ink3); }
  .tag.up { cursor: pointer; }
  .lineage a, .up a { text-decoration: underline; text-decoration-color: var(--wash2); text-decoration-thickness: 2px; text-underline-offset: 4px; transition: color var(--fast) var(--ease), text-decoration-color var(--fast) var(--ease); }
  @media (hover: hover) { .lineage a:hover, .up a:hover { color: var(--ink); text-decoration-color: var(--ink3); } }
  .tools { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s2); }
  .gap { width: var(--s2); }
  .where { margin-right: var(--s1); transition: opacity var(--glide) var(--ease); }
  /* Narrow, the switches take a row and the place in the list, previous, next and the link the next, together, rather
     than the link wrapping onto a row of its own. */
  @container unit (max-width: 600px) {
    .tools { flex: 1 1 100%; row-gap: 0; }
    .gap { flex-basis: 100%; width: auto; height: 0; }
    .where { margin-right: auto; }
  }
</style>
