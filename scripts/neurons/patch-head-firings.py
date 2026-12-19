"""Patch ``heads/firings.parquet`` onto an already-published R2 catalog build without rebuilding its MLP neurons.

    python scripts/neurons/patch-head-firings.py <model_stem> <firings.parquet> [--r2-builds <r2_builds.json>] [--dry-run]

Reads the model's current R2 build manifest (from ``--r2-builds`` if present, else ``src/lib/catalog.json``),
fetches its ``vocab.json`` and existing ``heads/L*.json`` files from R2, adds ``stream`` and ``firings``
computed identically to ``build-neuron-catalog.py``, uploads only the modified ``heads/L*.json`` objects
and the new manifest to R2 via ``scripts/wrangler.sh``, and records the new build id in ``--r2-builds``
(or ``src/lib/catalog.json`` when ``--r2-builds`` is omitted).
"""
import argparse
import collections
import concurrent.futures
import hashlib
import json
import os
import subprocess
import sys
import tempfile
import unicodedata
from pathlib import Path

import numpy as np
import pyarrow.parquet as pq

ROOT = Path(__file__).resolve().parents[2]
LIB = ROOT / "src/lib"
CATALOG = json.loads((LIB / "catalog.json").read_text(encoding="utf-8"))
DEPTH = json.loads((LIB / "depth.json").read_text(encoding="utf-8"))
ORIGIN = CATALOG["origin"]
BUCKET = "neuron-lens-data"
CACHE = "public, max-age=31536000, immutable"

HUB = 0.03
LIMIT = {"primary": 24, "trusted": 12, "weak": 8}
HEAD_STREAM_READS = [
    "before_R_z", "before_R", "before_S_z", "before_S",
    "src_R_z", "src_R", "src_S_z", "src_S",
    "attn_R_z", "attn_R", "attn_S_z", "attn_S",
    "pred_z", "pred",
]


def stem(t: str) -> str:
    if t.startswith("\u0001"):
        return t
    k = t.strip().lower().lstrip("_-.").lstrip("/([")
    for suf in ("ing", "ed", "es", "s", "ly"):
        if k.endswith(suf) and len(k) - len(suf) >= 4:
            k = k[:-len(suf)]
            break
    return k[:-1] if k.endswith("e") and len(k) > 4 else k


def fetch_json(url: str):
    out = subprocess.check_output(["curl", "-fsSL", url])
    return json.loads(out.decode("utf-8"))


def mat(table, name, dtype=np.float32):
    col = table.column(name).combine_chunks()
    return col.flatten().to_numpy(zero_copy_only=False).astype(dtype).reshape(len(col), -1)


def read_header(order, primary, trusted):
    out = []
    for c in order:
        key = c.removesuffix("_z")
        out.append({"col": c, "trust": "primary" if key in primary else "trusted" if key in trusted else "weak"})
    return out


def head_stream_header(L: int, plan: dict):
    in_s = L <= plan["s_last"] or L == 0
    in_fams = (["before_S", "src_S"] + ([] if L == 0 else ["before_R", "src_R"])) if in_s else ["before_R", "src_R", "before_S", "src_S"]
    in_trusted = {"before_S", "src_S"} if in_s else {"before_R", "src_R"}
    ov = plan["heads_early_read"] if L <= plan["heads_early"] else "ov_R"
    attn_fams = ["attn_S", "attn_R"] if ov == "ov_S" else ["attn_R", "attn_S"]
    attn_trusted = {"attn_S"} if ov == "ov_S" else {"attn_R"}
    order = [c for f in [*in_fams, *attn_fams, "pred"] for c in (f"{f}_z", f)]
    return read_header(order, {"pred"}, in_trusted | attn_trusted | {"pred"})


def upload_r2(obj_key: str, file_path: Path) -> None:
    cmd = (
        f'source "{ROOT}/scripts/wrangler.sh" && require_account patch-head-firings && '
        f'for try in 1 2 3; do '
        f'  if wrangler r2 object put "{BUCKET}/{obj_key}" --file "{file_path}" '
        f'    --content-type "application/json; charset=utf-8" --cache-control "{CACHE}" --remote >/dev/null; then exit 0; fi; '
        f'  [ "$try" = 3 ] || sleep 30; '
        f'done; exit 1'
    )
    subprocess.run(["bash", "-euo", "pipefail", "-c", cmd], cwd=ROOT, check=True)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("model", help="model stem, e.g. qwen3-8b")
    ap.add_argument("firings", help="path to heads/firings.parquet")
    ap.add_argument("--r2-builds", default=None, help="optional r2_builds.json to read/update")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    model = args.model
    builds = dict(CATALOG["builds"])
    if args.r2_builds and Path(args.r2_builds).exists():
        builds |= json.loads(Path(args.r2_builds).read_text(encoding="utf-8"))
    if model not in builds:
        raise SystemExit(f"{model}: no existing R2 build in catalog.json or --r2-builds")
    old_build = builds[model]
    manifest = fetch_json(f"{ORIGIN}/{model}/{old_build}.json")
    vocab = fetch_json(f"{ORIGIN}/o/{manifest['vocab.json']}")
    stems = [stem(t) for t in vocab]
    V = len(vocab)
    plan = DEPTH[model]["plan"]

    def merged(ids, limit):
        order, count, first = [], collections.Counter(), {}
        for i in ids:
            k = stems[i] or vocab[i]
            if k not in count:
                if len(order) >= limit:
                    break
                first[k] = i
                order.append(k)
            count[k] += 1
        return [int(first[k]) if count[k] == 1 else [int(first[k]), count[k], 0] for k in order]

    tbl = pq.read_table(args.firings)
    layer = tbl.column("layer").to_numpy(zero_copy_only=False).astype(int)
    head = tbl.column("head").to_numpy(zero_copy_only=False).astype(int)
    n_firings = tbl.column("n_firings").to_numpy(zero_copy_only=False).astype(int)
    n = len(layer)

    f_ids, f_pct, f_hubs = {}, {}, {}
    for c in HEAD_STREAM_READS:
        f_ids[c] = mat(tbl, f"{c}_ids", np.int32)
        v = mat(tbl, f"{c}_val")
        with np.errstate(all="ignore"):
            m = np.nanmean(v[:, :8], axis=1)
        valid = ~np.isnan(m)
        p = np.zeros(n, np.int64)
        if valid.any():
            s = np.sort(m[valid])
            p[valid] = np.searchsorted(s, m[valid]) * 100 // len(s)
        f_pct[c] = p
        has_row = f_ids[c][:, 0] >= 0
        if c.endswith("_z") or not has_row.any():
            f_hubs[c] = np.zeros(V, bool)
        else:
            sub = f_ids[c][has_row]
            f_hubs[c] = np.bincount(sub[sub >= 0], minlength=V) / len(sub) >= HUB

    by_lh = {(int(layer[i]), int(head[i])): i for i in range(n)}
    head_paths = sorted(k for k in manifest if k.startswith("heads/L") and k.endswith(".json"))
    new_manifest = dict(manifest)

    with tempfile.TemporaryDirectory() as tmp:
        tmp_dir = Path(tmp)
        to_upload: list[tuple[str, Path]] = []

        def fetch_layer(path: str):
            return path, fetch_json(f"{ORIGIN}/o/{manifest[path]}")

        with concurrent.futures.ThreadPoolExecutor(max_workers=8) as ex:
            layer_files = list(ex.map(fetch_layer, head_paths))

        for path, obj in layer_files:
            L = int(obj["layer"])
            header = head_stream_header(L, plan)
            obj["stream"] = header
            for h_obj in obj["heads"]:
                i = by_lh[(L, int(h_obj["h"]))]
                srd = []
                for hd in header:
                    c = hd["col"]
                    toks = merged([int(x) for x in f_ids[c][i] if x >= 0 and not f_hubs[c][x]], LIMIT[hd["trust"]])
                    srd.append([int(f_pct[c][i]), toks])
                h_obj["stream"] = srd
                h_obj["firings"] = int(n_firings[i])
            raw = json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
            obj_name = hashlib.sha256(raw).hexdigest()[:20] + ".json"
            if new_manifest[path] != obj_name:
                out_file = tmp_dir / obj_name
                out_file.write_bytes(raw)
                to_upload.append((f"o/{obj_name}", out_file))
                new_manifest[path] = obj_name

        man_bytes = json.dumps(new_manifest, separators=(",", ":")).encode("utf-8")
        new_build = hashlib.sha256(man_bytes).hexdigest()[:12]
        print(f"patch {model}: {old_build} -> {new_build} ({len(to_upload)} updated head layer files)", flush=True)
        if args.dry_run:
            return
        with concurrent.futures.ThreadPoolExecutor(max_workers=8) as ex:
            list(ex.map(lambda pair: upload_r2(*pair), to_upload))
        man_file = tmp_dir / f"{new_build}.json"
        man_file.write_bytes(man_bytes)
        upload_r2(f"{model}/{new_build}.json", man_file)
        subprocess.run(["curl", "-fsS", "-o", "/dev/null", f"{ORIGIN}/{model}/{new_build}.json"], check=True)

        if args.r2_builds:
            p = Path(args.r2_builds)
            data = json.loads(p.read_text(encoding="utf-8")) if p.exists() else {}
            data[model] = new_build
            p.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
        else:
            cat_path = LIB / "catalog.json"
            cat = json.loads(cat_path.read_text(encoding="utf-8"))
            cat["builds"][model] = new_build
            cat_path.write_text(json.dumps(cat, indent=2) + "\n", encoding="utf-8")
        print(f"patched R2: {model} -> {new_build}", flush=True)


if __name__ == "__main__":
    main()
