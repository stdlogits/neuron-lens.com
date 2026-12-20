// What a search in the full-screen graph finds among the units it shows: a unit by its ID, read in any case
// (L8mlp344, mlp344, L8 for a whole layer, Q3 or V3 for a head, L20Q17, ov40, MLP17 for an expert, qk440, L7qk440, and
// the first forms n344, h3, a40, e17, q440), each reading where only case tells two apart (mlp17 an MLP neuron and an
// expert; a QK head is no node of its own); or by its words: in its title, or among what the search finds for them
// (search/engine.ts: every pole's label words, and every word of the easiest MLP neurons and the heads), so a word
// finds a unit whose shown title doesn't say it. A word in another script also looks for its English.
import { stem } from "@stdlogits/logprob";
import { matchKey, type Matches } from "../lens.svelte";
import { parseRefs } from "../../lib/data";
import type { ModelInfo } from "../../lib/models";
import type { GraphNode, Kind } from "./trace";

/** The model, and what the search found for the query (null until it has). */
export interface Sources { model: ModelInfo; found: Matches | null }

const fold = (text: string) => text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();

type Id = { layer?: number; kind?: Kind; index?: number };
/** An ID, or part of one: a layer, a kind and an index, any of which may be left open; a kind's letters may name two. */
const KINDS: Record<string, Kind[]> = {
  mlp: ["neuron", "expert"], ov: ["attn"], qk: ["query"], n: ["neuron"], h: ["head"], q: ["head", "query", "qn"], k: ["kn"], v: ["head"], a: ["attn"], e: ["expert"],
  neurons: ["neuron"], heads: ["head"], attn: ["attn"], experts: ["expert"], query: ["query"], kn: ["kn"], qn: ["qn"],
};
const UNIT_KIND: Record<string, Kind> = { neurons: "neuron", heads: "head", attn: "attn", experts: "expert", query: "query", kn: "kn", qn: "qn" };
function idsOf(text: string, model: ModelInfo): Id[] | null {
  const refs = parseRefs(text, model).filter((ref) => !ref.keyHead && !ref.kvHead);
  if (refs.length) return refs.map((ref) => ({ layer: ref.layer, kind: UNIT_KIND[ref.unit], index: ref.index }));
  const bare = text.toLowerCase().replace(/[\s·.:,_/+\-−]/g, "");
  const parts = bare.match(/^(?:l(\d{1,2}))?(?:(mlp|ov|qk|[nhaeqvk])(\d{1,6}))?$/);
  if (!parts || (!parts[1] && !parts[2])) return null;
  const layer = parts[1] === undefined ? undefined : Number(parts[1]), index = parts[3] === undefined ? undefined : Number(parts[3]);
  return parts[2] === undefined ? [{ layer, index }] : KINDS[parts[2]].map((kind) => ({ layer, kind, index }));
}

/** The keys of the units a query finds among these, or null for no query. */
export function find(query: string, nodes: GraphNode[], from: Sources): Set<string> | null {
  const text = query.trim();
  if (!text) return null;
  const found = new Set<string>();
  const ids = idsOf(text, from.model);
  if (ids) {
    for (const n of nodes) {
      if (ids.some((id) => (id.layer === undefined || n.layer === id.layer) && (id.kind === undefined || n.kind === id.kind) && (id.index === undefined || n.index === id.index))) found.add(n.key);
    }
    return found;
  }
  const words = fold(text).split(/\s+/).filter(Boolean);
  const stems = words.map((word) => fold(stem(word)));
  const fires = from.found;
  for (const n of nodes) {
    const title = fold(n.wire?.title ?? "");
    const titled = words.every((word, i) => title.includes(word) || (stems[i].length >= 3 && title.includes(stems[i])));
    const matched = fires && (n.kind === "head" ? fires.heads : n.kind === "neuron" ? fires.neurons : n.kind === "query" ? fires.query : n.kind === "kn" ? fires.kn : n.kind === "qn" ? fires.qn : null)?.has(matchKey(n.layer, n.index));
    if (titled || matched) found.add(n.key);
  }
  return found;
}
