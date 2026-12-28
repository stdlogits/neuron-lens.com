"""Gemma 4's images and sounds: what each MLP neuron's sign responds to in them, and the documents themselves."""
import base64
import json
import os

import numpy as np
import pyarrow.parquet as pq
from shape import CATALOG, OUT, PROFILE
from words import CAPTION_EN, encoded, hubs_of, mat, merged, num, shorten

MEDIA = PROFILE.get("media", [])
DOC_BLOCK = 2048  # documents to a file
CROSS = 0.95  # a cross-modal rank past this passes (findings §17)
FLAG = {"image": 1 << 5, "audio": 1 << 6}
FLAG_CROSSMODAL = 1 << 7


def table(rel):
    file = f"{CATALOG}/{rel}.parquet"
    return pq.read_table(file) if os.path.exists(file) else None


def optimised(modality):
    """(layer, unit, pole) -> the optimised read (findings §16) and its held-out gain: an image patch as a PNG data URL, or a
    40 ms frame as 640 int16 samples, base64, peak-normalised."""
    t = table(f"mlp_neurons/{modality}_optimised")
    out = {}
    for r in t.to_pylist() if t is not None else ():
        o = {"gain": num(r["gain"]), "lens": num(r["gain_lens"]), "base": num(r["act_base"])}
        if modality == "image":
            o["png"] = "data:image/png;base64," + base64.b64encode(r["opt_png"]["bytes"]).decode()
        else:
            wave = np.asarray(r["opt_wave"], np.float32)
            wave = wave / max(float(np.abs(wave).max()), 1e-6)
            o["wave"] = base64.b64encode(np.round(wave * 32767).astype("<i2").tobytes()).decode()
        out[r["layer"], r["unit"], r["pole"]] = o
    return out


OPTIMISED = {m: optimised(m) for m in MEDIA}
COLUMNS = ["unit", "pole", "label", "label_z", "labels_str", "sig", "stable", "auroc_heldout", "top_doc", "top_val", "text_fire_rank", "text_read_rank", "text_write_rank"]


def of_layer(L):
    """Per modality, each row of the layer's media evidence (findings §16, §17)."""
    out = {}
    for m in MEDIA:
        t = table(f"mlp_neurons/{m}/L{L:02d}")
        if t is None:
            continue
        w_ids, wz_ids = mat(t, "write_R_ids", np.int32), mat(t, "write_R_z_ids", np.int32)
        hub, rows = hubs_of(w_ids), []
        for i, r in enumerate(t.select(COLUMNS).to_pylist()):
            ranks = [num(r[f"text_{k}_rank"]) for k in ("fire", "read", "write")]
            raw = merged([int(x) for x in w_ids[i] if x >= 0 and not hub[x]], limit=16)
            # label_z is signed like the activation; the page shows it toward this pole.
            row = {"label": r["label"], "z": num(r["label_z"] * r["pole"]), "auroc": num(r["auroc_heldout"]), "reliable": bool(r["sig"] and r["stable"]),
                   "labels": [x.strip() for x in (r["labels_str"] or "").split(" | ") if x.strip()][:6],
                   "top": [[int(d), num(v)] for d, v in zip(r["top_doc"][:8], r["top_val"][:8])],
                   "write": encoded(raw), "writeZ": encoded(merged([int(x) for x in wz_ids[i] if x >= 0], skip=frozenset(k for _, _, k in raw), limit=12)),
                   "ranks": ranks if any(x is not None for x in ranks) else None}
            if o := OPTIMISED[m].get((L, r["unit"], r["pole"])):
                row["opt"] = o
            rows.append(row)
        out[m] = rows
    return out


def crossmodal(m):
    return bool(m["reliable"] and m["ranks"] and all(x is not None and x >= CROSS for x in m["ranks"]))


def flags(poles):
    out = 0
    for m, row in (item for p in poles for item in p.get("media", {}).items()):
        out |= (FLAG[m] if row["reliable"] else 0) | (FLAG_CROSSMODAL if crossmodal(row) else 0)
    return out


def documents():
    """Each image's or sound's source, labels (without the source prefix), caption and link, DOC_BLOCK to a file: {s, l, c, u},
    with en: [English, language] for a translated caption and h: [pack, offset, length] for one scripts/neurons/media.py
    packed. AudioSet links go to the clip's place in its video."""
    for m in MEDIA:
        t = table(f"media/{m}_docs")
        if t is None:
            continue
        folder = f"{OUT}/media/{m}"
        hosted = {int(k): v for k, v in json.load(open(f"{folder}/hosted.json")).items()} if os.path.exists(f"{folder}/hosted.json") else {}
        rows = sorted(t.to_pylist(), key=lambda r: r["doc"])
        os.makedirs(folder, exist_ok=True)
        for b in range(0, len(rows), DOC_BLOCK):
            block = []
            for r in rows[b:b + DOC_BLOCK]:
                link = r["link"] if isinstance(r["link"], str) else ""
                ref = json.loads(r["ref"]) if r["ref"] else {}
                if r["source"] == "audioset" and ref.get("video_id"):
                    start = ref.get("start_seconds") or ref.get("start") or 0
                    link = f"https://www.youtube.com/watch?v={ref['video_id']}" + (f"&t={int(float(start))}s" if start else "")
                caption = r["caption"] if isinstance(r["caption"], str) else ""
                row = {"s": r["source"], "l": [x.split(":", 1)[-1].strip() for x in (r["labels"] or "").split(" | ") if x.strip()][:4], "c": shorten(caption, 160), "u": link}
                if caption in CAPTION_EN:
                    row["en"] = [shorten(CAPTION_EN[caption][0], 160), CAPTION_EN[caption][1]]
                if r["doc"] in hosted:
                    row["h"] = hosted[r["doc"]]
                block.append(row)
            json.dump({"first": rows[b]["doc"], "docs": block}, open(f"{folder}/d{b // DOC_BLOCK:03d}.json", "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"), allow_nan=False)
        print(f"media documents, {m}: {len(rows)}, shown {len(hosted)}", flush=True)
