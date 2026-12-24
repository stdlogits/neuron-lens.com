// The whole of Daughter in one picture: every neuron it has, as a flower, and every link measured between two of them, as a
// vine. It is small enough for that (1,667 neurons). thicket.ts lays them out as one long circuit; here (plait) they are a
// garland, with the vines across its middle. The garland is read as the model runs, clockwise from the foot: layer 0 up the left side and layer 1 down the right, and in each layer its two heads (their
// K neurons, Q neurons and OV neurons) and then its MLP neurons.
import { SIDES, beds, type Side, type Tie, type View } from "./beds.svelte";
import { keyOf, unitOf, type Unit } from "./circuit";
import { neurons } from "./neurons";
import { clamp, seeded } from "./tree";

export interface Bloom { unit: Unit; view: View; /** Its place in its own bed. */ f: number; layer: number; head: number; kind: number; token: string; open: number; /** What all its vines carry, in and out. */ load: number }
/** A link: `a` drives `b` by `value`, a share of its firing. `step` is when in the model's run it is. From a Q or K neuron
 * there is another measure too: `steers`, how much of all that it steers is in `b`. A link known by that alone (`own`) is
 * drawn by it. */
export interface Vine { a: number; b: number; value: number; step: 0 | 1 | 2 | 3; steers?: number; own?: boolean }
export interface Whole { blooms: Bloom[]; vines: Vine[]; at: Map<string, number>; /** The vines that end at each. */ ends: number[][] }

let whole: Whole | null = null;
export async function gather(): Promise<Whole> {
  await beds.load("ov");
  if (whole) return whole;
  const blooms: Bloom[] = [], at = new Map<string, number>();
  const put = (view: View, layer: number, head: number) => {
    const own = beds.have[view]!.ones.flatMap((one, f) => (one.layer === layer && (head < 0 || one.head === head) ? [{ one, f }] : []));
    // Every other stretch runs through the kinds the other way, so that a colour meets itself where two of them join.
    const back = stretches++ % 2 ? -1 : 1;
    own.sort((p, q) => back * (p.one.kind - q.one.kind) || p.one.index - q.one.index);
    for (const { one, f } of own) { const unit = unitOf(view, layer, one.index); at.set(keyOf(unit), blooms.length); blooms.push({ unit, view, f, layer, head, kind: one.kind, token: one.token, open: one.open, load: 0 }); }
  };
  let stretches = 0;
  for (const layer of [0, 1]) { for (const head of [0, 1]) for (const view of ["k", "q", "ov"] as const) put(view, layer, head); put("mlp", layer, -1); }

  const found = new Map<string, Vine>();
  const tie = (from: string, to: string, value: number, step: Vine["step"]) => {
    const a = at.get(from), b = at.get(to), key = `${a}>${b}`;
    if (a === undefined || b === undefined) return;
    const had = found.get(key);
    if (!had || Math.abs(value) > Math.abs(had.value)) found.set(key, { a, b, value, step });
  };
  neurons[1].forEach((one, n) => {
    for (const [index, value] of one.from ?? []) tie(`neuron0.${index}`, `neuron1.${n}`, value, 3);
    for (const [layer, index, value] of one.ovs ?? []) tie(`ov${layer}.${index}`, `neuron1.${n}`, value, 3);
  });
  const all = beds.attention!, each = (links: Tie[] | undefined, go: (key: string, value: number) => void, kind: "neuron" | Side) => { for (const [layer, index, value] of links ?? []) go(`${kind}${layer}.${index}`, value); };
  for (const side of SIDES) all[side].forEach((units, layer) => { for (const { n, links } of units) {
    const me = `${side}${layer}.${n}`;
    each(links.mlp, (from, value) => tie(from, me, value, 1), "neuron");
    each(links.ov, (from, value) => tie(from, me, value, 1), "ov");
    if (side === "ov") for (const kind of ["q", "k"] as const) each(links[kind], (from, value) => tie(from, me, value, layer ? 2 : 0), kind);
  } });
  // And what a Q or K neuron steers, from its own side.
  for (const side of ["q", "k"] as const) all[side].forEach((units, layer) => { for (const { n, links } of units) each(links.feeds, (to, steers) => {
    const a = at.get(`${side}${layer}.${n}`)!, b = at.get(to);
    if (b === undefined) return;
    const key = `${a}>${b}`, had = found.get(key);
    if (!had) found.set(key, { a, b, value: steers, step: layer ? 2 : 0, steers, own: true });
    else if (Math.abs(steers) > Math.abs(had.steers ?? 0)) { had.steers = steers; if (had.own) had.value = steers; }
  }, "ov"); });

  // (The faint first, so that the strong lie over them.)
  const vines = [...found.values()].sort((p, q) => Math.abs(p.value) - Math.abs(q.value)), ends = blooms.map((): number[] => []);
  vines.forEach(({ a, b, value }, i) => { ends[a].push(i); ends[b].push(i); blooms[a].load += Math.abs(value); blooms[b].load += Math.abs(value); });
  return (whole = { blooms, vines, at, ends });
}

/** How many points a vine's way is drawn through. */
export const POINTS = 84;
/** One way of laying all of it out, in px at its own size: thicket.ts has it from top to bottom, and plait (below) in a circle. */
export interface Form {
  size: [number, number];
  /** Each flower's place: across, down, its radius and how it is turned. */
  places: Float32Array;
  /** How far along the whole each flower stands, 0 to 1. */
  order: Float32Array;
  leaves: Float32Array;
  /** Writes the ways of some of the vines, POINTS points to each. */
  ways: (to: Float32Array, from: number, until: number) => void;
  /** Its own wood: the way of each piece, how thick it is, how green, and how far along the whole it starts. */
  wood: { way: number[]; wide: number; green: number; order: number; /** How much thinner it is at its end. */ taper: number }[];
  names: { x: number; y: number; text: string; layer: number; what: "part" }[];
  /** The garland's middle, half its width and height, and how thick it is, where it is one. */
  ring?: { middle: [number, number]; half: [number, number]; thick: number };
}
const TURN = Math.PI * 2, STEPS = 720;

/** The page goes on moving while something long is worked out: this waits for its next frame. */
export const breath = () => new Promise<void>((done) => { requestAnimationFrame(() => done()); });

export async function plait({ blooms, vines }: Whole, size: [number, number], middle: [number, number], outer: [number, number]): Promise<Form> {
  const random = seeded(2256), n = blooms.length, least = Math.min(...outer), thick = clamp(least * 0.3, 54, 136), half: [number, number] = [outer[0] - thick / 2, outer[1] - thick / 2];
  // The band laid out straight: how far along it is at each step round.
  const along = new Float32Array(STEPS + 1), rim = (turn: number): [number, number] => [middle[0] + half[0] * Math.cos(turn), middle[1] + half[1] * Math.sin(turn)];
  for (let i = 1; i <= STEPS; i += 1) { const [x0, y0] = rim(((i - 1) / STEPS) * TURN), [x1, y1] = rim((i / STEPS) * TURN); along[i] = along[i - 1] + Math.hypot(x1 - x0, y1 - y0); }
  const long = along[STEPS];
  /** The angle that is `s` px along from the garland's foot. */
  const angle = (s: number) => {
    const from = along[STEPS / 4], at = (((s + from) % long) + long) % long;
    let low = 0, high = STEPS;
    while (high - low > 1) { const mid = (low + high) >> 1; if (along[mid] <= at) low = mid; else high = mid; }
    return ((low + (at - along[low]) / (along[high] - along[low] || 1)) / STEPS) * TURN;
  };
  const place = (s: number, out: number): [number, number, number] => {
    const turn = angle(s), nx = Math.cos(turn) * half[1], ny = Math.sin(turn) * half[0], l = Math.hypot(nx, ny), [x, y] = rim(turn);
    return [x + (nx / l) * out, y + (ny / l) * out, Math.atan2(ny, nx)];
  };

  // Each flower's own size, before it is known how large they can all be.
  const own = blooms.map(({ view, load, open }) => (view === "mlp" ? 1.3 : 1) * (0.74 + 0.16 * open + 0.36 * Math.min(1.6, Math.sqrt(load / 4))));
  interface Stretch { from: number; to: number; gap: number; s: number; long: number; area: number }
  const parts: Stretch[] = [];
  for (let i = 0; i < n; i += 1) {
    const one = blooms[i], last = blooms[i - 1], part = parts.at(-1);
    if (part && last.layer === one.layer && last.head === one.head && last.view === one.view) { part.to = i + 1; part.area += own[i] ** 2; continue; }
    parts.push({ from: i, to: i + 1, gap: !last || last.layer !== one.layer ? 0.42 : last.head !== one.head ? 0.2 : 0.045, s: 0, long: 0, area: own[i] ** 2 });
  }
  const room = long - parts.reduce((sum, { gap }) => sum + gap * thick, 0);
  // (Each layer has its own half.)
  const sums = [0, 1].map((layer) => parts.filter(({ from }) => blooms[from].layer === layer).reduce((sum, { area }) => sum + area, 0));
  let s = 0;
  for (const part of parts) { s += part.gap * thick * (part.from === 0 ? 0.5 : 1); part.s = s; part.long = (room / 2) * (part.area / sums[blooms[part.from].layer]); s += part.long; }
  const swell = Array.from({ length: 5 }, () => [2 + Math.floor(random() * 15), random() * TURN]);
  /** How far out the flowers go, `s` along: the band is fuller in some places than in others. */
  const full = (at: number) => 0.9 + 0.11 * swell.reduce((sum, [times, from]) => sum + Math.sin((at / long) * TURN * times + from), 0) / 2;
  const scale = Math.sqrt((1.12 * thick * 0.92 * room) / (Math.PI * own.reduce((sum, one) => sum + one ** 2, 0)));

  const xs = new Float32Array(n), ys = new Float32Array(n), rs = new Float32Array(n), ends = new Float32Array(n * 2), round_ = new Float32Array(n * 2);
  for (const [p, part] of parts.entries()) {
    let sum = 0;
    const next = parts[(p + 1) % parts.length].gap, edges = [part.gap, next].map((gap) => (gap > 0.1 ? 1 : 0));
    for (let i = part.from; i < part.to; i += 1) {
      rs[i] = own[i] * scale;
      xs[i] = part.s + part.long * ((sum + own[i] ** 2 / 2) / part.area) + (random() + random() - 1) * rs[i] * 3.2;
      ys[i] = (((i - part.from) * 0.618034) % 1) * thick * full(xs[i]);
      ends.set([part.s, part.s + part.long], i * 2);
      round_.set(edges, i * 2);
      sum += own[i] ** 2;
    }
  }
  // They push one another apart until none has another's place. (There is more room round the outside than the inside.)
  const cell = scale * 3.6, bend = (half[0] + half[1]) / 2, roomy = (y: number) => 1 + (y - thick / 2) / bend;
  let since = performance.now();
  for (let turn = 0; turn < 70; turn += 1) {
    if (performance.now() - since > 5) { await breath(); since = performance.now(); }
    const grid = new Map<number, number[]>(), id = (x: number, y: number) => Math.floor(x / cell) * 64 + Math.floor(y / cell) + 8;
    for (let i = 0; i < n; i += 1) { const key = id(xs[i], ys[i]), list = grid.get(key); if (list) list.push(i); else grid.set(key, [i]); }
    for (let i = 0; i < n; i += 1) for (let dx = -1; dx <= 1; dx += 1) for (let dy = -1; dy <= 1; dy += 1) for (const j of grid.get(id(xs[i] + dx * cell, ys[i] + dy * cell)) ?? []) {
      if (j <= i) continue;
      const wider = roomy(ys[i]), x = (xs[j] - xs[i]) * wider, y = ys[j] - ys[i], apart = Math.hypot(x, y) || 0.01, wants = (rs[i] + rs[j]) * 0.9;
      if (apart >= wants) continue;
      const by = ((wants - apart) / apart) * 0.42;
      xs[i] -= (x * by) / wider; ys[i] -= y * by; xs[j] += (x * by) / wider; ys[j] += y * by;
    }
    // (Where a bunch stands clear of the next, its end is round.)
    for (let i = 0; i < n; i += 1) { const off = (ys[i] / thick) * 2 - 0.95, bow = thick * (0.30 * off * off - 0.09); xs[i] = clamp(xs[i], ends[i * 2] + rs[i] * 0.6 + bow * round_[i * 2], ends[i * 2 + 1] - rs[i] * 0.6 - bow * round_[i * 2 + 1]); ys[i] = clamp(ys[i], rs[i] * 0.4, thick * full(xs[i]) - rs[i] * 0.4); }
  }

  await breath();
  const places = new Float32Array(n * 4), round = new Float32Array(n), roots = new Float32Array(n * 4), inside = (s: number, by: number): [number, number] => { const [x, y] = place(s, -thick / 2); return [middle[0] + (x - middle[0]) * by, middle[1] + (y - middle[1]) * by]; };
  for (const part of parts) {
    const hub = inside(part.s + part.long / 2, 0.6);
    for (let i = part.from; i < part.to;) {
      let j = i, sum = 0;
      while (j < part.to && blooms[j].kind === blooms[i].kind) sum += xs[j++];
      const root = inside(sum / (j - i), 0.86);
      for (; i < j; i += 1) {
        const [x, y, out] = place(xs[i], ys[i] - thick / 2), { view } = blooms[i];
        // A vine's flower keeps its foot to the garland's middle; a blossom is turned any way.
        places.set([x, y, rs[i], view === "mlp" ? random() * TURN : out + Math.PI / 2 + (view === "k" ? Math.PI : 0) + (random() - 0.5) * 0.9], i * 4);
        round[i] = xs[i] / long;
        // (Each colour keeps a stem of its own as they draw together.)
        roots.set([...root, hub[0] + (root[0] - hub[0]) * 0.42, hub[1] + (root[1] - hub[1]) * 0.42], i * 4);
      }
    }
  }

  await breath();
  const leaves: number[] = [];
  for (let i = 0, many = Math.round(long / (scale * 1.15)); i < many; i += 1) {
    const at = ((i + random()) / many) * long, edge = random(), out = edge < 0.42 ? thick * (full(at) - 0.56 + random() * 0.12) : edge < 0.72 ? -thick * (0.5 + random() * 0.07) : (random() - 0.5) * thick, [x, y, way] = place(at, out);
    leaves.push(x, y, scale * (1.5 + random() * 1.2), way + Math.PI / 2 + (edge < 0.42 ? 0 : edge < 0.72 ? Math.PI : random() * TURN) + (random() - 0.5) * 1.7, Math.floor(random() * 3), at / long);
  }

  // Three stems, wound round one another all the way.
  const wood: Form["wood"] = [], ARCS = 5;
  for (let strand = 0; strand < 3; strand += 1) for (let arc = 0; arc < ARCS; arc += 1) {
    const way = Array.from({ length: POINTS }, (_, k) => { const at = ((arc + k / (POINTS - 1)) / ARCS) * long; return place(at, -thick * 0.1 + Math.sin((at / long) * TURN * 17 + (strand * TURN) / 3) * thick * 0.075).slice(0, 2); }).flat();
    wood.push({ way, wide: thick * (strand ? 0.05 : 0.068), green: strand ? 0.55 : 0, order: arc / ARCS, taper: 0 });
  }

  const names: Form["names"] = [];
  for (const layer of [0, 1]) for (const head of [0, 1, -1]) {
    const own = parts.filter(({ from }) => blooms[from].layer === layer && blooms[from].head === head), at = (own[0].s + own.at(-1)!.s + own.at(-1)!.long) / 2, [x, y] = place(at, thick / 2 + 16);
    names.push({ x, y, text: head < 0 ? `Layer ${layer}, MLP` : `Layer ${layer}, head ${head}`, layer, what: "part" });
  }

  /** Across the middle, drawn in to where the vines of its flowers' colours gather, and wound a little round the others. */
  const ways: Form["ways"] = (to, from, until) => {
    const HOLD = 0.88, much = Math.min(...half) / 330, P = new Float32Array(14), basis = Array.from({ length: POINTS }, (_, k) => {
      const at = (k / (POINTS - 1)) * 8, i = Math.min(7, Math.floor(at)), f = at - i, g = 1 - f, on = [0, 0, 0, 1, 2, 3, 4, 5, 6, 6, 6].slice(i, i + 4);
      return { on, by: [g ** 3 / 6, (3 * f ** 3 - 6 * f * f + 4) / 6, (-3 * f ** 3 + 3 * f * f + 3 * f + 1) / 6, f ** 3 / 6], swell: Math.sin((k / (POINTS - 1)) * Math.PI) };
    });
    for (let v = from; v < until; v += 1) {
      const { a, b, step } = vines[v], own = (v * 0.754877) % 1, near = step === 0 || step === 2, by = near ? 0.86 : 0.34, turns = (1 + Math.floor(((own * 7.31) % 1) * 2.6)) * TURN, wide = (2.2 + 6.5 * ((v * 0.3183) % 1)) * much;
      for (let c = 0; c < 2; c += 1) {
        const p = places[a * 4 + c], q = places[b * 4 + c], ha = roots[a * 4 + 2 + c], hb = roots[b * 4 + 2 + c];
        // (Those between the same two colours keep together across the middle, a little apart from the rest.)
        const lane = ((blooms[a].kind * 7 + blooms[b].kind + blooms[a].head * 3 + 9) * (c ? 0.755 : 0.618)) % 1 - 0.5;
        P[c] = p; P[2 + c] = roots[a * 4 + c]; P[4 + c] = ha; P[6 + c] = middle[c] + ((ha + hb) / 2 - middle[c]) * by + lane * half[c] * (near ? 0.12 : 0.34); P[8 + c] = hb; P[10 + c] = roots[b * 4 + c]; P[12 + c] = q;
        for (let i = 1; i < 6; i += 1) P[i * 2 + c] = p + ((q - p) * i) / 6 + (P[i * 2 + c] - p - ((q - p) * i) / 6) * HOLD;
      }
      const l = Math.hypot(P[12] - P[0], P[13] - P[1]) || 1, nx = -(P[13] - P[1]) / l, ny = (P[12] - P[0]) / l;
      for (let k = 0; k < POINTS; k += 1) {
        const { on, by, swell } = basis[k], out = wide * swell * Math.sin((k / (POINTS - 1)) * turns + own * TURN), at = (v * POINTS + k) * 2;
        to[at] = P[on[0] * 2] * by[0] + P[on[1] * 2] * by[1] + P[on[2] * 2] * by[2] + P[on[3] * 2] * by[3] + nx * out;
        to[at + 1] = P[on[0] * 2 + 1] * by[0] + P[on[1] * 2 + 1] * by[1] + P[on[2] * 2 + 1] * by[2] + P[on[3] * 2 + 1] * by[3] + ny * out;
      }
    }
  };
  return { size, places, order: round, leaves: new Float32Array(leaves), ways, wood, names, ring: { middle, half, thick } };
}
