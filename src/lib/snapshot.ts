// The words a page arrives with for readers that run no script: the site's summary (scripts/site/meta.ts), or for a
// model, a layer or a unit that view's own words (scripts/site/unfurl.js), or About's and Credits' pages whole. The app
// draws the same thing, so main.ts takes them out as it mounts and keeps them here. If what the first view needs then
// fails to load (the catalog unreachable, or refused to a crawler's renderer), they are put back where the view would
// be, so that reader is left with the page's words rather than an empty explorer. Once the view has drawn, or the
// reader has gone elsewhere, they are let go.

let held: { node: Element; path: string } | null = null;

/** Takes the page's words out of #app before the app mounts there. */
export function holdSnapshot(target: Element) {
  const node = target.querySelector(":scope > .summary");
  target.replaceChildren();
  held = node ? { node, path: location.pathname } : null;
}

/** The first view has drawn: its words aren't needed. */
export function dropSnapshot() {
  held = null;
}

/** The first view couldn't load: its words go where it would be, if the reader is still there. */
export function showSnapshot() {
  const main = document.getElementById("main");
  if (!held || !main) return;
  const { node, path } = held;
  held = null;
  if (location.pathname !== path) return;
  node.setAttribute("data-shown", "");
  main.prepend(node);
}
