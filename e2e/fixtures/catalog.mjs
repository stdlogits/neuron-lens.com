// Serves the mock catalog (e2e/fixtures/catalog, cut by build.mjs) in place of the dev server's /data,
// the way R2 serves the real one: JSON by path, records and packs by HTTP range (206), anything else 404.
// JavaScript rather than TypeScript: the project has no Node types, and this reads files.
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
export const CATALOG = resolve(here, "catalog");

/** A fixture file, parsed.
 * @template T
 * @param {string} path under e2e/fixtures/catalog
 * @returns {Promise<T>} */
export async function fixture(path) {
  return JSON.parse(await readFile(resolve(CATALOG, path), "utf8"));
}

/** What the mock reads of an index: each site's layers, as FORMAT.md has them.
 * @typedef {{ sites: Record<string, { layers: ({ units: number, record: number, split?: true } | null)[] }> }} Index */

/** @type {Map<string, Promise<any>>} */
const made = new Map();
/** Made once, and kept.
 * @template T
 * @param {string} path
 * @param {() => Promise<T>} make
 * @returns {Promise<T>} */
function once(path, make) {
  let pending = made.get(path);
  if (!pending) made.set(path, (pending = make()));
  return pending;
}

/** A site's scores.json: a byte per unit (~1 MB a model's MLP neurons), so made up here, a fixed pseudo-random
 * readability each, on the scale the mock keeps.
 * @param {string} model
 * @param {string} site */
async function scoresOf(model, site) {
  const [{ sites }, scale] = await Promise.all([/** @type {Promise<Index>} */ (fixture(`${model}/index.json`)), fixture(`${model}/${site}/scores.json`)]);
  return JSON.stringify({ ...scale, layers: sites[site].layers.map((of, layer) => {
    const bytes = Buffer.alloc(of?.units ?? 0);
    let state = Math.imul(layer + 1, 2654435761) >>> 0;
    for (let i = 0; i < bytes.length; i += 1) {
      state = (Math.imul(state, 1103515245) + 12345) >>> 0;
      bytes[i] = Math.min(255, (state >>> 24) * (state >>> 25) >>> 7);
    }
    return bytes.toString("base64");
  }) });
}

/** A layer of a site, in the index: null for one the model hasn't, whose files don't exist.
 * @param {string} model
 * @param {string} site
 * @param {string} folder */
const layerOf = async (model, site, folder) =>
  (await /** @type {Promise<Index>} */ (fixture(`${model}/index.json`)).catch(() => null))?.sites[site]?.layers[Number(folder.slice(1))] ?? null;

/** A layer's rows.json: the rows the mock keeps, by unit, and a blank one for every other.
 * @param {string} model
 * @param {string} site
 * @param {string} folder */
async function rowsOf(model, site, folder) {
  const [layer, kept] = await Promise.all([layerOf(model, site, folder), keptOf(`${model}/${site}/${folder}/rows.json`, "rows")]);
  if (!layer) throw new Error("no such layer");
  return JSON.stringify({ rows: Array.from({ length: layer.units }, (_, unit) => kept[unit] ?? ["", "", 0, 0, 0, 0]) });
}

/** What a file keeps by number: nothing, where the mock hasn't got it.
 * @param {string} path
 * @param {"rows" | "records"} key
 * @returns {Promise<Record<string, any>>} */
const keptOf = (path, key) => once(path, () => fixture(path).then((/** @type {any} */ file) => file[key], () => ({})));

const MISSING = { status: 404, contentType: "text/html", body: "<!doctype html><title>Not in the catalog</title>" };

/** A record by range: the one the mock keeps, or zeros, which read as a unit with no title, no detail and no links (and
 * in a lineage file as no counterpart); past the file's end a 416, as R2 answers.
 * @param {import("@playwright/test").Route} route
 * @param {string} path the file of the records kept
 * @param {number} [first] the first record's number there
 * @param {number} [count] how many the real file holds */
async function answerRecord(route, path, first = 0, count = Infinity) {
  const range = /^bytes=(\d+)-(\d+)$/.exec(route.request().headers()["range"] ?? "");
  if (!range) return route.fulfill({ status: 400 });
  const [start, end] = [Number(range[1]), Number(range[2])], size = end - start + 1, at = Math.floor(start / size);
  if (at >= count) return route.fulfill({ status: 416, headers: { "content-range": `bytes */${count * size}` } });
  const kept = (await keptOf(path, "records"))[first + at];
  return route.fulfill({
    status: 206,
    contentType: "application/octet-stream",
    headers: { "content-range": `bytes ${start}-${end}/*`, "accept-ranges": "bytes" },
    body: kept ? Buffer.from(kept, "base64") : Buffer.alloc(size),
  });
}

/** A layer's links.bin (or links-1.bin, its − signs' own): a record per sign, the + signs first.
 * @param {import("@playwright/test").Route} route
 * @param {[model: string, site: string, folder: string, file: string]} path */
async function answerLinks(route, [model, site, folder, file]) {
  const layer = await layerOf(model, site, folder);
  if (!layer) return route.fulfill(MISSING);
  const signs = site === "head" || site === "expert" || layer.split ? 1 : 2;
  return answerRecord(route, `${model}/${site}/${folder}/links.json`, file === "links-1.bin" ? layer.units : 0, signs * layer.units);
}

/** @param {import("@playwright/test").Route} route */
async function answer(route) {
  const url = new URL(route.request().url());
  const path = decodeURIComponent(url.pathname.slice("/data/".length));
  if (path.includes("..")) return route.fulfill({ status: 400 });
  const [model, site, folder, file] = path.split("/");
  if (model === "lineage" && path.endsWith(".bin")) return answerRecord(route, path.replace(/\.bin$/, ".json"));
  if (/^links(-1)?\.bin$/.test(file)) return answerLinks(route, [model, site, folder, file]);
  // (A model the mock doesn't hold, Gemma 4 12B IT, has none to make up: they read as missing, as its other files do.)
  const making = folder === "scores.json" ? () => scoresOf(model, site) : file === "rows.json" ? () => rowsOf(model, site, folder) : null;
  if (making) {
    const body = await once(`made:${path}`, making).catch(() => null);
    return route.fulfill(body === null ? MISSING : { status: 200, contentType: "application/json", body });
  }

  let body;
  try {
    body = await readFile(resolve(CATALOG, path));
  } catch {
    return route.fulfill(MISSING);
  }
  if (path.endsWith(".json")) return route.fulfill({ status: 200, contentType: "application/json", body });

  const range = /^bytes=(\d+)-(\d*)$/.exec(route.request().headers()["range"] ?? "");
  if (!range) return route.fulfill({ status: 200, contentType: "application/octet-stream", body });
  const start = Number(range[1]);
  const end = Math.min(range[2] ? Number(range[2]) : body.length - 1, body.length - 1);
  if (start > end) return route.fulfill({ status: 416, headers: { "content-range": `bytes */${body.length}` } });
  return route.fulfill({
    status: 206,
    contentType: "application/octet-stream",
    headers: { "content-range": `bytes ${start}-${end}/${body.length}`, "accept-ranges": "bytes" },
    body: body.subarray(start, end + 1),
  });
}

/** A silent MP3 of about `seconds` seconds. Synthetic like the mock's own sounds, which build.mjs cuts to
 * two frames (about 50 ms): over before a test can see one playing. A frame at 128 kbps and 44.1 kHz is
 * 417 bytes and 26 ms.
 * @param {number} seconds
 * @returns {Buffer} */
export function silentClip(seconds) {
  const frame = Buffer.alloc(417);
  frame.set([0xff, 0xfb, 0x90, 0x64]);
  return Buffer.concat(Array.from({ length: Math.ceil(seconds / 0.026) }, () => frame));
}

/** Route every /data request of the page to the mock catalog.
 * @param {import("@playwright/test").Page} page */
export async function serveCatalog(page) {
  await page.route((url) => url.pathname.startsWith("/data/"), answer);
}
