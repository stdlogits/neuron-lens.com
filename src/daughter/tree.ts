// Daughter's tree, grown from the size of the place it has. One bough comes in from the page's top right corner, as in a
// one-corner flower painting, and forks into two limbs, her two layers. Each neuron is a blossom, in index order from
// the fork to the limb's tip, so stepping along a layer walks along its limb. The blossoms are packed first (every one
// needs room for a fingertip), and the twigs are then grown to them by space colonisation (Runions et al. 2007), which
// is how the wood comes out branching as wood does whatever the screen's shape.
// A small screen has no room for that, and there the tree is espaliered: a trunk down the left edge, a branch for each
// kind of neuron in each layer, with its name over it, and as much height as gives every blossom its room.

import { DAUGHTER } from "../lib/models";
import type { Bed } from "./beds.svelte";

export const LAYERS = DAUGHTER.layers;
export const NEURONS = DAUGHTER.mlp;

export interface Box { left: number; top: number; right: number; bottom: number }

/** A flower's place on the tree. */
export interface Seat {
  /** Which of its bed's flowers it is (beds.svelte.ts). */
  f: number;
  layer: number;
  index: number;
  x: number;
  y: number;
  /** The blossom's radius when open, in px. */
  r: number;
  /** How far open it is, 0 (a bud) to 1. */
  open: number;
  /** Its turn about its own axis, and the way it leans from facing the reader (radians, a vector in the page). */
  turn: number;
  lean: [number, number];
  /** How far along the wood it is from where the bough comes in, 0 to 1: the order the tree grows in. */
  reach: number;
  /** How much the breeze moves it, 0 at the trunk to 1 at a tip. */
  flex: number;
}

/** A run of wood from a fork to a tip: x, y, half its width, reach and flex for each point along it. (A flex under 0 is a
 * line of water, which moves as much as one over it would.) */
export interface Twig { points: Float32Array; count: number; width: number }
export const TWIG_STRIDE = 5;

export interface Leaf { x: number; y: number; angle: number; size: number; kind: number; reach: number; flex: number }

export interface Tree {
  width: number;
  height: number;
  /** The usual distance between two blossoms, in px. */
  gap: number;
  seats: Seat[];
  /** The thinnest first, so a limb is drawn over the feet of its twigs. */
  twigs: Twig[];
  leaves: Leaf[];
  /** Each layer's name, or each head's: under its limb, or, on a small screen, over its branches. */
  names: { x: number; y: number; text: string }[];
  /** On a small screen, each branch's name: its layer, its kind and how many flowers it has. */
  groups: { layer: number; kind: number; count: number; x: number; y: number }[];
  /** The moon, by night: bare paper between the two limbs, or its reflection in water. */
  moon: { x: number; y: number; r: number; wet: number };
}

/** Numbers that look random and come out the same on every visit (mulberry32). */
export function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;

export type Point = [number, number];

/** A smooth curve through a few points (Catmull-Rom), sampled every `step` px. */
export function curve(through: Point[], step: number): Point[] {
  const at = (i: number) => through[clamp(i, 0, through.length - 1)];
  const fine: Point[] = [];
  for (let i = 0; i < through.length - 1; i += 1) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    for (let k = 0; k < 40; k += 1) {
      const t = k / 40, t2 = t * t, t3 = t2 * t;
      const axis = (j: 0 | 1) => 0.5 * (2 * p1[j] + (p2[j] - p0[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t2 + (3 * p1[j] - p0[j] - 3 * p2[j] + p3[j]) * t3);
      fine.push([axis(0), axis(1)]);
    }
  }
  fine.push(at(through.length - 1));
  const out: Point[] = [fine[0]];
  let left = step;
  for (let i = 1; i < fine.length; i += 1) {
    let [x0, y0] = fine[i - 1];
    const [x1, y1] = fine[i];
    let length = Math.hypot(x1 - x0, y1 - y0);
    while (length >= left) {
      const t = left / length;
      x0 = mix(x0, x1, t);
      y0 = mix(y0, y1, t);
      out.push([x0, y0]);
      length -= left;
      left = step;
    }
    left -= length;
  }
  return out;
}

interface Place { x: number; y: number; want: number; /** Its limb. */ L: number; r: number; open: number; index: number }
export const SMALL = 1180;
interface Plan {
  /** From where the bough comes in to the fork, then each limb from the fork (or its own place on the trunk) to its tip. */
  trunk: Point[];
  limbs: Point[][];
  /** How far a limb's blossoms may stand from it, above and below. */
  above: number[];
  below: number[];
  moon: Tree["moon"];
}

/** The bough's lines, beside the words: the upper limb runs along the top to their right and the lower one under them, or
 * as far as them. */
export function plan(width: number, height: number, words: Box): Plan {
  const h = height;
  const fork: Point = [width - clamp(width * 0.055, 60, 150), h * 0.43];
  // (Words that come far down leave the lower limb no room under them, and it stops beside them.)
  const tip0 = words.right + 60, tip1 = words.bottom > h * 0.56 ? words.right + 24 : words.left + 10;
  const s0 = fork[0] - tip0, s1 = fork[0] - tip1;
  return {
    trunk: [[width + 60, h * 0.2], [width - 6, h * 0.31], fork],
    limbs: [
      [fork, [fork[0] - s0 * 0.13, h * 0.285], [fork[0] - s0 * 0.36, h * 0.215], [fork[0] - s0 * 0.6, h * 0.25], [fork[0] - s0 * 0.82, h * 0.2], [tip0, h * 0.235]],
      [fork, [fork[0] - s1 * 0.07, h * 0.6], [fork[0] - s1 * 0.24, h * 0.745], [fork[0] - s1 * 0.46, h * 0.715], [fork[0] - s1 * 0.68, h * 0.79], [fork[0] - s1 * 0.86, h * 0.745], [tip1, h * 0.77]],
    ],
    above: [h * 0.15, h * 0.17],
    below: [h * 0.18, h * 0.15],
    moon: { x: fork[0] - s0 * 0.5, y: h * 0.515, r: h * 0.115, wet: 0 },
  };
}

/** The usual distance between two blossoms that have so many square px between them. */
const roomFor = (area: number) => clamp(Math.sqrt(area / (LAYERS * NEURONS)), 19, 64);
/** Half the bough's width in px, a share `t` of the way to its fork: the same wood whatever hangs from it. */
export function boughOf(width: number, height: number, words: Box) {
  const { limbs, above, below } = plan(width, height, words), unit = roomFor(limbs.reduce((sum, points, L) => sum + curve(points, 6).length * 6 * (above[L] + below[L]) * 0.78, 0)) * 0.0175 + 0.12;
  return (t: number) => unit * Math.sqrt(LAYERS * NEURONS + 0.6) * (1 + 0.5 * (1 - t));
}

/** The small screen's tree: every blossom's place, on the branch of its layer and kind, in rows either side of it. */
function espalier(width: number, words: Box, sure: (layer: number, index: number) => number, kinds: readonly number[], random: () => number) {
  const phone = width < 520, stem = phone ? 6 : 13, left = Math.max(phone ? 40 : 52, words.left + 24), right = width - Math.max(phone ? 10 : 16, words.left - 8), top = words.bottom + 24;
  const across = Math.max(5, Math.floor((right - left) / (phone ? 40 : 45) - 0.5)), gap = Math.min(52, (right - left) / (across + 0.5)), row = gap * 0.93, off = gap * 0.62;
  const limbs: Point[][] = [], layers: number[] = [], places: Place[] = [], names: Tree["names"] = [], groups: Tree["groups"] = [];
  let y = top;
  for (let layer = 0; layer < LAYERS; layer += 1) {
    names.push({ x: left - 8, y: y + 16, text: `Layer ${layer}` });
    y += 42;
    for (let kind = 0; kind <= Math.max(...kinds); kind += 1) {
      const own = Array.from({ length: NEURONS }, (_, index) => index).filter((index) => kinds[layer * NEURONS + index] === kind);
      if (!own.length) continue;
      const rows = Math.max(2, Math.ceil(own.length / across)), columns = Math.ceil(own.length / rows), over = Math.ceil(rows / 2), under = rows - over;
      groups.push({ layer, kind, count: own.length, x: left - 8, y: y + 12 });
      y += phone ? 31 : 26;
      const middle = y + gap * 0.5 + (over - 1) * row + off, sway = random() * 6.28;
      const tip = left + (columns + 0.1) * gap, wave = (x: number) => middle + Math.sin(sway + x / 74) * gap * 0.09;
      const bends = Math.max(2, Math.round((tip - left) / 60));
      const L = limbs.push([[stem, middle - gap * 0.55], [left - gap * 0.1, wave(left) - gap * 0.04], ...Array.from({ length: bends }, (_, i): Point => { const x = left + ((tip - left) * (i + 1)) / bends; return [x, wave(x)]; })]) - 1;
      layers.push(layer);
      own.forEach((index, i) => {
        const at = i % rows, column = Math.floor(i / rows), up = at % 2 === 0, deep = Math.floor(at / 2), open = sure(layer, index);
        const x = left + (column + 0.5 + ((up ? deep : deep + 1) % 2) * 0.5) * gap + (random() - 0.5) * gap * 0.1;
        places.push({ x, y: wave(x) + (up ? -1 : 1) * (off + deep * row) + (random() - 0.5) * gap * 0.1, want: 0, L, r: gap * 0.45, open, index });
      });
      y = middle + (under ? off + (under - 1) * row : 0) + gap * 0.5 + 9;
    }
    y += 16;
  }
  const height = Math.round(y), low = limbs[limbs.length - 1][0][1];
  const trunk: Point[] = [[-46, top - 40], [-4, top - 4], ...Array.from({ length: Math.round((low - top - 40) / 130) }, (_, i): Point => [stem + Math.sin(i * 2.1) * 3.5, top + 46 + i * 130]).filter(([, at]) => at < low - 50), [stem, low]];
  const lines: Plan = { trunk, limbs, above: [], below: [], moon: { x: right - (phone ? 66 : 60), y: top + 20, r: 46, wet: 0 } };
  return { lines, layers, places, names, groups, gap, height };
}

/** The point of a curve nearest to (x, y), looked for within `room` of a place along it: how far along, and how far off. */
function project(line: Point[], x: number, y: number, near = 0.5, room = 1) {
  let best = Infinity, at = 0;
  const from = Math.max(0, Math.floor((near - room) * line.length)), to = Math.min(line.length, Math.ceil((near + room) * line.length));
  for (let i = from; i < to; i += 1) {
    const d = (line[i][0] - x) ** 2 + (line[i][1] - y) ** 2;
    if (d < best) { best = d; at = i; }
  }
  return { at: at / (line.length - 1), i: at, off: Math.sqrt(best) };
}

/** Grow the tree for a place `width` by `height` px whose words keep to `words` and whose controls to `tools`. Each
 * blossom has opened as far as its neuron's reading is certain. It stops for breath as it goes
 * (each `yield`), so a page that is in use can grow it a little at a time. */
export function* growing(bed: Bed, width: number, height: number, words: Box, tools: Box): Generator<undefined, Tree> {
  const random = seeded(1218), sure = (layer: number, index: number) => bed.ones[layer * NEURONS + index].open, kinds = bed.ones.map(({ kind }) => kind);
  const small = width >= SMALL ? null : espalier(width, words, sure, kinds, random);
  const { trunk, limbs, above, below, moon } = small?.lines ?? plan(width, height, words);
  if (small) height = small.height;
  const lines = limbs.map((points) => curve(points, 6));
  const keep: Box = { left: words.left - 60, top: words.top - 80, right: words.right + 26, bottom: words.bottom + 14 };
  const margin = 16;

  // ---------- the blossoms' places

  const area = lines.reduce((sum, line, L) => sum + (line.length * 6) * (above[L] + below[L]) * 0.78, 0);
  const gap = small?.gap ?? roomFor(area);
  const seats: Seat[] = [];
  const places: Place[] = small?.places ?? [];
  if (!small) for (let L = 0; L < LAYERS; L += 1) {
    const line = lines[L];
    // Clusters: how far the blossoms stand from the limb swells and falls along it, out of step above and below.
    const beat = random() * 6.28, waves = Math.max(2.2, (line.length * 6) / (gap * 9));
    const reach = (at: number, up: boolean) => {
      const swell = 0.62 + 0.38 * Math.sin(at * waves * 6.283 + beat + (up ? 0 : 2.6));
      const ends = Math.min(1, 0.45 + at * 5) * Math.min(1, 0.5 + (1 - at) * 4);
      return (up ? above[L] : below[L]) * swell * ends;
    };
    for (let k = 0; k < NEURONS; k += 1) {
      const open = sure(L, k);
      const want = clamp((k + 0.5) / NEURONS, 0.02, 0.995);
      const i = Math.round(want * (line.length - 1));
      const [ax, ay] = line[Math.max(0, i - 2)], [bx, by] = line[Math.min(line.length - 1, i + 2)];
      const run = Math.hypot(bx - ax, by - ay) || 1, nx = (by - ay) / run, ny = -(bx - ax) / run;
      const up = k % 2 === 0;
      // (Limbs run right to left, so this normal points down the page; `up` flips it.)
      const out = reach(want, up) * (0.12 + 0.88 * Math.sqrt(random()));
      const sign = (ny < 0) === up ? 1 : -1;
      places.push({ x: line[i][0] + nx * out * sign, y: line[i][1] + ny * out * sign, want, L, r: gap * mix(0.42, 0.62, open) * mix(0.9, 1.1, random()), open, index: k });
    }
  }
  // They push apart until each has its room, held to their stretch of their limb and off the words and the edges.
  if (!small) for (let round = 0; round < 140; round += 1) {
    if (round % 4 === 0) yield;
    const ease = 1 - round / 170;
    for (let i = 0; i < places.length; i += 1) {
      const a = places[i];
      for (let j = i + 1; j < places.length; j += 1) {
        const b = places[j];
        const dx = b.x - a.x, dy = b.y - a.y, room = (a.r + b.r) * 0.98;
        if (dx > room || dx < -room || dy > room || dy < -room) continue;
        const d = Math.hypot(dx, dy) || 0.01;
        if (d >= room) continue;
        const push = ((room - d) / d) * 0.32 * ease;
        a.x -= dx * push; a.y -= dy * push;
        b.x += dx * push; b.y += dy * push;
      }
    }
    for (const a of places) {
      const line = lines[a.L];
      const near = project(line, a.x, a.y, a.want, 0.16);
      const [lx, ly] = line[near.i];
      const most = (a.y < ly ? above[a.L] : below[a.L]) * 1.12;
      if (near.off > most) { a.x = mix(a.x, lx, 1 - most / near.off); a.y = mix(a.y, ly, 1 - most / near.off); }
      const [hx, hy] = line[Math.round(a.want * (line.length - 1))];
      if (Math.abs(near.at - a.want) > 0.07) { a.x += (hx - a.x) * 0.06; a.y += (hy - a.y) * 0.06; }
      if (a.x > keep.left && a.x < keep.right + a.r && a.y > keep.top && a.y < keep.bottom + a.r) {
        if (keep.right + a.r - a.x < keep.bottom + a.r - a.y) a.x = keep.right + a.r; else a.y = keep.bottom + a.r;
      }
      // (Clear of the controls even when lifted, and leaning as the wind takes it.)
      const clear = a.r * 1.35 + 12;
      if (a.x > tools.left - clear - 24 && a.y < tools.bottom + clear) a.y = tools.bottom + clear;
      // (Room at the right edge for the ring and the stain of a chosen one.)
      a.x = clamp(a.x, margin + a.r * 0.7, width - margin * (width < 600 ? 0.6 : 1.8) - a.r * 0.7);
      a.y = clamp(a.y, margin * 0.8 + a.r * 0.6, height - margin * 0.4 - a.r * 0.7);
    }
  }

  // ---------- the wood

  interface Node { x: number; y: number; parent: number; dx: number; dy: number; L: number; grows: boolean; children: number; load: number; reach: number }
  const nodes: Node[] = [];
  const add = (x: number, y: number, parent: number, L: number, grows: boolean) => {
    const from = nodes[parent];
    const [dx, dy] = from ? [x - from.x, y - from.y] : [-1, 0.3];
    const run = Math.hypot(dx, dy) || 1;
    nodes.push({ x, y, parent, dx: dx / run, dy: dy / run, L, grows, children: 0, load: 0, reach: from ? from.reach + run : 0 });
    if (from) from.children += 1;
    return nodes.length - 1;
  };
  // Old wood is never quite straight: at each knot a limb turns a little away from the twig it sent out there.
  const kink = gap * 0.2;
  let last = -1;
  const trunkLine = curve(trunk, 6);
  for (const [x, y] of trunkLine) last = add(x, y, last, -1, false);
  const fork = last;
  const apart = () => Math.max(3, Math.round((gap * (small ? 0.8 : mix(0.95, 1.75, random()))) / 6));
  /** Where each limb leaves the trunk, and how far along the wood that is. */
  const feet = lines.map(([[, y]]) => (small ? trunkLine.reduce((best, [, at], i) => (Math.abs(at - y) < Math.abs(trunkLine[best][1] - y) ? i : best), 0) : fork));
  for (let L = 0; L < lines.length; L += 1) {
    last = feet[L];
    const line = lines[L], knots: { i: number; off: number }[] = [{ i: 0, off: 0 }];
    for (let i = apart(), side = 1; i < line.length - 2; i += apart(), side = -side) knots.push({ i, off: side * kink * mix(0.4, 1, random()) * Math.min(1, i / 14) });
    knots.push({ i: line.length - 1, off: 0 });
    for (let k = 1; k < knots.length; k += 1) for (let i = knots[k - 1].i + 1; i <= knots[k].i; i += 1) {
      const t = (i - knots[k - 1].i) / (knots[k].i - knots[k - 1].i), off = mix(knots[k - 1].off, knots[k].off, t * t * (3 - 2 * t));
      const [ax, ay] = line[Math.max(0, i - 2)], [bx, by] = line[Math.min(line.length - 1, i + 2)], run = Math.hypot(bx - ax, by - ay) || 1;
      last = add(line[i][0] - ((by - ay) / run) * off, line[i][1] + ((bx - ax) / run) * off, last, L, i === knots[k].i);
    }
  }

  // Twigs grow from the knots toward the blossoms, each blossom pulling the twig nearest to it, until every one is
  // reached: twigs bound for the same cluster leave the limb together and part on the way.
  const step = Math.max(3.2, gap * 0.13), wooden = nodes.length;
  const waiting = places.map((a) => ({ x: a.x, y: a.y, L: a.L, stop: Math.max(step * 1.6, a.r * 0.42), node: -1, near: -1, off: Infinity }));
  let seen = fork + 1;
  for (let round = 0; round < 260 && waiting.some((w) => w.node < 0); round += 1) {
    if (round % 3 === 0) yield;
    const pulls = new Map<number, [number, number]>();
    const grown = nodes.length;
    for (const w of waiting) {
      if (w.node >= 0) continue;
      for (let i = seen; i < grown; i += 1) {
        const n = nodes[i];
        if (n.L !== w.L || !n.grows) continue;
        let d = Math.hypot(n.x - w.x, n.y - w.y);
        // A twig leaves its limb slanting toward the tip, so a blossom looks for a knot some way back from it.
        if (i < wooden) d = Math.hypot(n.x + n.dx * d * 0.62 - w.x, n.y + n.dy * d * 0.62 - w.y) + gap * 0.25;
        if (d < w.off) { w.off = d; w.near = i; }
      }
      if (w.near < 0) continue;
      const n = nodes[w.near], d = Math.hypot(n.x - w.x, n.y - w.y);
      if (d <= w.stop) { w.node = w.near; continue; }
      const pull = pulls.get(w.near) ?? [0, 0];
      pull[0] += (w.x - n.x) / d;
      pull[1] += (w.y - n.y) / d;
      pulls.set(w.near, pull);
    }
    seen = grown;
    for (const [at, [px, py]] of pulls) {
      const n = nodes[at], run = Math.hypot(px, py) || 1;
      // It keeps some of the way it was going, most where it leaves the limb, and wanders a little.
      const keep = at < wooden ? 1.05 : 0.6;
      let dx = px / run + n.dx * keep + (random() - 0.5) * 0.4, dy = py / run + n.dy * keep + (random() - 0.5) * 0.4;
      const length = Math.hypot(dx, dy) || 1;
      dx /= length; dy /= length;
      const grew = add(n.x + dx * step, n.y + dy * step, at, n.L, true);
      // Once a knot has sent out a twig for a blossom, the blossom is that twig's, however near the limb still is.
      if (at < wooden) for (const w of waiting) if (w.near === at) { w.near = grew; w.off = Math.hypot(nodes[grew].x - w.x, nodes[grew].y - w.y); }
    }
  }
  for (const w of waiting) if (w.node < 0) w.node = nodes.length - 1;

  // Each stretch of wood is as thick as what it carries asks (da Vinci's rule: a limb's section is its twigs' together).
  for (const w of waiting) nodes[w.node].load += 1;
  for (let i = nodes.length - 1; i > 0; i -= 1) {
    const n = nodes[i];
    if (n.load === 0 && n.children === 0) n.load = 0.35;
    nodes[n.parent].load += n.load;
  }
  const farthest = nodes.reduce((most, n) => Math.max(most, n.reach), 1);
  const unit = gap * 0.0175 + 0.12;
  const half = (n: Node) => unit * (small && n.L < 0 ? 0.55 : 1) * Math.sqrt(n.load + 0.6) * (n.L < 0 ? 1 + 0.5 * (1 - n.reach / nodes[fork].reach) : 1);
  // Thin wood far from the trunk moves in the breeze; the trunk stands still.
  const flexOf = (n: Node) => {
    if (small) return n.L < 0 ? 0 : clamp(((n.reach - nodes[feet[n.L]].reach) / width) * 0.6 + 0.35 / (1 + n.load * 0.35), 0, 1) * clamp((n.reach - nodes[feet[n.L]].reach) / (gap * 3), 0, 1);
    return clamp((n.reach / farthest) ** 1.3 * 0.75 + 0.35 / (1 + n.load * 0.35), 0, 1) * clamp((n.reach - nodes[fork].reach * 0.5) / (gap * 5), 0, 1);
  };

  const heavier = new Map<number, number>();
  for (let i = 1; i < nodes.length; i += 1) {
    const p = nodes[i].parent, now = heavier.get(p);
    if (now === undefined || nodes[i].load > nodes[now].load) heavier.set(p, i);
  }
  const twigs: Twig[] = [];
  const run = (start: number, first: number) => {
    const chain = [start];
    for (let at: number | undefined = first; at !== undefined; at = heavier.get(at)) chain.push(at);
    const own = nodes[first];
    const xs = chain.map((i) => nodes[i].x), ys = chain.map((i) => nodes[i].y);
    // Two passes to soften the steps it grew in.
    for (let pass = 0; pass < 2; pass += 1) for (let i = 1; i < chain.length - 1; i += 1) {
      xs[i] = xs[i] * 0.5 + (xs[i - 1] + xs[i + 1]) * 0.25;
      ys[i] = ys[i] * 0.5 + (ys[i - 1] + ys[i + 1]) * 0.25;
    }
    const points = new Float32Array(chain.length * TWIG_STRIDE);
    chain.forEach((i, k) => {
      const n = nodes[i];
      const thick = k === 0 ? half(own) * 1.25 : half(n);
      points.set([xs[k], ys[k], thick, n.reach / farthest, flexOf(n)], k * TWIG_STRIDE);
      nodes[i].x = k === 0 ? nodes[i].x : xs[k];
      nodes[i].y = k === 0 ? nodes[i].y : ys[k];
    });
    twigs.push({ points, count: chain.length, width: half(own) });
  };
  run(0, 1);
  for (let i = 1; i < nodes.length; i += 1) if (heavier.get(nodes[i].parent) !== i && nodes[i].parent !== 0) run(nodes[i].parent, i);

  // ---------- each blossom on its twig, in order along its limb

  for (let L = 0; L < lines.length; L += 1) {
    const own = places.map((a, i) => ({ a, node: nodes[waiting[i].node], at: project(lines[L], a.x, a.y).at })).filter(({ a }) => a.L === L);
    const order = small ? own : [...own].sort((p, q) => p.at - q.at), layer = small ? small.layers[L] : L;
    order.forEach((spot, i) => {
      // The places were made for the neurons in order; packing may have swapped neighbours, so they are dealt out again
      // along the limb, each blossom as open as the neuron that takes the place.
      const { a, node } = spot, index = small ? a.index : i, open = sure(layer, index);
      // It looks away from its twig, a bud more than a flower that is open.
      const away = Math.atan2(a.y - node.y, a.x - node.x) + (random() - 0.5) * 1.1;
      const tip = mix(0.86, 0.26, open) * mix(0.55, 1.1, random());
      seats.push({
        f: layer * NEURONS + index, layer, index, x: a.x, y: a.y, r: gap * (small ? mix(0.36, 0.45, open) : mix(0.4, 0.6, open) * mix(0.92, 1.08, random())), open, turn: random() * 6.283,
        lean: [Math.cos(away) * tip, Math.sin(away) * tip], reach: Math.min(1, node.reach / farthest + 0.01), flex: flexOf(node),
      });
      // Its stalk: from the twig's end to the heart of the flower, drawn as the last of the twig.
      const stalk = new Float32Array(3 * TWIG_STRIDE), f = flexOf(node), at = node.reach / farthest;
      const bend = (random() - 0.5) * a.r * 0.35;
      const mx = (node.x + a.x) / 2 - ((a.y - node.y) / (a.r || 1)) * bend, my = (node.y + a.y) / 2 + ((a.x - node.x) / (a.r || 1)) * bend;
      stalk.set([node.x, node.y, unit * 1.05, at, f, mx, my, unit * 0.9, at + 0.004, f, a.x, a.y, unit * 0.95, at + 0.008, f]);
      twigs.push({ points: stalk, count: 3, width: unit });
    });
  }
  twigs.sort((a, b) => a.width - b.width);

  // ---------- a few leaves, where a twig has room for one

  const leaves: Leaf[] = [];
  const spots = nodes.filter((n) => n.L >= 0 && n.load < 9 && n.load >= 1);
  for (let tries = 0; tries < 900 && leaves.length < 46; tries += 1) {
    const n = spots[Math.floor(random() * spots.length)];
    if (!n) break;
    const side = random() < 0.5 ? 1 : -1;
    const angle = Math.atan2(n.dy, n.dx) + side * mix(0.5, 1.2, random());
    const size = gap * mix(0.55, 0.95, random());
    const cx = n.x + Math.cos(angle) * size * 0.75, cy = n.y + Math.sin(angle) * size * 0.75;
    if (cx < 8 || cx > width - 8 || cy < 8 || cy > height - 8) continue;
    if (cx < keep.right && cy < keep.bottom && cx > keep.left || cx > tools.left - size - 24 && cy < tools.bottom + size) continue;
    if (small && small.groups.some(({ y }) => Math.abs(cy - y) < size + 10 && cx < 280)) continue;
    if (places.some((a) => Math.hypot(a.x - cx, a.y - cy) < a.r * 0.72) || leaves.some((l) => Math.hypot(l.x - n.x, l.y - n.y) < gap * 1.6)) continue;
    leaves.push({ x: n.x, y: n.y, angle, size, kind: Math.floor(random() * 3), reach: n.reach / farthest, flex: flexOf(n) });
  }

  // Under the last blossoms of its limb, where nothing else hangs.
  const names = small?.names ?? lines.map((line, layer) => {
    const [tip] = line[line.length - 1], last = seats.filter((seat) => seat.layer === layer && Math.abs(seat.x - tip) < gap * 2.6);
    const lowest = last.reduce((low, seat) => (seat.y > low.y ? seat : low), last[0]);
    const x = Math.max(lowest.x, 40);
    let y = lowest.y + gap * 0.86;
    while (seats.some((seat) => Math.abs(seat.x - x) < 34 + seat.r && Math.abs(seat.y - y) < 10 + seat.r)) y += 4;
    return { x, y, text: `Layer ${layer}` };
  });
  return { width, height, gap, seats, twigs, leaves, names, groups: small?.groups ?? [], moon };
}

/** Grow one all at once, or, given `slice`, for no more than that many ms at a stretch. */
export async function grow(slice: number, steps: Generator<undefined, Tree>): Promise<Tree> {
  for (let began = performance.now(); ;) {
    const { done, value } = steps.next();
    if (done) return value;
    if (performance.now() - began > slice) { await new Promise((on) => setTimeout(on)); began = performance.now(); }
  }
}

/** The blossom nearest to a point, if one is near enough to mean. */
export function nearest(tree: Tree, x: number, y: number, slack = 1.05): Seat | null {
  let best: Seat | null = null, least = Infinity;
  for (const seat of tree.seats) {
    const d = Math.hypot(seat.x - x, seat.y - y);
    if (d < least) { least = d; best = seat; }
  }
  return best && least <= tree.gap * slack ? best : null;
}
