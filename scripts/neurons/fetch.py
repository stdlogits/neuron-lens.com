"""Fetch a model's neuron-lens catalog from its home on the Hugging Face Hub, laid out as the builder reads it.

    HF_HUB_DISABLE_XET=1 python3 scripts/neurons/fetch.py <model> [<model> ...] [--layers 0,8,21] [--dry-run]

Writes ``.neuron-lens/hub/<model>/`` (gitignored): the tables the builder (``scripts/neurons/build``) reads, with
``layers.parquet`` and ``manifest.json``, which say what the model is (``bands.py`` takes its profile from them), and the
model's tokenizer under ``tokenizer/``, so a build reads the release and not a private copy:

    python3 -I scripts/neurons/build .neuron-lens/hub/<model> .neuron-lens/hub/<model>/tokenizer/tokenizer.json catalog <translations>

Each model's home is its family's dataset at ``main`` (neuron-lens splits the release by family, ``registry.homes``
there): ``stdlogits/neuron-lens-<family>``. Files already here as the Hub holds them are skipped, so a rerun resumes
and picks up a stage the box reran. Labels are left out unless ``--labels``: a model labelled on its own is built with
them, and one the pipeline gave its sibling's labels (a base model, OLMo 3's and Olmo Hybrid's other checkpoints) is built
without them and shows its sibling's (``labelsFrom`` in ``src/lib/models.ts``). OV and QK neurons' labels
come either way, as a K or Q neuron's do: the site lends a sibling's MLP neuron and head labels but reads attention's
neurons from the model's own build. A kind that isn't labelled yet has no such tables, and is built unlabelled.
"""
import argparse
import json
import os
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

os.environ.setdefault("HF_HUB_DISABLE_XET", "1")  # plain HTTP: the Xet path stalls on these links
from huggingface_hub import HfApi, hf_hub_download  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / ".neuron-lens/hub"
FAMILIES = ("qwen3.5", "qwen3", "gemma-4", "olmo-3", "olmo-hybrid", "olmicro", "pythia")  # qwen3.5 before qwen3
TABLES = ("acts", "drivers", "reads", "firings", "image", "audio")  # what the builder reads of a kind, labels apart
KINDS = {"mlp_neurons", "ov_neurons", "qk_neurons", "k_neurons", "q_neurons"}  # a file a layer


def family(model: str) -> str:
    return next(f for f in FAMILIES if model.startswith(f + "-"))


def home(model: str) -> str:
    """The dataset the model's catalog lives in, at ``main``."""
    return f"stdlogits/neuron-lens-{family(model)}"


def wanted(path: str, model: str, layers: set[int] | None, labels: bool) -> bool:
    parts = path.split("/")
    if parts[0] != model:
        return False
    match parts[1:]:
        case ["layers.parquet" | "manifest.json"] | ["graph", _] | ["tokens", "reads.parquet"]:
            return True
        case ["media", name]:
            return name.endswith("_docs.parquet")
        case ["mlp_neurons", name]:
            return name.endswith("_optimised.parquet")
        case [kind, table, name] if kind in KINDS:
            here = labels or kind != "mlp_neurons" if table == "labels" else table in TABLES
            return here and (layers is None or int(name[1:3]) in layers)
        case ["heads" | "experts" as kind, name]:
            return labels or name != "labels.parquet" if kind == "heads" else True
    return False


def fetch(model: str, layers: set[int] | None, labels: bool, dry: bool) -> None:
    repo = home(model)
    api = HfApi()
    files = [f for f in api.list_repo_tree(repo, repo_type="dataset", path_in_repo=model, recursive=True)
             if getattr(f, "size", None) is not None and wanted(f.path, model, layers, labels)]
    dest = OUT

    def current(f) -> bool:
        """Here as the Hub holds it: the download's recorded etag (an LFS file's sha256, else its git blob id) is the
        Hub's. A size check alone keeps a rerun's table when it happens to come out the same size."""
        meta = dest / ".cache/huggingface/download" / f"{f.path}.metadata"
        if not (dest / f.path).exists() or not meta.exists():
            return False
        lines = meta.read_text().splitlines()
        return len(lines) > 1 and lines[1] == (f.lfs.sha256 if f.lfs else f.blob_id)

    todo = [f for f in files if not current(f)]
    total = sum(f.size for f in files) / 1e9
    print(f"{model}: {repo}, {len(files)} files, {total:.2f} GB, {len(todo)} to fetch "
          f"({sum(f.size for f in todo) / 1e9:.2f} GB)", flush=True)
    if dry:
        return

    def get(f):
        hf_hub_download(repo, f.path, repo_type="dataset", local_dir=dest)
        return f.path

    with ThreadPoolExecutor(8) as pool:
        for i, path in enumerate(pool.map(get, todo), 1):
            print(f"  [{i}/{len(todo)}] {path}", flush=True)
    tok, hub = dest / model / "tokenizer", json.loads((dest / model / "manifest.json").read_text())["model"]
    for name in ("tokenizer.json", "tokenizer_config.json"):
        try:
            hf_hub_download(hub, name, local_dir=tok)
        except Exception as error:  # noqa: BLE001: a model without a tokenizer_config.json still builds
            print(f"  {name}: {error}", file=sys.stderr)
    print(f"{model}: done", flush=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("models", nargs="+")
    ap.add_argument("--layers", default=None, help="comma-separated layers of neurons; default all")
    ap.add_argument("--labels", action="store_true", help="also the labels tables")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()
    layers = {int(x) for x in args.layers.split(",")} if args.layers else None
    for model in args.models:
        fetch(model, layers, args.labels, args.dry_run)


if __name__ == "__main__":
    main()
