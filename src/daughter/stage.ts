// Where Daughter's tree and its passage are drawn: one WebGL canvas over the page, which never takes a press. It is told
// what stands where (`plant`), what the petals come from (`cast`) and what the time is (`draw`), and keeps no clock of its own.
import { KINDS } from "./kinds";
import { SPRITES, type Glyphs } from "./paint";
import type { Bed, View } from "./beds.svelte";
import { GRAIN_FRAGMENT, MOON_FRAGMENT, PETAL_FRAGMENT, PETAL_VERTEX, PIGMENTS, PLACES, RINGS, SPINE, SPOT_VERTEX, STAIN_FRAGMENT, WASH_FRAGMENT, WASH_VERTEX, WOOD_FRAGMENT, WOOD_VERTEX } from "./shaders";
import { TWIG_STRIDE, seeded, type Tree } from "./tree";
import { END, arrival, reached } from "./film";

/** Whichever flower a portrait draws sits in the last place of the first bed. */
const SITTER = PLACES - 1;
/** Rows of what the shader reads of each flower: its place, its pose, its mood and the air round it. There are two beds of
 * them, so that one can give way to the other. */
const ROWS = 4, BEDS = 2;
/** What the shader adds to a flower's number in the second bed. */
const SECOND = 1024;
/** The pigment of a petal that comes from no flower: the poetry sampler's red. */
const SAMPLER = PIGMENTS - 1;
const ADRIFT = 9;
const SHAKEN = 48;
const NEAR = 11;
/** Numbers a sprite carries. */
const STRIDE = 20;
/** How wide a flower's character is written, over the flower's radius (its cell on the sheet, which it nearly fills), by how many petals it has. */
const WRITTEN = { 5: 1.14, 3: 1.36, 1: 1.44 } as const;
/** The change from one bed to the other, in its own seconds: how long it takes, and when every petal is in the air. */
export const SWEEP = 2.15;
const ALOFT = 1.16;
/** The mesh a petal is bent from. */
const ACROSS = 4, ALONG = 6;

/** How a flower is held, as the shader has it: open to the reader, a cup or a bell. */
const HELD: Partial<Record<View, number>> = { q: 1, k: 2 };

type Colour = readonly [number, number, number];
/** A speck of the old page that a petal comes from: where, how big and what colour. */
export interface Mote { x: number; y: number; size: number; tone: Colour }

export interface Look {
  /** Where the passage is, in its own seconds (film.ts); the end once it's done. */
  film: number;
  /** The breeze's clock, in seconds. */
  time: number;
  /** The wash's edge, px from the mark, or under 0 for none. */
  front: number;
  /** The same for the moon, which comes in behind it with no wash as well (under 0: it is out). */
  moon: number;
  grow: number;
  rings: readonly { radius: number; strength: number; width: number }[];
  /** Day (0) or night (1). */
  night: number;
  /** The stains behind the chosen blossom and the one chosen before it: where, of which kind, how far spread and how much is left. */
  stains: readonly { x: number; y: number; kind: number; seed: number; spread: number; left: number }[];
  /** Where the page's words are (left, top, right, bottom): no stain runs under them. */
  text: readonly [number, number, number, number];
  /** How far the change to the next bed has gone (0 to SWEEP), or under 0 for none. */
  sweep: number;
  /** How many petals drift: all (1), or none while the beds change. */
  calm: number;
  /** Tonight's moon (moon.ts). */
  phase: readonly [edge: number, side: number, lit: number];
}

/** A tree in its place: what it bears, which half of the flowers' texture says how each stands, and its wood. */
interface Planted { tree: Tree; bed: Bed; half: 0 | 1; wood: { shape: WebGLVertexArrayObject; points: WebGLBuffer; order: WebGLBuffer; count: number } }
const smooth = (from: number, to: number, v: number) => { const t = Math.max(0, Math.min(1, (v - from) / (to - from))); return t * t * (3 - 2 * t); };

function program(gl: WebGL2RenderingContext, vertex: string, fragment: string) {
  const made = gl.createProgram();
  for (const [kind, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const shader = gl.createShader(kind)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(made, shader);
  }
  gl.bindAttribLocation(made, 0, "aCorner");
  gl.linkProgram(made);
  return made;
}

/** A program's uniforms by name, looked up once each. */
function uniforms(gl: WebGL2RenderingContext, of: WebGLProgram) {
  const known = new Map<string, WebGLUniformLocation | null>();
  return (name: string) => {
    if (!known.has(name)) known.set(name, gl.getUniformLocation(of, name));
    return known.get(name)!;
  };
}

const channels = (hex: string): Colour => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255) as unknown as Colour;
/** Her paper by day and by night. */
export const PAPER = ["#f8f6f0", "#1b1f2c"] as const;
const PAPERS = new Float32Array(PAPER.flatMap((hex) => [...channels(hex)]));
/** Each kind's pigment, foot to rim, and the sampler's own red after them. */
const PIGMENT = [...KINDS.map(({ pigment }) => pigment), ["#a93a2b", "#db7563", "#f3c6b6"]].map((of) => of.map(channels));
const PIGMENT_LIST = new Float32Array(PIGMENT.flat(2));

export class Stage {
  readonly canvas = document.createElement("canvas");
  width = 0;
  height = 0;
  private gl: WebGL2RenderingContext;
  private sharp = 1;
  /** How much wider the page is than the one the tree was grown for: it stretches with the window until it can grow again. */
  across = 1;
  private made: Record<"wood" | "petal" | "wash" | "moon" | "stain" | "grain", { program: WebGLProgram; at: ReturnType<typeof uniforms> }>;
  private woods: Planted["wood"][];
  private petalShape: WebGLVertexArrayObject;
  private petalRows: WebGLBuffer;
  private petalCount = 0;
  /** Petals of no bed, that drift and are shaken loose. */
  private looseShape: WebGLVertexArrayObject;
  private looseRows: WebGLBuffer;
  /** The petals between two beds, in the order the first draws them and in the order the second does. */
  private sweeps: (readonly [WebGLVertexArrayObject, WebGLBuffer])[];
  private sweepCount = 0;
  private whirl = new Float32Array(4);
  private sitterShape: WebGLVertexArrayObject;
  private sitterRows: WebGLBuffer;
  private corner: WebGLVertexArrayObject;
  private square: WebGLVertexArrayObject;
  private flowers: WebGLTexture;
  private sheet: WebGLTexture;
  private glyphs: WebGLTexture;
  private grain: WebGLTexture;
  /** The tallest canvas this computer can draw, in its own pixels. */
  private most: number;
  private grained = "";
  private about = [new Float32Array(PLACES * ROWS * 4), new Float32Array(PLACES * ROWS * 4)];
  private rows = new Float32Array(0);
  private loosened = new Float32Array((ADRIFT + SHAKEN) * STRIDE);
  private shaken = 0;
  /** The way the petals go: the wind. */
  readonly spine = new Float32Array(SPINE * 2);
  private now: Planted | null = null;
  private next: Planted | null = null;
  /** Where the wash and the rings start from. */
  origin: [number, number] = [0, 0];

  constructor(sheet: HTMLCanvasElement, private letters: Glyphs) {
    const gl = this.canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: true, depth: false, stencil: false });
    if (!gl) throw new Error("No WebGL 2");
    this.gl = gl;
    this.most = Math.min(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE), ...gl.getParameter(gl.MAX_VIEWPORT_DIMS));
    const make = (vertex: string, fragment: string) => { const made = program(gl, vertex, fragment); return { program: made, at: uniforms(gl, made) }; };
    this.made = { wood: make(WOOD_VERTEX, WOOD_FRAGMENT), petal: make(PETAL_VERTEX, PETAL_FRAGMENT), wash: make(WASH_VERTEX, WASH_FRAGMENT), moon: make(SPOT_VERTEX, MOON_FRAGMENT), stain: make(SPOT_VERTEX, STAIN_FRAGMENT), grain: make(WASH_VERTEX, GRAIN_FRAGMENT) };

    this.woods = [0, 1].map(() => {
      const wood = { shape: gl.createVertexArray(), points: gl.createBuffer(), order: gl.createBuffer(), count: 0 };
      gl.bindVertexArray(wood.shape);
      gl.bindBuffer(gl.ARRAY_BUFFER, wood.points);
      for (const [at, size, offset] of [[0, 4, 0], [1, 4, 16], [2, 1, 32]]) {
        gl.enableVertexAttribArray(at);
        gl.vertexAttribPointer(at, size, gl.FLOAT, false, 36, offset);
      }
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, wood.order);
      return wood;
    });

    // One small sheet, bent in the shader for every petal, stamen and leaf.
    const points: number[] = [], order: number[] = [];
    for (let j = 0; j <= ALONG; j += 1) for (let i = 0; i <= ACROSS; i += 1) points.push(i / ACROSS - 0.5, j / ALONG);
    for (let j = 0; j < ALONG; j += 1) for (let i = 0; i < ACROSS; i += 1) {
      const a = j * (ACROSS + 1) + i, b = a + ACROSS + 1;
      order.push(a, a + 1, b, b, a + 1, b + 1);
    }
    const mesh = gl.createBuffer(), faces = gl.createBuffer();
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(points), gl.STATIC_DRAW);
    const sheets = () => {
      const shape = gl.createVertexArray(), rows = gl.createBuffer();
      gl.bindVertexArray(shape);
      gl.bindBuffer(gl.ARRAY_BUFFER, mesh);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, faces);
      gl.bindBuffer(gl.ARRAY_BUFFER, rows);
      for (let at = 0; at < STRIDE / 4; at += 1) {
        gl.enableVertexAttribArray(at + 1);
        gl.vertexAttribPointer(at + 1, 4, gl.FLOAT, false, STRIDE * 4, at * 16);
        gl.vertexAttribDivisor(at + 1, 1);
      }
      return [shape, rows] as const;
    };
    [this.petalShape, this.petalRows] = sheets();
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(order), gl.STATIC_DRAW);
    [this.sitterShape, this.sitterRows] = sheets();
    [this.looseShape, this.looseRows] = sheets();
    this.sweeps = [sheets(), sheets()];
    const random = seeded(29);
    for (let k = 0; k < ADRIFT; k += 1) this.loosened.set([-1, 8, SPRITES.petal.first + (k % SPRITES.petal.count), (k + random()) / ADRIFT], k * STRIDE);
    for (let k = 0; k < SHAKEN; k += 1) this.loosened.set([-1, 9, SPRITES.petal.first, 0, 0, 0, 1e6, 1, SAMPLER], (ADRIFT + k) * STRIDE);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.looseRows);
    gl.bufferData(gl.ARRAY_BUFFER, this.loosened, gl.DYNAMIC_DRAW);

    const flat = (points: number[]) => {
      const shape = gl.createVertexArray();
      gl.bindVertexArray(shape);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(points), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      return shape;
    };
    this.corner = flat([-1, -1, 3, -1, -1, 3]);
    this.square = flat([-1, -1, 1, -1, -1, 1, 1, 1]);
    gl.bindVertexArray(null);

    this.flowers = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.flowers);
    for (const [name, value] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, name, value);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, PLACES, ROWS * BEDS, 0, gl.RGBA, gl.FLOAT, null);

    const sharper = gl.getExtension("EXT_texture_filter_anisotropic");
    const painted = (from: HTMLCanvasElement) => {
      const made = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, made);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, from);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      if (sharper) gl.texParameterf(gl.TEXTURE_2D, sharper.TEXTURE_MAX_ANISOTROPY_EXT, 4);
      return made;
    };
    this.sheet = painted(sheet);
    this.glyphs = painted(letters.canvas);
    this.grain = gl.createTexture();

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  /** Whether the shaders are ready: asked before the first drawing, so it never waits on them. Throws if one is broken. */
  ready() {
    const { gl } = this, all = Object.values(this.made), later = gl.getExtension("KHR_parallel_shader_compile");
    if (later && !gl.isContextLost() && !all.every(({ program: made }) => gl.getProgramParameter(made, later.COMPLETION_STATUS_KHR))) return false;
    for (const { program: made } of all) if (!gl.getProgramParameter(made, gl.LINK_STATUS) && !gl.isContextLost())
      throw new Error(gl.getProgramInfoLog(made) || gl.getAttachedShaders(made)!.map((shader) => gl.getShaderInfoLog(shader)).join("\n"));
    return true;
  }

  /** The canvas's size in px, and how many device pixels it draws to each (at most two, and at most nine million in all). */
  resize(width: number, height: number) {
    const sharp = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(9e6 / (width * height)), this.most / Math.max(width, height));
    if (width === this.width && height === this.height && sharp === this.sharp) return;
    [this.width, this.height, this.sharp] = [width, height, sharp];
    this.canvas.width = Math.round(width * sharp);
    this.canvas.height = Math.round(height * sharp);
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;
  }

  /** The paper's grain under the wash, worked out once for the page's size rather than at every point of every frame. */
  private paper() {
    const { gl, made: { grain }, width, height } = this, size = `${width} ${height}`;
    if (this.grained === size) return;
    this.grained = size;
    gl.bindTexture(gl.TEXTURE_2D, this.grain);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, Math.ceil(width), Math.ceil(height), 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    for (const [name, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, name, value);
    const onto = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, onto);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.grain, 0);
    gl.viewport(0, 0, Math.ceil(width), Math.ceil(height));
    gl.disable(gl.BLEND);
    gl.useProgram(grain.program);
    gl.uniform2f(grain.at("uSize"), width, height);
    gl.bindVertexArray(this.corner);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(onto);
  }

  /** Draw everything once and wipe it, so that nothing is left for the first real frame to compile. */
  warm() {
    const { stains, ...rest } = { film: END - 1, time: 0, front: 200, moon: 200, grow: 1, night: 0.5, rings: [{ radius: 100, strength: 0.1, width: 20 }], stains: [{ x: 0, y: 0, kind: 0, seed: 0, spread: 1, left: 1 }], text: [-9, -9, -9, -9] as const, sweep: -1, calm: 1, phase: [-1, 1, 1] as const };
    this.draw({ ...rest, stains });
    this.gl.finish();
    this.clear();
  }

  /** Set the tree: its wood, and every flower in its place (or, to `stay`, where they stand now). */
  plant(tree: Tree, bed: Bed, stay = false) {
    this.now = this.put(tree, bed, this.now?.half ?? 0, stay);
    this.next = null;
  }

  private put(tree: Tree, bed: Bed, half: 0 | 1, stay = false): Planted {
    const { gl } = this, wood = this.woods[half];
    const total = tree.twigs.reduce((sum, twig) => sum + twig.count, 0);
    const points = new Float32Array(total * 2 * 9), order = new Uint16Array((total - tree.twigs.length) * 6);
    let p = 0, o = 0, at9 = 0;
    for (const { points: line, count } of tree.twigs) {
      let along = 0;
      for (let i = 0; i < count; i += 1) {
        const at = i * TWIG_STRIDE, before = Math.max(0, i - 1) * TWIG_STRIDE, after = Math.min(count - 1, i + 1) * TWIG_STRIDE;
        const dx = line[after] - line[before], dy = line[after + 1] - line[before + 1], length = Math.hypot(dx, dy) || 1;
        if (i) along += Math.hypot(line[at] - line[before], line[at + 1] - line[before + 1]);
        for (let side = -1; side < 2; side += 2) {
          points[at9] = line[at]; points[at9 + 1] = line[at + 1]; points[at9 + 2] = -dy / length; points[at9 + 3] = dx / length;
          points[at9 + 4] = line[at + 2]; points[at9 + 5] = line[at + 3]; points[at9 + 6] = line[at + 4]; points[at9 + 7] = side; points[at9 + 8] = along;
          at9 += 9;
        }
        if (i) { const a = p + i * 2 - 2; order[o] = a; order[o + 1] = a + 1; order[o + 2] = order[o + 3] = a + 2; order[o + 4] = a + 1; order[o + 5] = a + 3; o += 6; }
      }
      p += count * 2;
    }
    gl.bindVertexArray(wood.shape);
    gl.bindBuffer(gl.ARRAY_BUFFER, wood.points);
    gl.bufferData(gl.ARRAY_BUFFER, points, gl.STATIC_DRAW);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, order, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    wood.count = o;

    const about = this.about[half];
    if (!stay) { about.fill(0); about.set(this.places(tree)); }
    for (const { f } of tree.seats) {
      if (!stay) about[(PLACES * 2 + f) * 4] = 1;
      about[(PLACES * 2 + f) * 4 + 3] = bed.ones[f].kind;
    }
    this.tell(half);
    return { tree, bed, half, wood };
  }

  /** Where every flower of a tree stands and how (the texture's first two rows), or, without one, where they do now, in px
   * of the page as it is. */
  places(tree?: Tree) {
    const rows = new Float32Array(PLACES * 8);
    if (tree) for (const seat of tree.seats) {
      rows.set([seat.x, seat.y, seat.r, seat.open], seat.f * 4);
      rows.set([seat.turn, seat.lean[0], seat.lean[1], seat.flex], (PLACES + seat.f) * 4);
    } else if (this.now) {
      rows.set(this.about[this.now.half].subarray(0, PLACES * 8));
      for (let f = 0; f < SITTER; f += 1) rows[f * 4] *= this.across;
    }
    return rows;
  }
  /** Set the flowers part of the way between two such standings, each stretched to the page's width by its own `by`. */
  between(from: Float32Array, to: Float32Array, t: number, by: [number, number]) {
    if (!this.now) return;
    const about = this.about[this.now.half];
    for (let i = 0; i < this.now.bed.ones.length * 4; i += 1) {
      const at = i % 4 ? 1 : 1 / this.across, [a, b] = i % 4 ? [1, 1] : by, row = PLACES * 4 + i;
      about[i] = (from[i] * a + (to[i] * b - from[i] * a) * t) * at;
      about[row] = from[row] + (to[row] - from[row]) * t;
    }
  }
  /** Where one flower stands now, in px of the page. */
  at(flower: number): [number, number] { const about = this.about[this.now?.half ?? 0]; return [about[flower * 4] * this.across, about[flower * 4 + 1]]; }

  /** How each flower stands: `shown` 0 to 1 (a search fades what it leaves out), `lift` 0 to 1 (pointed at or chosen),
   * and how the air has moved its head (`air`: across, down, and how hard its petals tremble, for each). */
  mood(shown: ArrayLike<number>, lift: ArrayLike<number>, air: Float32Array) {
    if (!this.now) return;
    const { half, bed } = this.now, about = this.about[half];
    for (let f = 0; f < bed.ones.length; f += 1) {
      const mood = (PLACES * 2 + f) * 4, wind = (PLACES * 3 + f) * 4;
      about[mood] = shown[f];
      about[mood + 1] = lift[f];
      about[wind] = air[f * 3]; about[wind + 1] = air[f * 3 + 1]; about[wind + 2] = air[f * 3 + 2];
    }
    this.tell(half);
  }

  private tell(half: 0 | 1) {
    const { gl } = this;
    gl.bindTexture(gl.TEXTURE_2D, this.flowers);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, half * ROWS, PLACES, ROWS, gl.RGBA, gl.FLOAT, this.about[half]);
  }

  // --- from one bed to another ---------------------------------------------------------------------------------------

  /** Set another tree behind this one, and send every petal of this one to a flower of that. All of it is a function of
   * the sweep's clock, so it can be turned round at any moment. `view` is the part of the page that shows, down it. */
  sow(tree: Tree, bed: Bed, view: { top: number; bottom: number }) {
    const { now, gl, width } = this;
    if (!now) return;
    const next = (this.next = this.put(tree, bed, now.half ? 0 : 1)), random = seeded(91 + bed.ones.length), high = view.bottom - view.top;
    const c = [width * (width > 1180 ? 0.57 : 0.5), view.top + high * 0.47], wide = [width * (width > 1180 ? 0.35 : 0.44), high * 0.36];
    this.whirl.set([...c, ...wide]);
    interface End { f: number; part: number; x: number; y: number; reach: number; turn: number; order: number; time: number }
    const ends = ({ tree: { seats }, bed: { petals } }: Planted) => {
      const order = [...seats].sort((a, b) => a.open - b.open || a.y - b.y);
      return order.flatMap((seat, at) => Array.from({ length: petals }, (_, part): End => ({ f: seat.f, part, x: seat.x * this.across, y: seat.y, reach: seat.reach, turn: Math.atan2((seat.y - c[1]) / wide[1], (seat.x * this.across - c[0]) / wide[0]), order: at, time: 0 })));
    };
    const from = ends(now), to = ends(next);
    // The tips let go first, and the flowers nearest the trunk are the first out again.
    for (const one of from) one.time = 0.1 + 0.5 * (1 - one.reach) * (0.6 + 0.4 * random()) + random() * 0.24;
    for (const one of to) one.time = Math.min(SWEEP - 0.06, 1.2 + one.reach * 0.62 + one.part * 0.03 + random() * 0.24);
    // They go round the page's middle together, against the clock, each to a flower about two fifths of the way round, so
    // the whole tree turns on the wind. What is off the screen moves only a little way, out of sight.
    const shows = (one: End) => one.y > view.top - 60 && one.y < view.bottom + 60, round = (list: End[]) => list.sort((a, b) => b.turn - a.turn);
    const seen = round(from.filter(shows)), due = round(to.filter(shows)), rest = from.filter((one) => !shows(one)), wait = to.filter((one) => !shows(one));
    const pairs: { a: End | null; b: End | null; loop: boolean }[] = [], n = Math.min(seen.length, due.length), some = (list: End[], count: number) => {
      // (An even share of them, all the way round.)
      const kept: End[] = [], left: End[] = [];
      list.forEach((one, i) => (Math.floor(((i + 1) * count) / list.length) > Math.floor((i * count) / list.length) ? kept : left).push(one));
      return [kept, left];
    };
    const [goes, over] = some(seen, n), [comes, lack] = some(due, n), ahead = Math.round(n * 0.4);
    goes.forEach((a, i) => pairs.push({ a, b: comes[(i + ahead) % n], loop: true }));
    // Those with no flower to go to out here go to one that is off the screen, or, when there is none, over the page's edge.
    for (const a of over) pairs.push({ a, b: wait.pop() ?? null, loop: true });
    for (const b of lack) pairs.push({ a: rest.pop() ?? null, b, loop: true });
    rest.sort((a, b) => a.y - b.y); wait.sort((a, b) => a.y - b.y);
    for (let i = 0; i < Math.max(rest.length, wait.length); i += 1) pairs.push({ a: rest[i] ?? null, b: wait[i] ?? null, loop: false });

    const first = [now, next].map(({ bed: { ones } }) => new Float32Array(ones.length).fill(9)), last = first.map((list) => new Float32Array(list.length)), petal = [now, next].map(({ tree: { gap } }) => gap * 0.66);
    const lines: { row: number[]; a: number; b: number }[] = [], id = (half: number, f: number) => f + half * SECOND;
    for (const { a, b, loop } of pairs) {
      const way = random(), [sa, oa] = a ? this.petalsOf(now.bed, a.f) : [[], []], [sb, ob] = b ? this.petalsOf(next.bed, b.f) : [[], []];
      const land = b ? b.time : 1.25 + random() * 0.8, leave = Math.max(0.06, Math.min(a ? a.time : 0.1 + random() * 0.6, land - 1.02));
      if (a) first[0][a.f] = Math.min(first[0][a.f], leave);
      if (b) last[1][b.f] = Math.max(last[1][b.f], land);
      const edge = a ? [-90 - way * 140, view.top + high * (0.1 + 0.75 * random())] : [width + 90 + way * 140, view.top + high * (random() * 0.8 - 0.05)];
      const at = a ?? { x: edge[0], y: edge[1], turn: 0 }, goal = b ?? { x: edge[0], y: edge[1], turn: 0 };
      const ta = a ? a.turn : Math.atan2((at.y - c[1]) / wide[1], (at.x - c[0]) / wide[0]), tb = b ? b.turn : Math.atan2((goal.y - c[1]) / wide[1], (goal.x - c[0]) / wide[0]);
      let turn = tb - ta;
      while (turn > 0) turn -= Math.PI * 2;
      while (turn < -Math.PI * 2) turn += Math.PI * 2;
      if (loop && a && b && turn > -0.7) turn -= Math.PI * 2;
      const da = Math.hypot((at.x - c[0]) / wide[0], (at.y - c[1]) / wide[1]), db = Math.hypot((goal.x - c[0]) / wide[0], (goal.y - c[1]) / wide[1]);
      if (!loop) { turn = tb - ta; turn -= Math.PI * 2 * Math.round(turn / (Math.PI * 2)); }
      // They keep to a few strands, some of them wide of the rest.
      const strand = loop && b && a ? 0.82 + 0.13 * Math.floor(random() * 4) + (random() - 0.5) * 0.12 : (da + db) / 2;
      lines.push({ a: a ? a.order * 8 + a.part : 1e6, b: b ? b.order * 8 + b.part : 1e6, row: [
        b ? id(next.half, b.f) : -1, 12, b ? sb[b.part] : sa[a!.part], b ? ob[b.part] : oa[a!.part], a ? id(now.half, a.f) : -1, leave, land, (a?.part ?? 0) + (b?.part ?? 0) * 8,
        turn, strand, a ? sa[a.part] : sb[b!.part], a ? oa[a.part] : ob[b!.part], 0, (random() < 0.5 ? -1 : 1) * (1 + Math.floor(random() * 2.4)), (petal[0] + petal[1]) * 0.5 * (0.72 + 0.5 * random()), 0, edge[0], edge[1], petal[a ? 0 : 1], 0,
      ] });
    }
    // Each flower's heart fades before its first petal goes, and comes once its last is down.
    [now, next].forEach((side, which) => {
      const seats = [...side.tree.seats].sort((a, b) => a.open - b.open || a.y - b.y);
      seats.forEach((seat, order) => {
        const owns = this.petalsOf(side.bed, seat.f)[1], times = which ? [2, last[1][seat.f] - 0.16, last[1][seat.f] + 0.04] : [1, Math.max(0, first[0][seat.f] - 0.16), first[0][seat.f] + 0.06], key = { a: which ? 2e6 : order * 8 + 6, b: which ? order * 8 + 6 : -1 };
        for (const row of this.heart(side, seat.f, owns)) { row.splice(12, 3, ...times); lines.push({ ...key, row }); }
      });
      for (const leaf of side.tree.leaves) lines.push({ a: -1, b: -1, row: this.leaf(leaf, side.half, 0.5) });
    });
    this.sweepCount = lines.length;
    this.sweeps.forEach(([, buffer], which) => {
      const rows = new Float32Array(lines.length * STRIDE);
      [...lines].sort((p, q) => (which ? p.b - q.b : p.a - q.a)).forEach(({ row }, i) => rows.set(row, i * STRIDE));
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, rows, gl.STATIC_DRAW);
    });
  }
  /** The next bed is the one that stands (`there`), or the first is again. Its petals have still to be cast. */
  reap(there: boolean) { if (there && this.next) this.now = this.next; this.next = null; }

  /** How far the wood of each has grown, `t` into the sweep: the one draws in as its flowers leave, and the other comes out. */
  private grown(t: number, full: number): [number, number] {
    const out = Math.max(0, Math.min(1, (t - 0.72) / 1.0));
    return [full * (1 - smooth(0.42, 1.36, t)) ** 1.15, full * (1 - (1 - out) ** 1.7)];
  }

  /** A flower's middle as it is drawn over its petals: its stamens, if it has any, and its character. */
  private heart({ bed, half }: Pick<Planted, "bed" | "half">, f: number, owns: number[], landed = 0) {
    const id = f + half * SECOND, rows: number[][] = [];
    if (bed.petals === 5) rows.push([id, 5, SPRITES.anthers.first, owns[5], 0, 0, 0, landed, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    rows.push([id, 11, this.letters.cell.get(bed.ones[f].token)!, 0.5, 0, 0, 0, landed, 0, 0, 0, 0, 0, 0, 0, 0, WRITTEN[bed.petals], 0, 0, 0]);
    return rows;
  }
  private leaf(leaf: Tree["leaves"][number], half: 0 | 1, own: number) { return [-1 - half, 6, SPRITES.leaf.first + leaf.kind, own, 0, 0, leaf.reach, leaf.flex, 0, 0, 0, 0, 0, 0, 0, 0, leaf.x, leaf.y, leaf.size, leaf.angle]; }

  /** Cast the petals: each flower's from a speck of the old page, the rest blown through. `origin` is the mark's
   * middle, where the wash starts, and `far` how far off the page's farthest corner is. Someone who opens her page's own
   * address has no old page to leave (`blown`): theirs come in on the wind. */
  cast(motes: Mote[], origin: [number, number], far: number, spare: number, blown = false) {
    // (The passage is seen through the window, however far down the page the tree goes.)
    const { now, gl, width } = this, height = Math.min(this.height, Math.max(innerHeight, 560));
    if (!now) return;
    this.origin = origin;
    const { tree, bed, half } = now, { petals: PETALS } = bed, random = seeded(17), { gap } = tree;
    const total = tree.leaves.length + bed.ones.length * (PETALS + (PETALS === 5 ? 2 : 1)) + spare + NEAR;
    if (this.rows.length !== total * STRIDE) this.rows = new Float32Array(total * STRIDE);
    const { rows } = this;
    rows.fill(0);
    let at = 0;
    const put = (...values: number[]) => { rows.set(values, at * STRIDE); at += 1; };

    // The stream: down from the mark, along under the page's middle, up its right side and back over the tree.
    const line: [number, number][] = [
      [origin[0] - 60, origin[1] + 10], [width * 0.1, height * 0.3], [width * 0.17, height * 0.62], [width * 0.36, height * 0.83], [width * 0.6, height * 0.8],
      [width * 0.82, height * 0.6], [width * 0.93, height * 0.33], [width * 0.8, height * 0.14], [width * 0.56, height * 0.16], [width * 0.3, height * 0.3],
    ];
    line.forEach(([x, y], i) => this.spine.set([x, y], i * 2));
    // Petals keep to a few strands, which wind round one another as they go.
    const spread = Math.min(width, height) * 0.115, STRANDS = 3;
    const strand = () => [spread * (random() < 0.1 ? 1.4 + random() * 1.2 : 0.55 + 0.6 * random()), (Math.floor(random() * STRANDS) + (random() + random() - 1) * 0.4) / STRANDS] as const;

    for (const leaf of tree.leaves) put(...this.leaf(leaf, half, random()));

    // The petals that leave first are the first to land, so the tree flowers from its fork to its tips as the wash crosses the page.
    const flowers = [...tree.seats].sort((a, b) => a.open - b.open || a.y - b.y);
    const landings: { flower: number; part: number; time: number }[] = [];
    for (const seat of tree.seats) {
      const opens = reached(seat.reach) + 0.42 + random() * 0.5;
      for (let part = 0; part < PETALS; part += 1) landings.push({ flower: seat.f, part, time: Math.min(END - 0.12, opens + part * 0.045 + random() * 0.16) });
    }
    landings.sort((a, b) => a.time - b.time);
    const from = Array.from({ length: landings.length + spare }, (_, i) => motes[i % motes.length] && { ...motes[i % motes.length], time: 0 });
    for (const mote of from) mote.time = blown ? 0.72 + random() ** 1.3 * 1.5 : Math.max(0.02, arrival(Math.hypot(mote.x - origin[0], mote.y - origin[1]), far) - 0.03 + random() * 0.12);
    // (Dealt at random between the two, then each in its own order.)
    for (let i = from.length - 1; i > 0; i -= 1) { const j = Math.floor(random() * (i + 1)); [from[i], from[j]] = [from[j], from[i]]; }
    const own = from.slice(0, landings.length).sort((a, b) => a.time - b.time), rest = from.slice(landings.length);
    const flight = new Map<number, { mote: Mote & { time: number }; time: number }>();
    landings.forEach((landing, i) => flight.set(landing.flower * PETALS + landing.part, { mote: own[i], time: landing.time }));

    for (const seat of flowers) {
      const flower = seat.f, [sprites, owns] = this.petalsOf(bed, flower);
      let last = 0;
      for (let part = 0; part < PETALS; part += 1) {
        const { mote, time } = flight.get(flower * PETALS + part)!;
        last = Math.max(last, time);
        // It joins the stream near where it left the page and leaves it near its flower.
        const join = blown ? 0.1 + random() * 0.1 : Math.min(0.5, 0.08 + 0.36 * ((mote.x / width) * 0.7 + (mote.y / height) * 0.3)) + random() * 0.08;
        const leave = Math.min(1, 0.62 + 0.4 * (1 - seat.x / width) + (random() - 0.5) * 0.1);
        put(flower + half * SECOND, part, sprites[part], owns[part], mote.x, mote.y, mote.time, time,
          join, leave, ...strand(), ...mote.tone, mote.size, 0, 0, 0, 0);
      }
      for (const row of this.heart(now, flower, owns, last)) put(...row);
    }
    // The rest ride the stream and are carried off the page.
    for (const mote of rest) {
      const up = random();
      const [x, y] = up < 0.6 ? [width * (1.04 + random() * 0.12), height * (random() * 0.9 - 0.1)] : [width * (0.3 + random() * 0.8), -height * (0.06 + random() * 0.1)];
      put(-1, 7, SPRITES.petal.first + Math.floor(random() * SPRITES.petal.count), random(), mote.x, mote.y, mote.time, mote.time + 1.35 + random() * 0.8,
        0.1 + 0.4 * (mote.x / width) + random() * 0.08, 0.6 + random() * 0.2, ...strand(), ...mote.tone, mote.size, x, y, gap * (0.4 + random() * 0.42), 0);
    }
    // A few pass close to the reader, large and out of focus.
    for (let k = 0; k < NEAR; k += 1) {
      const leave = (blown ? 0.8 : 0.3) + (k / NEAR) * 1.3 + random() * 0.1;
      put(-1, 7, SPRITES.soft.first, random(), -width * 0.1 - 60, height * (0.2 + random() * 0.8), leave, leave + 1.15 + random() * 0.5,
        0.1, 0.72, spread * (random() - 0.5) * 2.4, random(), 0.863, 0.557, 0.478, 40, width * 1.1 + 160, height * (random() * 0.8 - 0.1), Math.max(56, Math.min(width, height) * (0.07 + random() * 0.12)), 0);
    }
    this.petalCount = at;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.petalRows);
    gl.bufferData(gl.ARRAY_BUFFER, rows, gl.DYNAMIC_DRAW);
  }

  /** Which of the painted petals each of a flower's is, and a number of each one's own: always the same for the same
   * flower, so its petals can be cast again without anything on the tree changing. */
  private petalsOf({ petals }: Bed, flower: number): [sprites: number[], owns: number[]] {
    const random = seeded(flower * 31 + 12 - petals), count = Math.max(petals, 5);
    return [Array.from({ length: count }, () => SPRITES.petal.first + Math.floor(random() * SPRITES.petal.count)), Array.from({ length: count + 2 }, random)];
  }

  /** Shake petals from the mark: `count` of them, thrown `hard` px a second, at the breeze's time `time`. */
  shake(box: { left: number; top: number; width: number; height: number }, count: number, hard: number, time: number) {
    for (let k = 0; k < count; k += 1) {
      const angle = Math.random() * Math.PI * 2, speed = hard * (0.35 + Math.random() * 0.75);
      this.loose(box.left + Math.random() * box.width, box.top + box.height * (0.25 + Math.random() * 0.5), Math.cos(angle) * speed, Math.sin(angle) * speed * 0.55 - hard * 0.2, 9 + Math.random() * 9, SAMPLER, time + Math.random() * 0.06);
    }
  }
  /** Let one petal go: from where, how fast (px a second), how large, of which pigment and when. */
  loose(x: number, y: number, vx: number, vy: number, size: number, kind: number, time: number) {
    const { gl, loosened: rows } = this, at = ADRIFT + (this.shaken++ % SHAKEN);
    rows.set([-1, 9, SPRITES.petal.first + Math.floor(Math.random() * SPRITES.petal.count), Math.random(), x, y, time, 2 + Math.random() * 1.1, kind, 0, 0, 0, 0, 0, 0, 0, vx, vy, size, 0], at * STRIDE);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.looseRows);
    gl.bufferSubData(gl.ARRAY_BUFFER, at * STRIDE * 4, rows, at * STRIDE, STRIDE);
  }

  /** What the petals are painted with, bound where their shader looks. */
  private palette(at: ReturnType<typeof uniforms>) {
    const { gl } = this;
    for (const [unit, name, texture] of [[2, "uGlyphs", this.glyphs], [1, "uFlowers", this.flowers], [0, "uSheet", this.sheet]] as const) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.uniform1i(at(name), unit);
    }
    gl.uniform3fv(at("uPigments"), PIGMENT_LIST);
  }

  draw(look: Look) {
    const { gl, now, width, height, sharp, made } = this, washed = look.front > 0 || look.rings.length > 0;
    if (washed) this.paper();
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const use = ({ program: wanted, at }: { program: WebGLProgram; at: ReturnType<typeof uniforms> }) => {
      gl.useProgram(wanted);
      gl.uniform2f(at("uSize"), width, height);
      gl.uniform3fv(at("uPaper"), PAPERS);
      gl.uniform1f(at("uNight"), look.night);
      return at;
    };
    if (washed) {
      const at = use(made.wash), rings = new Float32Array(RINGS * 4);
      gl.uniform2f(at("uOrigin"), ...this.origin);
      gl.uniform1f(at("uFront"), look.front);
      gl.uniform1f(at("uDry"), Math.hypot(width, height) * 0.3);
      look.rings.slice(-RINGS).forEach((ring, i) => rings.set([ring.radius, ring.strength, ring.width, i], i * 4));
      gl.uniform4fv(at("uRings"), rings);
      gl.bindTexture(gl.TEXTURE_2D, this.grain);
      gl.uniform1i(at("uGrain"), 0);
      gl.bindVertexArray(this.corner);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    if (now && this.petalCount) {
      // (While the beds change, the one that is `behind` is the next.)
      const { tree } = now, behind = look.sweep >= 0 ? this.next : null, change = behind ? smooth(0.5, 1.7, look.sweep) : 0;
      if (look.night > 0) {
        const at = use(made.moon), [x, y, r, wet] = (["x", "y", "r", "wet"] as const).map((of) => tree.moon[of] + ((behind?.tree.moon[of] ?? tree.moon[of]) - tree.moon[of]) * change);
        gl.uniform4f(at("uPhase"), ...look.phase as [number, number, number], wet);
        gl.uniform1f(at("uTime"), look.time);
        gl.uniform4f(at("uSpot"), x * this.across, y, r, 4);
        gl.uniform2f(at("uOrigin"), ...this.origin);
        gl.uniform1f(at("uFront"), look.moon);
        gl.bindVertexArray(this.square);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
      for (const stain of look.stains) {
        if (stain.left <= 0 || stain.spread <= 0) continue;
        const at = use(made.stain);
        gl.uniform4f(at("uSpot"), stain.x * this.across, stain.y, tree.gap * 2.5, 1.25);
        gl.uniform2f(at("uStain"), stain.spread, stain.left);
        gl.uniform4f(at("uText"), ...look.text);
        gl.uniform1f(at("uSeed"), stain.seed);
        gl.uniform3fv(at("uPigment"), new Float32Array(PIGMENT[stain.kind].slice(1).flat()));
        gl.bindVertexArray(this.square);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
      const grow = behind ? this.grown(look.sweep, look.grow) : [look.grow, 0];
      const grown = (at: ReturnType<typeof uniforms>) => {
        gl.uniform1f(at("uTime"), look.time);
        gl.uniform1f(at("uAcross"), this.across);
        gl.uniform1f(at("uSharp"), sharp);
        return at;
      };
      const wooden = grown(use(made.wood));
      for (const [i, side] of [now, behind].entries()) if (side && grow[i] > 0) {
        gl.uniform1f(wooden("uGap"), side.tree.gap);
        gl.uniform1f(wooden("uGrow"), grow[i]);
        gl.bindVertexArray(side.wood.shape);
        gl.drawElements(gl.TRIANGLES, side.wood.count, gl.UNSIGNED_SHORT, 0);
      }
      const at = grown(use(made.petal)), two = now.half ? [behind ?? now, now] : [now, behind ?? now];
      gl.uniform1f(at("uFilm"), look.film);
      gl.uniform1f(at("uRise"), tree.gap * 0.62);
      gl.uniform2fv(at("uSpine"), this.spine);
      gl.uniform2f(at("uGrow"), grow[now.half ? 1 : 0], grow[now.half ? 0 : 1]);
      gl.uniform2f(at("uGaps"), two[0].tree.gap, two[1].tree.gap);
      gl.uniform2i(at("uPetals"), two[0].bed.petals, two[1].bed.petals);
      gl.uniform2i(at("uSides"), HELD[two[0].bed.view] ?? 0, HELD[two[1].bed.view] ?? 0);
      gl.uniform1i(at("uHome"), now.half);
      gl.uniform1f(at("uMany"), now.bed.ones.length);
      gl.uniform1f(at("uCalm"), look.calm);
      gl.uniform1f(at("uSweep"), look.sweep);
      gl.uniform4fv(at("uWhirl"), this.whirl);
      this.palette(at);
      const all = (shape: WebGLVertexArrayObject, count: number) => { gl.bindVertexArray(shape); gl.drawElementsInstanced(gl.TRIANGLES, ACROSS * ALONG * 6, gl.UNSIGNED_SHORT, 0, count); };
      if (behind) all(this.sweeps[look.sweep < ALOFT ? 0 : 1][0], this.sweepCount); else all(this.petalShape, this.petalCount);
      all(this.looseShape, ADRIFT + SHAKEN);
    }
    gl.bindVertexArray(null);
  }

  /** Draw one flower by itself: in the reading (`big`: room on its petals for their characters, and its stamens at the
   * heart) or in a circuit, as it is on the tree. `open` is 0 to 1, its first petal up and the rest clockwise. Drawn in a
   * corner of the canvas and copied out, so it is the same flower the tree has. (The tree is drawn again after, before
   * anything shows.) */
  portrait(onto: CanvasRenderingContext2D, size: number, { bed, flower }: { bed: Bed; flower: number }, { r, open, big, night, bare = false }: { r: number; open: number; big: boolean; night: number; /** Without its character. */ bare?: boolean }) {
    const { gl, made: { petal: { program: petal, at } } } = this, about = this.about[0], wide = onto.canvas.width;
    if (gl.isContextLost() || !wide || wide > this.canvas.width || wide > this.canvas.height) return false;
    const [sprites, owns] = this.petalsOf(bed, flower);
    about.set([size / 2, size / 2, r, open], SITTER * 4);
    about.set([Math.PI, big ? 0.10 : 0.05, big ? -0.14 : -0.08, 0], (PLACES + SITTER) * 4);
    // (The big one's stamens are shorter than a wild flower's, to leave the petals clear for their characters.)
    about.set([1, 0, big ? 0.46 : 0, bed.ones[flower].kind], (PLACES * 2 + SITTER) * 4);
    this.tell(0);
    const rows: number[] = [];
    const row = (part: number, sprite: number, own: number, scale = 0) => rows.push(SITTER, part, sprite, own, 0, 0, -2, -1, 0, 0, 0, 0, 0, 0, 0, 0, scale, 0, 0, 0);
    for (let part = 0; part < bed.petals; part += 1) row(part, sprites[part], big ? 0.5 : owns[part]);
    if (big && bed.petals === 1) { /* its one petal is all of it */ } else if (big) row(5, SPRITES.stamens.first + (flower % SPRITES.stamens.count), 0.5);
    else for (const one of this.heart({ bed, half: 0 }, flower, owns)) if (!bare || one[1] !== 11) row(one[1], one[2], one[3], one[16]);
    gl.viewport(0, this.canvas.height - wide, wide, wide);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(petal);
    gl.uniform2f(at("uSize"), size, size);
    gl.uniform3fv(at("uPaper"), PAPERS);
    gl.uniform1f(at("uNight"), night);
    gl.uniform1f(at("uAcross"), 1);
    gl.uniform1f(at("uTime"), 0);
    gl.uniform2f(at("uGaps"), r, r);
    gl.uniform2i(at("uPetals"), bed.petals, bed.petals);
    gl.uniform2i(at("uSides"), HELD[bed.view] ?? 0, HELD[bed.view] ?? 0);
    gl.uniform1f(at("uFilm"), 1);
    this.palette(at);
    gl.bindVertexArray(this.sitterShape);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.sitterRows);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(rows), gl.DYNAMIC_DRAW);
    gl.drawElementsInstanced(gl.TRIANGLES, ACROSS * ALONG * 6, gl.UNSIGNED_SHORT, 0, rows.length / STRIDE);
    gl.bindVertexArray(null);
    onto.clearRect(0, 0, wide, wide);
    onto.drawImage(this.canvas, 0, 0, wide, wide, 0, 0, wide, wide);
    return true;
  }

  clear() {
    this.gl.clearColor(0, 0, 0, 0);
    this.gl.clear(this.gl.COLOR_BUFFER_BIT);
  }

  /** Give back the GPU's memory. */
  destroy() {
    this.gl.getExtension("WEBGL_lose_context")?.loseContext();
    this.canvas.remove();
  }
}
