"""Tokens and text: the vocabulary decoded, how token lists are shortened and marked, and what the catalog's strings hold."""
import ast
import collections
import json
import os
import re
import unicodedata

import numpy as np
from shape import TOKENIZER, TRANSLATIONS
from tokenizers import Tokenizer

HUB = 0.03  # a raw read's token in this share of the layer's top 64s is a hub (neuron-lens §7)
LIMIT = {"primary": 24, "trusted": 12, "weak": 8}
STOP = set("""a an the and or of to in on for with by as at from into its it this that these those is are be
words word tokens token terms term pieces piece fragments fragment related like such mixed e.g eg i.e
weak clear unclear no not theme themes output input mostly mainly slight slightly some other various
fires writes promotes pushes suppresses attends copies when after before about""".split())

tok = Tokenizer.from_file(TOKENIZER).compile()
EXTRA = {}
_config = os.path.join(os.path.dirname(TOKENIZER), "tokenizer_config.json")
if os.path.exists(_config):
    for k, v in (json.load(open(_config)).get("added_tokens_decoder") or {}).items():
        if int(k) >= tok.get_vocab_size():
            EXTRA[int(k)] = (v.get("content", f"<{k}>"), bool(v.get("special", True)))
VOCAB = max([tok.get_vocab_size()] + [i + 1 for i in EXTRA])


def decode(i):
    """A token's text; a byte piece or special token is shown raw and marked with a leading \\u0001."""
    if i in EXTRA:
        text, special = EXTRA[i]
        return ("\u0001" + text) if (special or "\ufffd" in text or text == "") else text
    if i >= tok.get_vocab_size():
        return f"\u0001<{i}>"
    s = tok.decode([i])
    return "\u0001" + (tok.id_to_token(i) or f"<{i}>") if "\ufffd" in s or s == "" else s


TOKS = [decode(i) for i in range(VOCAB)]


def stem(t):
    """Variant key: case, leading punctuation and common English suffixes removed (release, Released, -releases).
    The explorer keys search and variant links with Logprob's stem() (@stdlogits/logprob, src/lib/tokens.ts): keep the two the same."""
    if t.startswith("\u0001"):
        return t
    k = t.strip().lower().lstrip("_-.").lstrip("/([")
    for suf in ("ing", "ed", "es", "s", "ly"):
        if k.endswith(suf) and len(k) - len(suf) >= 4:
            k = k[: -len(suf)]
            break
    return k[:-1] if k.endswith("e") and len(k) > 4 else k


def junk_text(s):
    s = s.strip()
    return not s or all(unicodedata.category(c)[0] in "PSZC" for c in s)


STEM = [stem(t) for t in TOKS]
JUNK = np.array([t.startswith("\u0001") or junk_text(t) for t in TOKS])

# ---------- translations (translate.py): vocabulary terms, whole contexts and media captions
TERMS, CONTEXT_EN, CAPTION_EN = {}, {}, {}


def foreign_letters(s):
    """How many letters of s are of a script other than Latin (translate.py's foreign_letter)."""
    return sum(unicodedata.category(c)[0] in "LM" and ord(c) > 0x7F and "LATIN" not in unicodedata.name(c, "") for c in s)


for _path in TRANSLATIONS:
    if not os.path.exists(_path):
        continue
    for line in open(_path, encoding="utf-8"):
        r = json.loads(line)
        # Drop answers that add nothing: English after all, the source echoed back (whole, or keeping half its
        # letters of other scripts: Haiku at low effort copies about one context in ten), or (for a
        # term) a note such as "(fragment)" in place of a meaning.
        if r.get("lang") == "en" or r["en"].casefold() == r["s"].strip().casefold():
            continue
        source = foreign_letters(r["s"])
        if source and 2 * foreign_letters(r["en"]) >= source:
            continue
        if r["k"] == "term":
            if not r["en"].startswith("("):
                TERMS[r["s"].strip()] = [r["en"], r.get("ro", ""), r.get("lang", "")]
        elif r["k"] == "caption":
            CAPTION_EN[r["s"]] = [r["en"], r.get("lang", "")]
        elif r.get("ok"):
            CONTEXT_EN[r["s"]] = [r["en"], r.get("lang", "")]


# ---------- numbers and columns

def num(v, digits=3):
    """A figure to three significant digits, or None: JSON holds no NaN."""
    if v is None:
        return None
    v = float(v)
    return float(f"{v:.{digits}g}") if np.isfinite(v) else None


def mat(table, name, dtype=np.float32):
    """A fixed-size list column as an [n, k] array."""
    column = table.column(name).combine_chunks()
    return column.flatten().to_numpy(zero_copy_only=False).astype(dtype).reshape(len(column), -1)


def col(table, name):
    return table.column(name).to_numpy(zero_copy_only=False)


# ---------- token lists

def merged(ids, skip=frozenset(), limit=24):
    """Distinct tokens in rank order, variants folded into their first occurrence: [(token id, count, key)]."""
    order, count, first = [], collections.Counter(), {}
    for i in ids:
        k = STEM[i] or TOKS[i]
        if k in skip:
            continue
        if k not in count:
            if len(order) >= limit:
                break
            first[k] = i
            order.append(k)
        count[k] += 1
    return [(first[k], count[k], k) for k in order]


def encoded(toks, shared=frozenset(), measured=frozenset()):
    """A token list for the page, by vocab.json id: a bare id, or [id, variants, flags] (1: lenses agree, 2: measured)."""
    out = []
    for t, n, k in toks:
        flags = (1 if k in shared else 0) | (2 if k in measured else 0)
        out.append(int(t) if n == 1 and not flags else [int(t), n, flags])
    return out


def hubs_of(ids):
    """A raw read's hub tokens: in HUB or more of the rows' top lists."""
    rows = ids[ids[:, 0] >= 0]
    return np.bincount(rows[rows >= 0], minlength=VOCAB) >= HUB * len(rows) if len(rows) else np.zeros(VOCAB, bool)


def percentiles(ids, vals):
    """Each row's mean top-8 value as a percentile of the rows' (0 for a row with none)."""
    top = np.where(ids[:, :8] >= 0, vals[:, :8], np.nan)
    seen = np.isfinite(top)
    m = np.where(seen, top, 0).sum(1) / np.maximum(seen.sum(1), 1)
    valid, p = seen.any(1), np.zeros(len(ids), np.int64)
    if valid.any():
        p[valid] = np.searchsorted(np.sort(m[valid]), m[valid]) * 100 // valid.sum()
    return p


def pairs(ids, vals, n=12):
    """A list's first n tokens with their values, without the padding a short list ends in (-1, NaN)."""
    return [[int(t), num(v)] for t, v in zip(ids[:n], vals[:n]) if t >= 0 and v == v]


# ---------- strings

COUNT = re.compile(r"^('(?:[^'\\]|\\.)*'|\"(?:[^\"\\]|\\.)*\")×(\d+)$", re.S)


def counts(s, limit=6):
    """"'tok'×3 | 'tok'×2" -> [[tok, 3], ...] (tokens are Python reprs)."""
    out = []
    for part in (s or "").split(" | "):
        m = COUNT.match(part.strip(" "))
        if m:
            try:
                out.append([ast.literal_eval(m.group(1)), int(m.group(2))])
            except (ValueError, SyntaxError):
                continue
        if len(out) >= limit:
            break
    return out


def contexts(texts):
    """Top contexts as [text] or [text, english, lang]; the text keeps the ⟦ ⟧ and ⟪ ⟫ markers."""
    out = []
    for c in texts or ():
        if c:
            # A context with its other position marked was translated without the mark.
            en = CONTEXT_EN.get(c) or CONTEXT_EN.get(c.replace("⟪", "").replace("⟫", ""))
            out.append([c, *en] if en else [c])
    return out


def mark_held(text, lag):
    """A key's context with the token its convolution reads ``lag`` back from where it fired in ``⟪ ⟫``, as a looked-at
    token is (findings §34: keys mostly read the token before). neuron-lens decoded the text from whole tokens, newlines
    as ⏎ and carriage returns as ␍, so the text left of the hit, retokenized, gives its last few tokens back as they were;
    a context already marked, or too short, or whose tokens cut a character, is left as it is."""
    at = text.find("⟦")
    if lag <= 0 or at <= 0 or "⟪" in text:
        return text
    left = text[:at]
    source = left.replace("⏎", "\n").replace("␍", "\r")
    ids = tok.encode(source, add_special_tokens=False).ids
    tail, after = (tok.decode(ids[len(ids) - n:], skip_special_tokens=False) for n in (lag, lag - 1))
    if len(ids) <= lag or len(tail) <= len(after) or not source.endswith(tail):
        return text
    a, b = len(left) - len(tail), len(left) - len(after)
    return f"{left[:a]}⟪{left[a:b]}⟫{left[b:]}{text[at:]}"


def shorten(text, n=84):
    text = " ".join((text or "").split())
    return text if len(text) <= n else text[:n].rsplit(" ", 1)[0].rstrip(",;:—-(") + "…"


def utf8_fit(text, n):
    """The text's UTF-8 in at most n bytes, cut on a character."""
    raw = (text or "").encode("utf-8")
    return raw if len(raw) <= n else raw[:n].decode("utf-8", "ignore").encode("utf-8")


def label_words(text):
    """A label's words for search: quotes off ('owl' is owl), and a hyphenated word whole and in its parts."""
    out = []
    for w in re.findall(r"[^\W\d_][\w'-]*", (text or "").lower()):
        w = w.strip("'-")
        out += [x for x in dict.fromkeys([w, *(w.split("-") if "-" in w else [])]) if len(x) > 2 and x not in STOP]
    return out
