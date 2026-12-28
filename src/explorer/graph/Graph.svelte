<script lang="ts">
  import { onDestroy, untrack } from "svelte";
  import { Icon, fadeIn, fadeOut, hideTip } from "@stdlogits/logprob";
  import { bandOf, depthColor, type ModelInfo } from "../../lib/models";
  import { percent } from "../../lib/data";
  import { fittedAt, isNeuron, type Input, type Site } from "../../lib/units";
  import { Ink, OVERSCAN, type View } from "./ink";
  import { gridOf, layout, rows, spanOf, type Crop, type Layout, type Open, type Spot } from "./layout";
  import { Stage, type Look, type Seated, type Shown } from "./stage";
  import { isMatch, sharedInput, siblingTip, unitName, type Graph, type GraphEdge, type Mode } from "./trace";
  import type { Picked } from "./Card.svelte";

  // The unit's directed graph, drawn at true depth: a band per layer down the page, so what feeds it
  // sits above it and what it feeds below. A dot is a neuron's side and a bar a head, in the depth
  // colour of its layer and as large as the flow through it (a QK neuron a diamond, a K and a Q neuron its halves, in a
  // row above their layer's attention); a link is as heavy as its flow, grey and
  // dashed where it pushes against. Pointing at a unit lights what connects it to the centre. The
  // stage (stage.ts) owns where everything is and how it moves; this owns what each thing looks like.
  // The links are drawn on a canvas (ink.ts): its own, behind the marks, or the navigator's, which sits
  // outside its zoom and draws them under its view, so they stay sharp at any zoom. A touch, with no
  // hover to show a unit's tip, opens its card (onpick) where a mouse's click would go straight there.
  let { graph, model, mode, input = "read", href, hovered, point, height = 780, open, labels = null, labelScale = 1, axis = true, onlaid, onpick, found = null, wave = null, round = 0, surface, titles = null, ask }: {
    graph: Graph;
    model: ModelInfo;
    mode: Mode;
    /** The input of the unit the view is of. */
    input?: Input;
    href: (site: Site, layer: number, unit: number) => string;
    hovered: string | null;
    /** The pointer has come to this unit, or left (null). */
    point: (key: string | null) => void;
    height?: number;
    /** The navigator's spacing: at its own size, with room under each mark for its title. */
    open?: Open;
    /** The units whose titles are shown, and on which side of the mark. */
    labels?: Map<string, Spot> | null;
    /** How much the titles are scaled against the marks: the navigator keeps them one size on screen at any zoom. */
    labelScale?: number;
    /** The layer numbers down the left. */
    axis?: boolean;
    /** Where it was laid out. */
    onlaid?: (placed: Layout) => void;
    /** A unit tapped (by touch or pen): its card, in place of going there. */
    onpick?: (picked: Picked) => void;
    /** What a search found (the navigator's): the rest falls away, and links between two found stand out. */
    found?: Set<string> | null;
    /** How long each unit waits (ms) before it falls away or rings, so the change spreads out from the middle of the screen. */
    wave?: Map<string, number> | null;
    /** Which search this is: each new one rings what it found again. */
    round?: number;
    /** A canvas of the navigator's own to draw the links on, its size on screen, and its view of the graph. */
    surface?: { canvas: HTMLCanvasElement; width: number; height: number; view: View } | null;
    /** Labels read for units the walk hasn't reached yet, by node key, and how to ask for one (a node pointed at). */
    titles?: Map<string, { title: string }> | null;
    ask?: (key: string) => void;
  } = $props();

  let width = $state(0);
  // The rail keeps every row as far from the next whatever a layer has of them, so the row of what finds a layer's
  // attention its place makes it taller rather than packing its rows closer; the navigator sets its own height.
  const HEIGHT = $derived(open ? height : height * gridOf(model).count / (2 * model.layers));
  // The rail shows only the layers its graph reaches, as far apart as ever, with the same room above the first
  // row and below the last (a graph of a row or two gets a little more, evenly); the axis marks what it leaves
  // out with ^ and v. The navigator shows them all, to pan through.
  const PAD = 28;
  const SHORTEST = 140;
  const crop = $derived.by((): Crop | null => {
    if (open || !axis) return null;
    const span = spanOf(graph, model);
    if (!span) return null;
    const all = rows(graph, HEIGHT, model);
    const reach = all.row(span[1]) - all.row(span[0]);
    return { first: span[0], last: span[1], pad: Math.max(PAD, (SHORTEST - reach) / 2) };
  });
  /** The box: the crop's rows and its room, or the whole height. */
  const BOX = $derived.by(() => {
    if (!crop) return HEIGHT;
    const all = rows(graph, HEIGHT, model);
    return all.row(crop.last) - all.row(crop.first) + 2 * crop.pad;
  });
  // While its walk is still adding to it, the rail's box is never shorter than what stood there before (the last
  // settled graph, or the room kept for the first): a new unit's first links alone would close it up, and the key and
  // the lists under it would rise and come back down as it fills. Settled, it glides to its own height, once.
  let rested = untrack(() => (open || !axis ? 0 : height));
  $effect(() => { if (graph.settled) rested = BOX; });
  const box = $derived(graph.settled ? BOX : Math.max(BOX, untrack(() => rested)));
  let shown = $state.raw<Shown>({ nodes: [], edges: [] });
  const stage = new Stage(() => (shown = stage.shown()));
  onDestroy(() => stage.destroy());

  /** Each node's layer, for its links' colour: kept for as long as the model is, so a link leaving still finds its ends. */
  const layers = new Map<string, number>();
  let layersOf = "";

  let laidOut = 0;
  $effect(() => {
    const next = graph;
    const across = width;
    const cropped = crop;
    void HEIGHT;
    if (across <= 0) return;
    untrack(() => {
      if (layersOf !== model.id) { layers.clear(); layersOf = model.id; }
      for (const n of next.nodes) layers.set(n.key, n.layer);
      const placed = layout(next, across, HEIGHT, model, next.settled ? undefined : stage.targets(), open, cropped ?? undefined);
      const snap = laidOut > 0 && across !== laidOut && !open;
      laidOut = across;
      shown = stage.update(next, placed, snap);
      onlaid?.(placed);
    });
  });
  const seat = (el: HTMLElement, key: string) => stage.attachNode(el, key);
  const titled = (el: HTMLElement, place: [string, Spot]) => stage.attachTitle(el, place);

  const top = $derived(graph.edges.reduce((max, e) => Math.max(max, e.flow), 1e-9));
  /** The unit at the centre. */
  const focus = $derived(graph.nodes.find((n) => n.side === "focus") ?? null);

  // What connects the pointed-at unit to the centre: every link on a path through it.
  const lit = $derived.by(() => {
    if (!hovered) return null;
    const start = graph.nodes.find((n) => n.key === hovered);
    if (!start) return null;
    const edges = new Set<string>();
    const nodes = new Set<string>([hovered]);
    if (start.side === "focus") {
      for (const e of graph.edges) if (e.from === hovered || e.to === hovered) { edges.add(e.key); nodes.add(e.from); nodes.add(e.to); }
      return { edges, nodes };
    }
    // A sibling: what it shares with the unit, and the unit's own links to that.
    const siblings = new Set(graph.nodes.filter((n) => n.side === "sibling").map((n) => n.key));
    if (start.side === "sibling") {
      const shared = new Set<string>();
      for (const e of graph.edges) if (e.from === hovered || e.to === hovered) { edges.add(e.key); shared.add(e.from === hovered ? e.to : e.from); }
      for (const e of graph.edges) {
        if ((e.from === focus?.key && shared.has(e.to)) || (e.to === focus?.key && shared.has(e.from))) { edges.add(e.key); nodes.add(e.from); nodes.add(e.to); }
      }
      for (const key of shared) nodes.add(key);
      return { edges, nodes };
    }
    // Toward the unit: forward along links from above it, backward from below it, never through a sibling, and
    // ending at the unit: its link in lights, but what lies on its other side has nothing to do with this one.
    const onward = new Map<string, GraphEdge[]>();
    for (const e of graph.edges) {
      if (siblings.has(e.from) || siblings.has(e.to)) continue;
      const here = start.side === "up" ? e.from : e.to;
      const list = onward.get(here);
      if (list) list.push(e);
      else onward.set(here, [e]);
    }
    const stack = [hovered];
    while (stack.length) {
      for (const e of onward.get(stack.pop()!) ?? []) {
        const next = start.side === "up" ? e.to : e.from;
        edges.add(e.key);
        if (!nodes.has(next)) { nodes.add(next); if (next !== focus?.key) stack.push(next); }
      }
    }
    return { edges, nodes };
  });

  /** Whether a unit's title was written for the labelled sibling's. */
  const lentTitle = (n: { site: Site; layer: number }) => !!model.labelsFrom && !fittedAt(model, n.site, n.layer);
  const nameOf = (n: Parameters<typeof unitName>[1]) => unitName(model, n);
  /** How it stands to the unit, under its title in the tip. */
  function standing(n: Seated): string | undefined {
    if (n.side === "focus") return undefined;
    if (n.side === "sibling") return siblingTip(n.shares ?? [0, 0], mode, n.site, input);
    if (mode === "with") return `Active at ${Math.round(n.flow * 5)} of its first 5 top firings`;
    if (mode !== "weights") {
      const shareOf = (part: number) => percent(Math.min(1, part), part < 0.1 ? 1 : 0);
      if (n.side === "up") return `${shareOf(n.flow)} of ${sharedInput(focus?.site ?? "mlp", input)}`;
      // A unit reached through its value and another of its inputs has both in its flow; what it carries is the value's
      // share alone.
      if (n.site === "head") return n.onward > 0 ? `${shareOf(n.onward)} of what this head writes` : `${shareOf(n.flow)} of where this head looks`;
      if (n.site === "ov") return n.onward > 0 ? `${shareOf(n.onward)} of what this OV neuron carries` : `${shareOf(n.flow)} of what opens this OV neuron's gate`;
      // A path into a K, Q or QK neuron goes on through it into the OV neurons it feeds.
      return `${shareOf(n.flow)} of ${n.site === "qk" ? "this QK neuron's key and query" : sharedInput(n.site, n.site === "mlp" ? "read" : (n.site as Input), n.site === "mlp" ? "this MLP neuron's" : `this ${n.site.toUpperCase()} neuron's`)}`;
    }
    return `${n.hop === 1 ? "1 link" : `${n.hop} links`} ${n.side === "up" ? "up" : "down"}, by weight`;
  }
  // A tap shows the unit's card rather than its tip, which Logprob shows on a touch's pointerover (on the page's
  // root, which a delegated handler would reach too late) and its pointerdown (on the document). A touch that
  // turned into a scroll of the page is cancelled, and no tap: a key's Enter after it still goes there.
  // A node's tip is its name over its label, and the label is its record's, which the walk reads after it has drawn the
  // node: a tip opened in between had only the name, and filled in a moment later. So a node has no tip until its
  // label is in (or the walk is over, and the name is all there is), and opens it whole; one the pointer rests on is
  // asked for at once, ahead of the walk's turn. Logprob's tips look at a target as the pointer comes to it, so a node
  // that gets its tip under a pointer already at rest says so (`late`).
  const labelOf = (node: Seated) => node.wire?.title ?? titles?.get(node.key)?.title;
  const told = (node: Seated) => !!node.wire || !!titles?.has(node.key) || graph.settled;
  const REST = 40;
  let resting = 0;
  function rest(node: Seated | null) {
    clearTimeout(resting);
    if (node && ask && !told(node)) resting = window.setTimeout(() => ask(node.key), REST);
  }
  onDestroy(() => clearTimeout(resting));
  function late(el: HTMLElement, has: boolean) {
    let frame = 0;
    return {
      update(now: boolean) {
        if (now && !has) frame = requestAnimationFrame(() => { if (el.matches(":hover")) el.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" })); });
        has = now;
      },
      destroy: () => cancelAnimationFrame(frame),
    };
  }
  let touched = false;
  function hush(el: HTMLElement) {
    const over = (event: PointerEvent) => { if (event.pointerType !== "mouse" && onpick) event.stopPropagation(); };
    el.addEventListener("pointerover", over);
    return { destroy: () => el.removeEventListener("pointerover", over) };
  }
  function pressed(event: PointerEvent) {
    touched = event.pointerType !== "mouse";
    if (touched && onpick) {
      event.stopPropagation();
      hideTip();
    }
  }
  function clicked(event: MouseEvent, node: Seated) {
    const touch = touched;
    touched = false;
    if (!touch || !onpick || event.defaultPrevented) return;
    event.preventDefault();
    hideTip();
    onpick({ key: node.key, site: node.site, name: nameOf(node), title: labelOf(node) ?? "", lent: lentTitle(node), sub: standing(node), href: href(node.site, node.layer, node.unit), color: depthColor(model, node.layer) });
  }
  const depth = $derived(rows(graph, HEIGHT, model, crop ?? undefined));
  /** The layer numbers down the left, every fifth; with the rail cropped, those it shows, and at its top a ^ for
   * the layers above it leaves out (at its bottom a v for those below), with a number too close to one dropped. */
  type Tick = { key: string; y: number; layer?: number; edge?: "up" | "down"; count?: number; from?: number; to?: number };
  const ticks = $derived.by((): Tick[] => {
    if (!axis) return [];
    const every = Array.from({ length: model.layers }, (_, layer) => layer).filter((layer) => layer % 5 === 0);
    if (!crop) return every.map((layer) => ({ key: `${layer}`, y: depth.mlp(layer), layer }));
    const top = depth.layerAt(crop.first);
    const bottom = depth.layerAt(crop.last);
    const edges: Tick[] = [];
    if (top > 0) edges.push({ key: "up", y: depth.row(crop.first), edge: "up", count: top, from: 0, to: top - 1 });
    if (bottom < model.layers - 1) edges.push({ key: "down", y: depth.row(crop.last), edge: "down", count: model.layers - 1 - bottom, from: bottom + 1, to: model.layers - 1 });
    const numbers = every
      .filter((layer) => layer >= top && layer <= bottom)
      .map((layer): Tick => ({ key: `${layer}`, y: depth.mlp(layer), layer }))
      .filter((tick) => edges.every((edge) => Math.abs(edge.y - tick.y) >= 16));
    return [...edges, ...numbers].sort((a, b) => a.y - b.y);
  });

  // The links: as heavy as their flow, in the depth colour of their upstream end, grey and dashed where they
  // push against; with a unit lit, what connects it stands out and the rest all but goes.
  let own = $state<HTMLCanvasElement>();
  /** How far the canvas reaches past the box above and below, so a link bending past a row at the edge isn't cut.
   * Not across: the marks keep inside the box's gutters (layout.ts), and a canvas wider than the box would widen a phone's page. */
  const MARGIN = 8;
  let ink = $state.raw<Ink | null>(null);
  function look(edge: GraphEdge): Look {
    const strength = Math.sqrt(Math.min(1, edge.flow / top));
    const against = edge.value < 0;
    const ends = found ? Number(found.has(edge.from)) + Number(found.has(edge.to)) : 0;
    return {
      color: ink ? ink.color(against ? "var(--ink3)" : depthColor(model, layers.get(edge.from) ?? 0)) : "",
      width: 0.7 + 3.3 * strength,
      alpha: lit ? (lit.edges.has(edge.key) ? 0.95 : 0.06) : found ? [0.03, 0.12, 0.5 + 0.45 * strength][ends] : 0.28 + 0.5 * strength,
      against,
    };
  }
  /** Out of what a search found, unless it lies on what the pointed-at unit lights. */
  const away = (key: string) => !!found && !found.has(key) && !(lit && lit.nodes.has(key));
  /** Faded while another unit is lit. */
  const dim = (key: string) => !!lit && !lit.nodes.has(key) && !away(key);
  /** The canvas alone, so the navigator's view moving doesn't make the painter anew. */
  const canvas = $derived(surface?.canvas ?? own);
  $effect(() => {
    if (!canvas) return;
    // The navigator's canvas draws past the screen, so a pan mostly moves what is drawn.
    const made = new Ink(canvas, () => stage.restyle(false), untrack(() => (surface ? OVERSCAN : 0)));
    ink = made;
    untrack(() => stage.draw(made, look, (key) => dim(key) || away(key), (n) => depthColor(model, n.layer)));
    return () => {
      made.destroy();
      if (ink === made) ink = null;
    };
  });
  // Its size and view, and the titles' scale against the marks (which a zoom changes with the view); then
  // draw as things stand, once.
  $effect(() => {
    if (!ink) return;
    const scale = labelScale;
    if (surface) {
      ink.resize(surface.width, surface.height);
      ink.setView(surface.view);
    } else {
      ink.resize(width, BOX + 2 * MARGIN);
      ink.setView({ k: 1, tx: 0, ty: MARGIN });
    }
    untrack(() => {
      stage.scaleTitles(scale);
      stage.redraw();
    });
  });
  // A unit lit or let go, the strongest link changed, a new model's colours: every link takes its look again.
  $effect(() => {
    void lit;
    void found;
    void top;
    void model;
    if (ink) untrack(() => stage.restyle());
  });
</script>

<div class="graph" bind:clientWidth={width} style:height={`${box}px`} data-settled={graph.settled ? "" : undefined}>
  {#if width > 0}
    {#each ticks as tick, i (tick.key)}
      {#if tick.edge}
        <span class="tick edge" style:--i={i} style:top={`${tick.y}px`} data-tip={`${tick.count} more ${tick.count === 1 ? "layer" : "layers"} ${tick.edge === "up" ? "above" : "below"}`} aria-label={`${tick.count} more ${tick.count === 1 ? "layer" : "layers"} ${tick.edge === "up" ? "above" : "below"}`}><Icon name={tick.edge} size={14} /></span>
      {:else}
        <span class="tick" style:--i={i} style:top={`${tick.y}px`} data-tip-title={`Layer ${tick.layer}`} data-tip={bandOf(model, tick.layer!).name}>{tick.layer}</span>
      {/if}
    {/each}
    {#if !surface}<canvas class="links" bind:this={own} style:left="0" style:top={`${-MARGIN}px`} aria-hidden="true"></canvas>{/if}
    <!-- The rail's marks take no tab stops (hundreds, before its lists, which name the strongest of them); the navigator's all do. -->
    {#each shown.nodes as node (node.key)}
      <a
        class="node"
        class:focus={node.side === "focus"}
        class:hot={hovered === node.key}
        class:dim={dim(node.key)}
        class:away={away(node.key)}
        class:found={found?.has(node.key)}
        class:turned={isMatch(node.site)}
        class:k={node.site === "k"}
        class:q={node.site === "q"}
        style:--wave={wave ? `${wave.get(node.key) ?? 0}ms` : undefined}
        style:--ring={round % 2 ? "ring-a" : "ring-b"}
        style:--c={depthColor(model, node.layer)}
        use:seat={node.key}
        use:hush
        href={href(node.site, node.layer, node.unit)}
        tabindex={open ? undefined : -1}
        use:late={told(node)}
        data-tip={told(node) ? labelOf(node) || nameOf(node) : undefined}
        data-tip-lent={labelOf(node) && lentTitle(node) ? "body" : undefined}
        data-tip-title={told(node) ? nameOf(node) : undefined}
        data-tip-sub={told(node) ? standing(node) : undefined}
        aria-label={`${nameOf(node)}${node.wire?.title ? `: ${node.wire.title}` : ""}`}
        onpointerenter={() => { point(node.key); rest(node); }}
        onpointerleave={() => { point(null); rest(null); }}
        onfocus={() => point(node.key)}
        onblur={() => point(null)}
        onpointerdown={pressed}
        onpointercancel={() => (touched = false)}
        onclick={(event) => clicked(event, node)}
      ><i style:background={depthColor(model, node.layer)}></i>{#if labels?.has(node.key)}<span class="label {labels.get(node.key)}" class:lent={!!node.wire?.title && lentTitle(node)} use:titled={[node.key, labels.get(node.key)!]} in:fadeIn out:fadeOut>{node.wire?.title || nameOf(node)}</span>{/if}</a>
    {/each}
  {/if}
</div>

<style>
  .graph { position: relative; min-width: 0; transition: height var(--glide) var(--ease); }
  .links { position: absolute; pointer-events: none; }
  .tick {
    position: absolute;
    left: 0;
    width: 20px;
    color: var(--ink3);
    font: var(--type-meta);
    font-weight: 400;
    font-variant-numeric: tabular-nums;
    text-align: end;
    translate: 0 -50%;
    cursor: help;
    transition: top var(--glide) var(--ease);
    animation: appear var(--in) var(--ease) backwards;
    animation-delay: calc(min(var(--i) * 24ms, 160ms));
  }
  @keyframes appear { from { opacity: 0; } }
  .tick.edge { display: flex; justify-content: flex-end; color: var(--ink2); }
  /* The stage moves the link and fades it, at the size its mark is going to; the mark inside grows to fill it by a
     transform. It sets the mark's corner too, --r (layout.ts: round in the MLP, a tile's corner in the attention). */
  .node { position: absolute; left: 0; top: 0; display: block; }
  .node::after { content: ""; position: absolute; inset: -6px; }
  .node i {
    display: block;
    width: 100%;
    height: 100%;
    border-radius: var(--r, 50%);
    transition: opacity var(--in) var(--ease), scale var(--fast) var(--ease), background-color var(--glide) var(--ease);
  }
  /* A QK neuron's diamond: a square turned 45° inside its box, which is the diamond's (layout.ts). A K neuron's box is as
     tall as the diamond's upper half and a Q neuron's as its lower: the square hangs past it, cut at the flat side. */
  .turned i { width: 70.71%; height: 70.71%; margin: 14.64%; rotate: 45deg; }
  .turned.found::before { inset: calc(14.64% - 3px); rotate: 45deg; }
  .turned:is(.k, .q) { --half: 29.29%; }
  .turned:is(.k, .q) i { height: 141.42%; margin: 0; position: absolute; left: 14.64%; }
  .turned.k i { top: var(--half); clip-path: polygon(0 0, 100% 0, 0 100%); }
  .turned.q i { bottom: var(--half); clip-path: polygon(100% 0, 100% 100%, 0 100%); }
  .turned.found:is(.k, .q)::before { inset: 0; rotate: none; border-radius: var(--r); }
  /* A search: what it didn't find falls away and what it found rings once, both spreading out from the middle
     of the screen (--wave); each new search rings again (--ring alternates between two names for one ring). */
  .node i { transition-delay: var(--wave, 0ms), 0ms, 0ms; }
  .away i { opacity: 0.12; scale: 0.7; }
  .away .label { opacity: 0; }
  .found::before {
    content: "";
    position: absolute;
    inset: -3px;
    border-radius: calc(var(--r, 50%) + 3px);
    box-shadow: 0 0 0 2px var(--c);
    opacity: 0;
    pointer-events: none;
    animation: var(--ring) calc(2 * var(--glide)) var(--ease) var(--wave, 0ms) both;
  }
  @keyframes ring-a { from { opacity: 0.9; scale: 0.6; } to { opacity: 0; scale: 2.2; } }
  @keyframes ring-b { from { opacity: 0.9; scale: 0.6; } to { opacity: 0; scale: 2.2; } }
  @media (prefers-reduced-motion: reduce) { .found::before { animation: none; } .node i { transition-delay: 0ms; } }
  /* The unit itself: its mark is open at the core, the page showing through, so it is never taken for the focus ring
     (an outline, round the mark). The core is the surface's own colour (the page, the navigator and the link card are
     all paper), not a hole cut in the mark: a link passing behind the unit would cross a hole. */
  .focus { z-index: 1; }
  .focus i { position: relative; }
  .focus i::after {
    content: "";
    position: absolute;
    inset: 30%;
    border-radius: calc(0.4 * var(--r, 50%));
    background: var(--paper);
    animation: appear var(--glide) var(--ease) backwards;
  }
  /* Half a diamond's core is the half's own shape, drawn in from all three sides alike, so its rim is even. */
  .focus.turned:is(.k, .q) i::after { width: 40%; height: 40%; border-radius: 0; }
  .focus.turned.k i::after { inset: 17.6% auto auto 17.6%; clip-path: polygon(0 0, 100% 0, 0 100%); }
  .focus.turned.q i::after { inset: auto 17.6% 17.6% auto; clip-path: polygon(100% 0, 100% 100%, 0 100%); }
  .dim i { opacity: 0.25; }
  /* A title by its mark, where the navigator found room for it, one size on screen at any zoom, wrapped at
     LABEL (Navigator.svelte). Its frosted glass, the tip's, is painted on the links' canvas behind it (ink.ts),
     where moving the view costs nothing; a backdrop-filter on each title blurred anew every frame. Its scale
     against the marks, --s, is set on each title (stage.ts) rather than inherited from the graph, so a zoom
     restyles the titles alone. It covers no mark and no other title, so it is part of its unit's target: a
     pointer or a tap on it is one on the unit. */
  .label {
    --s: 1;
    position: absolute;
    width: max-content;
    max-width: 160px;
    padding: 1px 5px;
    border-radius: var(--r-chip);
    color: var(--ink2);
    font: var(--type-meta);
    text-align: center;
    overflow-wrap: anywhere;
    scale: var(--s);
    transition: opacity var(--in) var(--ease), color var(--fast) var(--ease);
  }
  /* A borrower's titles were written for its sibling: italic, as a lent label is. */
  .label.lent { font-style: italic; }
  .label.below { top: 100%; left: 50%; transform-origin: top center; translate: -50% calc(3px * var(--s)); }
  .label.above { bottom: 100%; left: 50%; transform-origin: bottom center; translate: -50% calc(-3px * var(--s)); }
  .label.right { top: 50%; left: 100%; transform-origin: left center; translate: calc(3px * var(--s)) -50%; text-align: start; }
  .label.left { top: 50%; right: 100%; transform-origin: right center; translate: calc(-3px * var(--s)) -50%; text-align: end; }
  .focus .label { color: var(--ink); font-weight: 600; }
  .hot .label { color: var(--ink); }
  .dim .label { opacity: 0.25; }
  .hot i { scale: 1.3; }
  .node:active i { scale: 0.94; }
  @media (hover: hover) { .node:hover i { scale: 1.3; } }
</style>
