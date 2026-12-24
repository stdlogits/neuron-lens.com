// The way to Daughter's page (src/daughter) and back. Eight clicks on the site's name in the header, on the home page,
// each within three seconds of the last, open it: eight because it is the lucky number in Chinese, the language the model
// was raised on. The third click starts to turn the name red, and each after it beats harder. Both pages are on screen
// while one gives way to the other, so this says which are. What draws it all loads at the second click, or with
// /daughter's own address, and stays out of every other visit.
import type { Component } from "svelte";
import { go, router } from "./router.svelte";

export const CLICKS = 8;
const WITHIN = 3000;

const direct = typeof location !== "undefined" && /^\/daughter(\/|$)/.test(location.pathname);
/** The site's own pages are on; or laid out behind Daughter's and not shown, so that leaving hers waits for nothing; or
 * not there, for a visitor who came straight to hers. */
type Site = "on" | "under" | "off";
class Passage {
  site = $state<Site>(direct ? "off" : "on");
  /** Daughter's page, while it is on. */
  Hers = $state.raw<Component | null>(null);
}
export const passage = new Passage();
export const show = (site: Site, Hers: Component | null) => { passage.site = site; passage.Hers = Hers; };

let loading: Promise<typeof import("../daughter")> | null = null;
const load = () => (loading ??= import("../daughter").catch((error) => { loading = null; throw error; }));

let clicks = 0;
let lapse = 0;
let opened = -Infinity;
let lifted = -Infinity;
/** The click that the last tap still makes lands on whatever is under the finger by then, and that may be the name on her page,
 * which leads back. */
function swallow() {
  const no = (event: Event) => { event.preventDefault(); event.stopPropagation(); };
  addEventListener("click", no, true);
  setTimeout(() => removeEventListener("click", no, true), 700);
}
/** A click on the name in the header; or a finger lifted from it, since of quick taps an iPhone makes one click for two, or none. */
export function knock(event: MouseEvent) {
  const now_ = performance.now(), finger = event.type === "pointerup";
  if (finger && (event as PointerEvent).pointerType !== "touch") return;
  // (One click too many isn't a wish to go back.)
  if (now_ - opened < 1500) { event.preventDefault(); return; }
  // (The click of a tap that has been counted.)
  if (!finger && now_ - lifted < 800) { if (clicks >= 3) event.preventDefault(); return; }
  if (finger) lifted = now_;
  if (location.pathname !== "/" || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  clicks += 1;
  clearTimeout(lapse);
  const now = clicks, mark = event.currentTarget as HTMLElement;
  if (now >= 3) event.preventDefault();
  if (now >= CLICKS) { clicks = 0; opened = now_; if (finger) swallow(); }
  else lapse = window.setTimeout(() => { clicks = 0; void loading?.then(({ director }) => director.lapse()).catch(() => {}); }, WITHIN);
  if (now < 2) return;
  if (now === 2) { void load().then(({ director }) => director.ready()).catch(() => {}); return; }
  // (A tab opened before a deploy asks for a chunk that has since gone: the name is then only a name.)
  void load().then(({ director }) => { director.knock(now, mark, event); if (now === CLICKS) go("/daughter"); }).catch(() => {});
}

let before: string | null = null;
/** Follow the route: to Daughter's page, or from it. */
export function follow(page: string) {
  const from = before;
  before = page;
  if ((from === "daughter") === (page === "daughter")) { if (page !== "daughter") passage.site = "on"; return; }
  void load().then(({ director }) => {
    if (router.route.page !== page) return;
    director.cross(page === "daughter", from === null ? "address" : from === "explore" || page === "explore" ? "film" : "cut");
    // (Left before it had ever come up, there is nothing to pass from.)
    if (page !== "daughter" && !passage.Hers) passage.site = "on";
  })
    .catch(() => {
      if (page !== "daughter") { passage.site = "on"; return; }
      // (A new deploy's page asks for chunks that are there. If a reload hasn't helped, another won't.)
      const [visit] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
      if (visit?.type === "reload") go("/", { replace: true }); else location.reload();
    });
}
