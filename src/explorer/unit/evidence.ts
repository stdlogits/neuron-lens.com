// What a unit's view shows, chosen from its detail: its faces, the reads on each side of it, the tokens its lists agree
// on, its figures, and their wording. The About page draws the same.
import { formatValue, stem } from "@stdlogits/logprob";
import {
  FLAG_AUDIO, FLAG_DETECTOR, FLAG_IMAGE, FLAG_PREDICTS, FLAG_SUPPRESSES, percent,
  type Detail, type HeadFacts, type LensRead, type Pole, type Side,
} from "../../lib/data";
import { SITE, type Facet, type Site } from "../../lib/units";

/** A figure: its name over its value. */
export interface Fact { k: string; v: string; tip?: string; lang?: string }

/** A read's family: the read and its distinctive (z) version share one. */
export const family = (col: string) => col.replace(/_z$/, "");
/** The reads of these families, by how their columns start, in the order asked. */
export const readsFrom = (reads: LensRead[] | undefined, ...starts: string[]) => starts.flatMap((start) => (reads ?? []).filter((read) => read.col.startsWith(start)));

/** The tip on every "From its weights". */
export const WEIGHTS = "Most trusted first";
/** The tip on a unit's Weights basket. */
export const WEIGHTS_BASKET = "From the weights alone";
/** The tips on a head's "How it attends" and "Copying". */
export const ATTENDING = "From its weights";
export const COPYING = "From its weights";
/** The tip on "Beyond what it reads". */
export const ORTH = "Its write, less its read";

// ---------- the faces

export interface FaceCell { label: string; confidence?: number; lent?: boolean }
export interface FaceRow { sign: string; name: string; cells: FaceCell[]; tip?: string }

/** A face with no label: a measured or read token list's first few, in its place. A list read before its vocabulary
 * (every token blank: an `early` detail, lib/data.ts) leaves the cell empty until it is in. */
export const tokenCell = (tokens: string[]): FaceCell => ({
  label: tokens.length && tokens.every((token) => token === "") ? "\u00a0" : tokens.slice(0, 4).map((token) => token.trim() || "⎵").join(" · ") || "—",
  lent: false,
});
/** The primary read among a unit's reads whose column starts so (a pole's write, a head's OV map). */
export const primaryTokens = (reads: LensRead[] | undefined, prefix: string) =>
  (reads?.find((read) => read.col.startsWith(prefix) && read.trust === "primary") ?? reads?.find((read) => read.col.startsWith(prefix)))?.tokens.map(([token]) => token) ?? [];

const texts = (list: [string, ...unknown[]][] | undefined) => (list ?? []).map(([token]) => token);
/** What a facet reads as before it has a label. */
function standIn(site: Site, facet: Facet, pole: Pole, detail: Detail): string[] {
  if (facet === "fires") return texts(pole.peaks);
  if (facet === "routed") return primaryTokens(pole.reads, "router_");
  if (facet === "attends") {
    if (site === "head") return texts(detail.head?.keys);
    // A key that reads a step or two back holds the token there; else it holds the one it fires on.
    if (site === "qk") return texts(pole.key?.holds?.length ? pole.key.holds : pole.key?.peaks);
    return pole.elsewhere?.tokens.length ? texts(pole.elsewhere.tokens) : primaryTokens(pole.reads, "value_");
  }
  // A K, Q or QK neuron writes through what its matches bring, which the stream holds; a head or an expert through its map.
  return site === "head" || site === "expert" ? primaryTokens(pole.reads, "ov_") : primaryTokens(site === "mlp" || site === "ov" ? pole.reads : pole.stream, "write_");
}
export const hasLabels = (pole: Pole) => Object.values(pole.labels).some((label) => !!label?.[0]);
const SIGNS: Record<Site, string> = { mlp: "activation", ov: "output", qk: "", k: "key", q: "query", head: "", expert: "" };
/** The faces table's rows: a row a sign, a cell a facet, its label or the tokens that stand in for one. */
export function facesOf(detail: Detail): FaceRow[] {
  const { site, poles } = detail, signs = poles.length > 1;
  return poles.map((pole) => ({
    sign: !signs ? "" : pole.pole > 0 ? "+" : "−",
    name: !signs ? (hasLabels(pole) ? "Labels" : "Reads") : pole.pole > 0 ? "Positive side" : "Negative side",
    // A QK neuron's − pole reads the slot negated, which mostly holds what its + key wrote (§34: two-thirds to five-sixths of
    // a − read's writers by share are + keys): said as evidence across the layer, not a claim about this one.
    tip: !signs ? undefined : site === "qk" ? (pole.pole > 0 ? "Its key and query as they are" : "Both negated: it reads its slot negated, mostly what the + key wrote")
      : `${pole.pole > 0 ? "Positive" : "Negative"} ${SIGNS[site]}`,
    cells: SITE[site].faces.map(([facet]) => {
      const label = pole.labels[facet];
      return label?.[0] ? { label: label[0], confidence: label[1] } : tokenCell(standIn(site, facet, pole, detail));
    }),
  }));
}

// ---------- what two lists agree on

/** Stems named by two or more lists: those tokens get flag 1 (two reads agree). */
export function agreement(lists: string[][]): Set<string> {
  const seen = new Map<string, number>();
  for (const list of lists) for (const key of new Set(list.map(stem))) seen.set(key, (seen.get(key) ?? 0) + 1);
  return new Set([...seen].filter(([key, n]) => n > 1 && key !== "").map(([key]) => key));
}
/** The stems two of a unit's lists name: two trusted read families, or a read and what it does in real text (`more`, the
 * lists only its kind has: a head's keys, an expert's routes). An MLP neuron's write less its read is left out, being its
 * write again. */
export function agreeing(side: Side, ...more: [string, ...unknown[]][][]): Set<string> {
  const families = new Map<string, string[]>();
  for (const read of side.reads) {
    if (read.trust === "weak" || read.col.startsWith("write_orth_")) continue;
    families.set(family(read.col), [...(families.get(family(read.col)) ?? []), ...texts(read.tokens)]);
  }
  return agreement([...families.values(), [...texts(side.drivers), ...texts(side.peaks)], texts(side.holds), ...more.map(texts), texts(side.elsewhere?.tokens)]);
}
export const headAgreement = (detail: Detail) => agreeing({ ...detail.poles[0], elsewhere: undefined }, [...detail.head!.keys, ...detail.poles[0].elsewhere?.tokens ?? []]);

// ---------- the stream

interface Held { from?: "key"; families: string[]; title: string; tip: string }
/** What the stream holds where a unit fires, averaged over its top firings, by column: what reaches it, then what its
 * layer writes and what leaves the layer. Each list reads the residual itself, so none of it reached the labeller. What
 * the model says next sits with the firings, beside what did come next (RealText), but for a head and an expert. */
export const STREAM: Record<Site, { title: string; groups: Held[] }[]> = {
  mlp: [
    { title: "What reaches it", groups: [{ families: ["before_"], title: "Where it fires", tip: "The stream entering its MLP" }] },
    { title: "What leaves it", groups: [{ families: ["mlp_"], title: "Where it fires", tip: "Its layer's output" }] },
  ],
  ov: [
    { title: "What reaches it", groups: [{ families: ["before_"], title: "Where it fires", tip: "The stream entering its attention layer" }] },
    { title: "What leaves it", groups: [{ families: ["attn_"], title: "Where it fires", tip: "Its layer's output" }] },
  ],
  k: [
    { title: "Fires on", groups: [{ families: ["before_"], title: "Where it is found", tip: "The stream entering its layer" }] },
    { title: "Writes", groups: [{ families: ["write_"], title: "What its matches write", tip: "What its layer's OV neurons write of it, where it is found from" }] },
  ],
  q: [
    { title: "Fires on", groups: [{ families: ["before_"], title: "Where it looks from", tip: "The stream entering its layer" }] },
    { title: "Writes", groups: [{ families: ["write_"], title: "What its matches write", tip: "What its layer's OV neurons write of what it finds" }] },
  ],
  qk: [
    { title: "Fires on", groups: [
      { families: ["before_"], title: "Where it reads", tip: "The stream entering its layer, over its query's top firings" },
      { families: ["src_"], title: "Where it was written", tip: "The stream at each read's top writer" },
    ] },
    { title: "Attends to", groups: [
      { from: "key", families: ["before_"], title: "Where it writes", tip: "The stream entering its layer, over its key's top firings" },
      { from: "key", families: ["write_", "attn_"], title: "What its writes become", tip: "What later reads of its slot write, and its whole layer's write" },
    ] },
    { title: "Writes", groups: [{ families: ["write_", "attn_"], title: "What reading it writes", tip: "Its reads' part of its layer's output, and its whole layer's write" }] },
  ],
  head: [
    { title: "Where it fires", groups: [
      { families: ["before_"], title: "Entering attention", tip: "The stream entering attention at the query position" },
      { families: ["pred"], title: "Next token", tip: "The model's mean prediction where it fires" },
    ] },
    { title: "Where it looks", groups: [{ families: ["src_"], title: "At the attended token", tip: "The stream entering attention at the attended position" }] },
    { title: "What leaves it", groups: [{ families: ["attn_"], title: "Its whole attention layer", tip: "The whole attention layer's output where this head fires" }] },
  ],
  expert: [
    { title: "Where it fires", groups: [
      { families: ["before_"], title: "Entering its MLP", tip: "The stream entering its MLP where it fires" },
      { families: ["pred"], title: "Next token", tip: "The model's mean prediction where it fires" },
    ] },
    { title: "What leaves it", groups: [
      { families: ["write_"], title: "This expert writes", tip: "Its own output where it fires" },
      { families: ["mlp_"], title: "Its whole MLP", tip: "The whole MLP's output where it fires, every expert chosen there" },
    ] },
  ],
};

// ---------- its firings

/** The other position a unit's top firings turn on, in the words of its kind: what its contexts mark, what the captions
 * under them count, and the tokens found there. */
export const TURNS: Partial<Record<Site, { hit: [string, string]; src: [string, string]; at: string; title: string; tip: string; common: string }>> = {
  ov: { hit: ["fired here", "It fired"], src: ["looked at", "Its value's source"], at: "How far back most of its value came from, and that position's share of it", title: "Looked at", tip: "Its value's source", common: "of its top firings look at one token" },
  head: { hit: ["fired here", "Its output peaked"], src: ["looked at", "Looked at most"], at: "How far back it looked most", title: "Looked at", tip: "At its top firings", common: "of its top firings look at one token" },
  q: { hit: ["looks from here", "Its query fired"], src: ["finds this", "The position it attended to most"], at: "Its top match: how far back, and its share of the attention", title: "Finds", tip: "What its top firings attended to", common: "of its top firings find one token" },
  k: { hit: ["found here", "Its key fired"], src: ["looked for from there", "The position that attended to it most"], at: "Its top match: how far ahead, its share of that position's attention, and the head that looked", title: "Found from", tip: "Where its top firings were attended to from", common: "of its top firings are found from one token" },
  qk: { hit: ["read here", "Its query read the slot"], src: ["written there", "The position that wrote most of what it read"], at: "Its top writer: how far back, and its exact share of the read. Shares are signed, so where other writers pull against it one passes 100%", title: "Written by", tip: "What its top firings read was written at", common: "of its top firings read what one token wrote" },
};

// ---------- figures

/** Its write against what it reads, from its weights. */
export const weightFacts = ({ cos }: Pole): Fact[] => {
  const { gate = null, up = null } = cos ?? {};
  return [
    ...(gate === null ? [] : [up === null
      ? { k: "Toward its read", v: signed(gate), tip: "Cosine with its read" }
      : { k: "Toward its gate", v: signed(gate), tip: "Cosine with its gate read" }]),
    ...(up === null ? [] : [{ k: "Toward its up side", v: signed(up), tip: "Cosine with its up read" }]),
  ];
};
/** An OV neuron's write against its value and its gate. */
export const carryFacts = ({ cos, gateShared }: Pole): Fact[] => [
  ...(cos?.value == null ? [] : [{ k: "Toward its value", v: signed(cos.value), tip: "Cosine with its value read" }]),
  ...(cos?.gate == null ? [] : [{ k: "Toward its gate", v: signed(cos.gate), tip: "Cosine with its gate read" }]),
  ...(gateShared == null ? [] : [{ k: "Gate its head's", v: percent(gateShared), tip: "Shared with its head's channels" }]),
];
/** A fitted neuron's direction. */
export const directionFacts = ({ fit }: Detail, pole: Pole): Fact[] => !fit ? [] : [
  ...(fit.stability === null ? [] : [{ k: "Stability", v: percent(fit.stability), tip: "How well a fit to only half of the text finds it again" }]),
  ...(fit.kurtosis === null ? [] : [{ k: "Heavy tails", v: formatValue(fit.kurtosis), tip: "Excess kurtosis: a higher one fires rarely and hard" }]),
  ...(pole.beta == null ? [] : [{ k: "Pull whatever is asked", v: signed(pole.beta), tip: "How much the average query favours it" }]),
  ...(fit.rotary === undefined ? [] : [{ k: "With position", v: fit.rotary ? "Turns" : "Fixed", tip: "Whether rotary position turns it" }]),
];
/** Its write against what it reads, at its firings. */
export const streamFacts = (pole: Pole): Fact[] => {
  const [parallel, orthogonal] = pole.flow ?? [null, null];
  return [
    ...(parallel === null ? [] : [{ k: parallel >= 0 ? "Amplifies what it reads" : "Suppresses what it reads", v: `×${Math.abs(parallel).toFixed(2)}`, tip: "Scale along its read" }]),
    ...(orthogonal === null ? [] : [{ k: "Adds off it", v: `×${orthogonal.toFixed(2)}`, tip: "Scale off its read" }]),
  ];
};

/** "94th" */
const ordinal = new Intl.PluralRules("en", { type: "ordinal" });
const SUFFIX: Record<string, string> = { one: "st", two: "nd", few: "rd", other: "th" };
export const nth = (n: number) => `${n}${SUFFIX[ordinal.select(n)] ?? "th"}`;

/** The flags the tags read, from a neuron's own detail, as the builder sets them in its row. */
export function flagsOf(detail: Detail): number {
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

const SLICES = ["Web", "Chinese", "Code", "Chat"];
/** How often it fires, overall and in each slice of the text. */
export const oftenFacts = (act: { rate: number; slices: number[] }): Fact[] => [
  { k: "All text", v: percent(act.rate), tip: "Share of tokens" },
  ...act.slices.map((rate, i) => ({ k: SLICES[i], v: percent(rate), tip: `Share of ${SLICES[i].toLowerCase()} tokens` })),
];
/** How hard it fires: a neuron's activation, a head's or an expert's output, a key's or a query's size. */
export const HARD: Record<Site, string> = { mlp: "Activation size", ov: "Output size", qk: "Its read", k: "Key size", q: "Query size", head: "Output size", expert: "Output size and routing weight" };
export const strengthFacts = ({ act, elsewhere }: Side): Fact[] => [
  { k: "Typical peak", v: formatValue(act.top), tip: "At its top firings" },
  { k: "Top", v: formatValue(act.max), tip: "Largest seen" },
  ...(act.pos === undefined ? [] : [{ k: "Past the first token", v: percent(act.pos), tip: "Top firings not on the first token" }]),
  ...(elsewhere?.self == null ? [] : [{ k: "On itself", v: percent(elsewhere.self), tip: "Attention that stayed at its own position" }]),
];

/** A score as a figure, or nothing where the catalog has none (QK self·R before L1). */
const score = (k: string, value: number | null, tip: string): Fact[] => (value === null ? [] : [{ k, v: signed(value), tip }]);
/** How a head attends, and what it shares: a V head its QK head (queries and keys), a Q head its KV head (keys and values). */
export const headAttending = ({ copy, kv }: HeadFacts, shared: { block: "qk" | "kv"; ratio: number } | null): Fact[] => [
  ...score("Seeks its own token", copy.selfS, "QK self·S, median"),
  ...score("Seeks what it's about to say", copy.selfR, "QK self·R, median"),
  ...score("Looks where its weights say", copy.qkCtx, "QK·S against real attention"),
  ...score("Attends to what it copies", copy.qkOv, "QK·S against OV·R"),
  ...(!shared ? [] : [{ k: `${shared.block.toUpperCase()} head`, v: String(kv), tip: shared.ratio > 1 ? `Shared with ${shared.ratio - 1} other ${shared.ratio === 2 ? "head" : "heads"}` : "Its own" }]),
  ...(!shared || shared.ratio < 2 ? [] : [{ k: "Shared by", v: `${shared.ratio} heads`, tip: shared.block === "qk" ? "Same queries and keys" : "Same keys and values" }]),
];
/** Copying scores of an OV map: a head's, or an expert's mean map read as one. */
export const headCopying = ({ copy }: { copy: { ovR: number | null; ovS: number | null } }): Fact[] => [
  ...score("Copies what it reads", copy.ovR, "OV·R copying, −1 to +1"),
  ...score("Copies its footprint", copy.ovS, "OV·S copying"),
];

// ---------- reads

/** A read's name in a tip: its lens's short name and meaning. */
export const readTip = ({ lens }: LensRead) => `${lens.short}. ${lens.describe}`;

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
