"""What is being built: the catalog, its model's layers, its reading plan, and the number each unit goes by.

Everything here is read from the command line's catalog as the modules load, so a forked worker has it already."""
import json
import os
import sys

import numpy as np
import pyarrow.parquet as pq

SITES = ("mlp", "ov", "qk", "k", "q", "head", "expert")
NEURONS = SITES[:5]
FOLDER = {"mlp": "mlp_neurons", "ov": "ov_neurons", "qk": "qk_neurons", "k": "k_neurons", "q": "q_neurons", "head": "heads", "expert": "experts"}

if len(sys.argv) < 4:
    sys.exit("usage: scripts/neurons/build <catalog dir> <tokenizer.json> <out dir> [translations.jsonl,...]")
CATALOG, TOKENIZER, OUT_ROOT = sys.argv[1:4]
TRANSLATIONS = [x for x in (sys.argv[4] if len(sys.argv) > 4 else "").split(",") if x]
MODEL = os.path.basename(os.path.normpath(CATALOG))
OUT = f"{OUT_ROOT}/{MODEL}"

LIB = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../../src/lib")
PROFILE = json.load(open(f"{LIB}/ladder.json", encoding="utf-8"))[MODEL]
DEPTH = json.load(open(f"{LIB}/depth.json", encoding="utf-8"))[MODEL]
PLAN = DEPTH["plan"]
MANIFEST = json.load(open(f"{CATALOG}/manifest.json", encoding="utf-8"))
assert MANIFEST["format_version"].split(".")[0] == "4", f"{MODEL}: a neuron-lens {MANIFEST['format_version']} catalog; this reads v4"
SLICES = MANIFEST["slices"]
ROWS = pq.read_table(f"{CATALOG}/layers.parquet").to_pylist()
LAYERS, POLES = len(ROWS), ROWS[0]["n_poles_mlp"]
ONLY = sorted({int(x) for x in os.environ.get("NEURON_LAYERS", "").split(",") if x}) or list(range(LAYERS))

WIDTH = {"mlp": "mlp_width", "ov": "ov_width", "qk": "qk_width", "k": "k_width", "q": "q_width", "head": "q_heads", "expert": "n_experts"}


def units_at(site, L):
    return int(ROWS[L][WIDTH[site]])


def blocks_at(site, L):
    """How many blocks hold a layer's units of a kind: heads, KV or QK heads, or experts (with the shared one)."""
    row = ROWS[L]
    if site == "mlp":
        return row["n_experts"] and row["n_experts"] + (row["shared_expert_width"] > 0)
    if not units_at(site, L) or site in ("head", "expert"):
        return 0
    return row["kv_heads"] if site in ("k", "qk") else row["q_heads"]


def fitted_at(site, L):
    return (site == "ov" and ROWS[L]["ov_basis_kind"] == "ica") or (site in ("k", "q") and ROWS[L]["kq_basis_kind"] == "ica")


def poles_of(site):
    return POLES if site == "mlp" else 2 if site in NEURONS else 1


def path(site, table, L=None):
    return f"{CATALOG}/{FOLDER[site]}/{table}" + (".parquet" if L is None else f"/L{L:02d}.parquet")


def check_ladder():
    """The site numbers units off ladder.json's shapes, the builder off the catalog's: they have to be one shape."""
    for L, letter in enumerate(PROFILE["layers"]):
        s = PROFILE["shapes"][letter]
        for site in ("ov", "qk", "k", "q"):
            blocks, width = s.get(site, (0, 0))
            assert (blocks_at(site, L), units_at(site, L)) == (blocks if width else 0, blocks * width), \
                f"{MODEL} L{L}: ladder.json has {blocks} × {width} {site} units, the catalog {units_at(site, L)}: rerun bands.py"
            assert fitted_at(site, L) == (site in s.get("synthetic", ())), f"{MODEL} L{L}: ladder.json disagrees on whether {site} is fitted: rerun bands.py"
        assert units_at("head", L) == s["ov"][0] and units_at("mlp", L) == PROFILE["mlp"], f"{MODEL} L{L}: ladder.json's heads or MLP neurons: rerun bands.py"
        assert units_at("expert", L) == PROFILE.get("experts", (0,))[0], f"{MODEL} L{L}: ladder.json's experts: rerun bands.py"
        # A plan as old as the bands would light the wrong reads without a word.
        row = ROWS[L]
        if row["plan_mlp_in"]:
            assert row["plan_mlp_in"] == (PLAN.get("s_read", "read_S") if L <= PLAN["s_last"] else "read_R") and row["plan_head_ov"] == head_ov(L), \
                f"{MODEL} L{L}: depth.json's reading plan is not the catalog's: rerun bands.py"
    assert len(PROFILE["layers"]) == LAYERS, f"{MODEL}: ladder.json has {len(PROFILE['layers'])} layers, the catalog {LAYERS}"


# ---------- the reading plan (neuron-lens findings §8): which lens each side is read through at a depth

def input_lens(L):
    """The lens a unit's input is read through: the S-lens early (the literal tokens), then the R-lens."""
    return "S" if L == 0 or L <= PLAN["s_last"] else "R"


def attention_lens(L):
    """The same for a row that reads the mixer's input, which can turn to the R-lens at its own layer."""
    last = PLAN.get("ov_s_last")
    return "S" if L == 0 or L <= (PLAN["s_last"] if last is None else last) else "R"


GATED = any(row["gated"] for row in ROWS)


def head_ov(L):
    """The read a head's or an expert's map is read through."""
    return "ov_R" if GATED else PLAN["heads_early_read"] if L <= PLAN["heads_early"] else "ov_R"


# ---------- numbers: FORMAT.md, "Numbering"

UNITS = np.array([[units_at(site, L) for L in range(LAYERS)] for site in SITES], np.int64)
_sizes = (UNITS * np.array([[poles_of(site)] for site in SITES])).ravel()
FIRST = np.concatenate([[0], np.cumsum(_sizes)])[:-1].reshape(UNITS.shape)
TOTAL = int(_sizes.sum())
assert TOTAL < 2**24, "unit numbers outgrow 24 bits"
CODE = {site: i for i, site in enumerate(SITES)}


def ids_of(site, layer, unit, pole):
    """Numbers of units given as arrays (``site`` as codes, or one name)."""
    s = CODE[site] if isinstance(site, str) else site
    return FIRST[s, layer] + unit + (np.asarray(pole) < 0) * UNITS[s, layer]


def span(site, L):
    first = int(FIRST[CODE[site], L])
    return first, first + units_at(site, L) * poles_of(site)
