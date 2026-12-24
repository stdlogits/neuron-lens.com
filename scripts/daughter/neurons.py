"""Write what Daughter's page shows of each neuron (src/daughter/neurons.json), of its four heads (heads.json), and what
each of its characters means (glossary.json), from its catalog.

    python scripts/daughter/neurons.py <catalog folder> [english.json]

The catalog is the Hugging Face dataset stdlogits/neuron-lens-daughter, downloaded. english.json maps each line a neuron
fires in (its character marked) to its English; a line without one keeps the English the page already has. So does the
one English word each character has on a petal, which the catalog doesn't carry. Needs pandas and pyarrow.
"""

import json
import re
import sys
from pathlib import Path

import pandas as pd

OUT = Path(__file__).parents[2] / "src/daughter/neurons.json"
GLOSSARY = OUT.with_name("glossary.json")
HEADS = OUT.with_name("heads.json")
LINKS = 16  # connections kept of each kind
folder = Path(sys.argv[1]) / "daughter-eim1/mlp_neurons"
english = {}
if OUT.exists():
    english = {line[0]: line[1] for layer in json.loads(OUT.read_text()) for one in layer for line in one["contexts"] if len(line) > 1 and line[1]}
if len(sys.argv) > 2:
    english |= json.loads(Path(sys.argv[2]).read_text())


def table(name, layer):
    return pd.read_parquet(folder / name / f"L{layer:02d}.parquet").set_index("neuron").sort_index()


def counts(text):
    return [[token.replace("\\n", "⏎"), int(n)] for token, n in re.findall(r"'(.+?)'×(\d+)", text)]


def tops(text, values, keep):
    return [[token, round(float(value), 2)] for token, value in zip(text.split(" | "), values)][:keep]


def links(row, name, value, keep=LINKS):
    """The units a row names and what each has to do with it, strongest first: a neuron by its number, a head by its layer and number."""
    ids, values = row[name], row[value]
    layered = row[f"{name}_layer"] if name.endswith("head") else None
    return [[*([int(layered[i])] if layered is not None else []), int(one), round(float(values[i]), 3)] for i, one in enumerate(ids) if one >= 0 and abs(values[i]) >= 0.001][:keep]


def carriers(row, name, keep=LINKS):
    """The OV neurons a row names, each by its layer and number, with its share; a negative side is said by a last -1."""
    return [[int(layer), int(one), round(float(value), 3), *([-1] if pole < 0 else [])]
            for layer, one, pole, value in zip(*(row[f"{name}_{part}"] for part in ("layer", "neuron", "pole", "share"))) if one >= 0 and abs(value) >= 0.005][:keep]


layers = []
for layer in (0, 1):
    acts, drivers, copies, labels = (table(name, layer) for name in ("acts", "drivers", "copy_reads", "labels"))
    # What a firing comes from is measured in the second layer only: the first has nothing under it but the characters and its heads.
    sources = table("sources", layer) if layer else None
    layers.append([])
    for n, row in acts.iterrows():
        label = labels.loc[n]
        lines = {}
        for line, value in zip(row.contexts.split(" ‖ "), row.top_val):
            lines.setdefault(line, round(float(value / row.act_max), 3))
        layers[-1].append({
            "label": {"fires": label.fires, "fc": round(float(label.fires_conf), 2), "writes": label.writes, "wc": round(float(label.writes_conf), 2)},
            "act": {"top": round(float(row.act_top), 2), "max": round(float(row.act_max), 2), "rate": round(float(row.rate), 4),
                    "slices": [round(float(row[f"rate_{name}"]), 4) for name in ("free", "prompted", "dialogue")]},
            "drivers": tops(drivers.at[n, "drivers_str"], drivers.at[n, "drivers_val"], 8),
            "peaks": counts(row.peak_tokens),
            "next": counts(row.next_tokens),
            "writes": tops(copies.at[n, "write_full_R_str"], copies.at[n, "write_full_R_val"], 8),
            "contexts": [[line, english.get(line, ""), much] for line, much in lines.items()],
            **({} if sources is None else {
                "mix": [round(float(sources.at[n, f"{kind}_share"]), 3) for kind in ("mlp", "head", "emb")],
                "heads": links(sources.loc[n], "driven_head", "driven_head_share"),
                "from": links(sources.loc[n], "driven_mlp_neuron", "driven_mlp_share"),
                "ovs": carriers(sources.loc[n], "driven_ov"),
                "with": links(sources.loc[n], "with_mlp_neuron", "with_mlp_co"),
            }),
        })

OUT.write_text(json.dumps(layers, ensure_ascii=False, separators=(",", ":"), default=lambda value: value.item()) + "\n")
missing = sum(not line[1] for layer in layers for one in layer for line in one["contexts"])
print(f"{OUT}: {sum(map(len, layers))} neurons, {OUT.stat().st_size / 1e3:.0f} kB, {missing} lines without English")

labels, sources = (pd.read_parquet(folder.parent / "heads" / f"{name}.parquet") for name in ("labels", "sources"))
heads = []
for label, row in zip(labels.itertuples(), sources.to_dict("records")):
    heads.append({
        "layer": int(label.layer), "head": int(label.head), "fires": label.fires, "attends": label.attends, "writes": label.writes,
        "from": {kind: links(row, f"{kind}_driven_mlp_neuron", f"{kind}_driven_mlp_share") for kind in "vqk"},
        "heads": {kind: links(row, f"{kind}_driven_head", f"{kind}_driven_head_share") for kind in "vqk"},
        "ovs": {kind: carriers(row, f"{kind}_driven_ov") for kind in "vqk"},
    })
HEADS.write_text(json.dumps(heads, ensure_ascii=False, separators=(",", ":")) + "\n")
print(f"{HEADS}: {len(heads)} heads")

words = {token: entry[1] for token, entry in json.loads(GLOSSARY.read_text()).items()}
rows = pd.read_parquet(folder.parent / "tokens/glosses.parquet")
glossary = {row.display_str: [row.pinyin, words.get(row.display_str, row.gloss.split(" / ")[0]), row.gloss.replace(" / ", ", ")] for row in rows.itertuples() if row.display_str.strip()}
GLOSSARY.write_text("{\n" + ",\n".join(f"{json.dumps(token, ensure_ascii=False)}:{json.dumps(entry, ensure_ascii=False)}" for token, entry in glossary.items()) + "\n}\n")
print(f"{GLOSSARY}: {len(glossary)} characters")
