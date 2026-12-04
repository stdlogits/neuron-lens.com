// What a unit's view shows, chosen from its detail: the reads on each side of it, the tokens its
// lists agree on, its figures, and their wording. The About page draws the same.
import { formatValue, stem } from "@stdlogits/ledger";
import {
  FLAG_AUDIO, FLAG_DETECTOR, FLAG_IMAGE, FLAG_PREDICTS, FLAG_SUPPRESSES, LENSES, percent,
  type ExpertDetail, type HeadDetail, type LensRead, type NeuronDetail, type Pole, type ReadColumn,
} from "../../lib/data";

/** A figure: its name over its value. */
export interface Fact { k: string; v: string; tip?: string; lang?: string }

/** A side's reads (input under Fires on or Attends to, output under Writes), in the order its depth trusts them. */
export const sideReads = (reads: LensRead[], side: "input" | "output") => reads.filter((read) => LENSES[read.col].side === side);

/** The tip on every "From its weights". */
export const WEIGHTS = "Read from its weights, most trusted first";

/** The tip on a unit's Weights basket. */
export const WEIGHTS_BASKET = "Read from its weights alone, with no text run";

/** The tips on a head's "How it attends" and "Copying". */
export const ATTENDING = "How its weights pick where to look";
export const COPYING = "How much it copies, from its weights";

/** The tip on "Beyond what it reads". */
export const ORTH = "What it writes beyond what it reads";

/** Its write against what it reads, from its weights. */
export const weightFacts = (pole: Pole): Fact[] => {
  const [gate, up] = pole.cos;
  return [
    ...(gate === null ? [] : [up === null
      ? { k: "Toward its read", v: signed(gate), tip: "Cosine of its write with its read" }
      : { k: "Toward its gate", v: signed(gate), tip: "Cosine of its write with its gate read" }]),
    ...(up === null ? [] : [{ k: "Toward its up side", v: signed(up), tip: "Cosine of its write with its up read" }]),
  ];
};

/** Its write against what it reads, at its firings. */
export const streamFacts = (pole: Pole): Fact[] => {
  const [parallel, orthogonal] = pole.flow ?? [null, null];
  return [
    ...(parallel === null ? [] : [{ k: parallel >= 0 ? "Amplifies what it reads" : "Suppresses what it reads", v: `×${Math.abs(parallel).toFixed(2)}`, tip: "How much it scales what it reads" }]),
    ...(orthogonal === null ? [] : [{ k: "Adds off it", v: `×${orthogonal.toFixed(2)}`, tip: "How much it writes off that direction" }]),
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
/** An unlabelled model's face cell: a measured or read token list's first few, in place of a label. */
export const tokenCell = (tokens: string[]) => ({ label: tokens.slice(0, 4).map((token) => token.trim() || "⎵").join(" · ") || "—" });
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
  if (flags & FLAG_IMAGE) tags.push({ label: "Images", tip: "Fires reliably on one kind of image" });
  if (flags & FLAG_AUDIO) tags.push({ label: "Sound", tip: "Fires reliably on one kind of sound" });
  if (flags & FLAG_PREDICTS) tags.push({ label: "Predicts", tip: "Fires just before a word it pushes" });
  if (flags & FLAG_SUPPRESSES) tags.push({ label: "Suppresses", tip: "Holds back the word about to come" });
  if (flags & FLAG_DETECTOR) tags.push({ label: "Fires on one token", tip: "Most top firings land on one token" });
  return tags;
}

/** A signed score, two decimals. */
export const signed = (value: number) => `${value >= 0 ? "+" : "−"}${Math.abs(value).toFixed(2)}`;

// ---------- figures

const SLICES = ["Web", "Chinese", "Code", "Chat"];
/** How often it fires, overall and in each slice of the text; `share` says what is counted ("it fires on"). */
export const oftenFacts = (act: { rate: number; slices: number[] }, share: string): Fact[] => [
  { k: "All text", v: percent(act.rate), tip: `Share of tokens ${share}` },
  ...act.slices.map((rate, i) => ({ k: SLICES[i], v: percent(rate), tip: `Share of tokens ${share} in ${SLICES[i].toLowerCase()} text` })),
];

export const neuronStrength = (pole: Pole): Fact[] => [
  { k: "Typical peak", v: formatValue(pole.act.top), tip: "Typical value at its top firings" },
  { k: "Top", v: formatValue(pole.act.max), tip: "The largest value seen" },
  { k: "Past the first token", v: percent(pole.act.pos), tip: "Top firings not on the first token" },
];

export const headStrength = (head: HeadDetail): Fact[] => [
  { k: "Typical output", v: formatValue(head.act.top), tip: "Typical output size at its top firings" },
  { k: "Top", v: formatValue(head.act.max), tip: "The largest output seen" },
];

/** A score as a figure, or nothing where the catalog has none (QK self·R before L1). */
const score = (k: string, value: number | null, tip: string): Fact[] => (value === null ? [] : [{ k, v: signed(value), tip }]);

export const headAttending = (head: HeadDetail, groupSize: number): Fact[] => [
  ...score("Seeks its own token", head.copy.selfS, "QK self·S: how much a token held at the query favours an earlier copy of itself, the median over tokens"),
  ...score("Seeks what it's about to say", head.copy.selfR, "QK self·R: how much a query about to say a token favours an earlier copy of it, the median over tokens"),
  ...score("Looks where its weights say", head.copy.qkCtx, "How well its attention read (QK·S) ranks tokens by the attention they get in real text"),
  ...score("Attends to what it copies", head.copy.qkOv, "How well its attention read (QK·S) ranks tokens as its copy read (OV·R) does"),
  { k: "Key-value head", v: String(head.kv), tip: groupSize > 1 ? `Shared with ${groupSize - 1} other ${groupSize - 1 === 1 ? "head" : "heads"}` : "Its own" },
  ...(groupSize > 1 ? [{ k: "Shared by", v: `${groupSize} heads`, tip: "Heads reading the same keys and values" }] : []),
];

/** Copying scores of an OV map: a head's, or an expert's mean map read as one. */
export const headCopying = (head: { copy: { ovR: number | null; ovS: number | null } }): Fact[] => [
  ...score("Copies what it reads", head.copy.ovR, "OV·R's copying score, from −1 (it suppresses what it reads) to +1 (it copies it): the sum of its map's eigenvalues over the sum of their sizes"),
  ...score("Copies its footprint", head.copy.ovS, "The same for OV·S, read through the input embedding"),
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
