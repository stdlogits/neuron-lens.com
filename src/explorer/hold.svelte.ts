import { untrack } from "svelte";

/** While `holding`, keeps a box at least as tall as it was when the hold began, so a short waiting state in its place
 * doesn't shorten the page under a reader scrolled past it (the browser would pull them up to where the page now
 * ends). Its height is read before the page changes (a pre-effect), so it is the height of what was there. Call it
 * while a component initialises, and set the box's min-height to `minHeight`. */
export function holdHeight(node: () => HTMLElement | undefined, holding: () => boolean) {
  let floor = $state<number | null>(null);
  $effect.pre(() => {
    const hold = holding();
    untrack(() => {
      const box = node();
      floor = hold && box ? (floor ?? box.offsetHeight) : null;
    });
  });
  return { get minHeight() { return floor ? `${floor}px` : undefined; } };
}

/** How long (ms) what was last on screen keeps its full strength while what replaces it is on its way. A wait shorter
 * than this never shows: the last gives way to the next in one change. Dimmed any sooner, a quick switch went through
 * three (the last, the last gone faint, the next), which read as a flash. */
export const FAINT_AFTER = 500;
/** Whether a wait has gone on that long: read `long` where the last unit, graph or strip is drawn. */
export function waiting(busy: () => boolean) {
  let long = $state(false);
  $effect(() => {
    if (!busy()) return;
    const timer = setTimeout(() => (long = true), FAINT_AFTER);
    return () => { clearTimeout(timer); long = false; };
  });
  return { get long() { return long; } };
}
