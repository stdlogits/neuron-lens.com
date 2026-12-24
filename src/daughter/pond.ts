// The characters Daughter knows are petals that have fallen on still water: each a petal with its character, the ones seen
// most the largest and in the middle, drifting together with others of their kind. Ink lines are the water, and by night
// the moon is in it.
import type { Bed } from "./beds.svelte";
import { SMALL, clamp, mix, seeded, type Box, type Seat, type Tree, type Twig } from "./tree";

export function* floating(bed: Bed, width: number, height: number, words: Box, tools: Box): Generator<undefined, Tree> {
  const random = seeded(383), small = width < SMALL, rafts = Array.from({ length: 6 }, (_, kind) => bed.ones.flatMap((one, f) => (one.kind === kind ? [f] : [])));
  const seats: Seat[] = [], twigs: Twig[] = [], groups: Tree["groups"] = [];
  let gap: number, moon: Tree["moon"];
  const size = (f: number) => mix(0.76, 1.24, bed.ones[f].open);
  const seat = (f: number, x: number, y: number, r: number, reach: number) => seats.push({ f, layer: bed.ones[f].layer, index: bed.ones[f].index, x, y, r, open: 1, turn: random() * 6.283, lean: [(random() - 0.5) * 0.34, (random() - 0.5) * 0.34], reach, flex: 1.5 });
  /** A line of water through some points, thick in the middle and thin at its ends; `reach` is when it is drawn. */
  const line = (points: [number, number][], thick: number, reach: number) => twigs.push({ points: new Float32Array(points.flatMap(([x, y], i) => [x, y, thick * Math.sin(Math.PI * clamp((i + 0.6) / points.length, 0, 1)) ** 0.6, reach + (i / points.length) * 0.16, -4])), count: points.length, width: 0 });
  /** A few short strokes, one over another, as a painter lays still water. */
  const strokes = (x: number, y: number, wide: number, reach: number) => {
    for (let k = 0; k < 3; k += 1) {
      const long = wide * mix(0.4, 1, random()) * (1 - k * 0.2), from = x + (random() - 0.5) * wide * 0.4 - long / 2, bend = random() * 6, down = y + k * 7;
      line(Array.from({ length: Math.max(6, Math.round(long / 9)) }, (_, i, ) => [from + i * 9, down + Math.sin(i * 0.42 + bend) * 1.5]), 0.6 - k * 0.1, reach + k * 0.05);
    }
  };

  if (small) {
    const phone = width < 520, left = Math.max(phone ? 14 : 30, words.left - 2), right = width - left, top = words.bottom + 24, across = Math.max(7, Math.floor((right - left) / (phone ? 39 : 46)));
    gap = (right - left) / (across + 0.5);
    let y = top;
    rafts.forEach((own, kind) => {
      groups.push({ layer: 0, kind, count: own.length, x: left + 6, y: y + 14 });
      y += 36;
      const rows = Math.ceil(own.length / across);
      own.forEach((f, i) => {
        const row = Math.floor(i / across), last = row === rows - 1 ? (across - (own.length - row * across)) / 2 : 0;
        seat(f, left + ((i % across) + 0.5 + (row % 2) * 0.5 + last) * gap + (random() - 0.5) * gap * 0.12, y + (row + 0.5) * gap * 0.94 + (random() - 0.5) * gap * 0.12, gap * 0.47 * size(f), 0.1 + 0.8 * (y / 1800));
      });
      y += rows * gap * 0.94;
      strokes(width * mix(0.35, 0.65, random()), y + 12, width * 0.5, clamp(0.2 + y / 2200, 0, 0.9));
      y += 44;
    });
    height = Math.round(y);
    moon = { x: width - 76, y: top + 20, r: 46, wet: 1 };
  } else {
    const h = height, upper = [words.right + 70, width - 48], lower = [Math.max(48, words.left - 30), width - 48];
    // Two rafts beside the words and four under them, as wide as they are full.
    const rows = [{ of: [0, 1], x: upper, y: mix(tools.bottom + 14, h * 0.53, 0.48), tall: h * 0.38 }, { of: [3, 2, 5, 4], x: lower, y: h * 0.77, tall: h * 0.4 }];
    if (words.bottom > h * 0.58) lower[0] = words.right + 40;
    const need = rafts.flat().reduce((sum, f) => sum + size(f) ** 2, 0), room = rows.reduce((sum, { x, tall }) => sum + (x[1] - x[0]) * tall, 0);
    gap = clamp(Math.sqrt((room * 0.6) / need), 22, 56);
    moon = { x: mix(upper[0], upper[1], 0.44), y: h * 0.545, r: h * 0.105, wet: 1 };
    const places: { f: number; raft: number; x: number; y: number; r: number }[] = [], middles: [number, number][] = [];
    for (const { of, x, y } of rows) {
      const parts = of.map((kind) => rafts[kind].length ** 0.62), all = parts.reduce((a, b) => a + b, 0);
      let at = x[0];
      of.forEach((kind, k) => {
        const wide = ((x[1] - x[0]) * parts[k]) / all, cx = at + wide / 2, cy = y + (k % 2 ? 1 : -1) * h * 0.018;
        at += wide;
        middles[kind] = [cx, cy];
        // (A sunflower's order: the first in the middle, each next a golden angle on.)
        rafts[kind].forEach((f, i) => { const out = Math.sqrt(i + 0.3) * gap * 0.56, turn = i * 2.39996; places.push({ f, raft: kind, x: cx + Math.cos(turn) * out * 1.25, y: cy + Math.sin(turn) * out * 0.82, r: gap * 0.5 * size(f) }); });
      });
    }
    for (let round = 0; round < 130; round += 1) {
      if (round % 3 === 0) yield;
      const pull = 0.012 * (1 - round / 150);
      for (const a of places) { const [cx, cy] = middles[a.raft]; a.x += (cx - a.x) * pull * 0.62; a.y += (cy - a.y) * pull * 1.25; }
      for (let i = 0; i < places.length; i += 1) for (let j = i + 1; j < places.length; j += 1) {
        const a = places[i], b = places[j], dx = b.x - a.x, dy = b.y - a.y, wide = a.r + b.r + (a.raft === b.raft ? 0 : gap * 0.8);
        if (dx > wide || dx < -wide || dy > wide || dy < -wide) continue;
        const d = Math.hypot(dx, dy) || 0.01;
        if (d >= wide) continue;
        const push = ((wide - d) / d) * 0.4;
        a.x -= dx * push; a.y -= dy * push; b.x += dx * push; b.y += dy * push;
      }
      for (const a of places) {
        if (a.x < words.right + 34 + a.r && a.y < words.bottom + 16 + a.r && a.y > 0) { if (words.right + 34 + a.r - a.x < words.bottom + 16 + a.r - a.y) a.x = words.right + 34 + a.r; else a.y = words.bottom + 16 + a.r; }
        if (a.x > tools.left - a.r - 20 && a.y < tools.bottom + a.r + 10) a.y = tools.bottom + a.r + 10;
        const dx = a.x - moon.x, dy = a.y - moon.y, off = Math.hypot(dx, dy) || 1, clear = moon.r + a.r + 5;
        if (off < clear) { a.x += (dx / off) * (clear - off) * 0.6; a.y += (dy / off) * (clear - off) * 0.6; }
        a.x = clamp(a.x, 20 + a.r, width - 20 - a.r);
        a.y = clamp(a.y, 14 + a.r, h - 10 - a.r);
      }
    }
    yield;
    for (const { f, x, y, r } of places) seat(f, x, y, r, clamp(0.12 + 0.8 * (1 - x / width), 0, 1));
    // The water parts round each raft: rings of it, broken where the brush ran dry, each farther out and fainter.
    const clear = (x: number, y: number, by: number) => x > 6 && x < width - 6 && y > 8 && y < h - 6 && !(x < words.right + 14 && y < words.bottom + 6 && x > words.left - 14) && !(x > tools.left - 14 && y < tools.bottom + 6) && !places.some((a) => Math.hypot(a.x - x, a.y - y) < a.r + by);
    // (Where two rafts are near, each has the water on its own side.)
    const mine = (x: number, y: number, raft: number) => { let own = Infinity, other = Infinity; for (const a of places) { const off = Math.hypot(a.x - x, a.y - y) - a.r; if (a.raft === raft) own = Math.min(own, off); else other = Math.min(other, off); } return own < other - 5; };
    const rings = (raft: number, cx: number, cy: number, edge: (turn: number) => number, out: number[], reach: number) => out.forEach((off, ring) => {
      const steps = 150, from = random() * 6.283;
      let run: [number, number][] = [], left = 12 + random() * 40;
      const close = () => { if (run.length > 6) line(run, 0.72 - ring * 0.14, reach + ring * 0.07); run = []; };
      for (let i = 0; i <= steps; i += 1) {
        const turn = from + (i / steps) * 6.283, far = edge(turn) + off, x = cx + Math.cos(turn) * far, y = cy + Math.sin(turn) * far;
        left -= 1;
        if (left < 0) { if (left < -4 - ring * 4) left = 14 + random() * 40; close(); continue; }
        if (clear(x, y, 5) && mine(x, y, raft) && Math.hypot(x - moon.x, y - moon.y) > moon.r + 6) run.push([x, y]); else close();
      }
      close();
    });
    for (let kind = 0; kind < 6; kind += 1) {
      const [cx, cy] = middles[kind], own = places.filter(({ raft }) => raft === kind);
      const raw = Array.from({ length: 48 }, (_, i) => { const u = Math.cos((i / 48) * 6.283), v = Math.sin((i / 48) * 6.283); return Math.max(...own.map((a) => { const dx = a.x - cx, dy = a.y - cy, on = dx * u + dy * v; return on > 0 && Math.abs(dx * v - dy * u) < a.r + 14 ? on + a.r : 0; })); });
      const even = raw.map((_, i) => { let sum = 0; for (let k = -5; k <= 5; k += 1) sum += raw[(i + k + 48) % 48]; return Math.max(sum / 11, raw[i] * 0.86); });
      rings(kind, cx, cy, (turn) => { const at = (((turn / 6.283) * 48) % 48 + 48) % 48, i = Math.floor(at); return mix(even[i], even[(i + 1) % 48], at - i); }, [11, 22, 36], 0.3 + 0.4 * (1 - cx / width));
    }
    strokes(moon.x, moon.y - 10, moon.r * 1.7, 0.5);
    for (let tries = 0, laid = 0; tries < 400 && laid < 15; tries += 1) {
      const x = random() * width, y = mix(h * 0.08, h - 24, random());
      if ([-60, -30, 0, 30, 60].some((dx) => !clear(x + dx, y + 6, 16) || Math.hypot(x + dx - moon.x, y - moon.y) < moon.r + 14)) continue;
      strokes(x, y, 110, 0.2 + random() * 0.6);
      laid += 1;
    }
  }
  return { width, height, gap, seats, twigs, leaves: [], names: [], groups, moon };
}
