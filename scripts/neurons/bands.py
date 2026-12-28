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
does (``causal_lens_<model>.json``).

It also writes ``src/lib/ladder.json``, each model's profile, for every model whose catalog is here
(``.neuron-lens/hub/<model>``, by ``fetch.py``): its identity from its Hub name, and its shape from the catalog's own
``layers.parquet`` and ``manifest.json``, so the site numbers units as the tables hold them. A model whose catalog isn't here
keeps the profile it has. ``layers`` gives each layer a letter, and ``shapes`` says what a layer of that letter holds:
its attention (``deltanet`` or ``softmax``, and whether it sees only a ``window``), each kind of attention neuron as [heads,
channels a head], and which of those are ``synthetic`` (fitted to its activations, neuron-lens's ``ica`` bases). ``self`` is the one depth no check of a model's own measures yet, and
takes Qwen3-8B's at the same relative depth: the last layer whose QK diagonal reads the query through the S-lens (§10,
the 8B's L20). ``--unlabelled`` marks the profiles it writes unlabelled whatever their catalogs hold.
"""
import json
import string
import sys
from pathlib import Path

import pyarrow.parquet as pq

ROOT = Path(__file__).resolve().parents[2]
DEPTH, LADDER, CATALOG = ROOT / "src/lib/depth.json", ROOT / "src/lib/ladder.json", ROOT / "src/lib/catalog.json"
HUB = ROOT / ".neuron-lens/hub"
SELF_8B, LAYERS_8B = 20, 36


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
    nums = numbers(summary, model)
    entry = plans.get(model) or plans.get(model.removesuffix("-base")) or fallback_depth(len(nums["write_r"]))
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


def shape_of(row: dict) -> dict:
    """What a layer holds, from its row of ``layers.parquet``: its attention, and each kind's heads and channels."""
    out = {"attention": "deltanet" if row["deltanet"] else "softmax", **({"window": True} if row["sliding_window"] else {})}
    for site, heads in (("ov", "q_heads"), ("qk", "kv_heads"), ("k", "kv_heads"), ("q", "q_heads")):
        if row[f"{site}_width"]:
            out[site] = [row[heads], row[f"{site}_width"] // row[heads]]
    synthetic = [site for site, basis in (("ov", "ov_basis_kind"), ("k", "kq_basis_kind"), ("q", "kq_basis_kind")) if site in out and row[basis] == "ica"]
    return out | ({"synthetic": synthetic} if synthetic else {})


def shapes_of(rows: list[dict]) -> tuple[str, dict]:
    """A letter a layer, and what each letter's layers hold: d a DeltaNet layer, w one that sees a window, s any other,
    and the next letter free where layers of one sort differ in shape."""
    letters, shapes = "", {}
    for row in rows:
        shape = shape_of(row)
        letter = next((a for a, held in shapes.items() if held == shape), None)
        if letter is None:
            sort = "d" if row["deltanet"] else "w" if row["sliding_window"] else "s"
            letter = next(a for a in sort + string.ascii_lowercase if a not in shapes)
            shapes[letter] = shape
        letters += letter
    return letters, shapes


def ladder(model: str, plan: dict, unlabelled: bool = False) -> dict:
    """The model's profile, for ``src/lib/ladder.json``, from its fetched catalog."""
    rows = pq.read_table(HUB / model / "layers.parquet").to_pylist()
    manifest = json.loads((HUB / model / "manifest.json").read_text())
    tables = manifest["tables"]
    name, family, size, base, stage = model_identity(manifest["model"])
    assert len(rows) == plan["layers"], f"{model}: its catalog and plan disagree on its layers"
    letters, shapes = shapes_of(rows)
    first, sparse = rows[0], next((row for row in rows if row["n_experts"]), None)
    media = [m for m in ("image", "audio") if f"media/{m}_docs.parquet" in tables]
    return {
        "name": name, "hub": manifest["model"], "family": family, "size": size, "base": base, **({"stage": stage} if stage else {}),
        "labelled": not unlabelled and {"mlp_neurons/labels/*.parquet", "heads/labels.parquet"} <= set(tables),
        "self": round(SELF_8B / (LAYERS_8B - 1) * (len(rows) - 1)), "mlp": first["mlp_width"],
        **({"poles": 1} if first["n_poles_mlp"] == 1 else {}), **({"experts": [sparse["n_experts"], sparse["expert_width"]]} if sparse else {}),
        **({"media": media} if media else {}), "layers": letters, "shapes": shapes,
    }


def laid_out(rungs: dict) -> str:
    """``ladder.json``'s text: a model's profile on a line, then each of its shapes on its own."""
    line = lambda value: json.dumps(value, ensure_ascii=False)
    out = []
    for model, profile in rungs.items():
        facts = line({k: v for k, v in profile.items() if k != "shapes"})[1:-1]
        shapes = ",\n".join(f"   {line(letter)}: {line(shape)}" for letter, shape in profile["shapes"].items())
        out.append(f' {line(model)}: {{\n  {facts},\n  "shapes": {{\n{shapes}\n  }}\n }}')
    return "{\n" + ",\n".join(out) + "\n}\n"


FAMILY_ORDER = {"Qwen3.5": 0, "Qwen3": 1, "Olmicro": 2, "Olmo Hybrid": 3, "OLMo 3": 4, "Gemma 4": 5, "Pythia": 6}  # the site's (models.ts)


def main():
    unlabelled = "--unlabelled" in sys.argv
    summary, named = Path(sys.argv[1]).expanduser(), [m for m in sys.argv[2:] if m != "--unlabelled"]
    plans = json.loads((summary / "depth.json").read_text())
    profiles = json.loads(LADDER.read_text())
    models = sorted({*json.loads(CATALOG.read_text())["builds"], *profiles, *named})
    out = {m: depth(summary, m, plans) for m in models}
    DEPTH.write_text(json.dumps(out, indent=1, ensure_ascii=False) + "\n")
    for m, d in out.items():
        print(f"{m}: " + ", ".join(f"{b['key']} L{b['first']}-{b['last']}" for b in d["bands"]))
    here = [m for m in models if (HUB / m / "layers.parquet").exists()]
    rungs = profiles | {m: ladder(m, out[m]["plan"], unlabelled) for m in here}
    order = lambda p: (FAMILY_ORDER.get(p["family"], 99), p["base"], size_key(p["size"]), STAGE_ORDER.get(p.get("stage"), 0))
    LADDER.write_text(laid_out(dict(sorted(rungs.items(), key=lambda kv: order(kv[1])))))
    print(f"{DEPTH.relative_to(ROOT)}: {len(out)} models; {LADDER.relative_to(ROOT)}: {len(rungs)}, {len(here)} from the catalogs here")


if __name__ == "__main__":
    main()
