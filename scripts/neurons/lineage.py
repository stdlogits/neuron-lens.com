"""Each unit's counterpart across a pruning, for the explorer: Qwen3-4B and Qwen3-0.6B are pruned from Qwen3-8B and
Qwen3-1.7B, and Qwen3.5-4B and Qwen3.5-0.8B from Qwen3.5-9B and Qwen3.5-2B (neuron-lens findings §20), so a unit of the
smaller model has a parent and one of the larger a child.

    python3 scripts/neurons/lineage.py <catalog> [<catalog> ...] catalog/lineage

It reads the ``lineage`` tables (neuron-lens's ``scripts/checks/lineage.py --parts table``) of the eight post-trained
models, each from the first catalog folder that holds the model (a neuron-lens catalog, or a folder the Hub's tables were
downloaded into), and writes a file a model and kind of neuron, ``<model>/<site>.bin``, where the release has the kind's
tables, with ``index.json``: the pairs, each model's side of its pair and its kinds, and the status counts. A file holds a
record per neuron, layer by layer, of ``RECORD`` bytes: the other model's neuron (uint16 little-endian, ``NONE`` where
there is none) and its status (``STATUS``'s index, a byte), then a spare byte. A layer holds as many records as the model
has neurons of the kind there (``src/lib/ladder.json``'s profile, checked here), so the explorer finds one from its shape
alone (``loadLineage`` in ``src/lib/data.ts``); a layer whose neurons are synthetic, each model's fitted apart, holds blank ones.
The pruned models' records name a parent, their parents' a child. A pole maps to the same pole, and a base model has its
post-trained model's file, since post-training keeps the indices (``src/lib/models.ts`` pairs them).
``scripts/catalog/upload.sh lineage`` puts the folder on R2 as a build of its own and names it in
``src/lib/catalog.json``'s ``lineage``, so no model's build changes with it.
"""
import json
import sys
from pathlib import Path

import pyarrow.parquet as pq

PAIRS = {"qwen3-4b": "qwen3-8b", "qwen3-0.6b": "qwen3-1.7b",  # pruned model: its parent
         "qwen3.5-4b": "qwen3.5-9b", "qwen3.5-0.8b": "qwen3.5-2b"}
STATUS = ("", "identified", "supported", "provisional", "near-silent", "cut")
RECORD, NONE = 4, 0xFFFF
LADDER = json.loads((Path(__file__).resolve().parents[2] / "src/lib/ladder.json").read_text())


def widths(model: str, site: str) -> list[tuple[int, bool]]:
    """Each layer's neurons of a kind, and whether they are synthetic."""
    profile = LADDER[model]
    if site == "mlp":
        return [(profile["mlp"], False)] * len(profile["layers"])
    at = [profile["shapes"][letter] for letter in profile["layers"]]
    return [(shape[site][0] * shape[site][1] if site in shape else 0, site in shape.get("synthetic", ())) for shape in at]


def records(folder: Path, side: str, expect: list[tuple[int, bool]]) -> tuple[bytes, dict]:
    """A kind's file: each neuron's ``side`` (parent or child) and its status, with the status counts."""
    out, counts = bytearray(), {}
    for layer, (n, synthetic) in enumerate(expect):
        if synthetic:
            out += (NONE.to_bytes(2, "little") + bytes(2)) * n
        elif n:
            t = pq.read_table(folder / f"L{layer:02d}.parquet", columns=[f"{side}_unit", f"{side}_status", "pole"])
            plus = t.filter(t.column("pole").to_numpy() > 0)  # both poles share its counterpart
            assert plus.num_rows == n, f"{folder} L{layer}: {plus.num_rows} neurons, the explorer expects {n}"
            for other, status in zip(plus.column(f"{side}_unit").to_pylist(), plus.column(f"{side}_status").to_pylist()):
                out += (NONE if other < 0 else other).to_bytes(2, "little") + bytes([STATUS.index(status), 0])
                counts[status] = counts.get(status, 0) + 1
    return bytes(out), counts


def main():
    *catalogs, out = sys.argv[1:]
    catalogs, out = [Path(c).expanduser() for c in catalogs], Path(out)
    out.mkdir(parents=True, exist_ok=True)
    index = {"record": RECORD, "none": NONE, "status": list(STATUS), "pairs": PAIRS, "models": {}}
    for child, parent in PAIRS.items():
        for model, side in ((child, "parent"), (parent, "child")):
            home = next((c / model for c in catalogs if (c / model / "mlp_neurons" / "lineage").is_dir()), None)
            assert home, f"{model}: no lineage tables in {', '.join(map(str, catalogs))}"
            sites = {}
            for site in ("mlp", "ov", "qk"):
                if (folder := home / f"{site}_neurons" / "lineage").is_dir():
                    data, sites[site] = records(folder, side, widths(model, site))
                    (out / model).mkdir(exist_ok=True)
                    (out / model / f"{site}.bin").write_bytes(data)
                    print(f"{model} {site}: {len(data) // RECORD:,} neurons' {side}, {sites[site]}")
            index["models"][model] = {"side": side, "sites": sites}
    (out / "index.json").write_text(json.dumps(index, separators=(",", ":")))


if __name__ == "__main__":
    main()
