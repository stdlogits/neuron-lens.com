"""The word index: every word a unit is found by, and per word its units, best first."""
import collections
import json
import os

import numpy as np
from shape import OUT, TOTAL
from words import TERMS, TOKS, junk_text, label_words, stem

SEARCH_PACK = 4 * 2**20  # a postings pack's size, unless one word's postings are larger: small, so a cold first read is quick
# A posting: the unit's number in the low 24 bits, the word's weight for it, and whether the word is in its title.
WEIGHT_SHIFT, SAID = 24, 1 << 28


class Postings:
    """The word index's rows as gathered, one layer of one kind at a time: word, unit, weight, whether the word is in the
    unit's title, and how surely it was labelled (which orders a word's units)."""

    def __init__(self):
        self.forms, self.display, self.rows = {}, collections.defaultdict(collections.Counter), []

    def add(self, unit, weights, shown, said, rank):
        for k, w in weights.items():
            if "\n" in k or "\r" in k:
                continue  # a token with a line break inside: nothing anyone types, and the index is a word a line
            self.display[k][shown.get(k, k)] += 1  # each way the word was written, counted: the commonest shows
            self.rows.append((self.forms.setdefault(k, len(self.forms)), unit, w, k in said, rank))

    def packed(self):
        rows = np.array(self.rows, dtype=[("f", "<u4"), ("id", "<u4"), ("w", "u1"), ("said", "?"), ("rank", "<f4")])
        return {"forms": list(self.forms), "display": self.display, "rows": rows}


def label_weights(texts):
    """Word -> weight for a unit known only by its labels: each label word at a label's weight in search_weights."""
    weights, display = collections.Counter(), {}
    for text in texts:
        for word in label_words(text):
            k = stem(word)
            if k:
                weights[k] = 5
                display.setdefault(k, word)
    return weights, display


def search_weights(header, reads, peaks, texts):
    """Word -> weight for a unit by all its words: label words, trusted read tokens, peaks, and translations."""
    weights, display = collections.Counter(), {}

    def put(k, w, shown):
        if k and weights[k] < w:
            weights[k] = w
            display.setdefault(k, shown)

    for h, (_, tokens) in zip(header, reads):
        if h["trust"] not in ("primary", "trusted"):
            continue
        for rank, t in enumerate(tokens[:24]):
            text, flags = (TOKS[t], 0) if isinstance(t, int) else (TOKS[t[0]], t[2])
            if text.startswith("\u0001") or junk_text(text):
                continue
            w = (3 if rank < 8 else 2) + (2 if flags & 1 else 0) + (2 if flags & 2 else 0)
            put(stem(text), w, text.strip())
            en = TERMS.get(text.strip())
            if en:
                for word in label_words(en[0]):
                    put(stem(word), max(1, w - 2), word)
    for t, _ in peaks:
        if not junk_text(t):
            put(stem(t), 4, t.strip())
    for text in texts:
        for word in label_words(text):
            put(stem(word), 5, word)
    return weights, display


def front_coded(words):
    """Sorted words a line each, each as how many UTF-16 units it shares with the one before (chr(48 + n), at most
    40) and the rest: the explorer slices JavaScript strings, which count in UTF-16 units."""
    out, before = [], b""
    for w in words:
        b, n = w.encode("utf-16-le"), 0
        while n < 40 and 2 * n < min(len(b), len(before)) and b[2 * n:2 * n + 2] == before[2 * n:2 * n + 2]:
            n += 1
        if n and 0xD800 <= int.from_bytes(b[2 * n - 2:2 * n], "little") <= 0xDBFF:
            n -= 1  # never split a surrogate pair
        out.append(chr(48 + n) + b[2 * n:].decode("utf-16-le"))
        before = b
    return "\n".join(out)


def shown_as(word, shown):
    """How a word shows, a line: empty when as keyed; else the key with a suffix added, then as is (.), with its first
    letter a capital (^) or all capitals (!); else ~ and the whole."""
    if shown == word:
        return ""
    if shown.lower().startswith(word):
        rest = shown[len(word):].lower()
        for mark, case in ((".", str), ("^", lambda x: x[:1].upper() + x[1:]), ("!", str.upper)):
            if case(word + rest) == shown:
                return mark + rest
    return "~" + shown


def write(parts):
    """``search/words.json``: every word (as stem() keys it), sorted and front-coded, with how many units each has, how each
    shows (``shown_as``, a line per word), and the word each postings pack starts at; ``search/p<nn>.bin``: each word's
    postings (uint32) end to end in the words' order, a word's best first (by weight, then in its title, then by how surely
    the unit was labelled), so a search reads only the head of a long list. Returns how many words there are."""
    where, written, chunks = {}, collections.defaultdict(collections.Counter), []
    for part in parts:
        remap = np.array([where.setdefault(k, len(where)) for k in part["forms"]], np.int64)
        for k, ways in part["display"].items():
            written[k].update(ways)
        chunks.append((remap[part["rows"]["f"]] if len(part["rows"]) else np.zeros(0, np.int64), part["rows"]))
    words = sorted(where)
    display = ["\n" not in (x := written[k].most_common(1)[0][0]) and shown_as(k, x) or "" for k in words]
    place = np.empty(len(words), np.int64)
    place[[where[k] for k in words]] = np.arange(len(words))
    f = place[np.concatenate([c for c, _ in chunks])] if words else np.zeros(0, np.int64)
    rows = np.concatenate([r for _, r in chunks])
    assert rows["id"].max(initial=0) < TOTAL and rows["w"].max(initial=0) < 16
    rows = rows[np.lexsort((-rows["rank"], ~rows["said"], -rows["w"].astype(int), f))]
    postings = (rows["id"] | rows["w"].astype(np.uint32) << WEIGHT_SHIFT | np.where(rows["said"], SAID, 0).astype(np.uint32)).astype("<u4")
    found = np.bincount(f, minlength=len(words))
    os.makedirs(f"{OUT}/search", exist_ok=True)
    starts, size = [0], 0
    for k, n in enumerate(found):
        if size and size + 4 * n > SEARCH_PACK:
            starts.append(k)
            size = 0
        size += 4 * int(n)
    bounds = np.concatenate([[0], np.cumsum(found)])
    for p, first in enumerate(starts):
        last = starts[p + 1] if p + 1 < len(starts) else len(words)
        postings[bounds[first]:bounds[last]].tofile(f"{OUT}/search/p{p:02d}.bin")
    json.dump({"forms": front_coded(words), "counts": found.tolist(), "shown": "\n".join(display), "packs": starts},
              open(f"{OUT}/search/words.json", "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    print(f"search: {len(words)} words, {len(postings)} postings in {len(starts)} packs", flush=True)
    return len(words)
