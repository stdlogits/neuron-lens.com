// The neurons of Daughter's attention hang from the same bough as wisteria, a vine that carries itself from one place to
// another as attention does. Each stands on a strand, as characters stand in a line of old verse, and the strands of one
// head's neurons of one kind hang together, longest in the middle: the surest at the top and buds at the tip. On a small
// screen each kind has a branch of its own, as her other neurons do there.
import type { Bed } from "./beds.svelte";
import { SMALL, TWIG_STRIDE, boughOf, clamp, curve, mix, plan, seeded, type Box, type Leaf, type Point, type Seat, type Tree, type Twig } from "./tree";

/** How far each strand of a cluster hangs, in flowers, for `n` in all, or null if they can't be held. */
function lengths(n: number, most: number[], random: () => number): number[] | null {
  const c = most.length, arch = most.map((_, j) => 1 - 0.52 * Math.abs((j - (c - 1) / 2) / (c / 2)) ** 1.5 + (random() - 0.5) * 0.08);
  if (most.reduce((a, b) => a + b, 0) < n) return null;
  let out = most.map(() => 0), sum = 0;
  for (let level = 0.5; sum < n; level += 0.2) { out = most.map((cap, j) => Math.min(cap, Math.round(level * arch[j]))); sum = out.reduce((a, b) => a + b, 0); }
  for (; sum > n; sum -= 1) out[out.reduce((worst, long, j) => (long - arch[j] * 8 > out[worst] - arch[worst] * 8 ? j : worst), 0)] -= 1;
  return out;
}

interface Strand { x: number; top: number; flowers: number[]; /** Half a place lower than its neighbours. */ low: boolean; reach: number; flex: number; sway: number }

export function* hanging(bed: Bed, width: number, height: number, words: Box, tools: Box): Generator<undefined, Tree> {
  const random = seeded(620), small = width < SMALL;
  const clusters = (layer: number, heads: readonly number[]) => heads.flatMap((head) => Array.from({ length: 6 }, (_, kind) => ({
    head, kind, own: bed.ones.flatMap((one, f) => (one.layer === layer && (head < 0 || one.head === head) && one.kind === kind ? [f] : [])).sort((a, b) => bed.ones[b].open - bed.ones[a].open),
  }))).filter(({ own }) => own.length);
  const strands: Strand[] = [], twigs: Twig[] = [], leaves: Leaf[] = [], names: Tree["names"] = [], groups: Tree["groups"] = [];
  const wood = (points: number[][]) => { twigs.push({ points: new Float32Array(points.flat()), count: points.length, width: points[0][2] }); };
  let gap = 0, moon: Tree["moon"];
  const deal = (own: number[], long: number[]) => {
    // The surest go to the top of every strand, and so on down.
    const out: number[][] = long.map(() => []);
    let next = 0;
    for (let k = 0; next < own.length; k += 1) for (let j = 0; j < long.length; j += 1) if (k < long[j]) out[j].push(own[next++]);
    return out;
  };

  if (small) {
    const phone = width < 520, stem = phone ? 6 : 13, left = Math.max(phone ? 34 : 50, words.left + 18), right = width - Math.max(phone ? 8 : 16, words.left - 8), top = words.bottom + 24;
    const across = Math.max(6, Math.floor((right - left) / (phone ? 34.5 : 41))), pitch = (right - left) / across;
    gap = pitch * 1.06;
    let y = top;
    const feet: { y: number; branch: () => void }[] = [];
    for (let layer = 0; layer < 2; layer += 1) {
      names.push({ x: left - 2, y: y + 16, text: `Layer ${layer}` });
      y += 42;
      for (const { kind, own } of clusters(layer, [-1])) {
        yield;
        groups.push({ layer, kind, count: own.length, x: left - 2, y: y + 12 });
        y += phone ? 31 : 28;
        const c = Math.min(across, Math.max(2, Math.ceil(own.length / 1.7))), rows = Math.ceil(own.length / (c * 0.8)), long = lengths(own.length, Array.from({ length: c }, () => rows + 1), random)!;
        const sway = random() * 6, line = y + 4, at = (x: number) => line + Math.sin(sway + x / 61) * gap * 0.07, end = left + c * pitch;
        deal(own, long).forEach((flowers, j) => { if (flowers.length) strands.push({ x: left + (j + 0.5) * pitch, top: at(left + (j + 0.5) * pitch), flowers, low: j % 2 === 1, reach: 0, flex: 0, sway: random() * 6 }); });
        const foot = strands.length - long.filter(Boolean).length;
        feet.push({ y: line - gap * 0.4, branch: () => {
          const from = (line - top) + 60, points: number[][] = [[stem, line - gap * 0.4, 2.1, from, 0]];
          for (let x = left - gap * 0.3; x <= end; x += 9) points.push([x, at(x), mix(2.1, 0.7, (x - left) / (end - left)), from + x, clamp((x - left) / 300, 0, 0.5)]);
          wood(points);
          for (const strand of strands.slice(foot, foot + long.length)) if (strand.top > line - gap && strand.top < line + gap) { strand.reach = from + strand.x; strand.flex = clamp((strand.x - left) / 300, 0, 0.5); }
        } });
        y = line + Math.max(...long.map((n, j) => n + (j % 2 ? 0.5 : 0))) * gap * 0.94 + gap * 0.5 + 8;
      }
      y += 14;
    }
    height = Math.round(y);
    const low = feet.at(-1)!.y;
    const trunk = curve([[-46, top - 40], [-4, top - 4], ...Array.from({ length: Math.round((low - top - 40) / 130) }, (_, i): Point => [stem + Math.sin(i * 2.1) * 3.5, top + 46 + i * 130]).filter(([, at]) => at < low - 50), [stem, low]], 7);
    wood(trunk.map(([x, at], i) => [x, at, mix(4.6, 1.8, i / trunk.length), Math.max(0, at - top) + 40, 0]));
    for (const { branch } of feet) branch();
    moon = { x: width - 76, y: top + 20, r: 46, wet: 0 };
  } else {
    const h = height, base = plan(width, height, words), fork = base.trunk[2], tip0 = base.limbs[0].at(-1)![0], tip1 = base.limbs[1].at(-1)![0], s0 = fork[0] - tip0, s1 = fork[0] - tip1;
    ({ moon } = base);
    // It climbs in from the right and turns along the top of the page; the lower limb leaves it on the way up.
    const [fx] = fork, rise: Point[] = [[width + 46, h * 0.985], [mix(fx, width, 0.52), h * 0.93], [fx + 26, h * 0.82], [fx + 12, h * 0.70]];
    const stem = curve([...rise, [fx + 16, h * 0.54], [fx + 4, h * 0.36], [fx - s0 * 0.045, h * 0.215], [fx - s0 * 0.17, h * 0.142], [fx - s0 * 0.34, h * 0.134], [fx - s0 * 0.56, h * 0.152], [fx - s0 * 0.8, h * 0.125], [tip0, h * 0.138]], 6), split = stem.findIndex(([, y]) => y <= h * 0.70);
    const trunk = stem.slice(0, split), lines = [
      stem.slice(split),
      curve([[fx + 12, h * 0.70], [fx - s1 * 0.012, h * 0.652], [fx - s1 * 0.07, h * 0.624], [fx - s1 * 0.3, h * 0.606], [fx - s1 * 0.55, h * 0.624], [fx - s1 * 0.8, h * 0.606], [tip1, h * 0.618]], 6),
    ];
    const near = (L: number, x: number) => lines[L].reduce((best: number, [at], i) => (Math.abs(at - x) < Math.abs(lines[L][best][0] - x) ? i : best), 0);
    const starts = lines.map((line) => line.map(([, y]) => y));
    // How low a strand may hang: clear of the limb under it, or of the page's foot, with room under it for a name.
    const floor = (L: number, x: number) => (L ? h - 34 : lines[1][near(1, x)][1] - 30);
    const spans = [[tip0 + 4, fx - s0 * 0.055], [tip1 + 4, fx - s1 * 0.05]];
    const sets = [0, 1].map((layer) => clusters(layer, [0, 1]));
    /** The strands of a limb with flowers `g` px apart, at most `deep` to a strand, or null if they don't fit. */
    const hang = (L: number, g: number, deep: number) => {
      const pitch = g * 0.875, [from, to] = spans[L], set = sets[L], r = seeded(77 + L);
      const c = set.map(({ own }) => Math.max(1, Math.ceil(own.length / (deep * 0.8)))), apart = set.map(({ head }, i) => (i === 0 ? 0 : set[i - 1].head === head ? 0.5 : 1.5));
      const across = c.reduce((a, b) => a + b, 0) + apart.reduce<number>((a, b) => a + b, 0);
      if (across * pitch > to - from) return null;
      const wide = Math.min(1.14, (to - from) / (across * pitch)) * pitch, spare = (to - from - across * wide) / Math.max(1, set.length);
      let x = from + spare / 2;
      const out: { set: number; columns: { x: number; top: number; i: number }[]; long: number[] }[] = [];
      for (let i = 0; i < set.length; i += 1) {
        x += apart[i] * wide + (i ? spare : 0);
        const columns = Array.from({ length: c[i] }, (_, j) => { const at = x + (j + 0.5) * wide, on = near(L, at); return { x: at, top: starts[L][on], i: on }; });
        const long = lengths(set[i].own.length, columns.map((column, j) => Math.min(deep, Math.floor((floor(L, column.x) - column.top - g * (j % 2 ? 1.35 : 0.85)) / g))), r);
        if (!long) return null;
        out.push({ set: i, columns, long });
        x += c[i] * wide;
      }
      return out;
    };
    let found: ReturnType<typeof hang>[] = [];
    for (gap = 52; gap > 15; gap -= 0.5) {
      if (gap % 4 === 0) yield;
      found = [0, 1].map((L) => { for (let deep = 4; deep < 20; deep += 1) { const one = hang(L, gap, deep); if (one) return one; } return null; });
      if (found.every(Boolean)) break;
    }
    yield;
    const bough = boughOf(width, height, words), lead = trunk.length * 6;
    lines.forEach((line, L) => {
      const long = line.length - 1, beat = random() * 6, half = (i: number) => bough(1) * mix(L ? 0.6 : 1, 0.1, (i / long) ** (L ? 0.7 : 0.9)), flex = (i: number) => clamp((i - 24) / long, 0, 1) * 0.5;
      const wander = (i: number) => Math.sin(i * 0.071 + beat) * gap * 0.09 * Math.min(1, i / 16);
      // (The trunk and the upper limb are one stem.)
      wood([...(L ? [] : trunk.map(([x, y], i) => [x, y, bough(i / trunk.length), i * 6, 0])), ...line.map(([x, y], i) => [x, y + wander(i), half(i), lead + i * 6, flex(i)])]);
      // A second stem winds round the first.
      const twist = line.slice(4, Math.round(line.length * 0.93));
      wood(twist.map(([x, y], i) => [x, y + wander(i + 4) + Math.sin(i * 0.235 + beat) * (half(i + 4) + gap * 0.07), half(i + 4) * 0.4 + 0.5, lead + 26 + i * 6.2, flex(i + 4)]));
      for (const { set, columns, long: deep } of found[L] ?? []) deal(sets[L][set].own, deep).forEach((flowers, j) => {
        const { x, i } = columns[j];
        if (flowers.length) strands.push({ x, top: line[i][1] + wander(i), flowers, low: j % 2 === 1, reach: lead + i * 6, flex: flex(i), sway: random() * 6 });
      });
      for (let i = 14; i < line.length; i += 6 + Math.floor(random() * 9)) {
        const [x, y] = line[i], size = gap * mix(0.7, 1.05, random()), angle = -Math.PI / 2 + (random() - 0.62) * 2, cx = x + Math.cos(angle) * size, cy = y + Math.sin(angle) * size;
        if (cy < 8 || cx > tools.left - size && cy < tools.bottom + 8 || cx < words.right + 14 && cy < words.bottom + 10) continue;
        leaves.push({ x, y: y + wander(i), angle, size, kind: Math.floor(random() * 3), reach: lead + i * 6, flex: flex(i) });
      }
    });
  }

  // ---------- each strand, and the flowers on it

  const seats: Seat[] = [], step = small ? gap * 0.94 : gap;
  const deepest = Math.max(...strands.map(({ flowers }) => flowers.length)) * step;
  const place = (strand: Strand, down: number): [number, number, number] => [strand.x + Math.sin(down / 74 + strand.sway) * gap * 0.085 * Math.min(1, down / gap), strand.top + down, strand.flex + 2.6 * (down / deepest) ** 1.3];
  for (const strand of strands) {
    const first = gap * (small ? 0.62 : 0.8) + (strand.low ? step * 0.5 : 0), end = first + (strand.flowers.length - 1) * step, stem: number[][] = [];
    for (let down = 0; down < end + 5; down += Math.min(9, gap * 0.3)) { const [x, y, flex] = place(strand, Math.min(down, end)); stem.push([x, y, mix(gap * 0.03 + 0.25, 0.5, down / (end + 5)), strand.reach + down * 1.15, flex]); }
    wood(stem);
    strand.flowers.forEach((f, k) => {
      const one = bed.ones[f], [x, y, flex] = place(strand, first + k * step), side = (random() - 0.5) * 1.5;
      seats.push({
        f, layer: one.layer, index: one.index, x: x + (random() - 0.5) * gap * 0.07, y, r: gap * mix(0.44, 0.545, one.open), open: one.open, turn: Math.PI + (random() - 0.5) * 0.62,
        lean: [side * 0.24 * (1.3 - one.open), (0.12 + 0.5 * (1 - one.open)) * mix(0.7, 1.1, random())], reach: strand.reach + (first + k * step) * 1.15, flex,
      });
    });
  }
  // (Each reach was in px from where the wood comes in; it is a share of the farthest.)
  const farthest = Math.max(...twigs.map(({ points, count }) => points[(count - 1) * TWIG_STRIDE + 3])) || 1;
  for (const { points, count } of twigs) for (let i = 0; i < count; i += 1) points[i * TWIG_STRIDE + 3] /= farthest;
  for (const one of [...seats, ...leaves]) one.reach = Math.min(1, one.reach / farthest);
  twigs.sort((a, b) => a.width - b.width);

  // Each head's name under its own curtain, where that hangs highest.
  if (!small) for (const layer of [0, 1]) for (const head of [0, 1]) {
    const own = seats.filter(({ f }) => bed.ones[f].layer === layer && bed.ones[f].head === head), xs = own.map(({ x }) => x), [from, to] = [Math.min(...xs), Math.max(...xs)];
    const lowest = (x: number) => Math.max(...seats.filter((seat) => bed.ones[seat.f].layer === layer && Math.abs(seat.x - x) < 62 + gap * 0.5).map(({ y }) => y));
    let best = (from + to) / 2, least = Infinity;
    for (let x = from + 56; x < to - 50; x += 12) { const y = lowest(x) + Math.abs(x - (from + to) / 2) * 0.05; if (y < least) { least = y; best = x; } }
    names.push({ x: Math.max(best, 66), y: Math.min(lowest(best) + gap * 0.62 + 12, height - 12), text: `Layer ${layer}, head ${head}` });
  }
  return { width, height, gap, seats, twigs, leaves, names, groups, moon };
}
