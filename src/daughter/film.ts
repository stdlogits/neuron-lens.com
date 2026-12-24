// The passage's clock, in seconds: from the eighth click, when the wash leaves the mark, to the last petal's landing.
// Every part of the passage is placed on it here, and read at any moment, so it can run forward, back or be turned
// round half way.

/** The wash's edge has reached the page's farthest corner. */
export const COVERED = 1.35;
/** The bough comes in, and its last tip is out. */
const GROW = [1.0, 2.75] as const;
/** The last petal is down and the flowers are open. */
export const END = 4.0;

/** The edge's run, 0 at the mark and 1 at the farthest corner, gathering speed. It goes on past the corner, off the
 * screen, while the colour behind it dries. */
const run = (x: number) => (x < 1 ? 0.3 * x + 0.7 * x * x : 1 + 1.7 * (x - 1));
/** How far the wash has spread from the mark, in px, on a page whose farthest corner is `far` px away. */
export const front = (t: number, far: number) => (t <= 0 ? -1 : far * run(t / COVERED));
/** When its edge reaches a place `d` px from the mark. */
export const arrival = (d: number, far: number) => {
  const y = d / far;
  return COVERED * (y >= 1 ? 1 + (y - 1) / 1.7 : (Math.sqrt(0.09 + 2.8 * y) - 0.3) / 1.4);
};

/** The tree's growth. A point of the wood `reach` along it is out once this passes `reach`, and as thick as it will be
 * a third later, so it ends past 1. */
const FULL = 1.36, SLOWING = 1.7;
export const growth = (t: number) => FULL * (1 - (1 - Math.max(0, Math.min(1, (t - GROW[0]) / (GROW[1] - GROW[0])))) ** SLOWING);
/** When the wood has reached a point `reach` along it. */
export const reached = (reach: number) => GROW[0] + (GROW[1] - GROW[0]) * (1 - (1 - Math.min(1, reach / FULL)) ** (1 / SLOWING));
