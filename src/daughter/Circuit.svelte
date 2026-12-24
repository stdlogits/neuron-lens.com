<script lang="ts">
  // The chosen neuron's circuit, drawn as part of the tree: what drives it above, what it drives below, each link a branch
  // as thick as its share. An MLP neuron is its own blossom on brown wood; a neuron of attention is its flower on the vine, on a
  // green stem that winds; and a head, where one stands for all its neurons, is a leaf. It keeps the site's own graph's ways
  // (explorer/graph): the same views, reach and lists, a mark opens its unit, and full screen holds every title. What
  // stays from one circuit to the next travels to its new place, and the rest folds up or grows in, so moving along a
  // circuit is one movement; opening it full screen is the same movement again, out of the page.
  import { flushSync, onMount, tick, untrack } from "svelte";
  import { IconButton, Meter, MorphText, Segmented, Swap, Tabs, hideTip, reducedMotion, showTip } from "@stdlogits/logprob";
  import { theme } from "../lib/theme";
  import { percent } from "../lib/data";
  import { beds, isSide, type Side, type View } from "./beds.svelte";
  import { drivenBy, firesWith, keyOf, letterOf, nameOf, ofToken, once, pairsWith, says, seat, sources, spread, steeredBy, targets, trace, unitOf, viewOf, type Edge, type Mode, type Node, type Place, type Reach, type Row, type Seating, type Unit } from "./circuit";
  import { BLOOM, director } from "./director.svelte";
  import { tintTip } from "./kinds";
  import { gloss, neuron, type Part } from "./neurons";
  import { written } from "./paint";
  import { reading } from "./reading.svelte";
  import { stayIn } from "./focus";
  import Mark from "./Mark.svelte";

  let { view: of, flower, open }: { view: View; flower: number; open: (view: View, layer: number, index: number) => void } = $props();
  const one = $derived(beds.have[of]!.ones[flower]);
  const own = $derived(unitOf(of, one.layer, one.index));

  let mode = $state<Mode>("context"), reach = $state<Reach>("near"), part = $state<Part>("v");
  /** A head put at the centre in the neuron's place, until another neuron is chosen. */
  let around = $state.raw<Unit | null>(null);
  $effect(() => { void own; untrack(() => { around = null; }); });
  const centre = $derived<Unit>(around ?? own);
  const isHead = $derived(centre.kind === "head");
  /** A Q or K neuron steers what it leads to: its shares are of all that it steers, and not of what they fire. */
  const looks = $derived(centre.kind === "q" || centre.kind === "k");
  const shownMode = $derived<Mode>(centre.kind === "neuron" ? mode : "context");
  /** A choice of connections, for an MLP neuron, or of a head's inputs. */
  const choice = $derived(isHead ? "part" : centre.kind === "neuron" ? "mode" : null);
  const circuit = $derived.by(() => { void beds.attention; return trace(centre, shownMode, reach, part); });
  // (An MLP neuron's circuit has OV neurons in it too, and a character's everything that is its own.)
  $effect(() => { void beds.load("ov").catch(() => {}); if (of === "tokens") void beds.load("tokens").catch(() => {}); });
  const MODES = [{ value: "context" as const, label: "In context", hint: "In its verse" }, { value: "with" as const, label: "Fires with", hint: "Active with it" }];
  const REACHES = [{ value: "near" as const, label: "Near", hint: "Strongest links" }, { value: "far" as const, label: "Far", hint: "Until faint" }, { value: "all" as const, label: "All", hint: "Every link" }];
  const PARTS = [{ value: "v" as const, label: "Value", hint: "What it copies" }, { value: "q" as const, label: "Query", hint: "Sets where it looks" }, { value: "k" as const, label: "Key", hint: "What it looks at" }];

  const signed = (value: number) => `${value < 0 ? "−" : ""}${percent(Math.abs(value))}`;
  const PART = { v: "value", q: "query", k: "key" };

  // --- where everything is, and where it is going -------------------------------------------------------------------
  interface Spot { node: Node; at: Place; from: [number, number, number, number]; to: [number, number, number, number]; now: [number, number, number, number]; begins: number; takes: number }
  interface Bough { edge: Edge; from: [number, number]; to: [number, number]; now: [number, number]; begins: number; takes: number }
  let spots = new Map<string, Spot>(), boughs = new Map<string, Bough>();
  let shown = $state.raw<Spot[]>([]);
  let full = $state(false), closing = $state(false);
  let box = $state<HTMLElement>(), field = $state<HTMLElement>(), canvas = $state<HTMLCanvasElement>(), sheet = $state<HTMLElement>(), top = $state<HTMLElement>();
  let width = $state(0), layers = $state.raw<Seating["layers"]>([]);
  const TALL = 600;
  const elements = new Map<string, HTMLElement>();
  const EASE = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2);
  let frame = 0, lit = $state<string | null>(null);
  /** The full-screen view, moved like a map: how large, and how far across and down. */
  let view = { k: 1, x: 0, y: 0 }, goal: typeof view | null = null;
  /** Where that view starts from: the whole circuit if its titles can still be read, or else its middle. */
  let home = view, seating: Seating | null = null;
  function begin(): typeof view {
    const bar = top?.offsetHeight ?? 76, room = innerHeight - bar;
    seating = spread(circuit, innerWidth, room);
    const { width: w, height: h, places } = seating, k = w < 1080 ? innerWidth / w : Math.max(0.74, Math.min(1, innerWidth / w, room / h)), at = places.get(keyOf(centre))!;
    return { k, x: innerWidth / 2 - at.x * k, y: h * k <= room ? bar + (room - h * k) / 2 : Math.max(innerHeight - h * k, Math.min(bar, bar + room * 0.55 - at.y * k)) };
  }

  const area = () => (full ? [innerWidth, innerHeight] : [width, TALL]) as [number, number];
  /** Send everything to its place for this circuit; from where the last one left it. */
  function arrange(quick = false) {
    if (!width) return;
    const now = performance.now(), still = quick || reducedMotion(), first = !spots.size;
    if (full && !closing) {
      const same = view === home && !goal;
      home = begin();
      if (still || same && !opened) view = home, goal = null; else goal = home;
      opened = true;
    }
    const seated = full && !closing ? seating! : seat(circuit, width, TALL), { places } = seated;
    if (!full || closing) layers = seated.layers;
    if (closing && box) { const to = box.getBoundingClientRect(); for (const at of places.values()) { at.x += to.left; at.y += to.top; } }
    const next = new Map<string, Spot>(), hub = places.get(keyOf(centre))!;
    for (const node of circuit.nodes) {
      const at = places.get(node.key)!, kept = spots.get(node.key), to: Spot["to"] = [at.x, at.y, at.r, 1];
      // A new one opens where it stands, a little after the branch to it has set out.
      const wait = kept || first && still ? 0 : (first ? 120 : 240) + Math.min(420, Math.hypot(at.x - hub.x, at.y - hub.y) * 0.7);
      const from: Spot["from"] = kept ? [...kept.now] : [at.x + (hub.x - at.x) * 0.06, at.y + (hub.y - at.y) * 0.06, at.r, 0];
      next.set(node.key, { node, at, from, to: still ? to : to, now: still ? [...to] : from, begins: now + (still ? -1e4 : wait), takes: kept ? 760 : 560 });
    }
    for (const [key, spot] of spots) if (!next.has(key) && spot.now[3] > 0.02) next.set(key, { ...spot, from: [...spot.now], to: [spot.now[0], spot.now[1], spot.now[2], 0], begins: now, takes: 260 });
    const links = new Map<string, Bough>(), fine = Math.min(1, Math.sqrt(16 / circuit.edges.length));
    for (const edge of circuit.edges) {
      const kept = boughs.get(edge.key), wide_ = edge.from.startsWith("reads") || edge.to.startsWith("writes") ? 0.5 + edge.flow * 0.8 : 1 + 4.6 * fine * Math.sqrt(edge.flow);
      links.set(edge.key, { edge, from: kept ? [...kept.now] : [0, wide_], to: [1, wide_], now: still ? [1, wide_] : kept ? kept.now : [0, wide_], begins: now + (still ? -1e4 : kept ? 0 : first ? 0 : 160), takes: 700 });
    }
    for (const [key, bough] of boughs) if (!links.has(key) && bough.now[0] > 0.02) links.set(key, { ...bough, from: [...bough.now], to: [0, bough.now[1]], begins: now, takes: 300 });
    spots = next;
    boughs = links;
    shown = [...next.values()].filter((spot) => spot.to[3] > 0);
    run();
  }
  const run = () => { if (!frame) frame = requestAnimationFrame(draw); };

  const tones = { day: ["#5b4a3b", "#726d63", "#322f29", "#687957"], night: ["#8d807b", "#8a8790", "#ece4d4", "#93a283"] };
  /** Whether a link is attention's: from one of its neurons, or into one. */
  const vine = (...ends: Node[]) => ends.some(({ kind }) => kind === "head" || isSide(viewOf(kind)!));
  /** How much of each mark and branch shows while another is looked at. They fade to it, and back. */
  const fades = new Map<string, number>();
  let drawn = 0;
  function draw(time: number) {
    frame = 0;
    const ctx = canvas?.getContext("2d");
    if (!ctx || !canvas) return;
    const [wide, tall] = area(), sharp = Math.min(2, devicePixelRatio || 1);
    if (canvas.width !== Math.round(wide * sharp) || canvas.height !== Math.round(tall * sharp)) { canvas.width = Math.round(wide * sharp); canvas.height = Math.round(tall * sharp); }
    let moving = false;
    // (One in the lists may not be drawn. Pointed at there, it leaves the drawing as it is.)
    const near = lit === null || !circuit.nodes.some(({ key: one }) => one === lit) ? null : new Set([lit, ...circuit.edges.flatMap(({ from, to }) => (from === lit ? [to] : to === lit ? [from] : []))]);
    const by = reducedMotion() ? 1 : 1 - Math.exp(-Math.max(8, Math.min(34, time - drawn)) / 70);
    drawn = time;
    const fade = (key: string, to: number) => {
      const had = fades.get(key) ?? 1, now = Math.abs(to - had) < 0.01 ? to : had + (to - had) * by;
      if (now !== to) moving = true;
      if (now === 1) fades.delete(key); else fades.set(key, now);
      return now;
    };
    if (goal) {
      const some = 0.2;
      view = { k: view.k + (goal.k - view.k) * some, x: view.x + (goal.x - view.x) * some, y: view.y + (goal.y - view.y) * some };
      if (Math.abs(goal.x - view.x) + Math.abs(goal.y - view.y) < 0.3 && Math.abs(goal.k - view.k) < 0.002) { view = goal; goal = null; } else moving = true;
    }
    for (const list of [spots, boughs] as Map<string, { begins: number; takes: number; from: number[]; to: number[]; now: number[] }>[]) for (const [key, one] of list) {
      const t = Math.max(0, Math.min(1, (time - one.begins) / one.takes)), eased = EASE(t);
      one.now = one.from.map((from, i) => from + (one.to[i] - from) * eased);
      if (t < 1) moving = true;
      else if (list === (spots as unknown) ? one.to[3] === 0 : one.to[0] === 0) list.delete(key);
    }
    ctx.setTransform(sharp, 0, 0, sharp, 0, 0);
    ctx.clearRect(0, 0, wide, tall);
    ctx.setTransform(sharp * view.k, 0, 0, sharp * view.k, sharp * view.x, sharp * view.y);
    const [wood, ash, ink, green] = theme.mode === "dark" ? tones.night : tones.day;
    // The faint first, so the strong lie over them.
    for (const { edge, now: [out, thick] } of [...boughs.values()].sort((a, b) => a.now[1] - b.now[1])) {
      const from = spots.get(edge.from), to = spots.get(edge.to);
      if (!from || !to || out <= 0) continue;
      const up = !from.node.focus, letters = from.node.kind === "reads" || to.node.kind === "writes";
      const far = up ? from.now : to.now, near_ = up ? to.now : from.now;
      // (A character is not a mark that a branch can end behind: its line stops short of it.)
      branch(ctx, letters ? [far[0], far[1] + Math.sign(near_[1] - far[1]) * (far[2] + 5)] : far, near_, out, thick, letters ? "ink" : edge.value < 0 ? "against" : vine(from.node, to.node) ? "vine" : "wood", letters ? ink : vine(from.node, to.node) ? green : edge.value < 0 ? ash : wood, fade(edge.key, near && !(edge.from === lit || edge.to === lit) ? 0.2 : 1));
    }
    for (const spot of spots.values()) {
      const { node, now: [x, y, r, on] } = spot;
      if (on <= 0) continue;
      ctx.globalAlpha = Math.min(1, on * 1.6) * fade(node.key, near && !near.has(node.key) ? 0.28 : 1);
      const size = r * (0.35 + 0.65 * on) * (lit === node.key && !node.focus ? 1.12 : 1);
      if (node.kind !== "head" && node.kind !== "reads" && node.kind !== "writes") {
        const wide_ = ((size * (node.kind === "token" ? 0.72 : 1)) / BLOOM.r) * BLOOM.size, bed = beds.have[viewOf(node.kind)!]!, f = beds.at(bed.view, node.layer, node.index);
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate((1 - on) * -0.9);
        if (isSide(bed.view)) stem(ctx, size, bed.view, green);
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(director.bloom(bed, f, run), -wide_ / 2, -wide_ / 2, wide_, wide_);
        ctx.restore();
      } else if (node.kind === "head") leaf(ctx, x, y, size, node.index === 0 ? -1 : 1);
      else {
        ctx.fillStyle = ink;
        ctx.font = `700 ${size * 1.42}px "Songti SC", "Songti TC", "Noto Serif CJK TC", "Noto Serif TC", serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "alphabetic";
        ctx.fillText(written(node.token), x, y + middleOf(ctx, node.token) * size * 1.42);
      }
    }
    ctx.globalAlpha = 1;
    for (const [key, element] of elements) {
      const spot = spots.get(key);
      if (!spot) continue;
      const [x, y, r, on] = spot.now;
      element.style.transform = `translate(${x * view.k + view.x}px, ${y * view.k + view.y}px) scale(${view.k})`;
      element.style.setProperty("--r", `${r}px`);
      element.style.opacity = String(Math.max(0, on * 2 - 1) * (fades.get(key) ?? 1));
    }
    if (moving) run();
  }
  /** How far under a character's middle its line is, over its size: measured once each, at one size. */
  const middles = new Map<string, number>();
  function middleOf(ctx: CanvasRenderingContext2D, token: string) {
    let middle = middles.get(token);
    if (middle === undefined) {
      const { font } = ctx;
      ctx.font = font.replace(/[\d.]+px/, "100px");
      const { actualBoundingBoxAscent: up, actualBoundingBoxDescent: down } = ctx.measureText(written(token));
      middles.set(token, (middle = (up - down) / 200));
      ctx.font = font;
    }
    return middle;
  }
  /** A link: from its far end `a` it runs down (or up) and gathers into the stem at the unit `b`, `out` of the way there. */
  function branch(ctx: CanvasRenderingContext2D, a: number[], b: number[], out: number, thick: number, kind: "wood" | "vine" | "against" | "ink", tone: string, alpha: number) {
    const dy = a[1] - b[1], P = [b[0], b[1], b[0] + (a[0] - b[0]) * 0.1, b[1] + dy * 0.5, a[0], a[1] - dy * 0.46, a[0], a[1]], N = kind === "vine" ? 40 : 22;
    // (A vine's winds a little on its way, more the further it is from the unit, where they all meet.)
    const turns = Math.max(1, Math.round(Math.hypot(a[0] - b[0], dy) / 46)), winds = kind === "vine" ? Math.min(3.4, Math.abs(dy) * 0.035) : 0;
    const at = (t: number, i: 0 | 1) => { const u = 1 - t; return u * u * u * P[i] + 3 * u * u * t * P[2 + i] + 3 * u * t * t * P[4 + i] + t * t * t * P[6 + i] + (i ? 0 : winds * 1.5 * t * Math.sin(t * Math.PI) * Math.sin(t * Math.PI * 2 * turns)); };
    ctx.globalAlpha = alpha * (kind === "ink" ? 0.42 : kind === "against" ? 0.85 : 1);
    if (kind === "against" || kind === "ink") {
      ctx.beginPath();
      for (let i = 0; i <= N; i += 1) { const t = (i / N) * out; if (i) ctx.lineTo(at(t, 0), at(t, 1)); else ctx.moveTo(at(t, 0), at(t, 1)); }
      ctx.strokeStyle = tone;
      ctx.lineWidth = kind === "ink" ? thick : Math.max(1, thick * 0.55);
      ctx.setLineDash(kind === "against" ? [4, 4] : []);
      ctx.stroke();
      ctx.setLineDash([]);
      return;
    }
    const left: [number, number][] = [], right: [number, number][] = [];
    for (let i = 0; i <= N; i += 1) {
      const t = (i / N) * out, e = 0.004, dx = at(Math.min(1, t + e), 0) - at(Math.max(0, t - e), 0), dy_ = at(Math.min(1, t + e), 1) - at(Math.max(0, t - e), 1), run_ = Math.hypot(dx, dy_) || 1;
      // Thickest at the unit, thin where it ends, with the slight swellings of real wood.
      const half = (thick / 2) * (1 - 0.5 * t) * Math.min(1, (out - t) * 9 + 0.12) * (1 + 0.14 * Math.sin(t * 17 + a[0] * 0.21));
      const x = at(t, 0), y = at(t, 1);
      left.push([x - (dy_ / run_) * half, y + (dx / run_) * half]);
      right.push([x + (dy_ / run_) * half, y - (dx / run_) * half]);
    }
    ctx.fillStyle = tone;
    ctx.beginPath();
    [...left, ...right.reverse()].forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.fill();
  }
  /** What a vine's flower grows from, behind its petals: an OV neuron's hangs from a curl, a Q neuron's stands on its stem and
   * a K neuron's hangs from one, each foot in its green cup. */
  function stem(ctx: CanvasRenderingContext2D, r: number, side: Side, tone: string) {
    ctx.save();
    ctx.scale(r / 10, side === "q" ? -r / 10 : r / 10);
    ctx.strokeStyle = ctx.fillStyle = tone;
    ctx.lineCap = "round";
    ctx.lineWidth = Math.max(1.3, 13 / r);
    ctx.beginPath();
    if (side === "ov") { ctx.moveTo(0, -6); ctx.bezierCurveTo(-0.6, -11, 1.6, -14.2, 4.2, -13.2); ctx.bezierCurveTo(5.8, -12.4, 5, -10.4, 3.6, -11); }
    else { ctx.moveTo(0, -7); ctx.quadraticCurveTo(0.2, -11, 1.8, -13); }
    ctx.stroke();
    ctx.beginPath();
    if (side === "ov") { ctx.moveTo(-3.4, -8.6); ctx.quadraticCurveTo(0, -12.4, 3.4, -8.6); ctx.quadraticCurveTo(0, -6.6, -3.4, -8.6); }
    else { ctx.moveTo(-4.8, -6.2); ctx.quadraticCurveTo(-3, -10.6, 0, -10.8); ctx.quadraticCurveTo(3, -10.6, 4.8, -6.2); ctx.quadraticCurveTo(0, -4.4, -4.8, -6.2); }
    ctx.fill();
    ctx.restore();
  }
  function leaf(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, side: number) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(side * r / 10, r / 10);
    const wash = ctx.createLinearGradient(-8, 7, 9, -9);
    (theme.mode === "dark" ? ["#6c7a5e", "#a9b795"] : ["#7d8a62", "#b3bd97"]).forEach((tone, i) => wash.addColorStop(i, tone));
    ctx.fillStyle = wash;
    ctx.beginPath();
    ctx.moveTo(-10, 7);
    ctx.bezierCurveTo(-11, -4, 0, -11, 11, -10);
    ctx.bezierCurveTo(11, 1, 3, 10, -10, 7);
    ctx.fill();
    ctx.strokeStyle = theme.mode === "dark" ? "#4c5844" : "#5b6646";
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    ctx.moveTo(-12, 9);
    ctx.quadraticCurveTo(-3, -1, 9, -8.6);
    ctx.stroke();
    ctx.restore();
  }

  // (A new width is followed at once; only a new circuit is travelled to.)
  let arranged: unknown = null;
  // (A mark that goes from under the pointer never says that the pointer has left it.)
  $effect(() => { const now = circuit; void width; untrack(() => { if (arranged !== now) lit = null; arrange(arranged === now); arranged = now; }); });
  $effect(() => { void theme.mode; void lit; untrack(run); });

  // --- full screen --------------------------------------------------------------------------------------------------
  const shift = (x: number, y: number) => { for (const spot of spots.values()) { spot.now[0] += x; spot.now[1] += y; } };
  const inset = (at: DOMRect) => `inset(${Math.max(0, at.top)}px ${Math.max(0, innerWidth - at.right)}px ${Math.max(0, innerHeight - at.bottom)}px ${Math.max(0, at.left)}px round 12px)`;
  let opener = $state<HTMLElement>(), opened = false;
  async function expand() {
    if (!box || full) return;
    hideTip();
    const at = box.getBoundingClientRect();
    flushSync(() => { full = true; });
    document.documentElement.style.overflow = "hidden";
    // The view is already the one it will have, and everything is where it was on the screen.
    view = home = begin();
    goal = null;
    opened = false;
    for (const { now } of spots.values()) { now[0] = (now[0] + at.left - home.x) / home.k; now[1] = (now[1] + at.top - home.y) / home.k; now[2] /= home.k; }
    arrange();
    draw(performance.now());
    if (!reducedMotion()) sheet?.animate({ clipPath: [inset(at), "inset(0px round 0px)"], opacity: [0, 1, 1], offset: [0, 0.18, 1] } as PropertyIndexedKeyframes, { duration: 680, easing: "cubic-bezier(.45,0,.2,1)" });
    await tick();
    field?.focus({ preventScroll: true });
  }
  async function shut() {
    if (!box || !full || closing) return;
    hideTip();
    lit = null;
    // The view goes back to where it began, and with it everything to its place in the page.
    for (const spot of spots.values()) { spot.now[0] = spot.now[0] * view.k + view.x; spot.now[1] = spot.now[1] * view.k + view.y; spot.now[2] *= view.k; }
    view = { k: 1, x: 0, y: 0 };
    goal = null;
    closing = true;
    document.documentElement.style.overflow = "";
    const at = box.getBoundingClientRect();
    arrange();
    if (!reducedMotion()) await sheet?.animate({ clipPath: ["inset(0px round 0px)", inset(at)] }, { duration: 760, easing: "cubic-bezier(.45,0,.2,1)", fill: "forwards" }).finished.catch(() => {});
    const now = box.getBoundingClientRect();
    shift(-now.left, -now.top);
    flushSync(() => { full = false; closing = false; });
    arrange(true);
    draw(performance.now());
    opener?.querySelector("button")?.focus({ preventScroll: true });
  }
  const zoom = (by: number, x = innerWidth / 2, y = innerHeight / 2, glide = true) => {
    const from = goal ?? view, k = Math.max(0.6, Math.min(2.6, from.k * by)), to = hold({ k, x: x - ((x - from.x) / from.k) * k, y: y - ((y - from.y) / from.k) * k });
    if (glide && !reducedMotion()) goal = to; else { view = to; goal = null; }
    run();
  };
  /** Never so far that the circuit is off the screen. */
  const hold = ({ k, x, y }: typeof view) => ({ k, x: Math.max(innerWidth * 0.4 - seating!.width * k, Math.min(innerWidth * 0.6, x)), y: Math.max(innerHeight * 0.4 - seating!.height * k, Math.min(innerHeight * 0.6, y)) });
  let grip: { x: number; y: number; id: number; far: boolean } | null = null;
  function down(event: PointerEvent) { if (full && event.button === 0) grip = { x: event.clientX, y: event.clientY, id: event.pointerId, far: false }; }
  function drag(event: PointerEvent) {
    if (!event.buttons) grip = null;
    if (!grip || grip.id !== event.pointerId) return;
    const dx = event.clientX - grip.x, dy = event.clientY - grip.y;
    if (!grip.far && Math.hypot(dx, dy) < 5) return;
    if (!grip.far) { grip.far = true; field?.setPointerCapture(event.pointerId); hideTip(); }
    goal = null;
    view = hold({ ...view, x: view.x + dx, y: view.y + dy });
    Object.assign(grip, { x: event.clientX, y: event.clientY });
    run();
  }
  let dragged = false;
  /** (What a drag or a pinch ends on isn't pressed.) */
  const rest = () => { dragged = true; setTimeout(() => { dragged = false; }); };
  function letGo() { if (grip?.far) rest(); grip = null; }
  // Two fingers bring it nearer, about the point that is between them. (Told by touches: an iPhone gives up its pointers for them.)
  $effect(() => {
    if (!full || !field) return;
    const on = field;
    let pinch: { from: typeof view; apart: number; x: number; y: number } | null = null;
    const between = ({ touches: [a, b] }: TouchEvent) => ({ apart: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1, x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 });
    const start = (event: TouchEvent) => {
      if (event.touches.length !== 2) { pinch = null; return; }
      if (event.cancelable) event.preventDefault();
      hideTip();
      goal = grip = null;
      pinch = { from: view, ...between(event) };
    };
    const spread_ = (event: TouchEvent) => {
      if (!pinch || event.touches.length !== 2) return;
      if (event.cancelable) event.preventDefault();
      const { from, ...then } = pinch, now = between(event), k = Math.max(0.5, Math.min(2.6, from.k * (now.apart / then.apart)));
      view = hold({ k, x: now.x - ((then.x - from.x) / from.k) * k, y: now.y - ((then.y - from.y) / from.k) * k });
      run();
    };
    const lift = (event: TouchEvent) => { if (pinch && event.touches.length < 2) { pinch = null; grip = null; rest(); } };
    on.addEventListener("touchstart", start, { passive: false }); on.addEventListener("touchmove", spread_, { passive: false }); on.addEventListener("touchend", lift); on.addEventListener("touchcancel", lift);
    return () => { on.removeEventListener("touchstart", start); on.removeEventListener("touchmove", spread_); on.removeEventListener("touchend", lift); on.removeEventListener("touchcancel", lift); };
  });
  function wheel(event: WheelEvent) {
    if (!full) return;
    event.preventDefault();
    if (event.ctrlKey || event.metaKey) zoom(Math.exp(-event.deltaY * 0.008), event.clientX, event.clientY, false);
    else { goal = null; view = hold({ ...view, x: view.x - event.deltaX, y: view.y - event.deltaY }); run(); }
  }
  function key(event: KeyboardEvent) {
    if (!full) return;
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); void shut(); }
    else if (event.key === "Tab") stayIn(field!, event);
    else if (event.key === "+" || event.key === "=") zoom(1.25);
    else if (event.key === "-") zoom(0.8);
    else if (event.key === "0") { goal = home; run(); }
  }
  onMount(() => {
    const resize = () => { if (full) arrange(true); };
    addEventListener("resize", resize);
    field?.addEventListener("wheel", wheel, { passive: false });
    return () => { removeEventListener("resize", resize); field?.removeEventListener("wheel", wheel); cancelAnimationFrame(frame); document.documentElement.style.overflow = ""; };
  });

  // --- hovering and opening -----------------------------------------------------------------------------------------
  function point(spot: Spot | null, element?: HTMLElement) {
    lit = spot && !spot.node.focus ? spot.node.key : null;
    if (!spot || !element) return hideTip();
    tintTip(kindOf(spot.node) < 0 ? null : kindOf(spot.node));
    const { node } = spot, edge = circuit.edges.find(({ from, to }) => from === node.key && to === keyOf(centre) || to === node.key && from === keyOf(centre)) ?? circuit.edges.find(({ from }) => from === node.key);
    if (node.kind === "reads" || node.kind === "writes") {
      const entry = gloss(node.token), name = nameOf(centre), up = node.kind === "reads";
      const sub = centre.kind === "token" ? (up ? `${name} is said after it` : `${name} leads to it`) : isSide(viewOf(centre.kind)!) && up ? `${percent(edge?.value ?? 0)} of ${name}’s strongest firings ${centre.kind === "ov" ? "carry it" : "are on it"}` : up ? `Sets ${name} off` : `Likelier next when ${name} fires`;
      showTip(element, { title: written(node.token), lang: "zh", roman: entry?.[0] || undefined, body: entry?.[2], sub }, { wait: true });
      return;
    }
    const to = edge && edge.from === node.key ? circuit.nodes.find(({ key }) => key === edge.to)! : centre;
    const sub = !edge || node.focus ? "" : valueTip({ ...node, kind: node.kind, value: edge.value }, edge.to === node.key, undefined, to);
    if (full && !sub) return hideTip();
    showTip(element, { title: nameOf(node), body: full ? sub : says(node), sub: full ? undefined : sub || undefined }, { wait: true });
  }
  /** What a share is of. */
  function valueTip({ value, back, ...unit }: Pick<Row, "kind" | "layer" | "index" | "value" | "back">, down_: boolean, of?: Part, to: Pick<Node, "kind" | "layer" | "index"> = centre) {
    if (shownMode === "with") return `Active at ${Math.round(value * 5)} of ${down_ ? "its" : nameOf(centre) + "’s"} 5 strongest firings`;
    if (centre.kind === "token") return `${percent(value)} of ${nameOf(unit)}’s strongest firings ${unit.kind === "ov" ? "carry" : "are on"} ${letterOf(centre.index)}`;
    if (down_ && looks) return `${percent(value)} of all that ${nameOf(centre)} steers${back ? ", by its other side" : ""}`;
    if (centre.kind === "q" && unit.kind === "k" || centre.kind === "k" && unit.kind === "q") return `${percent(value)} of what ${nameOf(centre)} matches${back ? ", by its other side" : ""}`;
    const what = down_ ? `${nameOf(unit)}’s ${unit.kind === "head" ? (of ? PART[of] : "input") : "firing"}` : `${nameOf(to)}’s ${to.kind === "head" ? PART[part] : "firing"}`;
    return `${signed(value)} of ${what}${back ? ", by its other side" : ""}`;
  }
  function press(node: Pick<Node, "kind" | "layer" | "index"> & { token?: string }) {
    if (dragged) return;
    hideTip();
    lit = null;
    if (node.kind === "head") { around = keyOf(centre) === keyOf(node as Unit) ? null : { kind: "head", layer: node.layer, index: node.index }; return; }
    const view_ = viewOf(node.kind)!;
    if (node.kind === "reads" || node.kind === "writes") { void beds.load("tokens").then(({ ones }) => { const to = ones.find(({ token }) => token === node.token); if (to) go_(view_, 0, to.index); }).catch(() => {}); return; }
    around = null;
    go_(view_, node.layer, node.index);
  }
  function go_(view_: View, layer: number, index: number) {
    if (full) { goal = home; run(); }
    if (view_ !== of || layer !== one.layer || index !== one.index) open(view_, layer, index);
  }
  const hold_ = (element: HTMLElement, key_: string) => { elements.set(key_, element); run(); return { destroy: () => { if (elements.get(key_) === element) elements.delete(key_); } }; };

  // --- the lists ----------------------------------------------------------------------------------------------------
  const LONG = 6;
  interface List { title: string; tip: string; rows: Row[]; none: string; down: boolean }
  const lists = $derived.by((): List[] => {
    void beds.attention;
    const name = nameOf(centre), list = (title: string, tip: string, rows: Row[], none = "None measured", down = false): List => ({ title, tip, rows: once(rows).slice(0, LONG), none, down });
    if (shownMode === "with") return [list("Fires with", "Active at the same characters", firesWith(centre), undefined, centre.layer === 0)];
    if (centre.kind === "token") return [list("MLP neurons on it", "By how many of their strongest firings are", ofToken(name, "mlp"), "None"), list("OV neurons that carry it", "By how many of their strongest firings do", ofToken(name, "ov"), "None"), list("Q neurons on it", "By how many of their strongest firings are", ofToken(name, "q"), "None"), list("K neurons on it", "By how many of their strongest firings are", ofToken(name, "k"), "None")];
    const driven = list("Driven by", `Shares of its ${isHead ? PART[part] : "firing"}, over its strongest firings`, sources(centre, part), centre.kind === "neuron" ? "In layer 0, only the characters before it" : centre.kind === "head" ? "In layer 0, only the characters" : "Only the characters");
    const drives_ = looks ? list("Steers", "Each one’s share of all it steers", targets(centre), undefined, true) : list("Drives", "Its share of the firing of each", targets(centre), centre.layer === 1 ? "In layer 1, only what is written next" : undefined, true);
    if (centre.kind === "ov") return [driven, list("Steered by", "The Q and K neurons that point it there, by share of its firing", steeredBy(centre)), drives_];
    if (looks) return [driven, list(centre.kind === "q" ? "Matches" : "Matched by", "Shares of its match, over its strongest firings", pairsWith(centre)), drives_];
    const heads = drivenBy(centre, part).filter(({ kind }) => kind === "head");
    return [driven, ...(heads.length ? [list("By whole head", "What each head brings it, all its neurons together", heads)] : []), drives_];
  });
  const mix = $derived(centre.kind === "neuron" && shownMode === "context" ? neuron(centre.layer, centre.index).mix ?? null : null);
  /** The same, or the last there was, for its row to fold away with. */
  let had: number[] = [1, 0, 0];
  const shares = $derived(mix ? (had = mix) : had);
  function kindOf({ kind, layer: l, index: n }: Pick<Node, "kind" | "layer" | "index">) { const bed = kind === "head" || kind === "reads" || kind === "writes" ? undefined : beds.have[viewOf(kind)!]; return bed ? bed.ones[beds.at(bed.view, l, n)]?.kind ?? -1 : -1; }
  const title = $derived(says({ ...centre, token: "" }));
  /** The kinds of unit in this circuit, for the key under it. */
  const KEY = { neuron: ["MLP neuron", "Larger is stronger"], ov: ["OV neuron", "Attention: what it carries forward"], q: ["Q neuron", "Attention: what it looks back for"], k: ["K neuron", "Attention: what it can be found by"], token: ["Token", "A character it knows"] } as const;
  const marks = $derived((["neuron", "ov", "q", "k", "token"] as const).filter((kind) => circuit.nodes.some((node) => node.kind === kind)));
</script>

<svelte:window onkeydowncapture={key} />

<aside class="rail" data-leaf class:apart={centre.kind === "token"} aria-label="Circuit">
  <div class="drawing">
  <div class="tools">
    <div class="segs" class:shut={!choice} inert={!choice}><div>
      {#if choice === "part"}<Segmented options={PARTS} value={part} onchange={(value: Part) => (part = value)} label="Which input" />
      {:else}<Segmented options={MODES} value={mode} onchange={(value: Mode) => (mode = value)} label="Which connections" />{/if}
    </div></div>
    <Tabs options={REACHES} value={reach} onchange={(value: Reach) => (reach = value)} label="How far" />
    <span bind:this={opener}><IconButton icon="expand" label="Full screen, with every title" onclick={() => void expand()} /></span>
  </div>

  <div class="mixes" class:shut={!mix} inert={!mix}>
    <div class="mix" data-tip="Where its firing comes from">
      <div class="bar" aria-hidden="true">{#each shares as share, i (i)}<i style:flex-grow={Math.max(share, 0)}></i>{/each}</div>
      <p class="meta">{#each ["MLP", "Attention", "Characters"] as name, i (name)}<span><i></i>{name} <MorphText text={signed(shares[i])} /></span>{/each}</p>
    </div>
  </div>

  <div class="box" bind:this={box} bind:clientWidth={width} style:height="{TALL}px">
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions, a11y_no_noninteractive_tabindex -->
    <div class="field" class:full class:closing role={full ? "dialog" : "group"} aria-modal={full ? "true" : undefined} aria-label="Circuit of {nameOf(centre)}" tabindex={full ? -1 : undefined} bind:this={field} onpointerdown={down} onpointermove={drag} onpointerup={letGo} onpointercancel={letGo}>
      {#if full}<div class="sheet" bind:this={sheet}></div>{/if}
      <canvas bind:this={canvas} aria-hidden="true"></canvas>
      {#if !full}{#each layers as at (at.layer)}<span class="layer" style:top="{at.y}px" aria-hidden="true">{at.layer}</span>{/each}{/if}
      {#each shown as spot (spot.node.key)}
        {@const { node } = spot}
        {#if node.kind !== "reads" && node.kind !== "writes"}
          <div class="node" class:focus={node.focus} use:hold_={node.key}>
            <button type="button" aria-label="{nameOf(node)}: {says(node)}" aria-current={node.focus ? "true" : undefined} onpointerenter={(event) => { if (event.pointerType !== "touch") point(spot, event.currentTarget); }} onpointerleave={() => point(null)} onfocus={(event) => { if (event.currentTarget.matches(":focus-visible")) point(spot, event.currentTarget); }} onblur={() => point(null)} onclick={() => press(node)}></button>
            {#if full}<span class="title {spot.at.title}" style:max-width="{spot.at.room}px"><b>{nameOf(node)}</b> {says(node).replaceAll("/", "/\u200b")}</span>{/if}
          </div>
        {:else}
          <div class="node glyph" use:hold_={node.key}>
            <button type="button" class="spot" data-zi={node.token} aria-label="{written(node.token)}, {gloss(node.token)?.[1] ?? ''}" onpointerenter={(event) => { event.stopPropagation(); if (event.pointerType !== "touch") point(spot, event.currentTarget); }} onpointerleave={() => point(null)} onclick={() => press(node)}></button>
            {#if full}<span class="title plain {spot.at.title}">{gloss(node.token)?.[1] ?? ""}</span>{/if}
          </div>
        {/if}
      {/each}
      {#if full}
        <header class="top" class:closing bind:this={top}>
          <div class="who"><span class="id"><Mark kind={kindOf(centre)} size={18} view={viewOf(centre.kind) ?? "mlp"} /><MorphText text={nameOf(centre)} /></span><span class="says">{title}</span></div>
          <div class="controls">
            {#if choice === "part"}<Segmented options={PARTS} value={part} onchange={(value: Part) => (part = value)} label="Which input" />
            {:else if choice}<Segmented options={MODES} value={mode} onchange={(value: Mode) => (mode = value)} label="Which connections" />{/if}
            <Tabs options={REACHES} value={reach} onchange={(value: Reach) => (reach = value)} label="How far" />
            <span class="zoom">
              <IconButton icon="minus" label="Zoom out" onclick={() => zoom(0.8)} />
              <IconButton icon="focus" label="Back to {nameOf(centre)}" onclick={() => { goal = home; run(); }} />
              <IconButton icon="plus" label="Zoom in" onclick={() => zoom(1.25)} />
            </span>
          </div>
          <span class="out"><IconButton icon="close" label="Close" onclick={() => void shut()} /></span>
        </header>
      {/if}
    </div>
  </div>

  <ul class="key meta" aria-label="Key">
    {#each marks as kind (kind)}<li data-tip={KEY[kind][1]}><Mark kind={Math.max(0, kindOf(centre))} view={viewOf(kind)!} />{KEY[kind][0]}</li>{/each}
    {#if circuit.nodes.some(({ kind }) => kind === "head")}<li data-tip="All of a head’s neurons together"><Mark />Whole head</li>{/if}
    {#if shownMode === "context"}
      <li data-tip="Heavier is stronger"><i class="line"></i>Pushes for</li>
      {#if circuit.edges.some(({ value }) => value < 0)}<li data-tip="Lowers its target"><i class="line against"></i>Pushes against</li>{/if}
    {/if}
  </ul>
  </div>

  <div class="lists">
  {#each lists as list (list.title)}
    <section class="side">
      <h3 data-tip={list.tip}>{list.title}</h3>
      <Swap key={`${keyOf(centre)} ${shownMode} ${part} ${reading.english}`}>
        <div class="rows">
          {#each list.rows as row (row.key)}
            {@const most = Math.abs(list.rows[0].value)}
            {@const shares = shownMode !== "with" && centre.kind !== "token" && !/^(Matche|Steers)/.test(list.title)}
            <button type="button" class="row" class:on={lit === row.key} onpointerenter={() => { lit = row.key; }} onpointerleave={() => { lit = null; }} onclick={() => press(row)}>
              <span class="id"><Mark kind={kindOf(row)} view={viewOf(row.kind) ?? "mlp"} />{nameOf(row)}</span>
              <span class="value" data-tip={valueTip(row, list.down, row.part)}><Meter value={Math.abs(row.value) / most} label={valueTip(row, list.down, row.part)} />{shownMode === "with" ? `${Math.round(row.value * 5)} of 5` : `${row.value < 0 ? "−" : shares ? "+" : ""}${percent(Math.abs(row.value))}`}</span>
              <span class="says">{says({ ...row, token: "" })}</span>
            </button>
          {:else}<p class="none">{list.none}</p>{/each}
        </div>
      </Swap>
    </section>
  {/each}
  </div>
</aside>

<style>
  .rail, .drawing, .lists { display: grid; grid-template-columns: minmax(0, 1fr); align-content: start; gap: 16px; min-width: 0; }
  /* (A character has little written of it, so what it meets stands beside its circuit, under that.) */
  .rail.apart { display: contents; }
  .apart .drawing { grid-row: span 2; }
  .apart .lists { order: 1; grid-column: -2; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 28px 32px; margin: 36px -12px 0; }
  @media (max-width: 1023px) { .apart .drawing { grid-row: auto; } .apart .lists { margin-top: 0; } }
  .tools { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px 16px; }
  /* (It folds away for what has no choice of connections.) */
  .segs { flex: 1 1 100%; }
  .segs, .mixes { display: grid; grid-template-rows: 1fr; transition: grid-template-rows 420ms var(--soak), opacity 300ms, margin 420ms var(--soak); }
  .segs.shut { grid-template-rows: 0fr; margin-bottom: -10px; opacity: 0; }
  .segs > div { display: grid; min-height: 0; overflow: hidden; }
  .segs :global(.seg) { display: flex; }
  .segs :global(.seg > button) { flex: 1 1 0; min-width: 0; padding: 0 8px; }
  .mixes.shut { grid-template-rows: 0fr; margin-bottom: -16px; opacity: 0; }
  .mix { min-height: 0; overflow: hidden; display: grid; grid-template-columns: minmax(0, 1fr); gap: 4px; cursor: help; }
  .bar { display: flex; gap: 2px; height: 6px; }
  .bar i { flex: 0 1 0; border-radius: 2px; background: var(--wood); transition: flex-grow 500ms var(--soak); }
  .mix span i { width: 8px; height: 8px; border-radius: 2px; background: var(--wood); }
  .bar i:nth-child(2), .mix span:nth-child(2) i { background: var(--leaf); }
  .bar i:nth-child(3), .mix span:nth-child(3) i { background: color-mix(in srgb, var(--ink3) 45%, transparent); }
  .mix p { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 4px 8px; }
  .mix span { display: inline-flex; align-items: center; gap: 5px; }
  .meta { margin: 0; color: var(--ink2); font: var(--type-meta); }

  .box { position: relative; }
  .field { position: absolute; inset: 0; outline: none; }
  .field.full { position: fixed; z-index: 30; touch-action: none; cursor: grab; }
  /* (An iPhone draws nothing that is fixed behind its address bar: it goes into the paper there, and isn't cut off.) */
  @media (hover: none) { .field.full::after { content: ""; position: absolute; inset: auto 0 0; height: 30px; background: linear-gradient(transparent, var(--paper)); pointer-events: none; } }
  .field.full:active { cursor: grabbing; }
  .sheet { position: absolute; inset: 0; background: var(--paper); }
  canvas { position: absolute; left: 0; top: 0; width: 100%; height: 100%; pointer-events: none; }
  .layer { position: absolute; left: 0; translate: 0 -50%; transition: top 700ms var(--soak); color: var(--ink3); font: var(--type-meta); }
  .node { position: absolute; left: 0; top: 0; width: 0; height: 0; --r: 16px; }
  .node :is(button, .spot) { position: absolute; left: calc(var(--r) * -1.05); top: calc(var(--r) * -1.05); width: calc(var(--r) * 2.1); height: calc(var(--r) * 2.1); padding: 0; border: 0; border-radius: 50%; background: none; cursor: pointer; -webkit-tap-highlight-color: transparent; }
  .node .spot { cursor: help; }
  .node.focus button { cursor: default; }
  .field.full .node.focus button { cursor: grab; }
  /* A title in full screen: frosted, so a branch behind it never crosses its letters. */
  .title { position: absolute; top: calc(var(--r) * 1.08 + 2px); left: 0; translate: -50% 0; width: max-content; padding: 2px 7px 3px; border-radius: 7px; background: color-mix(in srgb, var(--paper) 74%, transparent); -webkit-backdrop-filter: blur(6px); backdrop-filter: blur(6px); color: var(--ink2); font: 15px/19px var(--serif); text-align: center; text-wrap: balance; overflow: hidden; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; line-clamp: 3; pointer-events: none; }
  .title.above { top: auto; bottom: calc(var(--r) * 1.08 + 2px); }
  .title.beside { top: 0; left: calc(var(--r) * 1.05 + 8px); translate: 0 -50%; text-align: left; }
  .title b { color: var(--ink); font: var(--type-meta); }
  .focus .title { color: var(--ink); font-size: 17px; line-height: 23px; }
  .title.plain { color: var(--ink3); font-style: italic; }
  .closing .title { opacity: 0; transition: opacity 160ms; }

  .top { position: absolute; inset: 0 0 auto; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 20px; padding: 14px max(20px, env(safe-area-inset-right)) 14px max(20px, env(safe-area-inset-left)); background: linear-gradient(var(--paper) 72%, transparent); cursor: default; animation: come 420ms 220ms var(--soak) both; transition: opacity 200ms; }
  .top.closing { opacity: 0; }
  @keyframes come { from { opacity: 0; } }
  .who { display: flex; align-items: baseline; gap: 12px; min-width: 0; }
  .who .id { font-size: 16px; }
  .who .says { font-size: 18px; }
  .controls { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 18px; margin-left: auto; }
  .zoom { display: flex; gap: 4px; }
  @media (max-width: 1023px) {
    .top { display: grid; grid-template-columns: minmax(0, 1fr) auto; justify-content: stretch; align-items: start; padding-bottom: 22px; background: linear-gradient(var(--paper) calc(100% - 20px), transparent); }
    .who { align-self: center; }
    .controls { grid-area: 2 / 1 / auto / span 2; justify-content: space-between; margin: 0; }
  }
  /* (There its own title is over it already, in the heading, and has no room beside it.) */
  @media (max-width: 699px) { .focus .title { display: none; } }
  @media (max-width: 1023px) {
    /* What is written in the lists keeps to the page's own edge, and the wash under a row goes past it. */
    .lists { margin-inline: -12px; }
  }

  .key { display: flex; flex-wrap: wrap; gap: 4px 16px; padding: 0; list-style: none; }
  .key li { display: inline-flex; align-items: center; gap: 6px; cursor: help; }
  .line { width: 18px; height: 3px; border-radius: 2px 1px 1px 2px; background: var(--wood); }
  .line.against { height: 2px; background: repeating-linear-gradient(90deg, var(--ink3) 0 4px, transparent 4px 8px); }

  .side { display: grid; gap: 2px; }
  h3 { width: fit-content; margin: 0; padding: 6px 12px 2px; font: var(--type-head); color: var(--ink); cursor: help; }
  .rows { display: grid; gap: 2px; }
  .row { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 2px 10px; width: 100%; padding: 8px 12px; border: 0; border-radius: 9px; background: none; color: var(--ink); text-align: left; cursor: pointer; transition: background-color 150ms; }
  .row.on { background: var(--wash); }
  @media (hover: hover) { .row:hover { background: var(--wash); } }
  .id { display: inline-flex; align-items: center; gap: 6px; color: var(--ink2); font: var(--type-meta); }
  .value { display: inline-flex; align-items: center; gap: 8px; color: var(--ink2); font: var(--type-meta); }
  .says { grid-column: 1 / -1; font: var(--type-small); text-wrap: pretty; }
  .none { margin: 0; padding: 4px 12px; color: var(--ink3); font: var(--type-small); }
</style>
