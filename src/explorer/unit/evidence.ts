// What a unit's view shows, chosen from its detail: the reads on each side of it, the tokens its
// lists agree on, its figures, and their wording. The About page draws the same.
import { formatValue, stem } from "@stdlogits/logprob";
import {
  FLAG_AUDIO, FLAG_DETECTOR, FLAG_IMAGE, FLAG_PREDICTS, FLAG_SUPPRESSES, LENSES, percent,
  type ExpertDetail, type HeadDetail, type LensRead, type NeuronDetail, type Pole, type ReadColumn,
} from "../../lib/data";

/** A figure: its name over its value. */
export interface Fact { k: string; v: string; tip?: string; lang?: string }

/** A side's reads (input under Fires on or Attends to, output under Writes), in the order its depth trusts them. */
export const sideReads = (reads: LensRead[], side: "input" | "output") => reads.filter((read) => LENSES[read.col].side === side);

/** The tip on every "From its weights". */
export const WEIGHTS = "Most trusted first";

/** The tip on a unit's Weights basket. */
export const WEIGHTS_BASKET = "From the weights alone";

/** The tips on a head's "How it attends" and "Copying". */
export const ATTENDING = "From its weights";
export const COPYING = "From its weights";

/** The tip on "Beyond what it reads". */
export const ORTH = "Its write, less its read";

/** Its write against what it reads, from its weights. */
export const weightFacts = (pole: Pole): Fact[] => {
  const [gate, up] = pole.cos;
  return [
    ...(gate === null ? [] : [up === null
      ? { k: "Toward its read", v: signed(gate), tip: "Cosine with its read" }
      : { k: "Toward its gate", v: signed(gate), tip: "Cosine with its gate read" }]),
    ...(up === null ? [] : [{ k: "Toward its up side", v: signed(up), tip: "Cosine with its up read" }]),
  ];
};

/** Its write against what it reads, at its firings. */
export const streamFacts = (pole: Pole): Fact[] => {
  const [parallel, orthogonal] = pole.flow ?? [null, null];
  return [
    ...(parallel === null ? [] : [{ k: parallel >= 0 ? "Amplifies what it reads" : "Suppresses what it reads", v: `×${Math.abs(parallel).toFixed(2)}`, tip: "Scale along its read" }]),
    ...(orthogonal === null ? [] : [{ k: "Adds off it", v: `×${orthogonal.toFixed(2)}`, tip: "Scale off its read" }]),
  ];
};

/** A read's family: the read and its distinctive (z) version share one. */
export const family = (col: ReadColumn) => col.replace(/_z$/, "");

/** Stems named by two or more lists: those tokens get flag 1 (two reads agree). */
export function agreement(lists: string[][]): Set<string> {
  const seen = new Map<string, number>();
  for (const list of lists) for (const key of new Set(list.map(stem))) seen.set(key, (seen.get(key) ?? 0) + 1);
  return new Set([...seen].filter(([key, n]) => n > 1 && key !== "").map(([key]) => key));
}

/** The stems two of a head's lists name: two read families, or a read and what it does in real text. */
export function headAgreement(head: HeadDetail): Set<string> {
  const families = new Map<string, string[]>();
  for (const read of head.reads) if (read.trust !== "weak") families.set(family(read.col), [...(families.get(family(read.col)) ?? []), ...read.tokens.map(([token]) => token)]);
  const measured = [[...head.drivers, ...head.peaks], [...head.keys, ...head.sources], head.outRz].map((list) => list.map(([token]) => token));
  return agreement([...families.values(), ...measured]);
}

/** The stems two of an expert's lists name: two read families, or a read and what it does in real text. */
export function expertAgreement(expert: ExpertDetail): Set<string> {
  const families = new Map<string, string[]>();
  for (const read of expert.reads) if (read.trust !== "weak") families.set(family(read.col), [...(families.get(family(read.col)) ?? []), ...read.tokens.map(([token]) => token)]);
  const measured = [[...(expert.drivers ?? []), ...expert.peaks], expert.routes ?? []].map((list) => list.map(([token]) => token));
  return agreement([...families.values(), ...measured]);
}

/** "94th" */
const ordinal = new Intl.PluralRules("en", { type: "ordinal" });
const SUFFIX: Record<string, string> = { one: "st", two: "nd", few: "rd", other: "th" };
/** An unlabelled model's face cell: a measured or read token list's first few, in place of a label. A list read before
 * its vocabulary (every token blank: an `early` detail, lib/data.ts) leaves the cell empty until it is in. */
export const tokenCell = (tokens: string[]) => ({
  label: tokens.length && tokens.every((token) => token === "") ? "\u00a0" : tokens.slice(0, 4).map((token) => token.trim() || "⎵").join(" · ") || "—",
});
/** The primary read among a unit's reads whose column starts so (a pole's write, a head's OV map). */
export const primaryTokens = (reads: LensRead[], prefix: string) =>
  (reads.find((read) => read.col.startsWith(prefix) && read.trust === "primary") ?? reads.find((read) => read.col.startsWith(prefix)))?.tokens.map(([token]) => token) ?? [];

export const nth = (n: number) => `${n}${SUFFIX[ordinal.select(n)] ?? "th"}`;

/** The flags the tags read, from a neuron's own detail, as the builder sets them in its index row. */
export function flagsOf(detail: NeuronDetail): number {
  let flags = 0;
  for (const pole of detail.poles) {
    if (pole.detector) flags |= FLAG_DETECTOR;
    if (pole.shape?.kind === "predicts") flags |= FLAG_PREDICTS;
    if (pole.shape?.kind === "suppresses") flags |= FLAG_SUPPRESSES;
    if (pole.media?.image?.reliable) flags |= FLAG_IMAGE;
    if (pole.media?.audio?.reliable) flags |= FLAG_AUDIO;
  }
  return flags;
}

/** The tags beside a neuron's band, from its index flags (known before its detail loads). */
export function neuronTags(flags: number): { label: string; tip: string }[] {
  const tags: { label: string; tip: string }[] = [];
  if (flags & FLAG_IMAGE) tags.push({ label: "Images", tip: "One kind of image" });
  if (flags & FLAG_AUDIO) tags.push({ label: "Sound", tip: "One kind of sound" });
  if (flags & FLAG_PREDICTS) tags.push({ label: "Predicts", tip: "Fires before the word it pushes" });
  if (flags & FLAG_SUPPRESSES) tags.push({ label: "Suppresses", tip: "Holds back the word about to come" });
  return tags;
}

/** A signed score, two decimals. */
export const signed = (value: number) => `${value >= 0 ? "+" : "−"}${Math.abs(value).toFixed(2)}`;

// ---------- figures

const SLICES = ["Web", "Chinese", "Code", "Chat"];
/** How often it fires, overall and in each slice of the text. */
export const oftenFacts = (act: { rate: number; slices: number[] }): Fact[] => [
  { k: "All text", v: percent(act.rate), tip: "Share of tokens" },
  ...act.slices.map((rate, i) => ({ k: SLICES[i], v: percent(rate), tip: `Share of ${SLICES[i].toLowerCase()} tokens` })),
];

export const neuronStrength = (pole: Pole): Fact[] => [
  { k: "Typical peak", v: formatValue(pole.act.top), tip: "At its top firings" },
  { k: "Top", v: formatValue(pole.act.max), tip: "Largest seen" },
  { k: "Past the first token", v: percent(pole.act.pos), tip: "Top firings not on the first token" },
];

export const headStrength = (head: HeadDetail): Fact[] => [
  { k: "Typical output", v: formatValue(head.act.top), tip: "At its top firings" },
  { k: "Top", v: formatValue(head.act.max), tip: "Largest seen" },
];

/** A score as a figure, or nothing where the catalog has none (QK self·R before L1). */
const score = (k: string, value: number | null, tip: string): Fact[] => (value === null ? [] : [{ k, v: signed(value), tip }]);

/** A Gated DeltaNet layer's head (a V head) has a decay and a write strength among its reads. */
const deltaNet = (head: HeadDetail) => head.reads.some((r) => r.col.startsWith("beta_") || r.col.startsWith("decay_"));

export const headAttending = (head: HeadDetail, groupSize: number): Fact[] => [
  ...score("Seeks its own token", head.copy.selfS, "QK self·S, median"),
  ...score("Seeks what it's about to say", head.copy.selfR, "QK self·R, median"),
  ...score("Looks where its weights say", head.copy.qkCtx, "QK·S against real attention"),
  ...score("Attends to what it copies", head.copy.qkOv, "QK·S against OV·R"),
  // What it shares: a V head its QK head (queries and keys), a Q head its KV head (keys and values).
  { k: deltaNet(head) ? "QK head" : "KV head", v: String(head.kv), tip: groupSize > 1 ? `Shared with ${groupSize - 1} other ${groupSize - 1 === 1 ? "head" : "heads"}` : "Its own" },
  ...(groupSize > 1 ? [{ k: "Shared by", v: `${groupSize} heads`, tip: deltaNet(head) ? "Same queries and keys" : "Same keys and values" }] : []),
];

/** Copying scores of an OV map: a head's, or an expert's mean map read as one. */
export const headCopying = (head: { copy: { ovR: number | null; ovS: number | null } }): Fact[] => [
  ...score("Copies what it reads", head.copy.ovR, "OV·R copying, −1 to +1"),
  ...score("Copies its footprint", head.copy.ovS, "OV·S copying"),
];

/** A read's name in a tip: its lens's short name and meaning. */
export const readTip = (read: LensRead) => `${LENSES[read.col].short}. ${LENSES[read.col].describe}`;

/** One read of each family: the normal one, or the distinctive one (scored against the layer) when
 * asked. A normal read that is nothing but tokens every unit shares gives way to its distinctive one. */
export function oneOfEach(reads: LensRead[], distinctive: boolean): LensRead[] {
  const families = new Map<string, LensRead[]>();
  for (const read of reads) families.set(family(read.col), [...(families.get(family(read.col)) ?? []), read]);
  return [...families.values()].map((members) => {
    const normal = members.find((read) => !read.col.endsWith("_z"));
    const distinct = members.find((read) => read.col.endsWith("_z"));
    return (distinctive ? distinct ?? normal : normal?.tokens.length ? normal : distinct ?? normal)!;
  });
}
