"""A layer's neurons of one kind: every unit's detail, title, legibility and words for search, whichever of the five it is."""
import collections
import json
import os
import zlib

import headers
import links
import media
import numpy as np
import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.parquet as pq
from search import Postings, label_weights, search_weights
from shape import MODEL, OUT, PLAN, POLES, ROWS, SLICES, blocks_at, fitted_at, path, poles_of, span, units_at
from words import (JUNK, LIMIT, STEM, TOKS, col, contexts, counts, encoded, hubs_of, label_words, mark_held, mat, merged, num, pairs,
                   percentiles, shorten, stem)

PACK = 20 * 2**20  # a units pack's size at most: the edge fetches a pack whole for its first range, then cuts from its copy
TOP = 64  # the firings each unit's tables keep
LEGIBLE = 48  # a layer's Most legible list (the site's LEGIBLE)
SILENT = 0.05  # a unit whose typical firing is under this, or this much of its layer's median where that is under 1, is near-silent (§2)
PINNED = {("qwen3-8b", 8, 344), ("gemma-4-12b", 33, 12225), ("gemma-4-12b", 14, 8313), ("gemma-4-12b", 37, 7165)}  # the site's own examples stay listed and searchable
# Flags of a row in rows.json.
(FLAG_DETECTOR, FLAG_PREDICTS, FLAG_SUPPRESSES, FLAG_PLUS_WRITES, FLAG_MINUS_WRITES,
 FLAG_IMAGE, FLAG_AUDIO, FLAG_CROSSMODAL) = (1 << k for k in range(8))
# A label's facet by what the catalog's labels table calls it on each kind.
FACETS = {"fires": ("fires", "key"), "attends": ("attends", "query", "matched"), "routed": ("routed",), "writes": ("writes",)}
MATCHED = ("qk", "k", "q")  # what finds a position: titled by both ends, the key's then the query's


def read(site, table, L=None, side=None):
    """A table's rows, a QK neuron's one side of them; None where the catalog has no such table."""
    file = path(site, table, L)
    if not os.path.exists(file):
        return None
    t = pq.read_table(file)
    return t.filter(pc.equal(t.column("side"), side)) if side and "side" in t.column_names else t


def plain(peaks, n):
    """The first n tokens of a count list that read as text, for a title: no blank, no piece of a character."""
    return [t.strip() for t, _ in peaks if t.strip() and "\ufffd" not in t][:n]


def agreement(peaks):
    """How far a unit's top firings agree: the share of them on their four commonest tokens."""
    return sum(c for _, c in peaks[:4]) / TOP


class Labels:
    """The labeller's words for a table's units, by facet, with its confidence in each."""

    def __init__(self, table, n):
        self.text, self.conf = {}, {}
        for facet, names in FACETS.items():
            name = next((x for x in names if table is not None and x in table.column_names), None)
            if name:
                self.text[facet] = [x or "" for x in table.column(name).to_pylist()]
                self.conf[facet] = np.nan_to_num(col(table, f"{name}_conf").astype(float))
        conf = np.stack([*self.conf.values(), np.zeros(n)])
        self.best = conf.max(0)
        self.score = self.best + (conf.sum(0) - self.best) / 3  # how sure of its surest label, then a third of each other

    def of(self, i):
        return {f: [text[i], round(float(self.conf[f][i]), 2)] for f, text in self.text.items() if text[i]}

    def any(self):
        return any(any(text) for text in self.text.values())


class Lists:
    """A table's token lists, for the reads a layer's units show."""

    def __init__(self, table, header):
        self.header = [h for h in header if table is not None and f"{h['col']}_ids" in table.column_names]
        self.ids = {h["col"]: mat(table, f"{h['col']}_ids", np.int32) for h in self.header}
        self.pct = {c: percentiles(ids, mat(table, f"{c}_val")) for c, ids in self.ids.items()}
        self.hubs = {c: None if c.endswith("_z") else hubs_of(ids) for c, ids in self.ids.items()}

    def tokens(self, i, h):
        c = h["col"]
        hubs = self.hubs[c]
        return merged([int(t) for t in self.ids[c][i] if t >= 0 and (hubs is None or not hubs[t])], limit=LIMIT[h["trust"]])

    def of(self, i, shared=frozenset(), measured=frozenset(), header=None):
        return [[int(self.pct[h["col"]][i]), encoded(self.tokens(i, h), shared, measured)] for h in header or self.header]


class Side:
    """One reading of a layer's units, by row: a neuron's, or a QK neuron's key or query."""

    def __init__(self, site, L, side=None):
        self.site, self.side = site, side
        self.acts, drivers, self.weights = (read(site, t, L, side) for t in ("acts", "drivers", "reads"))
        self.firings = read(site, "firings", L, side)
        n = self.n = self.acts.num_rows
        layer, unit, pole = (col(self.acts, k).astype(int) for k in ("layer", "unit", "pole"))
        per = units_at(site, L)
        assert n == per * poles_of(site) and (layer == L).all() and (unit == np.tile(np.arange(per), poles_of(site))).all() \
            and (pole == np.repeat([1, -1][:poles_of(site)], per)).all(), f"{site} L{L}: rows out of order"
        for t in (drivers, self.weights, self.firings):  # the tables mirror one another, row for row
            assert t is None or ((col(t, "unit") == unit).all() and (col(t, "pole") == pole).all()), f"{site} L{L}: tables out of order"
        self.pole = pole
        self.reads = Lists(self.weights, headers.reads(site, L))
        self.stream = Lists(self.firings, headers.stream(site, L, side))
        self.drivers = (mat(drivers, "drivers_ids", np.int32), mat(drivers, "drivers_val"))
        self.summed = mat(drivers, "drivers_sum_ids", np.int32) if side == "k" else None
        self.top = np.nan_to_num(col(self.acts, "act_top").astype(float))
        self.rate = np.nan_to_num(col(self.acts, "rate").astype(float))
        fires = self.top[self.top > 0]
        self.silent = ~(self.top >= SILENT * min(1.0, float(np.median(fires)))) if len(fires) else np.ones(n, bool)
        if "live" in self.weights.column_names:  # a fitted head's last directions can carry nothing
            self.silent |= ~col(self.weights, "live").astype(bool)
        mode = {k: np.nan_to_num(col(self.acts, f"{k}_mode").astype(float)) >= 1 / 3 for k in ("cur", "next")}
        self.detector = [None if quiet else "token" if a else "next" if b else None for a, b, quiet in zip(mode["cur"], mode["next"], self.silent)]
        self.rows = self.acts.select(["act_max", *[f"rate_{s}" for s in SLICES], "pos_share", "next_tokens", "contexts"]).to_pylist()
        self.peaks = [counts(s) for s in self.acts.column("peak_tokens").to_pylist()]
        self.lag = col(self.weights, "lag").astype(int) if "lag" in self.weights.column_names else None
        self.found = self.other()

    def other(self):
        """Where each row's top firings looked (``src_*``), or for a K or Q neuron the position its match was at (``match_*``)."""
        name = "match" if self.site in ("k", "q") else "src"
        if self.firings is None or f"{name}_contexts" not in self.firings.column_names or self.side == "k":
            return None
        f = self.firings
        at, pos = mat(f, f"{name}_pos", np.int32), mat(self.acts, "top_pos", np.int32)
        return {"contexts": f.column(f"{name}_contexts").to_pylist(), "tokens": [counts(s) for s in f.column(f"{name}_tokens").to_pylist()],
                "seen": (at >= 0).sum(1), "away": np.where(at >= 0, np.abs(pos - at), -1), "share": mat(f, f"{name}_share"),
                "head": mat(f, "match_head", np.int32) if "match_head" in f.column_names else None,
                "self": col(f, "self_share").astype(float) if "self_share" in f.column_names else None}

    def held(self, i, n=3):
        """The tokens a key that reads a step or two back holds there: what its summed drivers name."""
        if self.side != "k" or self.lag[i] <= 0:
            return []
        return merged([int(t) for t in self.summed[i] if t >= 0 and not JUNK[t]], limit=n)

    def words(self, i, n=3):
        """The tokens it fires on, or holds, for a title."""
        return [TOKS[t].strip() for t, _, _ in self.held(i, n)] or plain(self.peaks[i], n)

    def detail(self, i):
        reads, families = [], collections.defaultdict(set)
        for h in self.reads.header:
            toks = self.reads.tokens(i, h)
            reads.append((int(self.reads.pct[h["col"]][i]), toks))
            # What its write adds beyond what it reads names its write's own words again: no second opinion.
            if h["trust"] != "weak" and not h["col"].startswith("write_orth"):
                families[h["col"].removesuffix("_z")] |= {k for _, _, k in toks if k and not k.startswith("\u0001")}
        fams = list(families.values())
        shared = set().union(*[a & b for j, a in enumerate(fams) for b in fams[j + 1:]]) if len(fams) > 1 else set()
        every = set().union(*fams) if fams else set()
        ids, vals = self.drivers
        measured = ({STEM[t] for t in ids[i][:20] if t >= 0 and not JUNK[t]} | {stem(t) for t, _ in self.peaks[i]}) - {""}
        a = self.rows[i]
        out = {"reads": [[pct, encoded(toks, shared, measured)] for pct, toks in reads],
               "act": {"top": num(self.top[i]), "max": num(a["act_max"]) or 0, "rate": num(self.rate[i]),
                       "slices": [num(a[f"rate_{s}"]) or 0 for s in SLICES], "pos": num(a["pos_share"])},
               "peaks": self.peaks[i], "next": counts(a["next_tokens"]), "contexts": contexts(a["contexts"]),
               "drivers": pairs(ids[i], vals[i]), "silent": bool(self.silent[i]), "detector": self.detector[i]}
        if self.firings is not None:
            out["stream"] = self.stream.of(i, every, measured)
        if self.found:
            f = self.found
            marked, tokens, seen = contexts(f["contexts"][i]), f["tokens"][i], int(f["seen"][i])
            if marked:
                out["contexts"] = marked
            at = [[int(f["away"][i][j]), num(f["share"][i][j]), *([int(f["head"][i][j])] if f["head"] is not None else [])]
                  if f["away"][i][j] >= 0 else None for j in range(len(out["contexts"]))]
            out["elsewhere"] = {"tokens": tokens, "at": at, "share": num(tokens[0][1] / seen) if tokens and seen else None,
                                **({"self": num(f["self"][i])} if f["self"] is not None else {})}
        if self.lag is not None:
            out |= {"lag": int(self.lag[i]), "tap": num(col(self.weights, "tap")[i]), "gate": num(self.gate[i])}
            if self.side == "k" and self.lag[i] > 0:
                out["contexts"] = [[mark_held(c[0], int(self.lag[i])), *c[1:]] for c in out["contexts"]]
                out["holds"] = encoded(self.held(i, 8))
        return out

    @property
    def gate(self):
        """A QK side's strength at its top firings: how hard a key writes (β), how large a query is."""
        if not hasattr(self, "_gate"):
            vals = mat(self.acts, "top_side_val")[:, :16]
            ok = np.isfinite(vals)
            self._gate = np.where(ok.any(1), np.where(ok, vals, 0).sum(1) / np.maximum(ok.sum(1), 1), np.nan)
        return self._gate


def mixes(site, L, sides):
    """What each input is made of in context: the shares of it from MLP neurons, attention and the embedding."""
    out = []
    for side in sides:
        for c in links.OWN[site] if side.side is None else (side.side,):
            if c == "g" and fitted_at("ov", L):
                continue
            prefix = f"{c}_" if site in ("ov", "head", "expert") else ""
            f = side.firings
            out.append(np.stack([col(f, f"{prefix}{k}_share").astype(float) for k in ("mlp", "head", "emb")], 1) if f is not None else np.full((side.n, 3), np.nan))
    return np.stack(out, 1)


class Packs:
    """Details end to end in ``units-<pp>.bin``, each deflated JSON."""

    def __init__(self, folder):
        os.makedirs(folder, exist_ok=True)
        self.folder, self.pack, self.at = folder, 0, 0
        self.file = open(f"{folder}/units-00.bin", "wb")

    def add(self, detail):
        raw = zlib.compress(json.dumps(detail, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode("utf-8"), 9)
        if self.at + len(raw) > PACK:
            self.file.close()
            self.pack, self.at = self.pack + 1, 0
            self.file = open(f"{self.folder}/units-{self.pack:02d}.bin", "wb")
        self.file.write(raw)
        where = (self.pack, self.at, len(raw))
        self.at += len(raw)
        return where


def dump(value, file):
    os.makedirs(os.path.dirname(file), exist_ok=True)
    with open(file, "w", encoding="utf-8") as f:
        json.dump(value, f, ensure_ascii=False, separators=(",", ":"), allow_nan=False)


def layer(site, L, labelled):
    """Writes ``<site>/L<ll>/``; returns the layer's entry in the index, its easiest rows, its scores and its words."""
    if not os.path.exists(path(site, "acts", L)):
        return None
    sides = [Side(site, L, s) for s in ("k", "q")] if site == "qk" else [Side(site, L)]
    main = sides[-1]  # a QK neuron's own reading is its query's, its key's beside it
    per, poles, n = units_at(site, L), poles_of(site), main.n
    t = read(site, "labels", L)
    assert t is None or ((col(t, "unit") == np.tile(np.arange(per), poles)).all() and (col(t, "pole") == main.pole).all()), f"{site} L{L}: labels out of order"
    labels = Labels(t, n)
    silent = np.logical_and.reduce([s.silent for s in sides])
    detector = np.array([any(s.detector[i] for s in sides) for i in range(n)])
    sensed = media.of_layer(L) if site == "mlp" else {}
    if labelled:
        score = np.where(silent, -1.0, labels.score)
    else:
        # Before it is labelled: how far its top firings agree (a QK neuron's, both sides'), and for a fitted direction how
        # well a fit to half of the text finds it again, since one that comes and goes with the sample means little.
        agree = np.mean([[agreement(p) for p in s.peaks] for s in sides], axis=0)
        found = np.nan_to_num(col(main.weights, "stability").astype(float)) if "stability" in main.weights.column_names else 1.0
        score = np.where(silent, -1.0, agree * found)
    by_unit = score.reshape(poles, per)
    unit_score = by_unit.max(0) + 0.25 * by_unit.min(0) if poles == 2 else by_unit[0]

    def matched(i):
        """Both ends of what finds a position, the key's and the query's."""
        if site == "qk":
            return sides[0].words(i), sides[1].words(i)
        other = plain(main.found["tokens"][i], 3) if main.found else []
        return (main.words(i), other) if site == "k" else (other, main.words(i))

    def title(i):
        """A sign's title, whether it is what it writes, and the labeller's confidence in it: its clearer label, or both ends
        of what finds a position; unlabelled, its reliable media label or its tokens."""
        said = {f: text[i] for f, text in labels.text.items() if text[i]}
        if site in MATCHED:
            if said.get("fires") or said.get("attends"):
                held, asked = said.get("fires", ""), said.get("attends", "")
                conf = min(labels.conf[f][i] for f in ("fires", "attends") if said.get(f))
                own, others, arrow = held, asked, "←" if site == "q" else "→"
                return f" {arrow} ".join(shorten(x, 52) for x in (own, others) if x), False, conf
            key, query = matched(i)
            own, others, arrow = (query, key, "←") if site == "q" else (key, query, "→")
            return f" {arrow} ".join(" · ".join(x) for x in (own, others) if x), False, 0.0
        if said.get("fires") or said.get("writes"):
            f, w = (labels.conf[k][i] for k in ("fires", "writes"))
            return (shorten(said.get("writes")), True, w) if w > f else (shorten(said.get("fires")), False, f)
        for m, rows in sensed.items():
            if rows[i]["reliable"]:
                return f"{m}: {rows[i]['label']}", False, 0.0
        return " · ".join(plain(main.peaks[i], 4)), False, 0.0

    column = lambda name, table=main.weights: col(table, name).astype(float) if table is not None and name in table.column_names else None  # noqa: E731
    cos = {k: column(name) for k, name in {"mlp": {"gate": "cos_write_gate", "up": "cos_write_up"}, "ov": {"value": "cos_write_value", "gate": "cos_write_gate"},
                                           "qk": {"key": "cos_key_query"}}.get(site, {}).items()}
    if fitted_at("ov", L):
        cos.pop("gate", None)
    gate_shared = column("gate_shared") if site == "ov" and not fitted_at("ov", L) else None
    beta = column("beta") if site == "k" else None
    flow = [column(k, main.firings) for k in ("parallel", "orthogonal", "n_firings")] if site == "mlp" and main.firings is not None else None
    skew, kurt = (column("vocab_skew"), column("vocab_kurt")) if site == "mlp" and L >= PLAN["late"] else (None, None)
    kurt_pct = np.searchsorted(np.sort(kurt), kurt) * 100 // n if kurt is not None else None
    fit = {k: column(k) for k in ("stability", "kurtosis", "rotary", "live")} if fitted_at(site, L) else None

    def pole_detail(i):
        p = {"pole": int(main.pole[i]), "score": round(float(max(score[i], 0)), 3), "labels": labels.of(i), **main.detail(i)}
        if site == "qk":
            p["key"] = sides[0].detail(i)
        if cos:
            p["cos"] = {k: num(v[i]) for k, v in cos.items() if v is not None}
        if gate_shared is not None:
            p["gateShared"] = num(gate_shared[i])
        if beta is not None:
            p["beta"] = num(beta[i])
        if flow:
            p["flow"] = [num(flow[0][i]), num(flow[1][i]), int(flow[2][i])]
        if kurt is not None and np.isfinite(kurt[i]) and np.isfinite(skew[i]):  # a pole that never fired has no shape
            p["shape"] = {"kurtPct": int(kurt_pct[i]), "skew": num(skew[i]),
                          "kind": ("predicts" if skew[i] > 0 else "suppresses") if kurt_pct[i] >= 90 else None}
        if sensed:
            p["media"] = {m: rows[i] for m, rows in sensed.items()}
        return p

    chosen = sorted(range(per), key=lambda u: -unit_score[u])[:LEGIBLE] if labelled and site == "mlp" else []
    chosen += [u for u in range(per) if site == "mlp" and (MODEL, L, u) in PINNED and u not in chosen]
    easiest, first = set(chosen), span(site, L)[0]
    folder, postings, rows = f"{OUT}/{site}/L{L:02d}", Postings(), []
    packs = Packs(folder)
    titles, conf, flags, where = [""] * n, np.zeros(n, np.uint8), np.zeros(n, np.uint8), np.zeros((n, 3), np.int64)
    for u in range(per):
        idxs = [u + per * p for p in range(poles)]
        details = [pole_detail(i) for i in idxs]
        for i, p in zip(idxs, details):
            texts = [text for text, _ in p["labels"].values()] + [m["label"] for m in p.get("media", {}).values() if m["reliable"]]
            text, writes, sure = title(i)
            titles[i], conf[i], flags[i] = text, round(sure * 100), (1 if writes else 0) | (2 if silent[i] else 0)
            if labelled:
                if u in easiest:  # by all its words; the rest by their labels' alone
                    weights, shown = search_weights(main.reads.header, p["reads"], p["peaks"], texts)
                    weights = dict(weights.most_common(40))
                else:
                    weights, shown = label_weights(texts)
                postings.add(first + i, weights, shown, {stem(w) for w in label_words(text)}, score[i])
            elif site in ("k", "q") and main.detector[i] == "token":
                # Not labelled yet, one that fires on a token is found by it and by what its match is on.
                weights = {k: 3 for t in sum(matched(i), []) if not t.startswith("\u0001") and (k := stem(t))}
                postings.add(first + i, weights, {}, set(weights), score[i])
        where[idxs] = packs.add({"unit": u, **({"fit": {"live": bool(fit["live"][u]), **{k: num(fit[k][u]) for k in ("stability", "kurtosis")},
                                                       **({"rotary": bool(fit["rotary"][u])} if fit["rotary"] is not None else {})}} if fit else {}), "poles": details})
        shapes = {(p.get("shape") or {}).get("kind") for p in details}
        row_flags = ((FLAG_DETECTOR if detector[idxs].any() else 0) | (FLAG_PREDICTS if "predicts" in shapes else 0) | (FLAG_SUPPRESSES if "suppresses" in shapes else 0)
                     | (FLAG_PLUS_WRITES if flags[u] & 1 else 0) | (FLAG_MINUS_WRITES if poles == 2 and flags[u + per] & 1 else 0) | media.flags(details))
        rows.append([titles[u], titles[u + per] if poles == 2 else "", num(max(unit_score[u], 0)), row_flags, int(conf[u]), int(conf[u + per]) if poles == 2 else 0])
    packs.file.close()
    meta = {"units": per, "blocks": blocks_at(site, L),
            **links.write_records(folder, links.records(site, L, links.of_layer(L), mixes(site, L, sides), titles, conf, flags, where), poles),
            "reads": main.reads.header, "stream": main.stream.header,
            **({"key": {"reads": sides[0].reads.header, "stream": sides[0].stream.header}} if site == "qk" else {}),
            "stats": {"silent": num(silent.mean()), "detector": num((detector & ~silent).mean()), "conf": num(labels.best.mean()),
                      **{m: num(np.mean([r["reliable"] for r in rows_m])) for m, rows_m in sensed.items()}}}
    dump({"rows": rows}, f"{folder}/rows.json")
    print(f"{site} L{L:02d}: {per} units, silent {silent.mean():.2f}, {out_bytes(folder)}", flush=True)
    return {"meta": meta, "easiest": [{"site": site, "layer": L, "unit": u, **dict(zip(("plus", "minus", "score", "flags", "plusConf", "minusConf"), rows[u]))} for u in chosen],
            "scores": unit_score.astype(np.float32), "postings": postings.packed()}


def out_bytes(folder):
    return f"{sum(os.path.getsize(f'{folder}/{f}') for f in os.listdir(folder)) / 2**20:.1f} MiB"


assert POLES in (1, 2) and ROWS and pa
