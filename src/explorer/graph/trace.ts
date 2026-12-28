// A unit's directed graph: what feeds it and what it feeds, followed along its connections for as far
// as they stay strong. The connections only run from what the model computes earlier to what it computes
// later, so walking in that order from the unit outward settles each one's flow (the sum over every path
// of the product of its links) before it is followed. What a link is worth, and how far the walk reaches,
// come from the mode and the reach. Beside it, in its own row, go its siblings: the units that share both
// what feeds it and what it feeds (`siblings`). The walk goes by neurons: a head's part in anything is its OV neurons',
// and an expert's its MLP neurons', so either is only ever the unit it starts from.
//
// In context an OV neuron's firing is a product: its value, times the match that brought it there. That match is a query
// times a key, which a softmax layer's Q and K neurons split between them and a Gated DeltaNet's QK neurons (the slots of
// its memory, findings §34) hold together. So a path goes through them: input → K, Q or QK neuron → OV neuron → output,
// beside the value's input → OV neuron → output. A product gives each of its factors an equal share (integrated gradients
// from zero), so an OV neuron passes a third of what reaches it to its value, a third to its keys and a third to its
// queries: to its K and its Q neurons, or both to its slots, each of which gives half to its key and half to its query
// (`spread`). By weight a K, Q or QK neuron wires to nothing below it (what it matches is settled in context), and a path
// into one ends there, as one into a head's query or key does.
import { dropAhead, linksOf, loadWire, type Link, type Relation, type Wire } from "../../lib/data";
import type { ModelInfo } from "../../lib/models";
import { INPUT_NAME, SITE, atOf, countAt, syntheticAt, idOf, isNeuron, unitId, type Input, type Site } from "../../lib/units";

/** The three relations on every unit: in context (driven by / drives), in the weights (wired from / wired to), or fires with. */
export type Mode = "context" | "weights" | "with";
export type Side = "up" | "down";
export type Reach = "near" | "far" | "all";

export interface GraphNode {
  key: string;
  /** Its number across the model (units.ts). */
  id: number;
  site: Site;
  layer: number;
  unit: number;
  pole: 1 | -1;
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

/** The units that find where an OV neuron's value comes from, and what a firing gives each of its three factors. */
export const isMatch = (site: Site) => site === "k" || site === "q" || site === "qk";
const FACTOR = 1 / 3;
const factorOf = (site: Site) => (site === "qk" ? 2 * FACTOR : FACTOR);

const REACH: Record<Reach, { floor: number; expand: number; show: number; siblings: number }> = {
  near: { floor: 0.01, expand: 48, show: 28, siblings: 6 },
  far: { floor: 0.003, expand: 140, show: 64, siblings: 12 },
  all: { floor: 0.0008, expand: 360, show: 140, siblings: 24 },
};

/** Its place in the order the model computes things: a layer's matches (its K and Q neurons, or its memory's slots), then
 * its attention, then its MLP. */
const place = (n: { layer: number; site: Site }) => n.layer * 3 + (isMatch(n.site) ? 0 : SITE[n.site].tab === "mlp" ? 2 : 1);
/** Whether an OV neuron's record says what it is read through: its layer's K and Q neurons, or its slots. */
const matched = (model: ModelInfo, n: { site: Site; layer: number }) => n.site === "ov" && (["qk", "k", "q"] as const).some((site) => countAt(model, site, n.layer) > 0);

/** A unit's name: L8n344 +, L20k300 −, L20Q17 (a DeltaNet layer's L21V19), L24N17. */
export const unitName = (model: ModelInfo, n: { site: Site; layer: number; unit: number; pole: number }) =>
  `${unitId(model, n.site, n.layer, n.unit)}${isNeuron(n.site) ? (n.pole > 0 ? " +" : " −") : ""}`;

/** The inputs a view of a unit can be of: a head's value, query or key, an OV neuron's value or its gate (which only a
 * gated head has), a QK neuron's key or query, an expert's output or its router. */
export const inputsOf = (model: ModelInfo, site: Site, layer: number): readonly Input[] => (site === "ov" && syntheticAt(model, site, layer) ? ["v"] : SITE[site].inputs);
/** What a share of a unit's input is of, in words: `whose` "its", "that head's" and so on. */
export function sharedInput(site: Site, input: Input, whose = "its"): string {
  const who = whose === "its" ? "it" : whose.replace(/’s$|'s$/, "");
  if (site === "head") return input === "v" ? `what ${who} writes` : `where ${who} looks through its ${input === "q" ? "query" : "key"}`;
  if (site === "ov") return input === "g" ? `what opens ${whose} gate` : `what ${who} carries`;
  if (site === "expert") return input === "r" ? `the router's margin for ${who}` : `${whose} output`;
  return site === "mlp" ? `${whose} activation` : `${whose} ${input === "q" ? "query" : "key"}`;
}
/** An input in a phrase: "its gate". */
export const inputName = (site: Site, input: Input) => (site === "mlp" ? "" : site === "expert" && input === "r" ? "router margin" : INPUT_NAME[input].toLowerCase());

/** What a sibling shares with the unit, in words, for a tip. */
export function siblingTip([above, below]: [number, number], mode: Mode, site: Site, input: Input): string {
  const name = inputName(site, input), its = name ? `Its ${name} is ` : "";
  if (mode === "weights") {
    const from = its ? `${its}wired from ${above} of the same units` : `Wired from ${above} of the same units`;
    return isMatch(site) ? from : `${from}, and ${its ? "it wires " : ""}to ${below} of the same`;
  }
  return its ? `${its}driven by ${above} of the same units, and it drives ${below} of the same` : `Driven by ${above} of the same units, and drives ${below} of the same`;
}

interface Walk { model: ModelInfo; flows: Map<string, GraphNode>; edges: Map<string, GraphEdge>; update: () => void; live: () => boolean }
/** The graph as the walk stands when it is called: the caller takes it when it can draw it, not each time the walk grows. */
export type Take = () => Graph;

export const nodeKey = (id: number) => String(id);
function node(walk: Walk, id: number, side: Side): GraphNode {
  const key = nodeKey(id);
  let found = walk.flows.get(key);
  if (!found) walk.flows.set(key, (found = { key, id, ...atOf(walk.model, id), side, flow: 0, onward: 0 }));
  return found;
}

const wireOf = (walk: Walk, target: GraphNode, ahead = false) => loadWire(walk.model.id, target.id, ahead);

/** How many layers' worth of the walk to read ahead of it, and how many records at most each time. */
const AHEAD = 4;
const AHEAD_MOST = 32;

const LISTS: Record<Exclude<Mode, "with">, "driven" | "weight"> = { context: "driven", weights: "weight" };
/** What a record lists above it (into one of its inputs: an OV neuron's value brings what it was read through) and below
 * it (a K, Q or QK neuron's OV neurons too), of the neurons a walk goes by. */
function follow(walk: Walk, from: { site: Site }, wire: Wire, mode: Exclude<Mode, "with">, side: Side, input: Input): Link[] {
  const lists: Relation[] = side === "up" ? [`${LISTS[mode]}:${input}`, ...(mode === "context" && from.site === "ov" && input === "v" ? ["through" as const] : [])]
    : [`${LISTS[mode]}:out`, ...(mode === "context" && isMatch(from.site) ? ["feeds" as const] : [])];
  return lists.flatMap((list) => linksOf(wire, list)).filter((link) => isNeuron(atOf(walk.model, link.id).site));
}
const totalOf = (links: Link[]) => links.reduce((sum, link) => sum + Math.abs(link.value), 0) || 1;

async function walkSide(walk: Walk, focus: GraphNode, side: Side, mode: Exclude<Mode, "with">, input: Input, reach: Reach) {
  const { floor, expand } = REACH[reach];
  const { model } = walk;
  const context = mode === "context";
  let budget = expand;
  const start = place(focus);
  const stops = side === "up" ? [...Array(start + 1).keys()].reverse() : [...Array(model.layers * 3 - start).keys()].map((i) => i + start);
  const done = new Set<string>([focus.key]);

  // Follow a node's links, adding what goes on through it to each one's flow. A path into a head's query or key or an OV
  // neuron's gate ends there. In context an OV neuron's firing goes through its three factors (the file's head): up, a
  // third to its value and the rest to what it was read through, a slot passed on the way giving half of its own to each
  // of its sides; down, a path into a K, Q or QK neuron's side goes on with that side's part of it, and what it is of an
  // OV neuron's firing is its factors' part of that.
  const spread = (n: GraphNode, wire: Wire) => {
    n.wire = wire;
    const own = n === focus;
    const views: Input[] = own ? [input] : side === "up" && n.site === "qk" ? ["k", "q"] : [SITE[n.site].inputs[0]];
    for (const view of side === "up" ? views : views.slice(0, 1)) {
      const links = follow(walk, n, wire, mode, side, view);
      // Shares are the fraction of a unit's activation already; a push is only ranked within its pole.
      const total = context ? 1 : totalOf(links);
      for (const link of links) {
        const other = node(walk, link.id, side);
        if (other === n) continue;
        // Its part of the flow, and how much of what reaches the other unit goes on through it.
        let part = 1 / views.length, carry = 1;
        if (side === "up") {
          if (context && matched(model, n) && view === "v") part *= isMatch(other.site) ? factorOf(other.site) : FACTOR;
          else if (!context && isMatch(other.site)) carry = 0;
        } else if (link.input === "g" || (!context && isMatch(other.site))) carry = 0;
        else if (context && other.site === "qk") carry = 0.5;
        else if (context && other.site === "ov") part = isMatch(n.site) ? factorOf(n.site) : matched(model, other) ? FACTOR : 1;
        const flow = n.onward * part * Math.min(1, Math.abs(link.value) / total);
        other.flow += flow;
        other.onward += flow * carry;
        const [from, to] = side === "up" ? [other.key, n.key] : [n.key, other.key];
        const key = `${from}>${to}`;
        const held = walk.edges.get(key);
        // One pair can meet through several of a unit's inputs: the strongest speaks for them.
        if (!held || Math.abs(link.value) > Math.abs(held.value)) walk.edges.set(key, { key, from, to, value: link.value, flow: Math.max(flow, held?.flow ?? 0) });
      }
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

/** Its siblings: the units in its own row (which no link can reach, since a layer's units of a kind all read the same
 * stream at once) that share both what feeds it and what it feeds, in this view's relation. Each of its parents' links
 * down to a unit of the row, weighted by how much of the unit that parent makes up, adds to what they share above; each
 * of its children's links up from one, weighted the same, to what they share below. A sibling shares both (their
 * geometric mean), each the same way as the unit does. Read from its first parents' and children's records, which the
 * walk has mostly loaded already; the links it draws are theirs. */
async function siblings(walk: Walk, focus: GraphNode, mode: Exclude<Mode, "with">, input: Input, reach: Reach) {
  const { model } = walk;
  const weights = mode === "weights";
  const weighed = (links: Link[]) => { const total = weights ? totalOf(links) : 1; return links.map((link) => ({ ...link, weight: link.value / total })); };
  const parents = weighed(follow(walk, focus, focus.wire!, mode, "up", input));
  const children = weighed(follow(walk, focus, focus.wire!, mode, "down", input));
  const inRow = (link: Link) => { const at = atOf(model, link.id); return at.site === focus.site && at.layer === focus.layer && at.unit !== focus.unit; };

  const load = (link: Link) => loadWire(model.id, link.id).catch(() => null);
  const [ups, downs] = await Promise.all([Promise.all(parents.map(load)), Promise.all(children.map(load))]);
  if (!walk.live()) return;

  // A child reached through two of its inputs is still one unit the sibling feeds: it counts once.
  const tally = new Map<number, { up: number; down: number; shares: [number, number]; children: Set<string>; links: GraphEdge[] }>();
  const meet = (id: number) => {
    let held = tally.get(id);
    if (!held) tally.set(id, (held = { up: 0, down: 0, shares: [0, 0], children: new Set(), links: [] }));
    return held;
  };
  // A parent's links down into the row (into the input this view is of), and a child's up from it.
  parents.forEach((parent, i) => {
    if (!ups[i]) return;
    const from = nodeKey(parent.id);
    for (const link of weighed(follow(walk, atOf(model, parent.id), ups[i]!, mode, "down", input))) {
      if (!inRow(link) || link.input !== parent.input) continue;
      const held = meet(link.id), to = nodeKey(link.id), flow = parent.weight * link.weight;
      held.up += flow;
      held.shares[0] += 1;
      held.links.push({ key: `${from}>${to}`, from, to, value: link.value, flow: Math.abs(flow) });
    }
  });
  children.forEach((child, i) => {
    if (!downs[i]) return;
    const to = nodeKey(child.id), at = atOf(model, child.id);
    for (const link of weighed(follow(walk, at, downs[i]!, mode, "up", isMatch(focus.site) && at.site === "ov" ? "v" : child.input))) {
      if (!inRow(link)) continue;
      const held = meet(link.id), from = nodeKey(link.id), flow = child.weight * link.weight;
      held.down += flow;
      held.children.add(to);
      held.shares[1] = held.children.size;
      held.links.push({ key: `${from}>${to}`, from, to, value: link.value, flow: Math.abs(flow) });
    }
  });

  // By weight a K, Q or QK neuron feeds nothing, so its siblings are ranked by what feeds them alone.
  const upOnly = weights && isMatch(focus.site);
  const chosen = [...tally]
    .map(([id, held]) => ({ id, held, both: upOnly ? Math.max(held.up, 0) : Math.sqrt(Math.max(held.up, 0) * Math.max(held.down, 0)) }))
    .filter(({ both }) => both > 0)
    .sort((a, b) => b.both - a.both)
    .slice(0, REACH[reach].siblings);
  for (const { id, held, both } of chosen) {
    const key = nodeKey(id);
    walk.flows.set(key, { key, id, ...atOf(model, id), side: "sibling", flow: both, onward: 0, shares: held.shares });
    for (const link of held.links) walk.edges.set(link.key, link);
  }
}

/** The node of a unit in a model: a neuron's sign, a head or an expert. */
export function focusOf(model: ModelInfo, site: Site, layer: number, unit: number, pole: 1 | -1): GraphNode {
  const id = idOf(model, site, layer, unit, isNeuron(site) ? pole : 1);
  return { key: nodeKey(id), id, ...atOf(model, id), side: "focus", flow: 1, onward: 1 };
}

/** The input what fires with a unit is of: a QK neuron's key and its query each fire where they do. */
export const withInput = (site: Site, input: Input): Input => (site === "qk" ? input : SITE[site].inputs[0]);

/** Walk the graph around a unit, calling back as it grows. Stop by making `live` false. */
export async function trace(model: ModelInfo, start: GraphNode, mode: Mode, reach: Reach, publish: (take: Take) => void, live: () => boolean, input: Input) {
  const focus = { ...start, flow: 1, onward: 1 };
  const walk: Walk = { model, flows: new Map([[focus.key, focus]]), edges: new Map(), live, update: () => publish(() => view(walk, focus, reach, false)) };
  const wire = await wireOf(walk, focus).catch(() => null);
  if (!live()) return;
  // Without its own record there is nothing to walk: say so, rather than leave the last unit's graph standing.
  if (!wire) { publish(() => ({ nodes: [], edges: [], settled: true, failed: true })); return; }
  focus.wire = wire;
  if (mode === "with") {
    for (const { id, aux } of linksOf(wire, `with:${withInput(focus.site, input)}`)) {
      const other = node(walk, id, "up");
      other.flow = aux;
      walk.edges.set(`${other.key}>${focus.key}`, { key: `${other.key}>${focus.key}`, from: other.key, to: focus.key, value: aux, flow: aux });
    }
  } else {
    await Promise.all((["up", "down"] as Side[]).map((side) => walkSide(walk, focus, side, mode, input, reach)));
    if (live()) await siblings(walk, focus, mode, input, reach);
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
