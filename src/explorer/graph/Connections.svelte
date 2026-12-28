<script lang="ts">
  import { onDestroy, onMount, untrack } from "svelte";
  import { FAST, GLIDE, IconButton, MorphText, Segmented, Swap, Tabs, ease, expand, reducedMotion } from "@stdlogits/logprob";
  import Card, { type Picked } from "./Card.svelte";
  import Graph from "./Graph.svelte";
  import LinkRow from "./LinkRow.svelte";
  import { listsOf, type List } from "./lists";
  import { holdHeight, waiting } from "../hold.svelte";
  import { focusOf, inputName, inputsOf, sharedInput, trace, unitName, type Graph as GraphData, type Mode, type Reach, type Take } from "./trace";
  import { useLens } from "../lens.svelte";
  import { depthColor, depthColor2, type ModelInfo } from "../../lib/models";
  import UnitMark from "../UnitMark.svelte";
  import { accent } from "../accent";
  import { loadWire, percent, type Mix, type Wire } from "../../lib/data";
  import { INPUT_NAME, SITE, SITES, isNeuron, syntheticAt, type Input, type Site } from "../../lib/units";

  // The chosen unit among the others: its directed graph at true depth, then the strongest links on
  // each side in words, and its siblings. A choice between what feeds it in real text, what its weights
  // wire it to, and what fires with it, because those are three different lists.
  const lens = useLens();
  // The full-screen graph's code loads when first opened (and once the page is idle, so opening it is instant).
  const navigator = () => import("./Navigator.svelte");
  onMount(() => {
    const idle = window.requestIdleCallback ?? ((run: () => void) => setTimeout(run, 3000));
    idle(() => void navigator().catch(() => {}), { timeout: 8000 });
  });
  // A unit followed from here (a row, a mark, its card's link) opens at its start, wherever the rail was scrolled to;
  // in the full-screen graph it opens there instead, and a tap that only opened a card goes nowhere.
  let rail = $state<HTMLElement>();
  $effect(() => {
    if (!rail) return;
    const followed = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || lens.graphOpen) return;
      if ((event.target as Element | null)?.closest?.("a[href]")) lens.revealing = true;
    };
    rail.addEventListener("click", followed);
    return () => rail?.removeEventListener("click", followed);
  });

  let mode = $state<Mode>("context");
  /** The input chosen, kept from one unit to the next that has it. */
  let channel = $state<Input>("v");
  let reach = $state<Reach>("near");
  let hovered = $state<string | null>(null);
  // A unit lights what connects it once the pointer rests on it, so a pointer passing over the graph or
  // the list leaves the light as it was rather than flashing the whole graph. Moving from one unit to
  // the next crossfades the light between them, and it goes out a moment after the pointer leaves.
  let wait = 0;
  function point(key: string | null) {
    clearTimeout(wait);
    if (key !== hovered) wait = window.setTimeout(() => (hovered = key), key ? 120 : 90);
  }
  onDestroy(() => clearTimeout(wait));
  /** The graph the walk last published, which unit it is of, and that unit's model. */
  let published = $state.raw<GraphData | null>(null);
  let publishedFor = $state("");
  let publishedModel = $state.raw<ModelInfo>(lens.model);
  const unitKey = $derived(lens.unitKey ?? "");
  // Another unit's graph stays up while this one's is walked, so a step to a neighbour moves the graph rather than
  // flashing it, and the rail never stands empty between two units or two models: it is the last unit's, though, so
  // nothing in it can be pointed at or followed (inert), and past half a second (hold.svelte.ts) it and its lists go
  // faint, as the unit beside them does. It is drawn as that unit's model has it (its units are numbered by that model's shape, and
  // read by another's they are other units, or none: a Qwen3.5-9B head read as the 0.8B's asked for a record past the
  // end of its heads file), and its lists and its mix stay as they were read, not read again by this place's shape.
  // If the unit's own record doesn't load, the rail says so rather than go on showing the last unit's connections.
  // Every kind of unit has its graph, walked through neurons (trace.ts): one with several inputs (a head's value, query and
  // key, a gated OV neuron's value and gate, a QK neuron's key and query, an expert's output and router) has one for each.
  /** The kind of unit here (the rail stands beside no token). */
  const site = $derived<Site>(lens.site ?? "mlp");
  const stale = $derived(publishedFor !== unitKey);
  const overdue = waiting(() => stale);
  const crossed = $derived(stale && !publishedFor.startsWith(`${lens.modelId}/`));
  const failed = $derived(!stale && !!published?.failed);
  /** The unit this place is at didn't load (or the catalog didn't): there is no graph on its way to wait for. */
  const lost = $derived(stale && (lens.failed || lens.detailFailed));
  const graph = $derived(!published || published.failed || lost ? null : published);
  /** The last unit's graph, shown faint: once this one's has been long in coming. */
  const faint = $derived(stale && overdue.long && graph !== null);
  // From a new unit until its graph has settled, the rail keeps the height it had (as the unit view does), so the page
  // doesn't shorten under a reader below it while the walk is still adding to the graph and the lists.
  const hold = holdHeight(() => rail, () => stale || !published?.settled);
  let attempt = $state(0);
  function retry() {
    published = null;
    attempt += 1;
  }
  // Full screen, a graph stays up while the next unit's is walked (a unit's mark opens it there), however long that takes.
  let held: GraphData | null = null;
  const navGraph = $derived.by(() => {
    if (!lens.graphOpen || failed || crossed) return (held = null);
    if (graph) held = graph;
    return held;
  });
  // Closed, it gives focus back to the button that opens it, where a keyboard left off, rather than to the page.
  let expander = $state<HTMLElement>();
  let wasOpen = false;
  $effect(() => {
    const open = navGraph !== null;
    untrack(() => {
      const lost = !document.activeElement || document.activeElement === document.body;
      if (wasOpen && !open && lost) expander?.querySelector("button")?.focus({ preventScroll: true });
      wasOpen = open;
    });
  });

  // A unit tapped in the rail's graph: its card over the page, and what connects it lit, until it is put away,
  // its unit leaves the graph, the graph is of another unit, or the graph is scrolled out of view.
  let picked = $state.raw<Picked | null>(null);
  const lit = $derived(stale ? null : picked?.key ?? hovered);
  let pickedFor = "";
  $effect(() => {
    const nodes = graph?.nodes ?? [];
    const focus = nodes.find((node) => node.side === "focus")?.key ?? "";
    untrack(() => {
      if (picked && (focus !== pickedFor || !nodes.some((node) => node.key === picked!.key))) picked = null;
    });
  });
  const pick = (next: Picked) => {
    picked = next;
    pickedFor = graph?.nodes.find((node) => node.side === "focus")?.key ?? "";
  };
  $effect(() => { if (lens.graphOpen || stale) untrack(() => (picked = null)); });
  let figure = $state<HTMLElement>();
  $effect(() => {
    if (!picked || !figure) return;
    const seen = new IntersectionObserver(([entry]) => { if (!entry.isIntersecting) picked = null; });
    seen.observe(figure);
    return () => seen.disconnect();
  });

  /** Titles of units listed that the graph doesn't hold, by row key, as their records arrive. */
  let titles = $state.raw(new Map<string, { title: string; conf: number }>());
  const asked = new Set<string>();
  function titleUnit(key: string) {
    if (asked.has(key)) return;
    asked.add(key);
    const model = lens.modelId;
    loadWire(model, Number(key), true).then((wire) => { if (lens.modelId === model) titles = new Map(titles).set(key, { title: wire.title, conf: wire.conf }); }, () => { asked.delete(key); });
  }
  $effect(() => { void lens.modelId; untrack(() => { titles = new Map(); asked.clear(); }); });

  // The three full names don't fit beside a 16 px gutter on the narrowest phones.
  let tight = $state(false);
  onMount(() => {
    const query = matchMedia("(max-width: 360px)");
    const look = () => (tight = query.matches);
    look();
    query.addEventListener("change", look);
    return () => query.removeEventListener("change", look);
  });
  /** The inputs' row opening or closing: by a share of its height, with the gap above it. */
  function unfold(_node: Element) {
    if (reducedMotion()) return { duration: FAST, css: (t: number) => `opacity: ${t}` };
    return { duration: GLIDE, easing: ease, css: (t: number) => `overflow: hidden; grid-template-rows: ${t}fr; opacity: ${t}` };
  }
  const modes = $derived<{ value: Mode; label: string; hint: string }[]>([
    { value: "context", label: tight ? "Context" : "In context", hint: "In real text" },
    { value: "weights", label: tight ? "Weights" : "In the weights", hint: "From the weights" },
    { value: "with", label: "Fires with", hint: "Active with it" },
  ]);
  /** What each input is, in context and by weight; a QK neuron's key and query each fire where they do. */
  const INPUT_HINT: Partial<Record<Site, Partial<Record<Input, [context: string, weights: string, fires?: string]>>>> = {
    head: { v: ["What it copies", "Into its output"], q: ["Sets where it looks", "Into its query"], k: ["What it looks at", "Into its keys"] },
    ov: { v: ["What it carries", "Into its value"], g: ["Opens its gate", "Into its gate"] },
    expert: { o: ["What it writes", "Into its output"], r: ["Gets it chosen", "Into its router"] },
    qk: { k: ["What drives its key", "Into its key", "Where it writes"], q: ["What drives its query", "Into its query", "Where it reads"] },
  };
  const inputs = $derived(inputsOf(lens.model, site, lens.layer));
  const input = $derived<Input>(inputs.includes(channel) ? channel : inputs[0]);
  /** The switch between them, where there are any (what fires with a unit is asked of the unit, but for a QK neuron). */
  const channels = $derived<{ value: Input; label: string; hint: string }[]>(inputs.length < 2 || (mode === "with" && site !== "qk") ? [] : inputs.map((value) => {
    const hint = INPUT_HINT[site]?.[value];
    return { value, label: INPUT_NAME[value], hint: hint?.[mode === "weights" ? 1 : mode === "with" ? 2 : 0] ?? "" };
  }));
  const reaches: { value: Reach; label: string; hint: string }[] = [
    { value: "near", label: "Near", hint: "Strongest links" },
    { value: "far", label: "Far", hint: "Until faint" },
    { value: "all", label: "All", hint: "Every link" },
  ];

  // Wait for a neuron's detail, so its clearer side is known; heads and experts have one side.
  const ready = $derived(lens.selected !== null && (!isNeuron(site) || lens.detail !== null));
  // The walk publishes the graph each time it reaches a layer, often several times a frame: it is taken as it
  // stands, laid out and drawn once a frame (or after 100 ms, for a page given no frames). Where the last unit's graph
  // is still up, this one's first takes its place once it has more than the unit alone (its first ring, or the whole
  // of a graph that ends there), or after FIRST_RING ms: the unit by itself is the walk's first word, a tenth of a
  // second ahead of the rest on a quick connection, and one graph giving way to a lone mark and then to the next
  // graph emptied the rail between them.
  const FIRST_RING = 400;
  let latest: object | null = null;
  $effect(() => {
    void attempt;
    if (!ready) return;
    const token = {};
    latest = token;
    const [walked, model] = [unitKey, lens.model];
    let queued: Take | null = null;
    let frame = 0;
    let timer = 0;
    const began = performance.now();
    const flush = () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      frame = timer = 0;
      if (latest === token && queued) {
        const next = queued();
        const left = FIRST_RING - (performance.now() - began);
        if (publishedFor !== walked && graph && next.nodes.length < 2 && !next.settled && !next.failed && left > 0) {
          timer = window.setTimeout(flush, left);
          return;
        }
        published = next;
        publishedFor = walked;
        publishedModel = model;
      }
      queued = null;
    };
    const publish = (next: Take) => {
      if (latest !== token) return;
      queued = next;
      if (!frame) { frame = requestAnimationFrame(flush); timer = window.setTimeout(flush, 100); }
    };
    const focus = focusOf(model, site, lens.layer, lens.selected!, lens.side === 0 ? 1 : -1);
    void trace(model, focus, mode, reach, publish, () => latest === token, input);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      if (latest === token) latest = null;
    };
  });

  const nodeOf = $derived(new Map((graph?.nodes ?? []).map((node) => [node.key, node])));
  const focusNode = $derived(graph?.nodes.find((node) => node.side === "focus") ?? null);
  // The record the lists read: the graph's unit's, once it is this place's (the lists and the mix stay the last one's till then).
  const focusWire = $derived(!stale && focusNode && focusNode.site === site ? focusNode.wire ?? null : null);
  /** The kind of unit the graph shown is of (the last unit's, while this one's is walked): what its key names. */
  const shownSite = $derived<Site>(focusNode?.site ?? site);
  let lastLists: List[] = [];
  const lists = $derived.by((): List[] => {
    if (!focusWire || !graph) return focusNode ? lastLists : [];
    return (lastLists = listsOf(publishedModel, focusNode!, focusWire, mode, input, graph));
  });
  // The titles of the rows shown that the graph doesn't hold.
  $effect(() => {
    const wanted = lists.flatMap((list) => list.rows).filter((item) => !nodeOf.get(item.key)?.wire && !titles.has(item.key));
    untrack(() => { for (const item of wanted) titleUnit(item.key); });
  });
  // A unit pointed at, in the graph or the lists, may be the next one opened: once the pointer has rested on it (as its
  // light waits for), its detail is read ahead.
  $effect(() => {
    const key = hovered;
    if (!key) return;
    untrack(() => {
      const at = nodeOf.get(key) ?? lists.flatMap((list) => list.rows).find((item) => item.key === key);
      if (at) lens.warmUnit(at.site, at.layer, at.unit);
    });
  });
  /** One list giving way to the next: a new unit, or a new view of it (the last unit's stay as they are while this one's
   * graph is walked, whatever views this one has). */
  let lastList = "";
  const listKey = $derived.by(() => (stale && focusNode ? lastList : (lastList = `${focusNode?.key ?? ""}/${mode}/${input}`)));

  const hrefFor = (kind: Site, layer: number, unit: number) => lens.unitHref(kind, layer, unit);
  // In the full-screen graph, a unit's mark opens it there (a neuron in its head or expert, where the page is grouped so).
  const graphHref = (kind: Site, layer: number, unit: number) => lens.hrefFor({ kind, layer, index: unit, group: isNeuron(kind) && lens.grouped && lens.tab === SITE[kind].tab, graph: true });
  const navFocus = $derived(navGraph?.nodes.find((node) => node.side === "focus") ?? null);
  const focusName = $derived(navFocus ? unitName(lens.model, navFocus) : "");
  // A share can run past the whole, with another taking it back.
  const signedPercent = (value: number) => `${value < -0.005 ? "−" : ""}${percent(Math.abs(value) < 0.005 ? 0 : Math.abs(value))}`;
  const top = (rows: List["rows"]) => Math.max(1e-9, ...rows.map((r) => Math.abs(r.value)));
  let lastMix: Mix | null = null;
  const mix = $derived.by(() => {
    // The last unit's, while this one's graph is walked (as the lists are).
    if (stale && focusNode) return lastMix;
    const now = mode === "context" ? focusWire?.mix[input] ?? null : null;
    return (lastMix = now?.some((part) => part !== 0) ? now : null);
  });
  const mixTip = $derived(`Where ${sharedInput(site, input)} comes from`);
  const KEY: Record<Site, [name: string, tip: string]> = {
    mlp: ["MLP", "Larger is stronger"], ov: ["OV", "One channel of a head"], k: ["K", "What a position can be found by"], q: ["Q", "What a position looks for"],
    qk: ["QK", "One slot of a head's memory: its key writes it, its query reads it"], head: ["Head", "Followed through its neurons"], expert: ["Expert", "Followed through its MLP neurons"],
  };
  /** The kinds the graph draws, for its key, each in its colours: a kind some layers have and others had fitted is
   *  drawn in both. */
  const drawn = $derived.by(() => {
    const at = lens.layer, model = publishedModel, nodes = graph?.nodes ?? [];
    return SITES.flatMap((kind) => {
      const own = new Set(nodes.filter((node) => node.site === kind).map((node) => syntheticAt(model, kind, node.layer)));
      if (kind === shownSite) own.add(syntheticAt(model, kind, at));
      return [...own].sort().map((synthetic) => ({
        kind, key: `${kind}${synthetic}`, color: (synthetic ? depthColor2 : depthColor)(model, at), tip: `${KEY[kind][1]}${synthetic ? ". Synthetic: a direction fitted to its head" : ""}`, name: `${synthetic && own.size > 1 ? "Synthetic " : ""}${KEY[kind][0]}`,
      }));
    });
  });
  const showsAgainst = $derived(graph?.edges.some((edge) => edge.value < 0) ?? false);
</script>

<aside class="rail" id="connections" aria-label="Connections" aria-busy={stale} bind:this={rail} style:min-height={hold.minHeight}
  use:accent={focusNode ? { model: publishedModel, kind: focusNode.site, layer: focusNode.layer } : { model: lens.model, kind: site, layer: lens.layer }}>
  <div class="figure" bind:this={figure}>
    <div class="tools">
      <!-- Only some units have inputs to choose between (and Fires with has none): their row opens and closes, folded
           with the gap above it, so the graph under the tools glides to its place rather than jumping a row. -->
      <div class="segs">
        <Segmented options={modes} value={mode} onchange={(value: Mode) => (mode = value)} label="Which connections" />
        {#if channels.length}
          <div class="fold" transition:unfold><div class="folded"><Segmented options={channels} value={input} onchange={(value: Input) => (channel = value)} label="Which input" /></div></div>
        {/if}
      </div>
      <div class="reach" class:off={mode === "with"} inert={mode === "with"}><Tabs options={reaches} value={reach} onchange={(value: string) => (reach = value as Reach)} label="How far" /></div>
      <span class="opener" bind:this={expander}><IconButton icon="expand" label="Full screen, with every title" onclick={() => lens.setGraph(true)} /></span>
    </div>

    {#if mix}
      <div class="mix" class:faint inert={stale} data-tip={mixTip} transition:expand>
        <div class="bar" aria-hidden="true"><i style:flex-grow={Math.max(mix[0], 0)}></i><i class="two" style:flex-grow={Math.max(mix[1], 0)}></i><i class="three" style:flex-grow={Math.max(mix[2], 0)}></i></div>
        <p class="meta"><MorphText text={`MLP ${signedPercent(mix[0])} · attention ${signedPercent(mix[1])} · embedding ${signedPercent(mix[2])}`} /></p>
      </div>
    {/if}

    {#if navGraph}
      {#await navigator() then { default: Navigator }}
      <Navigator graph={navGraph} model={lens.model} {mode} {modes} onmode={(value: Mode) => (mode = value)} {input} {channels} oninput={(value: Input) => (channel = value)} {reach} {reaches} onreach={(value: Reach) => (reach = value)}
        {hovered} {point} {titles} ask={titleUnit} href={graphHref} name={focusName} title={navFocus?.wire?.title ?? ""} close={() => lens.setGraph(false)} />
      {/await}
    {/if}
    {#if graph && !lens.graphOpen}
      <div class="held" class:faint inert={stale}>
      <Graph {graph} model={publishedModel} {mode} {input} href={hrefFor} hovered={lit} {point} onpick={pick} {titles} ask={titleUnit} />
      </div>
      {#if picked}<Card {picked} close={() => (picked = null)} fixed />{/if}
      <ul class="key meta" class:faint aria-label="Key">
        {#each drawn as { kind, key, color, tip, name } (key)}<li data-tip={tip}><UnitMark site={kind} {color} /><span>{name}{#if isNeuron(kind)}<span class="noun">&nbsp;neuron</span>{/if}</span></li>{/each}
        {#if mode !== "with"}
          <li data-tip="Heavier is stronger"><i class="line"></i>Pushes for</li>
          {#if showsAgainst}<li data-tip="Lowers its target"><i class="line against"></i>Pushes against</li>{/if}
        {/if}
      </ul>
    {:else if failed}
      <div class="failed" role="alert">
        <p>Connections didn't load.</p>
        <button type="button" class="retry" onclick={retry}>Try again</button>
      </div>
    {:else}<div class="waiting" aria-hidden="true"></div>{/if}
  </div>

  <div class="lists" class:faint inert={stale}>
    {#each lists as list (list.title)}
      <section class="side">
        <h3 class="head" data-tip={list.tip}>{list.title}</h3>
        <Swap key={listKey}>
          <div class="rows">
            {#each list.rows as row, i (row.key)}
              {@const wire = nodeOf.get(row.key)?.wire ?? titles.get(row.key)}
              <LinkRow {row} {i} {point} model={publishedModel} top={top(list.rows)} title={wire?.title ?? ""} low={(wire?.conf ?? 100) < 25} on={lit === row.key} href={hrefFor(row.site, row.layer, row.unit)} />
            {:else}
              <p class="meta none">{list.none ?? "None"}</p>
            {/each}
          </div>
        </Swap>
      </section>
    {/each}
  </div>
</aside>

<style>
  .rail { display: grid; align-content: start; gap: var(--space-item); min-width: 0; scroll-margin-top: var(--s5); transition: --tint var(--glide) var(--ease); }
  .figure, .lists { display: grid; align-content: start; gap: var(--space-item); min-width: 0; }
  /* Beside the unit (from 736 px, Explorer.svelte's panes) it is a column of the page. Under the unit
     (narrower) it takes the row's width, and from 600 px its lists stand beside the graph rather than under it, where
     a column would leave half the row empty. */
  @container explorer (min-width: 600px) and (max-width: 735.98px) {
    .rail { grid-template-columns: repeat(2, minmax(0, 1fr)); column-gap: var(--s7); }
  }
  .tools { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--space-group) var(--s4); }
  /* Its switches span the rail in equal parts, as the model picker's do on a phone; How far and full screen share the
     last row. */
  .segs { flex: 1 1 100%; display: grid; min-width: 0; }
  .segs :global(.seg) { display: flex; }
  .segs :global(.seg > button) { flex: 1 1 0; min-width: 0; padding: 0 var(--s2); }
  .fold { display: grid; grid-template-rows: 1fr; min-width: 0; }
  .folded { display: grid; min-width: 0; min-height: 0; }
  .folded::before { content: ""; height: var(--space-group); }
  .reach { transition: opacity var(--fast) var(--ease); }
  .reach.off { opacity: 0; }
  .mix { display: grid; gap: var(--s1); cursor: help; }
  .mix .bar { display: flex; gap: 2px; height: 6px; }
  .mix i { flex: 0 1 0; border-radius: 2px; background: var(--tint); transition: flex-grow var(--glide) var(--ease); }
  .mix i.two { background: color-mix(in oklch, var(--tint) 40%, transparent); }
  .mix i.three { background: color-mix(in oklch, var(--tint) 18%, transparent); }
  .mix .meta { font-weight: 400; }
  .waiting { height: 780px; }
  /* The last unit's graph, key and lists, while this unit's are on their way. */
  .held { display: grid; min-width: 0; }
  .held, .key, .lists, .mix { transition: opacity var(--glide) var(--ease); }
  .faint { opacity: 0.4; }
  .opener { display: contents; }
  /* As the unit view says its own failed load. */
  .failed { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s2) var(--s4); padding: var(--s5) 0; color: var(--ink2); font: var(--type-body); }
  .retry {
    height: 36px;
    padding: 0 var(--s4);
    border: 0;
    border-radius: var(--r-pill);
    background: var(--wash);
    color: var(--ink);
    font: var(--type-control);
    cursor: pointer;
    transition: background-color var(--fast) var(--ease), scale var(--fast) var(--ease);
  }
  .retry:active { scale: 0.97; }
  @media (hover: hover) { .retry:hover { background: var(--wash2); } }
  .key { --mark-glide: var(--glide); display: flex; flex-wrap: wrap; gap: var(--s1) var(--s4); margin: 0; padding: 0; font-weight: 400; list-style: none; }
  .key li { display: inline-flex; align-items: center; gap: 6px; cursor: help; }
  .key .line { flex: none; width: 18px; height: 2px; border-radius: 1px; background: var(--tint); }
  .key .against { background: repeating-linear-gradient(90deg, var(--ink3) 0 3px, transparent 3px 6px); }
  .side { display: grid; gap: 2px; }
  .side .head { padding: 0 var(--s3) var(--s1); cursor: help; }
  .rows { display: grid; gap: 2px; min-width: 0; }
  .none { padding: 0 var(--s3); font-weight: 400; }
</style>
