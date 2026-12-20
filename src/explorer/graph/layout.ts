// Where a graph's nodes sit: depth down the page, a band per layer, and across it whatever crosses
// the fewest links (a few sweeps of the barycentre rule; the unit stays on the centre line, with as many of
// its siblings on its left as on its right, each on the side nearer what it shares). While the
// walk is still growing the graph, `was` holds where everything already is: each row keeps its order and
// a new node joins beside what it connects to, so only the finished graph is seated from scratch. The
// rail spreads each row across its width; the navigator (`open`) seats each node as far from the next as
// its mark or the title under it needs, at its own size, with the unit at x = 0.
import { qnAt, queryAt, type ModelInfo } from "../../lib/models";
import type { Graph, GraphNode } from "./trace";

export interface Placed extends GraphNode { x: number; y: number; w: number; h: number }
export interface Layout {
  nodes: Placed[];
  height: number;
  /** How far the marks and their titles reach, left and right. */
  bounds: [number, number];
}
/** Where a title sits beside its mark. */
export type Spot = "below" | "above" | "right" | "left";
/** The navigator's spacing: how far across from its centre a node needs, its mark or its title, whichever is wider; and the room between two. */
export interface Open { reach: (node: GraphNode, w: number) => number; gap: number }

const SWEEPS = 4;
export const GUTTER = 28;
const MIN_STEP = 12;
// How much further the unit at the centre, with its ring, reaches toward the next row than a row's own marks do.
const ROOM = 9;

// A layer is two rows: its attention (heads and OV neurons), which writes into its stream, then its MLP (neurons
// and experts). A Gated DeltaNet layer has a third above them: its QK neurons, the slots of its memory, which its
// attention reads (a full attention layer has none). On trial, a softmax layer with K and Q neurons has two above its
// attention: its K neurons, then its Q neurons, which read them.
const attention = (n: GraphNode) => n.kind === "head" || n.kind === "attn";
/** A node's row within its layer: −1 its K neurons, 0 its QK neurons or Q neurons, 1 its attention, 2 its MLP. */
const slotOf = (n: GraphNode) => (n.kind === "kn" ? -1 : n.kind === "query" || n.kind === "qn" ? 0 : attention(n) ? 1 : 2);

/** A model's rows down the page: how many, and where each layer's first is. */
export interface Grid { count: number; first: number[]; query: boolean[]; kq: boolean[] }
const grids = new WeakMap<ModelInfo, Grid>();
export function gridOf(model: ModelInfo): Grid {
  let grid = grids.get(model);
  if (grid) return grid;
  const first: number[] = [];
  const query: boolean[] = [];
  const kq: boolean[] = [];
  let count = 0;
  for (let layer = 0; layer < model.layers; layer += 1) {
    first.push(count);
    query.push(queryAt(model, layer) > 0);
    kq.push(qnAt(model, layer) > 0);
    count += kq[layer] ? 4 : query[layer] ? 3 : 2;
  }
  grids.set(model, (grid = { count, first, query, kq }));
  return grid;
}
/** A layer's row of a kind of unit (a QK neuron's falls to its attention's where the layer keeps none). */
const rowIn = (grid: Grid, layer: number, slot: number) => (grid.first[layer] ?? 2 * layer) + Math.max(0, slot + (grid.kq[layer] ? 1 : grid.query[layer] ? 0 : -1));
const rowOf = (grid: Grid, n: GraphNode) => rowIn(grid, n.layer, slotOf(n));

/** How far down the page a layer's rows sit: every row the same distance from the next, except that the unit at the centre opens its own by ROOM on each side, so what is next to it stands as clear as any row does. */
export function rows(graph: Graph, height: number, model: ModelInfo, crop?: Crop) {
  const grid = gridOf(model);
  const focus = graph.nodes.find((n) => n.side === "focus");
  const opened = focus ? rowOf(grid, focus) : Infinity;
  const pitch = (height - 2 * ROOM) / grid.count;
  const down = (row: number) => (row + 0.5) * pitch + (row < opened ? 0 : row === opened ? ROOM : 2 * ROOM);
  // A crop shows only its rows: the first sits `pad` below the top.
  const shift = crop ? down(crop.first) - crop.pad : 0;
  const at = (layer: number, slot: number) => down(rowIn(grid, layer, slot)) - shift;
  return {
    neurons: (layer: number) => at(layer, 2),
    heads: (layer: number) => at(layer, 1),
    query: (layer: number) => at(layer, 0),
    /** Its layer's first row: its QK neurons', or else its attention's. */
    top: (layer: number) => down(grid.first[layer] ?? 0) - shift,
    row: (row: number) => down(row) - shift,
    /** A node's row. */
    of: (n: GraphNode) => down(rowOf(grid, n)) - shift,
    /** The layer a row is in. */
    layerAt: (row: number) => { let layer = 0; while (layer + 1 < grid.first.length && grid.first[layer + 1] <= row) layer += 1; return layer; },
  };
}

/** The rows the rail shows: from the graph's first row to its last, `pad` clear above and below. */
export interface Crop { first: number; last: number; pad: number }
/** The first and last rows a graph's nodes sit in, or null for none. */
export function spanOf(graph: Graph, model: ModelInfo): [number, number] | null {
  if (!graph.nodes.length) return null;
  const grid = gridOf(model);
  let first = Infinity;
  let last = -Infinity;
  for (const n of graph.nodes) { const row = rowOf(grid, n); first = Math.min(first, row); last = Math.max(last, row); }
  return [first, last];
}

/** A QK neuron's mark is the attention's tile turned 45°, its side this share of the dot it stands for. Its box is the
 * turned square's (the side times √2), so links reach its points and titles clear them; the square is drawn inside it. */
const DIAMOND = 0.84;
/** Whether a node's mark is drawn turned 45°: a QK neuron's diamond, and a K or Q neuron's half of one (its box the
 * half's, twice as wide as tall, the diamond's points its width apart). */
export const turned = (n: GraphNode) => n.kind === "query";
const halved = (n: GraphNode) => n.kind === "kn" || n.kind === "qn";
/** A half diamond's width, by the dot it stands for. */
const HALF = 1.44;
/** A mark's corner radius in its box: the MLP's marks are round, the attention's square-cornered, rounded at a quarter of
 * the side as Logprob's tile is; a QK neuron's diamond rounder the larger it is (UnitMark.svelte's ease, by the dot it
 * stands for), so a small one still reads as a point and a large one stays soft. */
export function radius(n: GraphNode, w: number, h: number): number {
  if (halved(n)) { const side = w / Math.SQRT2; return side * (0.12 + 0.13 * Math.min(1, Math.max(0, (w / HALF - 5) / 5))); }
  if (!turned(n)) return Math.min(w, h) * (attention(n) ? 0.25 : 0.5);
  const side = Math.min(w, h) / Math.SQRT2;
  return side * (0.12 + 0.13 * Math.min(1, Math.max(0, (side / DIAMOND - 5) / 5)));
}
/** How far a mark's rounded point stands inside its box at its top or bottom, where its links end: a diamond's at both,
 * a K neuron's half (▲) at its top and a Q neuron's (▼) at its bottom; their cut sides are flat. */
export const tip = (n: GraphNode, w: number, h: number, end: "top" | "bottom") =>
  turned(n) || (n.kind === "kn" && end === "top") || (n.kind === "qn" && end === "bottom") ? radius(n, w, h) * (Math.SQRT2 - 1) : 0;

/** A node's mark: neurons are dots, OV neurons tiles and QK neurons diamonds, because there are so many of
 * them; heads and experts, which hold them, are oblong. A tile has the area of a dot of the same weight (a square looks
 * larger than the circle it holds). The unit itself is the largest of its kind. */
function mark(n: GraphNode, top: number) {
  const weight = n.side === "focus" ? 1 : Math.sqrt(n.flow / top);
  const oblong = n.kind === "head" || n.kind === "expert";
  const dot = n.side === "focus" ? 18 : 5 + 8 * weight;
  // A K or Q neuron's half diamond (UnitMark.svelte): its box twice as wide as tall.
  const half = halved(n);
  const w = oblong ? (n.side === "focus" ? 40 : 10 + 22 * weight) : half ? HALF * dot : n.kind === "attn" ? 0.91 * dot : n.kind === "query" ? DIAMOND * Math.SQRT2 * dot : dot;
  const h = oblong ? (n.side === "focus" ? 12 : 6) : half ? w / 2 : w;
  return { w, h };
}

export function layout(graph: Graph, width: number, height: number, model: ModelInfo, was?: Map<string, number>, open?: Open, crop?: Crop): Layout {
  const depth = rows(graph, height, model, crop);
  const grid = gridOf(model);
  const left = GUTTER;
  const span = Math.max(40, width - left - 8);
  const centre = open ? 0 : left + span / 2;
  const top = graph.nodes.reduce((max, n) => (n.side === "focus" ? max : Math.max(max, n.flow)), 1e-9);
  const marks = new Map(graph.nodes.map((n) => [n.key, mark(n, top)]));
  const half = (n: GraphNode) => { const { w } = marks.get(n.key)!; return open ? Math.max(w / 2, open.reach(n, w)) : w / 2; };

  // Each row is seated on its own.
  const push = <K, V>(map: Map<K, V[]>, key: K, value: V) => { const list = map.get(key); if (list) list.push(value); else map.set(key, [value]); };
  const byLayer = new Map<number, GraphNode[]>();
  for (const n of graph.nodes) push(byLayer, rowOf(grid, n), n);

  const x = new Map<string, number>();
  const neighbours = new Map<string, string[]>();
  for (const e of graph.edges) {
    push(neighbours, e.from, e.to);
    push(neighbours, e.to, e.from);
  }

  const seat = (list: GraphNode[]) => {
    // Units a step apart; a row too full for that spreads evenly across the width rather than piling up at its edges.
    const step = Math.min(44, span / Math.max(1, list.length - 1), Math.max(MIN_STEP, span / Math.max(1, list.length)));
    const hasFocus = list.some((n) => n.side === "focus");
    if (open) {
      // Each as far from the last as the two need, the row centred on the unit's line.
      let at = 0;
      const across = list.map((n, i) => (i === 0 ? 0 : (at += half(list[i - 1]) + half(n) + open.gap)));
      list.forEach((n, i) => x.set(n.key, centre + across[i] - at / 2));
    } else list.forEach((n, i) => x.set(n.key, centre + (i - (list.length - 1) / 2) * step));
    if (hasFocus) {
      const shift = centre - x.get(list.find((n) => n.side === "focus")!.key)!;
      list.forEach((n) => x.set(n.key, x.get(n.key)! + shift));
    }
  };

  // The unit's own row keeps it in the middle, its siblings split evenly to either side in the order given.
  const middle = (list: GraphNode[]) => {
    const at = list.findIndex((n) => n.side === "focus");
    if (at < 0) return;
    const [unit] = list.splice(at, 1);
    list.splice(Math.floor(list.length / 2), 0, unit);
  };

  // Strongest in the middle, the rest to either side.
  for (const list of byLayer.values()) {
    list.sort((a, b) => b.flow - a.flow);
    const fan: GraphNode[] = [];
    list.forEach((n, i) => (i % 2 ? fan.push(n) : fan.unshift(n)));
    list.splice(0, list.length, ...fan);
    seat(list);
  }

  if (was) {
    for (const list of byLayer.values()) {
      const guess = new Map(list.map((n) => {
        const around = (neighbours.get(n.key) ?? []).map((key) => was.get(key)).filter((v): v is number => v !== undefined);
        return [n.key, was.get(n.key) ?? (around.length ? around.reduce((a, b) => a + b, 0) / around.length : centre)] as const;
      }));
      list.sort((a, b) => guess.get(a.key)! - guess.get(b.key)!);
      middle(list);
      seat(list);
    }
  }

  const order = [...byLayer.keys()].sort((a, b) => a - b);
  for (let sweep = 0; sweep < (was ? 0 : SWEEPS); sweep += 1) {
    for (const layer of sweep % 2 ? [...order].reverse() : order) {
      const list = byLayer.get(layer)!;
      const barycentre = (n: GraphNode) => {
        const around = (neighbours.get(n.key) ?? []).map((key) => x.get(key)).filter((v): v is number => v !== undefined);
        return around.length ? around.reduce((a, b) => a + b, 0) / around.length : x.get(n.key)!;
      };
      const wanted = new Map(list.map((n) => [n.key, barycentre(n)]));
      list.sort((a, b) => wanted.get(a.key)! - wanted.get(b.key)!);
      middle(list);
      seat(list);
    }
  }

  const placed = new Map<string, Placed>();
  let bounds: [number, number] = [Infinity, -Infinity];
  for (const n of graph.nodes) {
    const { w, h } = marks.get(n.key)!;
    const y = depth.of(n);
    const across = open ? x.get(n.key)! : Math.min(left + span - w / 2, Math.max(left + w / 2, x.get(n.key)!));
    bounds = [Math.min(bounds[0], across - half(n)), Math.max(bounds[1], across + half(n))];
    placed.set(n.key, { ...n, x: across, y, w, h });
  }

  return { nodes: [...placed.values()], height, bounds };
}
