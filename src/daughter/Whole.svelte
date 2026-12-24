<script lang="ts">
  // All of Daughter at once: its 1,667 neurons and every link that was measured between them, as one circuit read from
  // top to bottom, as the model runs (thicket.ts), or as a garland that fits the window (plait, in whole.ts). The flowers on
  // the tree let go and come down to their places, the rest come out of them on the way, and the vines grow after them. It
  // goes back the way it came. Pointing at a flower lights its vines; a press keeps it, and its card goes on to its own
  // page.
  import { flushSync, onMount, tick, untrack } from "svelte";
  import { IconButton, Swap, hideTip, reducedMotion, tips } from "@stdlogits/logprob";
  import { percent } from "../lib/data";
  import { theme } from "../lib/theme";
  import { beds, type View } from "./beds.svelte";
  import { keyOf, nameOf, unitOf } from "./circuit";
  import { director } from "./director.svelte";
  import { Garland, OPEN, type Stands } from "./garland";
  import { KINDS } from "./kinds";
  import { gloss } from "./neurons";
  import { written } from "./paint";
  import { grow } from "./thicket";
  import { breath, gather, plait, type Bloom, type Form, type Whole } from "./whole";
  import { stayIn } from "./focus";
  import Mark from "./Mark.svelte";

  let { want, soon, close, visit }: { /** It is asked for. */ want: boolean; /** It may be, at any moment: it is made ready. */ soon: boolean; close: () => void; visit: (view: View, layer: number, index: number) => void } = $props();

  type Shape = "layers" | "circle";
  // (A tapped tip stays up until the next tap, and here it would lie over the row of buttons beside it.)
  const hovers = matchMedia("(hover: hover)").matches;
  const SHAPES: { id: Shape; name: string; tip: string }[] = [{ id: "layers", name: "Layers", tip: "From top to bottom, as the model runs" }, { id: "circle", name: "Circle", tip: "All of it in one window" }];
  let up = $state(false), here = $state(false), all = $state.raw<Whole | null>(null), form = $state.raw<Form | null>(null), shape = $state<Shape>("layers");
  let root = $state<HTMLElement>(), field = $state<HTMLElement>(), room = $state<HTMLElement>(), sheet = $state<HTMLElement>(), names = $state<SVGGElement>(), signs = $state<HTMLElement>(), label = $state<HTMLElement>(), card = $state<HTMLElement>(), bar = $state<HTMLElement>();
  let size = $state.raw<[number, number]>([0, 0]);
  const wide = $derived(size[0] >= 1180), small = $derived(size[0] < 700);
  // `t` is the clock of its opening, `c` the plant's own (its flowers' flight and its vines' growth), which also runs when
  // it is laid out the other way.
  let garland: Garland | null = null, t = 0, c = 0, way: -1 | 0 | 1 = 0, frame = 0, last = 0, time = 0, night = 0;

  // --- what is looked at --------------------------------------------------------------------------------------------
  /** The flower under the pointer, and the one kept by a press. Nothing else lights one (Luna, 2026-12-23). */
  let over = $state<number | null>(null), kept = $state<number | null>(null);
  /** One sort of them is lit: one of the six roles, or (from 6 on) MLP, OV, Q or K. */
  let kind = $state<number | null>(null);
  const VIEWS: { view: View; name: string; tip: string }[] = [{ view: "mlp", name: "MLP", tip: "The patterns it fires on" }, { view: "ov", name: "OV", tip: "What it carries forward" }, { view: "q", name: "Q", tip: "What it looks back for" }, { view: "k", name: "K", tip: "What it can be found by" }];
  const isOf = (one: Bloom, sort: number) => (sort < 6 ? one.kind === sort : one.view === VIEWS[sort - 6].view);
  const at = $derived(kept ?? over);
  const one = $derived(all && at !== null ? all.blooms[at] : null);
  interface Row { to: number; value: number }
  const lists = $derived.by((): { title: string; tip: string; rows: Row[] }[] => {
    if (!all || at === null || !one) return [];
    const into: Row[] = [], steer: Row[] = [], out: Row[] = [];
    const looks = one.view === "q" || one.view === "k";
    for (const i of [...all.ends[at]].reverse()) {
      const { a, b, value, step, steers, own } = all.vines[i];
      if (a !== at) { if (!own) (step === 0 || step === 2 ? steer : into).push({ to: a, value }); }
      else if (!looks) out.push({ to: b, value });
      else if (steers !== undefined) out.push({ to: b, value: steers });
    }
    if (looks) out.sort((p, q) => Math.abs(q.value) - Math.abs(p.value));
    return [{ title: "Driven by", tip: "Shares of its firing", rows: into }, { title: "Steered by", tip: "Shares of its firing", rows: steer }, { title: looks ? "Steers" : "Drives", tip: looks ? "Each one’s share of all it steers" : "Its share of the firing of each", rows: out }].filter(({ rows }) => rows.length);
  });
  const show = $derived(wide ? 4 : (lists.length > 2 ? 2 : 3) - (size[1] < 340 ? 1 : 0));

  // --- how each flower is, and is to be -----------------------------------------------------------------------------
  let mood = new Float32Array(0), goal = new Float32Array(0), dim = 1, toDim = 1, rule: 0 | 1 = 1, stirred = 0;
  /** The last few that were looked at: their vines are still fading. */
  let looked: number[] = [], sorts: number[] = [];
  $effect(() => {
    if (!all || !up) return;
    const { blooms, vines, ends } = all, focus = at, of = kind;
    if (goal.length !== blooms.length * 4) { goal = new Float32Array(blooms.length * 4); mood = new Float32Array(blooms.length * 4); for (let i = 0; i < blooms.length; i += 1) mood[i * 4] = 1; }
    for (let i = 0; i < blooms.length; i += 1) goal.set([focus === null && (of === null || isOf(blooms[i], of)) ? 1 : focus === null ? 0.16 : 0.3, 0, focus === null && of !== null && isOf(blooms[i], of) ? 1 : 0], i * 4);
    if (focus !== null) {
      const most = Math.max(...ends[focus].map((i) => Math.abs(vines[i].value)));
      for (const i of ends[focus]) { const { a, b, value } = vines[i], to = (a === focus ? b : a) * 4, much = Math.sqrt(Math.abs(value) / most); goal[to] = Math.max(goal[to], 0.55 + 0.45 * much); goal[to + 1] = Math.max(goal[to + 1], 0.75 * much); }
      goal.set([1, 1.7, 1], focus * 4);
      if (mood[focus * 4 + 2] < 0.02) mood[focus * 4 + 3] = 0;
    }
    rule = focus === null && of !== null ? 0 : 1;
    toDim = focus === null && of === null ? 1 : 0.13;
    stirred = 1;
    looked = focus === null ? looked : [focus, ...looked.filter((i) => i !== focus)].slice(0, 3);
    sorts = of === null ? sorts : [of, ...sorts.filter((k) => k !== of)].slice(0, 2);
    const which = new Set(looked.flatMap((i) => ends[i]));
    if (focus === null && sorts.length) vines.forEach(({ a }, i) => { if (sorts.some((sort) => isOf(blooms[a], sort))) which.add(i); });
    garland?.light([...which].sort((p, q) => p - q));
    untrack(run);
  });
  const near = (from: number, to: number, dt: number, takes: number) => (Math.abs(to - from) < 0.004 ? to : from + (to - from) * (1 - Math.exp((-dt * 3) / takes)));
  function settle(dt: number) {
    let moving = false;
    for (let i = 0; i < mood.length; i += 1) {
      const k = i % 4, had = mood[i];
      if (k === 3) { if (goal[i - 1] > 0 && had < 1) mood[i] = Math.min(1, had + dt / (kind !== null && at === null ? 0.001 : 0.95)); }
      else mood[i] = near(had, goal[i], dt, k === 2 ? (goal[i] ? 0.18 : 0.34) : 0.4);
      if (mood[i] !== had) moving = true;
    }
    dim = near(dim, toDim, dt, 0.5);
    stirred = moving || dim !== toDim ? 1 : 0;
    if (!stirred && at === null && kind === null) { looked = []; sorts = []; garland?.light([]); }
  }

  // --- opening and closing ------------------------------------------------------------------------------------------
  $effect(() => { if (want) untrack(() => void enter()); else untrack(leave); });
  let asked = 0, making: Promise<void> | null = null;
  $effect(() => { if (soon) untrack(() => void ready().then(() => { if (!up && garland) { size = [innerWidth, innerHeight]; void forms("layers"); } })); });
  /** What it is drawn with. (It is made over some tens of frames, and the petals behind go on falling.) */
  const ready = () => (making ??= (async () => {
    const [whole, pictures] = await Promise.all([gather(), director.pictures()]);
    all = whole;
    if (!director.painted) { making = null; return; }
    await breath();
    const one = new Garland(document.createElement("canvas"), director.painted.glyphs, whole);
    one.canvas.setAttribute("aria-hidden", "true");
    // (Its graphics can be taken away, by a computer that slept or a driver that failed: it is made again.)
    one.canvas.addEventListener("webglcontextlost", () => {
      one.canvas.remove();
      garland = making = null;
      made = { for: "" };
      if (up) { gone(); void enter(); }
    });
    await one.ready();
    one.paint(pictures, director.painted.sheet);
    garland = one;
    await breath();
  })().catch(() => { making = null; }));
  async function enter() {
    const turn = ++asked;
    if (up) { way = 1; here = true; run(); return; }
    hideTip();
    await ready();
    if (turn !== asked) return;
    if (!garland) { close(); return; }
    let first: Form;
    // (Once more, if the window changes size while it is laid out.)
    do {
      size = [innerWidth, innerHeight];
      garland.resize(...size);
      first = await forms("layers");
      if (turn !== asked || !garland) return;
    } while (size[0] !== innerWidth || size[1] !== innerHeight);
    night = theme.mode === "dark" ? 1 : 0;
    shape = "layers";
    flushSync(() => { up = true; });
    document.documentElement.style.overflow = "hidden";
    behind(true);
    field!.before(garland.canvas);
    over = kept = kind = null;
    looked = []; sorts = [];
    dim = 1;
    form = first;
    off = [0, 0];
    look(1, 0, 0);
    garland.lay(form, ...sight());
    garland.light([]);
    take();
    t = c = reducedMotion() ? OPEN : 0;
    way = reducedMotion() ? 0 : 1;
    if (reducedMotion()) { director.lend(1, 1); sheet!.style.opacity = garland.canvas.style.opacity = "1"; }
    await tick();
    here = true;
    root?.focus({ preventScroll: true });
    run();
  }
  function leave() {
    asked += 1;
    if (!up) return;
    hideTip();
    here = false;
    over = kept = kind = null;
    travel = zooming = null;
    if (reducedMotion()) { gone(); return; }
    if (turning === null && t >= OPEN) { garland!.lay(form!, ...sight()); take(); }
    way = -1;
    run();
  }
  function gone() {
    cancelAnimationFrame(frame);
    frame = 0;
    way = 0;
    t = c = 0;
    turning = null;
    director.lend(0, 0);
    garland?.canvas.remove();
    document.documentElement.style.overflow = "";
    behind(false);
    // (The keyboard goes back to the button that opened it, unless it has gone on somewhere already.)
    if (document.activeElement === document.body || root?.contains(document.activeElement)) document.querySelector<HTMLElement>(".daughter .widen")?.focus({ preventScroll: true });
    up = false;
  }
  /** The page behind is out of reach meanwhile, to a keyboard and to a screen reader. */
  let hushed: HTMLElement[] = [];
  function behind(it: boolean) {
    if (it) hushed = [...root!.parentElement!.children].filter((one): one is HTMLElement => one !== root && !(one as HTMLElement).inert);
    for (const one of hushed) one.inert = it;
  }
  /** Where the flowers that the tree bears are on it, now. */
  function take() {
    if (!all || !garland) return;
    const stands: Stands = new Map(), { bed } = director, [top, high] = sight();
    for (const [f, spot] of director.stands()) stands.set(all.at.get(keyOf(unitOf(bed.view, bed.ones[f].layer, bed.ones[f].index))) ?? -1 - f, spot);
    garland.leave(stands, high, top);
  }
  // (The tree behind may be given other flowers to bear before they go back to it.)
  $effect(() => { void director.tree; untrack(() => { if (up && t > 2.6 && turning === null) take(); }); });

  // --- the two ways of laying it out --------------------------------------------------------------------------------
  /** A phone on its side. */
  const lying = $derived(!wide && size[1] <= 480 && size[0] >= 660);
  /** Where the first layer's name stands, under the heading; and the room at the foot of a small window that a card may take
   * from the garland. */
  const brow = () => (wide ? 58 : size[0] < 344 ? 164 : lying ? 92 : 128), below = () => (lying ? 36 : Math.min(268, size[1] * 0.32));
  /** In a small window the garland stands in the middle, and moves out of a card's way: up, or to the left on a phone that is on
   * its side. How far it is from where it is laid out, now; and how far it is to be. */
  let off: [number, number] = [0, 0];
  const rest = (): [number, number] => (wide || !form?.ring ? [0, 0] : lying ? [at === null ? 0 : -152, 0] : [0, at === null ? (below() - 34) / 2 : 0]);
  let made: { for: string; layers?: Promise<Form>; circle?: Promise<Form> } = { for: "" };
  function forms(which: Shape): Promise<Form> {
    const [w, h] = size, key = `${w} ${h}`;
    if (made.for !== key) made = { for: key };
    const prepared = async (form: Form | Promise<Form>) => { const one = await form; await garland!.prepare(one); return one; };
    if (which === "layers") return (made.layers ??= prepared(grow(all!, w, wide ? Math.min(720, w / 2 - 312) : Math.min(540, w / 2 - (small ? 4 : 30)), brow(), wide ? 70 : 230)));
    // (Under the heading, however many rows that takes, and over a card. The names stand 27 px outside the flowers.)
    const head = wide ? 0 : (bar?.offsetHeight ?? 100) - 12, foot = wide ? 0 : below(), outer: [number, number] = wide ? [Math.min(h / 2 - 44, w / 2 - 346), 0] : [Math.min(w / 2 - 24, 430), 0];
    if (wide) outer[1] = outer[0];
    else { outer[1] = Math.max(lying ? 76 : 120, Math.min((h - head - foot) / 2 - 27, outer[0] * 1.55)); if (outer[1] < outer[0]) outer[0] = lying ? Math.min(Math.max(outer[1] * 1.35, 190), (w - 304) / 2 - 30) : Math.min(outer[0], outer[1] * 1.35); }
    return (made.circle ??= prepared(plait(all!, [w, h], [w / 2, wide ? h / 2 : head + (h - head - foot) / 2], outer)));
  }
  /** While it is laid out the other way: first its vines fade (0 to 1), then its flowers fly and new vines grow. */
  let turning: { to: Shape; form: Form; fade: number; flies: boolean } | null = null, held = 0;
  async function change(to: Shape) {
    if (to === shape) return;
    shape = to;
    over = kept = kind = null;
    travel = zooming = null;
    const next = await forms(to);
    // (Pressed again since, closed, or still at the last change, which goes on to this one when it has landed.)
    if (to !== shape || !up || way < 0 || turning || t < OPEN || next === form) return;
    if (reducedMotion()) { swap(to, next, false); run(); return; }
    turning = { to, form: next, fade: 0, flies: false };
    run();
  }
  function swap(to: Shape, next: Form, flies: boolean) {
    const spots: Stands = new Map(), { places } = form!, [, h] = size;
    for (let i = 0; i < places.length / 4; i += 1) { const y = places[i * 4 + 1] * view.k + view.y, off = 60 + ((i * 0.618) % 1) * 200; spots.set(i, [places[i * 4] * view.k + view.x, Math.max(-off, Math.min(h + off, y)), places[i * 4 + 2] * view.k, places[i * 4 + 3]]); }
    if (!form!.ring) held = view.y / view.k;
    form = next;
    off = rest();
    look(1, off[0], to === "layers" ? held : off[1]);
    garland!.lay(form, ...sight());
    garland!.leave(spots, ...([...sight()].reverse() as [number, number]));
    c = flies ? 0 : OPEN;
  }

  const smooth = (from: number, to: number, v: number) => { const x = Math.max(0, Math.min(1, (v - from) / (to - from))); return x * x * (3 - 2 * x); };
  const run = () => { if (!frame && up) { last = performance.now(); frame = requestAnimationFrame(draw); } };
  function draw(now: number) {
    frame = 0;
    if (!garland || !form || !up) return;
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    time += dt;
    night += (((theme.mode === "dark" ? 1 : 0) - night) * (1 - Math.exp(-dt * 6)));
    if (Math.abs(night - (theme.mode === "dark" ? 1 : 0)) < 0.004) night = theme.mode === "dark" ? 1 : 0;
    let vines = 1;
    if (turning) {
      if (!turning.flies) { turning.fade = Math.min(1, turning.fade + dt / 0.32); vines = 1 - turning.fade; if (turning.fade === 1) { turning.flies = true; swap(turning.to, turning.form, true); vines = 1; } }
      else {
        c = Math.min(OPEN, c + dt * (way < 0 ? 3.2 : 1.35));
        if (c === OPEN) { const { to } = turning, on = shape; turning = null; if (way < 0) { garland.lay(form, ...sight()); take(); } else if (to !== on) { shape = to; void change(on); } }
      }
    } else if (way) {
      t = Math.max(0, Math.min(OPEN, t + dt * way * (way < 0 ? 2 : 1)));
      c = t;
      director.lend(smooth(0.03, 0.15, t), smooth(0.1, 1.2, t));
      if (sheet) sheet.style.opacity = String(smooth(0.12, 1.1, t));
      garland.canvas.style.opacity = String(smooth(0, 0.12, t));
      if (way < 0 && t <= 0) { gone(); return; }
      // (The other way of laying it out is made ready meanwhile.)
      if (way > 0 && t >= OPEN) {
        way = 0;
        // (The other way of laying it out may have been asked for while it opened.)
        const to = shape, on = form.ring ? "circle" : "layers";
        if (to === on) void forms(on === "layers" ? "circle" : "layers");
        else { shape = on; void change(to); }
      }
    }
    if (field) field.style.overflow = c < 2.3 || way < 0 ? "hidden" : "";
    go_(dt);
    const had = off, there = rest();
    if (had[0] !== there[0] || had[1] !== there[1]) {
      off = had.map((from, i) => (reducedMotion() || Math.abs(there[i] - from) < 0.2 ? there[i] : near(from, there[i], dt, 0.55))) as typeof off;
      look(view.k, view.x + off[0] - had[0], view.y + off[1] - had[1]);
    }
    if (stirred) settle(dt);
    const { ring } = form, came = smooth(0, 1, (c - 0.1) / 2.2), moon = night > 0.5 && t < OPEN ? director.moon() : null;
    let round: [number, number, number, number] = [size[0] / 2, size[1] / 2, 1, 1], shown = 0;
    if (ring) {
      const to = [ring.middle[0] * view.k + view.x, ring.middle[1] * view.k + view.y, (ring.half[0] + ring.thick * 0.2) * view.k, (ring.half[1] + ring.thick * 0.2) * view.k], from = moon ? [moon[0], moon[1], moon[2], moon[2]] : [to[0], to[1], to[2] * 0.5, to[3] * 0.5];
      round = to.map((end, i) => from[i] + (end - from[i]) * came) as typeof round;
      shown = moon ? smooth(0.05, 0.5, t) : smooth(0.5, 1.9, c);
    } else if (moon) { round = [moon[0], moon[1], moon[2], moon[2]]; shown = 1 - smooth(0.2, 1.1, t); }
    garland.draw({ fly: c, grow: c, time, night, view, mood, dim: dim * vines, leaves: (0.3 + 0.7 * Math.max(0, (dim - 0.13) / 0.87)) * vines, one: rule, round, light: (1 - came) * (moon ? 1 : 0), shown, rough: zooming !== null || pinch !== null });
    if (names) names.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.k})`;
    if (signs && !ring) for (const [i, sign] of [...signs.children].entries()) { const { x, y } = form.names[i] ?? { x: 0, y: -999 }; (sign as HTMLElement).style.transform = `translate(${x * view.k + view.x}px, ${y * view.k + view.y}px)`; }
    tagged();
    if (label && at !== null) { const { places } = form, y = places[at * 4 + 1] * view.k + view.y; label.style.transform = `translate(${Math.max(56, Math.min(size[0] - 56, places[at * 4] * view.k + view.x))}px, ${y}px)`; label.style.setProperty("--r", `${Math.max(17, places[at * 4 + 2] * 1.5 * view.k) + 7}px`); label.classList.toggle("low", ring ? y < ring.middle[1] * view.k + view.y : y < 130); }
    if (!ring) { const line = size[1] * 0.45, parts = form.names.filter(({ what }) => what === "part"), i = Math.max(0, parts.findLastIndex(({ y }) => y * view.k + view.y < line)); if (i !== part) part = i; }
    // (The clock runs on from the start of this frame, so the time it took to draw isn't lost.)
    if (!frame && up && (!reducedMotion() || stirred || way || travel || zooming)) frame = requestAnimationFrame(draw);
  }

  // --- names under the flowers, once there is room for them (as in a circuit) ------------------------------------------
  /** How much is written there: nothing, what each is called, and what it is for. */
  let nearer = $state(false), much = $state<0 | 1 | 2>(0), tags = $state.raw<{ i: number; x: number; y: number }[]>([]), plate = $state<HTMLElement>(), tagAt = { k: 0, x: 0, y: 0 };
  const linked = $derived(all && at !== null ? new Set(all.ends[at].flatMap((v) => [all!.vines[v].a, all!.vines[v].b])) : null);
  function tagged() {
    const { k, x, y } = view, still = c === OPEN && !way && !turning && !form!.ring && zooming === null && pinch === null, next = still ? (k >= 2.1 ? 2 : k >= 1.4 ? 1 : 0) : 0;
    if (next !== much) much = next;
    if (k > 1.01 !== nearer) nearer = k > 1.01;
    if (next && (k !== tagAt.k || Math.abs(x - tagAt.x) > size[0] * 0.2 || Math.abs(y - tagAt.y) > size[1] * 0.2)) {
      const { places } = form!, [w, h] = size;
      tagAt = { k, x, y };
      tags = all!.blooms.flatMap((_, i) => { const px = places[i * 4] * k + x, py = places[i * 4 + 1] * k + y; return px > -w * 0.2 && px < w * 1.2 && py > -h * 0.24 && py < h * 1.2 ? [{ i, x: px, y: py + places[i * 4 + 2] * k * 1.02 }] : []; });
    } else if (!still && tags.length && !way && k !== tagAt.k) { tags = []; tagAt.k = 0; }
    if (plate) plate.style.transform = `translate(${x - tagAt.x}px, ${y - tagAt.y}px)`;
  }

  // --- the view: scrolled as any page is, and pinched or wheeled nearer ----------------------------------------------
  let view = { k: 1, x: 0, y: 0 }, set = { left: 0, top: 0 };
  let zooming: { k: number; x: number; y: number } | null = null, pinch: { apart: number; k: number } | null = null, travel: { from: [number, number]; to: [number, number]; t: number; long: number } | null = null;
  /** Which layer is in the middle of the window. */
  let part = $state(0);
  const least = () => (form?.ring ? 1 : Math.min(1, Math.max(0.1, (size[1] - 24) / form!.size[1]))), nearest = () => (form?.ring ? 9 : 3.4);
  /** What of it is in the window, in its own px: from where, and how much. */
  const sight = (): [number, number] => [-view.y / view.k, size[1] / view.k];
  /** Put it at this scale, with its own corner as near there as it goes. */
  function look(k: number, x: number, y: number) {
    if (!form || !field || !room) return;
    const [w, h] = size, long = [form.size[0] * k, form.size[1] * k];
    const left = Math.max(0, Math.min(Math.max(0, long[0] - w), off[0] - x)), top = Math.max(0, Math.min(Math.max(0, long[1] - h), off[1] - y));
    if (k !== view.k || !room.style.width) { room.style.width = `${Math.max(w, long[0])}px`; room.style.height = `${Math.max(h, long[1])}px`; }
    view = { k, x: Math.max(0, (w - long[0]) / 2) + off[0] - left, y: Math.max(0, (h - long[1]) / 2) + off[1] - top };
    field.scrollLeft = left; field.scrollTop = top;
    set = { left: field.scrollLeft, top: field.scrollTop };
  }
  function scrolled() {
    if (!field || !form) return;
    // (The scroll it was just put to comes back rounded.)
    if (Math.abs(field.scrollLeft - set.left) < 1 && Math.abs(field.scrollTop - set.top) < 1) return;
    const { k } = view;
    set = { left: field.scrollLeft, top: field.scrollTop };
    view = { k, x: Math.max(0, (size[0] - form.size[0] * k) / 2) + off[0] - set.left, y: Math.max(0, (size[1] - form.size[1] * k) / 2) + off[1] - set.top };
    moved = true;
    over = null;
    run();
  }
  /** Whether it has been scrolled: then the word on how to use it has done its work. */
  let moved = $state(false);
  const to_ = (k: number, x: number, y: number) => look(k, x - ((x - view.x) / view.k) * k, y - ((y - view.y) / view.k) * k);
  function zoom(by: number, x = size[0] / 2 + off[0], y = form?.ring ? form.ring.middle[1] + off[1] : size[1] / 2, glide = true) {
    const k = Math.max(least(), Math.min(nearest(), (zooming?.k ?? view.k) * by));
    travel = null;
    if (glide && !reducedMotion()) zooming = { k, x, y }; else { zooming = null; to_(k, x, y); }
    run();
  }
  /** Bring a place of its own to a point of the window. */
  function ride(x: number, y: number, px: number, py: number) {
    zooming = null;
    const to: [number, number] = [px - x * view.k, py - y * view.k], far = Math.hypot(to[0] - view.x, to[1] - view.y);
    if (reducedMotion()) { look(view.k, ...to); run(); return; }
    travel = { from: [view.x, view.y], to, t: 0, long: Math.min(1.7, 0.45 + far / 2600) };
    run();
  }
  function go_(dt: number) {
    if (zooming) {
      const by = 1 - Math.exp(-dt * 11), k = view.k + (zooming.k - view.k) * by, end = Math.abs(zooming.k - k) < 0.002 * k;
      to_(end ? zooming.k : k, zooming.x, zooming.y);
      if (end) zooming = null;
    } else if (travel) {
      travel.t = Math.min(1, travel.t + dt / travel.long);
      const e = travel.t < 0.5 ? 4 * travel.t ** 3 : 1 - (-2 * travel.t + 2) ** 3 / 2;
      look(view.k, travel.from[0] + (travel.to[0] - travel.from[0]) * e, travel.from[1] + (travel.to[1] - travel.from[1]) * e);
      if (travel.t === 1) travel = null;
    }
  }
  /** The flower at a point of the window. */
  function flower(x: number, y: number, reach: number) {
    if (!form || c < 2.3) return null;
    const { places } = form, px = (x - view.x) / view.k, py = (y - view.y) / view.k;
    let best: number | null = null, least = Infinity;
    for (let i = 0; i < places.length / 4; i += 1) { const d = Math.hypot(places[i * 4] - px, places[i * 4 + 1] - py) - places[i * 4 + 2]; if (d < least) { least = d; best = i; } }
    return least * view.k < reach ? best : null;
  }
  // (A mouse can also take hold of it and drag. A finger scrolls it by itself.)
  let grip: { x: number; y: number; far: boolean } | null = null;
  function down(event: PointerEvent) { travel = null; if (event.pointerType === "mouse" && !event.button) grip = { x: event.clientX, y: event.clientY, far: false }; }
  function move(event: PointerEvent) {
    if (event.pointerType === "touch") return;
    if (!event.buttons) grip = null;
    if (!grip) { if (here && !turning) over = flower(event.clientX, event.clientY, 3); return; }
    const dx = event.clientX - grip.x, dy = event.clientY - grip.y;
    if (!grip.far && Math.hypot(dx, dy) < 6) return;
    if (!grip.far) field?.setPointerCapture(event.pointerId);
    look(view.k, view.x + dx, view.y + dy);
    moved = true;
    grip = { x: event.clientX, y: event.clientY, far: true };
    run();
  }
  let dragged = false;
  function letGo() { dragged = grip?.far ?? false; grip = null; }
  function press(event: MouseEvent) {
    if (dragged || !here || turning) { dragged = false; return; }
    const touch = matchMedia("(hover: none)").matches, next = flower(event.clientX, event.clientY, touch ? 24 : 5);
    moved = true;
    if (touch) over = null;
    if (next === null || next === kept) kept = null; else { kind = null; keep(next); }
  }
  /** Keep one, and see that its card doesn't lie over it. */
  async function keep(next: number) {
    kept = next;
    await tick();
    if (wide || !form || !card || form.ring && lying) return;
    const { places } = form, y = places[next * 4 + 1] * view.k + view.y, foot = card.getBoundingClientRect().top;
    if (y > foot - 46 || y < 160) ride(places[next * 4], places[next * 4 + 1], places[next * 4] * view.k + view.x, 140 + (foot - 140) * 0.5);
  }
  /** Another flower, from the card: the view goes along the vines to it. */
  async function go(to: number) {
    kept = to;
    if (!form) return;
    await tick();
    const { places } = form, x = places[to * 4] * view.k + view.x, y = places[to * 4 + 1] * view.k + view.y, foot = wide || !card || form.ring && lying ? size[1] : card.getBoundingClientRect().top, head = wide ? 70 : 150;
    if (x < 30 || y < head || x > size[0] - 30 || y > foot - 50) ride(places[to * 4], places[to * 4 + 1], view.k > 1.02 ? size[0] / 2 : x, head + (foot - head) * 0.45);
  }
  function jump(to: number) { if (!form) return; const sign = form.names.filter(({ what }) => what === "part")[to]; moved = true; ride(sign.x, sign.y, size[0] / 2, wide ? 62 : brow()); }
  function key(event: KeyboardEvent) {
    if (!up) return;
    const { key } = event, by = key === "ArrowRight" ? 1 : key === "ArrowLeft" ? -1 : 0, pages: Record<string, number> = { ArrowDown: 0.16, ArrowUp: -0.16, PageDown: 0.85, PageUp: -0.85, " ": 0.85, Home: -99, End: 99 };
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (key === "Escape") { if (kept !== null || kind !== null) kept = kind = null; else close(); }
    else if (by && all) void go(((at ?? 0) + by + all.blooms.length) % all.blooms.length);
    else if (key in pages) { if (key === " " && (event.target as HTMLElement).closest("button")) return; field?.scrollBy({ top: pages[key] * size[1], behavior: reducedMotion() ? "auto" : "smooth" }); }
    else if (key === "+" || key === "=") zoom(1.4);
    else if (key === "-") zoom(1 / 1.4);
    else if (key === "0") zoom(1 / (zooming?.k ?? view.k));
    else if (key === "Tab") { stayIn(root!, event); return; }
    else { if (/^[a-z/]$/.test(key)) event.stopPropagation(); return; }
    event.preventDefault();
    event.stopPropagation();
  }
  $effect(() => {
    const on = field;
    if (!on) return;
    const wheel = (event: WheelEvent) => { travel = null; if (!event.ctrlKey && !form?.ring) return; event.preventDefault(); zoom(Math.exp(-event.deltaY * (event.ctrlKey ? 0.01 : 0.0022)), event.clientX, event.clientY, !event.ctrlKey); };
    const apart = ({ touches: [a, b] }: TouchEvent) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    const touch = (event: TouchEvent) => { if (event.touches.length !== 2) { pinch = null; return; } if (event.cancelable) event.preventDefault(); travel = zooming = null; pinch = { apart: apart(event), k: view.k }; };
    const spread = (event: TouchEvent) => { if (!pinch || event.touches.length !== 2) return; if (event.cancelable) event.preventDefault(); const [a, b] = event.touches; to_(Math.max(least(), Math.min(nearest(), pinch.k * (apart(event) / pinch.apart))), (a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2); moved = true; run(); };
    const lift = (event: TouchEvent) => { if (event.touches.length < 2 && pinch) { pinch = null; run(); } };
    // (Safari on a Mac tells of a pinch on the trackpad in its own way.)
    let from = 1;
    const gesture = (event: Event) => { event.preventDefault(); if (pinch) return; const { scale, clientX, clientY } = event as Event & { scale: number; clientX: number; clientY: number }; if (event.type === "gesturestart") from = view.k; else { to_(Math.max(least(), Math.min(nearest(), from * scale)), clientX, clientY); run(); } };
    on.addEventListener("wheel", wheel, { passive: false });
    on.addEventListener("touchstart", touch, { passive: false }); on.addEventListener("touchmove", spread, { passive: false }); on.addEventListener("touchend", lift); on.addEventListener("touchcancel", lift);
    if (!("ontouchstart" in window)) { on.addEventListener("gesturestart", gesture); on.addEventListener("gesturechange", gesture); }
  });
  onMount(() => {
    let waits = 0;
    const resize = () => { clearTimeout(waits); waits = window.setTimeout(() => void fit(), 120); };
    const fit = async () => {
      if (!up || !garland || !form || turning) { if (turning) resize(); return; }
      const at = sight()[0] / form.size[1], [w, h] = [innerWidth, innerHeight];
      flushSync(() => { size = [w, h]; });
      const next = await forms(form.ring ? "circle" : "layers");
      if (!up || w !== innerWidth || h !== innerHeight) return;
      garland.resize(w, h);
      form = next;
      off = rest();
      room!.style.width = "";
      look(1, off[0], form.ring ? off[1] : -at * form.size[1]);
      travel = zooming = null;
      garland.lay(form, ...sight());
      garland.forget();
      take();
      run();
    };
    const wake = () => { if (!document.hidden) run(); };
    addEventListener("resize", resize);
    document.addEventListener("visibilitychange", wake);
    return () => { removeEventListener("resize", resize); document.removeEventListener("visibilitychange", wake); if (up) gone(); garland?.destroy(); garland = making = null; };
  });

  // --- the names round the garland ----------------------------------------------------------------------------------
  /** The two halves of the garland's outside: over the top with the clock, and under the foot against it, so that all of it reads upright. */
  const arcs = $derived.by(() => {
    if (!form?.ring) return null;
    const { middle: [x, y], half: [a, b], thick } = form.ring, path = (out: number, over: 0 | 1) => { const [rx, ry] = [a + thick / 2 + out, b + thick / 2 + out]; return `M ${x - rx} ${y} A ${rx} ${ry} 0 0 ${over} ${x + rx} ${y}`; };
    return { over: path(12, 1), under: path(23, 0), foot: y };
  });
  /** How far along its half a point stands, 0 to 1 from the left. */
  function along(x: number, y: number) {
    const { middle, half: [a, b] } = form!.ring!, upto = Math.PI - Math.abs(Math.atan2((y - middle[1]) / b, (x - middle[0]) / a)), N = 90;
    let sum = 0, part = 0;
    for (let i = 0; i < N; i += 1) { const turn = ((i + 0.5) / N) * Math.PI, step = Math.hypot(a * Math.sin(turn), b * Math.cos(turn)); sum += step; if (turn < upto) part += step; }
    return part / sum;
  }
  const tally = $derived(all ? KINDS.map((_, k) => all!.blooms.filter((of) => of.kind === k).length) : []);
  const count = (n: number) => n.toLocaleString("en-US");
  function sort(which: number) { kept = null; kind = kind === which ? null : which; }
</script>

<svelte:window onkeydowncapture={key} />

{#snippet turns()}
  <div class="shapes" role="group" aria-label="How it is laid out">
    {#each SHAPES as { id, name, tip } (id)}<button type="button" aria-pressed={shape === id} data-tip={hovers ? tip : undefined} onclick={() => change(id)}>{name}</button>{/each}
  </div>
{/snippet}
{#snippet map()}
  <div class="map">
    <nav class:off={shape === "circle"} inert={shape === "circle"} aria-label="Layers of the model">
      {#each [0, 1] as layer (layer)}<button type="button" aria-current={part === layer ? "true" : undefined} aria-label="Go to layer {layer}" onclick={() => jump(layer)}>{wide ? `Layer ${layer}` : `L${layer}`}</button>{/each}
    </nav>
    <div role="group" aria-label="Sorts of neurons">
      {#each VIEWS as { view, name, tip }, v (view)}<button type="button" aria-pressed={kind === v + 6} class:dim={kind !== null && kind !== v + 6} data-tip={hovers ? tip : undefined} onclick={() => sort(v + 6)}><Mark kind={5} {view} size={17} />{name}</button>{/each}
    </div>
  </div>
{/snippet}

{#if up && all}
  <div class="whole" class:here class:wide class:round={shape === "circle"} role="dialog" aria-modal="true" aria-label="The whole model" tabindex="-1" bind:this={root} use:tips>
    <div class="sheet" bind:this={sheet}></div>
    <!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
    <div class="field" data-leaf bind:this={field} onscroll={scrolled} onclick={press} onpointerdown={down} onpointermove={move} onpointerup={letGo} onpointercancel={letGo} onpointerleave={() => { over = null; }}><div bind:this={room}></div></div>
    {#if form && arcs}
      <svg class="names" width={size[0]} height={size[1]} aria-hidden="true">
        <defs><path id="whole-over" d={arcs.over} /><path id="whole-under" d={arcs.under} /></defs>
        <g bind:this={names}>
          {#each form.names as { x, y, text, layer }, nth (text)}
            <text style:--nth={nth} class:quiet={one !== null && one.layer !== layer}><textPath href={y > arcs.foot ? "#whole-under" : "#whole-over"} startOffset="{along(x, y) * 100}%" text-anchor="middle">{wide ? text : text.replace("Layer ", "L").replace("head ", "H").replace(",", "")}</textPath></text>
          {/each}
        </g>
      </svg>
    {:else if form}
      <div class="signs" bind:this={signs} aria-hidden="true">
        {#each form.names as { text, what }, nth (nth)}<span class={what} style:--nth={Math.min(nth, 6)}><b>{text}</b></span>{/each}
      </div>
    {/if}
    {#if tags.length && all}
      <div class="tags" class:full={much === 2} class:on={much > 0} aria-hidden="true" bind:this={plate}>
        {#each tags as { i, x, y } (i)}{@const of = all.blooms[i]}<span style:left="{x}px" style:top="{y}px" class:quiet={i === at || linked !== null && !linked.has(i)}><b>{nameOf(of.unit)}</b>{#if much === 2}{" "}{beds.have[of.view]!.ones[of.f].title}{/if}</span>{/each}
      </div>
    {/if}
    {#if one}
      <span class="label" bind:this={label}><span>{nameOf(one.unit)}{#if gloss(one.token)}<b lang="zh-Hant">{written(one.token)}</b>{/if}</span></span>
    {/if}

    {#if wide}<div class="mist" class:thick={nearer} aria-hidden="true"></div>{/if}
    <header data-leaf bind:this={bar}>
      <h2>The whole model</h2>
      <div class="tools">
        {#if !wide}{@render turns()}{/if}
        <span class="zoom"><IconButton icon="minus" label="Zoom out" onclick={() => zoom(1 / 1.5)} /><IconButton icon="plus" label="Zoom in" onclick={() => zoom(1.5)} /></span>
        <IconButton icon="close" label="Back to the tree" onclick={close} />
      </div>
      {#if !wide}{@render map()}{/if}
    </header>
    {#if wide}
      <div class="about" data-leaf>
        <p>All {count(all.blooms.length)} of Daughter’s neurons, and a vine for each of the {count(all.vines.length)} strongest links between them. {shape === "layers" ? "It runs from top to bottom, with linked neurons close together." : "It runs clockwise from the foot."} The thicker a vine, the larger its share.</p>
        <ul class="lines">
          <li><i></i>From an MLP neuron</li><li><i class="vine"></i>From attention</li><li><i class="against"></i>Pushes against</li>
        </ul>
        {@render turns()}
        {@render map()}
      </div>
      <ul class="roles" data-leaf aria-label="What they are for">
        {#each KINDS as { name, note }, k (name)}
          <li><button type="button" aria-pressed={kind === k} class:dim={kind !== null && kind !== k} data-tip={hovers ? note : undefined} onclick={() => sort(k)}><Mark kind={k} size={18} />{name} <span>{tally[k]}</span></button></li>
        {/each}
      </ul>
    {/if}

    <aside class="card" class:empty={!one} data-leaf aria-live="polite" bind:this={card}>
      {#if one && at !== null}
        <Swap key={String(at)}>
          <div class="inside" style:--by-day={KINDS[one.kind].ink[0]} style:--by-night={KINDS[one.kind].ink[1]}>
            <p class="id"><Mark kind={one.kind} size={18} view={one.view} />{nameOf(one.unit)}</p>
            <p class="title">{beds.have[one.view]!.ones[one.f].title}</p>
            <div class="lists">
              {#each lists as { title, tip, rows } (title)}
                <div>
                  <h3 data-tip={tip}>{title} <span>{rows.length}</span></h3>
                  {#each rows.slice(0, show) as { to, value } (to)}
                    {@const of = all.blooms[to]}
                    <button type="button" class="row" onclick={() => go(to)} data-tip={hovers ? beds.have[of.view]!.ones[of.f].title : undefined}><Mark kind={of.kind} view={of.view} />{nameOf(of.unit)}<i style:--much={Math.abs(value) / Math.abs(rows[0].value)}></i><span>{value < 0 ? "−" : ""}{percent(Math.abs(value))}</span></button>
                  {/each}
                </div>
              {/each}
            </div>
            <button type="button" class="open" onclick={() => visit(one.view, one.unit.layer, one.unit.index)}>Open {nameOf(one.unit)}</button>
          </div>
        </Swap>
      {:else if wide || !moved}
        <p class="hint"><span class="fine">Point at a flower to light its vines, and press it to keep them lit.</span><span class="coarse">Touch a flower to light its vines.</span></p>
      {/if}
    </aside>
  </div>
{/if}

<style>
  .whole { position: fixed; inset: 0; z-index: 40; overflow: hidden; outline: none; color: var(--ink); font: var(--type-small); }
  .sheet { position: absolute; inset: 0; background: var(--paper); opacity: 0; }
  .whole > :global(canvas) { position: absolute; inset: 0; width: 100%; height: 100%; }
  .field { position: absolute; inset: 0; overflow: auto; overscroll-behavior: contain; touch-action: pan-x pan-y; scrollbar-width: thin; scrollbar-color: color-mix(in srgb, var(--ink3) 45%, transparent) transparent; -webkit-tap-highlight-color: transparent; }
  .signs { position: absolute; inset: 0; pointer-events: none; overflow: hidden; }
  /* (An iPhone draws nothing that is fixed behind its address bar: it goes into the paper there, and isn't cut off.) */
  @media (hover: none) { .here .field::after { content: ""; position: fixed; inset: auto 0 0; height: 30px; background: linear-gradient(transparent, var(--paper)); pointer-events: none; } }
  .signs span { position: absolute; left: 0; top: 0; }
  .signs b { position: absolute; translate: -50% -50%; white-space: nowrap; opacity: 0; transition: opacity .3s var(--soak); }
  .here .signs b { opacity: 1; transition: opacity .9s calc(1.2s + var(--nth) * .2s) var(--soak); }
  .part b { padding: 5px 14px 6px; border-radius: 17px 20px 16px 21px / 20px 17px 21px 16px; background: color-mix(in srgb, var(--paper) 74%, transparent); -webkit-backdrop-filter: blur(9px); backdrop-filter: blur(9px); box-shadow: 0 0 0 1px color-mix(in srgb, var(--line) 60%, transparent); color: var(--ink); font: 400 19px/26px var(--serif); }
  .names { position: absolute; inset: 0; pointer-events: none; overflow: visible; }
  .names text { fill: var(--ink3); font: italic 400 17px var(--serif); opacity: 0; transition: opacity .3s var(--soak), fill .5s var(--soak); }
  .here .names text { opacity: 1; transition: opacity 1.1s calc(1.9s + var(--nth) * .13s) var(--soak), fill .5s var(--soak); }

  .tags { position: absolute; inset: 0; pointer-events: none; opacity: 0; transition: opacity .25s; }
  .tags.on { opacity: 1; }
  .tags span { position: absolute; translate: -50% 0; max-width: 118px; padding: 0 4px 1px; border-radius: 6px; background: color-mix(in srgb, var(--paper) 80%, transparent); color: var(--ink2); font: 400 12px/14px var(--serif); text-align: center; text-wrap: balance; white-space: nowrap; transition: opacity .35s; animation: come .4s var(--soak); }
  .tags.full span { display: -webkit-box; width: 118px; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; white-space: normal; }
  .tags b { color: var(--ink); font-weight: 400; }
  .tags .quiet { opacity: 0; }
  /* What is written at the sides stays on plain paper, however near the flowers are brought. */
  .mist { position: absolute; inset: 0; pointer-events: none; opacity: 0; background: linear-gradient(90deg, var(--paper) 306px, transparent 372px, transparent calc(100% - 378px), var(--paper) calc(100% - 312px)); transition: opacity .35s; }
  .mist.thick { opacity: 1; }
  .label { position: absolute; left: 0; top: 0; pointer-events: none; }
  .label span { position: absolute; left: 0; bottom: var(--r, 20px); translate: -50% 0; padding: 2px 8px 3px; border-radius: 8px; background: color-mix(in srgb, var(--paper) 72%, transparent); -webkit-backdrop-filter: blur(7px); backdrop-filter: blur(7px); box-shadow: 0 0 0 1px color-mix(in srgb, var(--line) 60%, transparent); color: var(--ink); font: var(--type-meta); white-space: nowrap; animation: come .35s .1s var(--soak) both; }
  .label:global(.low) span { bottom: auto; top: var(--r, 20px); }
  .label b { margin-left: 7px; font: 400 17px/1 var(--chinese); }
  @keyframes come { from { opacity: 0; } }

  header, .about, .roles, .card { position: absolute; opacity: 0; transition: opacity .28s var(--soak); }
  .here :is(header, .about, .roles, .card) { opacity: 1; transition: opacity 1s 1.5s var(--soak); }
  .here .about { transition-delay: 1.75s; }
  .here .roles { transition-delay: 2s; }
  .here .card { transition-delay: 2.6s; }
  header { inset: 0 0 auto; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 4px 12px; padding: 10px max(12px, env(safe-area-inset-right)) 18px max(18px, env(safe-area-inset-left)); background: linear-gradient(var(--paper) calc(100% - 18px), transparent); }
  header .map { flex: 1 0 100%; margin: 0 -4px 0 -8px; }
  h2 { margin: 0; font: 400 21px/30px var(--serif); letter-spacing: -.01em; white-space: nowrap; }
  .tools, .zoom { display: flex; align-items: center; gap: 4px; }
  .zoom { margin-right: 6px; }
  @media (max-width: 699px) { .zoom { display: none; } }
  @media (max-width: 400px) { h2 { font-size: 18px; } header .shapes button { padding: 0 10px; } }
  /* (On the smallest phones there is no room for all of it beside the heading: the way out stays there, and the rest goes under.) */
  @media (max-width: 343px) { .tools { display: contents; } .tools > :global(:last-child) { order: 1; } .shapes { order: 2; } header .map { order: 3; } }
  p { margin: 0; }
  ul { margin: 0; padding: 0; list-style: none; }
  .shapes { display: flex; width: fit-content; padding: 3px; border-radius: 17px 20px 16px 21px / 20px 17px 21px 16px; background: var(--wash2); }
  .shapes button { height: 30px; padding: 0 13px; border: 0; border-radius: 14px 17px 13px 18px / 17px 14px 18px 13px; background: none; color: var(--ink2); font: var(--type-small); cursor: pointer; transition: background-color .35s var(--soak), color .35s; }
  .shapes [aria-pressed="true"] { background: var(--paper); color: var(--ink); box-shadow: 0 1px 3px color-mix(in srgb, var(--ink) 14%, transparent); }
  .map { display: flex; align-items: center; justify-content: space-between; gap: 2px 14px; }
  .map > * { display: flex; gap: 2px; }
  .map nav { transition: opacity .35s; }
  .map .off { opacity: 0; }
  .map button { display: inline-flex; align-items: center; gap: 5px; height: 34px; padding: 0 8px; border: 0; border-radius: 10px; background: none; color: var(--ink2); font: var(--type-small); cursor: pointer; transition: background-color .35s var(--soak), color .35s, opacity .3s; }
  .map :is([aria-current], [aria-pressed="true"]) { background: var(--wash2); color: var(--ink); }
  @media (hover: hover) { .map button:hover { background: var(--wash); } }
  @media (max-width: 374px) { .map { gap: 2px 4px; } .map button { gap: 3px; padding: 0 5px; } }
  .lines { display: grid; gap: 4px; margin: 14px 0 18px; color: var(--ink2); }
  .lines li { display: flex; align-items: center; gap: 9px; }
  .lines i { flex: none; width: 22px; height: 4px; border-radius: 2px 1px 1px 2px; background: var(--wood); }
  .lines .vine { background: var(--leaf); }
  .lines .against { height: 2px; background: repeating-linear-gradient(90deg, var(--ink3) 0 4px, transparent 4px 8px); }
  .roles button { display: inline-flex; align-items: center; gap: 8px; height: 32px; padding: 0 10px 0 8px; margin-left: -8px; border: 0; border-radius: 16px; background: none; color: var(--ink2); font: var(--type-small); cursor: pointer; transition: background-color .2s, opacity .3s; }
  .roles button span { color: var(--ink3); }
  .roles button[aria-pressed="true"] { background: var(--wash2); color: var(--ink); }
  .dim { opacity: .5; }
  @media (hover: hover) { .roles button:hover { background: var(--wash); } }

  .card { inset: auto 0 0; padding: 12px max(20px, env(safe-area-inset-right)) max(14px, env(safe-area-inset-bottom)) max(20px, env(safe-area-inset-left)); background: linear-gradient(transparent, var(--paper) 18px); }
  .card.empty { pointer-events: none; }
  .inside { display: grid; gap: 4px; }
  .id { display: flex; align-items: center; gap: 7px; color: var(--ink2); font: var(--type-meta); }
  .title { font: 400 19px/25px var(--serif); text-wrap: balance; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .lists { display: grid; grid-template-columns: repeat(auto-fit, minmax(118px, 1fr)); gap: 4px 18px; margin-top: 4px; }
  h3 { width: fit-content; margin: 0 0 2px; color: var(--ink3); font: var(--type-meta); cursor: help; }
  .row { display: flex; align-items: center; gap: 6px; width: calc(100% + 12px); height: 27px; margin: 0 -6px; padding: 0 6px; border: 0; border-radius: 7px; background: none; color: var(--ink); font: var(--type-meta); text-align: left; cursor: pointer; }
  .row i { flex: 1 1 auto; max-width: 72px; height: 4px; margin-left: auto; border-radius: 2px; background: linear-gradient(90deg, var(--leaf) calc(var(--much) * 100%), var(--wash2) 0); }
  .row span { min-width: 34px; color: var(--ink2); text-align: right; }
  @media (hover: hover) { .row:hover { background: var(--wash); } }
  .open { justify-self: start; height: 36px; margin-top: 8px; padding: 0 16px; border: 0; border-radius: 13px 16px 12px 17px / 16px 13px 17px 12px; background: var(--by-day); color: #fff9f0; font: var(--type-control); cursor: pointer; transition: background-color .4s; }
  .hint { color: var(--ink3); text-align: center; text-wrap: balance; }
  .coarse { display: none; }
  @media (hover: none) { .fine { display: none; } .coarse { display: inline; } }
  @media (max-width: 1179px) { .row i { display: none; } .row span { margin-left: auto; } }
  /* A phone on its side is low and broad: the heading is one row there, and a card has its links beside its name. */
  @media (max-width: 1179px) and (max-height: 480px) {
    .inside { grid-template-columns: repeat(2, minmax(0, 1fr)); grid-template-rows: repeat(2, auto) minmax(0, 1fr); column-gap: 36px; }
    .inside .lists { grid-area: 1 / 2 / span 3 / auto; margin-top: 0; }
  }
  /* (And beside the circle, which moves over for it.) */
  @media (min-width: 660px) and (max-width: 1179px) and (max-height: 480px) {
    .round .card:not(.empty) { inset: 56px 0 0 auto; overflow-y: auto; scrollbar-width: none; display: grid; align-content: safe center; width: calc(284px + max(20px, env(safe-area-inset-right))); padding-left: 0; background: none; }
    .round .inside { grid-template: none; }
    .round .inside .lists { grid-area: auto; margin-top: 4px; }
  }
  @media (min-width: 660px) and (max-width: 1179px) and (max-height: 480px) { header .map { flex: 0 1 auto; order: 1; margin: 0 8px 0 auto; } .tools { order: 2; } .zoom { display: none; } }
  @media (min-width: 660px) and (max-width: 740px) and (max-height: 480px) { h2 { font-size: 18px; } header .shapes button { padding: 0 9px; } header .map { gap: 2px 6px; margin-right: 0; } header .map button { padding: 0 6px; } }

  .wide header { padding: 20px 24px 0 32px; background: none; pointer-events: none; }
  .wide header :global(button) { pointer-events: auto; }
  .wide h2 { font: 400 34px/42px var(--serif); letter-spacing: -.02em; }
  .wide .about { left: 32px; top: 74px; width: 262px; color: var(--ink2); font: 400 17px/26px var(--serif); text-wrap: pretty; }
  .wide .lines { font: var(--type-small); }
  .wide .map { display: grid; justify-content: start; margin: 12px 0 0 -8px; }
  .wide .roles { display: grid; gap: 2px; left: 32px; bottom: 26px; }
  .wide .card { inset: auto 24px 26px auto; width: 274px; padding: 0; background: none; }
  .wide .inside { gap: 8px; }
  .wide .title { font-size: 21px; line-height: 28px; -webkit-line-clamp: 4; line-clamp: 4; }
  .wide .lists { grid-template-columns: minmax(0, 1fr); gap: 10px; }
  .wide .hint { padding: 0; text-align: left; }
  /* (In a low window there is room for what can be pressed, and not for this too.) */
  @media (max-height: 720px) { .wide .lines { display: none; } .wide .about :global(.shapes) { margin-top: 14px; } }
  @media (prefers-reduced-motion: reduce) { .whole *, .here :is(header, .about, .roles, .card), .here .names text { transition-duration: .01s; transition-delay: 0s; animation-duration: .01s; } }
</style>
