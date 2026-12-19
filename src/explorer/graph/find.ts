// What a search in the full-screen graph finds among the units it shows: a unit by its ID (L8mlp344, mlp344,
// L8 for a whole layer, h3, L8h3, ov40, e17, qk440, L7qk440, and 3.x's n344, a40, q440), or by its words: in its title, or among what the search finds for them
// (search/engine.ts: every pole's label words, and every word of the easiest MLP neurons and the heads), so a word
// finds a unit whose shown title doesn't say it. A word in another script also looks for its English.
import { stem } from "@stdlogits/ledger";
import { matchKey, type Matches } from "../lens.svelte";
import { parseRef } from "../../lib/data";
import type { ModelInfo } from "../../lib/models";
import type { GraphNode, Kind } from "./trace";

/** The model, and what the search found for the query (null until it has). */
export interface Sources { model: ModelInfo; found: Matches | null }

const fold = (text: string) => text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();

/** An ID, or part of one: a layer, a kind and an index, any of which may be left open. */
const KINDS: Record<string, Kind> = { mlp: "neuron", ov: "attn", qk: "query", n: "neuron", h: "head", a: "attn", e: "expert", q: "query", neurons: "neuron", heads: "head", attn: "attn", experts: "expert", query: "query" };
function idOf(text: string, model: ModelInfo): { layer?: number; kind?: Kind; index?: number } | null {
  const ref = parseRef(text, model);
  if (ref) return { layer: ref.layer, kind: KINDS[ref.unit], index: ref.index };
  const bare = text.toLowerCase().replace(/[\s·.:,_/+\-−]/g, "");
  const parts = bare.match(/^(?:l(\d{1,2}))?(?:(mlp|ov|qk|[nhaeq])(\d{1,6}))?$/);
  if (!parts || (!parts[1] && !parts[2])) return null;
  return {
    layer: parts[1] === undefined ? undefined : Number(parts[1]),
    kind: parts[2] === undefined ? undefined : KINDS[parts[2]],
    index: parts[3] === undefined ? undefined : Number(parts[3]),
  };
}

/** The keys of the units a query finds among these, or null for no query. */
export function find(query: string, nodes: GraphNode[], from: Sources): Set<string> | null {
  const text = query.trim();
  if (!text) return null;
  const found = new Set<string>();
  const id = idOf(text, from.model);
  if (id) {
    for (const n of nodes) {
      if ((id.layer === undefined || n.layer === id.layer) && (id.kind === undefined || n.kind === id.kind) && (id.index === undefined || n.index === id.index)) found.add(n.key);
    }
    return found;
  }
  const words = fold(text).split(/\s+/).filter(Boolean);
  const stems = words.map((word) => fold(stem(word)));
  const fires = from.found;
  for (const n of nodes) {
    const title = fold(n.wire?.title ?? "");
    const titled = words.every((word, i) => title.includes(word) || (stems[i].length >= 3 && title.includes(stems[i])));
    const matched = fires && (n.kind === "head" ? fires.heads : n.kind === "neuron" ? fires.neurons : n.kind === "query" ? fires.query : null)?.has(matchKey(n.layer, n.index));
    if (titled || matched) found.add(n.key);
  }
  return found;
}
