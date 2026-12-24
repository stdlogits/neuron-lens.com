// The pointer on Daughter's page is a red leaf, its tip the point. On the way there the wind takes the visitor's own pointer off
// the page, down the stream the petals ride, and a leaf comes in on the same wind to where it was; on the way back the leaf
// lifts off upwind and the pointer is blown home. A
// browser can't move the real one, so for that second and a half it is hidden and a likeness drawn in its place: the arrow
// or, over a link, the hand, as macOS, Windows or a Linux desktop draws it. All of it is read off the film (film.ts), so
// it can turn round half way like everything else. At rest the leaf is a real cursor again, and keeps up with the hand.

const SIZE = 32, HOT = 3;
/** When the pointer is gone, when the leaf sets out, and when it has settled, on the film's clock. */
const GONE = 1.3, SETS_OUT = 0.5, SETTLED = 1.8;

type System = "mac" | "windows" | "linux";
function system(): System {
  const { userAgentData, platform } = navigator as Navigator & { userAgentData?: { platform?: string } }, name = userAgentData?.platform || platform;
  return /mac/i.test(name) ? "mac" : /win/i.test(name) ? "windows" : "linux";
}
const pause = (ms: number) => new Promise((done) => setTimeout(done, Math.max(0, ms)));
const smooth = (a: number, b: number, v: number) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

function sheet(scale: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  // (Kept off the graphics card: getting a picture back from there holds up the frame it is asked for in.)
  const canvas = document.createElement("canvas"), ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  canvas.width = canvas.height = SIZE * scale;
  ctx.scale(scale, scale);
  ctx.translate(HOT, HOT);
  ctx.lineJoin = ctx.lineCap = "round";
  draw(ctx);
  return canvas;
}

type Tone = [number, number, number];
const read = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)) as Tone;
const between = (a: Tone, b: Tone, t: number) => a.map((from, i) => Math.round(from + (b[i] - from) * t)) as Tone;

/** The leaf, red until a neuron of another kind is chosen. */
const leaf = (tone: Tone) => (ctx: CanvasRenderingContext2D) => {
  ctx.translate(-3, -2);
  const blade = new Path2D("M3 2C15 3 24 10 22 20C21 26 13 27 8 21C4 16 3 9 3 2Z");
  ctx.fillStyle = `rgb(${tone.join()})`;
  ctx.fill(blade);
  ctx.strokeStyle = "#fff9f0";
  ctx.lineWidth = 1.6;
  ctx.stroke(blade);
  ctx.globalAlpha = 0.6;
  ctx.lineWidth = 1.1;
  ctx.stroke(new Path2D("M4.500 4.500C8 11 11 16 16 21"));
};
/** It as a cursor. Its pictures are decoded first: until they are, a browser shows its own arrow in their place. Each is
 * kept, since some part of the page may still be showing it. */
const pictures = new Map<string, ReturnType<typeof paint>>();
const picture = (tone: Tone) => { const key = tone.join(); let one = pictures.get(key); if (!one) pictures.set(key, (one = paint(tone))); return one; };
async function paint(tone: Tone) {
  const at = `${HOT} ${HOT}, auto`, urls = await Promise.all([1, 2].map((scale) => new Promise<string>((done) => sheet(scale, leaf(tone)).toBlob((blob) => done(URL.createObjectURL(blob!))))));
  const kept = urls.map((url) => { const image = new Image(); image.src = url; return image; });
  await Promise.all(kept.map((image) => image.decode().catch(() => {})));
  const set = `image-set(url("${urls[0]}") 1x, url("${urls[1]}") 2x) ${at}`;
  return { css: [set, `-webkit-${set}`].find((value) => CSS.supports("cursor", value)) ?? `url("${urls[0]}") ${at}`, kept };
}
/** The wind's way: a point `t` of the way along the stream (0 to 1), and on in a straight line past its ends. */
function wind(spine: Float32Array, t: number): [number, number] {
  const last = spine.length / 2 - 1, p = (i: number, k: number) => spine[Math.max(0, Math.min(last, i)) * 2 + k], u = Math.max(0, Math.min(1, t)) * last, i = Math.min(last - 1, Math.floor(u)), f = u - i;
  const on = (t < 0 ? t : t > 1 ? t - 1 : 0) * last, end = t < 0 ? 0 : last - 1;
  return [0, 1].map((k) => {
    const [a, b, c, d] = [p(i - 1, k), p(i, k), p(i + 1, k), p(i + 2, k)];
    return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a))) + on * (p(end + 1, k) - p(end, k));
  }) as [number, number];
}

function arrow(of: System) {
  return (ctx: CanvasRenderingContext2D) => {
    // The Mac's is black in white and stands a little fat; Windows' is white in black; a Linux desktop's is dark, with no tail.
    const shape = new Path2D(of === "mac" ? "M0 0V15.400L3.500 12.100L5.900 17.700L8.700 16.500L6.300 11H11Z" : of === "windows" ? "M0 0V17L3.900 13.300L6.500 19.300L9.100 18.200L6.500 12.300H12Z" : "M0 0V17.500L4.700 13H12.300Z");
    ctx.strokeStyle = of === "windows" ? "#000" : "#fff";
    ctx.lineWidth = of === "windows" ? 1.8 : 2.4;
    ctx.stroke(shape);
    ctx.fillStyle = of === "windows" ? "#fff" : of === "mac" ? "#000" : "#1d1d20";
    ctx.fill(shape);
  };
}
/** A link's hand: white in black on all three, its fingertip the point. */
function hand(ctx: CanvasRenderingContext2D) {
  ctx.translate(-1, 0);
  const shape = new Path2D("M5.200 1.600C5.200 -.1 8 -.1 8 1.600V7.600C8.300 6.500 10.600 6.600 10.700 8.100C11.200 7.200 13.200 7.400 13.300 8.900C13.900 8.200 15.700 8.600 15.700 10.200V14.600C15.700 18 14 19.800 13.600 21.600H6.600C6.200 19.600 3.600 16.900 1.700 13.900C.5 12 2.400 10.700 3.800 12L5.200 13.400Z");
  ctx.strokeStyle = "#000";
  ctx.lineWidth = 2;
  ctx.stroke(shape);
  ctx.fillStyle = "#fff";
  ctx.fill(shape);
  ctx.lineWidth = 0.9;
  ctx.stroke(new Path2D("M8 7.600V12M10.700 8.300V12M13.300 9.200V12.200"));
}

export class Cursor {
  private at: { x: number; y: number } | null = null;
  private own: HTMLCanvasElement | null = null;
  private leaf: HTMLCanvasElement | null = null;
  /** Where on the stream the pointer was when the wind took it. */
  private from = 0;
  private ready = false;
  private tone: Tone = read("#c65a46");
  private shown: Awaited<ReturnType<typeof picture>> | null = null;
  private turn = 0;

  /** Start watching where the pointer is. (A finger has none, and is left alone.) */
  watch() {
    if (this.ready || !matchMedia("(any-hover: hover) and (any-pointer: fine)").matches) return;
    this.ready = true;
    void picture(this.tone).then((one) => { if (!this.shown) this.show(one); });
    addEventListener("pointermove", (event) => { this.at = event.pointerType === "touch" ? null : { x: event.clientX, y: event.clientY }; }, { capture: true, passive: true });
    addEventListener("pointerover", (event) => { if (event.pointerType !== "touch") this.wear(event.target as Element); }, { capture: true, passive: true });
    addEventListener("pointerdown", (event) => { if (event.pointerType === "touch") this.at = null; }, { capture: true, passive: true });
    document.documentElement.addEventListener("pointerleave", () => { this.at = null; });
  }
  private show(one: NonNullable<typeof this.shown>) {
    if (!this.shown) document.documentElement.style.setProperty("--leaf-cursor", one.css);
    this.shown = one;
    if (this.at) this.wear(document.elementFromPoint(this.at.x, this.at.y));
  }
  /** Every element takes its cursor from what it stands in, so a new one on the page itself would have all of it restyled.
   * Only the part of the page the pointer is over is given it, and each of the others as the pointer comes to it. */
  private wear(under: Element | null) {
    const part = under?.closest<HTMLElement>("[data-leaf]");
    if (part && this.shown && part.style.getPropertyValue("--leaf-cursor") !== this.shown.css) part.style.setProperty("--leaf-cursor", this.shown.css);
  }

  /** Take the colour of a kind's petals, in step with the page. A cursor can't fade, so it goes by way of the shades between,
   * each painted shortly before it is due. */
  colour([foot, middle]: readonly string[]) {
    const to = between(read(foot), read(middle), 0.62), from = this.tone, turn = ++this.turn, STEPS = 4, TAKES = 800;
    if (to.join() === from.join()) return;
    if (!this.ready || document.documentElement.dataset.cursor !== "leaf") { this.tone = to; if (this.ready) void picture(to).then((one) => { if (turn === this.turn) this.show(one); }); return; }
    void (async () => {
      const began = performance.now();
      for (let i = 1; i <= STEPS; i += 1) {
        const tone = between(from, to, i / STEPS), due = began + (i / STEPS) * TAKES;
        await pause(due - 110 - performance.now());
        if (turn !== this.turn) return;
        const one = await picture(tone);
        await pause(due - performance.now());
        if (turn !== this.turn) return;
        this.tone = tone;
        this.show(one);
      }
    })();
  }

  /** The leaf, at rest; or, with `null`, the visitor's own pointer. */
  is(what: "leaf" | null) {
    this.own?.remove();
    this.leaf?.remove();
    this.own = this.leaf = null;
    if (!this.ready) return;
    if (what) document.documentElement.dataset.cursor = what; else delete document.documentElement.dataset.cursor;
  }

  /** The passage, `film` seconds in. `mark` is the site's name, over which the pointer is a hand; `spine` the wind's way. */
  drift(film: number, mark: DOMRect | undefined, spine: Float32Array) {
    if (!this.ready) return;
    if (film >= SETTLED) { if (this.own || document.documentElement.dataset.cursor !== "leaf") this.is("leaf"); return; }
    if (!this.own || !this.leaf) {
      const { x, y } = this.at ?? { x: -1, y: -1 }, over = mark && x > mark.left && x < mark.right && y > mark.top && y < mark.bottom;
      this.own = sheet(3, over ? hand : arrow(system()));
      this.leaf = sheet(3, leaf(this.tone));
      for (const one of [this.own, this.leaf]) {
        one.setAttribute("aria-hidden", "true");
        one.style.cssText = `position:fixed;left:${-HOT}px;top:${-HOT}px;z-index:60;width:${SIZE}px;height:${SIZE}px;pointer-events:none;opacity:0;will-change:transform`;
        document.body.append(one);
      }
      const off = (t: number) => { const [a, b] = wind(spine, t); return Math.hypot(a - x, b - y); };
      this.from = Array.from({ length: 61 }, (_, i) => i / 60).reduce((best, t) => (off(t) < off(best) ? t : best), 0);
      document.documentElement.dataset.cursor = "none";
    }
    const { at, own, from } = this, leaf_ = this.leaf;
    if (!at) { own.style.opacity = leaf_.style.opacity = "0"; return; }
    const [x0, y0] = wind(spine, from);
    /** So far along the wind from the pointer, and so far to its side. */
    const blown = (along: number, aside: number) => {
      const [x, y] = wind(spine, from + along), [ax, ay] = wind(spine, from + along - 0.01), [bx, by] = wind(spine, from + along + 0.01), d = Math.hypot(bx - ax, by - ay) || 1;
      return [at.x + x - x0 - ((by - ay) / d) * aside, at.y + y - y0 + ((bx - ax) / d) * aside];
    };
    // Taken: it shivers in the first of the wind, then tumbles off down the stream with the petals.
    const u = Math.max(0, Math.min(1, film / GONE)), far = Math.max(0, u - 0.1) / 0.9, go = far ** 2, shiver = Math.sin(film * 52) * 7 * smooth(0, 0.08, u) * (1 - smooth(0.1, 0.34, u));
    const [x, y] = blown(go * 0.36, Math.sin(far * 9) * 26 * far);
    own.style.transformOrigin = `${HOT + 6}px ${HOT + 9}px`;
    own.style.transform = `translate(${x}px, ${y}px) rotate(${shiver + go * 640}deg) scale(${1 - 0.25 * go})`;
    own.style.opacity = String(1 - smooth(0.76, 1, u));
    // And the leaf, from upwind on the same gust, swinging from side to side as leaves do and slower as it nears.
    const v = Math.max(0, Math.min(1, (film - SETS_OUT) / (SETTLED - SETS_OUT))), left = (1 - v) ** 1.8, swing = Math.sin(left * 10.5) * left, [lx, ly] = blown(-left * 0.2, swing * 90);
    leaf_.style.transformOrigin = `${HOT}px ${HOT}px`;
    leaf_.style.transform = `translate(${lx}px, ${ly}px) rotate(${swing * 95 - left * 60}deg)`;
    leaf_.style.opacity = String(smooth(0, 0.2, v));
  }
}
