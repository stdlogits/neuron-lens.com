// The five things Daughter's page can show, each a planting of its own: her MLP neurons in blossom on the bough, the
// neurons of her attention (what it carries, what it looks for, what answers) hanging from it on strands, and the
// characters she knows, fallen on the water. Each planting is a bed: its flowers in order, with what the tree needs to
// know of each. The last four are loaded when they are first wanted (scripts/daughter/attention.py writes them).
import { gloss, most, named, neurons, short, sure, type Neuron } from "./neurons";
import { KINDS, kindOf, kindOfNeuron, mixOf } from "./kinds";

export const VIEWS = ["mlp", "ov", "q", "k", "tokens"] as const;
export type View = (typeof VIEWS)[number];
/** The kinds of attention neuron, which stand on the same strands. */
export type Side = "ov" | "q" | "k";
export const SIDES: readonly Side[] = ["ov", "q", "k"];
export const isSide = (view: View): view is Side => view !== "mlp" && view !== "tokens";

/** A connection to a neuron by its layer and number, its share, and -1 where it is the neuron's other side. */
export type Tie = [layer: number, index: number, value: number, side?: -1];
/** A neuron of her attention, as the page shows it: its positive side. */
export interface Attention {
  n: number;
  head: number;
  /** The character on its blossom: the one an OV neuron carries, or that a Q or K neuron fires on. */
  token: string;
  title: string;
  /** `meets`: what an OV neuron attends to, what a Q neuron looks for, or what finds a K neuron. */
  label: { fires: string; fc: number; meets: string; mc: number; writes?: string; wc?: number };
  act: Neuron["act"];
  peaks: [string, number][];
  next: [string, number][];
  meets: [string, number][];
  writes?: [string, number][];
  /** A Q or K neuron of the half of a key that is taken one character back. */
  shifted?: boolean;
  /** What its negative side is, in a few words. */
  other?: string;
  links: Partial<Record<"mlp" | "ov" | "k" | "q" | "feeds" | "pairs", Tie[]>>;
}
/** One of the characters and marks she knows: how often it was seen, what it leads her to say and what leads her to say
 * it (each also by how distinctive it is). */
export interface Letter { id: number; token: string; count: number; leads: [string, number][]; leadsMost: [string, number][]; after: [string, number][]; afterMost: [string, number][] }
export type Lines = [line: string, english: string, much: number][];

/** A flower of a bed. */
export interface One {
  layer: number;
  /** Its number in its layer, or a character's own number. */
  index: number;
  head: number;
  kind: number;
  /** The character at its heart. */
  token: string;
  /** How far it opens, 0 to 1, or how large a fallen petal is. */
  open: number;
  id: string;
  title: string;
}
export interface Bed { view: View; /** Petals to a flower. */ petals: 5 | 3 | 1; ones: One[] }

const mlp: Bed = { view: "mlp", petals: 5, ones: neurons.flatMap((layer, l) => layer.map((one, n): One => ({ layer: l, index: n, head: -1, kind: kindOfNeuron(one), token: most(one), open: sure(l, n), id: named(l, n), title: short(one.label.fires) }))) };

class Beds {
  /** What has been loaded so far. */
  have = $state.raw<Partial<Record<View, Bed>>>({ mlp });
  attention = $state.raw<Record<Side, Attention[][]> | null>(null);
  letters = $state.raw<Letter[] | null>(null);
  lines = $state.raw<Record<Side, Record<number, Lines>[]> | null>(null);
  private loading = new Map<string, Promise<unknown>>();

  /** Load what a view shows. (A failure is forgotten, so asking again tries again.) */
  async load(view: View): Promise<Bed> {
    const file = view === "tokens" ? "tokens" : "attention";
    if (!this.have[view]) await this.once(file, async () => {
      if (file === "tokens") this.grow((await import("./tokens.json")).default as unknown as Letter[]);
      else this.hang((await import("./attention.json")).default as unknown as Record<Side, Attention[][]>);
    });
    return this.have[view]!;
  }
  /** And the lines its neurons fire in. */
  read() { return this.once("lines", async () => { this.lines = (await import("./lines.json")).default as unknown as Record<Side, Record<number, Lines>[]>; }); }
  private once(name: string, get: () => Promise<void>) {
    let run = this.loading.get(name);
    if (!run) this.loading.set(name, (run = get().catch((error) => { this.loading.delete(name); throw error; })));
    return run;
  }

  private hang(all: Record<Side, Attention[][]>) {
    this.attention = all;
    const made = Object.fromEntries(SIDES.map((view): [Side, Bed] => [view, {
      view, petals: 3, ones: all[view].flatMap((layer, l) => layer.map((one): One => ({
        layer: l, index: one.n, head: one.head, kind: kindOfAttention(view, one), token: one.token,
        open: 0.45 + 0.55 * Math.min(1, Math.max(0, ((view === "ov" ? one.label.mc : one.label.fc) - 0.6) / 0.35)), id: `L${l}${view}${one.n}`, title: one.title,
      }))),
    }]));
    this.have = { ...this.have, ...made };
  }
  private grow(letters: Letter[]) {
    this.letters = letters;
    const [top, low] = [Math.log(letters[0].count), Math.log(letters.at(-1)!.count)];
    this.have = { ...this.have, tokens: { view: "tokens", petals: 1, ones: letters.map((one): One => ({ layer: 0, index: one.id, head: -1, kind: kindOf(one.token) ?? 4, token: one.token, open: (Math.log(one.count) - low) / (top - low), id: one.token, title: gloss(one.token)?.[2] ?? "" })) } };
  }

  /** A flower by what the address says of it. */
  at(view: View, layer: number, index: number) { return this.have[view]?.ones.findIndex((one) => one.index === index && (view === "tokens" || one.layer === layer)) ?? -1; }
  /** An attention neuron's own record, or undefined while it loads. */
  unit(view: Side, layer: number, index: number) { return this.attention?.[view][layer]?.find((one) => one.n === index); }
}
export const beds = new Beds();

/** The kind an attention neuron is of: the character on it counts for as much as the rest it meets or fires on. */
function kindOfAttention(view: Side, one: Attention) {
  const own = kindOf(one.token), mix = mixOf({ peaks: view === "ov" ? one.meets : one.peaks, drivers: [] });
  if (own !== undefined) mix[own] += 0.5;
  return Math.max(...mix) > 0 ? mix.indexOf(Math.max(...mix)) : KINDS.length - 1;
}

/** The address of a flower. */
export const placeOf = (view: View, { layer, index }: Pick<One, "layer" | "index">) => ({ page: "daughter", view, layer, index }) as const;

/** The one each view opens on: mother, sisters, daughters (娘); 愛, carried on from the character after it; 月; 愛; 月. */
export const FIRSTS: Record<View, { layer: number; index: number }> = { mlp: { layer: 1, index: 82 }, ov: { layer: 1, index: 56 }, q: { layer: 1, index: 144 }, k: { layer: 0, index: 13 }, tokens: { layer: 0, index: 15 } };

/** The flowers of a bed that a search finds, or null for an empty one: an ID, a character, or words of a label. */
export function find(bed: Bed, query: string): Set<number> | null {
  const asked = query.trim().toLowerCase();
  if (!asked) return null;
  const { view } = bed, found = new Set<number>(), chinese = /[\u3400-\u9fff]/.test(asked);
  const id = view === "tokens" ? null : asked.match(/^(?:l([01]))?\s*\/?\s*(?:n|mlp|ov|q|k)?\s*(\d{1,3})?$/);
  bed.ones.forEach((one, f) => {
    let hit: boolean;
    if (id) hit = (id[1] === undefined || one.layer === Number(id[1])) && (id[2] === undefined || one.index === Number(id[2]));
    else if (view === "tokens") hit = chinese ? asked.includes(one.token) : (gloss(one.token)?.slice(0, 3).join(" ") ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").includes(asked.normalize("NFD").replace(/[\u0300-\u036f]/g, ""));
    else if (chinese) hit = [...asked].filter((letter) => letter.trim()).every((letter) => meets(bed, f, letter) || said(bed, f).includes(letter));
    else hit = said(bed, f).toLowerCase().includes(asked);
    if (hit) found.add(f);
  });
  return found;
}
/** All a neuron's label says. */
function said(bed: Bed, f: number) {
  const { layer, index } = bed.ones[f];
  if (bed.view === "mlp") { const { label } = neurons[layer][index]; return `${label.fires} ${label.writes}`; }
  if (bed.view === "tokens") return "";
  const label = beds.unit(bed.view, layer, index)?.label;
  return label ? `${label.fires} ${label.meets} ${label.writes ?? ""}` : "";
}
/** Whether a flower is one of a character's: an MLP neuron that fires on it, an OV neuron that carries it, a Q or K neuron on it, or its petal. */
function meets(bed: Bed, f: number, letter: string) {
  const one = bed.ones[f];
  if (one.token === letter) return true;
  if (bed.view === "tokens") return false;
  if (bed.view === "mlp") { const { drivers, peaks } = neurons[one.layer][one.index]; return drivers.slice(0, 5).some(([token]) => token === letter) || peaks.some(([token, times]) => token === letter && times > 3); }
  const unit = beds.unit(bed.view, one.layer, one.index);
  return Boolean(unit && (bed.view === "ov" ? unit.meets : unit.peaks).some(([token, times]) => token === letter && times > 3));
}
const found = new Map<string, Set<number>>();
/** The flowers of a bed that are a character's. */
export function ofLetter(bed: Bed, letter: string) {
  const key = `${bed.view} ${letter}`;
  let set = found.get(key);
  if (!set) found.set(key, (set = new Set(bed.ones.flatMap((_, f) => (meets(bed, f, letter) ? [f] : [])))));
  return set;
}
