// The catalog as the worker reads it, at Cloudflare: a build's manifest names each file's object on R2, and a unit is a
// range of its layer's records and a range of a pack (scripts/catalog/FORMAT.md). It reads what src/lib/data.ts does, with
// that file's record parser and its rule for whose labels a unit shows, but not through its loaders: a request here has
// a deadline, and may not wait on a promise another request made, so only what has been read is kept, in this isolate.
import catalog from "../../src/lib/catalog.json" with { type: "json" };
import { RECORD_INPUTS, lenderOf, wireOf } from "../../src/lib/data.ts";
import { MODELS } from "../../src/lib/models.ts";
import { atOf, countAt, isNeuron, polesOf } from "../../src/lib/units.ts";

export const DATA = catalog.origin, BUILDS = catalog.builds;
export const pad = (value) => String(value).padStart(2, "0");
/** The model whose labels a model's units show (not a synthetic neuron's: lenderOf), or null while it isn't labelled. */
export const labelsOf = (model) => (model.labelled ? model.labelsFrom ?? model.id : null);

/** Each build's manifest read so far, and the JSON files (an index, a layer's rows) read from it. */
export const manifests = new Map();
const files = new Map();
const KEPT = 24;

async function get(url, signal, headers = {}) {
  const response = await fetch(url, { headers, signal });
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return response;
}
export async function objectUrl(id, path, signal) {
  if (!manifests.has(id)) manifests.set(id, await (await get(`${DATA}/${id}/${BUILDS[id]}.json`, signal)).json());
  const object = manifests.get(id)[path];
  if (!object) throw new Error(`${id}/${path}: not in its build`);
  return `${DATA}/o/${object}`;
}
async function json(id, path, signal) {
  const key = `${id}/${path}`;
  if (!files.has(key)) {
    const value = await (await get(await objectUrl(id, path, signal), signal)).json();
    files.set(key, value);
    if (files.size > KEPT) files.delete(files.keys().next().value);
  }
  return files.get(key);
}
async function range(url, offset, length, signal) {
  const response = await get(url, signal, { Range: `bytes=${offset}-${offset + length - 1}` });
  if (response.status !== 206) throw new Error(`${url}: no range`);
  return response.arrayBuffer();
}
const inflate = (buffer) => new Response(new Blob([buffer]).stream().pipeThrough(new DecompressionStream("deflate"))).json();

export const indexOf = (id, signal) => json(id, "index.json", signal);

/** One sign's record: its title, its connections and where its detail is. */
async function recordOf(id, site, layer, unit, pole, signal) {
  const { sites, relations } = await indexOf(id, signal), meta = sites[site]?.layers[layer];
  if (!meta) throw new Error(`${id} has no ${site} at L${layer}`);
  const apart = Boolean(meta.split) && pole < 0;
  const url = await objectUrl(id, `${site}/L${pad(layer)}/links${apart ? "-1" : ""}.bin`, signal);
  return wireOf(await range(url, (unit + (pole < 0 && !apart ? meta.units : 0)) * meta.record, meta.record, signal), relations, RECORD_INPUTS[site]);
}
async function ownUnit(id, site, layer, unit, signal) {
  const wires = await Promise.all(Array.from({ length: polesOf(MODELS[id], site) }, (_, i) => recordOf(id, site, layer, unit, i ? -1 : 1, signal)));
  const [pack, offset, length] = wires[0].detail;
  return { wires, detail: length ? await inflate(await range(await objectUrl(id, `${site}/L${pad(layer)}/units-${pad(pack)}.bin`, signal), offset, length, signal)) : null };
}
/** A unit's records, a sign each, and its detail, its tokens' reads still ids; with its lender's labels, scores and titles
 *  where it shows them. */
export async function readUnit(id, site, layer, unit, signal) {
  const from = lenderOf(id, site, layer);
  const [own, lent] = await Promise.all([ownUnit(id, site, layer, unit, signal), from ? ownUnit(from, site, layer, unit, signal) : null]);
  if (!lent) return own;
  return {
    wires: own.wires.map((wire, i) => ({ ...wire, title: lent.wires[i].title, conf: lent.wires[i].conf, writes: lent.wires[i].writes })),
    detail: own.detail && { ...own.detail, poles: own.detail.poles.map((pole, i) => ({ ...pole, labels: lent.detail?.poles[i].labels ?? {}, score: lent.detail?.poles[i].score ?? pole.score })) },
  };
}
/** A unit's title, by its number (units.ts, idOf). */
export async function readTitle(id, number, signal) {
  const { site, layer, unit, pole } = atOf(MODELS[id], number);
  return (await recordOf(lenderOf(id, site, layer) ?? id, site, layer, unit, pole, signal)).title;
}

/** Every head's or expert's row, with the labels it is shown with. */
export async function readBlocks(id, site, signal) {
  const from = MODELS[id].labelsFrom;
  const [own, lent] = await Promise.all([json(id, `${site}/rows.json`, signal), from ? json(from, `${site}/rows.json`, signal) : null]);
  if (!lent) return own.rows;
  const theirs = new Map(lent.rows.map((row) => [`${row.layer}:${row.unit}`, row]));
  return own.rows.map((row) => ({ ...row, labels: theirs.get(`${row.layer}:${row.unit}`)?.labels ?? {}, score: theirs.get(`${row.layer}:${row.unit}`)?.score ?? row.score }));
}
/** The easiest MLP neurons of a model, the ones the labeller was surest of (its lender's where it borrows its labels). */
export const readEasiest = async (id, signal) => (await indexOf(labelsOf(MODELS[id]) ?? id, signal)).sites.mlp.easiest;
/** A layer's neurons of a kind, by number. */
export async function readRows(id, site, layer, signal) {
  const { rows } = await json(lenderOf(id, site, layer) ?? id, `${site}/L${pad(layer)}/rows.json`, signal);
  return rows.map(([plus, minus, score, flags, plusConf, minusConf], unit) => ({ site, layer, unit, plus, minus, plusConf, minusConf, score, flags }));
}

/** The files a unit's page or its card reads first, by what it shows (lens.svelte.ts, LinkCard.svelte): only those a kind has. */
export function firstFiles(model, site = "mlp", layer = null, circuit = false) {
  if (circuit) return ["index.json", "vocab.json"];
  const stacked = site === "mlp" ? ["mlp"] : ["k", "q", "qk", "ov"].filter((kind) => model.shape.some((_, l) => countAt(model, kind, l)));
  return ["index.json", "vocab.json", ...(isNeuron(site) ? [...stacked.map((kind) => `${kind}/scores.json`), ...(layer === null ? [] : [`${site}/L${pad(layer)}/rows.json`])] : [`${site}/rows.json`])];
}
