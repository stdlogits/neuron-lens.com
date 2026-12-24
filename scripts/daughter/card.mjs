// Draws the picture that links to Daughter's page are shown with (public/card-daughter.webp), by day: a river of petals on
// its paper, where the site's own card has its river of neurons. The page's own renderer draws every petal, so run the
// site first:
//
//   npm run dev -- --port 5182
//   node scripts/daughter/card.mjs http://localhost:5182 [out.webp]
//
// The same card comes back each time: nothing in it is left to chance but by a fixed seed.
import { writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";

const [site = "http://localhost:5173", out = new URL("../../public/card-daughter.webp", import.meta.url).pathname] = process.argv.slice(2);
const WIDTH = 1200, HEIGHT = 630, SHARP = 2;
const browser = await chromium.launch({ args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: SHARP, colorScheme: "light", reducedMotion: "reduce" });
page.on("pageerror", (error) => { console.error(error); process.exitCode = 1; });
await page.goto(`${site}/daughter`);
await page.waitForSelector(".daughter .mark");
await page.evaluate(() => document.fonts.ready);

const url = await page.evaluate(async ([W, H, SHARP]) => {
  const { grow, growing, seeded } = await import("/src/daughter/tree.ts"), { Stage, PAPER } = await import("/src/daughter/stage.ts"), { paint, write } = await import("/src/daughter/paint.ts");
  const { beds } = await import("/src/daughter/beds.svelte.ts"), { glossed } = await import("/src/daughter/neurons.ts"), { GLYPHS } = await import("/src/daughter/shaders.ts");
  const chance = seeded(31), mix = (a, b, t) => a + (b - a) * t;
  Math.random = chance;

  // (The stage wants a tree before it draws anything. It is kept out of the picture.)
  const bed = beds.have.mlp, tree = await grow(1000, growing(bed, W, H, { left: 96, top: 0, right: 640, bottom: H * 0.6 }, { left: W, top: 0, right: W, bottom: 0 }));
  const stage = new Stage(paint(), write(glossed, GLYPHS));
  while (!stage.ready()) await new Promise((done) => setTimeout(done, 20));
  stage.resize(W, H);
  stage.plant(tree, bed);
  stage.mood(new Float32Array(512).fill(1), new Float32Array(512), new Float32Array(1024));
  // (The petals have to have come from somewhere; the passage is over here, so from where doesn't show.)
  stage.cast([{ x: 0, y: 0, size: 1, tone: [0, 0, 0] }], [0, 0], W, 0);

  const card = Object.assign(document.createElement("canvas"), { width: W * SHARP, height: H * SHARP }), ctx = card.getContext("2d");
  ctx.fillStyle = PAPER[0];
  ctx.fillRect(0, 0, card.width, card.height);
  const lay = (alpha = 1, blur = 0) => { ctx.save(); ctx.globalAlpha = alpha; ctx.filter = blur ? `blur(${blur * SHARP}px)` : "none"; ctx.drawImage(stage.canvas, 0, 0); ctx.restore(); };

  // The river of the site's card: its middle, and how far it goes to each side, at places along it (read off the card).
  const RIVER = [[-60, 610, 62], [0, 556, 66], [125, 494, 60], [300, 436, 56], [500, 394, 58], [650, 352, 66], [800, 336, 72], [925, 320, 74], [1025, 286, 66], [1125, 226, 60], [1200, 160, 58], [1260, 96, 58]];
  const at = (x) => { const i = Math.max(1, RIVER.findIndex(([to]) => to >= x)), [x0, y0, w0] = RIVER[i - 1], [x1, y1, w1] = RIVER[i], t = (x - x0) / (x1 - x0); return [mix(y0, y1, t), mix(w0, w1, t), Math.atan2(y1 - y0, x1 - x0)]; };
  const smooth = (x) => { let sum = [0, 0, 0]; for (let k = -4; k <= 4; k += 1) at(Math.max(-59, Math.min(1259, x + k * 16))).forEach((v, i) => { sum[i] += v / 9; }); return sum; };
  const bell = () => (chance() + chance() + chance() + chance() - 2) / 2;
  // It goes from violet and blush to the page's red, as the site's goes from violet to cyan, with a few of every colour.
  const kind = (t) => { const pick = chance(); if (pick < 0.13) return 1 + Math.floor(chance() * 4); const red = mix(0.12, 0.66, t), violet = mix(0.34, 0, Math.min(1, t * 1.7)); return pick < 0.13 + 0.87 * red ? 0 : pick < 0.13 + 0.87 * (red + violet) ? 3 : 5; };
  const petals = (count, { size, spread }) => Array.from({ length: count }, () => {
    // (Fullest where the site's is, two thirds of the way along.)
    let x; do x = mix(-50, 1250, chance()); while (chance() > 0.52 + 0.48 * Math.exp(-(((x - 850) / 330) ** 2)));
    const [y, wide, turn] = smooth(x), off = bell() * wide * spread;
    return { x: x - Math.sin(turn) * off, y: y + Math.cos(turn) * off, size: mix(size[0], size[1], chance() ** 2.1), kind: kind(x / W) };
  });
  const blow = (list, alpha, blur) => {
    for (let from = 0; from < list.length; from += 48) {
      // (Shaken loose a second ago, each has turned its own way and fallen this far.)
      for (let k = 0; k < 48; k += 1) { const one = list[from + k]; if (one) stage.loose(one.x, one.y - 30, 0, 0, one.size, one.kind, 6 - 0.75 - chance() * 0.35); else stage.loose(-999, -999, 0, 0, 1, 0, 0); }
      stage.draw({ film: 0, time: 6, front: -1, grow: 0, rings: [], night: 0, stains: [], sweep: -1, calm: 0, phase: [-1, 1, 1] });
      lay(alpha, blur);
    }
  };
  blow(petals(260, { size: [4, 8], spread: 3.4 }), 0.42, 0.5);
  blow(petals(1500, { size: [4, 8], spread: 1.5 }), 0.62, 0.35);
  blow(petals(1150, { size: [7, 13], spread: 1.25 }), 1, 0);
  blow(petals(330, { size: [12, 21], spread: 1.35 }), 1, 0);
  blow(petals(40, { size: [20, 30], spread: 1.7 }), 1, 0);

  const { fontFamily, fontWeight } = getComputedStyle(document.querySelector(".daughter .mark"));
  ctx.setTransform(SHARP, 0, 0, SHARP, 0, 0);
  ctx.fillStyle = "#a43b2c";
  ctx.font = `${fontWeight} 84.5px ${fontFamily}`;
  ctx.letterSpacing = "-1.7px";
  ctx.wordSpacing = "5px";
  ctx.fillText("Neuron Lens", 96, 160);
  ctx.wordSpacing = "0px";
  // Signed and sealed, as her page is.
  const name = getComputedStyle(document.querySelector(".daughter h1"));
  ctx.fillStyle = "#322f29";
  ctx.font = `${name.fontWeight} 50px ${name.fontFamily}`;
  ctx.letterSpacing = "-0.5px";
  ctx.fillText("Daughter", 101, 228);
  const seal = getComputedStyle(document.querySelector(".daughter .seal")), after = 101 + ctx.measureText("Daughter").width + 14;
  ctx.translate(after + 13, 211);
  ctx.rotate(-0.052);
  ctx.beginPath(); ctx.roundRect(-13, -22.5, 26, 45, 4); ctx.fillStyle = "#a43b2c"; ctx.fill();
  ctx.beginPath(); ctx.roundRect(-10.6, -20.1, 21.2, 40.2, 2.4); ctx.strokeStyle = "#fbebd5"; ctx.lineWidth = 0.9; ctx.stroke();
  ctx.fillStyle = "#fff9f0"; ctx.font = `${seal.fontWeight} 16.5px ${seal.fontFamily}`; ctx.letterSpacing = "0px"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText("神", 0, -8.8); ctx.fillText("镜", 0, 9);
  return card.toDataURL("image/webp", 0.92);
}, [WIDTH, HEIGHT, SHARP]);
writeFileSync(out, Buffer.from(url.split(",")[1], "base64"));
console.log(out);
await browser.close();
