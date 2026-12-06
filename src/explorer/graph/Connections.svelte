<script lang="ts">
  import { onDestroy, onMount, untrack } from "svelte";
  import { IconButton, LabelText, Meter, MorphText, Segmented, Swap, Tabs, expand, fadeIn } from "@stdlogits/ledger";
  import Card, { type Picked } from "./Card.svelte";
  import Graph from "./Graph.svelte";
  import { holdHeight } from "../hold.svelte";
  import { focusOf, headInput, nodeKey, siblingTip, trace, unitName, type Graph as GraphData, type Kind, type Mode, type Reach, type Shape, type Take } from "./trace";
  import { useLens } from "../lens.svelte";
  import { depthColor } from "../../lib/models";
  import { GATE, ROUTER, attnId, expertId, expertOfKey, headId, headOf, loadAttnWire, loadExpertWire, loadHeadWire, loadPoleWire, neuronId, percent, poleOf, type Link, type Through } from "../../lib/data";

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
  let channel = $state<Through>(0);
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
  /** The graph the walk last published, and which unit it is of. */
  let published = $state.raw<GraphData | null>(null);
  let publishedFor = $state("");
  const unitKey = $derived(`${lens.modelId}/${lens.unit}/${lens.layer}/${lens.selected}`);
  // Another unit's graph is held only a moment while this one's is walked, so a step to a neighbour moves the graph
  // rather than flashing it; past 150 ms it gives way to the waiting state, as the unit view's does, and if the unit's
  // own record doesn't load, the rail says so rather than go on showing the last unit's connections.
  // Every kind of unit has its graph, walked through the finest units the build has (trace.ts): an attention neuron's
  // with its value and its gate, and an expert's with its output and its router, as a head's with its value, query and key.
  const isAttn = $derived(lens.unit === "attn");
  const isExpert = $derived(lens.unit === "experts");
  const indexed = $derived(lens.index?.id === lens.modelId);
  const attnPer = $derived(indexed ? lens.index!.attn?.perLayer ?? 0 : 0);
  const expertPer = $derived(indexed && lens.index!.experts?.wire ? lens.index!.experts.perLayer : 0);
  /** What the walk needs of the build: its attention neurons' layers and width, and its experts. */
  const shape = $derived<Shape>({
    attnPer,
    attnLayers: new Set(indexed ? (lens.index!.attn?.layerMeta ?? []).flatMap((meta, layer) => (meta && !meta.missing && (meta.heads ?? 0) > 0 ? [layer] : [])) : []),
    experts: expertPer,
  });
  const focusKind = $derived<Kind>(lens.unit === "heads" ? "head" : isAttn ? "attn" : isExpert ? "expert" : "neuron");
  const stale = $derived(publishedFor !== unitKey);
  let slow = $state(false);
  $effect(() => {
    slow = false;
    if (!stale) return;
    const timer = setTimeout(() => (slow = true), 150);
    return () => clearTimeout(timer);
  });
  const failed = $derived(!stale && !!published?.failed);
  const graph = $derived(!published || published.failed || (stale && slow) ? null : published);
  // While the next unit's graph is walked, the rail keeps the last one's height (as the unit view does), so the page
  // doesn't shorten under a reader below it.
  const hold = holdHeight(() => rail, () => stale && slow);
  let attempt = $state(0);
  function retry() {
    published = null;
    attempt += 1;
  }
  // Full screen, a graph stays up while the next unit's is walked (a unit's mark opens it there), however long that takes.
  let held: GraphData | null = null;
  const navGraph = $derived.by(() => {
    if (!lens.graphOpen || failed) return (held = null);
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
  const lit = $derived(picked?.key ?? hovered);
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
  $effect(() => { if (lens.graphOpen) untrack(() => (picked = null)); });
  let figure = $state<HTMLElement>();
  $effect(() => {
    if (!picked || !figure) return;
    const seen = new IntersectionObserver(([entry]) => { if (!entry.isIntersecting) picked = null; });
    seen.observe(figure);
    return () => seen.disconnect();
  });

  const isHead = $derived(lens.unit === "heads");
  /** Titles of units listed that the graph doesn't hold, by row key, as their records arrive. */
  let titles = $state.raw(new Map<string, { title: string; conf: number }>());
  const asked = new Set<string>();
  const LOADERS = { a: loadAttnWire, e: loadExpertWire, n: loadPoleWire, h: loadHeadWire };
  function titleUnit(key: string) {
    if (asked.has(key)) return;
    asked.add(key);
    const model = lens.modelId;
    LOADERS[key[0] as keyof typeof LOADERS](model, Number(key.slice(1)), true).then(
      (wire) => { if (lens.modelId === model) titles = new Map(titles).set(key, { title: wire.title, conf: wire.conf }); }, () => {});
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
  const FIRES_WITH = { value: "with" as const, label: "Fires with", hint: "Earlier neurons active when it fires" };
  const hasHeadWeights = $derived((lens.index?.headWire ?? 0) > 1004);
  const modes = $derived<{ value: Mode; label: string; hint: string }[]>([
    { value: "context", label: tight ? "Context" : "In context", hint: "What feeds it and what it feeds, in real text" },
    ...(!isHead || hasHeadWeights ? [{ value: "weights" as const, label: tight ? "Weights" : "In the weights", hint: "Direct links, from the weights alone" }] : []),
    FIRES_WITH,
  ]);
  // A view one kind of unit doesn't have stays chosen for when the page is on the other kind again.
  const shownMode = $derived<Mode>(modes.some((option) => option.value === mode) ? mode : "context");
  const shownChannel = $derived<Through>(isHead ? (channel === GATE || channel === ROUTER ? 0 : channel) : isAttn && channel === GATE ? GATE : isExpert && channel === ROUTER ? ROUTER : 0);
  const CHANNEL_KEYS = ["value", "query", "key", "gate", "router"] as const;
  const channels = $derived<{ value: string; label: string; hint: string }[]>(isHead ? [
    { value: "value", label: "Value", hint: shownMode === "weights" ? "Wired into what it writes, by weight" : "Where what it copies comes from, and goes" },
    { value: "query", label: "Query", hint: shownMode === "weights" ? "Wired into its query, by weight" : "What sets where it looks, from its query" },
    { value: "key", label: "Key", hint: shownMode === "weights" ? "Wired into its keys, by weight" : "What sets where it looks, from its keys" },
  ] : isAttn ? [
    { value: "value", label: "Value", hint: shownMode === "weights" ? "Wired into what it carries, by weight" : "Where what it carries comes from, and goes" },
    { value: "gate", label: "Gate", hint: shownMode === "weights" ? "Wired into its gate, by weight" : "What opens its gate" },
  ] : isExpert ? [
    { value: "value", label: "Output", hint: shownMode === "weights" ? "Wired into what it writes, by weight" : "Where what it writes comes from" },
    { value: "router", label: "Router", hint: shownMode === "weights" ? "Wired into the router's choice of it, by weight" : "What makes the router choose it" },
  ] : []);
  const setChannel = (value: string) => {
    const idx = CHANNEL_KEYS.indexOf(value as (typeof CHANNEL_KEYS)[number]);
    channel = (idx >= 0 ? idx : 0) as Through;
  };
  const reaches: { value: Reach; label: string; hint: string }[] = [
    { value: "near", label: "Near", hint: "Only its strongest links" },
    { value: "far", label: "Far", hint: "Followed until the flow is faint" },
    { value: "all", label: "All", hint: "Every link strong enough to draw" },
  ];

  // Wait for the build's index (what the walk can follow) and for a neuron's or attention neuron's detail, so its clearer
  // side is known; heads and experts have one side.
  const ready = $derived(lens.selected !== null && indexed && (isHead || (isExpert ? expertPer > 0 : isAttn ? attnPer > 0 && lens.attnDetail !== null : lens.neuronDetail !== null)));
  // The walk publishes the graph each time it reaches a layer, often several times a frame: it is taken as it
  // stands, laid out and drawn once a frame (or after 100 ms, for a page given no frames).
  let latest: object | null = null;
  $effect(() => {
    void attempt;
    if (!ready) return;
    const token = {};
    latest = token;
    const walked = unitKey;
    let queued: Take | null = null;
    let frame = 0;
    let timer = 0;
    const flush = () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      frame = timer = 0;
      if (latest === token && queued) {
        published = queued();
        publishedFor = walked;
      }
      queued = null;
    };
    const publish = (next: Take) => {
      if (latest !== token) return;
      queued = next;
      if (!frame) { frame = requestAnimationFrame(flush); timer = window.setTimeout(flush, 100); }
    };
    const focus = focusOf(lens.model, shape, lens.unit as "neurons" | "heads" | "attn" | "experts", lens.layer, lens.selected!, lens.side === 0 ? 1 : -1);
    void trace(lens.model, shape, focus, shownMode, reach, publish, () => latest === token, shownChannel);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      if (latest === token) latest = null;
    };
  });

  const nodeOf = $derived(new Map((graph?.nodes ?? []).map((node) => [node.key, node])));
  const focusWire = $derived(graph?.nodes.find((node) => node.side === "focus")?.wire ?? null);

  interface Row { key: string; kind: Kind; name: string; layer: number; href: string; value: number; title: string; low: boolean; mirrored: boolean; through: Through[]; shares?: [number, number] }

  function row(kind: Kind, [id, value]: Link, mirrored = false): Row {
    const key = nodeKey(kind, id);
    const wire: { title: string; conf: number } | undefined = nodeOf.get(key)?.wire ?? titles.get(key);
    const told = { key, kind, value, title: wire?.title ?? "", low: (wire?.conf ?? 100) < 25, mirrored, through: [] as Through[] };
    if (kind === "attn") {
      const { layer, neuron, pole } = poleOf(attnPer || 1, id);
      return { ...told, name: `${attnId(layer, neuron)} ${pole > 0 ? "+" : "−"}`, layer, href: lens.unitHref("attn", layer, neuron) };
    }
    if (kind === "expert") {
      const { layer, expert } = expertOfKey(expertPer || 1, id);
      return { ...told, name: expertId(layer, expert), layer, href: lens.unitHref("experts", layer, expert) };
    }
    if (kind === "head") {
      const { layer, head } = headOf(lens.model.heads, id);
      return { ...told, name: headId(layer, head), layer, href: lens.unitHref("heads", layer, head) };
    }
    const { layer, neuron, pole } = poleOf(lens.model.mlp, id);
    return { ...told, name: `${neuronId(layer, neuron)} ${pole > 0 ? "+" : "−"}`, layer, href: lens.unitHref("neurons", layer, neuron) };
  }

  /** A list's rows, each neuron once: its two sides are the same weight with the sign flipped. */
  function collapsed(list: Link[]): Row[] {
    const best = new Map<number, { link: Link; twins: number }>();
    for (const link of list) {
      const { layer, neuron } = poleOf(lens.model.mlp, link[0]);
      const at = layer * lens.model.mlp + neuron;
      const held = best.get(at);
      if (!held) best.set(at, { link, twins: 1 });
      else best.set(at, { link: Math.abs(link[1]) > Math.abs(held.link[1]) ? link : held.link, twins: held.twins + 1 });
    }
    return [...best.values()].map(({ link, twins }) => row("neuron", link, twins > 1));
  }

  /** A list of heads as the graph has them: where a layer's heads have attention neurons, the heads give way to those
   * wherever the record lists both (in context every record does; by weight a neuron's and an attention neuron's). */
  const fineHeads = (list: Link[]) => (shape.attnLayers.size && (shownMode === "context" || focusKind === "neuron" || focusKind === "attn")
    ? list.filter(([id]) => !shape.attnLayers.has(headOf(lens.model.heads, id).layer)) : list);

  /** The heads it drives, each once, by the strongest of the inputs it reaches it through. */
  function headTargets(list: Link[]): Row[] {
    const byHead = new Map<number, Row>();
    for (const link of fineHeads(list)) {
      const held = byHead.get(link[0]);
      if (held) held.through.push(link[2]!);
      else byHead.set(link[0], { ...row("head", link), through: [link[2]!] });
    }
    return [...byHead.values()];
  }

  /** The attention neurons or experts it drives, each once, by the strongest of the inputs it reaches it through. */
  function unitTargets(kind: "attn" | "expert", list: Link[]): Row[] {
    const byUnit = new Map<number, Row>();
    for (const link of list) {
      const held = byUnit.get(link[0]);
      if (held) { if (!held.through.includes(link[2] ?? 0)) held.through.push(link[2] ?? 0); }
      else byUnit.set(link[0], { ...row(kind, link), through: [link[2] ?? 0] });
    }
    return [...byUnit.values()];
  }
  const attnTargets = (list: Link[]) => unitTargets("attn", list);
  const expertTargets = (list: Link[]) => unitTargets("expert", list);

  /** The input of a head this view is about: its value, unless it is on the query or the key (an attention neuron's: its value or its gate). */
  const input = $derived<Through>(shownChannel);
  const DRIVEN_TIPS = ["Earlier units that make up most of what it writes", "Earlier units that set where it looks, at its query", "Earlier units that set where it looks, at its keys", "Earlier units that open its gate",
    "Earlier units that make up most of the router's margin for it"];
  const WIRED_FROM_TIPS = ["Earlier units that move its value most, by weight", "Earlier units that move its query most, by weight", "Earlier units that move its keys most, by weight", "Earlier units that move its gate most, by weight",
    "Earlier units that move the router's margin for it most, by weight"];
  const THROUGH = ["value", "query", "key", "gate", "router"];
  /** An input's name, an expert's value being its output. */
  const throughName = (kind: Kind, through: Through) => (kind === "expert" && through === 0 ? "output" : THROUGH[through]);
  /** What a share of an attention neuron's or an expert's input is of. */
  const attnInput = (whose: string, through: Through) => `${whose} ${through === GATE ? "gate" : "value"}`;
  const expertInput = (who: "it" | "that expert", through: Through) => (through === ROUTER ? `the router's margin for ${who}` : who === "it" ? "its output" : "that expert's output");

  const SHOWN = 8;
  /** Its siblings, as the walk found them once it settled (trace.ts): strongest first. */
  const siblingRows = $derived((graph?.nodes ?? [])
    .filter((node) => node.side === "sibling")
    .sort((a, b) => b.flow - a.flow)
    .slice(0, SHOWN)
    .map((node): Row => ({ ...row(node.kind, [node.id, node.flow]), shares: node.shares })));
  const SIBLING_NAMES: Record<Kind, string> = { neuron: "Neurons", head: "Heads", attn: "Attention neurons", expert: "Experts" };
  const siblingsTip = $derived(`${SIBLING_NAMES[focusKind]} in its layer ${shownMode === "weights" ? "wired from and to the same units" : "driven by the same units, and driving the same"}`);
  const sides = $derived.by(() => {
    if (!focusWire) return [];
    const { links } = focusWire;
    const byStrength = (rows: Row[]) => rows.sort((a, b) => Math.abs(b.value) - Math.abs(a.value)).slice(0, SHOWN);
    const drives = { title: "Drives", tip: "Later units it drives most", rows: byStrength([...links.drives.map((link) => row("neuron", link)), ...headTargets(links.drivesHeads), ...attnTargets(links.drivesAttn), ...expertTargets(links.drivesExperts)]) };
    // Only once the walk has looked for them, so the list doesn't say None before it has.
    const siblings = graph?.settled || siblingRows.length ? [{ title: "Siblings", tip: siblingsTip, rows: siblingRows }] : [];
    if (shownMode === "with") return [{ title: "Fires with", tip: "Earlier neurons active when it fires, beyond their usual rate", rows: links.with.slice(0, SHOWN).map((link) => row("neuron", link)) }];
    const from = isHead && input === 1 ? focusWire.query! : isHead && input === 2 ? focusWire.key! : isAttn && input === GATE ? focusWire.gate! : isExpert && input === ROUTER ? focusWire.router!
      : { ...links, inHeads: links.inHeads ?? [] };
    const perInput = isHead || isAttn || isExpert;
    if (shownMode === "weights") return [
      { title: "Wired from", tip: perInput ? WIRED_FROM_TIPS[input] : "Earlier units that move it most, by weight",
        rows: byStrength([...collapsed(from.in), ...fineHeads(from.inHeads).map((link) => row("head", link)), ...from.inAttn.map((link) => row("attn", link)), ...from.inExperts.map((link) => row("expert", link))]) },
      { title: "Wired to", tip: "Later units it moves most, by weight", rows: byStrength([...collapsed(links.out), ...headTargets(links.outHeads), ...attnTargets(links.outAttn), ...expertTargets(links.outExperts)]) },
      ...siblings,
    ];
    return [
      { title: "Driven by", tip: perInput ? DRIVEN_TIPS[input] : "Earlier units that make up most of its activation", rows: byStrength([...from.driven.map((link) => row("neuron", link)), ...fineHeads(from.heads).map((link) => row("head", link)), ...from.drivenAttn.map((link) => row("attn", link))]) },
      // An expert drives what it does through its neurons: nothing lists the expert itself.
      ...(isExpert ? [] : [drives]),
      ...siblings,
    ];
  });
  // The titles of the rows shown that the graph doesn't hold.
  $effect(() => {
    const wanted = sides.flatMap((side) => side.rows).filter((item) => !item.title && !nodeOf.has(item.key));
    untrack(() => { for (const item of wanted) titleUnit(item.key); });
  });
  /** One list giving way to the next: a new unit, or a new view of it. */
  const listKey = $derived(`${graph?.nodes.find((node) => node.side === "focus")?.key ?? ""}/${shownMode}/${shownChannel}`);

  const UNITS = { neuron: "neurons", head: "heads", attn: "attn", expert: "experts" } as const;
  const hrefFor = (kind: Kind, layer: number, index: number) => lens.unitHref(UNITS[kind], layer, index);
  // In the full-screen graph, a unit's mark opens it there.
  const graphHref = (kind: Kind, layer: number, index: number) => lens.hrefFor({ unit: UNITS[kind], layer, index, all: kind === "neuron" && lens.all, graph: true });
  const focusNode = $derived(navGraph?.nodes.find((node) => node.side === "focus") ?? null);
  const focusName = $derived(focusNode ? unitName(focusNode) : "");
  const shownValue = (title: string, { value, kind, shares }: Row) => {
    if (title === "Siblings") return `↑${shares?.[0] ?? 0} ↓${shares?.[1] ?? 0}`;
    if (shownMode === "with") return `${Math.round(value * 5)} of 5`;
    // A push into a head is unsigned; into an expert, signed only from a pole into its router.
    if (shownMode === "weights") return isHead || kind === "head" ? Math.abs(value).toFixed(2) : kind === "expert" ? `${value < 0 ? "−" : ""}${Math.abs(value).toFixed(2)}` : `${value >= 0 ? "+" : "−"}${Math.abs(value).toFixed(2)}`;
    return `${value >= 0 ? "+" : "−"}${percent(Math.abs(value))}`;
  };
  /** What a row's number is. */
  function valueTip(title: string, { value, kind, through, shares }: Row): string {
    if (title === "Siblings") return siblingTip(shares ?? [0, 0], shownMode, kind, input);
    if (title === "Fires with") return `Active at ${Math.round(value * 5)} of its first 5 top firings`;
    const self = isHead ? "head's" : isAttn ? "attention neuron's" : isExpert ? "expert's" : "neuron's";
    const selfInput = isExpert ? (input === ROUTER ? "router margin" : "output") : THROUGH[input];
    if (title === "Wired from") return isHead || isAttn || isExpert ? `How far its firing moves this ${self} ${selfInput}` : "How far its firing moves this neuron";
    if (title === "Wired to") return kind === "head" || kind === "attn" || kind === "expert"
      ? `How far this ${self} firing moves that ${kind === "head" ? "head's" : kind === "attn" ? "attention neuron's" : "expert's"} ${throughName(kind, through[0] ?? 0)}` : `How far this ${self} firing moves it`;
    const what = title === "Driven by"
      ? (isHead ? headInput("it", input) : isAttn ? attnInput("its", input) : isExpert ? expertInput("it", input) : "its activation")
      : (kind === "head" ? headInput("that head", through[0] ?? 0) : kind === "attn" ? attnInput("that attention neuron's", through[0] ?? 0)
        : kind === "expert" ? expertInput("that expert", through[0] ?? 0) : "that neuron's activation");
    return `${value >= 0 ? "" : "−"}${percent(Math.abs(value))} of ${what}`;
  }
  // A share can run past the whole, with another taking it back.
  const signedPercent = (value: number) => `${value < -0.005 ? "−" : ""}${percent(Math.abs(value) < 0.005 ? 0 : Math.abs(value))}`;
  const top = (rows: Row[]) => Math.max(1e-9, ...rows.map((r) => Math.abs(r.value)));
  const mix = $derived(!focusWire || shownMode === "weights" || shownMode === "with" ? null : isHead && input === 1 ? focusWire.query!.mix : isHead && input === 2 ? focusWire.key!.mix
    : isAttn && input === GATE ? focusWire.gate!.mix : isExpert && input === ROUTER ? focusWire.router!.mix : focusWire.mix);
  const mixTip = $derived(`Where ${isHead ? headInput("it", input) : isAttn ? (input === GATE ? "what opens its gate" : "what it carries") : isExpert ? expertInput("it", input) : "its activation"} comes from`);
  const showsHeads = $derived(graph?.nodes.some((node) => node.kind === "head") ?? false);
  const showsAttn = $derived(graph?.nodes.some((node) => node.kind === "attn") ?? false);
  const showsNeurons = $derived(graph?.nodes.some((node) => node.kind === "neuron") ?? false);
  const showsAgainst = $derived(graph?.edges.some((edge) => edge.value < 0) ?? false);
</script>

<aside class="rail" id="connections" aria-label="Connections" bind:this={rail} style:min-height={hold.minHeight}>
  <div class="figure" bind:this={figure}>
    <div class="tools">
      {#if modes.length > 1}<Segmented options={modes} value={shownMode} onchange={(value: Mode) => (mode = value)} label="Which connections" />{/if}
      {#if channels.length > 1 && shownMode !== "with"}<Segmented options={channels} value={CHANNEL_KEYS[shownChannel]} onchange={setChannel} label="Which input" />{/if}
      <div class="reach" class:off={shownMode === "with"} inert={shownMode === "with"}><Tabs options={reaches} value={reach} onchange={(value: string) => (reach = value as Reach)} label="How far" /></div>
      <span class="opener" bind:this={expander}><IconButton icon="expand" label="Full screen, with every title" onclick={() => lens.setGraph(true)} /></span>
    </div>

    {#if mix}
      <div class="mix" data-tip={mixTip} transition:expand>
        <div class="bar" aria-hidden="true"><i style:flex-grow={Math.max(mix[0], 0)}></i><i class="two" style:flex-grow={Math.max(mix[1], 0)}></i></div>
        <p class="meta"><MorphText text={`Neurons ${signedPercent(mix[0])} · ${shape.attnLayers.size ? "attention" : "heads"} ${signedPercent(mix[1])} · embedding ${signedPercent(mix[2])}`} /></p>
      </div>
    {/if}

    {#if navGraph}
      {#await navigator() then { default: Navigator }}
      <Navigator graph={navGraph} model={lens.model} mode={shownMode} modes={modes} onmode={(value: Mode) => (mode = value)} channel={shownChannel} {channels} onchannel={setChannel} {reach} {reaches} onreach={(value: Reach) => (reach = value)}
        {hovered} {point} href={graphHref} name={focusName} title={focusNode?.wire?.title ?? ""} close={() => lens.setGraph(false)} />
      {/await}
    {/if}
    {#if graph && !lens.graphOpen}
      <Graph {graph} model={lens.model} mode={shownMode} channel={shownChannel} href={hrefFor} hovered={lit} {point} onpick={pick} />
      {#if picked}<Card {picked} close={() => (picked = null)} fixed />{/if}
      <ul class="key meta" aria-label="Key">
        {#if showsNeurons || focusKind === "neuron"}<li data-tip="A neuron side; larger carries more"><i class="dot"></i>Neuron</li>{/if}
        {#if showsAttn}<li data-tip="An attention neuron's side, one channel of a head, in its layer's attention row above its neurons"><i class="tile"></i>Attention neuron</li>{/if}
        {#if showsHeads}<li data-tip="An attention head, above its layer's neurons"><i class="slab"></i>Head</li>{/if}
        {#if focusKind === "expert"}<li data-tip="An expert, in its layer's MLP row; the graph follows its neurons rather than other experts"><i class="pill"></i>Expert</li>{/if}
        {#if shownMode !== "with"}
          <li data-tip="Raises what it leads to; heavier carries more"><i class="line"></i>Pushes for</li>
          {#if showsAgainst}<li data-tip="Lowers what it leads to"><i class="line against"></i>Pushes against</li>{/if}
        {/if}
      </ul>
    {:else if failed}
      <div class="failed" role="alert">
        <p>Connections didn't load.</p>
        <button type="button" class="retry" onclick={retry}>Try again</button>
      </div>
    {:else}<div class="waiting" aria-hidden="true"></div>{/if}
  </div>

  <div class="lists">
    {#each sides as side (side.title)}
      <section class="side">
        <h3 class="head" data-tip={side.tip}>{side.title}</h3>
        <Swap key={listKey}>
          <div class="rows">
            {#each side.rows as item, i (item.key)}
              <a class="row rise" style:--i={i} class:on={lit === item.key} href={item.href} onpointerenter={() => point(item.key)} onpointerleave={() => point(null)} onfocus={() => point(item.key)} onblur={() => point(null)}>
                <span class="id"><i class="swatch" style:background={depthColor(lens.model, item.layer)}></i>{item.name}{#if item.mirrored}<span class="mirror" data-tip="Its other side pushes the opposite way">±</span>{/if}{#if item.through.length}<span data-tip={`The inputs of that ${item.kind === "attn" ? "attention neuron" : item.kind === "expert" ? "expert" : "head"} it reaches, strongest first`}>· {item.through.map((through) => throughName(item.kind, through)).join(", ")}</span>{/if}</span>
                <span class="value" data-tip={valueTip(side.title, item)}><Meter value={Math.abs(item.value) / top(side.rows)} label={valueTip(side.title, item)} />{shownValue(side.title, item)}</span>
                <span class="title" class:low={item.low}>{#key item.title}<span in:fadeIn>{#if item.title}<LabelText text={item.title} lent={!!lens.model.labelsFrom} />{:else}&nbsp;{/if}</span>{/key}</span>
              </a>
            {:else}
              <p class="meta none">None</p>
            {/each}
          </div>
        </Swap>
      </section>
    {/each}
  </div>
</aside>

<style>
  .rail { display: grid; align-content: start; gap: var(--space-item); min-width: 0; scroll-margin-top: var(--s5); }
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
  .tools > :global(.seg) { flex: 1 1 100%; display: flex; }
  .tools > :global(.seg > button) { flex: 1 1 0; min-width: 0; padding: 0 var(--s2); }
  .reach { transition: opacity var(--fast) var(--ease); }
  .reach.off { opacity: 0; }
  .mix { display: grid; gap: var(--s1); cursor: help; }
  .mix .bar { display: flex; gap: 2px; height: 6px; }
  .mix i { flex: 0 1 0; border-radius: 2px; background: var(--tint); transition: flex-grow var(--glide) var(--ease); }
  .mix i.two { background: color-mix(in oklch, var(--tint) 40%, transparent); }
  .mix .meta { font-weight: 400; }
  .waiting { height: 780px; }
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
  .key { display: flex; flex-wrap: wrap; gap: var(--s1) var(--s4); margin: 0; padding: 0; font-weight: 400; list-style: none; }
  .key li { display: inline-flex; align-items: center; gap: 6px; cursor: help; }
  .key i { flex: none; background: var(--tint); }
  /* The graph's marks (layout.ts): the MLP's round, the attention's cornered at a quarter of the shorter side; a tile
     has a dot's area. */
  .key .dot { width: 8px; height: 8px; border-radius: 50%; }
  .key .tile { width: 7px; height: 7px; border-radius: 25%; }
  .key .slab { width: 18px; height: 6px; border-radius: 1.5px; }
  .key .pill { width: 18px; height: 6px; border-radius: var(--r-pill); }
  .key .line { width: 18px; height: 2px; border-radius: 1px; }
  .key .against { background: repeating-linear-gradient(90deg, var(--ink3) 0 3px, transparent 3px 6px); }
  .side { display: grid; gap: 2px; }
  .side .head { padding: 0 var(--s3) var(--s1); cursor: help; }
  .rows { display: grid; gap: 2px; min-width: 0; }
  .row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 2px var(--s2);
    padding: var(--s2) var(--s3);
    border-radius: var(--r-box);
    color: var(--ink);
    text-decoration: none;
    transition: background-color var(--fast) var(--ease), scale var(--fast) var(--ease);
  }
  .row.on { background: var(--wash); }
  .row:active { scale: 0.99; }
  @media (hover: hover) { .row:hover { background: var(--wash); } }
  .id { display: inline-flex; align-items: center; gap: var(--s1); color: var(--ink3); font: var(--type-meta); font-variant-numeric: tabular-nums; }
  .swatch { width: 10px; height: 6px; border-radius: 2px; }
  .mirror { cursor: help; }
  .value { display: inline-flex; align-items: center; gap: var(--s2); color: var(--ink2); font: var(--type-meta); font-weight: 400; font-variant-numeric: tabular-nums; cursor: help; }
  .title { grid-column: 1 / -1; font: var(--type-small); text-wrap: pretty; }
  .low { color: var(--ink3); }
  .none { padding: 0 var(--s3); font-weight: 400; }
</style>
