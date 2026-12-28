"""Build a model's catalog for the explorer from its neuron-lens v4 catalog.

    uv run --no-project --with pyarrow --with numpy --with 'tokenizers>=1' python -I \\
        scripts/neurons/build <catalog dir> <tokenizer.json> catalog [translations.jsonl,...]

The catalog dir is a model's released tables as ``scripts/neurons/fetch.py`` downloads them
(``.neuron-lens/hub/<model>``, its ``tokenizer/tokenizer.json`` the tokenizer), whose name picks the model's profile in
``src/lib/ladder.json`` and its reading plan in ``src/lib/depth.json`` (``bands.py`` writes both). The files go to
``<out dir>/<model>/``, which the dev server serves as ``/data/<model>/`` and ``scripts/catalog/upload.sh`` puts on R2.
``scripts/catalog/FORMAT.md`` says what each holds; ``src/lib/data.ts`` reads them, so the three change together, and the
e2e catalogs with them (``node e2e/fixtures/build.mjs``).

Every kind of unit goes through the same steps: ``shape`` counts and numbers the units, ``headers`` applies the reading plan,
``links`` turns the graph round to each unit, ``units`` writes a layer of neurons, ``blocks`` the heads and experts,
``search`` the word index. Everything a page would otherwise compute is baked in: decoded tokens, the hub filter, merged
variants, percentiles, which reads to trust at each depth, the tokens two lenses (or a lens and a measurement) agree on, and
the translations from ``translate.py`` (every run's ``translations.jsonl``, comma-separated: a term means the same
whichever model's run translated it). A kind without labels builds unlabelled: titles from its tokens, no easiest, and only
its heads, and K and Q neurons that fire on a token, among the word index.

``NEURON_LAYERS=8,21`` builds only those layers (for development); ``BUILD_JOBS`` how many at once (6)."""
import base64
import collections
import multiprocessing
import os
import shutil

import blocks
import links
import media
import numpy as np
import pyarrow.parquet as pq
import search
import shape
import units
from shape import LAYERS, MODEL, NEURONS, ONLY, OUT, PROFILE, SITES, units_at
from words import TERMS, TOKS, col, encoded, hubs_of, mat, merged

TOKEN_BLOCK = 512  # tokens to a block file, by id
TOKEN_READS = {"write_R": 24, "write_R_z": 12, "read_S": 24, "read_S_z": 12}  # a token's embedding row read forward, its unembedding row read back (§28)


def tokens():
    """``tokens/index.json``: the kept tokens by how often they're seen, with their counts; ``tokens/b<bbb>.json``:
    ``TOKEN_BLOCK`` ids to a file, each kept one as [id, count, write_R, write_R_z, read_S, read_S_z]."""
    file = f"{shape.CATALOG}/tokens/reads.parquet"
    if not os.path.exists(file):
        return None
    t = pq.read_table(file, columns=["token", "count", *[f"{c}_ids" for c in TOKEN_READS]])
    ids = {c: mat(t, f"{c}_ids", np.int32) for c in TOKEN_READS}
    hubs = {c: None if c.endswith("_z") else hubs_of(ids[c]) for c in TOKEN_READS}
    token, count = col(t, "token").astype(int), col(t, "count").astype(int)
    by_block = collections.defaultdict(list)
    for i in range(len(token)):
        lists = {c: merged([int(x) for x in ids[c][i] if x >= 0 and (hubs[c] is None or not hubs[c][x])], limit=n) for c, n in TOKEN_READS.items()}
        fams = [{k for _, _, k in lists[c] if k and not k.startswith("\u0001")} for c in ("write_R", "read_S")]
        by_block[int(token[i]) // TOKEN_BLOCK].append([int(token[i]), int(count[i]), *[encoded(x, fams[0] & fams[1]) for x in lists.values()]])
    for b, entries in by_block.items():
        units.dump({"first": b * TOKEN_BLOCK, "tokens": entries}, f"{OUT}/tokens/b{b:03d}.json")
    order = np.lexsort((token, -count))
    units.dump({"ids": token[order].tolist(), "counts": count[order].tolist(), "block": TOKEN_BLOCK}, f"{OUT}/tokens/index.json")
    print(f"tokens: {len(token)} kept, {len(by_block)} blocks", flush=True)
    return {"kept": len(token), "block": TOKEN_BLOCK}


def scores(site, by_layer, labelled):
    """``<site>/scores.json``: how strongly the atlas draws each unit, a byte each, base64 a layer, and the score 255 stands for."""
    top = max((float(res["scores"].max()) for res in by_layer.values()), default=0.0)

    def encode(L):
        if L not in by_layer:
            return base64.b64encode(bytes(units_at(site, L))).decode()  # a layer not built yet draws dark
        s = np.maximum(by_layer[L]["scores"], 0)
        return base64.b64encode(np.clip(np.round(255 * (s / top) ** 0.8) if top > 0 else s, 0, 255).astype(np.uint8).tobytes()).decode()
    units.dump({"top": round(top, 4), "by": "labels" if labelled else "firings", "layers": [encode(L) for L in range(LAYERS)]}, f"{OUT}/{site}/scores.json")


def labelled(site):
    """Whether any layer's units of a kind have labels (a labelled kind can still leave a unit without)."""
    return any(units.Labels(t, t.num_rows).any() for L in range(LAYERS) if (t := units.read(site, "labels", L)) is not None)


def task(job):
    return units.layer(*job)


def main():
    shape.check_ladder()
    os.makedirs(OUT, exist_ok=True)
    shutil.rmtree(links.SCRATCH, ignore_errors=True)
    os.makedirs(links.SCRATCH)
    has = [site for site in SITES if shape.UNITS[SITES.index(site)].any()]
    neurons = [site for site in NEURONS if site in has]
    known = {site: labelled(site) for site in neurons}
    # Six layers at once; fewer (BUILD_JOBS) where a layer is large: a mixture of experts' takes 7-8 times a dense 14B's.
    with multiprocessing.get_context("fork").Pool(int(os.environ.get("BUILD_JOBS", 6))) as pool:
        pool.map(links.spread, range(LAYERS), chunksize=1)
        jobs = [(site, L, known[site]) for site in neurons for L in ONLY if units_at(site, L)]
        done = dict(zip([(site, L) for site, L, _ in jobs], pool.map(task, jobs, chunksize=1)))
    whole = {site: blocks.build(site) for site in ("head", "expert") if site in has}
    shutil.rmtree(links.SCRATCH)
    media.documents()
    shared, sites, words = blocks.shared_gates(), {}, []
    for site in neurons:
        by_layer = {L: res for L in ONLY if (res := done.get((site, L)))}
        if not by_layer:
            continue
        scores(site, by_layer, known[site])
        if site == "mlp":
            for L, gate in shared.items():
                if L in by_layer:
                    by_layer[L]["meta"]["shared"] = gate
        sites[site] = {"labelled": known[site], "easiest": [row for L in by_layer for row in by_layer[L]["easiest"]],
                       "layers": [by_layer[L]["meta"] if L in by_layer else None for L in range(LAYERS)]}
        words += [res["postings"] for res in by_layer.values()]
    for site, res in whole.items():
        if res:
            sites[site] = {"labelled": res["labelled"], "easiest": [], "layers": res["layers"]}
            words.append(res["postings"])
    search.write(words)
    kept = tokens()
    units.dump(TERMS, f"{OUT}/terms.json")
    units.dump(TOKS, f"{OUT}/vocab.json")
    units.dump({"format": 5, "id": MODEL, "model": PROFILE["name"], "labelled": bool(known.get("mlp")), "media": PROFILE.get("media", []), "docBlock": media.DOC_BLOCK,
                "relations": links.RELATIONS, **({"tokens": kept} if kept else {}), "sites": sites}, f"{OUT}/index.json")


if __name__ == "__main__":
    main()
