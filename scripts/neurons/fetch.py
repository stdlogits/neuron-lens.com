"""Fetch a model's neuron-lens catalog from its home on the Hugging Face Hub, laid out as the builder reads it.

    HF_HUB_DISABLE_XET=1 python3 scripts/neurons/fetch.py <model> [<model> ...] [--layers 0,8,21] [--dry-run]

Writes ``.neuron-lens/hub/<model>/`` (gitignored): the tables ``build-neuron-catalog.py`` reads (``mlp_neurons/``,
``ov_neurons/``, ``qk_neurons/``, ``k_neurons/``, ``q_neurons/``, ``heads/``, ``experts/``, ``tokens/``, Gemma 4's media tables) and the model's tokenizer under
``tokenizer/``, so a build reads the release and not a private copy:

    python3 scripts/neurons/build-neuron-catalog.py .neuron-lens/hub/<model> .neuron-lens/hub/<model>/tokenizer/tokenizer.json catalog <translations>

Each model's home is its family's dataset at ``main`` (neuron-lens 3.0 splits the release by family, ``arch.homes``
there): ``stdlogits/neuron-lens-<family>``. Files already here as the Hub holds them are skipped, so a rerun resumes
and picks up a stage the box reran. Labels are left out unless ``--labels``: a model labelled on its own is built with
them, and one the pipeline gave its sibling's labels (a base model, OLMo 3's and Olmo Hybrid's other checkpoints) is built
without them and shows its sibling's (``labelsFrom`` in ``src/lib/models.ts``). OV neurons' and QK neurons' labels
come either way: the site lends a sibling's MLP neuron and head labels but reads OV neurons and QK neurons from the
model's own build, so the label tables the pipeline copied from its sibling give them their titles and legibility. A
model whose QK neurons aren't labelled yet has no such tables, and builds them unlabelled.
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
# What the builder reads (build-neuron-catalog.py). Media tables are Gemma 4's.
TABLES = ("acts", "drivers", "reads", "firings", "edges", "sources", "image", "audio")
HUB_IDS = {"qwen3-8b": "Qwen/Qwen3-8B", "gemma-4-12b": "google/gemma-4-12B"}


def family(model: str) -> str:
    return next(f for f in FAMILIES if model.startswith(f + "-"))


def home(model: str) -> str:
    """The dataset the model's catalog lives in, at ``main``."""
    return f"stdlogits/neuron-lens-{family(model)}"


def hub_id(model: str) -> str:
    ladder = json.loads((ROOT / "src/lib/ladder.json").read_text())
    return HUB_IDS.get(model) or ladder[model]["hub"]


def wanted(path: str, model: str, layers: set[int] | None, labels: bool) -> bool:
    parts = path.split("/")
    if parts[0] != model or len(parts) < 3:
        return False
    kind, rest = parts[1], parts[2:]
    if kind in ("mlp_neurons", "ov_neurons", "qk_neurons", "k_neurons", "q_neurons"):
        table = rest[0]
        if table == "labels":
            return labels or kind != "mlp_neurons"
        if len(rest) == 1:  # mlp_neurons/<modality>_optimised.parquet
            return rest[0].endswith("_optimised.parquet")
        if table not in TABLES:
            return False
        return layers is None or int(rest[1][1:3]) in layers
    if kind == "heads":
        return labels or not rest[0].startswith("labels")
    return kind in ("experts", "tokens", "media")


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
    tok = dest / model / "tokenizer"
    for name in ("tokenizer.json", "tokenizer_config.json"):
        try:
            hf_hub_download(hub_id(model), name, local_dir=tok)
        except Exception as error:  # noqa: BLE001: a model without a tokenizer_config.json still builds
            print(f"  {name}: {error}", file=sys.stderr)
    print(f"{model}: done", flush=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("models", nargs="+")
    ap.add_argument("--layers", default=None, help="comma-separated layers (MLP, OV, QK, K and Q neurons); default all")
    ap.add_argument("--labels", action="store_true", help="also the labels tables")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()
    layers = {int(x) for x in args.layers.split(",")} if args.layers else None
    for model in args.models:
        fetch(model, layers, args.labels, args.dry_run)


if __name__ == "__main__":
    main()
