// A unit's strongest connections in words, from its record: the lists under the graph, in the order what they name comes
// in the walk (trace.ts), and on a K or Q neuron's page what it matches. Each row's number says what it is of in its tip.
import { linksOf, percent, type Link, type Relation, type Wire } from "../../lib/data";
import type { ModelInfo } from "../../lib/models";
import { SITE, atOf, headLetter, idOf, isNeuron, type Input, type Site } from "../../lib/units";
import { inputName, inputsOf, isMatch, nodeKey, sharedInput, siblingTip, unitName, withInput, type Graph, type GraphNode, type Mode } from "./trace";

export interface Row {
  key: string;
  id: number;
  site: Site;
  layer: number;
  unit: number;
  name: string;
  value: number;
  /** Its number as shown, and what it is of. */
  shown: string;
  tip: string;
  /** Its other sign pushes the opposite way. */
  mirrored?: boolean;
  /** The inputs of that unit it reaches, where it has more than one, strongest first. */
  into?: string;
}
export interface List { title: string; tip: string; rows: Row[]; none?: string }

const SHOWN = 8;
const signed = (value: number, text: string) => `${value >= 0 ? "+" : "−"}${text}`;
/** "that head's", "this K neuron's" */
const its = (model: ModelInfo, site: Site, layer: number, which: "this" | "that") => `${which} ${site === "head" ? `${headLetter(model, layer)} head` : SITE[site].name}'s`;

type Say = (link: Link, at: { site: Site; layer: number }) => { shown: string; tip: string };
/** A list's rows: each unit once, by its strongest link (the inputs of it reached are named together), and where `twins`
 * a neuron's two signs as one, the same weight with its sign flipped. */
function rowsOf(model: ModelInfo, links: Link[], say: Say, { twins = false, inputs = false } = {}): Row[] {
  const rows = new Map<number, Row & { reached: Input[] }>();
  for (const link of [...links].sort((a, b) => Math.abs(b.value) - Math.abs(a.value))) {
    const at = atOf(model, link.id), key = twins ? idOf(model, at.site, at.layer, at.unit) : link.id, held = rows.get(key);
    if (held) {
      if (held.id !== link.id) held.mirrored = true;
      if (!held.reached.includes(link.input)) held.reached.push(link.input);
      continue;
    }
    rows.set(key, { key: nodeKey(link.id), id: link.id, site: at.site, layer: at.layer, unit: at.unit, name: unitName(model, at), value: link.value, ...say(link, at), reached: [link.input] });
  }
  return [...rows.values()].slice(0, SHOWN).map(({ reached, ...row }) =>
    ({ ...row, ...(inputs && inputsOf(model, row.site, row.layer).length > 1 ? { into: reached.map((input) => inputName(row.site, input)).join(", ") } : {}) }));
}

const share = (value: number, of: string) => ({ shown: signed(value, percent(Math.abs(value))), tip: `${value >= 0 ? "" : "−"}${percent(Math.abs(value))} of ${of}` });

/** A unit's lists in one view of it. */
export function listsOf(model: ModelInfo, focus: GraphNode, wire: Wire, mode: Mode, input: Input, graph: Graph): List[] {
  const { site, layer } = focus, of = (...relations: Relation[]) => relations.flatMap((relation) => linksOf(wire, relation));
  const name = inputName(site, input), self = its(model, site, layer, "this");
  if (mode === "with") {
    const rows = rowsOf(model, of(`with:${withInput(site, input)}`), ({ value, aux }) => ({ shown: `${Math.round(aux * 5)} of 5`, tip: `Active at ${Math.round(aux * 5)} of its first 5 top firings, ${value >= 10 ? Math.round(value) : value.toFixed(1)} times as often as elsewhere` }));
    return [{ title: "Fires with", tip: "Active with it", rows }];
  }
  // Only once the walk has looked for them, so the list doesn't say None before it has.
  const near = graph.nodes.filter((node) => node.side === "sibling").sort((a, b) => b.flow - a.flow).slice(0, SHOWN);
  const siblings: List[] = graph.settled || near.length ? [{
    title: "Siblings", tip: mode === "weights" ? (isMatch(site) ? "Same wiring in, same layer" : "Same wiring, same layer") : "Same drivers, same layer",
    rows: near.map((node) => ({
      key: node.key, id: node.id, site: node.site, layer: node.layer, unit: node.unit, name: unitName(model, node), value: node.flow,
      shown: `↑${node.shares?.[0] ?? 0}${mode === "weights" && isMatch(site) ? "" : ` ↓${node.shares?.[1] ?? 0}`}`, tip: siblingTip(node.shares ?? [0, 0], mode, site, input),
    })),
  }] : [];

  if (mode === "weights") {
    // A push into or out of a head is unsigned, and into an expert signed only where it pushes down.
    const push = (other: Site, value: number) => (site === "head" || other === "head" ? Math.abs(value).toFixed(2) : !isNeuron(site) || !isNeuron(other) ? `${value < 0 ? "−" : ""}${Math.abs(value).toFixed(2)}` : signed(value, Math.abs(value).toFixed(2)));
    const moved = (whose: string, on: Site, into: Input) => (on === "mlp" ? `${whose.replace(/'s$/, "")}` : `${whose} ${inputName(on, into)}`);
    return [
      { title: "Wired from", tip: name ? `Into its ${name}, by weight` : "By weight",
        rows: rowsOf(model, of(`weight:${input}`), ({ value }, at) => ({ shown: push(at.site, value), tip: `How far its firing moves ${moved(self, site, input)}` }), { twins: true }) },
      // Nothing leaves a K, Q or QK neuron by weight: what it matches is settled in context.
      isMatch(site) ? { title: "Wired to", tip: "No weight leaves it", rows: [], none: site === "qk" ? "None: its slot is filled in context" : "None: what it brings is settled in context" }
        : { title: "Wired to", tip: "By weight", rows: rowsOf(model, of("weight:out"), ({ value, input: into }, at) => ({ shown: push(at.site, value), tip: `How far ${self} firing moves ${moved(its(model, at.site, at.layer, "that"), at.site, into)}` }), { twins: true, inputs: true }) },
      ...siblings,
    ];
  }

  // (A head's page lists its own: the Q and K neurons its OV neurons' firings were brought by, apart.)
  const through = input === "v" && site !== "head" ? of("through") : [];
  const finds = through.some(({ id }) => atOf(model, id).site === "qk");
  const read: List[] = through.length ? [{ title: "Read through", tip: finds ? "The slots of its memory it read" : "The K and Q neurons that matched where it looked",
    rows: rowsOf(model, through, ({ value }) => share(value, finds ? "what it carries, read through that slot" : "its firing, brought by that neuron's matches")) }] : [];
  const driven: List = { title: "Driven by", tip: name ? `Into its ${name}` : "Its activation's sources", rows: rowsOf(model, of(`driven:${input}`), ({ value }) => share(value, sharedInput(site, input))) };
  if (isMatch(site)) return [driven, { title: "Feeds", tip: site === "qk" ? "Its layer's OV neurons its reads go to" : "Its layer's OV neurons its matches bring to", rows: rowsOf(model, of("feeds"), ({ value }) => share(value, `what ${site === "qk" ? "it reads" : "its matches bring"} goes to that OV neuron`)) }, ...siblings];
  return [
    ...read,
    driven,
    // An expert drives what it does through its neurons: nothing lists the expert itself.
    ...(site === "expert" ? [] : [{ title: "Drives", tip: "Later units", rows: rowsOf(model, of("driven:out"), ({ value, input: into }, at) => share(value, sharedInput(at.site, into, its(model, at.site, at.layer, "that"))), { inputs: true }) }]),
    ...siblings,
  ];
}

/** What a K neuron is found by, or a Q neuron finds: by weight (`pairs`, through the attention's own scores) or at its top
 * firings (`matches`). A head's: what its OV neurons' firings were read through. */
export const partnersOf = (model: ModelInfo, wire: Wire, relation: "pairs" | "matches" | "through", site?: Site): Row[] =>
  rowsOf(model, linksOf(wire, relation).filter(({ id }) => !site || atOf(model, id).site === site), ({ value, aux }) => relation === "pairs" ? { shown: formatPair(value), tip: "How far the two together move the attention score" }
    : relation === "matches" ? { shown: percent(value), tip: `${percent(value)} of its matches' attention, and the strongest partner at ${percent(aux)} of them` }
    : share(value, "what it carries, over its OV neurons"));
const formatPair = (value: number) => (Math.abs(value) >= 100 ? Math.round(value).toString() : value.toPrecision(2));
