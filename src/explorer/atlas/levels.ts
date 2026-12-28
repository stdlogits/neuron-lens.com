// How the atlas shades and places its units. A unit's opacity is how sure the labeller was of it, on one
// scale for every model and mode, so a neuron keeps its shade from Most legible to All and a model the labeller
// was less sure of draws fainter. The score is the one the builder ranks units by (its labels' confidences,
// the surest first), read as the confidence all of a unit's labels would have to share to reach it, and
// stretched over the range that runs in for its kind. The most legible neurons were picked for confidence, so they
// draw near full. No test of a read enters a score. A kind not labelled yet draws by how far its top firings agree on a
// token (and, for a synthetic one, how surely its direction is found again), up to half strength: its clearest units show, none as
// strongly as one with words. All mode draws every neuron of a layer as a cell of its column, in neuron order.
import type { Scores } from "../../lib/data";
import type { ModelInfo } from "../../lib/models";
import { polesOf, type Site } from "../../lib/units";

/** The faintest a unit draws: one with no confidence, or one a search leaves out. */
export const FAINT = 0.1;
/** A field's height in bars: as many as a layer's most legible neurons (the builder's LEGIBLE), so the bars that stand
 * in for the field while it loads stand as tall. */
export const ALL_ROWS = 48;

/** The labels each kind's score counts: a K and a Q neuron have two, what they fire on and what they match. */
const LABELS: Record<Site, number> = { mlp: 2, ov: 3, qk: 3, k: 2, q: 2, head: 3, expert: 3 };
/** A score with every label sure: a sign counts its surest label and a third of each other, and a unit with two its
 *  surer sign and a quarter of the other (`Labels` and `unit_score` in the builder). */
const sure = (model: ModelInfo, site: Site) => (1 + (LABELS[site] - 1) / 3) * (polesOf(model, site) === 2 ? 1.25 : 1);
/** The shared confidence each kind draws over, faint to full (the labeller is less sure of what turns on a match). */
const RANGE: Record<Site, [number, number]> = {
  mlp: [0.2, 0.85], ov: [0.2, 0.85], qk: [0.15, 0.65], k: [0.15, 0.65], q: [0.15, 0.65], head: [0.15, 0.65], expert: [0.15, 0.65],
};

/** The most an unlabelled unit draws. */
const UNNAMED = 0.5;

/** How strongly a unit with this score draws: 0 (faint) to 1 (full). */
export function strength(model: ModelInfo, site: Site, score: number, labelled: boolean): number {
  if (!labelled) return UNNAMED * Math.min(1, Math.max(0, score / (polesOf(model, site) === 2 ? 1.25 : 1)));
  const [lo, hi] = RANGE[site];
  return Math.min(1, Math.max(0, (score / sure(model, site) - lo) / (hi - lo)));
}

/** Each score byte's strength. The builder writes a unit's score as 255 · (score / top)^0.8 (`scores.json`), top being
 *  the model's highest. */
export function byteStrengths(model: ModelInfo, site: Site, { top, by }: Pick<Scores, "top" | "by">): Float32Array {
  const out = new Float32Array(256);
  for (let b = 1; b < 256; b += 1) out[b] = strength(model, site, top * (b / 255) ** 1.25, by === "labels");
  return out;
}

/** A layer of n neurons laid out in a box w × h: g cells a row, r rows, each cw × ch. */
export interface Field { g: number; r: number; cw: number; ch: number }
export function field(n: number, w: number, h: number): Field {
  const side = Math.sqrt((w * h) / Math.max(1, n));
  const g = Math.max(1, Math.floor(w / side));
  const r = Math.ceil(n / g);
  return { g, r, cw: w / g, ch: h / r };
}

/** One kind's cells in a layer's column: how many, and how far down the plot they start, in px. */
export interface Band { site: Site; n: number; y: number }
/** The fields of a tab's All, each layer's kinds stacked in one column with every cell of one size across the atlas:
 *  the last kind (attention's OV neurons, what it carries) hangs from one line in every layer, and what comes before it
 *  (what it matches by: K over Q neurons, or a DeltaNet layer's QK neurons) stands on that line, so layers with more or
 *  fewer of either still line up along it. */
export interface Stack { g: number; cw: number; ch: number; layers: Band[][] }
const BAND_GAP = 4;
export function stack(layers: { site: Site; n: number }[][], w: number, h: number): Stack {
  const above = layers.map((kinds) => kinds.slice(0, -1)), last = layers.map((kinds) => kinds[kinds.length - 1]);
  const most = (counts: number[]) => Math.max(0, ...counts);
  const gaps = most(above.map((kinds) => kinds.length)) * BAND_GAP;
  const { g, cw } = field(most(above.map((kinds) => kinds.reduce((sum, { n }) => sum + n, 0))) + most(last.map((kind) => kind?.n ?? 0)), w, h - gaps);
  const rows = (n: number) => Math.ceil(n / g);
  const ch = (h - gaps) / Math.max(1, most(above.map((kinds) => kinds.reduce((sum, { n }) => sum + rows(n), 0))) + rows(most(last.map((kind) => kind?.n ?? 0))));
  const line = h - rows(most(last.map((kind) => kind?.n ?? 0))) * ch;
  return {
    g, cw, ch,
    layers: layers.map((kinds) => {
      const out: Band[] = kinds.length ? [{ ...kinds[kinds.length - 1], y: line }] : [];
      let y = line;
      for (const kind of kinds.slice(0, -1).reverse()) out.unshift({ ...kind, y: (y -= BAND_GAP + rows(kind.n) * ch) });
      return out;
    }),
  };
}
