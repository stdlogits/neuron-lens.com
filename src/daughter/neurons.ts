// Daughter's neurons, as its catalog has them (scripts/daughter/neurons.py writes the two JSON files). A neuron keeps the
// names the site's own catalogs use (Pole, lib/data.ts).
import type { Pole } from "../lib/data";
import catalog from "./neurons.json";
import glossary from "./glossary.json";
import attention from "./heads.json";
import type { Tie } from "./beds.svelte";

/** A connection to a neuron of layer 0 (`Link`), or to a head by its layer and number (`HeadLink`), and what it is worth. */
export type Link = [index: number, value: number];
export type HeadLink = [layer: number, head: number, value: number];

/** What her page shows of a neuron: its label; how hard it fires (typically and at most) and how often, over all her
 * verse and each kind of it; the characters that drive it hardest, those it fired on and those that came next (and how
 * many of its 64 strongest firings each), the characters its write makes likelier; and the lines it fires in (the
 * character marked ⟦ ⟧), each with its English and how hard it fired there, over its hardest. */
export interface Neuron extends Pick<Pole, "drivers" | "peaks" | "next"> {
  label: { fires: string; fc: number; writes: string; wc: number };
  act: { top: number; max: number; rate: number; slices: [number, number, number] };
  writes: [string, number][];
  contexts: [line: string, english: string, much: number][];
  /** In layer 1, what its strongest firings come from, as shares: her MLP, her heads, the characters themselves; each
   * head's and each neuron's part; and the neurons that fire with it, by the share of those firings they join. */
  mix?: [number, number, number];
  heads?: HeadLink[];
  from?: Link[];
  /** The OV neurons that its heads' shares were brought by. */
  ovs?: Tie[];
  with?: Link[];
}
/** One of her four heads: where it fires, looks and writes, in words; and, in layer 1, what its value, query and key come from. */
export interface Head { layer: number; head: number; fires: string; attends: string; writes: string; from: Record<Part, Link[]>; heads: Record<Part, HeadLink[]>; ovs: Record<Part, Tie[]> }
export type Part = "v" | "q" | "k";
export const heads = attention as unknown as Head[];
export const head = (layer: number, index: number) => heads[layer * 2 + index];

export const neurons = catalog as unknown as Neuron[][];
export const neuron = (layer: number, index: number) => neurons[layer][index];
export const named = (layer: number, index: number) => `L${layer}n${index}`;
/** The character a neuron is most active on: the one most of its 64 strongest firings are on. */
export const most = ({ peaks }: Neuron) => peaks[0][0];

const entries = glossary as unknown as Record<string, [pinyin: string, word: string, meaning: string] | undefined>;
/** A character's pinyin, the one English word that stands for it on a petal, and what it means. */
export const gloss = (token: string) => entries[token];

/** Every character and mark there is an entry for. */
export const glossed = Object.keys(entries);

/** A label without what stands in brackets, for where there is little room. */
export const short = (text: string) => text.replace(/\s*\([^)]*\)/g, "").replace(/\s+([,;.])/g, "$1").trim();

/** How far each blossom opens: as far as its label is sure of where it fires (0.65 to 0.96 over her neurons), and always
 * far enough to show the character at its heart. */
export const sure = (layer: number, index: number) => 0.52 + 0.48 * Math.min(1, Math.max(0, (neurons[layer][index].label.fc - 0.62) / 0.32));

/** A label with its straight quotation marks curled. One opens where none is open and no letter stands before it; the rest close, or
 * are apostrophes. */
export function curled(line: string) {
  let open = false;
  return line.replace(/'/g, (_, at: number) => {
    if (!open && !/[\p{Script=Latin}\d.]/u.test(line[at - 1] ?? "")) { open = true; return "‘"; }
    if (!/\p{Script=Latin}/u.test(line[at + 1] ?? "")) open = false;
    return "’";
  });
}
