// The sprites Daughter's tree is drawn from, painted once into one sheet: petals, stamens, leaves, and a soft petal for
// those that pass close to the reader. The colours are the poetry sampler's flower's, and so is its shape (five notched
// petals, red at the heart, pale at the rim); the pigment's drift, the veins and the darker rim where a wash dries are ours.
import { seeded } from "./tree";

export const CELL = 256;
export const COLUMNS = 4;
export const ROWS = 3;
/** Where each kind of sprite starts on the sheet, and how many there are of it. */
export const SPRITES = { petal: { first: 0, count: 4 }, soft: { first: 4, count: 1 }, stamens: { first: 5, count: 3 }, leaf: { first: 8, count: 3 }, anthers: { first: 11, count: 1 } };

type Context = CanvasRenderingContext2D;
const TAU = Math.PI * 2;

/** A petal's outline, its foot at (0, 0) and its notched tip at (0, -1), a little narrower than it is long. The notch is
 * a nick to one side of the middle: any deeper and a petal on its own reads as a heart. */
function outline(ctx: Context, random: () => number) {
  const j = (v: number, by = 0.03) => v + (random() - 0.5) * by;
  const deep = j(0.925, 0.03), nick = (random() - 0.5) * 0.14, left = j(0.43, 0.05), right = j(0.43, 0.05);
  ctx.beginPath();
  ctx.moveTo(-0.03, 0);
  ctx.bezierCurveTo(j(-0.1), -0.1, -left - 0.01, j(-0.3), -left, j(-0.58));
  ctx.bezierCurveTo(-left + 0.005, j(-0.8), j(-0.3), j(-0.955), nick - 0.1, -0.985);
  ctx.bezierCurveTo(nick - 0.05, -0.99, nick - 0.03, -deep - 0.03, nick, -deep);
  ctx.bezierCurveTo(nick + 0.03, -deep - 0.035, nick + 0.05, -0.995, nick + 0.11, -0.99);
  ctx.bezierCurveTo(j(0.32), j(-0.95), right + 0.005, j(-0.8), right, j(-0.56));
  ctx.bezierCurveTo(right, j(-0.29), j(0.1), -0.1, 0.03, 0);
  ctx.closePath();
}

function petal(ctx: Context, random: () => number) {
  ctx.save();
  outline(ctx, random);
  ctx.clip();
  const wash = ctx.createRadialGradient(0, 0, 0.02, 0, 0, 1.02);
  wash.addColorStop(0, "#a93a2b");
  wash.addColorStop(0.17, "#c14c3c");
  wash.addColorStop(0.5, "#db7563");
  wash.addColorStop(0.78, "#e99e8b");
  wash.addColorStop(1, "#f3c6b6");
  ctx.fillStyle = wash;
  ctx.fillRect(-1, -1.1, 2, 1.2);
  // The pigment settles unevenly: a few pools, darker and paler.
  for (let k = 0; k < 14; k += 1) {
    const x = (random() - 0.5) * 0.9, y = -random(), r = 0.14 + random() * 0.26, pale = random() < 0.55;
    const pool = ctx.createRadialGradient(x, y, 0, x, y, r);
    const tone = pale ? "255,232,222" : "196,74,60";
    pool.addColorStop(0, `rgba(${tone},${pale ? 0.2 : 0.11})`);
    pool.addColorStop(1, `rgba(${tone},0)`);
    ctx.fillStyle = pool;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // Veins, fanning from the foot and fading before the rim.
  ctx.lineCap = "round";
  for (let k = -4; k <= 4; k += 1) {
    const lean = (k / 4) * 0.4 + (random() - 0.5) * 0.03, long = 0.86 - Math.abs(k) * 0.045 - random() * 0.08;
    const ink = ctx.createLinearGradient(0, 0, lean, -long);
    ink.addColorStop(0, "rgba(140,46,34,0.5)");
    ink.addColorStop(0.55, "rgba(158,69,50,0.2)");
    ink.addColorStop(1, "rgba(158,69,50,0)");
    ctx.strokeStyle = ink;
    ctx.lineWidth = 0.011;
    ctx.beginPath();
    ctx.moveTo(k * 0.006, -0.02);
    ctx.bezierCurveTo(lean * 0.3, -long * 0.3, lean * 1.02, -long * 0.62, lean * 0.98, -long);
    ctx.stroke();
  }
  ctx.restore();
}

/** The rim where a wash dries: pigment gathers in a thin darker line just inside the edge. */
function rim(ctx: Context, random: () => number, tone: string) {
  ctx.save();
  outline(ctx, random);
  ctx.clip();
  for (const [wide, alpha] of [[0.12, 0.05], [0.07, 0.08], [0.035, 0.14], [0.016, 0.22]]) {
    outline(ctx, random);
    ctx.strokeStyle = `rgba(${tone},${alpha})`;
    ctx.lineWidth = wide;
    ctx.stroke();
  }
  ctx.restore();
}

function stamens(ctx: Context, random: () => number) {
  // The heart of the flower, dark where the petals meet.
  const heart = ctx.createRadialGradient(0, 0, 0, 0, 0, 0.3);
  heart.addColorStop(0, "rgba(140,42,30,0.85)");
  heart.addColorStop(0.45, "rgba(164,59,44,0.4)");
  heart.addColorStop(1, "rgba(164,59,44,0)");
  ctx.fillStyle = heart;
  ctx.fillRect(-0.3, -0.3, 0.6, 0.6);
  const count = 11, spin = random() * TAU;
  ctx.lineCap = "round";
  for (let k = 0; k < count; k += 1) {
    const at = spin + (k / count) * TAU + (random() - 0.5) * 0.35, long = 0.36 + random() * 0.24, bend = at + (random() - 0.5) * 0.5;
    const x = Math.cos(at) * long, y = Math.sin(at) * long;
    ctx.strokeStyle = "rgba(255,238,226,0.85)";
    ctx.lineWidth = 0.022;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(Math.cos(bend) * long * 0.55, Math.sin(bend) * long * 0.55, x, y);
    ctx.stroke();
    ctx.fillStyle = "#86522c";
    ctx.beginPath();
    ctx.ellipse(x, y, 0.052 + random() * 0.012, 0.04, at + 1.2, 0, TAU);
    ctx.fill();
    ctx.fillStyle = "rgba(226,170,96,0.9)";
    ctx.beginPath();
    ctx.arc(x - 0.012, y - 0.014, 0.02, 0, TAU);
    ctx.fill();
  }
  ctx.fillStyle = "#7d3324";
  ctx.beginPath();
  ctx.arc(0, 0, 0.055, 0, TAU);
  ctx.fill();
}

/** A small flower's anthers: a ring of them, clear of the character at its heart. */
function anthers(ctx: Context, random: () => number) {
  const count = 10;
  for (let k = 0; k < count; k += 1) {
    const at = (k / count) * TAU + (random() - 0.5) * 0.3, out = 0.545 + random() * 0.07, x = Math.cos(at) * out, y = Math.sin(at) * out;
    ctx.fillStyle = "#86522c";
    ctx.beginPath();
    ctx.ellipse(x, y, 0.046, 0.034, at + 1.2, 0, TAU);
    ctx.fill();
    ctx.fillStyle = "rgba(232,182,108,0.95)";
    ctx.beginPath();
    ctx.arc(x - 0.010, y - 0.012, 0.021, 0, TAU);
    ctx.fill();
  }
}

function leaf(ctx: Context, random: () => number) {
  const wide = 0.2 + random() * 0.05, sway = (random() - 0.5) * 0.12;
  const shape = () => {
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(-wide * 1.15, -0.2, -wide * 1.1 + sway, -0.66, sway, -0.98);
    ctx.bezierCurveTo(wide * 1.05 + sway, -0.7, wide * 1.25, -0.24, 0, 0);
    ctx.closePath();
  };
  ctx.save();
  shape();
  ctx.clip();
  const wash = ctx.createLinearGradient(0, 0, sway, -1);
  wash.addColorStop(0, "#7d6a4e");
  wash.addColorStop(0.3, "#72785a");
  wash.addColorStop(1, "#949b78");
  ctx.fillStyle = wash;
  ctx.fillRect(-1, -1, 2, 1);
  for (let k = 0; k < 7; k += 1) {
    const x = (random() - 0.5) * 0.4, y = -random(), r = 0.1 + random() * 0.2, pool = ctx.createRadialGradient(x, y, 0, x, y, r), pale = random() < 0.5;
    pool.addColorStop(0, pale ? "rgba(196,200,164,0.3)" : "rgba(74,80,54,0.22)");
    pool.addColorStop(1, "rgba(120,126,96,0)");
    ctx.fillStyle = pool;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  ctx.strokeStyle = "rgba(66,68,46,0.5)";
  ctx.lineWidth = 0.014;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(sway * 0.2, -0.5, sway, -0.95);
  ctx.stroke();
  ctx.lineWidth = 0.007;
  for (let k = 1; k <= 5; k += 1) for (const side of [-1, 1]) {
    const y = -k * 0.15;
    ctx.beginPath();
    ctx.moveTo(sway * 0.2 * (k / 6), y);
    ctx.quadraticCurveTo(side * wide * 0.5, y - 0.07, side * wide * 0.86, y - 0.16);
    ctx.stroke();
  }
  shape();
  ctx.strokeStyle = "rgba(66,68,46,0.35)";
  ctx.lineWidth = 0.03;
  ctx.stroke();
  ctx.restore();
}

/** Paint the sheet. */
export function paint(): HTMLCanvasElement {
  const sheet = document.createElement("canvas");
  sheet.width = COLUMNS * CELL;
  sheet.height = ROWS * CELL;
  const ctx = sheet.getContext("2d", { willReadFrequently: true })!;
  const inside = (cell: number, foot: [number, number], scale: number, draw: () => void) => {
    ctx.save();
    ctx.translate((cell % COLUMNS + foot[0]) * CELL, (Math.floor(cell / COLUMNS) + foot[1]) * CELL);
    ctx.scale(scale * CELL, scale * CELL);
    draw();
    ctx.restore();
  };
  // Petals and leaves stand on the cell's lower edge and fill 7/8 of it, so no neighbour bleeds in as they shrink.
  for (let k = 0; k < SPRITES.petal.count; k += 1) inside(SPRITES.petal.first + k, [0.5, 0.9375], 0.875, () => {
    petal(ctx, seeded(40 + k));
    rim(ctx, seeded(40 + k), "168,66,50");
  });
  for (let k = 0; k < SPRITES.stamens.count; k += 1) inside(SPRITES.stamens.first + k, [0.5, 0.5], 0.7, () => stamens(ctx, seeded(80 + k)));
  inside(SPRITES.anthers.first, [0.5, 0.5], 0.7, () => anthers(ctx, seeded(86)));
  for (let k = 0; k < SPRITES.leaf.count; k += 1) inside(SPRITES.leaf.first + k, [0.5, 0.9375], 0.875, () => leaf(ctx, seeded(90 + k)));

  // Paper grain: the pigment takes to the tooth of the paper.
  const image = ctx.getImageData(0, 0, sheet.width, sheet.height), data = image.data, random = seeded(3);
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    const grain = 1 + (random() - 0.5) * 0.055;
    data[i] = Math.min(255, data[i] * grain);
    data[i + 1] = Math.min(255, data[i + 1] * grain);
    data[i + 2] = Math.min(255, data[i + 2] * grain);
  }
  ctx.putImageData(image, 0, 0);

  // A petal out of focus: shrunk to a few pixels and grown back a step at a time, which blurs it evenly (canvas blur
  // isn't in Safari).
  let small = document.createElement("canvas");
  small.width = small.height = 14;
  small.getContext("2d")!.drawImage(sheet, 0, 0, CELL, CELL, 2.5, 2.5, 9, 9);
  for (let size = 28; size <= CELL; size *= 2) {
    const next = document.createElement("canvas");
    next.width = next.height = size;
    const grown = next.getContext("2d")!;
    grown.imageSmoothingQuality = "high";
    grown.drawImage(small, 0, 0, size, size);
    small = next;
  }
  ctx.imageSmoothingQuality = "high";
  inside(SPRITES.soft.first, [0.5, 0.5], 1, () => ctx.drawImage(small, -0.5, -0.5, 1, 1));
  return sheet;
}

/** How a mark that isn't a character is written. */
const MARKS: Record<string, string> = { "⏎": "↵", " ": "␣", "~": "～" };
export const written = (token: string) => MARKS[token] ?? token;

/** The faces a canvas writes her Chinese in, which can't read daughter.css's `--chinese`. */
export const SONG = '"Songti SC", "Songti TC", "Noto Serif CJK TC", "Noto Serif TC", "Source Han Serif TC", "Daughter Song", PMingLiU, serif';
/** A device that has no Song face of its own is sent one (daughter.css). A canvas writes with whatever is there, so this is
 * waited for before the first character. */
export const lettered = () => document.fonts.load('900 20px "Daughter Song"', "月").catch(() => []);

export interface Glyphs { canvas: HTMLCanvasElement; cell: Map<string, number> }
/** Write the characters the tree's flowers carry on one sheet, each in the middle of its cell. */
export function write(tokens: Iterable<string>, across: number): Glyphs {
  const list = [...new Set(tokens)], size = 96, canvas = document.createElement("canvas"), cell = new Map(list.map((token, at) => [token, at]));
  canvas.width = canvas.height = size * across;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#000";
  list.forEach((token, at) => {
    const letter = written(token), chinese = /[\u3400-\u9fff]/.test(letter);
    ctx.font = `${chinese ? 900 : 700} ${Math.round(size * (chinese ? 0.8 : 0.98))}px ${SONG}`;
    // (A comma or a stop is drawn in a corner of its square; here it stands in the middle.)
    const { actualBoundingBoxLeft: left, actualBoundingBoxRight: right, actualBoundingBoxAscent: up, actualBoundingBoxDescent: down } = ctx.measureText(letter);
    ctx.fillText(letter, (at % across + 0.5) * size - (right - left) / 2, (Math.floor(at / across) + 0.5) * size + (up - down) / 2);
  });
  return { canvas, cell };
}
