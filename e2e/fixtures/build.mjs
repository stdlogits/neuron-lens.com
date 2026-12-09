// Cuts the e2e mock catalog (e2e/fixtures/catalog/<model>/) from the real one in catalog/: the few
// units the specs visit, with everything they name and nothing else. Run it again when the catalog's
// format changes or the specs need another unit:
//
//   node e2e/fixtures/build.mjs [catalog]
//
// What it keeps, per model (KEEP below): some of the easiest neurons of a layer, deep-linked neurons
// (with their layer's All list cut to them and the layer's top few), and some heads of a layer. Token
// ids are renumbered into a small vocab.json, the word index (search/) and terms.json keep only what names a
// kept unit or token, and media documents are renumbered into one block. A base model that borrows its
// post-trained model's labels and search (src/lib/models.ts labelsFrom) keeps no word index. Media bytes are made up (a 1 × 1
// WebP, two frames of silent MP3, one copy for each shown document, since the page keys a tile by
// where its bytes are) so no collection's images or sounds are copied into the repository.
// scores.json isn't written: one byte per neuron is ~1 MB a model, so catalog.mjs makes it up. Nor is
// graph.bin, a fixed-width record for every pole (tens of MB): graph.json keeps the kept units' records,
// and catalog.mjs answers for any other with a blank one. Their detail goes in one small units pack.

import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync, inflateSync } from "node:zlib";

const here = dirname(fileURLToPath(import.meta.url));
const source = resolve(process.argv[2] ?? resolve(here, "../../catalog"));
const target = resolve(here, "catalog");

/** easiest: layer -> how many of its easiest neurons; neurons: [layer, neuron] deep links; heads: layer -> how many, plus named ones. */
const KEEP = {
  // Each also keeps the About page's specimens (src/pages/about/specimens.ts): the owl neuron and the
  // British-spellings head of Qwen3-8B; Gemma 4's Apple neuron, groups head and induction head. And the
  // units the specs name, whatever their rank: "miami" in n3908 and n6321, 罚款 in n6321, n9658's sounds.
  "qwen3-8b": { easiest: { 8: 6 }, neurons: [[8, 344], [8, 3908], [8, 6321]], allTop: 2, heads: { 20: { top: 4, named: [17] }, 31: { top: 0, named: [0] } } },
  "gemma-4-12b": { easiest: { 23: 4 }, neurons: [[33, 12225], [14, 8313], [23, 9658]], allTop: 2, heads: { 27: { top: 0, named: [4] }, 28: { top: 4, named: [6] }, 35: { top: 1, named: [14] } } },
  // Qwen3.5-9B, the home page: its starting layer's easiest neurons.
  "qwen3.5-9b": { easiest: { 7: 4 }, neurons: [], allTop: 2, heads: {} },
  // Qwen3-8B's base, shown with Qwen3-8B's labels: the owl neuron and the British-spellings head.
  "qwen3-8b-base": { easiest: {}, neurons: [[8, 344]], allTop: 1, heads: { 31: { top: 0, named: [0] } } },
};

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

/** The records of graph.json: record number -> its bytes. */
const records = (wire, list) => ({ wire, records: Object.fromEntries(list.map(([at, record]) => [at, record.toString("base64")])) });

async function cut(model) {
  const keep = KEEP[model];
  const index = await read(model, "index.json");
  const { headsPerLayer: heads, neuronsPerLayer: mlp, wire, headWire } = index;

  // ---------- which neurons
  const easiest = new Map(); // old index.neurons position -> row
  for (const [layer, count] of Object.entries(keep.easiest)) {
    const rows = index.neurons.map((row, i) => [i, row]).filter(([, row]) => row[0] === Number(layer)).sort((a, b) => b[1][4] - a[1][4]).slice(0, count);
    for (const [i, row] of rows) easiest.set(i, row);
  }
  for (const [layer, neuron] of keep.neurons) {
    const i = index.neurons.findIndex((row) => row[0] === layer && row[1] === neuron);
    if (i >= 0) easiest.set(i, index.neurons[i]);
  }
  const positions = [...easiest.keys()].sort((a, b) => a - b);
  const newPosition = new Map(positions.map((old, i) => [old, i]));

  /** layer -> Set of neurons with details. */
  const detailed = new Map();
  const want = (layer, n) => (detailed.get(layer) ?? detailed.set(layer, new Set()).get(layer)).add(n);
  for (const i of positions) want(easiest.get(i)[0], easiest.get(i)[1]);
  for (const [layer, n] of keep.neurons) want(layer, n);

  // Each such layer's All list: its kept neurons and its top few.
  const layerRows = new Map();
  for (const layer of detailed.keys()) {
    const all = (await read(model, `neurons/L${pad(layer)}/index.json`)).neurons;
    for (const row of [...all].sort((a, b) => b[3] - a[3]).slice(0, keep.allTop)) want(layer, row[0]);
    layerRows.set(layer, all.filter((row) => detailed.get(layer).has(row[0])));
  }

  // ---------- details, collecting the token ids and media documents they name
  const ids = new Set();
  const docs = { image: new Set(), audio: new Set() };
  const token = (t) => ids.add(typeof t === "number" ? t : t[0]);
  const readLists = (pole) => [pole.reads, pole.orth, pole.stream ?? []];
  const units = new Map(); // layer -> [{ neuron, plus record, minus record }]
  for (const [layer, wanted] of detailed) {
    const graph = await bytes(model, `neurons/L${pad(layer)}/graph.bin`);
    const packs = new Map();
    const kept = [];
    for (const n of [...wanted].sort((a, b) => a - b)) {
      const plus = Buffer.from(graph.subarray(n * wire, (n + 1) * wire));
      const minus = Buffer.from(graph.subarray((n + mlp) * wire, (n + mlp + 1) * wire));
      const [pack, offset, length] = [plus[2], plus.readUInt32LE(4), plus.readUInt32LE(8)];
      if (!packs.has(pack)) packs.set(pack, await bytes(model, `neurons/L${pad(layer)}/units-${pad(pack)}.bin`));
      const neuron = JSON.parse(inflateSync(packs.get(pack).subarray(offset, offset + length)).toString("utf8"));
      for (const pole of neuron.poles) {
        for (const list of readLists(pole)) for (const [, tokens] of list) tokens.forEach(token);
        for (const [t] of pole.drivers) ids.add(t);
        for (const [modality, media] of Object.entries(pole.media ?? {})) {
          media.write.forEach(token);
          media.writeZ.forEach(token);
          for (const [doc] of media.top) docs[modality].add(doc);
        }
      }
      kept.push({ neuron, plus, minus });
    }
    units.set(layer, kept);
  }
  const headGraph = await bytes(model, "heads/graph.bin");
  const headRows = (await read(model, "heads/index.json")).heads;
  const keptHeads = new Set();
  const headFiles = new Map();
  for (const [layer, { top, named }] of Object.entries(keep.heads)) {
    const rows = headRows.filter((row) => row[0] === Number(layer)).sort((a, b) => b[10] - a[10]);
    const chosen = new Set([...rows.slice(0, top).map((row) => row[1]), ...named]);
    for (const h of chosen) keptHeads.add(Number(layer) * heads + h);
    const file = await read(model, `heads/L${pad(Number(layer))}.json`);
    file.heads = file.heads.filter((head) => chosen.has(head.h));
    for (const head of file.heads) {
      for (const [, tokens] of head.reads) tokens.forEach(token);
      head.outRz.forEach(token);
      for (const [t] of [...head.drivers, ...head.keys]) ids.add(t);
    }
    headFiles.set(`heads/L${pad(Number(layer))}.json`, file);
  }

  // ---------- renumber tokens
  const vocab = await read(model, "vocab.json");
  const order = [...ids].sort((a, b) => a - b);
  const newId = new Map(order.map((old, i) => [old, i]));
  const retoken = (t) => (typeof t === "number" ? newId.get(t) : [newId.get(t[0]), t[1], t[2]]);
  const repair = ([t, value]) => [newId.get(t), value];

  // ---------- renumber media documents into one block each
  const docNumber = {};
  const mediaDocs = {};
  for (const modality of index.media) {
    const list = [...docs[modality]].sort((a, b) => a - b);
    docNumber[modality] = new Map(list.map((old, i) => [old, i]));
    const blocks = new Map();
    mediaDocs[modality] = [];
    const bytes = MEDIA_BYTES[modality];
    const pack = [];
    for (const old of list) {
      const block = Math.floor(old / index.docBlock);
      if (!blocks.has(block)) blocks.set(block, await read(model, `media/${modality}/d${pad(block, 3)}.json`));
      const file = blocks.get(block);
      const doc = { ...file.docs[old - file.first] };
      if (doc.h) {
        doc.h = [0, pack.length * bytes.length, bytes.length];
        pack.push(bytes);
      }
      mediaDocs[modality].push(doc);
    }
    await write(model, `media/${modality}/d000.json`, { first: 0, docs: mediaDocs[modality] });
    await write(model, `media/${modality}/p000.bin`, Buffer.concat(pack));
  }
  if (index.media.length) await write(model, "media/credits.json", await read(model, "media/credits.json"));

  // ---------- write
  for (const [layer, kept] of units) {
    const pack = [];
    let at = 0;
    const list = [];
    for (const { neuron, plus, minus } of kept) {
      for (const pole of neuron.poles) {
        const relist = (reads) => reads.map(([pct, tokens]) => [pct, tokens.map(retoken)]);
        pole.reads = relist(pole.reads);
        pole.orth = relist(pole.orth);
        if (pole.stream) pole.stream = relist(pole.stream);
        pole.drivers = pole.drivers.map(repair);
        for (const [modality, media] of Object.entries(pole.media ?? {})) {
          media.write = media.write.map(retoken);
          media.writeZ = media.writeZ.map(retoken);
          media.top = media.top.map(([doc, act]) => [docNumber[modality].get(doc), act]);
        }
      }
      const packed = deflateSync(JSON.stringify(neuron));
      for (const record of [plus, minus]) {
        record[2] = 0;
        record.writeUInt32LE(at, 4);
        record.writeUInt32LE(packed.length, 8);
      }
      list.push([neuron.n, plus], [neuron.n + mlp, minus]);
      pack.push(packed);
      at += packed.length;
    }
    await write(model, `neurons/L${pad(layer)}/units-00.bin`, Buffer.concat(pack));
    await write(model, `neurons/L${pad(layer)}/graph.json`, records(wire, list));
  }
  await write(model, "heads/graph.json", records(headWire, [...keptHeads].sort((a, b) => a - b).map((id) => [id, Buffer.from(headGraph.subarray(id * headWire, (id + 1) * headWire))])));
  for (const [path, file] of headFiles) {
    for (const head of file.heads) {
      head.reads = head.reads.map(([pct, tokens]) => [pct, tokens.map(retoken)]);
      head.outRz = head.outRz.map(retoken);
      head.drivers = head.drivers.map(repair);
      head.keys = head.keys.map(repair);
    }
    await write(model, path, file);
  }
  for (const [layer, rows] of layerRows) await write(model, `neurons/L${pad(layer)}/index.json`, { layer, neurons: rows });
  await write(model, "index.json", { ...index, neurons: positions.map((i) => easiest.get(i)) });
  await write(model, "heads/index.json", { heads: headRows.filter((row) => keptHeads.has(row[0] * heads + row[1])) });
  const smallVocab = order.map((old) => vocab[old]);
  await write(model, "vocab.json", smallVocab);

  // The word index: the words that name a kept unit, each with only its kept units' postings, in one pack.
  const forms = [];
  const counts = [];
  const shown = [];
  const kept = [];
  const words = await read(model, "search/words.json").catch(() => null);
  if (words) {
    const lines = words.forms.split("\n");
    const allForms = [];
    let before = "";
    for (const line of lines) allForms.push((before = before.slice(0, line.charCodeAt(0) - 48) + line.slice(1)));
    const allShown = words.shown.split("\n");
    const keptPoles = new Set([...detailed].flatMap(([layer, set]) => [...set].flatMap((n) => [layer * 2 * mlp + n, layer * 2 * mlp + mlp + n])));
    const ID = (1 << 22) - 1, HEAD = 1 << 22;
    for (let p = 0; p < words.packs.length; p += 1) {
      const raw = await bytes(model, `search/p${pad(p)}.bin`);
      const postings = new Uint32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4);
      let at = 0;
      for (let k = words.packs[p]; k < (words.packs[p + 1] ?? allForms.length); k += 1) {
        const mine = [...postings.subarray(at, at + words.counts[k])].filter((x) => (x & HEAD ? keptHeads.has(x & ID) : keptPoles.has(x & ID)));
        at += words.counts[k];
        if (!mine.length) continue;
        forms.push(allForms[k]);
        shown.push(allShown[k]);
        counts.push(mine.length);
        kept.push(...mine);
      }
    }
    await write(model, "search/words.json", { forms: frontCoded(forms), counts, shown: shown.join("\n"), packs: [0] });
    await write(model, "search/p00.bin", new Uint8Array(new Uint32Array(kept).buffer));
  }

  // terms.json: the kept tokens, and terms quoted in the kept labels.
  const terms = await read(model, "terms.json");
  const tokens = new Set(smallVocab.map((t) => t.trim()));
  const labels = [...units.values()].flat().flatMap(({ neuron }) => neuron.poles.flatMap((p) => [p.label.fires, p.label.writes, ...p.peaks.map(([t]) => t), ...p.next.map(([t]) => t)]))
    .concat([...headFiles.values()].flatMap((file) => file.heads.flatMap((h) => [h.label.fires, h.label.attends, h.label.writes, ...h.peaks.map(([t]) => t), ...h.sources.map(([t]) => t)])))
    .concat(positions.flatMap((i) => [easiest.get(i)[2], easiest.get(i)[3]]))
    .join("\n");
  const keptTerms = Object.fromEntries(Object.entries(terms).filter(([key]) => tokens.has(key) || labels.includes(key)));
  await write(model, "terms.json", keptTerms);

  console.log(`${model}: ${positions.length} easiest, ${[...detailed.values()].reduce((s, set) => s + set.size, 0)} detailed neurons, ${keptHeads.size} heads, ${order.length} tokens, ${forms.length} search words, ${Object.keys(keptTerms).length} terms${index.media.length ? `, ${index.media.map((m) => `${mediaDocs[m].length} ${m}`).join(", ")}` : ""}`);
}

/** The pruned pairs' links (scripts/neurons/lineage.py) of the deep-linked neurons, per file (a base reads its
 * post-trained model's): record number -> its bytes. The mock answers every other record with zeros, no counterpart. */
async function cutLineage() {
  let index;
  try { index = JSON.parse(await readFile(resolve(source, "lineage", "index.json"), "utf8")); } catch { return; }
  const kept = new Map();
  for (const [model, keep] of Object.entries(KEEP)) {
    const file = model.replace(/-base$/, "");
    if (!index.models[file]) continue;
    if (!kept.has(file)) kept.set(file, new Set());
    for (const [layer, n] of keep.neurons) kept.get(file).add(layer * index.models[file].mlp + n);
  }
  for (const [file, at] of kept) {
    const bin = await readFile(resolve(source, "lineage", `${file}.bin`));
    await write("lineage", `${file}.json`, records(index.record, [...at].sort((a, b) => a - b).map((i) => [i, bin.subarray(i * index.record, (i + 1) * index.record)])));
  }
}

await rm(target, { recursive: true, force: true });
for (const model of Object.keys(KEEP)) await cut(model);
await cutLineage();
