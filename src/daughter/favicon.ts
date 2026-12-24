// The tab's icon while Daughter's page is up: the chosen flower itself, in its kind's colour as the leaf and the page are,
// and in the shape its view has on the tree. The site's own icons are taken out and put back, since a browser picks
// whichever of several it likes best.
import type { View } from "./beds.svelte";
let theirs: HTMLLinkElement[] | null = null;
let mine: HTMLLinkElement | null = null;

const SIZE = 64, LEAF = "#6f8258";
/** Each flower's petals, back to front, on a square 64 wide round its middle; and what is green of it. */
const FLOWERS: Record<View, { petals: string[]; turns?: number; green?: { stem: string; cup: string }; flip?: boolean; wash: [y: number, reach: number] }> = {
  mlp: { petals: ["M0 -3.4C-15 -8.500 -12.500 -31.400 0 -31.400C12.500 -31.400 15 -8.500 0 -3.400Z"], turns: 5, wash: [0, 32] },
  ov: { petals: ["M0 6C-34 8 -36 -20 -13.500 -21.500C-6.500 -22 -2.500 -19.500 0 -16.500C2.500 -19.500 6.500 -22 13.500 -21.500C36 -20 34 8 0 6Z", "M1 1C-22 0 -27 22 -9 30C-3 28 -.5 24 0 18Z", "M-1 1C22 0 27 22 9 30C3 28 .5 24 0 18Z"], green: { stem: "M1 -17C0 -25 4 -31 10 -30", cup: "M-9 -17.500Q0 -27 9 -17.500Q0 -12 -9 -17.500Z" }, wash: [2, 31] },
  q: { petals: ["M0 23C-24 18 -33 -4 -27 -25C-13 -22 -5 -13 0 1Z", "M0 23C24 18 33 -4 27 -25C13 -22 5 -13 0 1Z", "M0 23C-20 11 -19 -16 0 -30C19 -16 20 11 0 23Z"], green: { stem: "M0 21C0 26 1 29 4 31", cup: "M-12 15Q-7 25 0 25Q7 25 12 15Q0 21 -12 15Z" }, wash: [18, 50] },
  k: { petals: [], flip: true, wash: [18, 50] },
  tokens: { petals: ["M-24 21C-31 -8 -5 -31 23 -26C31 2 7 28 -24 21Z"], wash: [0, 0] },
};
const drawn = new Map<string, string>();
function flower([foot, middle, rim]: readonly string[], view: View) {
  const key = `${view} ${foot}`, had = drawn.get(key);
  if (had) return had;
  const canvas = document.createElement("canvas"), ctx = canvas.getContext("2d", { willReadFrequently: true })!, { flip, turns = 1, wash: [y, reach] } = FLOWERS[view], { petals, green } = FLOWERS[view === "k" ? "q" : view];
  canvas.width = canvas.height = SIZE;
  ctx.translate(SIZE / 2, SIZE / 2 + (view === "mlp" ? 1.5 : 0));
  if (green) ctx.scale(0.93, flip ? -0.93 : 0.93);
  const wash = view === "tokens" ? ctx.createLinearGradient(-22, 20, 22, -24) : ctx.createRadialGradient(0, y, 4, 0, y, reach);
  wash.addColorStop(0, foot); wash.addColorStop(0.5, middle); wash.addColorStop(1, rim);
  // (The deep edge keeps a pale flower clear of a white tab, and the pale rim keeps a deep one clear of a black one.)
  ctx.lineJoin = ctx.lineCap = "round";
  const round = (draw: (shape: Path2D) => void) => { for (let i = 0; i < turns; i += 1) { ctx.save(); ctx.rotate((i * Math.PI * 2) / turns); for (const petal of petals) draw(new Path2D(petal)); ctx.restore(); } };
  if (green) { ctx.strokeStyle = LEAF; ctx.lineWidth = 5; ctx.stroke(new Path2D(green.stem)); }
  const edge = (shape: Path2D) => { ctx.strokeStyle = foot; ctx.lineWidth = 3; ctx.stroke(shape); }, fill = (shape: Path2D) => { ctx.fillStyle = wash; ctx.fill(shape); };
  // (A blossom's edges go all the way round before its washes, so that no petal's lies over its neighbour.)
  if (turns > 1) { round(edge); round(fill); } else round((shape) => { edge(shape); fill(shape); });
  if (green) { ctx.fillStyle = LEAF; ctx.fill(new Path2D(green.cup)); }
  if (view === "mlp") for (const [tone, r] of [["#fff3dc", 6.4], [foot, 3.2]] as const) { ctx.fillStyle = tone; ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill(); }
  const url = canvas.toDataURL("image/png");
  drawn.set(key, url);
  return url;
}

/** A link that came with Daughter's own icon, from an address of its page (scripts/site/unfurl.js), is the site's again. */
function back(link: HTMLLinkElement) {
  if (!link.dataset.site) return link;
  link.setAttribute("href", link.dataset.site);
  if (link.dataset.site.endsWith(".ico")) { link.setAttribute("sizes", "32x32"); link.removeAttribute("type"); }
  delete link.dataset.site;
  return link;
}
/** Put up a view's flower in a kind's pigment; or, with null, give the tab its own icon back. */
export function tabIcon(pigment: readonly string[] | null, view: View = "mlp") {
  if (!pigment) {
    mine?.remove();
    document.head.querySelectorAll<HTMLLinkElement>("link[data-site]").forEach(back);
    if (theirs) document.head.append(...theirs.map(back));
    mine = theirs = null;
    return;
  }
  if (!theirs) { theirs = [...document.head.querySelectorAll<HTMLLinkElement>('link[rel~="icon"]')]; for (const link of theirs) link.remove(); }
  const href = flower(pigment, view);
  if (mine?.href === href) return;
  // (A new link each time: some browsers don't look again at one whose address has changed. And the last one goes first:
  // Chrome chooses as a link comes in, and between two alike it keeps the one it has.)
  mine?.remove();
  mine = Object.assign(document.createElement("link"), { rel: "icon", type: "image/png", href });
  document.head.append(mine);
}
