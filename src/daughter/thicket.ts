// The whole of Daughter from top to bottom, as the model runs: one circuit with every neuron in it. The two layers are its
// only parts. In each, all the flowers are mixed, and the better two of them are linked the closer they stand. A vine runs
// from flower to flower as in any circuit; those with far to go share their way, as vines on a trellis do.
import { POINTS, breath, type Form, type Whole } from "./whole";
import { clamp, seeded } from "./tree";

const TURN = Math.PI * 2, HIGH = Math.sqrt(3) / 2;

/** `reach` is how far the flowers may go to each side of the middle. */
export async function grow({ blooms, vines, ends }: Whole, width: number, reach: number, top: number, foot: number): Promise<Form> {
  const random = seeded(3338), n = blooms.length, small = reach < 270, gap = small ? 49 : 61, base = gap * 0.3;

  // --- places for the flowers: rows a little out of line, between edges that come and go -------------------------------
  const xs = new Float32Array(n), ys = new Float32Array(n), rows: { y: number; from: number; to: number; layer: number }[] = [], names: Form["names"] = [];
  let y = top, spots = 0;
  for (const layer of [0, 1]) {
    names.push({ x: width / 2, y, text: `Layer ${layer}`, layer, what: "part" });
    y += gap * 1.05;
    for (let left = blooms.filter((one) => one.layer === layer).length, r = 0; left > 0; r += 1) {
      const half = reach - gap * (0.42 + 0.42 * (1 + Math.sin(y / 310 + layer * 2 + 1) * 0.6 + Math.sin(y / 127) * 0.4)), many = Math.min(left, Math.max(3, Math.floor((half * 2) / gap) + (r % 2)));
      rows.push({ y, from: spots, to: spots + many, layer });
      for (let i = 0; i < many; i += 1) { xs[spots] = width / 2 + (i - (many - 1) / 2) * gap + (random() - 0.5) * gap * 0.36; ys[spots] = y + (random() - 0.5) * gap * 0.4; spots += 1; }
      left -= many;
      y += gap * HIGH;
    }
    y += layer ? 0 : gap * 2.4;
  }
  const high = y;
  for (let turn = 0; turn < 8; turn += 1) for (const [r, row] of rows.entries()) for (let i = row.from; i < row.to; i += 1) for (let j = i + 1; j < (rows[r + 1]?.to ?? row.to); j += 1) {
    const dx = xs[j] - xs[i], dy = ys[j] - ys[i], apart = Math.hypot(dx, dy) || 1, by = ((gap * 0.86 - apart) / apart) * 0.45;
    if (by > 0) { xs[i] -= dx * by; ys[i] -= dy * by; xs[j] += dx * by; ys[j] += dy * by; }
  }

  // --- who stands where: they change places until those that are linked are near one another ----------------------------
  const spot = new Uint16Array(n), who = new Uint16Array(n), starts = new Uint32Array(n + 1), mates = new Uint16Array(vines.length * 2), pulls = new Float32Array(vines.length * 2);
  ends.forEach((list, i) => { starts[i + 1] = starts[i] + list.length; list.forEach((v, k) => { const { a, b, value } = vines[v]; mates[starts[i] + k] = a === i ? b : a; pulls[starts[i] + k] = Math.abs(value) * (a === i ? 1 : -1); }); });
  for (const layer of [0, 1]) {
    const own = blooms.flatMap((one, i) => (one.layer === layer ? [i] : [])), from = rows.find((row) => row.layer === layer)!.from;
    for (let i = own.length - 1; i > 0; i -= 1) { const j = Math.floor(random() * (i + 1)); [own[i], own[j]] = [own[j], own[i]]; }
    own.forEach((i, k) => { spot[i] = from + k; who[from + k] = i; });
  }
  /** What it costs one to stand at a spot: how far all its vines have to go, and a little more for those that must climb. */
  const cost = (i: number, at: number) => {
    let sum = 0;
    for (let k = starts[i]; k < starts[i + 1]; k += 1) {
      const to = spot[mates[k]], pull = Math.abs(pulls[k]), dx = xs[to] - xs[at], dy = ys[to] - ys[at], down = pulls[k] > 0 ? dy : -dy;
      sum += pull * (Math.sqrt(dx * dx + dy * dy * 0.6) + (down < 0 ? -down * 0.12 : 0));
    }
    return sum;
  };
  const firsts = [0, rows.findIndex(({ layer }) => layer === 1), rows.length];
  let since = performance.now();
  for (let turn = 0, TURNS = n * 30; turn < TURNS; turn += 1) {
    if (turn % 64 === 0 && performance.now() - since > 7) { await breath(); since = performance.now(); }
    const i = turn % n, wide = gap * (0.7 + 7 * (1 - turn / TURNS) ** 2);
    let x = 0, y_ = 0, sum = 0;
    for (let k = starts[i]; k < starts[i + 1]; k += 1) { const pull = Math.abs(pulls[k]), to = spot[mates[k]]; x += xs[to] * pull; y_ += ys[to] * pull; sum += pull; }
    if (!sum) continue;
    x = x / sum + (random() + random() - 1) * wide * 2; y_ = y_ / sum + (random() + random() - 1) * wide * 2;
    const { layer } = blooms[i], first = rows[firsts[layer]], row = rows[clamp(firsts[layer] + Math.round((y_ - first.y) / (gap * HIGH)), firsts[layer], firsts[layer + 1] - 1)], many = row.to - row.from;
    const at = row.from + clamp(Math.round((x - width / 2) / gap + (many - 1) / 2), 0, many - 1), j = who[at], had = spot[i];
    if (j === i) continue;
    const before = cost(i, had) + cost(j, at);
    spot[i] = at; spot[j] = had;
    if (cost(i, at) + cost(j, had) < before) { who[at] = i; who[had] = j; } else { spot[i] = had; spot[j] = at; }
  }

  const places = new Float32Array(n * 4);
  blooms.forEach(({ view, open, load }, i) => places.set([xs[spot[i]], ys[spot[i]], base * (view === "mlp" ? 1.05 : 1) * (0.76 + 0.06 * open + 0.34 * Math.min(1.4, Math.sqrt(load / 4))), view === "mlp" ? random() * TURN : (random() - 0.5) * 0.8], i * 4));

  // --- the vines' ways --------------------------------------------------------------------------------------------------
  /** The trellis: at every so many px down there are places where vines cross that level, each a little out of line. */
  const LEVEL = gap * 2.6, LANE = gap * 2.1, chance = (p: number, q: number) => { const s = Math.sin(p * 127.1 + q * 311.7) * 43758.5453; return s - Math.floor(s) - 0.5; };
  const lane = (level: number, x: number) => { const j = Math.round((x - width / 2) / LANE - (level % 2) * 0.5); return width / 2 + clamp((j + (level % 2) * 0.5 + chance(level, j) * 0.62) * LANE, 0.4 * gap - reach, reach - 0.4 * gap); };
  /** How far a vine is bent aside where it passes: those side by side are bent alike, and so keep together. */
  const sway = small ? 7 : 13, bent = (x: number, y: number) => sway * (Math.sin(y / 97 + x / 143) + 0.7 * Math.sin(y / 61 - x / 89 + 2));
  const P = new Float32Array(96), wander = small ? 3.6 : 5.5;
  /** The way of one vine, written from `start` on. */
  const run = (v: number, to: Float32Array, start: number) => {
    const { a, b } = vines[v], own = (v * 0.754877) % 1, ax = places[a * 4], ay = places[a * 4 + 1], bx = places[b * 4], by = places[b * 4 + 1], dx = bx - ax, dy = by - ay, far = Math.hypot(dx, dy), way = dy < -gap * 0.4 ? -1 : 1;
    // It leaves its flower downward and comes to the next from above, or the other way about where it has to climb.
    const hold = clamp(Math.max(Math.abs(dy) * 0.42, far * 0.26), gap * 0.3, LEVEL * 0.8) * way;
    let m = 0;
    const put = (x: number, y: number) => { P[m * 2] = x; P[m * 2 + 1] = y; m += 1; };
    put(ax, ay);
    put(ax + dx * 0.03, ay + hold);
    const l0 = Math.ceil((Math.min(ay, by) + LEVEL * 0.55) / LEVEL), l1 = Math.floor((Math.max(ay, by) - LEVEL * 0.55) / LEVEL), each = Math.max(1, Math.ceil((l1 - l0 + 1) / 26)), some: number[] = [];
    for (let l = Math.ceil(l0 / each) * each; l <= l1; l += each) some.push(l);
    if (way < 0) some.reverse();
    for (const l of some) {
      const y = l * LEVEL, x = ax + dx * ((y - ay) / dy), off = Math.sqrt((v * 0.56984) % 1) * wander, turn = own * TURN + l * 1.9;
      put(x + (lane(l, x) - x) * 0.88 + Math.cos(turn) * off, y + Math.sin(turn) * off);
    }
    put(bx - dx * 0.03, by - hold);
    put(bx, by);
    const loose = Math.min(wander, far * 0.03) * (0.4 + own), turns = Math.max(1, Math.round(far / (gap * 1.5))) * TURN, nx = -dy / (far || 1), ny = dx / (far || 1), last = m - 1;
    for (let k = 0; k < POINTS; k += 1) {
      const t = k / (POINTS - 1), at = t * (m + 1), i = Math.min(m, Math.floor(at)), f = at - i, g = 1 - f, put_ = start + k * 2;
      const p0 = clamp(i - 2, 0, last) * 2, p1 = clamp(i - 1, 0, last) * 2, p2 = clamp(i, 0, last) * 2, p3 = clamp(i + 1, 0, last) * 2;
      const w0 = (g * g * g) / 6, w1 = (3 * f * f * f - 6 * f * f + 4) / 6, w2 = (-3 * f * f * f + 3 * f * f + 3 * f + 1) / 6, w3 = (f * f * f) / 6, free = Math.min(1, 6 * t * (1 - t)) * Math.min(1, far / (gap * 4)), out = some.length ? 0 : loose * Math.sin(t * Math.PI) * Math.sin(t * turns + own * TURN);
      const x = P[p0] * w0 + P[p1] * w1 + P[p2] * w2 + P[p3] * w3, y = P[p0 + 1] * w0 + P[p1 + 1] * w1 + P[p2 + 1] * w2 + P[p3 + 1] * w3;
      to[put_] = x + nx * out + bent(x, y) * free;
      to[put_ + 1] = y + ny * out;
    }
  };
  const ways: Form["ways"] = (to, from, until) => { for (let v = from; v < until; v += 1) run(v, to, v * POINTS * 2); };

  // --- a leaf here and there along the stronger of them, clear of the flowers -------------------------------------------
  await breath();
  const leaves: number[] = [], one = new Float32Array(POINTS * 2), taken: [number, number][] = [];
  const clear = (x: number, y: number) => { for (let i = 0; i < n; i += 1) if (Math.abs(ys[i] - y) < gap && Math.hypot(xs[i] - x, ys[i] - y) < gap * 0.47) return false; return taken.every(([p, q]) => Math.hypot(p - x, q - y) > gap * 0.8); };
  for (let k = 1; k < 900 && leaves.length < 560 * 6; k += 1) {
    const at = 14 + Math.floor(random() * (POINTS - 28));
    run(vines.length - k, one, 0);
    const x = one[at * 2], y = one[at * 2 + 1], turn = Math.atan2(one[at * 2 + 3] - one[at * 2 - 1], one[at * 2 + 2] - one[at * 2 - 2]);
    if (!clear(x, y)) continue;
    taken.push([x, y]);
    leaves.push(x, y, base * (0.8 + random() * 0.55), turn + (random() < 0.5 ? 0.6 : 2.5) + (random() - 0.5) * 0.5, Math.floor(random() * 3), y / high);
  }
  return { size: [width, high + foot], places, order: Float32Array.from({ length: n }, (_, i) => places[i * 4 + 1] / high), leaves: new Float32Array(leaves), ways, wood: [], names };
}
