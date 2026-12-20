// A unit's directed graph: what feeds it and what it feeds, followed along its connections for as far
// as they stay strong. The connections only run from what the model computes earlier to what it computes
// later, so walking in that order from the unit outward settles each one's flow (the sum over every path
// of the product of its links) before it is followed. What a link is worth, and how far the walk reaches,
// come from the mode and the reach. Beside it, in its own row, go its siblings: the units that share both
// what feeds it and what it feeds (`siblings`). The walk goes by the finest units the build has: where a layer's heads
// have OV neurons it follows those rather than the heads (wherever a record lists both), and it never steps
// through an expert, whose neurons it follows instead. A Gated DeltaNet's QK neurons (findings §34) are the slots of
// its memory. In context its OV neuron's read is a product, its query times its memory (keys times values), and
// splits exactly over its key head's slots; so a path goes through them: input → QK neuron → OV neuron →
// output, beside the value's input → OV neuron → output. A product gives each of its factors an equal share
// (integrated gradients from zero), so an OV neuron there passes a third of what reaches it to its value and two
// thirds to its slots, and a slot half of its part to its key and half to its query (`spread`). By weight a slot wires to
// nothing, and a path into one's key or query ends there, as one into a head's query or key does. Any of the five can be
// the unit it starts from.
//
// On trial, a softmax layer's K and Q neurons: a query head's logit splits exactly into Q neuron × K neuron pairs
// through a matrix M, so a Q neuron's inputs there are the K neurons it pairs with (by weight, |M|; in context, its
// share of its matches each ran through), and a K neuron's outputs the Q neurons that pair with it. Neither is linked to
// anything else yet: their graphs are one hop, with the other Q (or K) neurons that pair with the same as siblings.
import { GATE, KEY, QUERY, ROUTER, attnId, attnPoleId, dropAhead, expertId, headId, kqId, neuronId, expertKey, expertOfKey, headKey, headOf, loadAttnWire, loadExpertWire, loadHeadWire, loadKQPoleWire, loadPoleWire, loadQueryWire, poleId, poleOf, queryId, queryPoleId, type HeadInput, type Link, type Relation, type Through, type Wire } from "../../lib/data";
import { knAt, queryAt, type ModelInfo } from "../../lib/models";

/** The three relations on every unit: in context (driven by / drives), in the weights (wired from / wired to), or fires with. */
export type Mode = "context" | "weights" | "with";
export type Side = "up" | "down";
export type Reach = "near" | "far" | "all";

export type Kind = "neuron" | "head" | "attn" | "expert" | "query" | "kn" | "qn";
const isKQ = (kind: Kind) => kind === "kn" || kind === "qn";

/** What the walk needs of a build beyond the model's geometry. */
export interface Shape {
  /** The width OV neuron ids count in (a pole's over the widest attention layer), or 0 where the build has none. */
  attnPer: number;
  /** The layers whose heads have OV neurons. */
  attnLayers: Set<number>;
  /** Experts to a layer, where the build has their records; else 0. */
  experts: number;
  /** The width QK neuron ids count in (a pole's over the widest DeltaNet layer), or 0 where the build has none. */
  queryPer: number;
  /** The widths K and Q neuron ids count in, or 0 where the build has none. */
  knPer: number;
  qnPer: number;
}

export interface GraphNode {
  key: string;
  kind: Kind;
  id: number;
  layer: number;
  index: number;
  pole: 1 | -1 | 0;
  /** Above the unit, below it, the unit itself, or beside it in its own row (`siblings`). */
  side: Side | "focus" | "sibling";
  /** How much of the unit reaches it, 0–1; a sibling's, how much it shares (`siblings`). */
  flow: number;
  /** How much of that goes on through it: what reaches a head through its query or key sets where it looks, not what it
   * writes, and what reaches an OV neuron through its gate opens it rather than adding to what it carries. */
  onward: number;
  /** A sibling's: how many of the unit's sources it shares, and how many of what the unit feeds. */
  shares?: [number, number];
  wire?: Wire;
}
export interface GraphEdge {
  key: string;
  /** Upstream end first, whichever side of the unit it is on. */
  from: string;
  to: string;
  /** The link as stored: a signed push or share. */
  value: number;
  flow: number;
}
export interface Graph {
  nodes: GraphNode[];
  edges: GraphEdge[];
  settled: boolean;
  /** The unit's own record didn't load, so there was nothing to walk from. */
  failed?: boolean;
}

/** In context, a Gated DeltaNet OV neuron's read is its query × its keys × its values: each factor's share of it. */
const FACTOR = 1 / 3;

const REACH: Record<Reach, { floor: number; expand: number; show: number; siblings: number }> = {
  near: { floor: 0.01, expand: 48, show: 28, siblings: 6 },
  far: { floor: 0.003, expand: 140, show: 64, siblings: 12 },
  all: { floor: 0.0008, expand: 360, show: 140, siblings: 24 },
};

/** The lists a walk follows from a unit, with the kind each names. An OV neuron's `drivenQk` (the slots its
 * firings were read through) and a unit's links into QK neurons (`drivesQk`, `outQk`, each through the key or
 * the query) name QK neurons; a QK neuron's own record names what drives its key at the top level (its query's
 * in `read`) and the OV neurons its reads feed (`drivesOv`), and nothing by weight below it. */
const FOLLOW: Record<"context" | "weights", Record<Side, [Relation, Kind][]>> = {
  context: {
    up: [["driven", "neuron"], ["heads", "head"], ["drivenOv", "attn"], ["drivenQk", "query"], ["drivenK", "kn"], ["drivenQ", "qn"], ["matched", "kn"]],
    down: [["drives", "neuron"], ["drivesHeads", "head"], ["drivesOv", "attn"], ["drivesQk", "query"], ["drivesK", "kn"], ["drivesQ", "qn"], ["matched", "qn"]],
  },
  weights: {
    up: [["in", "neuron"], ["inHeads", "head"], ["inOv", "attn"], ["pairs", "kn"]],
    down: [["out", "neuron"], ["outHeads", "head"], ["outOv", "attn"], ["outQk", "query"], ["outK", "kn"], ["outQ", "qn"], ["pairs", "qn"]],
  },
};

/** Its place in the order the model computes things: a layer's K neurons, then its Q / QK neurons, then its attention, then its MLP. */
const place = (n: { layer: number; kind: Kind }) => n.layer * 4 + (n.kind === "kn" ? 0 : n.kind === "query" || n.kind === "qn" ? 1 : n.kind === "neuron" || n.kind === "expert" ? 3 : 2);
/** A QK neuron's input a view is of: its query, or else its key (the top-level links). */
const queryInput = (channel: Through): Through => (channel === QUERY ? QUERY : KEY);

/** A head's inputs in words, for a tip: a share of `what it writes`, or of `where it looks`. */
export const headInput = (who: string, through: Through) => (through === 0 ? `what ${who} writes` : `where ${who} looks through its ${through === 1 ? "query" : "key"}`);

export const nodeKey = (kind: Kind, id: number) => `${kind === "kn" ? "K" : kind === "qn" ? "Q" : kind[0]}${id}`;

/** A node's name: L8mlp344 +, L20Q17 (a DeltaNet layer's L21V19), L3ov40 −, L24MLP17, L7qk440 +. */
export const unitName = (model: ModelInfo, n: { kind: Kind; layer: number; index: number; pole: number }) =>
  n.kind === "head" ? headId(model, n.layer, n.index) : n.kind === "expert" ? expertId(n.layer, n.index)
  : `${n.kind === "kn" || n.kind === "qn" ? kqId(n.kind, n.layer, n.index) : (n.kind === "attn" ? attnId : n.kind === "query" ? queryId : neuronId)(n.layer, n.index)} ${n.pole > 0 ? "+" : "−"}`;

/** What a share upstream of a unit is of, in words: its activation, or the input of it a view is of. */
export const sharedInput = (kind: Kind, channel: Through) =>
  kind === "head" ? headInput("it", channel) : kind === "attn" ? (channel === GATE ? "what opens its gate" : "what it carries")
  : kind === "expert" ? (channel === ROUTER ? "the router's margin for it" : "its output")
  : kind === "query" ? (channel === QUERY ? "its query" : "its key") : kind === "qn" ? "its pairings" : kind === "kn" ? "its pairings" : "its activation";

/** The input of a unit a view is of, in words: a head's value, query or key, an OV neuron's value or gate, an
 * expert's output or router margin, a QK neuron's key or query. */
export const inputName = (kind: Kind, channel: Through) =>
  kind === "head" ? (["value", "query", "key"][channel] ?? "value") : kind === "attn" ? (channel === GATE ? "gate" : "value") : kind === "expert" ? (channel === ROUTER ? "router margin" : "output")
  : kind === "query" ? (channel === QUERY ? "query" : "key") : "";

/** What a sibling shares with the unit, in words, for a tip. A QK neuron wires to nothing (its slot is filled in
 * context), so by weight its siblings share only what feeds it. */
export function siblingTip([above, below]: [number, number], mode: Mode, kind: Kind, channel: Through = 0): string {
  const input = inputName(kind, channel);
  if (kind === "qn") return `Pairs with ${above} of the same K neurons`;
  if (kind === "kn") return `Pairs with ${below} of the same Q neurons`;
  if (mode === "weights" && kind === "query") return `Its ${input} is wired from ${above} of the same units`;
  if (mode === "weights") {
    if (input) return `Its ${input} is wired from ${above} of the same units, and it wires to ${below} of the same`;
    return `Wired from ${above} of the same units, and to ${below} of the same`;
  }
  if (input) return `Its ${input} is driven by ${above} of the same units, and it drives ${below} of the same`;
  return `Driven by ${above} of the same units, and drives ${below} of the same`;
}

interface Walk { model: ModelInfo; shape: Shape; flows: Map<string, GraphNode>; edges: Map<string, GraphEdge>; update: () => void; live: () => boolean }
/** The graph as the walk stands when it is called: the caller takes it when it can draw it, not each time the walk grows. */
export type Take = () => Graph;

/** A unit's layer, its index in its layer and its pole, from its id. */
function decode(model: ModelInfo, shape: Shape, kind: Kind, id: number): { layer: number; index: number; pole: 1 | -1 | 0 } {
  if (kind === "head") { const { layer, head } = headOf(model.heads, id); return { layer, index: head, pole: 0 }; }
  if (kind === "expert") { const { layer, expert } = expertOfKey(shape.experts, id); return { layer, index: expert, pole: 0 }; }
  const { layer, neuron, pole } = poleOf(kind === "attn" ? shape.attnPer : kind === "query" ? shape.queryPer : kind === "kn" ? shape.knPer : kind === "qn" ? shape.qnPer : model.mlp, id);
  return { layer, index: neuron, pole };
}

function node(walk: Walk, kind: Kind, id: number, side: Side): GraphNode {
  const key = nodeKey(kind, id);
  let found = walk.flows.get(key);
  if (!found) {
    found = { key, kind, id, ...decode(walk.model, walk.shape, kind, id), side, flow: 0, onward: 0 };
    walk.flows.set(key, found);
  }
  return found;
}

const LOADERS: Record<Kind, (model: ModelInfo["id"], id: number, ahead?: boolean) => Promise<Wire>> = {
  neuron: loadPoleWire, head: loadHeadWire, attn: loadAttnWire, expert: loadExpertWire, query: loadQueryWire,
  kn: (model, id) => loadKQPoleWire(model, "kn", id), qn: (model, id) => loadKQPoleWire(model, "qn", id),
};
const wireOf = (walk: Walk, target: GraphNode, ahead = false) => LOADERS[target.kind](walk.model.id, target.id, ahead);

/** How many layers' worth of the walk to read ahead of it, and how many records at most each time. */
const AHEAD = 4;
const AHEAD_MOST = 32;

/** The input of the unit a view is of, where it isn't its value: a head's query or key, an OV neuron's gate, an
 * expert's router, a QK neuron's query (its key's links are its record's own). */
const subInput = (wire: Wire, kind: Kind, channel: Through): HeadInput | undefined =>
  kind === "head" ? (channel === 1 ? wire.query : channel === 2 ? wire.key : undefined)
  : kind === "attn" && channel === GATE ? wire.gate : kind === "expert" && channel === ROUTER ? wire.router
  : kind === "query" && channel === QUERY ? wire.read : undefined;

/** Every link followed from a unit, as the kind it names and the link; `sub`, the unit's own input standing in for its
 * value upstream. Where a layer's heads have OV neurons, the heads give way to them in every record that lists
 * both: in context all do, by weight only a neuron's and an OV neuron's. The slots an OV neuron read
 * through are followed where `own` says: from the unit itself, and in context from a Gated DeltaNet OV neuron's
 * read on the way (`spread`). */
function follow(walk: Walk, from: Kind, wire: Wire, mode: Exclude<Mode, "with">, side: Side, sub?: HeadInput, own = false): { kind: Kind; link: Link }[] {
  const { attnLayers, attnPer, queryPer, knPer, qnPer } = walk.shape;
  const fine = attnLayers.size > 0 && (mode === "context" || from === "neuron" || from === "attn" || isKQ(from));
  return FOLLOW[mode][side].flatMap(([relation, kind]) => {
    const pair = relation === "pairs" || relation === "matched";
    if (pair && (!isKQ(from) || from !== (side === "up" ? "qn" : "kn"))) return [];
    const readThrough = relation === "drivenQk" || relation === "drivenK" || relation === "drivenQ";
    if ((kind === "attn" && !attnPer) || (kind === "query" && !queryPer) || (kind === "kn" && !knPer) || (kind === "qn" && !qnPer) || (readThrough && !own)) return [];
    const list = sub && side === "up" ? (sub[relation as keyof Omit<HeadInput, "mix">] ?? []) : wire.links[relation];
    const kept = kind === "head" && fine ? list.filter(([id]) => !attnLayers.has(headOf(walk.model.heads, id).layer)) : list;
    return kept.map((link) => ({ kind, link }));
  });
}

async function walkSide(walk: Walk, focus: GraphNode, side: Side, mode: Exclude<Mode, "with">, channel: Through, reach: Reach) {
  const { floor, expand } = REACH[reach];
  const share = mode !== "weights";
  const input = subInput(focus.wire!, focus.kind, channel);
  let budget = expand;
  const start = place(focus);
  const stops = side === "up" ? [...Array(start + 1).keys()].reverse() : [...Array(walk.model.layers * 4 - start).keys()].map((i) => i + start);
  const done = new Set<string>([focus.key]);

  // Follow a node's links, adding what goes on through it to each one's flow. Only a head's value (an OV
  // neuron's) is in the same currency as an activation, so a path up through one goes by its value, and a path down into
  // a head's query or key or an OV neuron's gate ends there. In context a Gated DeltaNet's read goes through its
  // slots and a softmax layer's through its K and Q neurons: an OV neuron splits its flow between its value and its
  // read-through units, and those units carry their share on through the circuit.
  const memory = mode === "context" && (walk.shape.queryPer > 0 || (walk.shape.knPer > 0 && walk.shape.qnPer > 0));
  const reads = (n: { kind: Kind; layer: number }) => memory && n.kind === "attn" && (queryAt(walk.model, n.layer) > 0 || knAt(walk.model, n.layer) > 0);
  const spread = (n: GraphNode, wire: Wire) => {
    n.wire = wire;
    const own = n === focus, sub = own ? input : undefined;
    // An OV neuron's read (not its gate, when the view is of that), or a slot's two sides on the way up.
    const read = reads(n) && !sub;
    const sides = memory && side === "up" && n.kind === "query" && !own;
    const links = sides
      ? [...follow(walk, "query", wire, mode, "up"), ...follow(walk, "query", wire, mode, "up", wire.read)].map((l) => ({ ...l, part: 0.5 }))
      : follow(walk, n.kind, wire, mode, side, sub, own || read).map((l) => ({ ...l, part: 1 }));
    // Shares are the fraction of a unit's activation already; a push is only ranked within its pole.
    const total = share ? 1 : links.reduce((sum, { link }) => sum + Math.abs(link[1]), 0) || 1;
    for (const { kind, link: [id, value, through], part } of links) {
      const other = node(walk, kind, id, side);
      if (other === n) continue;
      // Its part of the flow, and how much of what reaches the other unit goes on through it.
      let at = part, carry = !through && !(side === "up" && (kind === "query" || isKQ(kind))) ? 1 : 0;
      if (read && side === "up") [at, carry] = [kind === "query" ? 1 - FACTOR : isKQ(kind) ? (1 - FACTOR) / 2 : FACTOR, 1];
      else if (memory && side === "down") {
        if (kind === "query" || isKQ(kind)) carry = 0.5;
        else if ((n.kind === "query" || isKQ(n.kind)) && kind === "attn") at = 1 - FACTOR;
        else if (!through && reads(other)) at = FACTOR;
      }
      const flow = n.onward * at * Math.min(1, Math.abs(value) / total);
      other.flow += flow;
      other.onward += flow * carry;
      const [from, to] = side === "up" ? [other.key, n.key] : [n.key, other.key];
      const key = `${from}>${to}`;
      const held = walk.edges.get(key);
      // One pair can meet through several of a head's inputs: the strongest speaks for them.
      if (!held || Math.abs(value) > Math.abs(held.value)) walk.edges.set(key, { key, from, to, value, flow: Math.max(flow, held?.flow ?? 0) });
    }
  };

  // The walk must settle each layer before the next, since a node's flow is only known once everything above
  // it has spread; but what already clears the floor a few layers on will most likely be followed, so its
  // records are asked for now, behind anything needed at once (data.ts). The graph comes out the same, sooner.
  const lookAhead = (from: number) => {
    if (!walk.live() || budget <= 0) return;
    const next = new Set(stops.slice(from, from + AHEAD));
    const likely = [...walk.flows.values()]
      .filter((n) => n.side === side && next.has(place(n)) && !done.has(n.key) && !n.wire && n.onward >= floor)
      .sort((a, b) => b.onward - a.onward)
      .slice(0, Math.min(budget, AHEAD_MOST));
    for (const n of likely) wireOf(walk, n, true).catch(() => {});
  };

  spread(focus, focus.wire!);
  walk.update();
  for (const [i, stop] of stops.entries()) {
    if (!walk.live() || budget <= 0) return;
    const ready = [...walk.flows.values()]
      .filter((n) => place(n) === stop && n.side === side && !done.has(n.key) && n.onward >= floor)
      .sort((a, b) => b.onward - a.onward)
      .slice(0, budget);
    if (!ready.length) continue;
    budget -= ready.length;
    const loading = Promise.all(ready.map(async (n) => {
      try { return await wireOf(walk, n); } catch { return null; }
    }));
    lookAhead(i + 1);
    const wires = await loading;
    // Another unit or view took over: what this walk asked for ahead no longer waits its turn (the new walk asks again).
    if (!walk.live()) { dropAhead(); return; }
    ready.forEach((n, i) => {
      done.add(n.key);
      if (wires[i]) spread(n, wires[i]);
    });
    walk.update();
  }
}

/** A link from the unit's side of a parent or child: the unit at its other end, the link as stored, and its weight,
 * in the walk's currency (a share as it is; a push over the whole of its list, as `spread` ranks it). */
interface Kin { kind: Kind; id: number; value: number; weight: number; through?: Through }

/** The lists that name a unit of each kind: in a record above it, what it feeds (in context, by weight); in an input
 * below it, what feeds it. Nothing lists an expert as what drives a unit in context. */
const ROW: Record<Kind, { down: Record<"context" | "weights", Relation>; up: Record<"context" | "weights", Relation | null> }> = {
  neuron: { down: { context: "drives", weights: "out" }, up: { context: "driven", weights: "in" } },
  head: { down: { context: "drivesHeads", weights: "outHeads" }, up: { context: "heads", weights: "inHeads" } },
  attn: { down: { context: "drivesOv", weights: "outOv" }, up: { context: "drivenOv", weights: "inOv" } },
  expert: { down: { context: "drivesExperts", weights: "outExperts" }, up: { context: null, weights: "inExperts" } },
  // A QK neuron wires to nothing, so nothing below it lists it by weight; in context an OV neuron lists the
  // slots it read through.
  query: { down: { context: "drivesQk", weights: "outQk" }, up: { context: "drivenQk", weights: null } },
  kn: { down: { context: "drivesK", weights: "outK" }, up: { context: "drivenK", weights: null } },
  qn: { down: { context: "drivesQ", weights: "outQ" }, up: { context: "drivenQ", weights: null } },
};

/** Its siblings: the units in its own row (which no link can reach, since a layer's units of a kind all read the same
 * stream at once) that share both what feeds it and what it feeds, in this view's relation. Each of its parents' links
 * down to a unit of the row, weighted by how much of the unit that parent makes up, adds to what they share above; each
 * of its children's links up from one, weighted the same, to what they share below. A sibling shares both (their
 * geometric mean), each the same way as the unit does. Read from its first parents' and children's records, which the
 * walk has mostly loaded already; the links it draws are theirs. */
async function siblings(walk: Walk, focus: GraphNode, mode: Exclude<Mode, "with">, channel: Through, reach: Reach) {
  const { model, shape } = walk;
  const wire = focus.wire!;
  const weights = mode === "weights";
  const input: Through = focus.kind === "neuron" ? 0 : focus.kind === "query" ? queryInput(channel) : channel;
  const row = ROW[focus.kind];
  const weighed = (links: { kind: Kind; link: Link }[]): Kin[] => {
    const total = weights ? links.reduce((sum, { link }) => sum + Math.abs(link[1]), 0) || 1 : 1;
    return links.map(({ kind, link: [id, value, through] }) => ({ kind, id, value, weight: value / total, through }));
  };
  const parents = weighed(follow(walk, focus.kind, wire, mode, "up", subInput(wire, focus.kind, channel), true));
  const children = weighed(follow(walk, focus.kind, wire, mode, "down"));
  // A QK neuron's query is its record's `read`; its key, the record's own links (as a head's is `key`).
  const inputOf = (w: Wire, through: Through | undefined): HeadInput | Wire["links"] =>
    (through === 1 ? w.query ?? w.read : through === 2 ? w.key : through === GATE ? w.gate : through === ROUTER ? w.router : undefined) ?? w.links;
  const listOf = (src: HeadInput | Wire["links"], relation: Relation) => (src as Partial<Record<Relation, Link[]>>)[relation] ?? [];
  // A parent's links down into the row (into the input this view is of), and a child's up from it.
  const below = (k: Kin, w: Wire): Kin[] => {
    const rel = isKQ(focus.kind) && isKQ(k.kind) ? (weights ? "pairs" : "matched") : row.down[mode];
    const list = listOf(w.links, rel).filter((link) => focus.kind === "neuron" || isKQ(focus.kind) || (link[2] ?? 0) === input);
    const total = weights ? [...follow(walk, k.kind, w, mode, "down"), ...list.map((link) => ({ link }))].reduce((sum, { link }) => sum + Math.abs(link[1]), 0) || 1 : 1;
    return list.map(([id, value, through]) => ({ kind: focus.kind, id, value, weight: value / total, through }));
  };
  const above = (k: Kin, w: Wire): Kin[] => {
    const relation = isKQ(focus.kind) && isKQ(k.kind) ? (weights ? "pairs" : "matched") : row.up[mode];
    if (!relation) return [];
    const src = inputOf(w, k.through);
    const list = listOf(src, relation);
    const total = weights ? [...(["in", "inHeads", "inOv"] as Relation[]).flatMap((r) => listOf(src, r)), ...(focus.kind === "expert" ? list : [])]
      .reduce((sum, link) => sum + Math.abs(link[1]), 0) || 1 : 1;
    return list.map(([id, value]) => ({ kind: focus.kind, id, value, weight: value / total }));
  };
  const inRow = (id: number) => {
    const { layer, index } = decode(model, shape, focus.kind, id);
    return layer === focus.layer && index !== focus.index;
  };

  const load = (k: Kin) => LOADERS[k.kind](model.id, k.id).catch(() => null);
  const [ups, downs] = await Promise.all([Promise.all(parents.map(load)), Promise.all(children.map(load))]);
  if (!walk.live()) return;

  // A child reached through two of its inputs is still one unit the sibling feeds: it counts once.
  const tally = new Map<number, { up: number; down: number; shares: [number, number]; children: Set<string>; links: GraphEdge[] }>();
  const meet = (id: number) => {
    let held = tally.get(id);
    if (!held) tally.set(id, (held = { up: 0, down: 0, shares: [0, 0], children: new Set(), links: [] }));
    return held;
  };
  parents.forEach((parent, i) => {
    if (!ups[i]) return;
    const from = nodeKey(parent.kind, parent.id);
    for (const link of below(parent, ups[i]!)) {
      if (!inRow(link.id)) continue;
      const held = meet(link.id);
      const to = nodeKey(focus.kind, link.id);
      held.up += parent.weight * link.weight;
      held.shares[0] += 1;
      held.links.push({ key: `${from}>${to}`, from, to, value: link.value, flow: Math.abs(parent.weight * link.weight) });
    }
  });
  children.forEach((child, i) => {
    if (!downs[i]) return;
    const to = nodeKey(child.kind, child.id);
    for (const link of above(child, downs[i]!)) {
      if (!inRow(link.id)) continue;
      const held = meet(link.id);
      const from = nodeKey(focus.kind, link.id);
      held.down += child.weight * link.weight;
      held.children.add(to);
      held.shares[1] = held.children.size;
      held.links.push({ key: `${from}>${to}`, from, to, value: link.value, flow: Math.abs(child.weight * link.weight) });
    }
  });

  // By weight a QK neuron (and K/Q neurons without downstream weight edges) feeds nothing, so siblings rank by whichever side has links.
  const upOnly = (focus.kind === "query" && weights) || (isKQ(focus.kind) && !children.length);
  const downOnly = isKQ(focus.kind) && !parents.length;
  const chosen = [...tally]
    .map(([id, held]) => ({ id, held, both: upOnly ? Math.max(held.up, 0) : downOnly ? Math.max(held.down, 0) : Math.sqrt(Math.max(held.up, 0) * Math.max(held.down, 0)) }))
    .filter(({ both }) => both > 0)
    .sort((a, b) => b.both - a.both)
    .slice(0, REACH[reach].siblings);
  for (const { id, held, both } of chosen) {
    const key = nodeKey(focus.kind, id);
    walk.flows.set(key, { key, kind: focus.kind, id, ...decode(model, shape, focus.kind, id), side: "sibling", flow: both, onward: 0, shares: held.shares });
    for (const link of held.links) walk.edges.set(link.key, link);
  }
}

/** The node of a unit in a model: a neuron's pole, a head, an OV neuron's pole, an expert or a QK neuron's pole. */
export function focusOf(model: ModelInfo, shape: Shape, unit: "neurons" | "heads" | "attn" | "experts" | "query" | "kn" | "qn", layer: number, index: number, pole: number): GraphNode {
  const sign: 1 | -1 = pole < 0 ? -1 : 1;
  const at = (kind: Kind, id: number, p: 1 | -1 | 0): GraphNode => ({ key: nodeKey(kind, id), kind, id, layer, index, pole: p, side: "focus", flow: 1, onward: 1 });
  if (unit === "heads") return at("head", headKey(model.heads, layer, index), 0);
  if (unit === "attn") return at("attn", attnPoleId(shape.attnPer, layer, index, pole), sign);
  if (unit === "experts") return at("expert", expertKey(shape.experts, layer, index), 0);
  if (unit === "query") return at("query", queryPoleId(shape.queryPer, layer, index, pole), sign);
  if (unit === "kn" || unit === "qn") { const per = unit === "kn" ? shape.knPer : shape.qnPer; return at(unit, layer * 2 * per + (sign < 0 ? per : 0) + index, sign); }
  return at("neuron", poleId(model.mlp, layer, index, pole), sign);
}

/** Walk the graph around a unit, calling back as it grows. Stop by making `live` false. */
export async function trace(model: ModelInfo, shape: Shape, start: GraphNode, mode: Mode, reach: Reach, publish: (take: Take) => void, live: () => boolean, channel: Through = 0) {
  const focus = { ...start, flow: 1, onward: 1 };
  const walk: Walk = { model, shape, flows: new Map([[focus.key, focus]]), edges: new Map(), live, update: () => publish(() => view(walk, focus, reach, false)) };
  const wire = await wireOf(walk, focus).catch(() => null);
  if (!live()) return;
  // Without its own record there is nothing to walk: say so, rather than leave the last unit's graph standing.
  if (!wire) { publish(() => ({ nodes: [], edges: [], settled: true, failed: true })); return; }
  focus.wire = wire;
  if (mode === "with") {
    // A QK neuron fires where it writes (its key) and where it reads (its query): what fires with each is its own list.
    const withs = focus.kind === "query" && channel === QUERY ? wire.read?.with ?? [] : wire.links.with;
    for (const [id, value] of withs) {
      const other = node(walk, "neuron", id, "up");
      other.flow = value;
      walk.edges.set(`${other.key}>${focus.key}`, { key: `${other.key}>${focus.key}`, from: other.key, to: focus.key, value, flow: value });
    }
  } else {
    await Promise.all((["up", "down"] as Side[]).map((side) => walkSide(walk, focus, side, mode, channel, reach)));
    if (live()) await siblings(walk, focus, mode, channel, reach);
  }
  if (!live()) return;
  // Everything shown gets its title, strongest first.
  const shown = view(walk, focus, reach, false).nodes.map((n) => walk.flows.get(n.key)!).filter((n) => !n.wire);
  await Promise.all(shown.map(async (n) => { try { n.wire = await wireOf(walk, n); } catch { /* its id still shows */ } }));
  if (!live()) return;
  const settled = view(walk, focus, reach, true);
  publish(() => settled);
}

/** The strongest nodes on each side, its siblings, and the links among them. */
function view(walk: Walk, focus: GraphNode, reach: Reach, settled: boolean): Graph {
  const { show } = REACH[reach];
  const chosen = new Set([focus.key]);
  for (const side of ["up", "down"] as Side[]) {
    const ranked = [...walk.flows.values()].filter((n) => n.side === side && n.flow > 0).sort((a, b) => b.flow - a.flow).slice(0, show);
    for (const n of ranked) chosen.add(n.key);
  }
  for (const n of walk.flows.values()) if (n.side === "sibling") chosen.add(n.key);
  return {
    nodes: [...walk.flows.values()].filter((n) => chosen.has(n.key)).map((n) => ({ ...n })),
    edges: [...walk.edges.values()].filter((e) => chosen.has(e.from) && chosen.has(e.to)),
    settled,
  };
}
