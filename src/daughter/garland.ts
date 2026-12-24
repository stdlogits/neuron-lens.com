// Draws the whole of Daughter (whole.ts) on a canvas of its own: the flowers, on their way from the tree to their places,
// and the vines, which grow in the order the model runs. All of it is a function of one
// clock (`t`, 0 to OPEN), so it can be turned round at any moment and goes back the way it came. The vines are kept as a
// picture once they are still, and only the flowers are drawn again.
import { KINDS } from "./kinds";
import { CELL, COLUMNS, SPRITES, type Glyphs } from "./paint";
import { GLYPHS } from "./shaders";
import { POINTS, breath, type Form, type Whole } from "./whole";

/** How long it takes to open, and when: the flowers let go of the tree first, and the last vine is grown at the end. */
export const OPEN = 4.6;
/** When the flowers have all landed; and how a vine's start waits on where in the model's run it is. */
const FLIGHT = 1.5, SPREAD = 0.95, STARTS = [1.55, 2.15, 2.75, 3.15];
/** The flowers' pictures: a cell for each kind of each view, in two openings, by day and then by night; and the leaves. */
export const PICTURES = { across: 12, down: 9, cell: 160 };
export const VIEWS_DRAWN = ["mlp", "ov", "q", "k"] as const;
export const pictureOf = (view: (typeof VIEWS_DRAWN)[number], kind: number, open: 0 | 1, night: 0 | 1) => (VIEWS_DRAWN.indexOf(view) * 6 + kind) * 2 + open + night * 48;

/** (The ways of the vines are kept as a picture, POINTS px to each.) */
const ACROSS = POINTS * 30;
/** Where along those points a vine's edges are set: at each, and half-way between them but for those by its flowers. */
const STEPS = Array.from({ length: POINTS * 2 - 1 }, (_, i) => i / 2).filter((at) => at % 1 === 0 || (at > 5 && at < POINTS - 6));

const COMMON = `#version 300 es
precision highp float;
precision highp int;
uniform vec2 uSize;
uniform vec3 uView;
uniform float uTime, uNight;
uniform sampler2D uMood;
float ease(float t) { t = clamp(t, 0.0, 1.0); return t * t * t * (t * (t * 6.0 - 15.0) + 10.0); }
vec4 onto(vec2 p) { return vec4(p.x / uSize.x * 2.0 - 1.0, 1.0 - p.y / uSize.y * 2.0, 0.0, 1.0); }`;

const FLOWER_VERTEX = `${COMMON}
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec4 aFrom;   // where it leaves from, in the window: across, down, radius (under 0 for one that comes out of another), turn
layout(location = 2) in vec4 aTo;     // and where it stands, in the plant's own px
layout(location = 3) in vec4 aMeta;   // picture, character, wait, its own number
layout(location = 4) in float aId;    // under 0 for a leaf or a petal
uniform vec4 uRing;                   // the garland, in the window: its middle and half its size (0 where there is none)
uniform float uFly, uLeaves;
out vec2 vAt, vGlyph;
flat out vec2 vCell;
flat out vec4 vShow;                  // how much shows, its character, how far it is lifted, whether it is a leaf
void main() {
  float t = (uFly - 0.06 - aMeta.z * ${SPREAD.toFixed(2)}) / ${FLIGHT.toFixed(2)}, e = ease(t), own = aMeta.w, k = uView.x;
  vec4 mood = aId < 0.0 ? vec4(1.0, 0.0, 0.0, 0.0) : texelFetch(uMood, ivec2(int(aId), 0), 0);
  vec2 to = aTo.xy * k + uView.yz, at = to;
  float r = aTo.z * k, turn = aTo.w, shows = 1.0;
  if (uLeaves >= 0.0) {
    float g = ease((uLeaves - 1.0 - aMeta.z * 1.3) / 0.9);
    r *= g; turn += (1.0 - g) * 0.9; shows = smoothstep(0.0, 0.3, g);
  } else if (t < 1.0) {
    // (One that stands out of sight goes only as far as out of sight.)
    float under = uSize.y + 60.0 + own * 260.0, above = -60.0 - own * 260.0;
    vec2 by = vec2(to.x, clamp(to.y, above, under));
    if (uRing.z > 0.0) {
      // Round the garland's middle with the clock, each its own way out and in, as leaves go round in a yard.
      vec2 a = (aFrom.xy - uRing.xy) / uRing.zw, b = (by - uRing.xy) / uRing.zw;
      float ta = atan(a.y, a.x), way = atan(b.y, b.x) - ta;
      way = mod(way + 0.5, ${(Math.PI * 2).toFixed(5)}) - 0.5;
      float d = mix(length(a), length(b), e) + sin(e * 3.14159) * (own - 0.62) * 0.42, th = ta + way * e;
      at = mix(aFrom.xy, uRing.xy + vec2(cos(th), sin(th)) * d * uRing.zw, smoothstep(0.0, 0.12, e));
    } else {
      // Down on the wind: across first, swinging as it goes.
      float fall = pow(e, 1.25), swing = sin(e * 3.14159);
      at = vec2(mix(aFrom.x, by.x, ease(t * 1.06)), mix(aFrom.y, by.y, fall));
      at += swing * vec2((own - 0.5) * 210.0 + sin(t * 7.0 + own * 40.0) * 34.0, (fract(own * 7.7) - 0.62) * 170.0);
    }
    r = mix(abs(aFrom.z), r, e) * (1.0 + (uRing.z > 0.0 ? 0.55 : 0.22) * sin(e * 3.14159));
    if (aFrom.z < 0.0) { float out_ = smoothstep(0.02, 0.34, t); r *= out_; shows = smoothstep(0.0, 0.08, out_); }
    turn = mix(aFrom.w, aTo.w + (own < 0.5 ? -6.28318 : 6.28318), e);
  }
  float still = smoothstep(0.98, 1.2, t);
  at += still * r * 0.10 * vec2(sin(uTime * 0.7 + aTo.x * 0.012 + own * 1.4), cos(uTime * 0.55 + aTo.y * 0.014 + own * 1.7));
  turn += still * 0.07 * sin(uTime * 0.8 + aTo.x * 0.011 + aTo.y * 0.007 + own * 1.6);
  r *= 1.0 + mood.y * 0.32;
  // The one that is looked at is large enough to read, however small the rest.
  r = mix(r, max(r, 17.0), smoothstep(1.0, 1.7, mood.y));
  vec2 c = vec2(cos(turn), sin(turn)), q = aCorner * r * ${(128 / 54 / 2).toFixed(4)}, p = vec2(q.x * c.x - q.y * c.y, q.x * c.y + q.y * c.x);
  gl_Position = onto(at + p);
  vAt = aCorner * 0.5 + 0.5;
  // (Its character stands upright whichever way the flower is turned.)
  vGlyph = p / (r * 0.98) + 0.5;
  vCell = aMeta.xy;
  vShow = vec4(shows * mood.x, smoothstep(8.0, 11.5, r), mood.y, uLeaves >= 0.0 ? 1.0 : 0.0);
}`;
const FLOWER_FRAGMENT = `#version 300 es
precision highp float;
in vec2 vAt, vGlyph;
flat in vec2 vCell;
flat in vec4 vShow;
uniform sampler2D uPictures, uGlyphs;
uniform float uNight, uAll;
out vec4 color;
vec4 picture(float cell) { return texture(uPictures, (vec2(mod(cell, ${PICTURES.across}.0), floor(cell / ${PICTURES.across}.0)) + clamp(vAt, 0.004, 0.996)) / vec2(${PICTURES.across}.0, ${PICTURES.down}.0)); }
void main() {
  if (vShow.x < 0.004) discard;
  vec4 ink = vShow.w > 0.5 ? picture(vCell.x) : mix(picture(vCell.x), picture(vCell.x + 48.0), uNight);
  if (vShow.w > 0.5) ink.rgb *= mix(vec3(1.0), vec3(0.60, 0.66, 0.70), uNight);
  vec2 across = dFdx(vGlyph) / ${GLYPHS}.0, down = dFdy(vGlyph) / ${GLYPHS}.0;
  if (vCell.y >= 0.0 && vShow.y > 0.0 && all(greaterThan(vGlyph, vec2(0.02))) && all(lessThan(vGlyph, vec2(0.98)))) {
    float a = textureGrad(uGlyphs, (vec2(mod(vCell.y, ${GLYPHS}.0), floor(vCell.y / ${GLYPHS}.0)) + vGlyph) / ${GLYPHS}.0, across, down).a * vShow.y * ink.a;
    ink = ink * (1.0 - a) + vec4(vec3(0.205, 0.075, 0.070) * a, a);
  }
  color = ink * vShow.x * uAll;
}`;

const VINE_VERTEX = `${COMMON}
layout(location = 0) in vec2 aAt;     // which point of its way, and which side
layout(location = 1) in vec4 a0;      // which way, its width, a number of its own, when it starts
layout(location = 2) in vec4 a1;      // the flowers at its ends (under 0 for the plant's own wood), wood (0) or vine (1), whether it pushes for (1) or against (-1)
layout(location = 3) in vec4 a2;      // the kinds of those flowers, how much thinner it ends
uniform sampler2D uWays;
uniform float uGrow, uLit, uOne, uSharp, uTall;
out vec2 vAcross;                     // across it, and half its width, in the canvas's own pixels
out vec4 vTone;
out float vOut;
uniform vec3 uInks[12];
vec2 way(int i) { int at = int(a0.x) * ${POINTS} + i; return texelFetch(uWays, ivec2(at % ${ACROSS}, at / ${ACROSS}), 0).xy * uView.x + uView.yz; }
void main() {
  bool wood = a1.x < 0.0;
  vec4 none = vec4(2.0, 2.0, 2.0, 1.0);
  float grown = clamp((uGrow - a0.w) / 1.1, 0.0, 1.0), lit = 0.0, mine = 1.0;
  if (grown <= 0.0) { gl_Position = none; return; }
  grown = 1.0 - pow(1.0 - grown, 2.2);
  int i = int(aAt.x), last = ${POINTS - 1};
  float t = aAt.x / float(last), taper = a2.z, wide = a0.y * (1.0 - taper * t);
  bool ends = false;
  if (uLit > 0.5) {
    vec4 ma = texelFetch(uMood, ivec2(int(a1.x), 0), 0), mb = texelFetch(uMood, ivec2(int(a1.y), 0), 0);
    lit = max(ma.z, mb.z * uOne);
    if (lit < 0.004) { gl_Position = none; return; }
    // A lit one grows out of the flower it was asked for by.
    if (ma.z >= mb.z) grown = min(grown, ma.w); else { mine = mb.w; ends = true; }
    wide = wide * 1.75 + 0.9;
  }
  // (Between two of its points it is rounded through the four about it.)
  bool half_way = fract(aAt.x) > 0.25;
  vec2 p = half_way ? (9.0 * (way(i) + way(i + 1)) - way(max(i - 1, 0)) - way(min(i + 2, last))) / 16.0 : way(i), d = half_way ? way(i + 1) - way(i) : way(min(i + 1, last)) - way(max(i - 1, 0));
  d /= max(length(d), 1e-4);
  vec2 n = vec2(-d.y, d.x);
  // (The wood is laid in lengths, each a hair over the next, so no paper shows between them.)
  if (wood) p += d * (i == last ? 0.35 : aAt.x < 0.25 ? -0.35 : 0.0);
  wide *= smoothstep(0.0, 0.09, grown - t + (grown >= 1.0 ? 0.09 : 0.0));
  if (ends) wide *= smoothstep(0.0, 0.09, t - (1.0 - mine) + (mine >= 1.0 ? 0.09 : 0.0));
  float half_ = wide * pow(uView.x, 0.8) * uSharp * 0.5, pad = half_ + 1.0;
  gl_Position = onto(p + n * aAt.y * pad / uSharp);
  vAcross = vec2(aAt.y * pad, half_);
  vec3 bark = mix(mix(vec3(0.500, 0.415, 0.340), vec3(0.480, 0.560, 0.410), a1.z), mix(vec3(0.640, 0.575, 0.530), vec3(0.560, 0.640, 0.505), a1.z), uNight);
  if (a1.w < 0.0) bark = mix(vec3(0.60, 0.585, 0.56), vec3(0.45, 0.46, 0.50), uNight);
  bark *= 0.86 + 0.30 * fract(a0.z * 3.77);
  int night = uNight > 0.5 ? 6 : 0;
  // It takes the colour of the flower at each of its ends.
  vec2 mid = way(${POINTS >> 1});
  float far = (length(mid - way(0)) + length(way(last) - mid)) / uView.x;
  if (!wood && a1.w > 0.0) {
    float near_ = uTall > 0.5 ? min(0.5, 230.0 / far) : 0.52, by_ = uTall > 0.5 ? min(0.5, 150.0 / far) : 0.34;
    bark = mix(uInks[int(a2.x) + night], bark, smoothstep(near_ * 0.1, near_, t));
    bark = mix(uInks[int(a2.y) + night], bark, smoothstep(1.0, 1.0 - by_, t));
  }
  float much = clamp((a0.y - 0.3) / 2.6, 0.0, 1.0), shown = wood ? 1.0 : mix(0.055, 0.90, pow(much, 0.80)) * (a1.w < 0.0 ? 0.55 : 1.0);
  if (uLit > 0.5) shown = mix(0.62, 1.0, much) * lit;
  vTone = vec4(bark, shown * smoothstep(0.0, 0.05, grown));
  vOut = 0.0;
  if (a1.w < 0.0 && uLit > 0.5) vOut = 100.0 + 0.16 / max(1.0, a0.y * 0.45) * t * far * uView.x;
}`;
const VINE_FRAGMENT = `#version 300 es
precision highp float;
in vec2 vAcross;
in vec4 vTone;
in float vOut;
out vec4 color;
void main() {
  float half_ = max(vAcross.y, 0.0), a = clamp(half_ + 0.5 - abs(vAcross.x), 0.0, 1.0) * min(1.0, half_ * 2.0) * vTone.a;
  if (vOut > 0.0) a *= smoothstep(0.30, 0.40, abs(fract(vOut) - 0.5) + 0.16);
  if (a < 0.003) discard;
  // Lit from above, as wood is: a pale side and a dark one, where it is wide enough to have sides.
  float side = clamp(vAcross.x / max(half_, 0.5), -1.0, 1.0), round_ = smoothstep(0.9, 2.6, half_);
  vec3 tone = vTone.rgb * mix(1.0, 1.10 - 0.42 * side * side + 0.10 * side, round_);
  color = vec4(tone * a, a);
}`;

const ALL_VERTEX = `#version 300 es
layout(location = 0) in vec2 aCorner;
out vec2 vAt;
void main() { vAt = aCorner * 0.5 + 0.5; gl_Position = vec4(aCorner, 0.0, 1.0); }`;
const LAID_VERTEX = `#version 300 es
layout(location = 0) in vec2 aCorner;
uniform vec4 uPlace;                  // where the picture's left and top, right and foot come, 0 to 1 of the window
out vec2 vAt;
void main() { vec2 q = aCorner * 0.5 + 0.5; vAt = vec2(q.x, 1.0 - q.y); vec2 p = mix(uPlace.xy, uPlace.zw, q); gl_Position = vec4(p.x * 2.0 - 1.0, 1.0 - p.y * 2.0, 0.0, 1.0); }`;
const LAID_FRAGMENT = `#version 300 es
precision highp float;
in vec2 vAt;
uniform sampler2D uPicture;
uniform float uShown;
out vec4 color;
void main() { color = texture(uPicture, vAt) * uShown; }`;
/** The round the garland stands on. A painter gives a moon no paint: the sky round it is washed, and it is the paper. By
 * night it is the moon behind the tree, come forward. */
const ROUND_FRAGMENT = `#version 300 es
precision highp float;
in vec2 vAt;
uniform vec2 uSize;
uniform vec4 uRound;
uniform float uNight, uShown, uLight;
out vec4 color;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
float cloud(vec2 p) { return noise(p) * 0.5 + noise(p * 2.1 + 7.0) * 0.28 + noise(p * 4.3 + 3.0) * 0.15 + noise(p * 9.0) * 0.07; }
void main() {
  vec2 p = vec2(vAt.x, 1.0 - vAt.y) * uSize, q = (p - uRound.xy) / uRound.zw;
  float soft = cloud(p / 150.0), d = length(q) + (soft - 0.5) * 0.05, px = 1.6 / min(uRound.z, uRound.w);
  float inside = 1.0 - smoothstep(1.0 - px, 1.0 + px * 2.0, d), away = max(0.0, d - 1.0);
  vec4 day = vec4(vec3(0.640, 0.585, 0.500), (1.0 - inside) * 0.20 * exp(-away * 3.4) * (0.45 + 1.1 * soft));
  vec4 lit = vec4(1.0, 0.996, 0.980, inside * 0.55);
  day = lit.a > day.a ? lit : day;
  vec4 moon = vec4(mix(vec3(0.222, 0.250, 0.345), vec3(0.93, 0.90, 0.82), uLight), inside * (0.80 + 0.20 * soft));
  vec4 glow = vec4(vec3(0.46, 0.50, 0.62), (1.0 - inside) * 0.20 * exp(-away * 5.0) * (0.6 + 0.8 * soft));
  vec4 night = moon.a > glow.a ? moon : glow, one = mix(day, night, uNight);
  one.a *= uShown;
  // (A wash this soft is drawn in steps wide enough to be seen as rings. A grain finer than a step hides them.)
  float grain = step(0.0015, one.a) / 255.0;
  color = vec4(one.rgb * one.a + (hash(gl_FragCoord.xy) - 0.5) * grain, one.a + (hash(gl_FragCoord.yx + 17.0) - 0.5) * grain);
}`;

type Program = { program: WebGLProgram; at: (name: string) => WebGLUniformLocation | null };
const channels = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255);
const INKS = new Float32Array([0, 1].flatMap((night) => KINDS.flatMap(({ pigment, ink }) => channels(night ? ink[1] : pigment[0]))));
const FLOWER = 13, VINE = 12, DRIFT = 12;

/** A flower where the tree has it, in px of the window. */
export type Stands = Map<number, readonly [x: number, y: number, r: number, turn: number]>;
export interface Sight {
  /** The clocks of the flowers' flight and of the vines' growth (0 to OPEN each), and the breeze's own. */
  fly: number;
  grow: number;
  time: number;
  night: number;
  view: { k: number; x: number; y: number };
  /** How each flower is: how much of it shows, how far it is lifted, whether its vines are lit and how far those have grown. */
  mood: Float32Array;
  /** How much of the vines and the leaves shows. */
  dim: number;
  leaves: number;
  /** One flower's vines are lit, both ways (1), or all that go out of many (0). */
  one: 0 | 1;
  /** The round it stands on, in the window: where it is, how bright, and how much of it shows. */
  round: readonly [x: number, y: number, a: number, b: number];
  light: number;
  shown: number;
  /** It is being brought nearer or further: the vines' picture is stretched meanwhile, and drawn again every so often. */
  rough: boolean;
}
/** What is kept of one way of laying it out, once it has been drawn: its vines' ways, and the row of numbers of each. */
interface Laid { form: Form; ways: WebGLTexture; rows: Float32Array; wood: Float32Array; leaves: Float32Array }

export class Garland {
  private gl: WebGL2RenderingContext;
  private made: Record<"flower" | "vine" | "round" | "laid", Program>;
  private width = 0;
  private height = 0;
  private sharp = 1;
  private flowers: Shape;
  private leaves: Shape;
  private petals: Shape;
  private vines: Shape;
  private lit: Shape;
  private wood: Shape;
  private corner: WebGLVertexArrayObject;
  private mood: WebGLTexture;
  private pictures: WebGLTexture;
  private glyphs: WebGLTexture;
  private known = new Map<Form, Laid>();
  private making = new Map<Form, Promise<void>>();
  private laid: Laid | null = null;
  /** The vines as they were last drawn: taller than the window, so that it can be scrolled without drawing them again. */
  private kept: { onto: WebGLFramebuffer; picture: WebGLTexture; over: number; k: number; x: number; y: number; as: string; when: number };
  private skip = 0;
  private drift = Array.from({ length: DRIFT }, (_, i) => ({ from: Math.random(), pace: 0.045 + Math.random() * 0.03, wide: 5 + Math.random() * 5, own: Math.random(), cell: 99 + (i % 4) }));

  constructor(readonly canvas: HTMLCanvasElement, private letters: Glyphs, private whole: Whole) {
    const gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false });
    if (!gl) throw new Error("No WebGL 2");
    this.gl = gl;
    const make = (vertex: string, fragment: string): Program => {
      const program = gl.createProgram(), known = new Map<string, WebGLUniformLocation | null>();
      for (const [kind, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) { const shader = gl.createShader(kind)!; gl.shaderSource(shader, source); gl.compileShader(shader); gl.attachShader(program, shader); }
      gl.linkProgram(program);
      if (import.meta.env.DEV && !gl.getProgramParameter(program, gl.LINK_STATUS)) console.error(gl.getProgramInfoLog(program), gl.getAttachedShaders(program)!.map((shader) => gl.getShaderInfoLog(shader)));
      return { program, at: (name) => { if (!known.has(name)) known.set(name, gl.getUniformLocation(program, name)); return known.get(name)!; } };
    };
    this.made = { flower: make(FLOWER_VERTEX, FLOWER_FRAGMENT), vine: make(VINE_VERTEX, VINE_FRAGMENT), round: make(ALL_VERTEX, ROUND_FRAGMENT), laid: make(LAID_VERTEX, LAID_FRAGMENT) };
    const square = [-1, -1, 1, -1, -1, 1, 1, 1], strip = STEPS.flatMap((i) => [i, -1, i, 1]);
    this.flowers = new Shape(gl, square, FLOWER); this.leaves = new Shape(gl, square, FLOWER); this.petals = new Shape(gl, square, FLOWER);
    this.vines = new Shape(gl, strip, VINE); this.lit = new Shape(gl, strip, VINE); this.wood = new Shape(gl, strip, VINE);
    this.corner = new Shape(gl, square, 0).shape;
    this.mood = this.texture(gl.NEAREST);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, whole.blooms.length, 1, 0, gl.RGBA, gl.FLOAT, null);
    this.glyphs = this.texture(gl.LINEAR);
    this.fill(this.glyphs, letters.canvas);
    this.pictures = this.texture(gl.LINEAR);
    this.kept = { onto: gl.createFramebuffer()!, picture: this.texture(gl.LINEAR), over: 0, k: 1, x: 0, y: 0, as: "", when: 0 };
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }
  private texture(filter: number) {
    const { gl } = this, made = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, made);
    for (const [name, value] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, name, value);
    return made;
  }
  private fill(texture: WebGLTexture, from: HTMLCanvasElement) {
    const { gl } = this;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, from);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  }
  /** The flowers' pictures (PICTURES), and the painted sheet its leaves and loose petals are cut from. */
  paint(pictures: HTMLCanvasElement, sheet: HTMLCanvasElement) {
    const ctx = pictures.getContext("2d")!, { cell, across } = PICTURES;
    [...Array.from({ length: SPRITES.leaf.count }, (_, k) => SPRITES.leaf.first + k), ...Array.from({ length: SPRITES.petal.count }, (_, k) => SPRITES.petal.first + k)].forEach((from, i) => {
      const to = 96 + i;
      ctx.drawImage(sheet, (from % COLUMNS) * CELL, Math.floor(from / COLUMNS) * CELL, CELL, CELL, (to % across) * cell + cell * 0.08, Math.floor(to / across) * cell + cell * 0.08, cell * 0.84, cell * 0.84);
    });
    this.fill(this.pictures, pictures);
  }

  resize(width: number, height: number) {
    const sharp = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(8e6 / (width * height))), { gl, kept } = this;
    if (width === this.width && height === this.height && sharp === this.sharp) return;
    [this.width, this.height, this.sharp] = [width, height, sharp];
    this.canvas.width = Math.round(width * sharp);
    this.canvas.height = Math.round(height * sharp);
    kept.over = Math.round(height * 0.4);
    gl.bindTexture(gl.TEXTURE_2D, kept.picture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, this.canvas.width, Math.round((height + 2 * kept.over) * sharp), 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, kept.onto);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, kept.picture, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    kept.as = "";
  }

  /** Its programs are made. (They are made beside the page where the browser can, and it is asked now and then.) */
  async ready() {
    const { gl } = this, beside = gl.getExtension("KHR_parallel_shader_compile");
    for (const { program } of Object.values(this.made)) while (beside && !gl.isContextLost() && !gl.getProgramParameter(program, beside.COMPLETION_STATUS_KHR)) await breath();
  }
  /** Work out every vine's way in a form, a little to each frame, before it is laid. */
  prepare(form: Form): Promise<void> {
    const had = this.making.get(form);
    if (had) return had;
    const made = this.make(form);
    this.making.set(form, made);
    return made;
  }
  private async make(form: Form) {
    const { gl } = this, { blooms, vines } = this.whole, { wood: pieces, leaves } = form, many = vines.length + pieces.length, tall = Math.ceil((many * POINTS) / ACROSS), ways = new Float32Array(ACROSS * tall * 2), size = form.ring ? Math.max(0.62, Math.min(...form.ring.half) / 330) : form.size[0] < 700 ? 0.72 : 1;
    for (let v = 0; v < vines.length;) {
      const from = performance.now();
      do { form.ways(ways, v, Math.min(vines.length, v + 240)); v += 240; } while (v < vines.length && performance.now() - from < 5);
      await breath();
    }
    pieces.forEach(({ way }, i) => ways.set(way, (vines.length + i) * POINTS * 2));
    const texture = this.texture(gl.NEAREST);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG32F, ACROSS, tall, 0, gl.RG, gl.FLOAT, null);
    for (let y = 0, some = Math.ceil(tall / 6); y < tall; y += some) { const many = Math.min(some, tall - y); gl.bindTexture(gl.TEXTURE_2D, texture); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, y, ACROSS, many, gl.RG, gl.FLOAT, ways, y * ACROSS * 2); await breath(); }
    const rows = new Float32Array(vines.length * VINE), wood = new Float32Array(pieces.length * VINE), green = new Float32Array((leaves.length / 6) * FLOWER);
    vines.forEach(({ a, b, value }, i) => rows.set([i, (0.3 + 7 * Math.abs(value) ** 0.92) * size, (i * 0.754877) % 1, 0, a, b, blooms[a].view === "mlp" ? 0 : 1, value < 0 ? -1 : 1, blooms[a].kind, blooms[b].kind, 0.42, 0], i * VINE));
    pieces.forEach(({ wide, green, taper }, i) => wood.set([vines.length + i, wide, (i * 0.23) % 1, 0, -1, -1, green, 1, 0, 0, taper, 0], i * VINE));
    for (let i = 0; i < leaves.length / 6; i += 1) { const [x, y, r, turn, kind] = leaves.subarray(i * 6, i * 6 + 6); green.set([x, y, r, turn, x, y, r, turn, 96 + kind, -1, 0, (i * 0.618) % 1, -1], i * FLOWER); }
    this.known.set(form, { form, ways: texture, rows, wood, leaves: green });
  }
  /** Let go of the forms that were for another size of window. */
  forget() { for (const [form, laid] of this.known) if (laid !== this.laid) { this.gl.deleteTexture(laid.ways); this.known.delete(form); this.making.delete(form); } }

  /** Lay it out so, once it is prepared. What stands in sight (from `top`, `high` px of it) grows in order, and all beyond it is grown by the end. */
  lay(form: Form, top = 0, high = form.size[1]) {
    const laid = (this.laid = this.known.get(form)!), { rows, wood, leaves } = laid, { vines } = this.whole, upTo = (y: number) => Math.min(1, Math.max(0, (y - top) / high));
    // (Round a garland a vine waits on when in the model's run it is; down the long circuit, on how far down it starts.)
    vines.forEach(({ a, step }, i) => { rows[i * VINE + 3] = (form.ring ? STARTS[step] : 1.3 + 1.75 * upTo(form.places[a * 4 + 1])) + ((i * 0.56984) % 1) * 0.35; });
    form.wood.forEach(({ order }, i) => { wood[i * VINE + 3] = 0.9 + order * 0.9; });
    for (let i = 0; i < leaves.length / FLOWER; i += 1) leaves[i * FLOWER + 10] = form.ring ? form.leaves[i * 6 + 5] : upTo(form.leaves[i * 6 + 1]);
    this.vines.fill(rows);
    this.wood.fill(wood);
    this.leaves.fill(leaves);
    // (A small screen has no room for the faintest: they are drawn when a flower they end at is chosen.)
    this.skip = this.width < 700 ? Math.floor(vines.length * 0.45) : 0;
    this.kept.as = "";
  }
  /** Where each flower comes from, in the window; those that have no place there come out of one that does. */
  leave(stands: Stands, high: number, top = 0) {
    const { whole: { blooms }, letters } = this, { places, order, ring } = this.laid!.form, rows = new Float32Array(blooms.length * FLOWER), some = [...stands.values()];
    const spare = some.length ? some : [[this.width / 2, this.height / 2, 14, 0] as const];
    blooms.forEach((one, i) => {
      const own = (i * 0.618034) % 1, on = stands.get(i), [x, y, r, turn] = on ?? spare[Math.floor(((i * 0.7548777) % 1) * spare.length)], down = (places[i * 4 + 1] - top) / high, wait = ring ? order[i] : down < 0 || down > 1 ? own : down;
      rows.set([x, y, on ? r : -r * 0.8, turn, ...places.subarray(i * 4, i * 4 + 4), pictureOf(one.view as "mlp", one.kind, one.open > 0.72 ? 1 : 0, 0), letters.cell.get(one.token) ?? -1, Math.min(1, wait * 0.72 + ((i * 0.438) % 1) * 0.28), own, i], i * FLOWER);
    });
    this.flowers.fill(rows);
  }
  /** Which vines may be lit (by their places in the list). */
  light(which: number[]) {
    if (!this.laid) return;
    const { rows } = this.laid, some = new Float32Array(which.length * VINE);
    which.forEach((i, at) => some.set(rows.subarray(i * VINE, (i + 1) * VINE), at * VINE));
    this.lit.fill(some);
  }

  draw(sight: Sight) {
    const { gl, width, height, made, sharp, laid, kept, whole } = this;
    if (!laid || gl.isContextLost()) return;
    const { view, night, time } = sight, { ring } = laid.form;
    const use = ({ program, at }: Program, high = height, y = view.y) => {
      gl.useProgram(program);
      gl.uniform2f(at("uSize"), width, high);
      gl.uniform3f(at("uView"), view.k, view.x, y);
      gl.uniform1f(at("uTime"), time); gl.uniform1f(at("uNight"), night);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.mood); gl.uniform1i(at("uMood"), 0);
      return at;
    };
    const vine = (lit: 0 | 1, high = height, y = view.y) => {
      const at = use(made.vine, high, y);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, laid.ways); gl.uniform1i(at("uWays"), 1); gl.activeTexture(gl.TEXTURE0);
      gl.uniform1f(at("uGrow"), lit ? OPEN : sight.grow); gl.uniform1f(at("uSharp"), sharp); gl.uniform1f(at("uOne"), sight.one); gl.uniform1f(at("uLit"), lit); gl.uniform1f(at("uTall"), ring ? 0 : 1);
      gl.uniform3fv(at("uInks"), INKS);
    };
    gl.bindTexture(gl.TEXTURE_2D, this.mood);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, whole.blooms.length, 1, gl.RGBA, gl.FLOAT, sight.mood);
    gl.clearColor(0, 0, 0, 0);

    const any = sight.grow > 0.5 && sight.dim > 0.002, as = `${sight.grow.toFixed(3)} ${night.toFixed(3)}`, s = view.k / kept.k, now = performance.now();
    // Where the picture's top and foot have come to in the window.
    const top = view.y - (kept.y + kept.over) * s, foot = top + (height + 2 * kept.over) * s, covers = top <= 1 && foot >= height - 1;
    const same = s === 1 && Math.abs(view.x - kept.x) < 0.4 && covers, near = sight.rough && s > 0.8 && s < 1.25 && covers && now - kept.when < 90;
    if (any && (as !== kept.as || !(same || near))) {
      Object.assign(kept, { as, k: view.k, x: view.x, y: view.y, when: now });
      gl.bindFramebuffer(gl.FRAMEBUFFER, kept.onto);
      gl.viewport(0, 0, this.canvas.width, Math.round((height + 2 * kept.over) * sharp));
      gl.clear(gl.COLOR_BUFFER_BIT);
      vine(0, height + 2 * kept.over, view.y + kept.over);
      this.wood.draw(gl.TRIANGLE_STRIP, STEPS.length * 2);
      this.vines.draw(gl.TRIANGLE_STRIP, STEPS.length * 2, whole.vines.length - this.skip, this.skip);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }

    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (sight.shown > 0) {
      const at = use(made.round);
      gl.uniform4f(at("uRound"), ...sight.round);
      gl.uniform1f(at("uShown"), sight.shown); gl.uniform1f(at("uLight"), sight.light);
      gl.bindVertexArray(this.corner);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    if (any) {
      const { program, at } = made.laid, s = view.k / kept.k, x = view.x - kept.x * s, y = view.y - (kept.y + kept.over) * s;
      gl.useProgram(program);
      gl.bindTexture(gl.TEXTURE_2D, kept.picture);
      gl.uniform1i(at("uPicture"), 0); gl.uniform1f(at("uShown"), sight.dim);
      gl.uniform4f(at("uPlace"), x / width, y / height, x / width + s, (y + (height + 2 * kept.over) * s) / height);
      gl.bindVertexArray(this.corner);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    if (this.lit.count) { vine(1); this.lit.draw(gl.TRIANGLE_STRIP, STEPS.length * 2); }
    const at = use(made.flower);
    for (const [unit, name, texture] of [[1, "uPictures", this.pictures], [2, "uGlyphs", this.glyphs]] as const) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, texture); gl.uniform1i(at(name), unit); }
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform4f(at("uRing"), ...(ring ? [ring.middle[0] * view.k + view.x, ring.middle[1] * view.k + view.y, ring.half[0] * view.k, ring.half[1] * view.k] as const : [0, 0, 0, 0] as const));
    gl.uniform1f(at("uFly"), sight.fly);
    gl.uniform1f(at("uAll"), sight.leaves);
    gl.uniform1f(at("uLeaves"), sight.grow);
    this.leaves.draw(gl.TRIANGLE_STRIP, 4);
    gl.uniform1f(at("uAll"), 1);
    gl.uniform1f(at("uLeaves"), -1);
    this.flowers.draw(gl.TRIANGLE_STRIP, 4);
    this.blow(sight, at);
    gl.bindVertexArray(null);
  }

  /** A few petals still come down past it on the wind. */
  private blow({ time, grow, view: { k, x, y } }: Sight, at: Program["at"]) {
    const { gl, width, height } = this, rows = new Float32Array(DRIFT * FLOWER), here = Math.min(1, Math.max(0, (grow - 2) / 1.4));
    if (!here) return;
    this.drift.forEach(({ from, pace, wide, own, cell }, i) => {
      const run = from + time * pace, t = run % 1, lap = Math.floor(run), a = (own * 7.3 + lap * 0.618) % 1, px = width * (-0.12 + 1.05 * a + 0.34 * t) + Math.sin(time * (0.7 + own * 0.5) + own * 9) * 26, py = height * (-0.08 + 1.2 * t) + Math.sin(time * 0.9 + own * 5) * 12;
      const r = (wide / k) * here * (0.72 + 0.28 * Math.sin(time * (1.1 + own) + own * 4));
      rows.set([0, 0, 1, 0, (px - x) / k, (py - y) / k, r, time * (own < 0.5 ? -0.5 : 0.6) + own * 6 + Math.sin(time + own * 8) * 0.7, cell, -1, -9, own, -1], i * FLOWER);
    });
    this.petals.fill(rows);
    gl.uniform1f(at("uFly"), OPEN);
    this.petals.draw(gl.TRIANGLE_STRIP, 4);
  }

  destroy() { this.gl.getExtension("WEBGL_lose_context")?.loseContext(); }
}

/** A mesh drawn many times, with `stride` numbers to each. */
class Shape {
  readonly shape: WebGLVertexArrayObject;
  private rows: WebGLBuffer | null = null;
  count = 0;
  constructor(private gl: WebGL2RenderingContext, corners: number[], private stride: number) {
    this.shape = gl.createVertexArray()!;
    gl.bindVertexArray(this.shape);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(corners), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    if (stride) {
      this.rows = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.rows);
      for (let at = 0; at < stride / 4; at += 1) { gl.enableVertexAttribArray(at + 1); gl.vertexAttribDivisor(at + 1, 1); }
      this.from(0);
    }
    gl.bindVertexArray(null);
  }
  private from(row: number) { const { gl, stride } = this; for (let at = 0; at < stride / 4; at += 1) gl.vertexAttribPointer(at + 1, Math.min(4, stride - at * 4), gl.FLOAT, false, stride * 4, (row * stride + at * 4) * 4); }
  fill(rows: Float32Array) { const { gl } = this; gl.bindBuffer(gl.ARRAY_BUFFER, this.rows); gl.bufferData(gl.ARRAY_BUFFER, rows, gl.DYNAMIC_DRAW); this.count = rows.length / this.stride; }
  draw(mode: number, points: number, many = this.count, first = 0) {
    const { gl } = this;
    gl.bindVertexArray(this.shape);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.rows);
    this.from(first);
    gl.drawArraysInstanced(mode, 0, points, many);
  }
}
