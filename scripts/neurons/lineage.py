"""Each unit's counterpart across a pruning, for the explorer: Qwen3-4B and Qwen3-0.6B are pruned from Qwen3-8B and
Qwen3-1.7B, and Qwen3.5-4B and Qwen3.5-0.8B from Qwen3.5-9B and Qwen3.5-2B (neuron-lens findings §20), so a unit of the
smaller model has a parent and one of the larger a child.

    python3 scripts/neurons/lineage.py <catalog> [<catalog> ...] catalog/lineage

It reads the ``lineage`` tables (neuron-lens's ``scripts/checks/lineage.py table``) of the eight post-trained models,
each from the first catalog folder that holds the model (a neuron-lens catalog, or a folder the Hub's tables were
downloaded into, ``<model>/mlp_neurons/lineage/L<l>.parquet``), and writes for each model ``<model>.bin`` (its MLP
neurons), ``<model>.ov.bin`` and ``<model>.qk.bin`` (its OV and QK neurons, where the release has their tables, from
``ov_neurons/lineage/`` and ``qk_neurons/lineage/``), with ``index.json`` (each model's side, its MLP neurons' layers
and width, and each other kind's units by layer under its internal key, ``attn`` or ``query``, with the status
counts). A file holds a record per unit, layer by layer, of ``RECORD`` bytes: the other model's unit
(uint16 little-endian, ``NONE`` where there is none) and its status (``STATUS``'s index, a byte), then a spare byte. A
layer holds as many records as the model has units there (``src/lib/ladder.json``'s profile, checked here), so the
explorer finds a unit's record from its shape alone (``loadLineage`` in ``src/lib/data.ts``). The pruned models'
records name a parent, their parents' a child. A pole maps to the same pole, and a base model has its post-trained
model's file, since post-training keeps the indices (``src/lib/models.ts`` pairs them). ``scripts/catalog/upload.sh
lineage`` puts the folder on R2 as a build of its own and names it in ``src/lib/catalog.json``'s ``lineage``, so no
model's build changes with it.
"""
import json
import re
import sys
from pathlib import Path

import pyarrow.parquet as pq

PAIRS = {"qwen3-4b": "qwen3-8b", "qwen3-0.6b": "qwen3-1.7b",  # pruned model: its parent
         "qwen3.5-4b": "qwen3.5-9b", "qwen3.5-0.8b": "qwen3.5-2b"}
STATUS = ("", "identified", "supported", "provisional", "near-silent", "cut")
RECORD, NONE = 4, 0xFFFF
# A kind of unit (by its key in index.json, as src/lib/data.ts names it): its tables' folder and its file's suffix.
KINDS = {"neurons": ("mlp_neurons", ""), "attn": ("ov_neurons", ".ov"), "query": ("qk_neurons", ".qk")}
LADDER = json.loads((Path(__file__).resolve().parents[2] / "src/lib/ladder.json").read_text())


def widths(model: str, kind: str, layers: int) -> list[int] | None:
    """Each layer's units of a kind as the explorer counts them (``attnAt``, ``queryAt``), or None where the ladder
    doesn't profile the model (Qwen3-8B's profile is the builder's own): its MLP neurons are then checked against
    themselves, layer by layer."""
    p = LADDER.get(model)
    if p is None:
        return None
    if kind == "neurons":
        return [p["mlp"]] * layers
    if kind == "attn":
        return p.get("attnLayers") or [p.get("attn", 0)] * layers
    return p.get("queryLayers") or [0] * layers


def records(folder: Path, side: str, expect: list[int] | None) -> tuple[bytes, dict, list[int]]:
    """A kind's file: each unit's ``side`` (parent or child) and its status, with the status counts and each layer's
    units. A layer without a table holds none."""
    tables = {int(re.fullmatch(r"L(\d+)\.parquet", path.name)[1]): path for path in folder.glob("L*.parquet")}
    layers = len(expect) if expect else max(tables) + 1
    out, counts, sizes = bytearray(), {}, []
    for layer in range(layers):
        if layer not in tables:
            sizes.append(0)
            continue
        t = pq.read_table(tables[layer], columns=[f"{side}_neuron", f"{side}_status", "pole"])
        plus = t.filter(t.column("pole").to_numpy() > 0)  # both poles of a unit share its counterpart
        units, statuses = plus.column(f"{side}_neuron").to_pylist(), plus.column(f"{side}_status").to_pylist()
        sizes.append(len(units))
        for n, s in zip(units, statuses):
            out += (NONE if n < 0 else n).to_bytes(2, "little") + bytes([STATUS.index(s), 0])
            counts[s] = counts.get(s, 0) + 1
    want = expect or [sizes[0]] * layers
    assert sizes == want, f"{folder}: {sizes} units by layer, the explorer expects {want}"
    return bytes(out), counts, sizes


def main():
    *catalogs, out = sys.argv[1:]
    catalogs, out = [Path(c).expanduser() for c in catalogs], Path(out)
    out.mkdir(parents=True, exist_ok=True)
    index = {"record": RECORD, "none": NONE, "status": list(STATUS), "pairs": PAIRS, "models": {}}
    for child, parent in PAIRS.items():
        for model, side in ((child, "parent"), (parent, "child")):
            home = next((c / model for c in catalogs if (c / model / "mlp_neurons" / "lineage").is_dir()), None)
            assert home, f"{model}: no lineage tables in {', '.join(map(str, catalogs))}"
            entry = index["models"][model] = {"side": side}
            for kind, (tables, suffix) in KINDS.items():
                folder = home / tables / "lineage"
                if not folder.is_dir():
                    continue
                layers = len(list((home / "mlp_neurons" / "lineage").glob("L*.parquet")))
                expect = widths(model, kind, layers)
                if expect is not None and not any(expect):  # the model's build has none of them yet: rerun once it has
                    print(f"{model} {kind}: tables, but none in its profile; skipped")
                    continue
                data, counts, sizes = records(folder, side, expect)
                (out / f"{model}{suffix}.bin").write_bytes(data)
                if kind == "neurons":  # an MLP neuron's record is at layer × mlp + neuron
                    entry.update(layers=len(sizes), mlp=sizes[0], counts=counts)
                else:  # past the layers before it, each as wide as the model's profile says
                    entry[kind] = {"layers": sizes, "counts": counts}
                print(f"{model} {kind}: {len(sizes)} layers, {sum(sizes):,} units, {len(data) / 1e6:.2f} MB; {side}: "
                      + ", ".join(f"{k or 'none'} {v:,}" for k, v in counts.items()))
    (out / "index.json").write_text(json.dumps(index, indent=1) + "\n")


if __name__ == "__main__":
    main()
