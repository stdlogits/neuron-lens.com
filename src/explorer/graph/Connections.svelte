<script lang="ts">
  import { onDestroy, onMount, untrack } from "svelte";
  import { FAST, GLIDE, IconButton, LabelText, Meter, MorphText, Segmented, Swap, Tabs, ease, expand, fadeIn, reducedMotion } from "@stdlogits/logprob";
  import Card, { type Picked } from "./Card.svelte";
  import Graph from "./Graph.svelte";
  import { holdHeight, waiting } from "../hold.svelte";
  import { focusOf, headInput, nodeKey, siblingTip, trace, unitName, type Graph as GraphData, type Kind, type Mode, type Reach, type Shape, type Take } from "./trace";
  import { useLens } from "../lens.svelte";
  import { depthColor, depthColor2, type ModelInfo } from "../../lib/models";
  import UnitMark from "../UnitMark.svelte";
  import { GATE, KEY, QUERY, ROUTER, attnId, expertId, expertOfKey, headId, headOf, kqId, loadAttnWire, loadExpertWire, loadHeadWire, loadKQPoleWire, loadPoleWire, loadQueryWire, neuronId, percent, poleOf, queryId, type Link, type Through } from "../../lib/data";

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
  /** The graph the walk last published, which unit it is of, and that unit's model. */
  let published = $state.raw<GraphData | null>(null);
  let publishedFor = $state("");
  let publishedModel = $state.raw<ModelInfo>(lens.model);
  const unitKey = $derived(`${lens.modelId}/${lens.unit}/${lens.layer}/${lens.selected}`);
  // Another unit's graph stays up while this one's is walked, so a step to a neighbour moves the graph rather than
  // flashing it, and the rail never stands empty between two units or two models: it is the last unit's, though, so
  // nothing in it can be pointed at or followed (inert), and past half a second (hold.svelte.ts) it and its lists go
  // faint, as the unit beside them does. It is drawn as that unit's model has it (its units are numbered by that model's shape, and
  // read by another's they are other units, or none: a Qwen3.5-9B head read as the 0.8B's asked for a record past the
  // end of its heads file), and its lists and its mix stay as they were read, not read again by this place's shape.
  // If the unit's own record doesn't load, the rail says so rather than go on showing the last unit's connections.
  // Every kind of unit has its graph, walked through the finest units the build has (trace.ts): an OV neuron's
  // with its value and its gate, an expert's with its output and its router and a QK neuron's with its key and its
  // query, as a head's with its value, query and key.
  const isAttn = $derived(lens.unit === "attn");
  const isExpert = $derived(lens.unit === "experts");
  const isQuery = $derived(lens.unit === "query");
  /** A K or Q neuron (on trial): its graph is its partners across the logit, one hop (trace.ts). */
  const isKQ = $derived(lens.unit === "kn" || lens.unit === "qn");
  const isQN = $derived(lens.unit === "qn");
  const indexed = $derived(lens.index?.id === lens.modelId);
  const attnPer = $derived(indexed ? lens.index!.ov?.perLayer ?? 0 : 0);
  const expertPer = $derived(indexed && lens.index!.experts?.wire ? lens.index!.experts.perLayer : 0);
  const queryPer = $derived(indexed && lens.index!.qk?.wire ? lens.index!.qk.perLayer : 0);
  /** What the walk needs of the build: its OV neurons' layers and width, its experts and its QK neurons. */
  const shape = $derived<Shape>({
    attnPer,
    attnLayers: new Set(indexed ? (lens.index!.ov?.layerMeta ?? []).flatMap((meta, layer) => (meta && !meta.missing && (meta.heads ?? 0) > 0 ? [layer] : [])) : []),
    experts: expertPer,
    queryPer,
    knPer: indexed ? lens.index!.k?.perLayer ?? 0 : 0,
    qnPer: indexed ? lens.index!.q?.perLayer ?? 0 : 0,
  });
  const focusKind = $derived<Kind>(lens.unit === "heads" ? "head" : isAttn ? "attn" : isExpert ? "expert" : isQuery ? "query" : lens.unit === "kn" ? "kn" : lens.unit === "qn" ? "qn" : "neuron");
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

  const isHead = $derived(lens.unit === "heads");
  /** Titles of units listed that the graph doesn't hold, by row key, as their records arrive. */
  let titles = $state.raw(new Map<string, { title: string; conf: number }>());
  const asked = new Set<string>();
  const LOADERS = { a: loadAttnWire, e: loadExpertWire, n: loadPoleWire, h: loadHeadWire, q: loadQueryWire,
    K: (model: string, id: number) => loadKQPoleWire(model, "kn", id), Q: (model: string, id: number) => loadKQPoleWire(model, "qn", id) };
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
  /** The inputs' row opening or closing: by a share of its height, with the gap above it. */
  function unfold(_node: Element) {
    if (reducedMotion()) return { duration: FAST, css: (t: number) => `opacity: ${t}` };
    return { duration: GLIDE, easing: ease, css: (t: number) => `overflow: hidden; grid-template-rows: ${t}fr; opacity: ${t}` };
  }
  const FIRES_WITH = { value: "with" as const, label: "Fires with", hint: "Active with it" };
  const hasHeadWeights = $derived((lens.index?.headWire ?? 0) > 1004);
  const modes = $derived<{ value: Mode; label: string; hint: string }[]>([
    { value: "context", label: tight ? "Context" : "In context", hint: "In real text" },
    ...(!isHead || hasHeadWeights ? [{ value: "weights" as const, label: tight ? "Weights" : "In the weights", hint: "From the weights" }] : []),
    FIRES_WITH,
  ]);
  // A view one kind of unit doesn't have stays chosen for when the page is on the other kind again.
  const shownMode = $derived<Mode>(modes.some((option) => option.value === mode) ? mode : "context");
  // A QK neuron has no value: its key unless the view is of its query (a head's query stays its query from one to the other).
  const shownChannel = $derived<Through>(isHead ? (channel === GATE || channel === ROUTER ? 0 : channel) : isAttn && channel === GATE ? GATE : isExpert && channel === ROUTER ? ROUTER
    : isQuery ? (channel === QUERY ? QUERY : KEY) : 0);
  const CHANNEL_KEYS = ["value", "query", "key", "gate", "router"] as const;
  const channels = $derived<{ value: string; label: string; hint: string }[]>(isHead ? [
    { value: "value", label: "Value", hint: shownMode === "weights" ? "Into its output" : "What it copies" },
    { value: "query", label: "Query", hint: shownMode === "weights" ? "Into its query" : "Sets where it looks" },
    { value: "key", label: "Key", hint: shownMode === "weights" ? "Into its keys" : "What it looks at" },
  ] : isAttn ? [
    { value: "value", label: "Value", hint: shownMode === "weights" ? "Into its value" : "What it carries" },
    { value: "gate", label: "Gate", hint: shownMode === "weights" ? "Into its gate" : "Opens its gate" },
  ] : isExpert ? [
    { value: "value", label: "Output", hint: shownMode === "weights" ? "Into its output" : "What it writes" },
    { value: "router", label: "Router", hint: shownMode === "weights" ? "Into its router" : "Gets it chosen" },
  ] : isQuery ? [
    // Its key writes its slot and its query reads it: each fires where it does, so Fires with keeps the switch too.
    { value: "key", label: "Key", hint: shownMode === "weights" ? "Into its key" : shownMode === "with" ? "Where it writes" : "What drives its key" },
    { value: "query", label: "Query", hint: shownMode === "weights" ? "Into its query" : shownMode === "with" ? "Where it reads" : "What drives its query" },
  ] : []);
  const setChannel = (value: string) => {
    const idx = CHANNEL_KEYS.indexOf(value as (typeof CHANNEL_KEYS)[number]);
    channel = (idx >= 0 ? idx : 0) as Through;
  };
  const reaches: { value: Reach; label: string; hint: string }[] = [
    { value: "near", label: "Near", hint: "Strongest links" },
    { value: "far", label: "Far", hint: "Until faint" },
    { value: "all", label: "All", hint: "Every link" },
  ];

  // Wait for the build's index (what the walk can follow) and for a neuron's or OV neuron's detail, so its clearer
  // side is known; heads and experts have one side.
  const ready = $derived(lens.selected !== null && indexed && (isHead || (isExpert ? expertPer > 0 : isAttn ? attnPer > 0 && lens.attnDetail !== null
    : isQuery ? queryPer > 0 && lens.queryDetail !== null : isKQ ? (isQN ? shape.qnPer : shape.knPer) > 0 && lens.kqDetail !== null : lens.neuronDetail !== null)));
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
    const focus = focusOf(lens.model, shape, lens.unit as "neurons" | "heads" | "attn" | "experts" | "query" | "kn" | "qn", lens.layer, lens.selected!, lens.side === 0 ? 1 : -1);
    void trace(lens.model, shape, focus, shownMode, reach, publish, () => latest === token, shownChannel);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      if (latest === token) latest = null;
    };
  });

  const nodeOf = $derived(new Map((graph?.nodes ?? []).map((node) => [node.key, node])));
  // The record the lists read is the graph's unit's, which for a moment after a step to another kind of unit is still the
  // last one's: the lists and the mix wait for a record of the kind the page is on (a neuron's has no query side).
  const focusNode = $derived(graph?.nodes.find((node) => node.side === "focus") ?? null);
  const focusWire = $derived(!stale && focusNode && focusNode.kind === focusKind ? focusNode.wire ?? null : null);
  /** The kind of unit the graph shown is of (the last unit's, while this one's is walked): what its key names. */
  const shownKind = $derived<Kind>(focusNode?.kind ?? focusKind);

  interface Row { key: string; kind: Kind; name: string; layer: number; index: number; href: string; value: number; title: string; low: boolean; mirrored: boolean; through: Through[]; shares?: [number, number] }

  function row(kind: Kind, [id, value]: Link, mirrored = false): Row {
    const key = nodeKey(kind, id);
    const wire: { title: string; conf: number } | undefined = nodeOf.get(key)?.wire ?? titles.get(key);
    const told = { key, kind, value, title: wire?.title ?? "", low: (wire?.conf ?? 100) < 25, mirrored, through: [] as Through[] };
    if (kind === "attn") {
      const { layer, neuron, pole } = poleOf(attnPer || 1, id);
      return { ...told, name: `${attnId(layer, neuron)} ${pole > 0 ? "+" : "−"}`, layer, index: neuron, href: lens.unitHref("attn", layer, neuron) };
    }
    if (kind === "query") {
      const { layer, neuron, pole } = poleOf(queryPer || 1, id);
      return { ...told, name: `${queryId(layer, neuron)} ${pole > 0 ? "+" : "−"}`, layer, index: neuron, href: lens.unitHref("query", layer, neuron) };
    }
    if (kind === "kn" || kind === "qn") {
      const { layer, neuron, pole } = poleOf((kind === "kn" ? shape.knPer : shape.qnPer) || 1, id);
      return { ...told, name: `${kqId(kind, layer, neuron)} ${pole > 0 ? "+" : "−"}`, layer, index: neuron, href: lens.unitHref(kind, layer, neuron) };
    }
    if (kind === "expert") {
      const { layer, expert } = expertOfKey(expertPer || 1, id);
      return { ...told, name: expertId(layer, expert), layer, index: expert, href: lens.unitHref("experts", layer, expert) };
    }
    if (kind === "head") {
      const { layer, head } = headOf(lens.model.heads, id);
      return { ...told, name: headId(lens.model, layer, head), layer, index: head, href: lens.unitHref("heads", layer, head) };
    }
    const { layer, neuron, pole } = poleOf(lens.model.mlp, id);
    return { ...told, name: `${neuronId(layer, neuron)} ${pole > 0 ? "+" : "−"}`, layer, index: neuron, href: lens.unitHref("neurons", layer, neuron) };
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

  /** A list of heads as the graph has them: where a layer's heads have OV neurons, the heads give way to those
   * wherever the record lists both (in context every record does; by weight a neuron's and an OV neuron's). */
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

  /** The OV neurons, experts or QK neurons it drives, each once, by the strongest of the inputs it reaches it
   * through (a QK neuron's key, its query, or both: "· key, query"). */
  function unitTargets(kind: "attn" | "expert" | "query", list: Link[]): Row[] {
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
  const queryTargets = (list: Link[]) => unitTargets("query", list);

  /** The input of a head this view is about: its value, unless it is on the query or the key (an OV neuron's: its value or its gate). */
  const input = $derived<Through>(shownChannel);
  const DRIVEN_TIPS = ["Into what it writes", "Into its query", "Into its keys", "Into its gate", "Into its router"];
  const WIRED_FROM_TIPS = ["Into its value, by weight", "Into its query, by weight", "Into its keys, by weight", "Into its gate, by weight", "Into its router, by weight"];
  const THROUGH = ["value", "query", "key", "gate", "router"];
  /** An input's name, an expert's value being its output. */
  const throughName = (kind: Kind, through: Through) => (kind === "expert" && through === 0 ? "output" : THROUGH[through]);
  /** What a share of an OV neuron's or an expert's input is of. */
  const attnInput = (whose: string, through: Through) => `${whose} ${through === GATE ? "gate" : "value"}`;
  const expertInput = (who: "it" | "that expert", through: Through) => (through === ROUTER ? `the router's margin for ${who}` : who === "it" ? "its output" : "that expert's output");

  const SHOWN = 8;
  /** Its siblings, as the walk found them once it settled (trace.ts): strongest first. */
  const siblingRows = $derived((graph?.nodes ?? [])
    .filter((node) => node.side === "sibling")
    .sort((a, b) => b.flow - a.flow)
    .slice(0, SHOWN)
    .map((node): Row => ({ ...row(node.kind, [node.id, node.flow]), shares: node.shares })));
  const siblingsTip = $derived(shownMode === "weights" ? (isQuery ? "Same wiring in, same layer" : "Same wiring, same layer") : "Same drivers, same layer");
  /** A QK neuron's input in words. */
  const queryInputName = (through: Through) => (through === QUERY ? "query" : "key");
  interface Side { title: string; tip: string; rows: Row[]; none?: string }
  let lastSides: Side[] = [];
  const sides = $derived.by((): Side[] => {
    if (!focusWire) return focusNode ? lastSides : [];
    return (lastSides = listsOf(focusWire));
  });
  function listsOf(focusWire: NonNullable<GraphData["nodes"][number]["wire"]>): Side[] {
    const { links } = focusWire;
    const byStrength = (rows: Row[]) => rows.sort((a, b) => Math.abs(b.value) - Math.abs(a.value)).slice(0, SHOWN);
    const drives = { title: "Drives", tip: "Later units", rows: byStrength([...links.drives.map((link) => row("neuron", link)), ...headTargets(links.drivesHeads), ...attnTargets(links.drivesOv), ...expertTargets(links.drivesExperts), ...queryTargets(links.drivesQk), ...links.drivesK.map((link) => row("kn", link)), ...links.drivesQ.map((link) => row("qn", link))]) };
    // Only once the walk has looked for them, so the list doesn't say None before it has.
    const siblings = graph?.settled || siblingRows.length ? [{ title: "Siblings", tip: siblingsTip, rows: siblingRows }] : [];
    // A QK neuron fires where it writes (its key) and where it reads (its query), with other poles at each.
    const withs = isQuery && input === QUERY ? focusWire.read?.with ?? [] : links.with;
    if (shownMode === "with") return [{ title: "Fires with", tip: "Active with it", rows: withs.slice(0, SHOWN).map((link) => row("neuron", link)) }];
    const from = isHead && input === 1 ? focusWire.query! : isHead && input === 2 ? focusWire.key! : isAttn && input === GATE ? focusWire.gate! : isExpert && input === ROUTER ? focusWire.router!
      : isQuery && input === QUERY ? focusWire.read! : { ...links, inHeads: links.inHeads ?? [] };
    const perInput = isHead || isAttn || isExpert;
    if (isKQ) {
      const other = isQN ? "kn" : "qn";
      const partners = { title: isQN ? "Looks for" : "Found by",
        tip: shownMode === "weights" ? `The ${isQN ? "K" : "Q"} neurons it pairs with through M` : `The ${isQN ? "K" : "Q"} neurons its matches ran through`,
        rows: byStrength((shownMode === "weights" ? links.pairs : links.matched).map((link) => row(other, link))) };
      if (shownMode === "weights") {
        const wired = [...collapsed(links.in), ...links.inOv.map((link) => row("attn", link))];
        return [
          ...(wired.length ? [{ title: "Wired from", tip: "Into its direction, by weight", rows: byStrength(wired) }] : []),
          partners,
          ...siblings,
        ];
      }
      const driven = [...links.driven.map((link) => row("neuron", link)), ...fineHeads(links.heads).map((link) => row("head", link)), ...links.drivenOv.map((link) => row("attn", link))];
      const feeds = attnTargets(links.drivesOv).map((item) => ({ ...item, through: [] }));
      return [
        ...(driven.length ? [{ title: "Driven by", tip: "Its activation's sources", rows: byStrength(driven) }] : []),
        partners,
        ...(feeds.length ? [{ title: "Feeds", tip: "Its layer's OV neurons its pairings move", rows: byStrength(feeds) }] : []),
        ...siblings,
      ];
    }
    if (shownMode === "weights") return [
      { title: "Wired from", tip: isQuery ? `Into its ${queryInputName(input)}, by weight` : perInput ? WIRED_FROM_TIPS[input] : "By weight",
        rows: byStrength([...collapsed(from.in), ...fineHeads(from.inHeads).map((link) => row("head", link)), ...from.inOv.map((link) => row("attn", link)), ...from.inExperts.map((link) => row("expert", link))]) },
      // Nothing leaves a QK neuron by weight: what its slot holds is written in context.
      isQuery ? { title: "Wired to", tip: "No weight leaves it", rows: [], none: "None: its slot is filled in context" }
        : { title: "Wired to", tip: "By weight", rows: byStrength([...collapsed(links.out), ...headTargets(links.outHeads), ...attnTargets(links.outOv), ...expertTargets(links.outExperts), ...queryTargets(links.outQk), ...links.outK.map((link) => row("kn", link)), ...links.outQ.map((link) => row("qn", link))]) },
      ...siblings,
    ];
    const driven = { title: "Driven by", tip: isQuery ? `What drives its ${queryInputName(input)}` : perInput ? DRIVEN_TIPS[input] : "Its activation's sources",
      rows: byStrength([...from.driven.map((link) => row("neuron", link)), ...fineHeads(from.heads).map((link) => row("head", link)), ...from.drivenOv.map((link) => row("attn", link))]) };
    // A QK neuron's reads go on into its layer's OV neurons, through what each carries (each once).
    if (isQuery) return [driven, { title: "Feeds", tip: "Its layer's OV neurons its reads go to", rows: byStrength(attnTargets(links.drivesOv).map((item) => ({ ...item, through: [] }))) }, ...siblings];
    // An OV neuron: its firing split over its QK slots (DeltaNet) or K & Q neurons (softmax), above what drives what it carries.
    const readRows = [...links.drivenQk.map((link) => row("query", link)), ...links.drivenK.map((link) => row("kn", link)), ...links.drivenQ.map((link) => row("qn", link))];
    const read = isAttn && input === 0 && readRows.length ? [{ title: "Read through", tip: links.drivenQk.length ? "The slots of its memory it read" : "The K and Q neurons moving its attention", rows: byStrength(readRows) }] : [];
    return [
      ...read,
      driven,
      // An expert drives what it does through its neurons: nothing lists the expert itself.
      ...(isExpert ? [] : [drives]),
      ...siblings,
    ];
  }
  // The titles of the rows shown that the graph doesn't hold.
  $effect(() => {
    const wanted = sides.flatMap((side) => side.rows).filter((item) => !item.title && !nodeOf.has(item.key));
    untrack(() => { for (const item of wanted) titleUnit(item.key); });
  });
  // A unit pointed at, in the graph or the lists, may be the next one opened: once the pointer has rested on it (as its
  // light waits for), its detail is read ahead.
  $effect(() => {
    const key = hovered;
    if (!key) return;
    untrack(() => {
      const at = nodeOf.get(key) ?? sides.flatMap((side) => side.rows).find((item) => item.key === key);
      if (at) lens.warmUnit(UNITS[at.kind], at.layer, at.index);
    });
  });
  /** One list giving way to the next: a new unit, or a new view of it (the last unit's stay as they are while this one's
   * graph is walked, whatever views this one has). */
  let lastList = "";
  const listKey = $derived.by(() => (stale && focusNode ? lastList : (lastList = `${focusNode?.key ?? ""}/${shownMode}/${shownChannel}`)));

  const UNITS = { neuron: "neurons", head: "heads", attn: "attn", expert: "experts", query: "query", kn: "kn", qn: "qn" } as const;
  const hrefFor = (kind: Kind, layer: number, index: number) => lens.unitHref(UNITS[kind], layer, index);
  // In the full-screen graph, a unit's mark opens it there (an OV neuron or a QK neuron in its head, under the
  // Attention tab, as a neuron in its expert under the MLP's, where the page is grouped so).
  const graphHref = (kind: Kind, layer: number, index: number) => lens.hrefFor({ unit: UNITS[kind], layer, index,
    group: (kind === "neuron" || kind === "attn" || kind === "query" || kind === "kn" || kind === "qn") && lens.grouped && lens.tab === (kind === "neuron" ? "neurons" : "heads"), graph: true });
  const navFocus = $derived(navGraph?.nodes.find((node) => node.side === "focus") ?? null);
  const focusName = $derived(navFocus ? unitName(lens.model, navFocus) : "");
  const shownValue = (title: string, { value, kind, shares }: Row) => {
    // (A QK neuron wires to nothing, so by weight its siblings share only what feeds it.)
    if (title === "Siblings") return isQuery && shownMode === "weights" ? `↑${shares?.[0] ?? 0}` : `↑${shares?.[0] ?? 0} ↓${shares?.[1] ?? 0}`;
    if ((title === "Looks for" || title === "Found by") && (kind === "kn" || kind === "qn")) return shownMode === "weights" ? `M ${Math.abs(value).toFixed(3)}` : percent(Math.abs(value));
    if (shownMode === "with") return `${Math.round(value * 5)} of 5`;
    // A push into a head is unsigned; into an expert, signed only from a pole into its router.
    if (shownMode === "weights") return isHead || kind === "head" ? Math.abs(value).toFixed(2) : kind === "expert" ? `${value < 0 ? "−" : ""}${Math.abs(value).toFixed(2)}` : `${value >= 0 ? "+" : "−"}${Math.abs(value).toFixed(2)}`;
    return `${value >= 0 ? "+" : "−"}${percent(Math.abs(value))}`;
  };
  /** What a row's number is. */
  function valueTip(title: string, { value, kind, through, shares }: Row): string {
    if (title === "Siblings") return siblingTip(shares ?? [0, 0], shownMode, kind, input);
    if (title === "Fires with") return `Active at ${Math.round(value * 5)} of its first 5 top firings`;
    if (title === "Looks for" || title === "Found by") return shownMode === "weights" ? "|M|: how much the pair raises the logit, per unit of each" : `Its share of this ${isQN ? "Q" : "K"} neuron's matches`;
    const self = isHead ? "head's" : isAttn ? "OV neuron's" : isExpert ? "expert's" : isQuery ? "QK neuron's" : "MLP neuron's";
    const selfInput = isExpert ? (input === ROUTER ? "router margin" : "output") : THROUGH[input];
    if (title === "Wired from") return isHead || isAttn || isExpert || isQuery ? `How far its firing moves this ${self} ${selfInput}` : "How far its firing moves this MLP neuron";
    if (title === "Wired to") return kind === "head" || kind === "attn" || kind === "expert" || kind === "query"
      ? `How far this ${self} firing moves that ${kind === "head" ? "head's" : kind === "attn" ? "OV neuron's" : kind === "query" ? "QK neuron's" : "expert's"} ${throughName(kind, through[0] ?? 0)}` : `How far this ${self} firing moves it`;
    // Its share of the read part (in the pole the part pushes it toward), and the slot's share of what that OV neuron carries.
    if (title === "Feeds") return `${value >= 0 ? "" : "−"}${percent(Math.abs(value))} of what it reads goes to that OV neuron`;
    if (title === "Read through") return `${value >= 0 ? "" : "−"}${percent(Math.abs(value))} of what it carries, read through that slot`;
    const what = title === "Driven by"
      ? (isHead ? headInput("it", input) : isAttn ? attnInput("its", input) : isExpert ? expertInput("it", input) : isQuery ? `its ${queryInputName(input)}` : "its activation")
      : (kind === "head" ? headInput("that head", through[0] ?? 0) : kind === "attn" ? attnInput("that OV neuron's", through[0] ?? 0)
        : kind === "expert" ? expertInput("that expert", through[0] ?? 0) : kind === "query" ? `that QK neuron's ${queryInputName(through[0] ?? KEY)}` : "that MLP neuron's activation");
    return `${value >= 0 ? "" : "−"}${percent(Math.abs(value))} of ${what}`;
  }
  // A share can run past the whole, with another taking it back.
  const signedPercent = (value: number) => `${value < -0.005 ? "−" : ""}${percent(Math.abs(value) < 0.005 ? 0 : Math.abs(value))}`;
  const top = (rows: Row[]) => Math.max(1e-9, ...rows.map((r) => Math.abs(r.value)));
  let lastMix: [number, number, number] | null = null;
  const mix = $derived.by(() => {
    // The last unit's, while this one's graph is walked (as the lists are).
    if (stale && focusNode) return lastMix;
    return (lastMix = !focusWire || (isKQ && focusWire.mix.every((v) => v === 0)) || shownMode === "weights" || shownMode === "with" ? null : isHead && input === 1 ? focusWire.query!.mix : isHead && input === 2 ? focusWire.key!.mix
      : isAttn && input === GATE ? focusWire.gate!.mix : isExpert && input === ROUTER ? focusWire.router!.mix : isQuery && input === QUERY ? focusWire.read!.mix : focusWire.mix);
  });
  const mixTip = $derived(`Where ${isHead ? headInput("it", input) : isAttn ? (input === GATE ? "what opens its gate" : "what it carries") : isExpert ? expertInput("it", input)
    : isQuery ? `its ${queryInputName(input)}` : "its activation"} comes from`);
  const showsHeads = $derived(graph?.nodes.some((node) => node.kind === "head") ?? false);
  const showsAttn = $derived(graph?.nodes.some((node) => node.kind === "attn") ?? false);
  const showsQuery = $derived(graph?.nodes.some((node) => node.kind === "query") ?? false);
  const showsKN = $derived(graph?.nodes.some((node) => node.kind === "kn") ?? false);
  const showsQN = $derived(graph?.nodes.some((node) => node.kind === "qn") ?? false);
  const showsNeurons = $derived(graph?.nodes.some((node) => node.kind === "neuron") ?? false);
  const showsAgainst = $derived(graph?.edges.some((edge) => edge.value < 0) ?? false);
</script>

<aside class="rail" id="connections" aria-label="Connections" aria-busy={stale} bind:this={rail} style:min-height={hold.minHeight}>
  <div class="figure" bind:this={figure}>
    <div class="tools">
      <!-- Only some units have inputs to choose between (and Fires with has none): their row opens and closes, folded
           with the gap above it, so the graph under the tools glides to its place rather than jumping a row. -->
      <div class="segs">
        {#if modes.length > 1}<Segmented options={modes} value={shownMode} onchange={(value: Mode) => (mode = value)} label="Which connections" />{/if}
        {#if channels.length > 1 && (shownMode !== "with" || isQuery)}
          <div class="fold" transition:unfold><div class="folded"><Segmented options={channels} value={CHANNEL_KEYS[shownChannel]} onchange={setChannel} label="Which input" /></div></div>
        {/if}
      </div>
      <div class="reach" class:off={shownMode === "with"} inert={shownMode === "with"}><Tabs options={reaches} value={reach} onchange={(value: string) => (reach = value as Reach)} label="How far" /></div>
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
      <Navigator graph={navGraph} model={lens.model} mode={shownMode} modes={modes} onmode={(value: Mode) => (mode = value)} channel={shownChannel} {channels} onchannel={setChannel} {reach} {reaches} onreach={(value: Reach) => (reach = value)}
        {hovered} {point} {titles} ask={titleUnit} href={graphHref} name={focusName} title={navFocus?.wire?.title ?? ""} close={() => lens.setGraph(false)} />
      {/await}
    {/if}
    {#if graph && !lens.graphOpen}
      <div class="held" class:faint inert={stale}>
      <Graph {graph} model={publishedModel} mode={shownMode} channel={shownChannel} href={hrefFor} hovered={lit} {point} onpick={pick} {titles} ask={titleUnit} />
      </div>
      {#if picked}<Card {picked} close={() => (picked = null)} fixed />{/if}
      <ul class="key meta" class:faint aria-label="Key">
        {#if showsNeurons || shownKind === "neuron"}<li data-tip="Larger is stronger"><UnitMark kind="neuron" color="var(--tint)" />MLP neuron</li>{/if}
        {#if showsAttn}<li data-tip="One channel of a head"><UnitMark kind="attn" color="var(--tint)" />OV neuron</li>{/if}
        {#if showsQuery || shownKind === "query"}<li data-tip="One slot of a head's memory: its key writes it, its query reads it"><UnitMark kind="query" color="var(--tint)" />QK neuron</li>{/if}
        {#if showsHeads}<li data-tip="Above its layer's MLP neurons"><UnitMark kind="head" color="var(--tint)" />Head</li>{/if}
        {#if shownKind === "expert"}<li data-tip="Followed through its MLP neurons"><UnitMark kind="expert" color="var(--tint)" />Expert</li>{/if}
        {#if showsKN || shownKind === "kn"}<li data-tip="One channel of a key-value head's keys"><UnitMark kind="kn" color="var(--tint)" />K neuron</li>{/if}
        {#if showsQN || shownKind === "qn"}<li data-tip="One channel of a query head's queries"><UnitMark kind="qn" color="var(--tint)" />Q neuron</li>{/if}
        {#if shownMode !== "with"}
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
    {#each sides as side (side.title)}
      <section class="side">
        <h3 class="head" data-tip={side.tip}>{side.title}</h3>
        <Swap key={listKey}>
          <div class="rows">
            {#each side.rows as item, i (item.key)}
              <a class="row rise" style:--i={i} class:on={lit === item.key} href={item.href} onpointerenter={() => point(item.key)} onpointerleave={() => point(null)} onfocus={() => point(item.key)} onblur={() => point(null)}>
                <span class="id"><UnitMark kind={item.kind} color={(item.kind === "kn" || item.kind === "qn" ? depthColor2 : depthColor)(publishedModel, item.layer)} />{item.name}{#if item.mirrored}<span class="mirror" data-tip="Other side pushes opposite">±</span>{/if}{#if item.through.length}<span data-tip={`The inputs of that ${item.kind === "attn" ? "OV neuron" : item.kind === "expert" ? "expert" : item.kind === "query" ? "QK neuron" : "head"} it reaches, strongest first`}>· {item.through.map((through) => throughName(item.kind, through)).join(", ")}</span>{/if}</span>
                <span class="value" data-tip={valueTip(side.title, item)}><Meter value={Math.abs(item.value) / top(side.rows)} label={valueTip(side.title, item)} />{shownValue(side.title, item)}</span>
                <span class="title" class:low={item.low}>{#key item.title}<span in:fadeIn>{#if item.title}<LabelText text={item.title} lent={!!publishedModel.labelsFrom} />{:else}&nbsp;{/if}</span>{/key}</span>
              </a>
            {:else}
              <p class="meta none">{side.none ?? "None"}</p>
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
  .key { display: flex; flex-wrap: wrap; gap: var(--s1) var(--s4); margin: 0; padding: 0; font-weight: 400; list-style: none; }
  .key li { display: inline-flex; align-items: center; gap: 6px; cursor: help; }
  .key .line { flex: none; width: 18px; height: 2px; border-radius: 1px; background: var(--tint); }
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
  .mirror { cursor: help; }
  .value { display: inline-flex; align-items: center; gap: var(--s2); color: var(--ink2); font: var(--type-meta); font-weight: 400; font-variant-numeric: tabular-nums; cursor: help; }
  .title { grid-column: 1 / -1; font: var(--type-small); text-wrap: pretty; }
  .low { color: var(--ink3); }
  .none { padding: 0 var(--s3); font-weight: 400; }
</style>
