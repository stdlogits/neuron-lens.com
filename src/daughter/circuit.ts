// A circuit of Daughter's: a unit, what drives it and what it drives, as far as its catalog has measured
// (scripts/daughter). It reads as Neuron Lens's own graph does (explorer/graph), depth down the page, each unit's size its
// share. The model is small enough to draw from end to end, so the characters that set a neuron off stand above it all,
// and those it makes likelier below. What attention brings a unit comes from the heads' own OV neurons, and those are what
// stands in its circuit, with the Q and K neurons that point each of them at a character. A whole head stands for itself
// only where none of its neurons was found behind its share, or when it is the one being looked at.
import { SIDES, beds, type Side, type Tie, type View } from "./beds.svelte";
import { gloss, head, neuron, neurons, short, type HeadLink, type Link, type Part } from "./neurons";

export type Mode = "context" | "with";
export type Reach = "near" | "far" | "all";
/** (A character is a unit too, by its own number.) */
export interface Unit { kind: "neuron" | "head" | Side | "token"; layer: number; index: number }
export interface Node { key: string; kind: Unit["kind"] | "reads" | "writes"; layer: number; index: number; token: string; flow: number; focus: boolean }
export interface Edge { key: string; from: string; to: string; value: number; flow: number }
export interface Circuit { nodes: Node[]; edges: Edge[] }
/** A line of the lists under the graph: `value` a share, of a head's `part` if it says, or by its `back` side. */
export interface Row extends Unit { key: string; value: number; part?: Part; back?: boolean }

export const keyOf = ({ kind, layer, index }: Unit) => `${kind}${layer}.${index}`;
export const letterOf = (index: number) => beds.letters?.find(({ id }) => id === index)?.token ?? "";
export const nameOf = ({ kind, layer, index }: Pick<Node, "kind" | "layer" | "index">) => (kind === "token" ? letterOf(index) : `L${layer}${kind === "head" ? "H" : kind === "neuron" ? "n" : kind}${index}`);
/** The view a unit is a flower of, or null for a head. */
export const viewOf = (kind: Node["kind"]): View | null => (kind === "head" ? null : kind === "neuron" ? "mlp" : kind === "token" || kind === "reads" || kind === "writes" ? "tokens" : kind);
export const unitOf = (view: View, layer: number, index: number): Unit => ({ kind: view === "mlp" ? "neuron" : view === "tokens" ? "token" : view, layer, index });
/** What a unit is, in a few words. */
export function says({ kind, layer, index, token }: Pick<Node, "kind" | "layer" | "index" | "token">): string {
  if (kind === "head") return short(head(layer, index).attends);
  if (kind === "neuron") return short(neuron(layer, index).label.fires);
  if (isUnitSide(kind)) return beds.unit(kind, layer, index)?.title ?? "";
  return gloss(kind === "token" ? letterOf(index) : token)?.[kind === "token" ? 2 : 1] ?? "";
}
const isUnitSide = (kind: Node["kind"]): kind is Side => kind === "ov" || kind === "q" || kind === "k";
/** Each head has the half of its layer's OV, Q and K neurons that its number says. */
const headOf = (index: number) => (index < 128 ? 0 : 1);
/** Whether any of these is a neuron of a head. */
const has = (rows: readonly { kind: Unit["kind"]; layer: number; index: number }[], { layer, index }: Pick<Unit, "layer" | "index">) => rows.some((row) => isUnitSide(row.kind) && row.layer === layer && headOf(row.index) === index);

const KEEP: Record<Reach, { units: number; heads: number; letters: number; carry: number; steer: number; more: number; /** How many of its OV neurons have the Q and the K neuron that steer them most. */ held: number }> = {
  near: { units: 7, heads: 0.03, letters: 4, carry: 6, steer: 4, more: 2, held: 0 }, far: { units: 12, heads: 0.01, letters: 6, carry: 9, steer: 6, more: 4, held: 3 }, all: { units: 24, heads: 0, letters: 8, carry: 16, steer: 8, more: 8, held: 8 },
};
const strongest = (rows: Row[]) => rows.sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
/** Each unit once, by its stronger side. */
export const once = (rows: Row[]) => { const seen = new Set<string>(); return rows.filter(({ key }) => !seen.has(key) && seen.add(key)); };
const PARTS: Part[] = ["v", "q", "k"];

const units = (links: Link[] | undefined): Row[] => (links ?? []).map(([index, value]) => ({ key: `neuron0.${index}`, kind: "neuron", layer: 0, index, value }));
const attention = (links: HeadLink[] | undefined): Row[] => (links ?? []).map(([layer, index, value]) => ({ key: `head${layer}.${index}`, kind: "head", layer, index, value }));
/** (Only those with a page of their own: a neuron whose other side alone fires has none, nor have any until they load.) */
const ties = (kind: "neuron" | Side, links: Tie[] | undefined): Row[] => (links ?? []).flatMap(([layer, index, value, side]) => (kind === "neuron" || beds.unit(kind, layer, index) ? [{ key: `${kind}${layer}.${index}`, kind, layer, index, value, ...(side ? { back: true } : {}) }] : []));

/** What drives a unit, strongest first: shares of its firing (of a head's value, query or key). */
export function drivenBy({ kind, layer, index }: Unit, part: Part): Row[] {
  if (kind === "token") return [];
  if (isUnitSide(kind)) { const links = beds.unit(kind, layer, index)?.links; return strongest([...ties("neuron", links?.mlp), ...ties("ov", links?.ov)]); }
  if (layer === 0) return [];
  if (kind === "head") { const one = head(layer, index); return strongest([...units(one.from[part]), ...attention(one.heads[part])]); }
  const one = neuron(layer, index);
  return strongest([...units(one.from), ...attention(one.heads)]);
}
/** The OV neurons that a neuron's heads bring it its share by, or a head's. */
export function carriedBy({ kind, layer, index }: Unit, part: Part): Row[] {
  if (layer === 0) return [];
  return kind === "head" ? ties("ov", head(layer, index).ovs[part]) : kind === "neuron" ? ties("ov", neuron(layer, index).ovs) : [];
}
/** What drives a unit, neuron by neuron: a head's share by the OV neurons it came through, and by the head only where none
 * was found. */
export function sources(of: Unit, part: Part): Row[] {
  const carried = carriedBy(of, part), heads = of.layer === 0 ? undefined : of.kind === "head" ? head(of.layer, of.index).ovs[part] : of.kind === "neuron" ? neuron(of.layer, of.index).ovs : undefined;
  // (Until they have loaded, the place of a head that will be drawn as its neurons is left clear for them.)
  const found = beds.attention ? carried : (heads ?? []).map(([layer, index]) => ({ kind: "ov" as const, layer, index }));
  return strongest([...drivenBy(of, part).filter((row) => row.kind !== "head" || !has(found, row)), ...carried]);
}
/** And what it drives: a head of the next layer by those of its neurons it is measured in. */
export function targets(of: Unit): Row[] {
  const rows = drives(of);
  return rows.filter((row) => row.kind !== "head" || (beds.attention !== null && !has(rows, row)));
}
/** What points an OV neuron at the character it carries: its Q and K neurons. */
export function steeredBy({ kind, layer, index }: Unit): Row[] {
  const links = kind === "ov" ? beds.unit("ov", layer, index)?.links : undefined;
  return strongest([...ties("q", links?.q), ...ties("k", links?.k)]);
}
/** The K neurons that a Q neuron matches, or the Q neurons that a K neuron does. */
export const pairsWith = ({ kind, layer, index }: Unit): Row[] => (kind === "q" || kind === "k" ? ties(kind === "q" ? "k" : "q", beds.unit(kind, layer, index)?.links.pairs) : []);

/** What a unit drives, strongest first: its share of the firing of each. */
export function drives({ kind, layer, index }: Unit): Row[] {
  const rows: Row[] = [];
  if (kind === "token") return rows;
  if (kind === "q" || kind === "k") return ties("ov", beds.unit(kind, layer, index)?.links.feeds);
  const here = (links: Tie[] | undefined) => links?.find(([l, n, , side]) => l === layer && n === index && !side)?.[2];
  const mine = (links: Link[] | HeadLink[]) => (kind === "head" ? (links as HeadLink[]).find(([l, h]) => l === layer && h === index)?.[2] : layer === 0 ? (links as Link[]).find(([n]) => n === index)?.[1] : undefined);
  neurons[1].forEach((one, n) => {
    const value = kind === "ov" ? here(one.ovs) : mine((kind === "head" ? one.heads : one.from) ?? []);
    if (value !== undefined) rows.push({ key: `neuron1.${n}`, kind: "neuron", layer: 1, index: n, value });
  });
  if (layer === 0 && kind !== "ov") for (const h of [0, 1]) for (const part of PARTS) {
    const one = head(1, h), value = mine(kind === "head" ? one.heads[part] : one.from[part]);
    if (value !== undefined) rows.push({ key: `head1.${h}`, kind: "head", layer: 1, index: h, value, part });
  }
  if (layer === 0 && kind !== "head") for (const side of SIDES) for (const one of beds.attention?.[side][1] ?? []) {
    const value = here(one.links[kind === "ov" ? "ov" : "mlp"]);
    if (value !== undefined) rows.push({ key: `${side}1.${one.n}`, kind: side, layer: 1, index: one.n, value });
  }
  return strongest(rows);
}

/** What fires with a neuron, by how many of the strongest firings measured they share (0 to 1). */
export function firesWith({ kind, layer, index }: Unit): Row[] {
  if (kind !== "neuron") return [];
  if (layer === 1) return units(neuron(1, index).with).sort((a, b) => b.value - a.value);
  return neurons[1].flatMap((one, n): Row[] => { const link = one.with?.find(([of]) => of === index); return link ? [{ key: `neuron1.${n}`, kind: "neuron", layer: 1, index: n, value: link[1] }] : []; }).sort((a, b) => b.value - a.value);
}

/** The neurons of a view that are a character's: that fire on it, or carry it on, by how many of their 64 strongest firings do. */
export function ofToken(token: string, view: Exclude<View, "tokens">): Row[] {
  const rows: Row[] = [];
  beds.have[view]?.ones.forEach(({ layer, index }) => {
    const one = view === "mlp" ? neuron(layer, index) : beds.unit(view as Side, layer, index)!, times = (view === "ov" ? (one as { meets: [string, number][] }).meets : one.peaks).find(([of]) => of === token)?.[1] ?? 0;
    if (times > 3) rows.push({ ...unitOf(view, layer, index), key: keyOf(unitOf(view, layer, index)), value: times / 64 });
  });
  return strongest(rows);
}

/** The circuit of a unit. */
export function trace(of: Unit, mode: Mode, reach: Reach, part: Part): Circuit {
  const keep = KEEP[reach], self = keyOf(of), nodes = new Map<string, Node>(), edges: Edge[] = [];
  nodes.set(self, { key: self, ...of, token: "", flow: 1, focus: true });
  const join = (rows: Row[], up: boolean, to = self, most = Math.max(1e-9, ...rows.map(({ value }) => Math.abs(value))), by = 1) => {
    for (const { key, kind, layer, index, value } of rows) {
      const flow = (Math.abs(value) / most) * by;
      if (nodes.has(key)) continue;
      nodes.set(key, { key, kind, layer, index, token: "", flow, focus: false });
      edges.push(up ? { key: `${key}>${to}`, from: key, to, value, flow } : { key: `${to}>${key}`, from: to, to: key, value, flow });
    }
  };
  const letters = (kind: "reads" | "writes", list: [string, number][], cut = (value: number) => value) => {
    const kept = list.filter(([, value]) => value > 0).slice(0, keep.letters);
    kept.forEach(([token, value], index) => {
      const key = `${kind}${token}`, flow = value / kept[0][1];
      nodes.set(key, { key, kind, layer: 0, index, token, flow, focus: false });
      edges.push(kind === "reads" ? { key: `${key}>${self}`, from: key, to: self, value: cut(value), flow } : { key: `${self}>${key}`, from: self, to: key, value: cut(value), flow });
    });
  };
  const some = (rows: Row[], carry = keep.more) => {
    const taken: Partial<Record<Unit["kind"], number>> = {};
    return once(rows).filter(({ kind, value }) => (kind === "head" ? Math.abs(value) >= keep.heads : (taken[kind] = (taken[kind] ?? 0) + 1) <= (kind === "neuron" ? keep.units : kind === "ov" ? carry : keep.more)));
  };
  if (mode === "with" && of.kind === "neuron") { join(firesWith(of).slice(0, keep.units), of.layer === 1); return { nodes: [...nodes.values()], edges }; }

  if (of.kind === "token") {
    const token = letterOf(of.index), one = beds.letters!.find(({ id }) => id === of.index)!;
    for (const view of ["mlp", ...SIDES] as const) for (const layer of [0, 1]) join(ofToken(token, view).filter((row) => row.layer === layer).slice(0, view === "mlp" ? keep.steer : keep.more + 1), false, self, 1);
    letters("reads", one.after);
    letters("writes", one.leads);
    return { nodes: [...nodes.values()], edges };
  }

  if (isUnitSide(of.kind)) {
    const one = beds.unit(of.kind, of.layer, of.index);
    if (!one) return { nodes: [...nodes.values()], edges };
    join(once(drivenBy(of, part)).slice(0, keep.carry), true);
    if (of.kind === "ov") {
      const steer = once(steeredBy(of)), most = Math.max(1e-9, ...steer.map(({ value }) => Math.abs(value)));
      for (const kind of ["k", "q"]) join(steer.filter((row) => row.kind === kind).slice(0, keep.steer), true, self, most);
    } else join(once(pairsWith(of)).slice(0, keep.carry), of.kind === "q");
    join(some(drives(of)), false);
    letters("reads", of.kind === "ov" ? one.meets : one.peaks, (value) => value / 64);
    if (one.writes) letters("writes", one.writes);
    return { nodes: [...nodes.values()], edges };
  }

  join(some(sources(of, part), keep.carry), true);
  join(some(targets(of)), false);
  // Further out: what points the strongest of its OV neurons at their character, and what else is known between those that
  // are here already.
  if (reach !== "near") {
    const brought = [...nodes.values()].filter(({ kind, focus }) => kind === "ov" && !focus).sort((a, b) => b.flow - a.flow);
    for (const one of brought.slice(0, keep.held)) {
      const steer = once(steeredBy(one as Unit));
      for (const kind of ["q", "k"]) join(steer.filter((row) => row.kind === kind).slice(0, 1), true, one.key, undefined, 0.45);
    }
    const near = [...nodes.values()].flatMap((node): { from: string; to: string; value: number }[] => {
      if (node.focus || node.layer === 0 && node.kind !== "ov") return [];
      const to = node as Unit, into = isUnitSide(node.kind) ? [...drivenBy(to, part), ...steeredBy(to)] : node.kind === "neuron" ? carriedBy(to, part) : [];
      return once(strongest(into)).map(({ key, value }) => ({ from: key, to: node.key, value }));
    });
    const drawn = new Set(edges.map(({ key }) => key));
    for (const { from, to, value } of near.sort((a, b) => Math.abs(b.value) - Math.abs(a.value)).slice(0, 400)) {
      const key = `${from}>${to}`;
      if (from === self || !nodes.has(from) || drawn.has(key) || Math.abs(value) < 0.03 || drawn.size > KEEP[reach].units * 4) continue;
      drawn.add(key);
      edges.push({ key, from, to, value, flow: Math.min(1, Math.abs(value) * 2.4) * 0.35 });
    }
  }
  if (of.kind === "neuron") { const one = neuron(of.layer, of.index); letters("reads", one.drivers); letters("writes", one.writes); }
  return { nodes: [...nodes.values()], edges };
}

export interface Place { x: number; y: number; r: number; /** Room for its title, across, and where that stands. */ room: number; title: "above" | "below" | "beside" }
export interface Seating { places: Map<string, Place>; width: number; height: number; /** Where each layer's number stands, down the picture. */ layers: { layer: number; y: number }[] }
/** The rows down the picture: the characters read, then in each layer the K neurons over the Q neurons, the OV neurons they
 * steer, its heads and its MLP neurons, and the characters written. */
const ROWS = ["reads", "token0", "k0", "q0", "ov0", "head0", "neuron0", "k1", "q1", "ov1", "head1", "neuron1", "writes"] as const;
type RowName = (typeof ROWS)[number];
const isLetters = (row: RowName) => row === "reads" || row === "writes", isHeads = (row: RowName) => row.startsWith("head");
/** How much of the height each takes, over the rest. */
const share = (row: RowName, focus: boolean, ranks: number) => (focus ? 1.5 : isLetters(row) ? 0.72 : isHeads(row) ? 0.86 : row.startsWith("neuron") ? 0.8 + 0.42 * ranks : 0.42 + 0.36 * ranks);

function rowsOf({ nodes }: Circuit) {
  // (Round a character, the neurons of a layer's attention all stand to it in the same way, and share a row.)
  const rows = new Map<RowName, { focus?: Node; fan: Node[] }>(), shared = nodes.some(({ focus, kind }) => focus && kind === "token");
  const rowOf = ({ kind, layer }: Node) => (kind === "reads" || kind === "writes" ? kind : `${shared && (kind === "k" || kind === "q") ? "ov" : kind}${layer}`);
  for (const name of ROWS) {
    const all = nodes.filter((node) => rowOf(node) === name).sort((a, b) => b.flow - a.flow);
    if (!all.length) continue;
    const fan: Node[] = [];
    // Characters keep their order; the rest stand strongest in the middle.
    all.filter((node) => !node.focus).forEach((node, i) => (isLetters(name) || i % 2 ? fan.push(node) : fan.unshift(node)));
    // (OV neurons over their heads: the first head's to the left.)
    if (name.startsWith("ov") && rowsHave(nodes, `head${name.at(-1)}`)) fan.sort((a, b) => headOf(a.index) - headOf(b.index));
    if (isHeads(name)) fan.sort((a, b) => a.index - b.index);
    rows.set(name, { focus: all.find((node) => node.focus), fan });
  }
  return rows;
}
const rowsHave = (nodes: Node[], row: string) => nodes.some(({ kind, layer, focus }) => !focus && `${kind}${layer}` === row);
/** A layer's number stands by its MLP neurons, or by the middle of what there is of it. */
function layersOf(at: Map<RowName, number>) {
  return [0, 1].flatMap((layer) => { const own = [...at].filter(([row]) => !isLetters(row) && row !== "token0" && row.endsWith(String(layer))); const y = at.get(`neuron${layer}` as RowName) ?? own.reduce((sum, [, y]) => sum + y, 0) / own.length; return own.length ? [{ layer, y }] : []; });
}

/** Seat a circuit in the page's own box: its unit in the middle, each row in two or three ranks where one is too full,
 * arched as the crown of a tree is. */
export function seat(circuit: Circuit, width: number, height: number): Seating {
  const places = new Map<string, Place>(), span = width - 28, centre = width / 2, at = new Map<RowName, number>();
  const plans = [...rowsOf(circuit)].map(([row, { focus, fan }]) => {
    const wants = isLetters(row) ? 44 : isHeads(row) ? 150 : row.startsWith("neuron") || row.startsWith("token") ? 50 : 44, ranks = isLetters(row) || isHeads(row) ? 1 : Math.min(3, Math.max(1, Math.ceil((fan.length * wants) / span)));
    return { row, focus, fan, ranks, step: Math.min(wants / ranks, span / Math.max(1, fan.length)), tall: share(row, Boolean(focus), ranks) };
  });
  const all = plans.reduce((sum, { tall }) => sum + tall, 0), unit = Math.min(104, (height - 16) / all);
  let y = (height - unit * all) / 2;
  for (const { row, focus, fan, ranks, step, tall } of plans) {
    const middle = y + (tall * unit) / 2, heads = isHeads(row), letters = isLetters(row), small = !letters && !heads && !row.startsWith("neuron");
    at.set(row, middle);
    y += tall * unit;
    if (focus) places.set(focus.key, { x: centre, y: middle, r: heads ? 30 : 42, room: 0, title: "beside" });
    fan.forEach((node, i) => {
      const off = (i - (fan.length - 1) / 2) * step, t = off / (span / 2), arch = letters || heads ? 0 : (row.endsWith("0") ? 1 : -1) * (t * t - 0.3) * unit * 0.2;
      const rank = letters || heads ? 0 : ranks > 1 ? ((i % ranks) / (ranks - 1) - 0.5) * unit * (0.36 + 0.36 * (ranks - 1)) : (i % 2 ? 1 : -1) * unit * 0.07;
      places.set(node.key, { x: centre + off, y: middle + rank + arch, r: letters ? 14 : heads ? 15 + 6 * node.flow : small ? 12.5 + 7.5 * Math.sqrt(node.flow) : 13 + 8 * Math.sqrt(node.flow), room: 0, title: "below" });
    });
  }
  return { places, width, height, layers: layersOf(at) };
}

/** Seat a circuit with every title showing: as wide as the screen and no narrower than its titles need, and as tall as its
 * rows are. A title stands on the side of its mark that the branch doesn't leave by. (On a phone it is no wider than the
 * screen, a little smaller, and all the taller: there it is only gone up and down.) */
export function spread(circuit: Circuit, screen: number, room: number): Seating {
  const phone = screen < 700, TITLE = 64, GAP = 34, width = phone ? screen / 0.8 : Math.max(screen, 1080), span = width - (phone ? 28 : 100), centre = width / 2, at = new Map<RowName, number>();
  const places = new Map<string, Place>(), rows = [...rowsOf(circuit)], middle = rows.findIndex(([, { focus }]) => focus);
  const plans = rows.map(([name, { focus, fan }], i) => {
    const letters = isLetters(name), attends = isHeads(name), wants = letters ? 96 : attends ? 230 : phone ? 140 : 178;
    const ranks = letters || attends ? 1 : Math.max(1, Math.ceil(fan.length / Math.floor(span / wants))), each = letters ? 62 : attends ? TITLE + 60 : TITLE + 84;
    // (On a phone a row goes from edge to edge, the first and last titles within it.)
    const step = phone ? Math.min(letters ? 96 : 178, (width - 8) / (fan.length - 1 + ranks)) : Math.min(wants / ranks, span / Math.max(1, fan.length));
    return { name, fan, focus, letters, attends, ranks, each, step, above: i < middle, tall: Math.max(focus ? 136 : 0, fan.length ? ranks * each : 0) };
  });
  const least = plans.reduce((sum, { tall }) => sum + tall, 0) + GAP * (plans.length + 1), height = Math.max(room, least), gap = GAP + Math.min(60, (height - least) / (plans.length + 1));
  let y = (height - least - (gap - GAP) * (plans.length + 1)) / 2 + gap;
  for (const { name, fan, focus, letters, attends, ranks, each, step, above, tall } of plans) {
    at.set(name, y + tall / 2);
    if (focus) places.set(focus.key, { x: centre, y: y + tall / 2, r: focus.kind === "head" ? 46 : 64, room: 260, title: "beside" });
    fan.forEach((node, i) => {
      const off = (i - (fan.length - 1) / 2) * step, t = off / (span / 2), r = letters ? 19 : attends ? 24 + 6 * node.flow : 24 + 16 * Math.sqrt(node.flow);
      const top = y + (i % ranks) * each, mark = letters ? (above ? 43 : 19) : above ? each - 42 + (attends ? 12 : 0) : attends ? 30 : 42, arch = letters || attends || ranks > 1 ? 0 : (above ? 1 : -1) * (t * t - 0.3) * 26;
      places.set(node.key, { x: centre + off, y: top + mark + arch, r, room: Math.max(110, Math.min(letters ? 96 : 210, step * ranks - 12)), title: above ? "above" : "below" });
    });
    y += tall + gap;
  }
  return { places, width, height, layers: layersOf(at) };
}
