// A hand that goes fast has a breath of wind behind the leaf: three fine lines, as a dry brush would draw them, that follow the
// way it came, open a little as they fall behind, and when it stops run on past it and are gone. The faster it goes the more of
// them there is, and at an ordinary pace there is none. They are drawn in a canvas over the window, which is only there meanwhile.
import { reducedMotion } from "@stdlogits/logprob";
import { theme } from "../lib/theme";

/** How fast the hand goes before there is any wind, and when there is all of it, in px a millisecond. */
const FAST = 2.3, FASTEST = 6.2;
/** Each line: how far to one side of the way, how far behind the leaf it begins, how long and how thick it is beside the others, and how it wavers. */
const LINES = [{ side: -9, lag: 30, long: 1, wide: 1.5, waver: 0 }, { side: 5, lag: 16, long: 0.66, wide: 1.15, waver: 2.1 }, { side: 17, lag: 52, long: 0.5, wide: 1, waver: 4.4 }];
const POINTS = 22;
const smooth = (a: number, b: number, v: number) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

export class Breath {
  /** The way it came: where, when, and how far along that is. */
  private way: { x: number; y: number; t: number; s: number }[] = [];
  /** How far along the wind has got, how fast the hand last went, and how much wind there is (0 to 1). */
  private front = 0;
  private speed = 0;
  private much = 0;
  private last = 0;
  private frame = 0;
  private canvas: HTMLCanvasElement | null = null;

  move(event: PointerEvent) {
    if (event.buttons || reducedMotion()) { this.way = []; return; }
    // (A browser may tell of several moves at once.)
    const moves = event.getCoalescedEvents?.() ?? [], { way } = this;
    for (const { clientX: x, clientY: y, timeStamp: t } of moves.length ? moves : [event]) {
      const end = way.at(-1);
      // (It has been away from the window.)
      if (end && t - end.t > 400) way.length = 0;
      const d = way.length ? Math.hypot(x - end!.x, y - end!.y) : 0;
      if (!way.length || d > 1.5) way.push({ x, y, t, s: way.length ? end!.s + d : this.front });
    }
    const end = way.at(-1);
    if (!end) return;
    const from = way.findLast(({ t }) => end.t - t >= 26);
    this.speed = from ? (end.s - from.s) / (end.t - from.t) : 0;
    while (way.length > 4 && end.s - way[0].s > 420) way.shift();
    if (this.speed > FAST && !this.frame) this.begin();
  }
  rest() { this.way = []; }

  private begin() {
    if (!this.canvas) {
      this.canvas = document.createElement("canvas");
      this.canvas.setAttribute("aria-hidden", "true");
      this.canvas.style.cssText = "position:fixed;inset:0;width:100%;height:100%;z-index:58;pointer-events:none";
    }
    const { canvas } = this, sharp = Math.min(2, devicePixelRatio || 1), wide = Math.round(innerWidth * sharp), high = Math.round(innerHeight * sharp);
    if (canvas.width !== wide || canvas.height !== high) [canvas.width, canvas.height] = [wide, high];
    document.body.append(canvas);
    this.last = performance.now();
    this.front = this.way.at(-1)!.s;
    this.frame = requestAnimationFrame(this.draw);
  }
  /** Where the way is at so far along it: a smooth line through its points, and straight on past the last. */
  private at(s: number): [number, number] {
    const { way } = this, end = way.length - 1;
    if (s >= way[end].s) {
      const back = way.findLast((one) => way[end].s - one.s > 24) ?? way[0], d = way[end].s - back.s || 1, on = (s - way[end].s) / d;
      return [way[end].x + (way[end].x - back.x) * on, way[end].y + (way[end].y - back.y) * on];
    }
    let i = end - 1;
    while (i > 0 && way[i].s > s) i -= 1;
    const a = way[Math.max(0, i - 1)], b = way[i], c = way[i + 1], d = way[Math.min(end, i + 2)], f = Math.max(0, (s - b.s) / (c.s - b.s || 1));
    return (["x", "y"] as const).map((k) => b[k] + 0.5 * f * (c[k] - a[k] + f * (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k] + f * (3 * (b[k] - c[k]) + d[k] - a[k])))) as [number, number];
  }
  private draw = (now: number) => {
    this.frame = 0;
    const canvas = this.canvas!, ctx = canvas.getContext("2d")!, sharp = canvas.width / innerWidth, dt = Math.min(50, Math.max(0, now - this.last)), end = this.way.at(-1);
    this.last = now;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    // The wind keeps up with the hand, and when that stops goes on by itself, slower and slower.
    const still = !end || now - end.t > 30, wanted = still ? 0 : smooth(FAST, FASTEST, this.speed);
    this.much += (wanted - this.much) * (1 - Math.exp(-dt / (wanted > this.much ? 45 : 115)));
    if (!end || this.much < 0.015 && !wanted) { this.much = 0; canvas.remove(); return; }
    this.front = still ? this.front + Math.min(5, this.speed) * 0.2 * Math.exp(-(now - end.t) / 130) * dt : Math.max(this.front, end.s);
    ctx.setTransform(sharp, 0, 0, sharp, 0, 0);
    const night = theme.mode === "dark", ink = night ? "236,229,215" : "58,51,42", shows = this.much * (night ? 0.58 : 0.48);
    for (const { side, lag, long, wide, waver } of LINES) {
      const head = this.front - lag * (still ? Math.exp(-(now - end.t) / 220) : 1), tail = Math.max(this.way[0].s, head - (50 + 150 * this.much) * long);
      if (head - tail < 14) continue;
      const left: [number, number][] = [], right: [number, number][] = [];
      let from = [0, 0], to = [0, 0];
      for (let i = 0; i < POINTS; i += 1) {
        const u = i / (POINTS - 1), s = tail + (head - tail) * u, [x, y] = this.at(s), [ax, ay] = this.at(s - 5), [bx, by] = this.at(s + 5), d = Math.hypot(bx - ax, by - ay) || 1, nx = -(by - ay) / d, ny = (bx - ax) / d;
        // (It opens as it falls behind, and its two ends run out to nothing.)
        const off = side * (0.55 + 0.75 * (1 - u)) + Math.sin(s / 34 + waver) * 1.6, half = (wide / 2) * Math.sin(Math.PI * (0.04 + 0.93 * u ** 0.8)) ** 0.8, px = x + nx * off, py = y + ny * off;
        left.push([px + nx * half, py + ny * half]);
        right.push([px - nx * half, py - ny * half]);
        if (!i) from = [px, py];
        to = [px, py];
      }
      const wash = ctx.createLinearGradient(from[0], from[1], to[0], to[1]);
      wash.addColorStop(0, `rgba(${ink},0)`);
      wash.addColorStop(0.7, `rgba(${ink},${shows})`);
      wash.addColorStop(1, `rgba(${ink},${shows * 0.55})`);
      ctx.fillStyle = wash;
      ctx.beginPath();
      [...left, ...right.reverse()].forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.fill();
    }
    this.frame = requestAnimationFrame(this.draw);
  };
}
