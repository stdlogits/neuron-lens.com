"""Write what Daughter's page shows of its attention (src/daughter/attention.json: its OV, Q and K neurons; and their lines,
lines.json) and of its characters (tokens.json), from its catalog.

    python scripts/daughter/attention.py <catalog folder> [english.json]

The catalog is the Hugging Face dataset stdlogits/neuron-lens-daughter, downloaded. An attention neuron has two sides,
positive and negative; the page shows the positive one, which is the one that fires hard, and names the other. english.json
maps each line to its English, both with their marks: ⟦ ⟧ where the neuron fires, ⟪ ⟫ the character it looks at (or, for a
K neuron, the later one that found it). A line without one keeps the English the page already has. Needs pandas and pyarrow.
"""

import json
import re
import sys
from collections import defaultdict
from pathlib import Path

import pandas as pd

OUT = Path(__file__).parents[2] / "src/daughter"
UNITS, LINES, TOKENS = (OUT / f"{name}.json" for name in ("attention", "lines", "tokens"))
folder = Path(sys.argv[1]) / "daughter-eim1"
english = {}
if LINES.exists():
    english = {line[0]: line[1] for layers in json.loads(LINES.read_text()).values() for units in layers for unit in units.values() for line in unit if line[1]}
if len(sys.argv) > 2:
    english |= json.loads(Path(sys.argv[2]).read_text())
KEEP = {"ov": 5, "q": 3, "k": 3}  # lines kept of each
LINKS = 8
KEY = ["layer", "neuron", "pole"]


def table(kind, name):
    return pd.concat([pd.read_parquet(path) for path in sorted((folder / f"{kind}_neurons" / name).glob("*.parquet"))]).set_index(KEY).sort_index()


def shown(token):
    return token.replace("\\n", "⏎").replace("\n", "⏎")


def counts(text, keep=8):
    return [[shown(token), int(n)] for token, n in re.findall(r"'(.+?)'×(\d+)", text)][:keep]


def tops(text, values, keep, places=2):
    return [[shown(token), round(float(value), places)] for token, value in zip(text.split(" | "), values)][:keep]


def links(row, name, keep=LINKS):
    """The neurons a row names and each one's share, strongest first; a negative side is said by a last -1."""
    kept = [[int(layer), int(n), round(float(share), 3), *([-1] if pole < 0 else [])]
            for layer, n, pole, share in zip(row[f"{name}_layer"], row[f"{name}_neuron"], row[f"{name}_pole"], row[f"{name}_share"]) if n >= 0 and abs(share) >= 0.01]
    return sorted(kept, key=lambda link: -abs(link[2]))[:keep]


def partners(row, layer):
    """The other half of its matches: how much of its 64 strongest each partner made."""
    sums = defaultdict(float)
    for n, pole, share in zip(row["match_partner_neuron"], row["match_partner_pole"], row["match_partner_share"]):
        if n >= 0 and share == share:
            sums[int(n), int(pole)] += min(1, max(0, float(share)))
    total = len(row["match_partner_neuron"])
    return [[layer, n, round(value / total, 3), *([-1] if pole < 0 else [])] for (n, pole), value in sorted(sums.items(), key=lambda one: -one[1])][:LINKS]


def clean(text):
    """A label as the page prints it: no code marks, and none of the catalog's own shorthand."""
    text = text.replace("`", "")
    text = re.sub(r"[;,]?\s*\(?(?:strongly |weakly |mildly )?(?:pushes|suppresses|boosts)(?: the)? copy[- ]gate\)?", "", text)
    text = re.sub(r"^(?:Shifted|Current) key on ", "", text)
    text = re.sub(r"^(?:Shifted|Current|shifted|current)(?: |-)(?:previous-token|prev-token|token) lookup (?:of|on) ", "", text)
    text = re.sub(r",? shifted to (?:next token|advertise [^,;(]*)", "", text)
    text = re.sub(r"\s*\((?:strong )?(?:positive|negative) beta\)|; (?:strong )?(?:positive|negative) beta", "", text)
    text = re.sub(r"\s*\(\d/5[^)]*\)|,?(?: in(?: all)?)? \d/5(?: contexts)?(?=$|[),;])|\s*\d/5(?: contexts)?", "", text)
    text = re.sub(r"\s+([,;.)])", r"\1", text).strip(" ;,")
    return text[:1].upper() + text[1:]


def first(text):
    """The first character a label names."""
    found = re.search(r"[\u3400-\u9fff。，？！~⏎]", text)
    return found and found.group()


def title(text):
    """The label's own name for the lot, before it lists them."""
    head = re.split(r":| \(", clean(text), maxsplit=1)[0].strip()
    if len(head) > 4 and not re.match(r"[\u3400-\u9fff]", head):
        return head
    text, had = clean(text), None
    # (An aside may have one of its own in it: the innermost go first.)
    while text != had:
        text, had = re.sub(r"\s*\([^()]*\)", "", text), text
    return text


units, lines, missing = {}, {}, set()
for kind in ("ov", "q", "k"):
    acts, reads, labels, sources = (table(kind, name) for name in ("acts", "reads", "labels", "sources"))
    copies = table(kind, "copy_reads") if kind == "ov" else None
    second = {"ov": "attends", "q": "attends", "k": "matched"}[kind]
    marked = "src_contexts" if kind == "ov" else "match_contexts"
    met = "src_tokens" if kind == "ov" else "match_tokens"
    units[kind], lines[kind] = [], []
    for layer in (0, 1):
        units[kind].append([])
        lines[kind].append({})
        for (_, n, pole), row in acts.loc[[layer]].iterrows():
            if pole < 0 or not labels.at[(layer, n, 1), "fires"]:
                continue
            at, back = (layer, n, 1), (layer, n, -1)
            label, source, other = labels.loc[at], sources.loc[at], labels.loc[back]
            kept = {}
            for line, value in zip(source[marked].split(" ‖ "), row.top_val):
                kept.setdefault(shown(line), round(float(value / row.act_max), 3))
            looks = counts(source[met])
            # What it carries is the character it looks at, but where a neuron of layer 1 reads less of that character than
            # of what layer 0 has already brought to it: there its label says which.
            token = looks[0][0] if kind == "ov" else counts(row.peak_tokens)[0][0]
            if kind == "ov" and layer and source.v_emb_share < 0.5:
                token = first(clean(label[second])) or token
            wrote = {} if copies is None else {"writes": tops(copies.at[at, "write_full_str"], copies.at[at, "write_full_val"], 6)}
            units[kind][-1].append({
                "n": int(n),
                "head": int(label["head"]),
                "token": token,
                "title": title(label[second] if kind == "ov" else label.fires),
                "label": {"fires": clean(label.fires), "fc": round(float(label.fires_conf), 2), "meets": clean(label[second]), "mc": round(float(label[f"{second}_conf"]), 2),
                          **({"writes": clean(label.writes), "wc": round(float(label.writes_conf), 2)} if kind == "ov" else {})},
                "act": {"top": round(float(row.act_top), 2), "max": round(float(row.act_max), 2), "rate": round(float(row.rate), 4), "slices": [round(float(row[f"rate_{name}"]), 4) for name in ("free", "prompted", "dialogue")]},
                "peaks": counts(row.peak_tokens, 6),
                "next": counts(row.next_tokens, 5),
                "meets": looks,
                **wrote,
                **({} if kind == "ov" else {"shifted": bool(reads.at[at, "shifted"])}),
                **({"other": title(other[second] if kind == "ov" else other.fires)} if other.fires else {}),
                "links": {name: found for name, found in ({
                    "mlp": links(source, "v_driven_mlp"), "ov": links(source, "v_driven_ov"), "k": links(source, "driven_k"), "q": links(source, "driven_q"),
                } if kind == "ov" else {
                    "mlp": links(source, "driven_mlp"), "ov": links(source, "driven_ov"), "feeds": links(source, "feeds_ov"), "pairs": partners(source, layer),
                }).items() if found},
            })
            lines[kind][-1][int(n)] = [[line, english.get(line, ""), much] for line, much in list(kept.items())[:KEEP[kind]]]
            missing |= {line for line, said, _ in lines[kind][-1][int(n)] if not said}


def write(path, what):
    path.write_text(json.dumps(what, ensure_ascii=False, separators=(",", ":"), default=lambda value: value.item()) + "\n")
    return f"{path.name}: {path.stat().st_size / 1e3:.0f} kB"


print(write(UNITS, units), {kind: [len(layer) for layer in layers] for kind, layers in units.items()})
print(write(LINES, lines), f"{len(missing)} lines without English")

rows = pd.read_parquet(folder / "tokens/reads.parquet").sort_values("count", ascending=False)
tokens = []
for row in rows.itertuples():
    reads = [[[shown(str(token)), round(float(value), 4 if name == "write_R" else 3)] for token, value in list(zip(getattr(row, f"{name}_str").split(" | "), getattr(row, f"{name}_val")))[:12]] for name in ("write_R", "write_R_z", "read_S", "read_S_z")]
    tokens.append({"id": int(row.token), "token": shown(row.token_str), "count": int(row.count), "leads": reads[0], "leadsMost": reads[1], "after": reads[2], "afterMost": reads[3]})
print(write(TOKENS, tokens), len(tokens))
Path(sys.argv[1]).with_name("untranslated.json").write_text(json.dumps(sorted(missing), ensure_ascii=False))
