"""Which reads a layer's units list, in what order and how far each is trusted at that depth: neuron-lens's reading plan
(findings §8), applied to every kind of unit the same way. A read's ``_z`` twin is as trusted as it is."""
from shape import PLAN, PROFILE, ROWS, attention_lens, fitted_at, head_ov, input_lens

other = {"S": "R", "R": "S"}


def header(families, primary, trusted, z_first=False):
    """``families`` in order, each a read and its ``_z`` twin: [{col, trust}]."""
    out = []
    for fam in families:
        trust = "primary" if fam in primary else "trusted" if fam in trusted else "weak"
        plain, z = {"col": fam, "trust": trust}, {"col": f"{fam}_z", "trust": "trusted" if trust == "primary" and not z_first else trust}
        out += [z, plain] if z_first else [plain, z]
    return out


def both(family, first):
    """A family through the depth's lens, then through the other."""
    return [f"{family}_{first}", f"{family}_{other[first]}"]


def signed(families):
    return [f for fam in families for f in (fam, f"{fam}_neg")]


def reads(site, L):
    """A unit's weights, read: an MLP neuron's read and write rows, an OV neuron's value, gate and write, a key's or a
    query's row, a head's and an expert's maps."""
    if site == "mlp":
        lens = input_lens(L)
        # Its write less what it reads (§6) follows, as trusted as the write; `side_detail` leaves it out of what agrees.
        return header([f"read_{lens}", "write_R", f"read_{other[lens]}", "write_S", "write_orth_R", "write_orth_S"],
                      {f"read_{lens}", "write_R"}, {"write_orth_R"})
    if site == "ov":
        lens = attention_lens(L)
        # A late value often carries a token to copy, which its S read names by its form (§31), so both are lit there.
        lit = [f"value_{lens}", *(["value_S"] if lens == "R" and L >= PLAN["late"] else [])]
        gate = [] if fitted_at("ov", L) else [f"gate_{lens}"]
        fams = list(dict.fromkeys([*both("value", lens), *(both("gate", lens) if gate else []), "write_R", "write_S"]))
        return header([f for f in fams if L > 0 or f in ("write_R", "write_S") or f.endswith("_S")], {*lit, *gate, "write_R"}, set(fams))
    if site in ("qk", "k", "q"):
        # The two lenses hit these rows nearly independently (§34), so both are lit. L0 has no R read.
        fams = both("read", attention_lens(L)) if L else ["read_S"]
        return header(fams, set(fams), set())
    ov = head_ov(L)
    ov_other = "ov_R" if ov == "ov_S" else "ov_S"
    if site == "expert":
        route = both("router", input_lens(L))
        return header([route[0], *signed([ov]), route[1], *signed([ov_other])], {route[0], ov}, {f"{ov}_neg"})
    # A head: what it copies and what it attends to, then its diagonal with the query through the lens its depth reads it
    # with (a position holding a token seeking an earlier copy, then one about to say it: §10, §15).
    seek = "qk_self_S" if L <= PROFILE["self"] else "qk_self_R"
    unseek = [f for f in ("qk_self_S", "qk_self_R") if f != seek and (L > 0 or f != "qk_self_R")]
    fams, trusted = [*signed([ov, "qk_S"]), seek, *signed([ov_other]), *unseek], {f"{ov}_neg", "qk_S_neg", seek}
    row, lens = ROWS[L], input_lens(L)
    # A Gated DeltaNet's write strength and forgetting, and a gated head's shared gate direction, which opens all its channels.
    extra = [("beta", lens), ("decay", lens)] if row["deltanet"] else []
    if row["gated"]:
        extra.append(("gate", attention_lens(L)))
    for turn in (0, 1):
        for fam, first in extra:
            f = both(fam, first)[turn]
            if L > 0 or f.endswith("_S"):
                fams += signed([f])
                trusted |= set(signed([f])) if turn == 0 else set()
    return header(fams, {ov, "qk_S"}, trusted)


STREAM = {"mlp": ("before", "mlp"), "ov": ("before", "attn"), "qk": ("before", "src", "attn", "write"), "k": ("before", "write"), "q": ("before", "write"),
          "head": ("before", "src", "attn"), "expert": ("before", "write", "mlp")}


def stream(site, L, side=None):
    """What the stream holds where a unit fires: entering its sublayer and where it looked, through its input's lens;
    what its sublayer or it writes; and the next word, the surest of them. L0 has no R read of its input."""
    lens = input_lens(L) if site in ("mlp", "expert") else attention_lens(L)
    write = head_ov(L)[-1] if site in ("head", "expert") else "R"
    fams, trusted = [], {"pred"}
    for fam in STREAM[site]:
        if fam == "src" and side == "k":
            continue
        first = lens if fam in ("before", "src") else write
        fams += [f for f in both(fam, first) if L > 0 or fam not in ("before", "src") or f.endswith("_S")]
        trusted.add(f"{fam}_{first}")
    return header([*fams, "pred"], {"pred"}, trusted, z_first=True)


SHARED = {"S": ["shared_S", "shared_S_neg"], "R": ["shared_R", "shared_R_neg"]}


def shared(L):
    """A sparse layer's shared expert's gate, on both its signs."""
    lens = input_lens(L)
    return header([*SHARED[lens], *SHARED[other[lens]]], set(), set(SHARED[lens]))
