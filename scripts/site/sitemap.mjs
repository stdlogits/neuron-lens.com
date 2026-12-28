#!/usr/bin/env node
// Which units the sitemap lists (scripts/site/meta.ts writes it from sitemap.json, which this writes): for each model
// labelled with its own labels, its easiest MLP neurons (its index's list: the ones the labeller was surest of) and its
// heads whose labels the labeller was at least SURE sure of. Those, its layers and its model's pages are the pages that
// ask to be indexed (scripts/site/words.js); every other unit is still reachable and followed, but asks not to be.
//
//   node scripts/site/sitemap.mjs
//
// It reads the builds src/lib/catalog.json names, from R2. Rerun it when a labelled model's build changes; an address
// never stops naming a unit, so a list a build behind only lists a few units that are no longer the easiest.
import { writeFileSync } from "node:fs";
import catalog from "../../src/lib/catalog.json" with { type: "json" };
import { MODELS, MODEL_ORDER } from "../../src/lib/models.ts";

const SURE = 60;    // as words.js's SURE
/** The labeller's confidence in a head's surest label, of 100. */
const sure = (row) => Math.max(0, ...Object.values(row.labels).map(([, conf]) => Math.round(100 * conf)));
const get = async (url) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return response.json();
};

const models = {};
for (const id of MODEL_ORDER.filter((id) => MODELS[id].labelled && !MODELS[id].labelsFrom)) {
  const build = catalog.builds[id];
  const manifest = await get(`${catalog.origin}/${id}/${build}.json`);
  const index = await get(`${catalog.origin}/o/${manifest["index.json"]}`);
  const heads = (await get(`${catalog.origin}/o/${manifest["head/rows.json"]}`)).rows;
  const byLayer = (rows) => {
    const out = {};
    for (const { layer, unit } of rows.sort((a, b) => a.layer - b.layer || a.unit - b.unit)) (out[layer] ??= []).push(unit);
    return out;
  };
  models[id] = {
    build,
    neurons: byLayer(index.sites.mlp.easiest),
    heads: byLayer(heads.filter((row) => sure(row) >= SURE)),
  };
  const n = Object.values(models[id].neurons).flat().length, h = Object.values(models[id].heads).flat().length;
  console.log(`sitemap: ${id}: ${n} MLP neurons, ${h} heads`);
}
const out = new URL("./sitemap.json", import.meta.url);
writeFileSync(out, JSON.stringify({ generated: new Date().toISOString().slice(0, 10), sure: SURE, models }) + "\n");
console.log(`sitemap: wrote ${out.pathname}`);
