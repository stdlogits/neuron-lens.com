// Cuts the e2e mock catalog (e2e/fixtures/catalog/<model>/) from the real one in catalog/ (scripts/catalog/FORMAT.md):
// the few units the specs visit, with everything they name and nothing else. Run it again when the catalog's format
// changes or the specs need another unit:
//
//   node e2e/fixtures/build.mjs [catalog]
//
// Every kind of unit is cut the same way (KEEP, below): some of a layer's clearest, and named ones. A layer's rows.json
// and links.bin keep only theirs, by place (`rows`, and links.json's `records`), and their details go in one small pack;
// catalog.mjs answers for every other unit with a blank one, and makes scores.json up from its `top` and `by`. Token ids
// are renumbered into a small vocab.json, the word index (search/) and terms.json keep only what names a kept unit or
// token, and media documents are renumbered into one block. A base model that borrows its post-trained model's labels and
// search (src/lib/models.ts labelsFrom) keeps no word index, and the tokens' own reads aren't kept. Media bytes are made
// up (a 1 × 1 WebP, two frames of silent MP3, one copy for each shown document, since the page keys a tile by where its
// bytes are) so no collection's images or sounds are copied into the repository.
//
// The one here was cut before the first neuron-lens v4.0 fit: its MLP neurons, heads and Olmicro's gated units are the
// 3.x catalogs', and its synthetic neurons stand in for theirs (another layer's or model's, or made up). A layer the
// source hasn't got is listed in index.json as its nearest of the same attention is.

import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync, inflateSync } from "node:zlib";
import { MODELS } from "../../src/lib/models.ts";

const here = dirname(fileURLToPath(import.meta.url));
const source = resolve(process.argv[2] ?? resolve(here, "../../catalog"));
const target = resolve(here, "catalog");

/** Each model's kept units: site -> layer -> how many of its clearest (`top`), and which others. */
const KEEP = {
  // Each also keeps the About page's specimens (src/pages/about/specimens.ts): the owl neuron and the British-spellings
  // head of Qwen3-8B; Gemma 4's Apple neuron, groups head and induction head; Qwen3.5-9B's maths neuron. And the units
  // the specs name, whatever their rank: "night" in n344 and n11865, "miami" in n3908 and n6321, 罚款 in n6321, n9658's sounds.
  "qwen3-8b": {
    mlp: { 8: { top: 4, units: [344, 3908, 6321, 11865] } },
    ov: { 8: { top: 2, units: [700] } }, k: { 8: { top: 2 } }, q: { 8: { top: 2, units: [500] } },
    head: { 20: { top: 4, units: [17] }, 31: { units: [0] } },
  },
  "gemma-4-12b": {
    mlp: { 14: { top: 2, units: [8313, 200] }, 23: { top: 4, units: [9658] }, 33: { top: 2, units: [12225] } },
    head: { 27: { units: [4] }, 28: { top: 4, units: [6] }, 35: { top: 1, units: [14] } },
  },
  // The home page.
  "qwen3.5-9b": { mlp: { 7: { top: 5 } }, ov: { 7: { units: [4027] } } },
  // Shown with Qwen3-8B's labels, but for its synthetic neurons, which are its own.
  "qwen3-8b-base": { mlp: { 8: { top: 1, units: [344] } }, q: { 8: { units: [40] } }, head: { 31: { units: [0] } } },
  // Softmax layers among DeltaNet ones: K, Q, QK and gated OV neurons, joined to each other.
  "olmicro-810m-base": {
    mlp: { 4: { top: 2 } }, ov: { 4: { top: 2, units: [300] } }, qk: { 3: { top: 2, units: [1386] } },
    k: { 4: { top: 2, units: [300] } }, q: { 4: { top: 2, units: [12, 661] } }, head: { 4: { top: 1, units: [3] } },
  },
};
const SITES = ["mlp", "ov", "qk", "k", "q", "head", "expert"];
const DETAIL_AT = 4;

const pad = (value, width = 2) => String(value).padStart(width, "0");
const read = async (model, path) => JSON.parse(await readFile(resolve(source, model, path), "utf8"));
const bytes = (model, path) => readFile(resolve(source, model, path));
async function write(model, path, value) {
  const file = resolve(target, model, path);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, typeof value === "string" || value instanceof Uint8Array ? value : `${JSON.stringify(value)}\n`);
}

// A 1 × 1 lossless WebP, and an MPEG-1 layer III stream of silent frames (128 kbps, 44.1 kHz).
const WEBP = Buffer.from("UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==", "base64");
function silentMp3(frames = 2) {
  const frame = Buffer.alloc(417);
  frame.set([0xff, 0xfb, 0x90, 0x64]);
  return Buffer.concat(Array.from({ length: frames }, () => frame));
}
const MEDIA_BYTES = { image: WEBP, audio: silentMp3() };

/** Sorted words a line each, each as how many UTF-16 units it shares with the one before (as the builder's front_coded). */
function frontCoded(words) {
  let before = "";
  return words.map((word) => {
    let n = 0;
    while (n < 40 && n < word.length && n < before.length && word[n] === before[n]) n += 1;
    if (n && word.charCodeAt(n - 1) >= 0xd800 && word.charCodeAt(n - 1) <= 0xdbff) n -= 1;
    before = word;
    return String.fromCharCode(48 + n) + word.slice(n);
  }).join("\n");
}

/** The records of links.json: record number -> its bytes. */
const records = (list) => ({ records: Object.fromEntries(list.map(([at, record]) => [at, record.toString("base64")])) });

/** The index with every layer its model has, so a unit the source hasn't built is a blank one rather than none. */
function whole(index, { shape }) {
  const sites = {};
  for (const site of SITES) {
    const mine = index.sites[site];
    if (!mine) continue;
    const built = mine.layers.flatMap((layer, l) => (layer ? [l] : []));
    sites[site] = { ...mine, layers: shape.map(({ attention, units }, l) => {
      if (!units[site] || mine.layers[l]) return mine.layers[l] ?? null;
      const near = [...built].sort((a, b) => (shape[a].attention !== attention) - (shape[b].attention !== attention) || Math.abs(a - l) - Math.abs(b - l))[0];
      return { ...mine.layers[near], units: units[site] };
    }) };
  }
  return { ...index, sites };
}

async function cut(model) {
  const index = whole(await read(model, "index.json"), MODELS[model]);
  const polesOf = (site) => (site === "mlp" ? MODELS[model].poles : site === "head" || site === "expert" ? 1 : 2);
  /** The number of a layer's first unit (idOf in src/lib/units.ts). */
  const firstOf = (site, layer) => {
    let first = 0;
    for (const s of SITES) for (const [l, { units }] of MODELS[model].shape.entries()) {
      if (s === site && l === layer) return first;
      first += units[s] * polesOf(s);
    }
    return first;
  };

  // ---------- the kept units, by site and layer, with their rows, records and details
  const kept = [];
  for (const [site, layers] of Object.entries(KEEP[model])) {
    const block = site === "head" || site === "expert";
    const blockRows = block ? (await read(model, `${site}/rows.json`)).rows : null;
    for (const [key, { top = 0, units: named = [] }] of Object.entries(layers)) {
      const layer = Number(key), folder = `${site}/L${pad(layer)}`, { record: size, units: count } = index.sites[site].layers[layer];
      const rows = block ? new Map(blockRows.filter((row) => row.layer === layer).map((row) => [row.unit, row])) : new Map((await read(model, `${folder}/rows.json`)).rows.entries());
      const score = (unit) => (block ? rows.get(unit).score : rows.get(unit)[2]);
      const units = [...new Set([...[...rows.keys()].sort((a, b) => score(b) - score(a) || a - b).slice(0, top), ...named])].sort((a, b) => a - b);
      const links = await bytes(model, `${folder}/links.bin`), minus = index.sites[site].layers[layer].split ? await bytes(model, `${folder}/links-1.bin`) : links.subarray(count * size);
      const packs = new Map(), list = [];
      for (const unit of units) {
        const signs = [links, minus].slice(0, polesOf(site)).map((file) => Buffer.from(file.subarray(unit * size, (unit + 1) * size)));
        const pack = signs[0].readUInt16LE(2), offset = signs[0].readUInt32LE(DETAIL_AT), length = signs[0].readUInt32LE(DETAIL_AT + 4);
        if (!packs.has(pack)) packs.set(pack, await bytes(model, `${folder}/units-${pad(pack)}.bin`));
        list.push({ unit, signs, detail: JSON.parse(inflateSync(packs.get(pack).subarray(offset, offset + length)).toString("utf8")) });
      }
      kept.push({ site, layer, folder, count, block, rows: new Map(units.map((unit) => [unit, rows.get(unit)])), list });
    }
  }
  const details = kept.flatMap(({ list }) => list.map(({ detail }) => detail));

  // ---------- the tokens they name, renumbered
  const ids = new Set();
  /** Every token of a detail through `one`, in place: ids alone, [id, variants, flags], and [id, value] pairs. */
  function tokensOf(detail, one) {
    const token = (t) => (typeof t === "number" ? one(t) : [one(t[0]), t[1], t[2]]);
    const reads = (list) => list.map(([pct, tokens]) => [pct, tokens.map(token)]);
    const pairs = (list) => list.map(([t, value]) => [one(t), value]);
    for (const pole of detail.poles) {
      for (const side of [pole, pole.key].filter(Boolean)) {
        side.reads = reads(side.reads);
        side.drivers = pairs(side.drivers);
        if (side.stream) side.stream = reads(side.stream);
        if (side.holds) side.holds = side.holds.map(token);
      }
      for (const media of Object.values(pole.media ?? {})) {
        media.write = media.write.map(token);
        media.writeZ = media.writeZ.map(token);
      }
    }
    if (detail.head) detail.head.keys = pairs(detail.head.keys);
    if (detail.expert) detail.expert.routes = pairs(detail.expert.routes);
  }
  for (const detail of details) tokensOf(detail, (id) => (ids.add(id), id));
  const vocab = await read(model, "vocab.json");
  const order = [...ids].sort((a, b) => a - b);
  const newId = new Map(order.map((old, i) => [old, i]));
  for (const detail of details) tokensOf(detail, (id) => newId.get(id));
  const smallVocab = order.map((old) => vocab[old]);
  await write(model, "vocab.json", smallVocab);

  // ---------- the media documents they name, renumbered into one block each
  for (const modality of index.media) {
    const shown = details.flatMap(({ poles }) => poles.flatMap(({ media }) => (media?.[modality] ? [media[modality]] : [])));
    const list = [...new Set(shown.flatMap(({ top }) => top.map(([doc]) => doc)))].sort((a, b) => a - b);
    const number = new Map(list.map((old, i) => [old, i]));
    for (const media of shown) media.top = media.top.map(([doc, act]) => [number.get(doc), act]);
    const blocks = new Map(), docs = [], pack = [], sample = MEDIA_BYTES[modality];
    for (const old of list) {
      const block = Math.floor(old / index.docBlock);
      if (!blocks.has(block)) blocks.set(block, await read(model, `media/${modality}/d${pad(block, 3)}.json`));
      const file = blocks.get(block), doc = { ...file.docs[old - file.first] };
      if (doc.h) {
        doc.h = [0, pack.length * sample.length, sample.length];
        pack.push(sample);
      }
      docs.push(doc);
    }
    await write(model, `media/${modality}/d000.json`, { first: 0, docs });
    await write(model, `media/${modality}/p000.bin`, Buffer.concat(pack));
  }
  if (index.media.length) await write(model, "media/credits.json", await read(model, "media/credits.json"));

  // ---------- the units' files
  const blockRows = Object.fromEntries(["head", "expert"].filter((site) => index.sites[site]).map((site) => [site, []]));
  for (const { site, folder, count, block, rows, list } of kept) {
    const pack = [], links = [];
    let at = 0;
    for (const { unit, signs, detail } of list) {
      const packed = deflateSync(JSON.stringify(detail));
      signs.forEach((record, sign) => {
        record.writeUInt16LE(0, 2);
        record.writeUInt32LE(at, DETAIL_AT);
        record.writeUInt32LE(packed.length, DETAIL_AT + 4);
        links.push([unit + sign * count, record]);
      });
      pack.push(packed);
      at += packed.length;
    }
    await write(model, `${folder}/units-00.bin`, Buffer.concat(pack));
    await write(model, `${folder}/links.json`, records(links));
    if (block) blockRows[site].push(...rows.values());
    else await write(model, `${folder}/rows.json`, { rows: Object.fromEntries(rows) });
  }
  for (const [site, rows] of Object.entries(blockRows)) await write(model, `${site}/rows.json`, { rows });
  for (const site of ["mlp", "ov", "qk", "k", "q"].filter((site) => index.sites[site])) {
    const { top, by } = await read(model, `${site}/scores.json`);
    await write(model, `${site}/scores.json`, { top, by });
  }
  const isKept = (site, layer, unit) => kept.some((of) => of.site === site && of.layer === layer && of.rows.has(unit));
  const { tokens: _, ...rest } = index;
  await write(model, "index.json", { ...rest, sites: Object.fromEntries(Object.entries(index.sites).map(([site, of]) =>
    [site, { ...of, easiest: of.easiest.filter((row) => isKept(site, row.layer, row.unit)) }])) });

  // The word index: the words that name a kept unit, each with only its kept units' postings, in one pack.
  let searched = 0;
  const words = MODELS[model].labelsFrom ? null : await read(model, "search/words.json");
  if (words) {
    const lines = words.forms.split("\n"), allForms = [], allShown = words.shown.split("\n");
    let before = "";
    for (const line of lines) allForms.push((before = before.slice(0, line.charCodeAt(0) - 48) + line.slice(1)));
    const numbers = new Set(kept.flatMap(({ site, layer, count, list }) => list.flatMap(({ unit, signs }) => signs.map((_, sign) => firstOf(site, layer) + unit + sign * count))));
    const forms = [], counts = [], shown = [], postings = [];
    for (let p = 0; p < words.packs.length; p += 1) {
      const raw = await bytes(model, `search/p${pad(p)}.bin`), all = new Uint32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
      let at = 0;
      for (let k = words.packs[p]; k < (words.packs[p + 1] ?? allForms.length); k += 1) {
        const mine = [...all.subarray(at, at + words.counts[k])].filter((x) => numbers.has(x % 2 ** 24));
        at += words.counts[k];
        if (!mine.length) continue;
        forms.push(allForms[k]);
        shown.push(allShown[k]);
        counts.push(mine.length);
        postings.push(...mine);
      }
    }
    searched = forms.length;
    await write(model, "search/words.json", { forms: frontCoded(forms), counts, shown: shown.join("\n"), packs: [0] });
    await write(model, "search/p00.bin", new Uint8Array(new Uint32Array(postings).buffer));
  }

  // terms.json: the kept tokens, and terms quoted in the kept labels.
  const terms = await read(model, "terms.json");
  const said = new Set(smallVocab.map((t) => t.trim()));
  const sides = details.flatMap(({ poles }) => poles.flatMap((pole) => (pole.key ? [pole, pole.key] : [pole])));
  const quoted = [
    ...details.flatMap(({ poles }) => poles.flatMap(({ labels }) => Object.values(labels).map(([text]) => text))),
    ...sides.flatMap(({ peaks, next, elsewhere }) => [...peaks, ...next, ...(elsewhere?.tokens ?? [])].map(([text]) => text)),
    ...kept.flatMap(({ block, rows }) => (block ? [] : [...rows.values()].flatMap(([plus, minus]) => [plus, minus]))),
  ].join("\n");
  await write(model, "terms.json", Object.fromEntries(Object.entries(terms).filter(([key]) => said.has(key) || quoted.includes(key))));

  console.log(`${model}: ${kept.map(({ site, layer, list }) => `L${layer} ${site} ${list.length}`).join(", ")}; ${order.length} tokens, ${searched} search words`);
}

/** The pruned pairs' links (scripts/neurons/lineage.py) of the kept MLP neurons, per file (a base reads its post-trained
 * model's): record number -> its bytes. The mock answers every other record with zeros, no counterpart. */
async function cutLineage() {
  const index = await read("lineage", "index.json").catch(() => null);
  if (!index) return console.log("lineage: not in the source, kept as it was");
  await rm(resolve(target, "lineage"), { recursive: true, force: true });
  const kept = new Map();
  for (const [model, { mlp }] of Object.entries(KEEP)) {
    const file = model.replace(/-base$/, "");
    if (!index.models[file]) continue;
    const at = kept.get(file) ?? kept.set(file, new Set()).get(file);
    for (const [layer, { units = [] }] of Object.entries(mlp)) for (const unit of units) at.add(Number(layer) * MODELS[model].shape[0].units.mlp + unit);
  }
  for (const [file, at] of kept) {
    const bin = await bytes("lineage", `${file}/mlp.bin`);
    await write("lineage", `${file}/mlp.json`, records([...at].sort((a, b) => a - b).map((i) => [i, bin.subarray(i * index.record, (i + 1) * index.record)])));
  }
}

for (const model of Object.keys(KEEP)) {
  await rm(resolve(target, model), { recursive: true, force: true });
  await cut(model);
}
await cutLineage();
