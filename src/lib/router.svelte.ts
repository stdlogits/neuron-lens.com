// Every view has a path, and the path is the whole state of the explorer:
//   /                              the default model, at its starting layer
//   /gemma-4-12b                   a model
//   /gemma-4-12b/L33               a layer's MLP neurons
//   /gemma-4-12b/L33/n12225        an MLP neuron (?graph opens its connections full screen, as it does a head's)
//   /gemma-4-12b/heads             heads, at the model's starting layer for heads
//   /gemma-4-12b/L35/heads         a layer's heads
//   /gemma-4-12b/L35/Q14           a head: a softmax attention layer's Q head (a query head); a Gated
//                                  DeltaNet layer's are V heads (value heads), /qwen3.5-2b/L0/V3 (a unit's
//                                  address with ?card draws only its link card, the picture
//                                  scripts/site/unfurl.js has taken of it; ?card=circuit the one of its
//                                  connections, which Discord shows)
//   /qwen3.5-2b/ov                 a gated model's attention: every layer's finest units (its QK neurons above
//                                  its OV neurons, or its heads where it has neither), at the starting
//                                  layer for heads, its OV neurons listed; /qwen3.5-2b/L3/ov a layer's
//   /qwen3.5-2b/L3/ov300           an OV neuron: channel 300 mod the head's width of head 300 ÷ width
//                                  (?head shows it in its head, among the layer's heads)
//   /olmicro-275m-base/qk          the same with a Gated DeltaNet's QK neurons listed (its key heads' channels,
//                                  the slots of its memory); /olmicro-275m-base/L7/qk a layer's (a full
//                                  attention layer's OV neurons stand in, as its heads do where it has none)
//   /olmicro-275m-base/L7/qk440    a QK neuron: channel 440 mod the key head's width of key head 440 ÷ width
//                                  (?head shows it in its key head, among the layer's heads)
//   /olmicro-275m-base/L7/QK3      a QK head (a DeltaNet key head), which has no page of its own: its QK
//                                  neurons in it, its first shown, as a layer's address shows its first
//   /qwen3-30b-a3b/experts         a sparse model's experts; /qwen3-30b-a3b/L24/experts a layer's
//   /qwen3-30b-a3b/L24/N17         an expert (its MLP neurons are n13056–n13823; ?expert shows one
//                                  in its expert)
//   /qwen3-8b/tokens               the kept tokens, most often seen first; /qwen3-8b/tokens/9625 one by id
//   /about, /credits
//   /daughter                      EIM-1's Daughter, which has a page of its own (src/daughter), and
//   /daughter/L0/n12               one of its neurons
//   /daughter/ov                   its OV neurons (or q, k), and /daughter/L0/ov41 one of them
//   /daughter/tokens               the characters it knows, and /daughter/tokens/15 one of them, by its ID
//   /daughter/whole                every neuron of it at once, and the links between them
// A unit's letters are in lower case (an MLP neuron's n, an OV neuron's ov, a QK neuron's qk) and a block's (what owns the
// weights its units are channels of) in capitals (a9's call, 2026-12-18): a head's by the weights it owns, and an expert's
// N (Luna's call, 2026-12-23). So case matters: n17 is an MLP neuron, N17 an expert; qk9 is a QK neuron, QK9 a QK head.
// Links from drowse.ai's old page (/neuron-lens?model=…&layer=…&neuron=…, redirected here with their
// query) are rewritten to these paths on arrival, and so are the earlier addresses: mlp<k> (an MLP neuron) and MLP<k>
// and e<k> (an expert), a<k> and /attn (OV neurons), q<k> and /query (QK neurons) and h<k> (a head: Q or V by its layer).
// `parse` reads them and `href` writes only the new forms. (A key head had no address before; lower-case k is kept
// for K neurons.)
import { tick } from "svelte";
import { DAUGHTER, DEFAULT_MODEL, MODELS, attnAt, deltaNetAt, headLetter, headsAt, isModelId, keyHeadsAt, queryAt, type ModelId } from "./models";
import { unknownFirst, type Missing } from "./missing";
import type { Unit } from "./data";

export interface ExploreRoute {
  page: "explore";
  model: ModelId;
  /** Null: the model's starting layer for the unit. */
  layer: number | null;
  unit: Unit;
  /** The neuron or head; null shows the layer's first. */
  index: number | null;
  /** An MLP neuron, OV neuron or QK neuron shown in its expert or head (a QK neuron's key head), among the
   * layer's experts or heads (the Experts or Heads scope), rather than among every unit of its kind in the layer. */
  group: boolean;
  /** A unit's connections, full screen. */
  graph?: boolean;
  /** A QK head's own address: its QK neurons in it (group), the first (`index`, key head · width) shown. */
  keyHead?: boolean;
  /** A unit drawn as its link card and nothing else: what it is and where, or ("circuit") its connections. */
  card?: boolean | "circuit";
}
/** Daughter's page: which of its neurons are on its tree, or its tokens, and which one is open (null where the address names none). */
export interface DaughterRoute { page: "daughter"; view: "mlp" | "ov" | "q" | "k" | "tokens"; layer: number | null; index: number | null; /** All of them at once. */ whole?: boolean }
/** An address with no page says why (lib/missing.ts), so the missing page can show what is wrong with it. */
export type Route = ExploreRoute | { page: "about" } | { page: "guide" } | { page: "credits" } | DaughterRoute | { page: "missing"; why: Missing };

const missing = (why: Missing): Route => ({ page: "missing", why });
/** The letters each kind has had before: mlp an MLP neuron and MLP an expert (2026-12-18 to 23), and at first a an OV
 * neuron, q a QK neuron, h a head (Q or V by its layer) and e an expert. */
const OLD_LETTERS: Record<string, string> = { mlp: "n", a: "ov", q: "qk", MLP: "N", e: "N" };

export function parse(pathname: string, search = ""): Route {
  const query = new URLSearchParams(search);
  let parts: string[];
  try {
    parts = pathname.split("/").filter(Boolean).map((part) => decodeURIComponent(part));
  } catch {
    return missing({ kind: "page", parts: [] }); // a malformed escape
  }
  if (parts.length === 0 || (parts.length === 1 && (parts[0] === "neuron-lens" || parts[0] === "neurons"))) return legacy(query);
  if (parts.length === 1 && parts[0] === "about") return { page: "about" };
  if (parts.length === 1 && parts[0] === "guide") return { page: "guide" };
  if (parts.length === 1 && parts[0] === "credits") return { page: "credits" };
  if (parts[0] === "daughter") return daughterAt(parts);
  const [id, second, third] = parts;
  if (!isModelId(id)) return missing(unknownFirst(parts));
  if (parts.length > 3) return missing({ kind: "page", parts });
  const model = MODELS[id];
  const route: ExploreRoute = { page: "explore", model: id, layer: null, unit: "neurons", index: null, group: false };
  if (second === undefined) return route;
  if (second === "heads" && third === undefined) return { ...route, unit: "heads" };
  if ((second === "ov" || second === "attn") && third === undefined) return model.attn ? { ...route, unit: "attn" } : missing({ kind: "page", parts });
  if (second === "experts" && third === undefined) return model.experts ? { ...route, unit: "experts" } : missing({ kind: "page", parts });
  if ((second === "qk" || second === "query") && third === undefined) return model.query ? { ...route, unit: "query" } : missing({ kind: "page", parts });
  if (second === "tokens") {
    if (third === undefined) return { ...route, unit: "tokens" };
    return /^\d{1,7}$/.test(third) ? { ...route, unit: "tokens", index: Number(third) } : missing({ kind: "page", parts });
  }
  // A layer, neuron or head past the model's shape is missing for that reason (up to a few more digits than any has).
  const layer = second.match(/^L(\d{1,4})$/)?.[1];
  if (layer === undefined) return missing({ kind: "page", parts });
  if (Number(layer) >= model.layers) return missing({ kind: "layer", model: id, asked: Number(layer), rest: parts.slice(2) });
  if (layer.length > 2) return missing({ kind: "page", parts });
  route.layer = Number(layer);
  if (third === undefined) return route;
  if (third === "heads") return { ...route, unit: "heads" };
  // A gated model's ungated layer (Olmo Hybrid's softmax attention) has no OV neurons: its heads stand in.
  if (third === "ov" || third === "attn") return !model.attn ? missing({ kind: "page", parts }) : { ...route, unit: attnAt(model, route.layer) ? "attn" : "heads" };
  if (third === "experts") return model.experts ? { ...route, unit: "experts" } : missing({ kind: "page", parts });
  // A full attention layer has no memory and so no QK neurons: its OV neurons (or heads) stand in.
  if (third === "qk" || third === "query") return !model.query ? missing({ kind: "page", parts })
    : { ...route, unit: queryAt(model, route.layer) ? "query" : attnAt(model, route.layer) ? "attn" : "heads" };
  const unit = third.match(/^(N|mlp|ov|qk|MLP|QK|[nhaeqQV])(\d{1,7})$/);
  if (!unit) return missing({ kind: "page", parts });
  const kind = OLD_LETTERS[unit[1]] ?? unit[1];
  const index = Number(unit[2]);
  // A head's letter is its layer's: Q in a softmax layer, V in a DeltaNet layer (3.x's h is either).
  if ((kind === "Q" && deltaNetAt(model, route.layer)) || (kind === "V" && !deltaNetAt(model, route.layer))) return missing({ kind: "page", parts });
  if (kind === "QK") {
    const width = model.queryWidth ?? 0;
    if (!width || index >= keyHeadsAt(model, route.layer) || unit[2].length > 4) return missing({ kind: "page", parts });
    return { ...route, unit: "query", index: index * width, group: true, keyHead: true };
  }
  if (kind === "ov") {
    if (index >= attnAt(model, route.layer) || unit[2].length > 6) return missing({ kind: "page", parts });
    // (3.0 first wrote ?all for an OV neuron shown in its head.)
    return { ...route, unit: "attn", index, group: query.has("head") || query.has("all"), graph: query.has("graph") };
  }
  if (kind === "qk") {
    if (index >= queryAt(model, route.layer) || unit[2].length > 6) return missing({ kind: "page", parts });
    return { ...route, unit: "query", index, group: query.has("head"), graph: query.has("graph") };
  }
  if (kind === "N") {
    if (!model.experts || index >= model.experts || unit[2].length > 4) return missing({ kind: "page", parts });
    return { ...route, unit: "experts", index, graph: query.has("graph") };
  }
  const head = kind === "Q" || kind === "V" || kind === "h";
  if (index >= (head ? headsAt(model, route.layer) : model.mlp)) return missing({ kind: head ? "head" : "neuron", model: id, layer: route.layer, asked: index });
  if (unit[2].length > 6) return missing({ kind: "page", parts });
  const graph = query.has("graph");
  const card = query.get("card") === "circuit" ? "circuit" : query.has("card");
  if (head) return { ...route, unit: "heads", index, graph, card };
  return { ...route, index, group: !!model.experts && query.has("expert"), graph, card };
}

function daughterAt(parts: string[]): Route {
  const [, first = "", second = "", ...rest] = parts, page = "daughter";
  if (first === "whole" && !second) return { page, view: "mlp", layer: null, index: null, whole: true };
  if (/^(ov|q|k|tokens|)$/.test(first) && !second) return { page, view: (first || "mlp") as DaughterRoute["view"], layer: null, index: null };
  const token = first === "tokens" ? Number(second.match(/^\d{1,3}$/)?.[0] ?? NaN) : NaN;
  if (token <= DAUGHTER.tokens && !rest.length) return { page, view: "tokens", layer: 0, index: token };
  const layer = Number(first.match(/^L(\d)$/)?.[1] ?? NaN), unit = second.match(/^(n|ov|q|k)(\d{1,3})$/), view = (unit?.[1] ?? "n").replace("n", "mlp") as DaughterRoute["view"], index = Number(unit?.[2] ?? NaN);
  return !rest.length && layer < DAUGHTER.layers && index < (view === "mlp" ? DAUGHTER.mlp : DAUGHTER.attention) ? { page, view, layer, index } : missing({ kind: "page", parts });
}

/** drowse.ai's query addresses: ?model=&layer=&neuron= or &head=, &unit=heads. One that names a unit or layer and no
 * model meant Qwen3-8B, the only model that page had; / and a bare old address are the default model. */
function legacy(query: URLSearchParams): ExploreRoute {
  const id = query.get("model");
  const old = ["layer", "neuron", "head", "unit"].some((key) => query.has(key));
  const model = MODELS[isModelId(id) ? id : old ? "qwen3-8b" : DEFAULT_MODEL];
  const layer = Number(query.get("layer"));
  const neuron = query.get("neuron");
  const head = query.get("head");
  const validHead = head !== null && /^\d{1,2}$/.test(head) && Number(head) < model.heads;
  const unit: Unit = validHead || query.get("unit") === "heads" ? "heads" : "neurons";
  return {
    page: "explore",
    model: model.id,
    layer: query.has("layer") && Number.isInteger(layer) && layer >= 0 && layer < model.layers ? layer : null,
    unit,
    index: unit === "heads" ? (validHead ? Number(head) : null) : neuron !== null && /^\d{1,6}$/.test(neuron) && Number(neuron) < model.mlp ? Number(neuron) : null,
    group: false,
  };
}

export function href(route: Route): string {
  if (route.page === "about") return "/about";
  if (route.page === "guide") return "/guide";
  if (route.page === "credits") return "/credits";
  if (route.page === "daughter") {
    const { view, layer, index, whole } = route;
    if (whole) return "/daughter/whole";
    if (index === null) return view === "mlp" ? "/daughter" : `/daughter/${view}`;
    return view === "tokens" ? `/daughter/tokens/${index}` : `/daughter/L${layer}/${view === "mlp" ? "n" : view}${index}`;
  }
  if (route.page === "missing") return "/";
  const { model, unit, index } = route;
  if (unit === "tokens") return `/${model}/tokens${index === null ? "" : `/${index}`}`;
  // A unit needs its layer in the path: an old link may name a neuron without one.
  const layer = route.layer ?? (index === null ? null : MODELS[model].start[unit]);
  if (layer === null) {
    if (model === DEFAULT_MODEL && unit === "neurons") return "/";
    return `/${model}${unit === "heads" ? "/heads" : unit === "attn" ? "/ov" : unit === "query" ? "/qk" : unit === "experts" ? "/experts" : ""}`;
  }
  const base = `/${model}/L${layer}`;
  const ofUnit = [route.graph ? "graph" : "", route.card === "circuit" ? "card=circuit" : route.card ? "card" : ""].filter((flag) => flag && index !== null);
  if (unit === "heads") return index === null ? `${base}/heads` : `${base}/${headLetter(MODELS[model], layer)}${index}${ofUnit.length ? `?${ofUnit.join("&")}` : ""}`;
  if (unit === "experts") return index === null ? `${base}/experts` : `${base}/N${index}${route.graph ? "?graph" : ""}`;
  // A unit in its head or expert says so; a layer's own address is its All.
  const grouped = route.group && index !== null;
  if (unit === "attn") {
    if (!attnAt(MODELS[model], layer)) return `${base}/heads`; // an ungated layer's heads stand in for its OV neurons
    const query = [grouped ? "head" : "", route.graph && index !== null ? "graph" : ""].filter(Boolean).join("&");
    return `${index === null ? `${base}/ov` : `${base}/ov${index}`}${query ? `?${query}` : ""}`;
  }
  if (unit === "query") {
    const info = MODELS[model];
    if (!queryAt(info, layer)) return attnAt(info, layer) ? `${base}/ov` : `${base}/heads`; // a full attention layer
    // A QK head's own address, while its first QK neuron is the one shown.
    if (route.keyHead && index !== null && info.queryWidth && index % info.queryWidth === 0 && !route.graph) return `${base}/QK${index / info.queryWidth}`;
    const query = [grouped ? "head" : "", route.graph && index !== null ? "graph" : ""].filter(Boolean).join("&");
    return `${index === null ? `${base}/qk` : `${base}/qk${index}`}${query ? `?${query}` : ""}`;
  }
  const query = [grouped && MODELS[model].experts ? "expert" : "", ...ofUnit].filter(Boolean).join("&");
  return `${index === null ? base : `${base}/n${index}`}${query ? `?${query}` : ""}`;
}

export const router = $state<{ route: Route }>({ route: { page: "explore", model: DEFAULT_MODEL, layer: null, unit: "neurons", index: null, group: false } });

const here = () => window.location.pathname + window.location.search;

/** Whether a change of route moves to another page (and so gets a page transition and scrolls up). */
const otherPage = (a: Route, b: Route) => a.page !== b.page;

/** The address last applied: a fragment's jump (the skip link) fires popstate without changing it. */
let applied = "";

/** On another page, focus goes to the page's start, as a page load would put it, so the keyboard and screen readers begin there. */
const arrive = () => tick().then(() => document.getElementById("main")?.focus({ preventScroll: true }));

function apply(next: Route) {
  const previous = router.route;
  applied = here();
  // To Daughter's page and back, the change is drawn by the passage, which follows the route (lib/passage.svelte.ts).
  if ((previous.page === "daughter") !== (next.page === "daughter")) { router.route = next; return; }
  if (!otherPage(previous, next) || typeof document.startViewTransition !== "function" || matchMedia("(prefers-reduced-motion: reduce)").matches) {
    router.route = next;
    if (otherPage(previous, next)) { window.scrollTo(0, 0); void arrive(); }
    return;
  }
  document.startViewTransition(() => {
    router.route = next;
    window.scrollTo(0, 0);
  }).updateCallbackDone.then(arrive);
}

/** Go to a path or route. Choices add a history entry; scrubbing and corrections replace it. */
export function go(to: string | Route, { replace = false }: { replace?: boolean } = {}) {
  const url = typeof to === "string" ? to : href(to);
  const target = new URL(url, window.location.origin);
  const next = typeof to === "string" ? parse(target.pathname, target.search) : to;
  const path = typeof to === "string" ? target.pathname + target.search : href(next);
  // A browser may refuse a burst of history calls (holding j down); the view still moves.
  try { if (path !== here()) history[replace ? "replaceState" : "pushState"](null, "", path); } catch { /* rate-limited */ }
  apply(next);
}

/** Read the address, put it in canonical form, then follow back/forward and same-site links. */
export function startRouter() {
  const first = parse(window.location.pathname, window.location.search);
  router.route = first;
  if (first.page === "explore") {
    const canonical = href(first);
    if (canonical !== here() && !(canonical === "/" && window.location.pathname === "/" && !window.location.search)) {
      history.replaceState(null, "", canonical);
      // Read again from the canonical address, as Back and Forward will (an old link's neuron gets its layer).
      const url = new URL(canonical, window.location.origin);
      router.route = parse(url.pathname, url.search);
    }
  }
  applied = here();
  const pop = () => { if (here() !== applied) apply(parse(window.location.pathname, window.location.search)); };
  const click = (event: MouseEvent) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = (event.target as Element | null)?.closest?.("a");
    if (!link || link.target || link.hasAttribute("download") || link.getAttribute("rel")?.includes("external")) return;
    const url = new URL(link.href, window.location.href);
    if (url.origin !== window.location.origin || url.pathname.startsWith("/data/") || /\.(?:txt|xml|json)$/.test(url.pathname)) return;
    if (url.pathname === window.location.pathname && url.search === window.location.search && url.hash) return;
    event.preventDefault();
    go(url.pathname + url.search, { replace: link.hasAttribute("data-replace") });
  };
  window.addEventListener("popstate", pop);
  document.addEventListener("click", click);
  return () => {
    window.removeEventListener("popstate", pop);
    document.removeEventListener("click", click);
  };
}
