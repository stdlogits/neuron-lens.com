// Runs Daughter's page: the clicks that wake it, the passage there and back, the tree's breeze, and the change from day to
// night. One clock drives it all, and everything drawn is read off that clock (film.ts), so a passage turned round half
// way goes back the way it came.
import { flushSync, tick, untrack } from "svelte";
import { theme } from "../lib/theme";
import { passage, show } from "../lib/passage.svelte";
import Daughter from "./Daughter.svelte";
import { KINDS } from "./kinds";
import { VIEWS, beds, type Bed, type View } from "./beds.svelte";
import { phaseOf } from "./moon";
import { hanging } from "./vine";
import { floating } from "./pond";
import { lettered, paint, SONG, write, written, type Glyphs } from "./paint";
import { PICTURES, VIEWS_DRAWN, pictureOf } from "./garland";
import { PAPER, SWEEP, Stage, type Mote } from "./stage";
import { GLYPHS, PLACES, breeze } from "./shaders";
import { Cursor } from "./cursor";
import { grow, growing, nearest, seeded, type Seat, type Tree } from "./tree";
import { COVERED, END, arrival, front, growth } from "./film";
import { glossed } from "./neurons";
import { router } from "../lib/router.svelte";

/** Petals that only pass through. */
const SPARE = 220;
/** The way back runs a little quicker than the way there. */
const BACK = 1.48;
/** What each click from the third on does: how far the red has spread in the name (px), how hard the name beats, how far
 * its ring goes (a share of the screen's diagonal), how far the page is pushed (px), and the petals shaken loose. */
const BEATS: Record<number, { seep: number; beat: number; ring: number; push: number; petals: number }> = {
  3: { seep: 30, beat: 1, ring: 0, push: 0, petals: 0 },
  4: { seep: 48, beat: 1.05, ring: 0.26, push: 2, petals: 1 },
  5: { seep: 70, beat: 1.09, ring: 0.45, push: 4, petals: 3 },
  6: { seep: 98, beat: 1.14, ring: 0.7, push: 7, petals: 6 },
  7: { seep: 150, beat: 1.2, ring: 1, push: 12, petals: 11 },
  8: { seep: 260, beat: 1.3, ring: 0, push: 0, petals: 0 },
};
const SPRING = "linear(0, 0.5 9%, 1.05 20%, 1.16 27%, 1.08 37%, 0.96 50%, 0.985 63%, 1.01 76%, 1)";
const RED = { light: "#a43b2c", dark: "#e07a64" };

const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
const breath = () => pause(0);
const nextFrame = () => new Promise((done) => requestAnimationFrame(done));
const smooth = (from: number, to: number, v: number) => { const t = Math.max(0, Math.min(1, (v - from) / (to - from))); return t * t * (3 - 2 * t); };
const ease = (from: number, to: number, dt: number, takes: number) => { const next = from + (to - from) * (1 - Math.exp((-dt * 4) / takes)); return Math.abs(next - to) < 0.002 ? to : next; };

const GROWS = { mlp: growing, ov: hanging, q: hanging, k: hanging, tokens: floating } as const;
/** A puff of air the pointer has pushed: where it is, how fast it goes (px a second), how hard and how old. */
interface Puff { x: number; y: number; vx: number; vy: number; hard: number; age: number }

/** What her page hands over once it's mounted. */
export interface Set_ {
  root: HTMLElement;
  /** The tree's part of the page: the words it grows round, and how far down it may come. */
  hero: HTMLElement;
  words: HTMLElement;
  mark: HTMLElement;
  tools: HTMLElement;
  lamp: () => HTMLElement | null;
}
export interface Portrait { canvas: HTMLCanvasElement; size: number; view: View; flower: number; open: number; /** The last one's picture, and how much of it still shows. */ under?: [HTMLCanvasElement, number] }
/** How large a circuit's flowers are painted, in px, and their radius in that. */
export const BLOOM = { size: 128, r: 54 };

class Director {
  private cursor = new Cursor();
  tree = $state.raw<Tree | null>(null);
  /** What the tree bears. */
  view = $state<View>("mlp");
  bed = $state.raw<Bed>(beds.have.mlp!);
  /** The beds are changing. */
  sweeping = $state(false);
  /** Whether the tree that is up came in on a sweep. */
  landed = false;
  /** Her page is over the site's (while one gives way to the other) rather than alone. */
  over = $state(true);
  /** The passage is done and the page can be used. */
  resting = $state(false);
  /** The window is being dragged: how much wider the page is than the one the tree was grown for. */
  across = $state(1);
  /** The flowers are on their way to the places a new size gives them. */
  moving = $state(false);
  /** No WebGL here: her page draws its blossoms plainly. */
  plain = $state(false);
  /** Where the chosen blossom's ring stands off its place, and how much of it shows: her page is told each frame. */
  onframe: ((x: number, y: number, shown: number, drawn: number) => void) | null = null;

  private stage: Stage | null = null;
  private readying: Promise<void> | null = null;
  private set: Set_ | null = null;
  private there = false;
  private turn = 0;

  private film = 0;
  private way: -1 | 0 | 1 = 0;
  /** The page came in on the wind, with no wash (her own address). */
  private blown = false;
  private far = 1;
  private origin: [number, number] = [0, 0];
  private time = 0;
  private last = 0;
  private running = 0;
  private night = 0;
  private rings: { born: number; reach: number; strength: number; width: number }[] = [];
  /** Until when petals are falling that a click shook loose. */
  private falling = 0;
  private hand = { x: 0, y: 0, at: 0, run: 0, let_: 0 };
  private puffs: Puff[] = [];
  /** How far the air has moved each flower's head (across, down, in gaps) and how hard its petals tremble; and how fast it goes. */
  private air = new Float32Array(PLACES * 3);
  private sway = new Float32Array(PLACES * 2);
  private chosen: Seat | null = null;
  private move: { tree: Tree; from: Float32Array; to: Float32Array; wide: [number, number]; t: number; grow: number; planted: boolean } | null = null;
  private wood = growth(END);
  private stale = false;
  private settling = 0;
  private fitting = 0;
  private shown = new Float32Array(PLACES).fill(1);
  private lift = new Float32Array(PLACES);
  private wanted = new Float32Array(PLACES).fill(1);
  private raised = new Float32Array(PLACES);
  /** The change from one bed to another: from which, to which, how far it has gone in its own seconds, and which way. */
  private sweep: { from: { view: View; bed: Bed; tree: Tree }; to: { view: View; bed: Bed; tree: Tree }; t: number; way: 1 | -1; fast: number } | null = null;
  /** The view asked for last, which the tree is on its way to. */
  private asked: View = "mlp";
  private calm = 1;
  /** Trees grown for this size already, by view. */
  private grove = new Map<View, Promise<Tree | null>>();
  private phase = phaseOf(new Date());
  private stains: { x: number; y: number; kind: number; seed: number; spread: number; left: number }[] = [];
  /** Where the page's words are, in its first part. */
  private text: [number, number, number, number] = [-9, -9, -9, -9];
  private entrances: Animation[] = [];
  /** How far down the page the window is: kept, since asking for it in a frame has the page laid out there and then. */
  private down = 0;
  /** How much of the ring round the chosen flower is drawn: under 0 it waits, and it is done at 1. */
  private pen = -0.15;
  private portrait: { get: () => Portrait | null; seen: number } | null = null;
  private blooms = new Map<string, HTMLCanvasElement>();
  private unpainted: { canvas: HTMLCanvasElement; bed: Bed; flower: number; night: number; bare?: boolean; done: () => void }[] = [];
  /** The sheet every petal is cut from, and the one the characters are on. */
  painted: { sheet: HTMLCanvasElement; glyphs: Glyphs } | null = null;
  /** How far the tree has given its flowers up to the whole model's view (Whole.svelte), and drawn its wood in: 0 to 1 each. */
  private lent = { flowers: 0, wood: 0 };
  /** The site's atlas with her red still in it, which fades as the page is left. */
  private blush: HTMLCanvasElement | null = null;

  // --- the clicks ---------------------------------------------------------------------------------------------------

  /** The `n`th click in a row on the site's name. (One made with a key has no place.) */
  knock(n: number, mark: HTMLElement, click: MouseEvent) {
    this.cursor.see(click);
    const beat = BEATS[n];
    if (!beat) return;
    const box = mark.getBoundingClientRect();
    if (n === 3) this.dip(mark, click.detail || click.type === "pointerup" ? click.clientX - box.left : box.width / 2, box.height / 2);
    this.ready();
    this.seep(mark, beat.seep);
    if (still()) return;
    if (beat.beat > 1) mark.animate({ transform: ["scale(1)", `scale(${beat.beat})`, "scale(0.985)", "scale(1)"], offset: [0, 0.2, 0.6, 1], easing: ["cubic-bezier(.2,.7,.3,1)", "cubic-bezier(.4,0,.4,1)", "ease-out"] }, { duration: 520 + n * 30, composite: "add" });
    if (beat.ring) this.ring(box, beat, n);
  }

  /** The clicks stopped: the red draws back out of the name, and the page that was made ready is put away. */
  lapse() {
    if (this.there || this.way) return;
    const mark = document.querySelector<HTMLElement>(".site .mark");
    if (mark) this.ebb(mark, 900);
    this.drop();
    show("on", null);
  }

  private dip(mark: HTMLElement, x: number, y: number) {
    try { CSS.registerProperty({ name: "--seep", syntax: "<length>", inherits: false, initialValue: "0px" }); } catch { /* registered already, or it can't be */ }
    const red = RED[theme.mode];
    Object.assign(mark.style, { backgroundImage: `radial-gradient(circle at ${x}px ${y}px, ${red} calc(var(--seep) - 16px), var(--ink) calc(var(--seep) + 4px))`, webkitBackgroundClip: "text", backgroundClip: "text", webkitTextFillColor: "transparent" });
  }
  private seep(mark: HTMLElement, to: number, takes = 620) {
    const from = getComputedStyle(mark).getPropertyValue("--seep") || "0px";
    mark.style.setProperty("--seep", `${to}px`);
    return mark.animate({ "--seep": [from, `${to}px`] } as PropertyIndexedKeyframes, { duration: takes, easing: "cubic-bezier(.2,.6,.3,1)" });
  }
  private ebb(mark: HTMLElement, takes: number) {
    this.seep(mark, 0, takes).finished.then(() => { if (mark.style.getPropertyValue("--seep") === "0px") for (const name of ["background-image", "-webkit-background-clip", "background-clip", "-webkit-text-fill-color", "--seep"]) mark.style.removeProperty(name); }).catch(() => {});
  }

  /** A beat's ring: drawn on the page as wet colour, and felt by the page, which it pushes outward as it passes. */
  private ring(box: DOMRect, { ring, push, petals }: (typeof BEATS)[number], n: number) {
    const x = box.left + box.width / 2, y = box.top + box.height / 2, reach = Math.hypot(innerWidth, innerHeight) * ring;
    if (this.stage) {
      this.stage.origin = [x + scrollX, y + scrollY];
      this.rings.push({ born: this.time, reach, strength: 0.3 + (n - 4) * 0.22, width: 16 + (n - 4) * 9 });
      this.stage.shake({ left: box.left, top: box.top + scrollY, width: box.width, height: box.height }, petals, 90 + n * 22, this.time);
      this.falling = this.time + 3.3;
      this.run();
    }
    for (const block of blocks()) {
      const at = block.getBoundingClientRect(), dx = at.left + at.width / 2 - x, dy = at.top + at.height / 2 - y, d = Math.max(1, Math.hypot(dx, dy)), near = Math.hypot(Math.max(0, at.left - x, x - at.right), Math.max(0, at.top - y, y - at.bottom));
      if (near > reach) continue;
      const by = push * (1 - 0.6 * (near / reach));
      block.animate({ transform: ["none", `translate(${(dx / d) * by}px, ${(dy / d) * by}px)`, "none"], offset: [0, 0.24, 1], easing: ["cubic-bezier(.2,.7,.3,1)", SPRING] }, { duration: 760, delay: (near / 1900) * 1000, composite: "add" });
    }
  }

  // --- getting ready ------------------------------------------------------------------------------------------------

  /** Her page has mounted (or gone, with null). */
  hold(set: Set_ | null) { this.set = set; }
  sit(get: () => Portrait | null) { this.portrait = { get, seen: 0 }; return () => { this.portrait = null; }; }
  /** The portrait has changed: draw it again with the next frame. */
  redraw() { if (this.portrait) this.portrait.seen = 0; this.run(); }

  /** The second click, or a hand on her page's name: do all that can be done ahead, a little at a time, so that the
   * passage has nothing to wait for. */
  ready() {
    void (async () => {
      const { there } = this;
      if (there) { if (!this.resting) return; await this.under(); } else await this.mount(6);
      await breath();
      if (this.there !== there || this.way || still() || !this.stage || !this.tree || scrollY > 200) return;
      this.sow(false);
    })().catch(() => {});
  }

  private prepare() {
    return (this.readying ??= (async () => {
      this.night = theme.mode === "dark" ? 1 : 0;
      this.cursor.watch();
      this.down = scrollY;
      addEventListener("scroll", () => { this.down = scrollY; }, { passive: true });
      const face = lettered(), sheet = paint();
      await breath();
      // (On a line that has stalled, the page opens in the device's own face.)
      await Promise.race([face, pause(4000)]);
      const glyphs = write(glossed, GLYPHS);
      await breath();
      try {
        const stage = (this.stage = new Stage(sheet, glyphs));
        this.painted = { sheet, glyphs };
        while (!stage.ready()) await pause(16);
        this.plain = false;
      } catch (error) {
        console.warn("Daughter's tree is drawn plainly here:", error);
        this.stage = null;
        this.plain = true;
        return;
      }
      const { canvas } = this.stage;
      canvas.setAttribute("aria-hidden", "true");
      canvas.style.cssText = "position:absolute;left:0;top:0;z-index:4;pointer-events:none";
      canvas.addEventListener("webglcontextlost", () => this.lose());
      this.size(innerHeight);
      document.body.append(canvas);
      // (Her page sees to it while it is up. Left at an old size on the site, it would have the site scroll sideways.)
      addEventListener("resize", () => { if (!this.tree) this.size(innerHeight); });
      const denser = () => matchMedia(`(resolution: ${devicePixelRatio}dppx)`).addEventListener("change", () => { this.size(this.sweep || this.move ? 0 : this.tree?.height ?? 0); this.run(); denser(); }, { once: true });
      denser();
      new MutationObserver(() => this.run()).observe(document.documentElement, { attributeFilter: ["data-theme"] });
      matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => this.run());
      document.addEventListener("visibilitychange", () => { if (!document.hidden) this.run(); });
    })());
  }

  /** The graphics are gone: go on without them, from wherever this was. */
  private lose() {
    const { move } = this;
    this.stage?.canvas.remove();
    this.stage = this.readying = this.album = this.sweep = this.move = null;
    this.sweeping = this.moving = false;
    for (const { canvas, bed, flower, bare, done } of this.unpainted.splice(0)) if (!bare) { plainly(canvas, bed, flower); done(); }
    this.plain = true;
    if (this.way) this.settle();
    else if (this.asked !== this.view) void this.change();
    if (move) void this.refit();
  }

  private size(height: number) { this.stage?.resize(document.documentElement.clientWidth, Math.max(innerHeight, height)); }

  /** Put her page in, unseen, and grow its tree, for no more than `slice` ms at a stretch. */
  private mounting: Promise<void> | null = null;
  private round = 0;
  private mount(slice: number) {
    return (this.mounting ??= (async () => {
      const { route } = router, round = ++this.round;
      await Promise.all([this.prepare(), route.page === "daughter" ? beds.load((this.asked = route.view)).catch(() => { this.asked = "mlp"; }) : (this.asked = "mlp")]);
      // (Given up meanwhile: there is no page to put in.)
      if (round !== this.round) return;
      this.view = this.asked;
      this.bed = beds.have[this.view]!;
      await nextFrame();
      if (!passage.Hers) { this.over = true; this.resting = false; show(passage.site, Daughter as never); }
      await tick();
      await Promise.race([document.fonts.ready, pause(1000)]);
      await breath();
      if (round !== this.round) return;
      const first = await this.lay(slice);
      await breath();
      if (round !== this.round) return;
      if (this.stage && this.tree) this.stage.plant(this.tree, this.bed);
      if (this.stage && first) { await breath(); if (!this.way && !this.resting) this.stage?.warm(); }
    })().catch((error) => { this.mounting = null; throw error; }));
  }
  /** Take her page's things away with it. */
  private drop() {
    this.tree = null;
    this.move = null;
    this.moving = false;
    this.sweep = null;
    this.sweeping = false;
    this.calm = 1;
    this.grove.clear();
    this.stale = false;
    this.wood = growth(END);
    this.stretch(1);
    clearTimeout(this.settling);
    this.mounting = null;
    this.round += 1;
    this.stains = [];
    this.chosen = null;
    this.puffs = [];
    this.air.fill(0);
    this.sway.fill(0);
    this.sown = "";
    this.lent = { flowers: 0, wood: 0 };
    if (!this.rings.length && this.time > this.falling) this.stage?.clear();
  }

  /** Grow the tree for the page's size, and give the page to it. */
  private async lay(slice: number) {
    const first = !this.tree, grown = await this.grown(slice, this.view);
    if (!grown) return false;
    this.take(grown);
    return first;
  }
  private take(tree: Tree) {
    hero(this.set!.hero, tree);
    this.stretch(1);
    this.grove.set(this.view, Promise.resolve(tree));
    this.tree = tree;
    this.size(tree.height);
  }
  private async grown(slice: number, view: View) {
    const { set } = this;
    if (!set) return null;
    // (On a small screen the tree says how tall its part of the page is. Measured here without what it last said.)
    const { style } = set.hero, tall = style.height, down = scrollY;
    style.transition = "none";
    style.height = "";
    const base = set.hero.getBoundingClientRect(), box = set.words.getBoundingClientRect(), tools = set.tools.getBoundingClientRect();
    style.height = tall;
    void set.hero.offsetHeight;
    style.transition = "";
    // (A page that is shorter for a moment can't stay scrolled so far down.)
    if (scrollY !== down) scrollTo({ top: down, behavior: "instant" });
    const within = ({ left, top, right, bottom }: DOMRect) => ({ left: left - base.left, top: top - base.top, right: right - base.left, bottom: bottom - base.top });
    // (What a small screen's tree keeps to is the page's own margin, which is wider where a phone on its side has its camera.)
    const margin = parseFloat(getComputedStyle(set.words).paddingLeft), keeps = within(box);
    const bed = await beds.load(view), grown = await grow(slice, GROWS[view](bed, base.width, base.height, { ...keeps, left: keeps.left + margin }, within(tools)));
    return this.set === set ? grown : null;
  }
  /** The tree of a view at this size, grown once. */
  private treeFor(view: View, slice: number) {
    let one = this.grove.get(view);
    if (!one) {
      this.grove.set(view, (one = this.grown(slice, view)));
      void one.catch(() => { if (this.grove.get(view) === one) this.grove.delete(view); });
    }
    return one;
  }
  /** Grow the other views' trees while nothing else is going on, so that a change has nothing to wait for. */
  private ahead() {
    const idle = () => new Promise<void>((done) => ("requestIdleCallback" in window ? requestIdleCallback(() => done(), { timeout: 1500 }) : setTimeout(done, 120)));
    const { set, fitting } = this;
    void (async () => {
      await pause(500);
      for (const view of VIEWS) {
        await idle();
        if (this.set !== set || this.fitting !== fitting || !this.resting || !this.stage) return;
        await this.treeFor(view, 4);
      }
      await beds.read();
    })().catch(() => {});
  }

  // --- from one bed to another ---------------------------------------------------------------------------------------

  /** Show another view on the tree. Its petals fly to their new places on the wind; asked for the old one again, they turn
   * round where they are, and asked for a third they finish first, faster. Off the screen, or with less motion asked for,
   * it changes at once. */
  show(view: View) {
    if (view === this.asked) return;
    this.asked = view;
    const { sweep } = this;
    if (sweep) {
      if (view === (sweep.way > 0 ? sweep.from : sweep.to).view) sweep.way = sweep.way > 0 ? -1 : 1;
      else sweep.fast = 2.4;
      return;
    }
    if (this.resting) void this.change();
  }
  /** Whether enough of the tree is on the screen for a change to be watched. */
  inSight() {
    if (!this.set || !this.resting || !this.stage || this.lent.wood === 1 || still()) return false;
    const box = this.set.hero.getBoundingClientRect();
    return Math.min(innerHeight, box.bottom) - Math.max(0, box.top) >= 140;
  }
  private async change() {
    const view = this.asked;
    if (view === this.view || !this.set) return;
    // (If it can't be loaded, the view is left as it was, and may be asked for again.)
    const tree = await this.treeFor(view, 14).catch(() => { if (this.asked === view) this.asked = this.view; return null; }), { stage, set } = this;
    // (Asked for another by now, or being resized, or left: whatever comes next sees to it.)
    if (!tree || !set || this.asked !== view || this.sweep || this.move || !this.resting || this.stale) return;
    const to = { view, bed: beds.have[view]!, tree }, box = set.hero.getBoundingClientRect();
    if (!stage || !this.inSight()) {
      this.landed = false;
      this.bear(to);
      hero(set.hero, tree);
      if (stage) { this.size(tree.height); this.replant(tree); }
      return;
    }
    this.size(Math.max(tree.height, this.tree!.height));
    stage.sow(tree, to.bed, { top: Math.max(0, -box.top), bottom: Math.min(box.height, innerHeight - box.top) });
    this.sweep = { from: { view: this.view, bed: this.bed, tree: this.tree! }, to, t: 0, way: 1, fast: 1 };
    this.sweeping = true;
    hero(set.hero, tree);
    this.run();
  }
  private bear({ view, bed, tree }: { view: View; bed: Bed; tree: Tree }) {
    this.view = view;
    this.bed = bed;
    this.tree = tree;
    this.chosen = null;
    this.pen = -0.15;
    this.stains = [];
    this.puffs = [];
    for (const list of [this.air, this.sway, this.lift, this.raised]) list.fill(0);
    this.shown.fill(1);
    this.wanted.fill(1);
  }
  private blowOver(dt: number) {
    const { sweep, stage } = this;
    this.calm = ease(this.calm, sweep ? 0 : 1, dt, sweep ? 0.5 : 1.6);
    if (!sweep || !stage) return;
    sweep.t = Math.max(0, Math.min(SWEEP, sweep.t + dt * sweep.way * sweep.fast));
    if (sweep.way > 0 ? sweep.t < SWEEP : sweep.t > 0) return;
    const there = sweep.way > 0, now = there ? sweep.to : sweep.from;
    this.landed = true;
    this.sweep = null;
    stage.reap(there);
    if (there) this.bear(now); else { this.pen = -0.15; hero(this.set!.hero, now.tree); }
    this.sown = "";
    this.cast([]);
    this.tell(true);
    this.sweeping = false;
    this.size(now.tree.height);
    if (this.asked !== this.view) setTimeout(() => void this.change());
  }

  private stretch(across: number) {
    this.across = across;
    if (this.stage) this.stage.across = across;
  }
  /** The window is changing size. The tree stretches with it, and grows again to fit once it has stopped. */
  resized() {
    if (!this.set) return;
    if (!this.tree) { this.stale = true; return; }
    // Made ready and not on yet: put away, to be made again at the new size.
    if (!this.there && !this.way) { this.drop(); this.size(innerHeight); show("on", null); return; }
    this.stale = true;
    this.reread();
    this.grove.clear();
    this.fitting += 1;
    // (Between two beds: be done with that at once.)
    if (this.sweep) { this.sweep.t = this.sweep.way > 0 ? SWEEP : 0; this.blowOver(0); }
    const { tree, stage } = this;
    this.stretch(document.documentElement.clientWidth / tree.width);
    if (stage) { this.size(Math.max(tree.height, this.move?.tree.height ?? 0)); this.frame(performance.now(), true); this.run(); }
    clearTimeout(this.settling);
    this.settling = window.setTimeout(() => void this.refit(), 140);
  }
  /** Move to the tree the page's new size asks for: the wood draws in, the flowers glide to their new places, and the
   * branches grow back out to them. */
  private async refit() {
    if (!this.set || !this.resting) return;
    const turn = ++this.fitting, view = this.view, grown = await this.grown(8, view);
    if (!grown || turn !== this.fitting || !this.resting) return;
    this.stale = false;
    const { stage } = this;
    if (!stage || still()) {
      this.take(grown);
      if (stage) this.replant(grown);
      this.ahead();
      if (this.asked !== this.view) void this.change();
      return;
    }
    const wide = document.documentElement.clientWidth;
    this.move = { tree: grown, from: stage.places(), to: stage.places(grown), wide: [wide, grown.width], t: 0, grow: this.wood, planted: false };
    this.moving = true;
    hero(this.set.hero, grown);
    this.size(Math.max(this.tree?.height ?? 0, grown.height));
    this.run();
  }
  private replant(tree: Tree, stay = false) {
    this.stage!.plant(tree, this.bed, stay);
    this.sown = "";
    this.cast([]);
    this.tell(true);
    this.run();
  }
  private step(dt: number) {
    const { move, stage } = this;
    if (!move || !stage) return;
    const DRAWN = 0.28, OUT = 0.95;
    move.t += dt;
    if (!move.planted && move.t >= DRAWN) {
      move.planted = true;
      const across = document.documentElement.clientWidth / move.tree.width, { stale } = this;
      flushSync(() => { this.tree = move.tree; this.stretch(across); });
      this.replant(move.tree, true);
      this.stale = stale;
    }
    this.wood = move.planted ? growth(1 + 1.75 * Math.min(1, (move.t - DRAWN) / OUT)) : move.grow * (1 - smooth(0, DRAWN, move.t)) ** 1.4;
    const width = document.documentElement.clientWidth, t = Math.min(1, move.t / 1);
    stage.between(move.from, move.to, t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2, [width / move.wide[0], width / move.wide[1]]);
    this.tell(true);
    if (move.t < DRAWN + OUT) return;
    this.move = null;
    this.moving = false;
    this.wood = growth(END);
    this.size(move.tree.height);
    this.grove.set(this.view, Promise.resolve(move.tree));
    this.ahead();
    if (this.asked !== this.view) void this.change();
  }

  /** Cast the petals from the site's page as it stands, unless they have been already; or on the wind (`blown`). */
  private sown = "";
  private sow(blown: boolean) {
    const now = `${innerWidth} ${innerHeight} ${theme.mode} ${blown || document.querySelector(".site")?.textContent?.length}`;
    if (now === this.sown) return;
    this.sown = now;
    this.cast(blown ? [] : specks());
  }

  private cast(motes: Mote[]) {
    if (!this.stage || !this.set) return;
    const box = this.set.mark.getBoundingClientRect();
    this.origin = [box.left + box.width / 2, box.top + scrollY + box.height / 2];
    this.far = Math.max(...[[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => Math.hypot(x * this.stage!.width - this.origin[0], y * innerHeight - this.origin[1])));
    const random = seeded(5), { width } = this.stage;
    const from = motes.length ? motes : Array.from({ length: 200 }, (): Mote => ({ x: -40 - random() * width * 0.25, y: innerHeight * (0.1 + random() * 0.9), size: 10, tone: [0.86, 0.56, 0.48] }));
    this.stage.cast(from, this.origin, this.far, motes.length ? SPARE : SPARE / 2, !motes.length);
  }

  // --- there and back -----------------------------------------------------------------------------------------------

  /** To her page or from it: with the passage, or for an address opened directly, or between it and another page. */
  cross(there: boolean, how: "film" | "address" | "cut") {
    if (this.there === there) return;
    this.there = there;
    const turn = ++this.turn;
    // Under way already: turn it round where it is.
    if (this.way) { this.way = there ? 1 : -1; this.resting = false; if (!there) this.cover(false); this.run(); return; }
    // On its way back, but still whole.
    if (there && this.film === END) return this.settle();
    void (there ? this.arrive(how, turn) : this.leave(how, turn));
  }

  private async arrive(how: "film" | "address" | "cut", turn: number) {
    const film = how === "film";
    if (!film) show(passage.site === "off" ? "off" : "under", passage.Hers);
    await this.mount(film ? 8 : 14);
    if (turn !== this.turn) return;
    hold(film);
    if (scrollY) { if (film) await glide(); else scrollTo({ top: 0, behavior: "instant" }); }
    if (turn !== this.turn) return;
    if (!this.stage || still()) return this.settle();
    this.blown = !film;
    this.sow(this.blown);
    this.enter();
    this.film = this.blown ? 0.72 : 0;
    this.begin(1);
  }

  private async leave(how: "film" | "address" | "cut", turn: number) {
    // Turned back before anything had begun.
    if (!this.resting) return this.away();
    // (Between two beds: be done with that first.)
    while (this.sweep) { this.sweep.fast = 3; await pause(30); }
    if (turn !== this.turn) return;
    this.resting = false;
    const { set } = this, film = how === "film" && this.stage && !still();
    if (set && film) set.mark.animate({ transform: ["scale(1)", "scale(1.12)", "scale(1)"] }, { duration: 460, easing: "ease-out" });
    hold(Boolean(film));
    await Promise.all([scrollY > 0 ? glide() : null, film ? this.under() : null]);
    if (turn !== this.turn) { if (this.there) this.settle(); return; }
    if (!film) return this.away();
    this.blown = false;
    this.cover(false);
    this.redden();
    this.sow(false);
    this.enter();
    this.film = END;
    this.begin(-1);
  }

  /** The site, laid out behind her page but not shown, so it is there at once when she is left. */
  private async under() {
    if (passage.site !== "off") return;
    show("under", passage.Hers);
    await tick();
    for (let waited = 0; waited < 1500 && !atlas(1); waited += 40) await pause(40);
    await pause(60);
  }

  /** The site's name, as red as hers, where the wash will leave it. */
  private redden() {
    this.blush?.remove();
    const mark = document.querySelector<HTMLElement>(".site .mark");
    if (!mark) return;
    const box = mark.getBoundingClientRect();
    this.dip(mark, box.width / 2, box.height / 2);
    mark.style.setProperty("--seep", "260px");
    // And its atlas, which goes back to its own colours slowly once the wash has left it.
    const drawn = atlas();
    if (!drawn) return;
    const { plot, box: { width, height }, ctx } = drawn, copy = (this.blush = ctx.canvas);
    ctx.globalCompositeOperation = "source-atop";
    ctx.globalAlpha = 0.86;
    ctx.fillStyle = RED[theme.mode];
    ctx.fillRect(0, 0, copy.width, copy.height);
    copy.setAttribute("aria-hidden", "true");
    copy.style.cssText = `position:absolute;left:0;top:0;width:${width}px;height:${height}px;pointer-events:none`;
    plot.append(copy);
  }
  private fade() {
    const { blush } = this;
    this.blush = null;
    void blush?.animate({ opacity: [1, 0] }, { duration: 2600, easing: "cubic-bezier(.45,.05,.55,1)", fill: "forwards" }).finished.finally(() => blush.remove());
  }

  /** Whether her page is only made ready, and the site is on. */
  get waiting() { return this.over && !this.there && !this.way; }

  private begin(way: 1 | -1) {
    this.way = way;
    const site = document.querySelector<HTMLElement>(".site");
    if (site) site.inert = true;
    this.clip();
    this.run();
  }

  /** Her page's parts come in as the wash reaches them, each held at the film's own time. (Moved by `transform`: some are set
   * on their mark by `translate`, and would jump to it once the page is at rest.) */
  private enter() {
    this.entrances.forEach((one) => one.cancel());
    this.entrances = [];
    for (const part of this.set?.root.querySelectorAll<HTMLElement>("[data-in]") ?? []) {
      const box = part.getBoundingClientRect(), d = Math.hypot(box.left + Math.min(box.width, 240) / 2 - this.origin[0], box.top + scrollY + box.height / 2 - this.origin[1]);
      const from = (this.blown ? 0.85 + (d / this.far) * 0.9 : arrival(d, this.far) + 0.12) + Number(part.dataset.in || 0);
      const one = part.animate({ opacity: [0, 1], filter: ["blur(7px)", "blur(0px)"], transform: ["translateY(8px)", "none"] }, { duration: 900, delay: Math.min(from, END - 1) * 1000, fill: "both", easing: "cubic-bezier(.2,.5,.3,1)" });
      one.pause();
      this.entrances.push(one);
    }
  }

  /** Which page there is to scroll. Until the wash has covered the window the old one is still there, and hers is a sheet
   * over the part of it that shows, so the page is held where it is. From then on (`whole`) hers is all there is. */
  private cover(whole: boolean) {
    hold(!whole);
    if (!whole && scrollY) scrollTo({ top: 0, behavior: "instant" });
    if (this.over === !whole && passage.site !== (whole ? "on" : "under")) return;
    flushSync(() => { this.over = !whole; show(whole ? (passage.site === "off" ? "off" : "under") : "on", passage.Hers); });
  }

  /** Cut her page to the wash's edge, and time its parts. */
  private clip() {
    const { set } = this;
    if (!set) return;
    const out = front(this.film, this.far), clear = Math.max(0, out - Math.min(out * 0.3, 74) * 1.13), whole = clear >= this.far;
    if (this.way > 0 && (whole || this.blown)) this.cover(true);
    // (It stays a circle once it has passed the page's corners, wide enough for all of the page: taking it off is left for
    // when all is still.)
    set.root.style.clipPath = this.blown ? "none" : `circle(${whole ? 1e5 : clear}px at ${this.origin[0]}px ${this.origin[1]}px)`;
    document.documentElement.toggleAttribute("data-daughter", this.blown || this.film >= COVERED);
    for (const one of this.entrances) one.currentTime = this.film * 1000;
    if (this.blown) this.cursor.is("leaf"); else this.cursor.drift(this.film, this.stage!.spine);
  }

  /** Her page alone, at rest. */
  private settle() {
    this.film = END;
    this.way = 0;
    if (!this.there) return this.away();
    hold(false);
    this.entrances.forEach((one) => one.cancel());
    this.entrances = [];
    if (this.set) this.set.root.style.clipPath = "none";
    document.documentElement.setAttribute("data-daughter", "");
    this.cursor.is("leaf");
    if (this.stage && still()) this.sow(true);
    if (this.stale) this.settling = window.setTimeout(() => void this.refit(), 60);
    flushSync(() => { this.over = false; this.resting = true; show(passage.site === "off" ? "off" : "under", passage.Hers); });
    this.phase = phaseOf(new Date());
    this.run();
    this.ahead();
    if (this.asked !== this.view) void this.change();
  }

  /** The site alone. */
  private away() {
    hold(false);
    this.way = 0;
    this.film = 0;
    this.entrances.forEach((one) => one.cancel());
    this.entrances = [];
    document.documentElement.removeAttribute("data-daughter");
    this.cursor.is(null);
    flushSync(() => { this.over = true; this.resting = false; show("on", null); });
    this.drop();
    this.size(innerHeight);
    this.stage?.clear();
    this.fade();
    const site = document.querySelector<HTMLElement>(".site"), mark = site?.querySelector<HTMLElement>(".mark");
    if (site) site.inert = false;
    if (mark?.style.backgroundImage) this.ebb(mark, 1600);
  }

  /** The pointer takes the colour of a kind of neuron. */
  colour(kind: number) { this.cursor.colour(KINDS[kind].pigment); }

  // --- the page's own life ------------------------------------------------------------------------------------------

  /** A blossom is chosen: a stain of its colour spreads through the paper behind it, and the last one's dries away. */
  choose(seat: Seat) {
    this.chosen = seat;
    this.reread();
    const kept = this.stains.at(-1), flower = seat.f;
    if (kept && kept.x === seat.x && kept.y === seat.y) return;
    this.stains = [...this.stains.slice(-2), { x: seat.x, y: seat.y, kind: this.bed.ones[flower].kind, seed: flower % 61, spread: 0, left: 1 }];
    this.run();
  }
  private reread() {
    if (!this.set) return;
    const base = this.set.hero.getBoundingClientRect(), { left, top, right, bottom } = this.set.words.getBoundingClientRect();
    this.text = [left - base.left, top - base.top, right - base.left, bottom - base.top];
  }
  /** Which blossoms are out (null for all of them), and which are lifted. */
  mood(shown: Set<number> | null, lifted: Set<number>) {
    for (let f = 0; f < this.bed.ones.length; f += 1) { this.wanted[f] = !shown || shown.has(f) ? 1 : 0.1; this.raised[f] = lifted.has(f) ? 1 : 0; }
    this.run();
  }
  private tell(now = false, dt = 0) {
    let moved = now;
    for (let f = 0; f < this.bed.ones.length; f += 1) {
      const a = ease(this.shown[f], this.wanted[f], dt, 0.45), b = ease(this.lift[f], this.raised[f], dt, 0.28);
      if (a !== this.shown[f] || b !== this.lift[f]) moved = true;
      this.shown[f] = a;
      this.lift[f] = b;
    }
    if (this.blow(dt) || moved) this.stage?.mood(this.lent.flowers ? this.shown.map((much) => much * (1 - this.lent.flowers)) : this.shown, this.lift, this.air);
  }

  /** The pointer moves the air it passes through: a quick hand sends a puff ahead of it, a slow one none. */
  stir(x: number, y: number) {
    const now = performance.now(), dt = now - this.hand.at, { hand, tree } = this, [dx, dy] = [x - hand.x, y - hand.y];
    Object.assign(hand, { x, y, at: now });
    if (!tree || dt <= 0 || dt > 90 || still()) { hand.run = 0; return; }
    const speed = Math.hypot(dx, dy) / dt;
    if (speed < 0.3) { hand.run *= 0.5; return; }
    hand.run += speed * dt;
    if (hand.run < tree.gap * 0.8) return;
    hand.run = 0;
    const hard = smooth(0.2, 2.4, speed), ux = dx / (speed * dt), uy = dy / (speed * dt);
    this.puffs.push({ x, y, vx: ux * tree.gap * (3 + 7 * hard), vy: uy * tree.gap * (3 + 7 * hard), hard: 0.35 + 0.65 * hard, age: 0 });
    if (this.puffs.length > 14) this.puffs.shift();
    // A brisk one takes a petal with it now and then.
    const from = hard > 0.45 && this.time - hand.let_ > 0.45 ? nearest(tree, x, y) : null;
    if (from && from.open > 0.4) {
      hand.let_ = this.time;
      this.stage?.loose(from.x, from.y, ux * (60 + 130 * hard), uy * (60 + 130 * hard) - 24, tree.gap * 0.32, this.bed.ones[from.f].kind, this.time);
    }
  }
  /** The puffs travel, spread and die away, and each flower swings on its stalk and trembles as they pass, in its own
   * time. Says whether any did. */
  private blow(dt: number) {
    const { tree, puffs, air, sway } = this;
    if (!tree || !dt) return false;
    const { gap } = tree;
    for (const puff of puffs) { puff.age += dt; puff.x += puff.vx * dt; puff.y += puff.vy * dt; const slow = Math.exp(-dt * 1.7); puff.vx *= slow; puff.vy *= slow; }
    this.puffs = puffs.filter(({ age }) => age < 1.1);
    let moved = false;
    for (const seat of tree.seats) {
      const { f } = seat, [x, y, z] = [air[f * 3], air[f * 3 + 1], air[f * 3 + 2]];
      let fx = 0, fy = 0;
      for (const puff of this.puffs) {
        const wide = gap * (1.1 + 2.1 * puff.age), dx = (seat.x - puff.x) / wide, dy = (seat.y - puff.y) / wide, near = dx * dx + dy * dy;
        if (near > 4) continue;
        const run = Math.hypot(puff.vx, puff.vy) || 1, much = Math.exp(-near * 1.4) * puff.hard * smooth(0, 0.1, puff.age) * (1 - smooth(0.25, 1.1, puff.age));
        fx += (puff.vx / run) * much;
        fy += (puff.vy / run) * much;
      }
      const push = Math.hypot(fx, fy);
      if (!push && Math.abs(x) + Math.abs(y) + z < 1e-4 && Math.abs(sway[f * 2]) + Math.abs(sway[f * 2 + 1]) < 1e-4) { air[f * 3] = air[f * 3 + 1] = air[f * 3 + 2] = sway[f * 2] = sway[f * 2 + 1] = 0; continue; }
      moved = true;
      const own = (f * 0.618) % 1, stiff = 24 + 30 * own, drag = 2.3 + 1.5 * ((f * 0.382) % 1), cap = push > 1.3 ? 1.3 / push : 1;
      sway[f * 2] += (fx * cap * 2.5 - x * stiff - sway[f * 2] * drag) * dt;
      sway[f * 2 + 1] += (fy * cap * 1.9 - y * stiff - sway[f * 2 + 1] * drag) * dt;
      air[f * 3] = x + sway[f * 2] * dt;
      air[f * 3 + 1] = y + sway[f * 2 + 1] * dt;
      air[f * 3 + 2] = z + (Math.min(1, push) - z) * (1 - Math.exp(-dt * (push > z ? 12 : 2.6)));
    }
    return moved;
  }

  /** A neuron's flower as a circuit shows it, painted once by day and once by night; `done` when it has been. */
  bloom(bed: Bed, flower: number, done: () => void): HTMLCanvasElement {
    const night = theme.mode === "dark" ? 1 : 0, key = `${bed.view} ${flower} ${night}`;
    let canvas = this.blooms.get(key);
    if (canvas) {
      // (Asked for by another part of the page a moment ago, and not painted yet.)
      const due = this.unpainted.find((one) => one.canvas === canvas), first = due?.done;
      if (due) due.done = () => { first!(); done(); };
      return canvas;
    }
    canvas = document.createElement("canvas");
    canvas.width = canvas.height = BLOOM.size * 2;
    this.blooms.set(key, canvas);
    if (this.stage) { this.unpainted.push({ canvas, bed, flower, night, done }); this.run(); } else plainly(canvas, bed, flower);
    return canvas;
  }

  // --- for the whole model's view (Whole.svelte), which the tree's flowers leave for ---------------------------------

  /** Where the tree's flowers are in the window, by their number in its bed: across, down, how large and how turned. */
  stands() {
    const { set, tree, across } = this, out = new Map<number, readonly [number, number, number, number]>();
    if (!set || !tree) return out;
    const { left, top } = set.hero.getBoundingClientRect();
    for (const { f, x, y, r, turn } of tree.seats) out.set(f, [left + x * across, top + y, r, turn - Math.PI]);
    return out;
  }
  /** And the moon. */
  moon(): [number, number, number] | null {
    const { set, tree, across } = this;
    if (!set || !tree) return null;
    const { left, top } = set.hero.getBoundingClientRect();
    return [left + tree.moon.x * across, top + tree.moon.y, tree.moon.r];
  }
  /** The tree gives up its flowers, and its wood. (While all of it is lent there is nothing to draw.) */
  lend(flowers: number, wood: number) {
    if (flowers === this.lent.flowers && wood === this.lent.wood) return;
    this.lent = { flowers, wood };
    this.tell(true);
    this.run();
  }
  /** Each flower once by day and once by night with no character on it, all on one sheet (garland.ts says where). */
  private album: Promise<HTMLCanvasElement> | null = null;
  pictures() {
    return (this.album ??= (async () => {
      await beds.load("ov");
      const { across, down, cell } = PICTURES, sheet = document.createElement("canvas"), ctx = sheet.getContext("2d")!, waits: Promise<void>[] = [];
      [sheet.width, sheet.height] = [across * cell, down * cell];
      for (const view of VIEWS_DRAWN) for (let kind = 0; kind < KINDS.length; kind += 1) {
        const bed = beds.have[view]!, own = bed.ones.flatMap((one, f) => (one.kind === kind ? [f] : [])).sort((a, b) => bed.ones[a].open - bed.ones[b].open);
        for (const open of [0, 1] as const) for (const night of [0, 1] as const) {
          const flower = own[Math.floor(own.length * (open ? 0.85 : 0.3))] ?? 0, at = pictureOf(view, kind, open, night), canvas = document.createElement("canvas");
          canvas.width = canvas.height = cell;
          waits.push(new Promise((done) => this.unpainted.push({ canvas, bed, flower, night, bare: true, done: () => { ctx.drawImage(canvas, (at % across) * cell, Math.floor(at / across) * cell); done(); } })));
        }
      }
      this.run();
      await Promise.all(waits);
      return sheet;
    })().catch((error) => { this.album = null; throw error; }));
  }

  clear() { this.stage?.canvas.remove(); }

  /** The theme button on her page. At rest the new light spreads from it like water through paper, and a second press
   * while it spreads draws it back. During a passage the colours only ease, and the petals fly on. */
  readonly light = { next: () => theme.next(), set: (choice: ReturnType<typeof theme.next>) => this.relight(choice) } as typeof theme;
  private tide: { run: Animation; back: boolean; was: ReturnType<typeof theme.next> } | null = null;

  private relight(choice: ReturnType<typeof theme.next>) {
    const mode = choice === "auto" ? theme.system : choice, start = document.startViewTransition?.bind(document);
    if (this.tide) { this.tide.back = !this.tide.back; this.tide.run.reverse(); return; }
    if (mode === theme.mode) return theme.set(choice);
    if (this.way || !this.resting || still() || !start) { this.turnOver(choice); return; }
    const lamp = this.set?.lamp()?.getBoundingClientRect(), root = document.documentElement, was = theme.choice;
    const x = lamp ? lamp.left + lamp.width / 2 : innerWidth, y = lamp ? lamp.top + lamp.height / 2 : 0;
    const far = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    root.style.setProperty("--lamp-x", `${x}px`);
    root.style.setProperty("--lamp-y", `${y}px`);
    root.dataset.vt = "tide";
    const change = start(() => {
      flushSync(() => this.turnOver(choice));
      this.night = mode === "dark" ? 1 : 0;
      if (this.portrait) this.portrait.seen = 0;
      this.frame(performance.now(), true);
    });
    void change.ready.then(() => {
      const run = root.animate({ "--tide": ["0px", `${far * 1.35 + 160}px`] } as PropertyIndexedKeyframes, { duration: 1500, easing: "cubic-bezier(.3,.1,.4,1)", fill: "both", pseudoElement: "::view-transition-new(root)" });
      const tide = (this.tide = { run, back: false, was });
      run.onfinish = () => {
        this.tide = null;
        // Drawn back: the old light is all that shows, so the page can take it again unseen.
        if (tide.back) { flushSync(() => this.turnOver(tide.was)); this.night = theme.mode === "dark" ? 1 : 0; if (this.portrait) this.portrait.seen = 0; this.frame(performance.now(), true); }
      };
    }).catch(() => {});
    void change.finished.finally(() => { this.tide = null; delete root.dataset.vt; });
  }
  /** Set the theme with no cross-fade of its own. */
  private turnOver(choice: ReturnType<typeof theme.next>) {
    const own = Object.getOwnPropertyDescriptor(document, "startViewTransition");
    Object.defineProperty(document, "startViewTransition", { configurable: true, value: undefined });
    theme.set(choice);
    if (own) Object.defineProperty(document, "startViewTransition", own); else delete (document as { startViewTransition?: unknown }).startViewTransition;
    // (createTheme names its own cross-fade on the root, which this isn't.)
  }

  // --- the clock ----------------------------------------------------------------------------------------------------

  private run() {
    if (this.running || !this.stage) return;
    this.last = performance.now();
    this.next();
  }
  /** On to the next frame. (The clock runs on from the start of this one, so the time it took to draw isn't lost.) */
  private next() { this.running = requestAnimationFrame((now) => this.frame(now)); }

  private look(on = true) {
    return {
      film: this.film, time: this.time, front: this.blown || this.film >= END ? -1 : front(this.film, this.far), moon: this.film >= END ? -1 : Math.max(0, front(this.film, this.far)), grow: (this.move ? this.wood : on ? growth(this.film) : 0) * (1 - this.lent.wood),
      rings: this.rings.map(({ born, reach, strength, width }) => { const t = (this.time - born) / 0.95; return { radius: reach * (1 - (1 - Math.min(1, t)) ** 1.8), strength: strength * (1 - t) ** 1.4, width: width * (1 + t) }; }),
      night: this.night,
      stains: this.stains.map((stain) => ({ ...stain, left: stain.left * smooth(2.8, END, this.film) * (this.sweep ? 1 - smooth(0, 0.5, this.sweep.t) : 1) * (1 - this.lent.flowers) })),
      text: this.text, sweep: this.sweep ? this.sweep.t : -1, calm: still() ? 0 : this.calm, phase: this.phase,
    };
  }

  private frame(now: number, once = false) {
    const { stage } = this;
    if (!once) this.running = 0;
    if (!stage || document.hidden) return;
    const dt = Math.min(0.05, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    if (!still()) this.time += dt;
    this.night = ease(this.night, theme.mode === "dark" ? 1 : 0, dt, 0.7);
    this.rings = this.rings.filter(({ born }) => this.time - born < 0.95);
    if (this.way) {
      this.film = Math.max(0, Math.min(END, this.film + dt * this.way * (this.way < 0 ? BACK : 1)));
      this.clip();
      if (this.way < 0 && this.film < 1.05) this.fade();
    }
    for (const [i, stain] of this.stains.entries()) {
      stain.spread = ease(stain.spread, 1, dt, 1.5);
      if (i < this.stains.length - 1) stain.left = Math.max(0, stain.left - dt / 0.9);
    }
    if (this.stains.length > 1 && this.stains[0].left <= 0) this.stains.shift();
    if (this.tree) this.tell(false, dt);
    this.step(dt);
    this.blowOver(dt);
    const seen = this.down < stage.height + 40, sitter = this.portrait?.get();
    if (sitter && this.portrait && performance.now() - this.portrait.seen > 0 && (this.portrait.seen === 0 || this.night > 0 && this.night < 1)) {
      const ctx = sitter.canvas.getContext("2d");
      if (ctx && stage.portrait(ctx, sitter.size, { bed: beds.have[sitter.view]!, flower: sitter.flower }, { r: sitter.size * (sitter.view === "mlp" || sitter.view === "tokens" ? 0.47 : 0.41), open: sitter.open, big: true, night: this.night }) && sitter.under) blend(ctx, ...sitter.under);
      this.portrait.seen = 1;
    }
    for (const { canvas, bed, flower, night, bare, done } of this.unpainted.splice(0, 8)) {
      stage.portrait(canvas.getContext("2d")!, BLOOM.size, { bed, flower }, { r: BLOOM.r, open: 0.55 + 0.4 * bed.ones[flower].open, big: false, night, bare });
      done();
    }
    stage.draw(this.look(Boolean(this.way) || this.resting));
    if (this.onframe && this.chosen && this.tree) {
      const { chosen: { x, y, flex, f }, tree: { gap } } = this, [dx, dy] = breeze(x, y, flex, { width: stage.width, height: stage.height, time: this.time, gap });
      const [ax, ay] = stage.at(f);
      // (A brush draws it, once the flowers are down.)
      if (!this.sweep && this.film > 3.2) this.pen = still() ? 1 : Math.min(1, this.pen + dt / 1.15);
      this.onframe(ax - x * this.across + dx + this.air[f * 3] * gap, ay - y + dy + this.air[f * 3 + 1] * gap, smooth(3, END, this.film) * (this.sweep ? 1 - smooth(0, 0.4, this.sweep.t) : 1) * (1 - this.lent.flowers), smooth(0, 1, this.pen));
    }
    if (once) return;
    if (this.way > 0 && this.film >= END || this.way < 0 && this.film <= 0) { if (this.way > 0) this.settle(); else this.away(); }
    if (!this.running && this.stage && (this.way || this.move || this.sweep || this.rings.length || this.unpainted.length || (this.resting && seen && this.lent.wood < 1) || this.time < this.falling)) this.next();
  }
  /** The tree is on screen again. */
  wake() { this.run(); }
}
export const director = untrack(() => new Director());
// (While it is being worked on: a new director makes a canvas of its own, and the old one's would stay over the page.)
if (import.meta.hot) import.meta.hot.dispose(() => director.clear());
export { PAPER };

/** A small screen's tree says how tall its part of the page is; on a large one the window does. */
function hero(of: HTMLElement, tree: Tree) { of.style.height = tree.groups.length ? `${tree.height}px` : ""; }

/** Lay a picture back over a canvas, `left` of it, and the rest of what is there now. */
function blend(ctx: CanvasRenderingContext2D, was: HTMLCanvasElement, left: number) {
  const { width, height } = ctx.canvas;
  ctx.save();
  ctx.globalAlpha = 1 - left;
  ctx.globalCompositeOperation = "destination-in";
  ctx.fillRect(0, 0, width, height);
  ctx.globalAlpha = left;
  ctx.globalCompositeOperation = "lighter";
  ctx.drawImage(was, 0, 0, width, height);
  ctx.restore();
}

/** A flower without WebGL: five round petals and the character. */
function plainly(canvas: HTMLCanvasElement, bed: Bed, flower: number) {
  const ctx = canvas.getContext("2d")!, { kind, token } = bed.ones[flower], [foot, middle, rim] = KINDS[kind].pigment, r = (BLOOM.r / BLOOM.size) * canvas.width;
  ctx.translate(canvas.width / 2, canvas.height / 2);
  for (let part = 0; part < 5; part += 1) {
    const wash = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
    [foot, middle, rim].forEach((tone, i) => wash.addColorStop(i / 2, tone));
    ctx.fillStyle = wash;
    ctx.beginPath();
    ctx.ellipse(0, -r * 0.54, r * 0.4, r * 0.46, 0, 0, 7);
    ctx.fill();
    ctx.rotate((Math.PI * 2) / 5);
  }
  ctx.fillStyle = "#fdf6ee";
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.46, 0, 7);
  ctx.fill();
  ctx.fillStyle = "#341312";
  ctx.font = `700 ${r * 0.72}px ${SONG}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(written(token), 0, r * 0.04);
}

/** The page's parts that a beat pushes: headings, controls, columns, and no more of them than can move at once. */
function blocks(): Element[] {
  const found: Element[] = [];
  const walk = (parent: Element, depth: number) => {
    for (const child of parent.children) {
      if (found.length >= 46) return;
      const box = child.getBoundingClientRect();
      if (!box.width || !box.height || box.top > innerHeight || box.bottom < 0) continue;
      if (depth < 7 && child.childElementCount && (box.height > 170 || child.childElementCount === 1 && box.height > 60)) walk(child, depth + 1);
      else found.push(child);
    }
  };
  for (const root of document.querySelectorAll(".site main, .site nav")) walk(root, 0);
  return found;
}

/** Keep the page from being scrolled, and its scrollbar's room as it is. */
const hold = (on: boolean) => document.documentElement.toggleAttribute("data-held", on);

/** Glide to the top of the page, where the passage begins. */
function glide() {
  if (still()) { scrollTo({ top: 0, behavior: "instant" }); return Promise.resolve(); }
  const from = scrollY, takes = Math.min(700, 260 + from * 0.18), began = performance.now();
  return new Promise<void>((done) => {
    const step = (now: number) => {
      const t = Math.min(1, (now - began) / takes), eased = t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2;
      scrollTo({ top: from * (1 - eased), behavior: "instant" });
      if (t < 1) requestAnimationFrame(step); else done();
    };
    requestAnimationFrame(step);
  });
}

/** The site's atlas in one picture, once it is painted (Atlas.svelte paints a canvas a layer), as sharp as it is or at most
 * `most` px wide; and the plot it is of. */
function atlas(most = Infinity) {
  const field = document.querySelector<HTMLElement>(".site .atlas .field"), plot = field?.parentElement, layers = [...(field?.children ?? [])] as HTMLCanvasElement[], shown = parseFloat(layers[0]?.style.width);
  if (!plot || !shown) return null;
  const box = plot.getBoundingClientRect(), scale = Math.min(most / box.width, layers[0].width / shown), ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
  [ctx.canvas.width, ctx.canvas.height] = [box.width, box.height].map((px) => Math.max(1, Math.round(px * scale)));
  for (const one of layers) ctx.drawImage(one, parseFloat(one.style.left) * scale, 0, parseFloat(one.style.width) * scale, parseFloat(one.style.height) * scale);
  return { plot, box, ctx };
}

/** What the site's page is made of, as specks: where its colour is, in the atlas and in its words. */
function specks(): Mote[] {
  const random = seeded(11), out: Mote[] = [], wanted = 1500 + SPARE, drawn = atlas(320);
  if (drawn && drawn.box.top < innerHeight) {
    const { box, ctx } = drawn, { width: wide, height: high } = ctx.canvas;
    const { data } = ctx.getImageData(0, 0, wide, high), cells: Mote[] = [];
    for (let i = 0; i < wide * high; i += 1) {
      const [r, g, b, a] = data.subarray(i * 4, i * 4 + 4), y = box.top + ((Math.floor(i / wide) + 0.5) / high) * box.height;
      if (a > 90 && y < innerHeight) cells.push({ x: box.left + (((i % wide) + 0.5) / wide) * box.width, y, size: 5, tone: [r / 255, g / 255, b / 255] });
    }
    for (let i = 0; i < wanted * 0.6 && cells.length; i += 1) out.push(cells[Math.floor(random() * cells.length)]);
  }
  const texts: Mote[] = [], walker = document.createTreeWalker(document.querySelector(".site") ?? document.body, NodeFilter.SHOW_TEXT), range = document.createRange();
  const paint = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
  paint.canvas.width = paint.canvas.height = 1;
  for (let node = walker.nextNode(); node && texts.length < 3000; node = walker.nextNode()) {
    if (!node.nodeValue?.trim() || !node.parentElement) continue;
    range.selectNodeContents(node);
    const rects = [...range.getClientRects()].filter(({ top, bottom, width, height }) => width > 1 && height > 4 && top < innerHeight && bottom > 0);
    if (!rects.length) continue;
    paint.fillStyle = getComputedStyle(node.parentElement).color;
    paint.fillRect(0, 0, 1, 1);
    const [r, g, b] = paint.getImageData(0, 0, 1, 1).data;
    for (const { left, top, width, height } of rects) for (let x = 3; x < width; x += 7) texts.push({ x: left + x, y: top + height * (0.35 + random() * 0.35), size: Math.min(9, height * 0.32), tone: [r / 255, g / 255, b / 255] });
  }
  while (out.length < wanted && texts.length) out.push(texts[Math.floor(random() * texts.length)]);
  return out;
}
