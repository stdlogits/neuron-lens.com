"""Each model's depth bands and reading plan, for the catalog's build and the site's words for each band.

    python3 scripts/neurons/bands.py ~/Work/neuron-lens/data/summary [<model> ...] [--unlabelled]

The bands are neuron-lens's (its ``data/summary/depth.json``, from ``arch.PLANS``; findings §8). Each model's reading
plan says which read a label card shows at each depth, set by blind ratings of each read's coherence, and its edges cut
the depth into sensory layers (the input read is the S-lens's: the literal tokens), association layers (the R-lens's,
which often names a concept associated with what drives the neuron rather than the tokens it fires on), workspace
layers, and motor layers (from where a write often names the next word). A model that shows another's labels takes
that model's plan (neuron-lens's ``arch.sibling``: a base its post-trained model's, OLMo 3's other checkpoints OLMo 3 7B
Instruct's, Olmo Hybrid's Olmo Hybrid 7B Instruct DPO's), which neuron-lens's ``depth.json`` lists under its own name.
The plan also says which read the site lights on each side: the input read the card shows, the R-lens write read at
every depth, and a head's OV read by its plan's head line (the builder's ``neuron_lit``, ``head_header``).

This writes ``src/lib/depth.json``: for every model with a build (``src/lib/catalog.json``), the ones in
``ladder.json`` and any named, its plan, its bands, and per band the spans of the numbers its words cite, from
neuron-lens's census and steering checks: the share of firing poles whose in·S, in·R or out·R names the firing or the
next token, net of chance (``reads_at_firings_<model>.json``), and the median r between out·R and what steering at 1×
does (``causal_lens_<model>.json``). It also rewrites the profiles in ``src/lib/ladder.json`` (every model but
Qwen3-8B and Gemma 4 12B, with any named), whose words are made from their numbers: identity (size, base, stage),
geometry and whether it is labelled
(``release_<model>.json``: labels of both sides among its released configs), and the one depth no check of its own
measures yet, which takes Qwen3-8B's at the same relative depth: the last layer whose QK diagonal reads the query
through the S-lens (§10, the 8B's L20). ``--unlabelled`` marks every profile unlabelled whatever its record says: the
3.0 builds before 3.0's labels, whose records still list the 2.x labels the release carries.
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DEPTH, LADDER, CATALOG = ROOT / "src/lib/depth.json", ROOT / "src/lib/ladder.json", ROOT / "src/lib/catalog.json"
SELF_8B, LAYERS_8B = 20, 36
OWN_PROFILE = {"qwen3-8b", "gemma-4-12b"}  # profiles written out in the builder and models.ts


def numbers(summary: Path, model: str) -> dict:
    """Per layer: the census's shares of firing poles, and steering's median r."""
    causal = json.loads((summary / f"causal_lens_{model}.json").read_text())["targets"]["steer 1x"]
    lens = next(k for k in causal if k not in ("logit", "J"))  # the R-lens, whatever the run named it
    write_r = causal[lens]["r_med"]
    raf_path = summary / f"reads_at_firings_{model}.json"
    if raf_path.exists():
        # The census's MLP part, "neurons" before the MLP/OV/QK rename.
        rows = sorted(json.loads(raf_path.read_text())["mlp"]["layers"], key=lambda row: row["layer"])
        share = lambda key: [row[key] / max(1e-9, 1 - row["silent"]) for row in rows]  # of the poles that fire
        return {"read_s": share("read_S_net"), "read_r": share("read_R_net"), "next_r": share("write_R_net"), "write_r": write_r}
    zeros = [0.0] * len(write_r)
    return {"read_s": zeros, "read_r": zeros, "next_r": zeros, "write_r": write_r}


def span(values, first, last, digits=2):
    picked = values[first:last + 1]
    return [round(min(picked), digits), round(max(picked), digits)]


STAGE_ORDER = {"Base": 0, "Instruct SFT": 1, "Instruct DPO": 2, "Instruct": 3, "Think SFT": 4, "Think DPO": 5, "Think": 6}


def size_key(size: str) -> float:
    head = size.split("-")[0]
    return float(head[:-1]) * (1e-3 if head.endswith("M") else 1.0)


def fallback_depth(layers: int) -> dict:
    """For models without a reading plan (Pythia and the mixtures of experts): quarters matching arch.depth_bands,
    and a relative-depth plan for lighting reads (S-lens early, R-lens after; next-word writes from 60% depth)."""
    q = layers // 4
    quarters = [(f"q{i + 1}", i * q, (i + 1) * q - 1 if i < 3 else layers - 1) for i in range(4)]
    s_last = round(0.25 * (layers - 1))
    return {
        "plan": {
            "layers": layers,
            "s_last": s_last,
            "assoc_last": s_last,
            "write_edge": 0,
            "late": round(21 / 35 * (layers - 1)),
            "heads_early": q - 1,
            "heads_late": round(26 / 35 * (layers - 1)),
            "s_read": "read_S",
            "heads_early_read": "ov_S",
        },
        "bands": [{"role": key, "first": lo, "last": hi} for key, lo, hi in quarters],
    }


def depth(summary: Path, model: str, plans: dict) -> dict:
    # A model's entry (its own plan or its label sibling's), else its post-trained model's, else quarters.
    entry = plans.get(model) or plans.get(model.removesuffix("-base"))
    if not entry:
        entry = fallback_depth(json.loads((summary / f"release_{model}.json").read_text())["layers"])
    nums = numbers(summary, model)
    assert len(nums["write_r"]) == entry["plan"]["layers"], f"{model}: summaries and plan disagree on its layers"
    return {"plan": entry["plan"], "bands": [{"key": b["role"], "first": b["first"], "last": b["last"],
                                              **{k: span(v, b["first"], b["last"]) for k, v in nums.items()}}
                                             for b in entry["bands"]]}


def model_identity(hub: str) -> tuple[str, str, str, bool, str | None]:
    """(name, family, size, base, stage) from a Hugging Face repo id. Size is always the parameter count; base says
    whether it was only pretrained (Pythia never was post-trained; OLMo 3's 1025 release is its base); a family that
    names its training stages (OLMo 3: Base, then Instruct and Think, each SFT, DPO and final; Olmo Hybrid: Base,
    Instruct SFT and DPO, Think SFT) gives the stage too."""
    raw = hub.split("/")[-1]
    if raw.startswith("Qwen3.5-"):
        return raw, "Qwen3.5", raw.removeprefix("Qwen3.5-").removesuffix("-Base"), raw.endswith("-Base"), None
    if raw.startswith("Qwen3-"):
        return raw, "Qwen3", raw.removeprefix("Qwen3-").removesuffix("-Base"), raw.endswith("-Base"), None
    if raw.lower() == "gemma-4-12b-it":
        return "Gemma 4 12B IT", "Gemma 4", "12B", False, None
    if raw.lower().startswith("pythia-"):
        size = raw.lower().removeprefix("pythia-").upper()
        return f"Pythia {size}", "Pythia", size, True, None
    if raw.lower().startswith("olmo-3-1025-"):
        size = raw.split("-")[-1].upper()
        return f"OLMo 3 {size}", "OLMo 3", size, True, "Base"
    if raw.lower().startswith("olmicro-"):  # AI2's Olmicro suite: base models only, as Pythia
        size = raw.lower().removeprefix("olmicro-").removesuffix("-base").upper()
        return f"Olmicro {size}", "Olmicro", size, True, None
    if raw.lower().startswith("olmo-3-7b-"):
        stage = raw[len("Olmo-3-7B-"):].replace("-", " ")
        return f"OLMo 3 7B {stage}", "OLMo 3", "7B", False, stage
    if raw.lower().startswith("olmo-hybrid-"):  # Olmo-Hybrid-7B, then Olmo-Hybrid-<stage>-7B: its stages named as OLMo 3's
        parts = raw.split("-")[2:]
        size, stage = parts[-1].upper(), " ".join(parts[:-1])
        return f"Olmo Hybrid {size}" + (f" {stage}" if stage else ""), "Olmo Hybrid", size, not stage, stage or "Base"
    raise ValueError(f"unknown model family for {hub}")


def attn_counts(model: str, layers: int) -> list[int]:
    """Each layer's OV neurons, from the fetched ``ov_neurons/acts`` (``fetch.py``), if they are here: none in a
    layer without a table (an ungated layer: Olmo Hybrid's softmax attention)."""
    shards = {int(s.stem[1:]): s for s in (ROOT / ".neuron-lens/hub" / model / "ov_neurons/acts").glob("L*.parquet")}
    if not shards:
        return []
    import pyarrow.parquet as pq  # only for a gated model fetched here
    return [pq.read_metadata(shards[L]).num_rows // 2 if L in shards else 0 for L in range(layers)]


def query_counts(model: str, layers: int) -> list[int]:
    """Each layer's QK neurons (findings §34: a Gated DeltaNet's key heads' channels), from the fetched
    ``qk_neurons/acts``, if they are here: none in a full attention layer."""
    shards = {int(s.stem[1:]): s for s in (ROOT / ".neuron-lens/hub" / model / "qk_neurons/acts").glob("L*.parquet")}
    if not shards:
        return []
    import pyarrow.parquet as pq
    return [pq.read_metadata(shards[L]).num_rows // 2 if L in shards else 0 for L in range(layers)]


def query_width(model: str) -> int | None:
    """QK neurons to a key head (a DeltaNet key head's channels), from the fetched ``qk_neurons/reads``' ``channel``
    column, if they are here: the explorer counts a layer's key heads (QK heads) with it."""
    shards = sorted((ROOT / ".neuron-lens/hub" / model / "qk_neurons/reads").glob("L*.parquet"))
    if not shards:
        return None
    import pyarrow.parquet as pq
    channels = pq.read_table(shards[0], columns=["channel"]).column("channel").to_pylist()
    return max(channels) + 1


def kq_counts(model: str, kind: str, layers: int) -> list[int]:
    """Each layer's K (``kind`` "k") or Q ("q") neurons (findings §35), from the fetched ``<kind>_neurons/acts``, if
    they are here: 0 at a layer without them."""
    shards = {int(s.stem[1:]): s for s in (ROOT / ".neuron-lens/hub" / model / f"{kind}_neurons/acts").glob("L*.parquet")}
    if not shards:
        return []
    import pyarrow.parquet as pq
    return [pq.read_metadata(shards[L]).num_rows // 2 if L in shards else 0 for L in range(layers)]


def kq_width(model: str) -> int | None:
    """Channels per head of a model's K and Q neurons, from the fetched ``k_neurons/reads`` or ``q_neurons/reads``."""
    for kind in ("k", "q"):
        shards = sorted((ROOT / ".neuron-lens/hub" / model / f"{kind}_neurons/reads").glob("L*.parquet"))
        if shards:
            import pyarrow.parquet as pq
            channels = pq.read_table(shards[0], columns=["channel"]).column("channel").to_pylist()
            return max(channels) + 1
    return None


def ladder(summary: Path, model: str, plan: dict, unlabelled: bool = False, old: dict | None = None) -> dict:
    """The model's profile, for ``src/lib/ladder.json`` (``old``: the profile it replaces)."""
    facts = json.loads((summary / f"release_{model}.json").read_text())
    name, family, size, base, stage = model_identity(facts["model"])
    layers, mlp, heads = facts["layers"], facts["mlp_neurons"], facts["heads"]  # the MLP's width, "neurons" before the rename
    assert layers == plan["layers"], f"{model}: release and plan disagree on its layers"
    configs = {c[0]: c[3] for c in facts.get("configs", [])}
    # The release's viewer configs are named by its folders (`<model>-mlp-neurons-<table>`, `-ov-neurons-`,
    # `-qk-neurons-`); a record from before they were renamed would read as a model with none, so it is refused.
    stale = [c for c in configs if c.startswith((f"{model}-neurons-", f"{model}-attn-neurons-", f"{model}-query-neurons-"))]
    assert not stale, f"{model}: release_{model}.json predates the MLP/OV/QK folders ({stale[0]}): refresh it (12_release.py --hub-facts)"
    acts_rows = configs.get(f"{model}-mlp-neurons-acts")
    poles = acts_rows // (layers * mlp) if acts_rows else 2
    assert poles in (1, 2), f"{model}: unexpected poles count {poles}"
    out = {
        "name": name, "hub": facts["model"], "family": family, "size": size,
        "base": base, "layers": layers, "mlp": mlp, "heads": heads,
        "labelled": not unlabelled and {f"{model}-mlp-neurons-labels", f"{model}-heads-labels"} <= set(configs),
        "self": round(SELF_8B / (LAYERS_8B - 1) * (layers - 1)),
    }
    if stage:
        out["stage"] = stage
    if facts.get("total_heads") and facts["total_heads"] != layers * heads:
        out["totalHeads"] = facts["total_heads"]
    if facts.get("experts") and facts.get("expert_width"):
        out["experts"] = facts["experts"]
        out["expertWidth"] = facts["expert_width"]
    if poles != 2:
        out["poles"] = poles
    # OV neurons (findings §31): every gated layer of a gated-attention model has them. Where layers differ in
    # width (Olmicro's DeltaNet layers have twice its global layers'; Olmo Hybrid's softmax layers, ungated, have none),
    # the profile's count is the widest layer's, the grid the catalog numbers poles on, and `attnLayers` each layer's
    # own: read off the fetched tables (a row per pole), which the release record doesn't list. Where they aren't
    # here (a fetch cache cleared), the counts the profile already has stand.
    if attn_rows := configs.get(f"{model}-ov-neurons-acts"):
        counts = attn_counts(model, layers) or (old or {}).get("attnLayers") or []
        out["attn"] = max(counts) if counts else attn_rows // (2 * layers)
        if counts and len(set(counts)) > 1:
            out["attnLayers"] = counts
    # QK neurons (findings §34), in a Gated DeltaNet's DeltaNet layers only: `query` the widest layer's (the grid
    # their poles are numbered on) and `queryLayers` each layer's, 0 at a full attention layer. Read off the fetched
    # tables as OV neurons' are; where those aren't here, the counts the profile already has stand.
    if q_counts := query_counts(model, layers) or (old or {}).get("queryLayers") or []:
        out["query"] = max(q_counts)
        out["queryLayers"] = q_counts
        # A key head's width (QK neurons to a QK head), which the explorer counts each layer's QK heads by.
        if width := query_width(model) or (old or {}).get("queryWidth"):
            out["queryWidth"] = width
    # K and Q neurons (findings §35), in softmax layers without RoPE: each kind's widest layer's count, each layer's
    # own (0 where absent), and channels per head (`kqWidth`), read off the fetched tables or kept from `old`.
    kn_counts = kq_counts(model, "k", layers) or (old or {}).get("knLayers") or []
    qn_counts = kq_counts(model, "q", layers) or (old or {}).get("qnLayers") or []
    if kn_counts:
        out["kn"] = max(kn_counts)
        out["knLayers"] = kn_counts
    if qn_counts:
        out["qn"] = max(qn_counts)
        out["qnLayers"] = qn_counts
    if (kn_counts or qn_counts) and (width := kq_width(model) or (old or {}).get("kqWidth")):
        out["kqWidth"] = width
    if family == "Gemma 4":
        out["global"] = list(range(5, layers, 6))
        if (summary / f"media_tables_{model}.json").exists() or f"{model}-mlp-neurons-image" in configs:
            out["media"] = ["image", "audio"]
    return out


FAMILY_ORDER = {"Qwen3.5": 0, "Qwen3": 1, "Olmicro": 2, "Olmo Hybrid": 3, "OLMo 3": 4, "Gemma 4": 5, "Pythia": 6}  # the site's (models.ts)


def main():
    unlabelled = "--unlabelled" in sys.argv
    summary, named = Path(sys.argv[1]).expanduser(), [m for m in sys.argv[2:] if m != "--unlabelled"]
    plans = json.loads((summary / "depth.json").read_text())
    old_ladder = json.loads(LADDER.read_text()) if LADDER.exists() else {}
    built = json.loads(CATALOG.read_text())["builds"]
    models = sorted({*built, *old_ladder, *named, *OWN_PROFILE})
    out = {m: depth(summary, m, plans) for m in models}
    DEPTH.write_text(json.dumps(out, indent=1, ensure_ascii=False) + "\n")
    for m, d in out.items():
        print(f"{m}: " + ", ".join(f"{b['key']} L{b['first']}-{b['last']}" for b in d["bands"]))
    rungs = {m: ladder(summary, m, out[m]["plan"], unlabelled, old_ladder.get(m)) for m in sorted({*old_ladder, *named} - OWN_PROFILE)}
    LADDER.write_text(json.dumps(dict(sorted(rungs.items(), key=lambda kv: (FAMILY_ORDER.get(kv[1]["family"], 99), kv[1]["base"], size_key(kv[1]["size"]), STAGE_ORDER.get(kv[1].get("stage"), 0)))),
                                 indent=1, ensure_ascii=False) + "\n")
    print(f"{DEPTH.relative_to(ROOT)}: {len(out)} models; {LADDER.relative_to(ROOT)}: {len(rungs)}")


if __name__ == "__main__":
    main()
