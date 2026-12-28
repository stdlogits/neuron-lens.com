"""Heads and experts: the units whose channels are neurons. Each is stored as a neuron is, with one reading and no signs."""
import collections
import os

import headers
import links
import numpy as np
from search import Postings, label_weights, search_weights
from shape import LAYERS, MANIFEST, OUT, SLICES, blocks_at, path, units_at
from units import Labels, Lists, Packs, agreement, dump, plain, read
from words import col, contexts, counts, label_words, mat, num, pairs, shorten, stem

# A head's roles, at the thresholds of neuron-lens's attention patterns (findings §10), and Gemma 4's in images
# (checks/head_media.py, findings §18).
(ROLE_INDUCTION, ROLE_DUPLICATE, ROLE_PREVIOUS, ROLE_SELF, ROLE_SINK, ROLE_CARRIES, ROLE_NAMES) = (1 << k for k in range(7))
Q = 0.05  # a media test passes at this q-value


def slot_rows(table, names):
    return table.select([n for n in names if n in table.column_names]).to_pylist()


class Blocks:
    """The tables of a model's heads or experts, whole: a read's hubs and percentiles are over all of them."""

    def __init__(self, site):
        self.site = site
        self.acts, self.drivers, self.weights, self.firings, labels = (read(site, t) for t in ("acts", "drivers", "reads", "firings", "labels"))
        n = self.n = self.acts.num_rows
        self.layer, self.unit = (col(self.acts, k).astype(int) for k in ("layer", "unit"))
        for t in (self.drivers, self.weights, self.firings, labels):
            assert t is None or ((col(t, "layer") == self.layer).all() and (col(t, "unit") == self.unit).all()), f"{site} tables out of order"
        self.labels = Labels(labels, n)
        self.labelled = self.labels.any()
        # A read is listed at the layers that have it (a DeltaNet's β, a gated head's gate), and measured across them all.
        self.header = {L: headers.reads(site, L) for L in range(LAYERS)}
        self.stream_header = {L: headers.stream(site, L) for L in range(LAYERS)}
        self.reads, self.stream = Lists(self.weights, self.every(self.header)), Lists(self.firings, self.every(self.stream_header))
        self.header, self.stream_header = ({L: [h for h in hs if h["col"] in lists.ids] for L, hs in by.items()}
                                           for by, lists in ((self.header, self.reads), (self.stream_header, self.stream)))
        self.act = slot_rows(self.acts, ["act_top", "act_max", "rate", *[f"rate_{s}" for s in SLICES], "contexts", "next_tokens", "src_tokens", "cur_mode", "next_mode", "src_mode",
                                         "kv_head", "sink", "prev", "self", "induction", "duplicate", "routed", "weight", *[f"routed_{s}" for s in SLICES]])
        self.peaks = [counts(s) for s in self.acts.column("peak_tokens").to_pylist()]
        self.firing_count = col(self.firings, "n_firings").astype(int) if self.firings is not None else None
        self.copy = slot_rows(self.weights, ["ov_R_copy", "ov_S_copy", "qk_self_S", "qk_self_R", "qk_ov_rho", "qk_ctx_rho"])
        self.lists = {k: (mat(self.drivers, f"{k}_ids", np.int32), mat(self.drivers, f"{k}_val")) for k in ("drivers", "keys", "routes")
                      if self.drivers is not None and f"{k}_ids" in self.drivers.column_names}
        self.media = {m: t.to_pylist() for m in ("image", "audio") if site == "head" and (t := read(site, m)) is not None}
        if site == "head":
            at, pos = mat(self.acts, "src_pos", np.int32), mat(self.acts, "top_pos", np.int32)
            self.away = np.where(at >= 0, pos - at, -1)

    @staticmethod
    def every(by_layer):
        seen = {}
        for hs in by_layer.values():
            for h in hs:
                seen.setdefault(h["col"], h)
        return list(seen.values())

    def list_of(self, name, i):
        """A drivers table's list: the tokens its output is largest at, a head's as the key, an expert's by its router."""
        if name not in self.lists:
            return []
        ids, vals = self.lists[name]
        return pairs(ids[i], vals[i])

    def pole(self, i):
        a, L = self.act[i], self.layer[i]
        out = {"pole": 0, "score": round(float(self.labels.score[i] if self.labelled else agreement(self.peaks[i])), 3), "labels": self.labels.of(i), "silent": False,
               "reads": self.reads.of(i, header=self.header[L]), "peaks": self.peaks[i], "next": counts(a.get("next_tokens")), "contexts": contexts(a["contexts"]),
               "act": {"top": num(a["act_top"]) or 0, "max": num(a["act_max"]) or 0, "rate": num(a["rate"]) or 0, "slices": [num(a[f"rate_{s}"]) or 0 for s in SLICES]},
               "drivers": self.list_of("drivers", i)}
        if self.firings is not None:
            out["stream"] = self.stream.of(i, header=self.stream_header[L])
        if self.site == "head":
            out["elsewhere"] = {"tokens": counts(a["src_tokens"]), "share": num(a["src_mode"]),
                                "at": [[int(d), None] if d >= 0 else None for d in self.away[i][:len(out["contexts"])]]}
        return out

    def head(self, i):
        a, c = self.act[i], self.copy[i]
        # In image and audio contexts: reading the media against an even spread, attention within it and to grid neighbours,
        # the content-carrier z, and the label-writer score.
        media = {m: {k: num(rows[i][name]) for k, name in (("read", "read_ratio"), ("within", "within"), ("nbr", "nbr"), ("content", "content_z"), ("write", "write_mid"), ("writeQ", "write_mid_q"))}
                 for m, rows in self.media.items()}
        img = media.get("image", {})
        roles = ((ROLE_INDUCTION if a["induction"] > 0.3 else 0) | (ROLE_DUPLICATE if a["duplicate"] > 0.3 else 0)
                 | (ROLE_PREVIOUS if a["prev"] > 0.5 else 0) | (ROLE_SELF if a["self"] > 0.5 else 0) | (ROLE_SINK if a["sink"] > 0.9 else 0)
                 | (ROLE_CARRIES if (img.get("content") or 0) > 3 else 0) | (ROLE_NAMES if img.get("writeQ") is not None and img["writeQ"] <= Q else 0))
        return {"kv": int(a["kv_head"]), "roles": roles, "pattern": [num(a[k]) or 0 for k in ("sink", "prev", "self", "induction", "duplicate")],
                "copy": {k: num(c.get(name)) for k, name in (("ovR", "ov_R_copy"), ("ovS", "ov_S_copy"), ("selfS", "qk_self_S"), ("selfR", "qk_self_R"), ("qkOv", "qk_ov_rho"), ("qkCtx", "qk_ctx_rho"))},
                "keys": self.list_of("keys", i), "modes": [num(a["cur_mode"]) or 0, num(a["src_mode"]) or 0],
                **({"firings": int(self.firing_count[i])} if self.firing_count is not None else {}), **({"media": media} if media else {})}

    def expert(self, i):
        a, c = self.act[i], self.copy[i]
        return {"routed": num(a["routed"]) or 0, "routedSlices": [num(a[f"routed_{s}"]) or 0 for s in SLICES], "weight": num(a["weight"]) or 0,
                "copy": {"ovR": num(c.get("ov_R_copy")), "ovS": num(c.get("ov_S_copy"))}, "routes": self.list_of("routes", i),
                "modes": [num(a["cur_mode"]) or 0, num(a["next_mode"]) or 0], **({"firings": int(self.firing_count[i])} if self.firing_count is not None else {})}


def build(site):
    """Writes a model's heads or experts: ``<site>/rows.json`` for the atlas, and a layer's records and details as a layer
    of neurons has them. Returns its layers' entries in the index, whether it is labelled, and its words."""
    if not os.path.exists(path(site, "acts")):
        return None
    b = Blocks(site)
    postings, metas, rows = Postings(), [None] * LAYERS, []
    by_layer = collections.defaultdict(list)
    for i, L in enumerate(b.layer):
        by_layer[int(L)].append(i)
    inputs = links.OWN[site]
    mix = np.stack([np.stack([col(b.firings, f"{c}_{k}_share").astype(float) for k in ("mlp", "head", "emb")], 1) if b.firings is not None else np.full((b.n, 3), np.nan)
                    for c in inputs], 1)
    for L, idxs in by_layer.items():
        first = links.span(site, L)[0]
        assert [int(b.unit[i]) for i in idxs] == list(range(units_at(site, L))), f"{site} L{L}: rows out of order"
        folder, titles, where = f"{OUT}/{site}/L{L:02d}", [], []
        packs = Packs(folder)
        for i in idxs:
            pole, facts = b.pole(i), getattr(b, site)(i)
            said = pole["labels"]
            peaks = " · ".join(plain(b.peaks[i], 4))
            texts = [text for text, _ in said.values()]
            # Its title elsewhere is what it writes, which held up best when checked blind.
            title, sure = (said.get("writes") or ["", 0]) if said else (peaks, 0)
            titles.append((shorten(title, 110), sure, 1 if said else 0))
            if site == "head" or not said:  # heads are few: each by all its words
                weights, shown = search_weights(b.header[L], pole["reads"], pole["peaks"], texts) if site == "head" else (collections.Counter(), {})
                weights = dict(weights.most_common(40))
            else:
                weights, shown = label_weights(texts)
            postings.add(first + int(b.unit[i]), weights, shown, {stem(w) for w in label_words(title)} if said else (), pole["score"])
            where.append(packs.add({"unit": int(b.unit[i]), "poles": [pole], site: facts}))
            rows.append({"layer": L, "unit": int(b.unit[i]), "labels": {f: [shorten(text, 72), c] for f, (text, c) in said.items()}, "score": pole["score"],
                         **({} if said else {"title": peaks}),
                         **({k: facts[k] for k in ("kv", "roles", "pattern")} if site == "head" else {"routed": facts["routed"], "weight": facts["weight"], "rate": pole["act"]["rate"]})})
        packs.file.close()
        out = links.records(site, L, links.of_layer(L), mix[idxs], [t for t, _, _ in titles], np.array([round(c * 100) for _, c, _ in titles]),
                            np.array([w for _, _, w in titles]), np.array(where, np.int64))
        metas[L] = {"units": len(idxs), "blocks": blocks_at(site, L), **links.write_records(folder, out, 1), "reads": b.header[L], "stream": b.stream_header[L],
                    "stats": {"silent": 0, "conf": num(b.labels.best[idxs].mean())}}
    dump({"rows": rows}, f"{OUT}/{site}/rows.json")
    print(f"{site}s: {b.n}", flush=True)
    return {"layers": metas, "labelled": b.labelled, "postings": postings.packed()}


def shared_gates():
    """What opens each sparse layer's gated shared expert (``experts/shared.parquet``): its reads, by layer."""
    file = MANIFEST["aux_tables"].get("shared_expert") and read("expert", "shared")
    if not file:
        return {}
    lists = Lists(file, headers.shared(0))
    first = col(file, "shared_start").astype(int)
    return {int(L): {"first": int(first[i]), "header": (header := headers.shared(int(L))), "reads": lists.of(i, header=header)}
            for i, L in enumerate(col(file, "layer").astype(int))}
