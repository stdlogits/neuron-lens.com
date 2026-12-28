"""Connections: the catalog's graph turned round to each unit, and packed as links.bin records (FORMAT.md).

The catalog keeps a link once, in its destination layer's file (``graph/L<dst>.parquet``). ``spread`` reads each file once and
leaves, for every unit it names, the links that unit lists, in a scratch folder by that unit's layer; ``of_layer`` gathers
a layer's from every file that named it. A file at a time and a layer at a time, a mixture of experts' 650 million
shares never have to be sorted at once."""
import glob
import os

import numpy as np
import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.parquet as pq
from shape import CATALOG, CODE, FIRST, LAYERS, NEURONS, OUT_ROOT, MODEL, SITES, UNITS, blocks_at, ids_of, span, units_at
from words import utf8_fit

KEEP = 16  # links a unit keeps to a relation (the catalog keeps 64, findings §12)
INPUTS = ("read", "v", "g", "k", "q", "o", "r")
INPUT = {c: i for i, c in enumerate(INPUTS)}
OWN = {"mlp": ("read",), "ov": ("v", "g"), "qk": ("k", "q"), "k": ("k",), "q": ("q",), "head": ("v", "q", "k"), "expert": ("o", "r")}
RELATIONS = (*(f"weight:{c}" for c in INPUTS), "weight:out", *(f"driven:{c}" for c in INPUTS), "driven:out",
             *(f"with:{c}" for c in ("read", "v", "k", "q", "o")), "through", "feeds", "pairs", "matches")
RELATION = {r: i for i, r in enumerate(RELATIONS)}
SCRATCH = f"{OUT_ROOT}/.{MODEL}-links"
LINK = np.dtype([("own", "<u4"), ("other", "<u4"), ("relation", "u1"), ("value", "<f4"), ("aux", "<f4")])
ID_BITS = 24
HEAD, EXPERT = CODE["head"], CODE["expert"]


def codes(column, names):
    """A string column as its values' places in ``names`` (-1 for one not among them)."""
    d = column.combine_chunks().dictionary_encode()
    places = np.array([names.index(v) if v in names else -1 for v in d.dictionary.to_pylist()] or [-1], np.int64)
    return places[d.indices.to_numpy(zero_copy_only=False)]


def best(rows):
    """The KEEP largest links of each unit's each relation, by the size of their value; sorted by unit, relation, size."""
    order = np.lexsort((-np.abs(rows["value"]), rows["relation"], rows["own"]))
    rows = rows[order]
    key = rows["own"].astype(np.int64) * 64 + rows["relation"]
    starts = np.flatnonzero(np.r_[True, key[1:] != key[:-1]]) if len(key) else np.zeros(0, np.int64)
    rank = np.arange(len(key)) - np.repeat(starts, np.diff(np.r_[starts, len(key)]))
    return rows[rank < KEEP]


CHANNELS = (*INPUTS, "self", "pair", "through", "k_match", "q_match")
MECHANISMS = ("weight", "bilinear_M", "context_driven", "context_through", "context_feed", "context_match", "context_with")


def spread(m):
    """The links of destination layer ``m``, each at both its ends, by the layer of the unit that lists it."""
    file = f"{CATALOG}/graph/L{m:02d}.parquet"
    if not os.path.exists(file):
        return
    parts = []
    for batch in pq.ParquetFile(file).iter_batches(batch_size=1 << 22):
        t = pa.Table.from_batches([batch])
        n = lambda name, dtype=np.int64: t.column(name).to_numpy(zero_copy_only=False).astype(dtype)  # noqa: E731
        ranked = lambda name: pc.is_valid(t.column(name)).to_numpy(zero_copy_only=False)  # noqa: E731
        src, dst = codes(t.column("src_site"), SITES), codes(t.column("dst_site"), SITES)
        mechanism, channel = codes(t.column("mechanism"), MECHANISMS), codes(t.column("channel"), CHANNELS)
        value, aux = n("value", np.float32), n("aux", np.float32)
        into, out = ranked("rank_in"), ranked("rank_out")
        a, b = ids_of(src, n("src_layer"), n("src_unit"), n("src_pole")), ids_of(dst, n("dst_layer"), n("dst_unit"), n("dst_pole"))
        first_input = np.array([INPUT[OWN[site][0]] for site in SITES])
        channel = np.where(channel == CHANNELS.index("self"), first_input[dst], channel)

        def add(rows, own, other, relation, at):
            """Links listed by ``own``: ``relation`` a code or an array of them, ``at`` the input at the receiving end."""
            own_site, other_site = (src, dst) if own is a else (dst, src)
            # A neuron's links leave heads out: a head's part in anything is its OV neurons'.
            rows = rows & np.isfinite(value) & (value != 0) & ((other_site != HEAD) | (own_site >= HEAD))
            part = np.empty(int(rows.sum()), LINK)
            part["own"], part["value"], part["aux"] = own[rows], value[rows], aux[rows]
            part["other"] = other[rows] | (np.broadcast_to(at, rows.shape)[rows] << ID_BITS)
            part["relation"] = np.broadcast_to(relation, rows.shape)[rows]
            if len(part):
                parts.append(best(part))

        kind = lambda name: mechanism == MECHANISMS.index(name)  # noqa: E731
        by_input = lambda name: np.array([RELATION.get(f"{name}:{c}", 0) for c in CHANNELS])[channel]  # noqa: E731
        add(kind("weight") & into, b, a, by_input("weight"), channel)
        add(kind("weight") & out, a, b, RELATION["weight:out"], channel)
        add(kind("context_driven"), b, a, by_input("driven"), channel)
        # A share past 1 is a target firing near zero with its sources cancelling: it says nothing about who drives it.
        add(kind("context_driven") & (np.abs(value) <= 1), a, b, RELATION["driven:out"], channel)
        add(kind("context_with"), b, a, by_input("with"), channel)
        add(kind("context_through"), b, a, RELATION["through"], INPUT["v"])
        add(kind("context_feed"), a, b, RELATION["feeds"], INPUT["v"])
        add(kind("bilinear_M") & into, b, a, RELATION["pairs"], INPUT["q"])
        add(kind("bilinear_M") & out, a, b, RELATION["pairs"], INPUT["q"])
        add(kind("context_match") & (channel == CHANNELS.index("q_match")), b, a, RELATION["matches"], INPUT["q"])
        add(kind("context_match") & (channel == CHANNELS.index("k_match")), a, b, RELATION["matches"], INPUT["q"])
        through = kind("context_through") & np.isfinite(value) & (n("dst_pole") > 0)
        if through.any():
            parts.append(heads_through(m, a[through], n("dst_unit")[through], value[through]))
    if not parts:
        return
    rows = best(np.concatenate(parts))
    layer = layer_of(rows["own"])
    for L in np.unique(layer):
        np.save(f"{SCRATCH}/L{L:02d}-{m:02d}.npy", rows[layer == L])


def heads_through(m, source, unit, share):
    """What each head finds its positions through: its OV neurons' ``context_through`` shares, averaged over their + poles."""
    width = units_at("ov", m) // blocks_at("ov", m)
    key = (unit // width).astype(np.int64) << ID_BITS | source
    keys, at = np.unique(key, return_inverse=True)
    out = np.empty(len(keys), LINK)
    out["own"], out["other"] = FIRST[HEAD, m] + (keys >> ID_BITS), (keys & (1 << ID_BITS) - 1) | (INPUT["v"] << ID_BITS)
    out["relation"], out["value"], out["aux"] = RELATION["through"], np.bincount(at, weights=share) / width, np.nan
    return best(out)


_firsts = np.array([int(FIRST[s, L]) for s in range(len(SITES)) for L in range(LAYERS) if UNITS[s, L]])
_layers = np.array([L for s in range(len(SITES)) for L in range(LAYERS) if UNITS[s, L]])


def layer_of(ids):
    return _layers[np.searchsorted(_firsts, ids, side="right") - 1]


def of_layer(L):
    """Every link the units of layer ``L`` list, across every file that named them."""
    parts = [np.load(f) for f in sorted(glob.glob(f"{SCRATCH}/L{L:02d}-*.npy"))]
    return best(np.concatenate(parts)) if parts else np.empty(0, LINK)


# ---------- records

TITLE_AT, TITLE_BYTES, SHARES_AT = 16, 110, 128


def half(x):
    """As f16, a value past its range at its largest rather than infinite."""
    return np.clip(np.nan_to_num(x, nan=np.nan, posinf=65504, neginf=-65504), -65504, 65504).astype("<f2")


def records(site, L, links, mix, titles, conf, flags, where):
    """A layer's records of one kind, [units × signs, bytes to a record]: ``links`` from ``of_layer``, ``mix`` the shares of
    each input [rows, inputs, 3], ``where`` each row's detail (pack, offset, length)."""
    first, last = span(site, L)
    n, shares = last - first, mix.shape[1]
    rows = links[(links["own"] >= first) & (links["own"] < last)]
    row = (rows["own"] - first).astype(np.int64)
    key = row * 64 + rows["relation"]
    starts = np.flatnonzero(np.r_[True, key[1:] != key[:-1]]) if len(key) else np.zeros(0, np.int64)
    sizes = np.diff(np.r_[starts, len(key)])
    group_row = row[starts]
    groups = np.bincount(group_row, minlength=n)
    group_at = np.arange(len(starts)) - np.repeat(np.cumsum(groups) - groups, groups)  # a group's place in its record
    directory = SHARES_AT + 6 * shares
    body = (directory + 2 * groups + 3) // 4 * 4
    held = np.bincount(row, minlength=n)
    size = int((body + 8 * held).max(initial=body.max(initial=directory)))
    out = np.zeros((n, size), np.uint8)
    out[:, 0], out[:, 1], out[:, 12], out[:, 13] = conf, flags, groups, shares
    out[:, 2:4] = where[:, 0].astype("<u2")[:, None].view(np.uint8)
    out[:, 4:12] = where[:, 1:3].astype("<u4").view(np.uint8).reshape(n, 8)
    for i, title in enumerate(titles):
        raw = utf8_fit(title, TITLE_BYTES)
        out[i, TITLE_AT:TITLE_AT + len(raw)] = np.frombuffer(raw, np.uint8)
    out[:, SHARES_AT:directory] = half(mix).reshape(n, -1).view(np.uint8).reshape(n, 6 * shares)
    out[group_row, directory + 2 * group_at] = rows["relation"][starts]
    out[group_row, directory + 2 * group_at + 1] = sizes
    entry = np.empty(len(rows), np.dtype([("other", "<u4"), ("value", "<f2"), ("aux", "<f2")]))
    entry["other"], entry["value"], entry["aux"] = rows["other"], half(rows["value"]), half(rows["aux"])
    at = body[row] + 8 * (np.arange(len(rows)) - np.repeat(np.cumsum(held) - held, held))
    out[row[:, None], at[:, None] + np.arange(8)] = entry.view(np.uint8).reshape(-1, 8)
    return out


OBJECT_CAP = 300 * 2**20  # what one R2 object takes from Wrangler


def write_records(folder, out, poles):
    """``links.bin``, or where both signs outgrow an object, the + signs there and the − signs in ``links-1.bin``. What
    the layer's index entry says of them."""
    split = poles == 2 and out.nbytes > OBJECT_CAP
    parts = np.split(out, 2) if split else [out]
    assert parts[0].nbytes <= OBJECT_CAP, "a layer's units of one sign outgrow an object"
    for i, part in enumerate(parts):
        part.tofile(f"{folder}/links{'-1' if i else ''}.bin")
    return {"record": out.shape[1], **({"split": True} if split else {})}


assert len(RELATIONS) <= 64 and all(site in OWN for site in NEURONS)
