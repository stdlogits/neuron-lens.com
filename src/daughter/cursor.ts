// The pointer on Daughter's page is a red leaf, its tip the point. On the way there the wind takes the visitor's own pointer off
// the page, down the stream the petals ride, and a leaf comes in on the same wind to where it was; on the way back the leaf
// lifts off upwind and the pointer is blown home.
//
// A browser can't move the real one, so for that second and a half it is hidden and a likeness drawn in its place: the arrow
// or, over a link, the hand, as macOS, Windows or a Linux desktop draws it. A likeness is always a frame or two behind a
// moving hand, and to change it for the real one as it lands shows as a jump. So the last few pixels of the way home are
// flown by the real pointer: a cursor whose picture is that far from its point, and nearer in each. All of it is read off
// the film (film.ts), so it can turn round half way like everything else. At rest the leaf is a real cursor too.
import { reducedMotion } from "@stdlogits/logprob";

const SIZE = 32;
/** When the pointer is gone, when the leaf sets out, and when it has settled, on the film's clock. */
const GONE = 1.3, SETS_OUT = 0.5, SETTLED = 1.8;
/** The pointer hasn't left its place before this; how near home the real one takes over, in px, and in how many pictures. */
const TAKEN = 0.1 * GONE, NEAR = 9, STEPS = 14;

type System = "mac" | "windows" | "linux";
function system(): System {
  const { userAgentData, platform } = navigator as Navigator & { userAgentData?: { platform?: string } }, name = userAgentData?.platform || platform;
  return /mac/i.test(name) ? "mac" : /win/i.test(name) ? "windows" : "linux";
}
const pause = (ms: number) => new Promise((done) => setTimeout(done, Math.max(0, ms)));
const smooth = (a: number, b: number, v: number) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

/** A picture of a pointer, and how far in from its corner the point is. */
interface Look { hot: number; draw: (ctx: CanvasRenderingContext2D) => void }
/** Where it is from there, how far round and how large. */
interface Pose { x: number; y: number; turn: number; size: number }
/** What it turns about, from its point. */
const BODY = [6, 9] as const;
function sheet(scale: number, { hot, draw }: Look) {
  // (Kept off the graphics card: getting a picture back from there holds up the frame it is asked for in.)
  const canvas = document.createElement("canvas"), ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  canvas.width = canvas.height = SIZE * scale;
  ctx.scale(scale, scale);
  ctx.translate(hot, hot);
  ctx.lineJoin = ctx.lineCap = "round";
  draw(ctx);
  return canvas;
}

type Tone = [number, number, number];
const read = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)) as Tone;
const between = (a: Tone, b: Tone, t: number) => a.map((from, i) => Math.round(from + (b[i] - from) * t)) as Tone;

/** A coat of colour on the leaf, and how far it has soaked in from the tip (0 to 1). */
interface Coat { tone: Tone; far: number }
/** The leaf, in its coats, the last on top. While it changes colour the old one and the new are both on it, and no shade
 * between them, which could be taken for another neuron's. */
const leaf = (coats: readonly Coat[]): Look => ({ hot: 3, draw: (ctx) => {
  ctx.translate(-3, -2);
  const blade = new Path2D("M3 2C15 3 24 10 22 20C21 26 13 27 8 21C4 16 3 9 3 2Z");
  for (const { tone, far } of coats) {
    const soak = ctx.createLinearGradient(3, 2, 19, 25), at = far * 1.2 - 0.1, stop = (v: number) => Math.max(0, Math.min(1, v));
    soak.addColorStop(stop(at - 0.1), `rgb(${tone.join()})`);
    soak.addColorStop(stop(at + 0.1), `rgba(${tone.join()},0)`);
    ctx.fillStyle = far >= 1 ? `rgb(${tone.join()})` : soak;
    ctx.fill(blade);
  }
  ctx.strokeStyle = "#fff9f0";
  ctx.lineWidth = 1.6;
  ctx.stroke(blade);
  ctx.globalAlpha = 0.6;
  ctx.lineWidth = 1.1;
  ctx.stroke(new Path2D("M4.500 4.500C8 11 11 16 16 21"));
} });
/** A look as a cursor. Its pictures are decoded first: until they are, a browser shows its own arrow in their place. */
async function paint(look: Look, [across, down] = [look.hot, look.hot]) {
  const at = `${across} ${down}, auto`, urls = await Promise.all([1, 2].map((scale) => new Promise<string>((done) => sheet(scale, look).toBlob((blob) => done(URL.createObjectURL(blob!))))));
  const kept = urls.map((url) => { const image = new Image(); image.src = url; return image; });
  await Promise.all(kept.map((image) => image.decode().catch(() => {})));
  const set = `image-set(url("${urls[0]}") 1x, url("${urls[1]}") 2x) ${at}`;
  return { css: [set, `-webkit-${set}`].find((value) => CSS.supports("cursor", value)) ?? `url("${urls[0]}") ${at}`, kept };
}
/** The leaf's. Each is kept, since some part of the page may still be showing it. */
const pictures = new Map<string, ReturnType<typeof paint>>();
const picture = (coats: readonly Coat[]) => { const key = coats.map(({ tone, far }) => `${tone} ${far}`).join(" "); let one = pictures.get(key); if (!one) pictures.set(key, (one = paint(leaf(coats)))); return one; };

/** The wind's way: a point `t` of the way along the stream (0 to 1), and on in a straight line past its ends. */
function wind(spine: Float32Array, t: number): [number, number] {
  const last = spine.length / 2 - 1, p = (i: number, k: number) => spine[Math.max(0, Math.min(last, i)) * 2 + k], u = Math.max(0, Math.min(1, t)) * last, i = Math.min(last - 1, Math.floor(u)), f = u - i;
  const on = (t < 0 ? t : t > 1 ? t - 1 : 0) * last, end = t < 0 ? 0 : last - 1;
  return [0, 1].map((k) => {
    const [a, b, c, d] = [p(i - 1, k), p(i, k), p(i + 1, k), p(i + 2, k)];
    return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a))) + on * (p(end + 1, k) - p(end, k));
  }) as [number, number];
}

function shade(ctx: CanvasRenderingContext2D, deep: number) { ctx.shadowColor = `rgb(0 0 0 / ${deep})`; ctx.shadowBlur = 2.4 * ctx.getTransform().a; ctx.shadowOffsetY = 0.9 * ctx.getTransform().a; }
/** The Mac's is black in white; Windows' is white in black; a Linux desktop's is dark, with no tail. */
const arrow = (of: System): Look => ({ hot: 3, draw(ctx) {
  const shape = new Path2D(of === "mac" ? "M0 0V10.800C0 11.700 .9 12 1.500 11.400L3 9.900L4.700 13.700C5.300 15 7.300 14.200 6.800 12.900L5.100 9H7.600C8.500 9 8.800 8.200 8.200 7.600Z" : of === "windows" ? "M0 0V17L3.900 13.300L6.500 19.300L9.100 18.200L6.500 12.300H12Z" : "M0 0V17.500L4.700 13H12.300Z");
  ctx.save();
  if (of === "mac") shade(ctx, 0.45);
  ctx.strokeStyle = of === "windows" ? "#000" : "#fff";
  ctx.lineWidth = of === "linux" ? 2.4 : 2;
  ctx.stroke(shape);
  ctx.restore();
  ctx.fillStyle = of === "windows" ? "#fff" : of === "mac" ? "#000" : "#1d1d20";
  ctx.fill(shape);
} });
/** A link's hand: white in black on all three, its fingertip the point. */
const hand: Look = { hot: 8, draw(ctx) {
  const shape = new Path2D("M-1.400 .9C-1.500 -1 1.300 -1.200 1.600 .6L2.600 7.400C2.500 4.900 5 4.700 5.300 6.900L5.500 8.100C5.600 5.700 8 5.700 8.200 7.700L8.300 8.800C8.600 6.500 11 6.800 11 9.200V12C11 15.600 8.300 17.900 4.900 17.900C1.900 17.900 .4 16.300 -.9 14.600L-4.100 10.500C-5.100 9.200 -3.400 7.600 -2.100 8.700L.3 10.900Z");
  ctx.save();
  shade(ctx, 0.35);
  ctx.strokeStyle = "#000";
  ctx.lineWidth = 1.7;
  ctx.stroke(shape);
  ctx.restore();
  ctx.fillStyle = "#fff";
  ctx.fill(shape);
  ctx.strokeStyle = "#0002";
  ctx.lineWidth = 0.9;
  ctx.stroke(new Path2D("M3.100 10.800L3.700 14.200M5.500 10.800V14.200M8 10.800L7.600 14.200"));
} };
/** A pointer in some pose, as a cursor: the point stays the hand's, and the picture stands off from it. */
function posed({ hot, draw }: Look, { x, y, turn, size }: Pose) {
  const across = Math.max(hot, Math.ceil(hot - x)), down = Math.max(4, Math.ceil(4 - y));
  return paint({ hot: 0, draw(ctx) {
    ctx.translate(across + x + BODY[0], down + y + BODY[1]);
    ctx.rotate((turn * Math.PI) / 180);
    ctx.scale(size, size);
    ctx.translate(-BODY[0], -BODY[1]);
    draw(ctx);
  } }, [across, down]);
}

type Kind = "arrow" | "hand";
/** Give a part of the page its cursor. */
const put = (part: HTMLElement, css: string) => { if (part.style.getPropertyValue("--leaf-cursor") !== css) part.style.setProperty("--leaf-cursor", css); };
const LOOKS: Record<Kind, Look> = { arrow: arrow(system()), hand };

export class Cursor {
  private at: { x: number; y: number } | null = null;
  /** The likenesses in the air, and which of the visitor's own is showing. */
  private own: Record<Kind, HTMLCanvasElement> | null = null;
  private leaf: HTMLCanvasElement | null = null;
  private kind: Kind = "arrow";
  /** Over the whole window during a passage, to say what the pointer is: one element to restyle, where a rule for the page
   * would have all of it restyled at every step. */
  private pane: HTMLElement | null = null;
  /** The wind's way, where on it the pointer was when it was taken, and where in the window. */
  private spine: Float32Array = new Float32Array(4);
  private from = 0;
  private held: { x: number; y: number } | null = null;
  /** The site's links, over which the pointer is a hand. */
  private links: DOMRect[] = [];
  private film = 0;
  /** On the way home (and from how far along), rather than being taken. */
  private home: number | null = null;
  /** The last of the way home as cursors, when it begins, and when the real pointer took over. */
  private landing: Record<Kind, Awaited<ReturnType<typeof paint>>[]> | null = null;
  private near = TAKEN;
  private handed: number | null = null;
  private ready = false;
  /** The colour it has, or is on its way to; its coats on that way; and it done, as a cursor. */
  private tone: Tone = read("#c65a46");
  private coats: Coat[] = [{ tone: this.tone, far: 1 }];
  private done: Awaited<ReturnType<typeof picture>> | null = null;
  /** The part of the page that it is changing colour over. */
  private changing: HTMLElement | null = null;
  private turn = 0;

  /** Where the pointer is, as an event of its own says: a press as well as a move, since a hand may rest in one place through
   * every click. (A finger has none, and is left alone; nor has a click made with a key.) */
  see(event: MouseEvent) {
    if (event.type === "click" && !event.detail) return;
    this.at = (event as PointerEvent).pointerType === "touch" ? null : { x: event.clientX, y: event.clientY };
  }
  /** Start watching it. */
  watch() {
    if (this.ready || !matchMedia("(any-hover: hover) and (any-pointer: fine)").matches) return;
    this.ready = true;
    void picture(this.coats).then((one) => { if (!this.done) this.give(one, this.turn); });
    for (const type of ["pointermove", "pointerdown", "pointerover"] as const) addEventListener(type, (event) => this.see(event), { capture: true, passive: true });
    addEventListener("pointerover", (event) => { if (event.pointerType !== "touch") this.wear(event.target as Element); }, { capture: true, passive: true });
    document.documentElement.addEventListener("pointerleave", () => { this.at = null; });
  }
  /** The leaf as it is now, for the whole page. Every element takes its cursor from what it stands in, so a new one on the page
   * itself has all of it restyled: each part of the page has its own, and they are given it one to a frame. All of them,
   * since a browser shows the cursor of a part it comes to before it says that it has. (One that is built later takes the
   * page's.) */
  private give(one: NonNullable<typeof this.done>, turn: number, but: HTMLElement | null = null) {
    this.done = one;
    const parts = [document.documentElement, ...document.querySelectorAll<HTMLElement>("[data-leaf]")].filter((part) => part !== but);
    const next = () => { if (turn !== this.turn) return; const part = parts.shift(); if (part) { put(part, one.css); requestAnimationFrame(next); } };
    if (this.at) this.wear(document.elementFromPoint(this.at.x, this.at.y));
    next();
  }
  /** (One that has just been built, or that its turn hasn't come to.) */
  private wear(under: Element | null) {
    const part = under?.closest<HTMLElement>("[data-leaf]");
    if (part && part !== this.changing && this.done) put(part, this.done.css);
  }

  /** Take the colour of a kind's petals, in step with the page. A cursor can't fade, so the new colour soaks up the leaf from
   * its tip, in pictures that are each painted shortly before they are due. */
  colour([foot, middle]: readonly string[]) {
    const tone = between(read(foot), read(middle), 0.62), STEPS = 6, TAKES = 780;
    if (tone.join() === this.tone.join()) return;
    this.tone = tone;
    const turn = ++this.turn, whole: Coat[] = [{ tone, far: 1 }], under = this.coats.slice(-2);
    const on = document.documentElement.dataset.cursor === "leaf" && this.at && !reducedMotion() ? document.elementFromPoint(this.at.x, this.at.y)?.closest<HTMLElement>("[data-leaf]") ?? null : null;
    this.changing = on;
    if (!on) this.coats = whole;
    if (!this.ready) return;
    void picture(whole).then((one) => { if (turn === this.turn) this.give(one, turn, on); });
    if (on) void (async () => {
      const began = performance.now();
      for (let i = 1; i <= STEPS; i += 1) {
        const coats = i === STEPS ? whole : [...under, { tone, far: i / STEPS }], due = began + (i / STEPS) * TAKES;
        await pause(due - 110 - performance.now());
        if (turn !== this.turn) return;
        const one = await picture(coats);
        await pause(due - performance.now());
        if (turn !== this.turn) return;
        this.coats = coats;
        put(on, one.css);
      }
      this.changing = null;
    })();
  }

  /** The leaf, at rest; or, with `null`, the visitor's own pointer. */
  is(what: "leaf" | null) {
    if (what && !this.pane && document.documentElement.dataset.cursor === what) return;
    for (const one of [this.own?.arrow, this.own?.hand, this.leaf, this.pane]) one?.remove();
    for (const { kept } of [...this.landing?.arrow ?? [], ...this.landing?.hand ?? []]) for (const { src } of kept) URL.revokeObjectURL(src);
    this.own = this.leaf = this.pane = this.landing = null;
    if (!this.ready) return;
    if (what) document.documentElement.dataset.cursor = what; else delete document.documentElement.dataset.cursor;
    if (what && this.at) this.wear(document.elementFromPoint(this.at.x, this.at.y));
  }

  /** So far along the wind from where the pointer was, and so far to its side. */
  private blown(along: number, aside: number) {
    const { spine, from } = this, [x0, y0] = wind(spine, from), [x, y] = wind(spine, from + along), [ax, ay] = wind(spine, from + along - 0.01), [bx, by] = wind(spine, from + along + 0.01), d = Math.hypot(bx - ax, by - ay) || 1;
    return [x - x0 - ((by - ay) / d) * aside, y - y0 + ((bx - ax) / d) * aside];
  }
  /** The visitor's own: taken, it shivers in the first of the wind, then tumbles off down the stream with the petals. It
   * comes home the same way, but for the shiver. */
  private pose(film: number): Pose {
    const u = Math.max(0, Math.min(1, film / GONE)), far = Math.max(0, film - TAKEN) / (GONE - TAKEN), go = Math.min(1, far) ** 2;
    const shiver = this.home !== null && this.home > 0.34 * GONE ? 0 : Math.sin(film * 52) * 7 * smooth(0, 0.08, u) * (1 - smooth(0.1, 0.34, u));
    const [x, y] = this.blown(go * 0.36, Math.sin(Math.min(1, far) * 9) * 26 * Math.min(1, far));
    return { x, y, turn: shiver + go * 640, size: 1 - 0.25 * go };
  }
  /** Paint the last of the way home, for this wind. */
  private async land() {
    const landing: NonNullable<typeof this.landing> = (this.landing = { arrow: [], hand: [] }), kinds: Kind[] = this.kind === "hand" ? ["hand", "arrow"] : ["arrow", "hand"];
    this.near = TAKEN;
    for (let film = TAKEN; film < GONE; film += 0.01) { const { x, y } = this.pose(film); if (Math.hypot(x, y) > NEAR) break; this.near = film; }
    for (const kind of kinds) for (let i = 0; i < STEPS; i += 1) {
      const one = await posed(LOOKS[kind], this.pose(TAKEN + ((i + 0.5) / STEPS) * (this.near - TAKEN)));
      if (this.landing !== landing) return;
      landing[kind].push(one);
    }
  }

  /** The start of a passage, there or back. */
  private take(film: number, spine: Float32Array) {
    const { x, y } = (this.held = this.at) ?? { x: -1, y: -1 };
    this.home = document.documentElement.dataset.cursor === "leaf" ? film : null;
    this.film = film;
    this.spine = spine;
    this.handed = null;
    this.links = [...document.querySelectorAll(".site :is(a, button)")].map((one) => one.getBoundingClientRect()).filter((box) => box.width && box.bottom > 0 && box.top < innerHeight);
    this.kind = this.over();
    const fly = (look: Look) => {
      const one = sheet(3, look);
      one.setAttribute("aria-hidden", "true");
      one.style.cssText = `position:fixed;left:${-look.hot}px;top:${-look.hot}px;z-index:60;width:${SIZE}px;height:${SIZE}px;pointer-events:none;opacity:0;will-change:transform`;
      document.body.append(one);
      return one;
    };
    this.own = { arrow: fly(LOOKS.arrow), hand: fly(LOOKS.hand) };
    this.leaf = fly(leaf(this.coats));
    const off = (t: number) => { const [a, b] = wind(spine, t); return Math.hypot(a - x, b - y); };
    this.from = Array.from({ length: 61 }, (_, i) => i / 60).reduce((best, t) => (off(t) < off(best) ? t : best), 0);
    const pane = (this.pane = document.createElement("div"));
    pane.setAttribute("aria-hidden", "true");
    pane.style.cssText = "position:fixed;inset:0;z-index:59";
    // (A click goes through to what is under it, which may turn the passage round.)
    pane.addEventListener("click", ({ clientX, clientY }) => {
      pane.style.pointerEvents = "none";
      const under = document.elementFromPoint(clientX, clientY)?.closest<HTMLElement>("a, button");
      pane.style.pointerEvents = "";
      under?.click();
    });
    document.body.append(pane);
    if (this.home !== null) void this.land();
  }
  private over(): Kind { const { at } = this; return at && this.links.some((box) => at.x > box.left && at.x < box.right && at.y > box.top && at.y < box.bottom) ? "hand" : "arrow"; }
  private point(css: string) { this.pane!.style.setProperty("cursor", css, "important"); }

  /** The passage, `film` seconds in; `spine` is the wind's way. */
  drift(film: number, spine: Float32Array) {
    if (!this.ready) return;
    // (The leaf that landed goes once the real one is sure to be showing in its place.)
    if (film >= SETTLED + 0.12) { if (this.pane || document.documentElement.dataset.cursor !== "leaf") this.is("leaf"); return; }
    if (!this.pane) { if (film >= SETTLED && document.documentElement.dataset.cursor === "leaf") return; this.take(film, spine); }
    // Turned back on the way there.
    if (film < this.film && this.home === null) { this.home = film; void this.land(); }
    this.film = film;
    if (this.home !== null) this.kind = this.over();
    // One that hasn't been seen (a key opened her page, say, or it is off the window) can't be drawn, so the real one stays, and
    // changes on the way.
    if (!this.held) { this.point(film > GONE / 2 && this.done ? this.done.css : this.kind === "hand" ? "pointer" : "default"); return; }
    const { at, kind, near } = this, leaf_ = this.leaf!, own = this.own!, landing = this.landing?.[kind];
    // The real pointer: none while a likeness flies, and home again before it is quite there.
    const step = Math.floor(((film - TAKEN) / (near - TAKEN)) * STEPS), real = this.home === null || film > near ? null : film <= TAKEN ? (kind === "hand" ? "pointer" : "default") : landing?.[Math.min(STEPS - 1, step)]?.css ?? null;
    this.point(film >= SETTLED && this.done ? this.done.css : real ?? "none");
    if (!real) this.handed = null; else this.handed ??= film;
    for (const one of [own.arrow, own.hand, leaf_]) one.style.opacity = "0";
    if (!at) return;
    // (A browser may be a frame or two late with a new cursor, so the likeness stays for as long.)
    if (this.handed === null || film > this.handed - 0.05) {
      const { x, y, turn, size } = this.pose(film), one = own[kind], hot = LOOKS[kind].hot;
      one.style.transformOrigin = `${hot + BODY[0]}px ${hot + BODY[1]}px`;
      one.style.transform = `translate(${at.x + x}px, ${at.y + y}px) rotate(${turn}deg) scale(${size})`;
      one.style.opacity = String(1 - smooth(0.76, 1, film / GONE));
    }
    // And the leaf, from upwind on the same gust, swinging from side to side as leaves do and slower as it nears. Let go, it is
    // the wind's, and no longer follows the hand.
    const v = Math.max(0, Math.min(1, (film - SETS_OUT) / (SETTLED - SETS_OUT))), follows = this.home === null ? 1 : smooth(0.8, 1, v), held = this.held ?? at;
    const left = (1 - v) ** 1.8, swing = Math.sin(left * 10.5) * left, [lx, ly] = this.blown(-left * 0.2, swing * 90);
    leaf_.style.transformOrigin = "3px 3px";
    leaf_.style.transform = `translate(${held.x + (at.x - held.x) * follows + lx}px, ${held.y + (at.y - held.y) * follows + ly}px) rotate(${swing * 95 - left * 60}deg)`;
    leaf_.style.opacity = String(smooth(0, 0.2, v) * (1 - smooth(SETTLED, SETTLED + 0.1, film)));
  }
}
