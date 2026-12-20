"""Build the Neuron Lens explorer's static data from a neuron-lens catalog (any model with a profile: Qwen3, Qwen3.5,
Gemma 4, OLMo 3, Pythia).

From the repository root:

    uv run --no-project --with pyarrow --with numpy --with tokenizers python -I \
        scripts/neurons/build-neuron-catalog.py <catalog dir> <tokenizer.json> catalog [translations.jsonl,...]

The catalog dir is a model's released tables, as ``scripts/neurons/fetch.py`` downloads them from its family's
dataset repo (``.neuron-lens/hub/<model>``; its ``tokenizer/tokenizer.json`` is the tokenizer), laid out as
neuron-lens's ``data/catalog/<model>``, whose name picks the model's profile below; the files go to ``<out dir>/<model>/``, which the dev
server serves as ``/data/<model>/`` and ``scripts/catalog/upload.sh`` puts on R2 for the site. It holds ``mlp_neurons/<table>/L<layer>.parquet`` (a row per pole,
the + poles first) and ``heads/<table>.parquet`` (a row per head) for its tables, ``acts``,
``drivers``, ``reads``, ``labels``, ``sources`` and, for MLP neurons, ``firings`` and ``edges``; Gemma 4 adds
``mlp_neurons/{image,audio}/``, ``mlp_neurons/{image,audio}_optimised.parquet``, ``heads/{image,audio}.parquet`` and ``media/*_docs.parquet``.
A gated-attention model (Qwen3.5; findings §31) adds ``ov_neurons/<table>/L<layer>.parquet``, OV neurons, the tables an
MLP neuron has, and ``tokens/reads.parquet`` (findings §28); a Gated DeltaNet model adds ``qk_neurons/<table>/L<layer>.parquet``,
QK neurons (findings §34): a row per pole, every column twice, ``k_*`` its key side and ``q_*`` its query side. Every list
of units names its kind (``driven_mlp_*``, ``driven_ov_*``, ``driven_qk_*``, ``q_feeds_ov_*``, ``mlp_share``; heads' and
experts' lists as before). A model without labels builds unlabelled (titles from peak tokens, no easiest, search by
head and ID).
Every unit is written, with everything the page would otherwise compute baked in: decoded
tokens, the hub filter, merged variants, strength percentiles, which reads to trust at each depth
(the model's reading plan, from neuron-lens: ``src/lib/depth.json``, ``bands.py``), the tokens two lenses (or a lens and
a measurement) agree on, the translations from ``translate.py`` (every run's ``translations.jsonl``
under ``.neuron-lens/``, comma-separated: a term means the same whichever model's run translated it), and for Gemma 4 each
pole's image and sound evidence.

Output, JSON unless named otherwise:

- ``index.json``: the model, layer metadata (with the reads each layer's units list) and the curated
  "easiest" MLP neurons, the ones the labeller was surest of;
- ``mlp/L<layer>/index.json``: every MLP neuron's titles, score and flags;
- ``mlp/L<layer>/graph.bin``: a fixed-width record per pole (``WIRE``; + poles first, then − poles), read by
  HTTP range: its title, where its neuron's detail is, and its connections; split by sign into ``graph.bin`` and
  ``graph-1.bin`` where one file would outgrow an R2 object (``GRAPH_CAP``; ``graphParts`` in ``index.json``);
- ``mlp/L<layer>/units-<pack>.bin``: every MLP neuron's detail as deflated JSON, end to end, read by HTTP range
  from where its ``graph.bin`` records say;
- ``scores.json``: how sure the labeller was of every MLP neuron, as a byte, base64 per layer (the All view's texture);
- ``heads/index.json``: every head's labels, roles and pattern; ``heads/L<layer>.json``: details;
  ``heads/graph.bin``: a ``HEAD_WIRE`` record per head, layer-major (its title, what drives it through its value, query
  and key, what fires with it and what it drives);
- ``search/words.json`` and ``search/p<NN>.bin``: the word index (``write_search``): every word a unit is
  found by, and per word its units, best first, read by HTTP range. A labelled model indexes every pole's
  label words (an MLP neuron's, an OV neuron's, a QK neuron's) and every expert's, and its easiest MLP neurons' poles
  and its heads by all their words (``search_weights``); an unlabelled one indexes its heads only;
- ``terms.json``: token -> English; ``vocab.json``: every token decoded, which the details name by id;
- ``ov/L<layer>/{index.json,graph.bin,units-<pack>.bin}``: OV neurons as a layer's MLP neurons are written
  (``ATTN_WIRE`` records: each one's value links, then its gate's, then its write's), ``ov/scores.json`` their
  legibility as ``scores.json`` holds the MLP neurons' (with the top score its bytes are scaled to), and
  ``index.json``'s ``ov`` their shape, wire layout and each layer's reads; MLP neuron and head records end with their links to
  them (``RELATIONS_ATTN``, ``HEAD_ATTN_RELATIONS``);
- ``qk/L<layer>/{index.json,graph.bin,units-<pack>.bin}``: a Gated DeltaNet's QK neurons (its key heads' channels,
  findings §34) as a layer's OV neurons are written (``QUERY_WIRE`` records: each one's key side's links, then its
  query side's, then what its reads feed), ``qk/scores.json`` their legibility (unlabelled: how often both sides fire,
  ``by: "rate"``), and ``index.json``'s ``qk`` their shape, wire layout and each layer's reads; MLP neuron, head and OV neuron
  records end with their links to them (``RELATIONS_QUERY``, ``HEAD_QUERY_RELATIONS``, ``ATTN_QUERY_RELATIONS``);
- ``k/L<layer>/`` and ``q/L<layer>/`` (``index.json``, ``graph.bin``, ``units-<pack>.bin``): a softmax attention's K and Q
  neurons (its key-value heads' and query heads' channels in a fitted basis, neuron-lens findings §35; ``k_neurons/`` and
  ``q_neurons/``' ``acts``, ``drivers``, ``reads``, ``firings``, ``sources``, ``edges``) as a layer's QK neurons are written, one side each
  (``KN_WIRE``, ``QN_WIRE`` records: what drives and wires into each, what OV neurons it feeds, what fires with it, and the
  other kind's poles it pairs with through ``M`` and in its matches), ``k/scores.json`` and ``q/scores.json`` as ``qk/scores.json``
  (unlabelled: all zero), and ``index.json``'s ``k`` and ``q`` their shape, wire layout and each layer's reads; MLP neuron,
  head and OV neuron records end with their links to them (``RELATIONS_KQ``, ``HEAD_KQ_RELATIONS``, ``ATTN_KQ_RELATIONS``);
- ``experts/{index.json,L<layer>.json,graph.bin}``: a sparse model's experts, units as heads are: a row each in the
  index, each layer's details in one file (its labels, where the router chooses it, its mean map's reads, the stream
  at its firings, its drivers, routing and top firings), and an ``EXPERT_WIRE`` record each (``experts/{acts,
  drivers,reads,firings,sources,edges,labels}.parquet``); MLP neuron, head and OV neuron records end with their
  links to them (``RELATIONS_EXPERTS``, ``HEAD_EXPERT_RELATIONS``, ``ATTN_EXPERT_RELATIONS``);
- ``tokens/index.json``: the kept tokens by how often they're seen; ``tokens/b<block>.json``: each one's embedding
  row read forward (``write_R``) and unembedding row read back (``read_S``), with their distinctive lists;
- Gemma 4: ``media/<modality>/d<block>.json``: each image's or sound's source, labels, caption (and
  its translation), link, and where ``media.py`` packed it when this site can show it, ``DOC_BLOCK``
  documents to a file, which the poles' top documents name by number. Run ``media.py`` first.

The site's types for these files are in ``src/lib/data.ts``: change both together, and the e2e mock
catalog with them (``node e2e/fixtures/build.mjs``).

``NEURON_LAYERS=8,21`` builds only those layers (for development).
"""
import ast
import base64
import collections
import json
import multiprocessing
import os
import re
import sys
import unicodedata
import zlib

import numpy as np
import pyarrow.parquet as pq
from tokenizers import Tokenizer

os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")

# Per model: its geometry; the reads the findings say fail on it at every depth; and
# which lens a head's QK diagonal reads its query through (last layer, lens): the S-lens, a position
# holding a token seeking an earlier copy (duplicate-token heads), then the R-lens, a position about
# to say a token seeking an earlier copy (copy suppression's lookup; neuron-lens findings §10, §15:
# Qwen3-8B's is mixed at L21-L27 and clear from L28, Gemma 4's from L24).
PROFILES = {
    "qwen3-8b": {
        "name": "Qwen3-8B", "layers": 36, "mlp": 12288, "heads": 32,
        "broken": [], "self": [(20, "S"), (35, "R")], "global": [], "media": [], "pinned": [(8, 344)],
    },
    "gemma-4-12b": {
        "name": "Gemma 4 12B", "layers": 48, "mlp": 15360, "heads": 16,
        "broken": [], "self": [(23, "S"), (47, "R")], "global": list(range(5, 48, 6)), "media": ["image", "audio"], "pinned": [(33, 12225), (14, 8313), (37, 7165)],
    },
}
# The Qwen3 sizes beside Qwen3-8B: their profiles from src/lib/ladder.json (bands.py), with the 8B's QK switch at the
# same relative depth.
LIB = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../src/lib")
LADDER = json.load(open(f"{LIB}/ladder.json", encoding="utf-8"))
for model, m in LADDER.items():
    PROFILES.setdefault(model, {
        "name": m["name"], "layers": m["layers"], "mlp": m["mlp"], "heads": m["heads"], "poles": m.get("poles", 2), "broken": [],
        "self": [(m["self"], "S"), (m["layers"] - 1, "R")], "global": m.get("global", []), "media": m.get("media", []), "pinned": [],
    })
# Every model's reading plan and depth bands (bands.py, from neuron-lens's arch.PLANS; findings §8): which read a label
# card shows at each depth, so which the page lights: the input read the card shows, the R-lens write read at every
# depth, and a head's OV read by the plan's head line; the bands are cut at the same edges.
DEPTH = json.load(open(f"{LIB}/depth.json", encoding="utf-8"))

KEEP_PER_LAYER = 48  # a layer's Most legible list (the site's LEGIBLE)
DOC_BLOCK = 2048
K = 16  # connections a unit keeps per relation (the catalog keeps 64, findings §12)
PACK = 20 * 2**20  # a units pack's size at most: the edge fetches a pack whole for its first range, then cuts from its copy
SEARCH_PACK = 4 * 2**20  # a postings pack's size, unless one word's postings are larger: small, so a cold first read is quick
HUB = 0.03  # a raw read's token in this share of the layer's top 64s is a hub (neuron-lens §7)
Q = 0.05  # a media test passes at this q-value
SILENT = 0.05  # a pole whose typical peak is under this is silent
CROSS = 0.95  # a cross-modal rank past this passes (findings §17)
NEURON_READS = ["read_S", "read_S_z", "read_R", "read_R_z", "write_S", "write_S_z", "write_R", "write_R_z"]
HEAD_READS = ["ov_R", "ov_R_z", "ov_R_neg", "ov_R_neg_z", "ov_S", "ov_S_z", "ov_S_neg", "ov_S_neg_z",
              "qk_S", "qk_S_z", "qk_S_neg", "qk_S_neg_z", "qk_self_S", "qk_self_S_z", "qk_self_R", "qk_self_R_z"]
DELTA_READS = [f"{g}_{l}{s}" for g in ("beta", "decay") for l in ("S", "R") for s in ("", "_z", "_neg", "_neg_z")]
SHARED_READS = [f"shared_{l}{s}" for l in ("R", "S") for s in ("", "_z", "_neg", "_neg_z")]
ORTH_READS = ["write_orth_R", "write_orth_R_z", "write_orth_S", "write_orth_S_z"]
# An OV neuron (a gated attention's output channel, neuron-lens findings §31): what it carries from where its head
# looks (its value row), when its own gate opens (its gate row less its head's shared direction), and what it writes.
ATTN_READS = ["value_S", "value_S_z", "value_R", "value_R_z", "gate_S", "gate_S_z", "gate_R", "gate_R_z",
              "write_R", "write_R_z", "write_S", "write_S_z"]
# A QK neuron's two sides (findings §34): its key row (where the slot is written) and its query row (where it is read).
QUERY_READS = ["read_S", "read_S_z", "read_R", "read_R_z"]
# What the stream holds at a side's firings: entering its mixer, the whole mixer's write, the side's own write (a read's
# part of the output; a key's term in every later read of its slot), the next word; a read adds the stream at its top writer.
QUERY_STREAM = {"k": ["before_R", "before_S", "attn_R", "attn_S", "write_R", "write_S", "pred"],
                "q": ["before_R", "before_S", "src_R", "src_S", "attn_R", "attn_S", "write_R", "write_S", "pred"]}
# What the stream holds at a K or Q neuron's top firings (``k_neurons/firings``, ``q_neurons/firings``): entering its
# mixer (what its key or query row reads) and the next word.
KQ_STREAM = ["before_R", "before_S", "pred"]
# A gated head's shared gate direction (``heads/reads``' ``gate_*``), what opens all its channels at once.
HEAD_GATE_READS = [f"gate_{l}{s}" for l in ("S", "R") for s in ("", "_z", "_neg", "_neg_z")]
EXPERT_READS = [f"router_{l}{s}" for l in ("S", "R") for s in ("", "_z")] + [f"ov_{l}{n}{s}" for l in ("R", "S") for n in ("", "_neg") for s in ("", "_z")]
TOKEN_READS = ["write_R", "write_R_z", "read_S", "read_S_z"]  # a token's embedding row read forward, its unembedding row read back (§28)
TOKEN_BLOCK = 512  # tokens to a block file, by id
SLICES = ("dclm", "zh", "code", "chat")  # the activation corpora a rate is also given over (`rate_<slice>`)
# What the stream holds at a pole's or head's firings (the `firings` table).
STREAM_READS = ["before_R_z", "before_R", "before_S_z", "before_S", "mlp_R_z", "mlp_R", "mlp_S_z", "mlp_S", "pred_z", "pred"]
ATTN_STREAM_READS = ["before_R_z", "before_R", "before_S_z", "before_S", "attn_R_z", "attn_R", "attn_S_z", "attn_S", "pred_z", "pred"]
HEAD_STREAM_READS = ["before_R_z", "before_R", "before_S_z", "before_S", "src_R_z", "src_R", "src_S_z", "src_S",
                     "attn_R_z", "attn_R", "attn_S_z", "attn_S", "pred_z", "pred"]
# An expert's: entering its MLP, its own write (``out``), its whole MLP's (``mlp``), and the model's next word.
EXPERT_STREAM_READS = ["before_R_z", "before_R", "before_S_z", "before_S", "out_R_z", "out_R", "out_S_z", "out_S",
                       "mlp_R_z", "mlp_R", "mlp_S_z", "mlp_S", "pred_z", "pred"]
WEIGHT_READ_OF = {"before_R": "read_R", "before_S": "read_S", "mlp_R": "write_R", "mlp_S": "write_S",
                  "write_orth_R": "write_R", "write_orth_S": "write_S"}
ATTN_WEIGHT_READ_OF = {"before_R": "value_R", "before_S": "value_S", "attn_R": "write_R", "attn_S": "write_S"}
# Head roles, at the thresholds of neuron-lens's attention patterns (findings §10), and Gemma 4's in
# images (checks/head_media.py, findings §18).
(ROLE_INDUCTION, ROLE_DUPLICATE, ROLE_PREVIOUS, ROLE_SELF, ROLE_SINK, ROLE_CARRIES, ROLE_NAMES) = (1 << k for k in range(7))
# MLP neuron flags.
(FLAG_DETECTOR, FLAG_PREDICTS, FLAG_SUPPRESSES, FLAG_PLUS_WRITES, FLAG_MINUS_WRITES,
 FLAG_IMAGE, FLAG_AUDIO, FLAG_CROSSMODAL) = (1 << k for k in range(8))
# A pole's or head's record in graph.bin: its title's confidence and flags (1: the title is its writes label, 2: silent);
# which units pack holds its detail, where and how long; the share of its activation from MLP neurons, heads and the
# embedding; its title; then K (id, value) pairs per relation, unused ones with id NONE. An id is an MLP neuron pole's
# layer × 2·neurons + neuron (+ neurons for a − pole), or under `heads` a head's layer × heads + head. Under `drives_heads` it
# is a head's id with the input it reaches that head through in its top bits (CHANNEL_SHIFT; 0 value, 1 query, 2 key).
# Values: `in`, `out` push; `driven`, `heads`, `drives`, `drives_heads` share; `with` the share of the firings where both fire.
# A head has three inputs where a pole has one read direction, and no weight edges: its `driven`, `heads` and `mix` are its
# value's, and its query's and key's follow them, with its query's and key's mixes at the record's end.
# OV neurons are a third kind of unit (``ov/L<layer>/graph.bin``, ``ATTN_WIRE``): an id is a pole's, over
# the model's widest attention layer (layer × 2·ATTN_N + neuron, + ATTN_N for a − pole). Where a model has them, a pole's
# and a head's records end with their links to them (``RELATIONS_ATTN``, ``HEAD_ATTN_RELATIONS``), so a record without
# them reads as before. An OV neuron has two inputs, as a head has three: its value (the top-level relations) and
# its gate (``g_``). A link into one names the input in its top bits as a head's does: 0 value, 3 gate.
# A sparse model's experts are a fourth (``experts/graph.bin``, ``EXPERT_WIRE``): an id is layer × experts + expert. An
# expert has two inputs: its output (the top-level relations) and its router (``r_``: the router's margin over the
# experts' mean row). A link into one names the input in its top bits: 0 its output, 4 its router. Where a model has
# experts, a pole's, a head's and an OV neuron's records end with their links to them (``RELATIONS_EXPERTS``,
# ``HEAD_EXPERT_RELATIONS``, ``ATTN_EXPERT_RELATIONS``). Nothing lists an expert as what drives a unit in context:
# its neurons are what do, so an expert's record has no ``drives``.
# A Gated DeltaNet's QK neurons are a fifth (``qk/L<layer>/graph.bin``, ``QUERY_WIRE``): an id is a pole's over
# the widest DeltaNet layer (layer × 2·QUERY_N + neuron, + QUERY_N for a − pole). A QK neuron has two inputs, as an
# OV neuron has: its key side (the top-level relations) and its query side (``q_``); a link into one names it in its top
# bits as a head's does, 2 its key and 1 its query. Its record ends with the OV neurons its reads feed (each
# one's share of the read; through their value, since a DeltaNet's value path is the memory's read) and the poles firing
# with each side. Where a model has them, a pole's, a head's and an OV neuron's records end with their links to
# them (``RELATIONS_QUERY``, ``HEAD_QUERY_RELATIONS``, ``ATTN_QUERY_RELATIONS``): the weight edges into their rows, what
# they drive in context, and on an OV neuron the QK neurons its firings are read through.
# A softmax attention's K and Q neurons are a sixth and seventh (``k/L<layer>/graph.bin``, ``KN_WIRE``;
# ``q/L<layer>/graph.bin``, ``QN_WIRE``; findings §35): an id is a pole's over its kind's widest softmax layer (layer ×
# 2·N + neuron, + N for a − pole). A record's ``pairs`` are the other kind's poles that raise the logit with it through
# ``M``, by |M| (the partner's pole carries ``M``'s sign: pole · sign M); its ``matched`` the other kind's poles its top
# firings' matches ran through (``match_partner_neuron``, ``match_partner_pole``), each its share of the matches. Where
# a model has them, MLP pole, head and OV neuron records end with their links to them (``RELATIONS_KQ``,
# ``HEAD_KQ_RELATIONS``, ``ATTN_KQ_RELATIONS``).
ENTRY = np.dtype([("id", "<u4"), ("v", "<f2")])
RELATIONS = ("in", "out", "driven", "drives", "heads", "with", "drives_heads", "in_heads", "out_heads")
RELATIONS_ATTN = ("in_attn", "out_attn", "driven_attn", "drives_attn")
HEAD_RELATIONS = ("driven", "heads", "q_driven", "q_heads", "k_driven", "k_heads", "drives", "drives_heads", "with")
HEAD_WEIGHT_RELATIONS = ("in", "in_heads", "q_in", "q_in_heads", "k_in", "k_in_heads", "out", "out_heads")
HEAD_ATTN_RELATIONS = ("driven_attn", "q_driven_attn", "k_driven_attn", "drives_attn")
ATTN_RELATIONS = ("driven", "heads", "driven_attn", "g_driven", "g_heads", "g_driven_attn", "in", "in_attn", "g_in", "g_in_attn",
                  "out", "out_attn", "drives", "drives_heads", "drives_attn", "with")
RELATIONS_EXPERTS = ("in_experts", "out_experts", "drives_experts")
HEAD_EXPERT_RELATIONS = ("in_experts", "q_in_experts", "k_in_experts", "out_experts", "drives_experts")
ATTN_EXPERT_RELATIONS = ("drives_experts",)
RELATIONS_QUERY = ("out_query", "drives_query")
HEAD_QUERY_RELATIONS = ("drives_query",)
ATTN_QUERY_RELATIONS = ("driven_query", "out_query", "drives_query")
QUERY_RELATIONS = ("driven", "heads", "driven_attn", "q_driven", "q_heads", "q_driven_attn", "in", "in_attn", "q_in", "q_in_attn",
                   "drives_attn", "with", "q_with")
KQ_RELATIONS = ("driven", "heads", "driven_attn", "in", "in_attn", "drives_attn", "with", "pairs", "matched")
RELATIONS_KQ = ("out_k", "out_q", "drives_k", "drives_q")
HEAD_KQ_RELATIONS = ("drives_k", "drives_q")
ATTN_KQ_RELATIONS = ("driven_k", "driven_q", "out_k", "out_q", "drives_k", "drives_q")
EXPERT_RELATIONS = ("driven", "heads", "driven_attn", "in", "in_heads", "in_experts",
                    "r_driven", "r_heads", "r_driven_attn", "r_in", "r_in_heads", "r_in_experts",
                    "out", "out_heads", "out_experts", "with")
HEADER = [("conf", "u1"), ("flags", "u1"), ("pack", "u1"), ("pad", "u1"), ("off", "<u4"), ("len", "<u4"), ("mix", "<f2", (3,)), ("title", "S110")]
NONE = 0xFFFFFFFF
CHANNEL_SHIFT = 28
GATE = 3  # the input a link reaches an OV neuron through, past a head's value, query and key
ROUTER = 4  # the input a link reaches an expert through, past its output (0)
KEY, QUERY = 2, 1  # the inputs a link reaches a QK neuron through, as a head's key and query
STOP = set("""a an the and or of to in on for with by as at from into its it this that these those is are be
words word tokens token terms term pieces piece fragments fragment related like such mixed e.g eg i.e
weak clear unclear no not theme themes output input mostly mainly slight slightly some other various
fires writes promotes pushes suppresses attends copies when after before about""".split())

catalog, tokjson, out_root = sys.argv[1:4]
translation_paths = [x for x in (sys.argv[4] if len(sys.argv) > 4 else "").split(",") if x]
MODEL = os.path.basename(os.path.normpath(catalog))
P = PROFILES[MODEL]
PLAN = DEPTH[MODEL]["plan"]
# neuron-lens's plan names the OV neurons' S-read edge `ov_s_last` (`attn_s_last` before the MLP/OV/QK rename): a
# depth.json from before it would light the wrong reads without a word, so it is refused.
assert "attn_s_last" not in PLAN, f"{MODEL}: src/lib/depth.json predates ov_s_last: rerun bands.py on a current neuron-lens depth.json"
P |= {"bands": [(b["last"], b["key"]) for b in DEPTH[MODEL]["bands"]],
      "late": PLAN["late"]}  # the layer from which a write's shape is read (§5): the plan's next-word line
LAYERS, MLP, HEADS, POLES = P["layers"], P["mlp"], P["heads"], P.get("poles", 2)
out = f"{out_root}/{MODEL}"
ONLY = sorted({int(x) for x in os.environ.get("NEURON_LAYERS", "").split(",") if x}) or list(range(LAYERS))
LABELLED = os.path.exists(f"{catalog}/heads/labels.parquet")
HAS_ATTN = os.path.isdir(f"{catalog}/ov_neurons/reads")
HAS_TOKENS = os.path.exists(f"{catalog}/tokens/reads.parquet")
HAS_EXPERTS = os.path.exists(f"{catalog}/experts/acts.parquet")
HAS_QUERY = os.path.isdir(f"{catalog}/qk_neurons/acts")
HAS_KN = os.path.isdir(f"{catalog}/k_neurons/acts")
HAS_QN = os.path.isdir(f"{catalog}/q_neurons/acts")
HAS_KQ = HAS_KN and HAS_QN
POLE_LINKS = RELATIONS + (RELATIONS_ATTN if HAS_ATTN else ()) + (RELATIONS_EXPERTS if HAS_EXPERTS else ()) + (RELATIONS_QUERY if HAS_QUERY else ()) + (RELATIONS_KQ if HAS_KQ else ())
HEAD_LINKS = HEAD_WEIGHT_RELATIONS + (HEAD_ATTN_RELATIONS if HAS_ATTN else ()) + (HEAD_EXPERT_RELATIONS if HAS_EXPERTS else ()) + (HEAD_QUERY_RELATIONS if HAS_QUERY else ()) + (HEAD_KQ_RELATIONS if HAS_KQ else ())
ATTN_LINKS = (ATTN_EXPERT_RELATIONS if HAS_EXPERTS else ()) + (ATTN_QUERY_RELATIONS if HAS_QUERY else ()) + (ATTN_KQ_RELATIONS if HAS_KQ else ())
WIRE = np.dtype([*HEADER, *[(r, ENTRY, (K,)) for r in POLE_LINKS]])
HEAD_WIRE = np.dtype([*HEADER, *[(r, ENTRY, (K,)) for r in HEAD_RELATIONS], ("mix_q", "<f2", (3,)), ("mix_k", "<f2", (3,)),
                      *[(r, ENTRY, (K,)) for r in HEAD_LINKS]])
ATTN_WIRE = np.dtype([*HEADER, *[(r, ENTRY, (K,)) for r in ATTN_RELATIONS], ("mix_g", "<f2", (3,)), *[(r, ENTRY, (K,)) for r in ATTN_LINKS]])
EXPERT_WIRE = np.dtype([*HEADER, *[(r, ENTRY, (K,)) for r in EXPERT_RELATIONS], ("mix_r", "<f2", (3,))])
QUERY_WIRE = np.dtype([*HEADER, *[(r, ENTRY, (K,)) for r in QUERY_RELATIONS], ("mix_q", "<f2", (3,))])
KN_WIRE = QN_WIRE = np.dtype([*HEADER, *[(r, ENTRY, (K,)) for r in KQ_RELATIONS]])
# A layer's pole records past what one R2 object takes from Wrangler (300 MiB) go in two files, split by sign: graph.bin
# the + poles, graph-1.bin the − poles (index.json's graphParts; Qwen3.5-35B-A3B's layers are 438 MB). The readers
# (data.ts, unfurl.js, mcp.js) take a layer's − pole from graph-1.bin where its build has one.
GRAPH_CAP = 300 * 2**20
SPLIT_GRAPH = POLES == 2 and POLES * MLP * WIRE.itemsize > GRAPH_CAP
assert MLP * WIRE.itemsize <= GRAPH_CAP, "a layer's poles of one sign outgrow an object"


def wire_layout(dtype):
    """The fields of a graph.bin record past its 128-byte HEADER, in camelCase (mix_* kept as mix_*): self-describing
    for index.json so the site reads any record layout directly without inferring from byte width."""
    out = []
    for name in dtype.names[len(HEADER):]:
        if name.startswith("mix_"):
            out.append(name)
        else:
            parts = name.replace("_attn", "_ov").replace("_query", "_qk").split("_")
            out.append(parts[0] + "".join(p.capitalize() for p in parts[1:]))
    return out


def unit_shape(site):
    """Per layer with a table of these units, its heads and channels a head (``<site>/acts``' ``head``, ``channel``)."""
    shape = {}
    for L in range(LAYERS):
        path = f"{catalog}/{site}/acts/L{L:02d}.parquet"
        if os.path.exists(path):
            t = pq.read_table(path, columns=["head", "channel"])
            shape[L] = (int(col(t, "head").max()) + 1, int(col(t, "channel").max()) + 1)
    return shape

tok = Tokenizer.from_file(tokjson)
EXTRA = {}
tokcfg = os.path.join(os.path.dirname(tokjson), "tokenizer_config.json")
if os.path.exists(tokcfg):
    added = json.load(open(tokcfg)).get("added_tokens_decoder") or {}
    for k, v in added.items():
        idx = int(k)
        if idx >= tok.get_vocab_size():
            EXTRA[idx] = (v.get("content", f"<{idx}>"), bool(v.get("special", True)))
VOCAB = max([tok.get_vocab_size()] + [i + 1 for i in EXTRA])


def decode(i):
    if i in EXTRA:
        text, special = EXTRA[i]
        return ("\u0001" + text) if (special or "\ufffd" in text or text == "") else text
    if i >= tok.get_vocab_size():
        return f"\u0001<{i}>"
    s = tok.decode([i])
    if "�" in s or s == "":
        return "\u0001" + (tok.id_to_token(i) or f"<{i}>")  # byte piece or special token: shown raw and marked
    return s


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


for translations_path in translation_paths:
    if not os.path.exists(translations_path):
        continue
    for line in open(translations_path, encoding="utf-8"):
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


# ---------- shared helpers

def by_depth(steps, L):
    return next(v for last, v in steps if L <= last)


def neuron_lit(L):
    """The reads an MLP neuron at this depth is read through, the plain read of each side first: the reading plan's (the
    S-lens's input read through its ``s_last``, then the R-lens's; the R-lens's write read). The page shows the rest
    quieter."""
    read = "S" if L <= PLAN["s_last"] else "R"
    return [f"read_{read}", "write_R", f"read_{read}_z", "write_R_z"]


def head_header(L, has_delta_s=False, has_delta_r=False, has_gate=False):
    """A head file's reads: its OV map through the lens of its plan's head line, then QK: what it attends to (through
    the S-lens) and its diagonal with the query through the lens its depth reads it with (``self``), then
    the OV map through the other lens and the other diagonal. ``qk_self_R`` starts at L1, reading L − 1's output.
    On Gated DeltaNet layers, appends the memory gate reads (``beta``, ``decay``) with the depth's input lens trusted."""
    ov = PLAN["heads_early_read"] if L <= PLAN["heads_early"] else "ov_R"
    other = "ov_R" if ov == "ov_S" else "ov_S"
    seek = f"qk_self_{by_depth(P['self'], L)}"
    unseek = [c for c in ("qk_self_S", "qk_self_R") if c != seek and (L > 0 or c != "qk_self_R")]
    fams = [ov, f"{ov}_neg", "qk_S", "qk_S_neg", seek, other, f"{other}_neg", *unseek]
    trusted = {ov, f"{ov}_neg", "qk_S", "qk_S_neg", seek}
    allowed = set(HEAD_READS)
    if has_delta_s or has_delta_r:
        gate_s = ["beta_S", "beta_S_neg", "decay_S", "decay_S_neg"] if has_delta_s else []
        gate_r = ["beta_R", "beta_R_neg", "decay_R", "decay_R_neg"] if (has_delta_r and L > 0) else []
        prefer_s = L <= PLAN["s_last"] or not gate_r
        main_g, alt_g = (gate_s, gate_r) if prefer_s else (gate_r, gate_s)
        fams += main_g + alt_g
        trusted |= set(main_g)
        allowed |= set(DELTA_READS)
    if has_gate:
        # A gated head's shared gate direction: what opens all its channels, read as the plan reads a channel's gate
        # (``attn_reads``).
        s_first = attn_reads(L)["gate"] == ["gate_S"]
        main_g, alt_g = (["gate_S", "gate_S_neg"], ["gate_R", "gate_R_neg"]) if s_first else (["gate_R", "gate_R_neg"], ["gate_S", "gate_S_neg"])
        fams += main_g + alt_g
        trusted |= set(main_g)
        allowed |= set(HEAD_GATE_READS)
    return read_header([c for f in fams for c in (f, f"{f}_z") if c in allowed], {ov, "qk_S"}, trusted, by_family=True)


def shared_header(L):
    """A sparse layer's shared expert gate reads (``shared_R``, ``shared_S`` and ``_neg``), trusting the depth's input lens."""
    s_fams = ["shared_S", "shared_S_neg"]
    r_fams = ["shared_R", "shared_R_neg"]
    main, alt = (s_fams, r_fams) if L <= PLAN["s_last"] else (r_fams, s_fams)
    return read_header([c for f in main + alt for c in (f, f"{f}_z")], set(), set(main), by_family=True)


def head_stream_header(L):
    """A head file's stream reads (``heads/firings.parquet``): ``before`` and ``src`` at L − 1's output (S only at L0,
    then depth's input lens), ``attn`` at where heads write (``ov``'s lens), and ``pred`` (primary)."""
    in_s = L <= PLAN["s_last"] or L == 0
    in_fams = (["before_S", "src_S"] + ([] if L == 0 else ["before_R", "src_R"])) if in_s else ["before_R", "src_R", "before_S", "src_S"]
    in_trusted = {"before_S", "src_S"} if in_s else {"before_R", "src_R"}
    ov = PLAN["heads_early_read"] if L <= PLAN["heads_early"] else "ov_R"
    attn_fams = ["attn_S", "attn_R"] if ov == "ov_S" else ["attn_R", "attn_S"]
    attn_trusted = {"attn_S"} if ov == "ov_S" else {"attn_R"}
    order = [c for f in [*in_fams, *attn_fams, "pred"] for c in (f"{f}_z", f)]
    return read_header(order, {"pred"}, in_trusted | attn_trusted | {"pred"}, by_family=True)


def band(L):
    return by_depth(P["bands"], L)


def mat(table, name, dtype=np.float32):
    """A fixed-size list column as an [n, k] array."""
    col = table.column(name).combine_chunks()
    return col.flatten().to_numpy(zero_copy_only=False).astype(dtype).reshape(len(col), -1)


def col(table, name):
    return table.column(name).to_numpy(zero_copy_only=False)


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


def drivers_of(ids, vals, n=12):
    """A unit's first n drivers, without the padding a short list ends in (-1, NaN: a mixture of experts' cut filler)."""
    return [[int(t), float(f"{float(v):.3g}")] for t, v in zip(ids[:n], vals[:n]) if t >= 0 and v == v]


LIMIT = {"primary": 24, "trusted": 12, "weak": 8}


PEAK = re.compile(r"^('(?:[^'\\]|\\.)*'|\"(?:[^\"\\]|\\.)*\")×(\d+)$", re.S)


def sure(v):
    """A labeller's confidence, 0 for a unit it left unlabelled (NaN)."""
    return 0.0 if v is None or v != v else float(v)


def parse_counts(s, limit=8):
    """"'tok'×3 | 'tok'×2" -> [[tok, 3], ...] (tokens are Python reprs)."""
    out = []
    for part in (s or "").split(" | "):
        m = PEAK.match(part.strip(" "))
        if m:
            try:
                out.append([ast.literal_eval(m.group(1)), int(m.group(2))])
            except (ValueError, SyntaxError):
                continue
        if len(out) >= limit:
            break
    return out


def contexts_of(s):
    """Top contexts as [text] or [text, english, lang]; the text keeps the ⟦ ⟧ and ⟪ ⟫ markers."""
    out = []
    for c in (s or "").split(" ‖ "):
        if not c:
            continue
        # A context with the looked-at token marked (an OV neuron's) was translated without the mark.
        en = CONTEXT_EN.get(c) or CONTEXT_EN.get(c.replace("⟪", "").replace("⟫", ""))
        out.append([c, *en] if en else [c])
    return out


def mark_held(text, lag):
    """A key's context with the token its convolution reads ``lag`` back from where it fired in ``⟪ ⟫``, as a head's
    looked-at token is (findings §34: keys mostly read the token before). neuron-lens decoded the text from whole tokens,
    newlines as ⏎ and carriage returns as ␍, so the text left of the hit, retokenized, gives its last few tokens back as
    they were; a context already marked, or too short, is left as it is."""
    at = text.find("⟦")
    if lag <= 0 or at <= 0 or "⟪" in text:
        return text
    left = text[:at]
    offsets = tok.encode(left.replace("⏎", "\n").replace("␍", "\r"), add_special_tokens=False).offsets
    if len(offsets) <= lag:
        return text
    a, b = offsets[-lag]
    return text if b <= a else f"{left[:a]}⟪{left[a:b]}⟫{left[b:]}{text[at:]}"


def shorten(text, n=84):
    text = " ".join((text or "").split())
    if len(text) <= n:
        return text
    return text[:n].rsplit(" ", 1)[0].rstrip(",;:—-(") + "…"


def label_words(text):
    """A label's words for search: quotes off ('owl' is owl), and a hyphenated word whole and in its parts."""
    out = []
    for w in re.findall(r"[^\W\d_][\w'-]*", (text or "").lower()):
        w = w.strip("'-")
        out += [x for x in dict.fromkeys([w, *(w.split("-") if "-" in w else [])]) if len(x) > 2 and x not in STOP]
    return out


def hubs_of(ids):
    """Raw reads' hub tokens: in HUB or more of the rows' top lists."""
    return np.bincount(ids[ids >= 0], minlength=VOCAB) / len(ids) >= HUB


def utf8_fit(text, n):
    """The text's UTF-8 in at most n bytes, cut on a character."""
    raw = (text or "").encode("utf-8")
    return raw if len(raw) <= n else raw[:n].decode("utf-8", "ignore").encode("utf-8")


def pole_ids(layer, neuron, pole):
    """A list of poles' global ids, NONE where the list is padded."""
    return np.where(layer >= 0, layer.astype(np.int64) * 2 * MLP + neuron.astype(np.int64) + (pole < 0) * MLP, NONE).astype("<u4")


def head_ids(layer, head):
    return np.where(layer >= 0, layer.astype(np.int64) * HEADS + head.astype(np.int64), NONE).astype("<u4")


ATTN_SHAPE = unit_shape("ov_neurons") if HAS_ATTN else {}
ATTN_N = max((h * c for h, c in ATTN_SHAPE.values()), default=0)  # the widest attention layer's OV neurons


def attn_ids(layer, neuron, pole):
    """A list of OV neuron poles' global ids, NONE where the list is padded."""
    return np.where(layer >= 0, layer.astype(np.int64) * 2 * ATTN_N + neuron.astype(np.int64) + (pole < 0) * ATTN_N, NONE).astype("<u4")


QUERY_SHAPE = unit_shape("qk_neurons") if HAS_QUERY else {}  # per DeltaNet layer, its key heads and channels a key head
QUERY_N = max((h * c for h, c in QUERY_SHAPE.values()), default=0)  # the widest DeltaNet layer's QK neurons


def query_ids(layer, neuron, pole):
    """A list of QK neuron poles' global ids, NONE where the list is padded."""
    return np.where(layer >= 0, layer.astype(np.int64) * 2 * QUERY_N + neuron.astype(np.int64) + (pole < 0) * QUERY_N, NONE).astype("<u4")


# Per softmax layer, its K neurons' key-value heads and Q neurons' query heads, each with its channels a head, and each
# kind's widest layer's count.
KQ_SHAPE = {"k": unit_shape("k_neurons") if HAS_KN else {}, "q": unit_shape("q_neurons") if HAS_QN else {}}
KQ_N = {kind: max((h * c for h, c in KQ_SHAPE[kind].values()), default=0) for kind in "kq"}


def kq_ids(kind, layer, neuron, pole):
    """A list of K (``kind`` "k") or Q neuron poles' global ids, NONE where the list is padded."""
    N = KQ_N[kind]
    return np.where((layer >= 0) & (neuron >= 0), layer.astype(np.int64) * 2 * N + neuron.astype(np.int64) + (pole < 0) * N, NONE).astype("<u4")


def kq_list(table, kind, prefix, value):
    """A K or Q neuron list's columns (``<prefix>_layer``, ``_neuron``, ``_pole``, ``_<value>``) as (ids, values); None if absent."""
    if not HAS_KQ or f"{prefix}_layer" not in table.column_names:
        return None
    ids = kq_ids(kind, *(mat(table, f"{prefix}_{x}", np.int32) for x in ("layer", "neuron", "pole")))
    return ids, mat(table, f"{prefix}_{value}")


def query_list(table, prefix, value, channel=None):
    """A QK neuron list's columns (``<prefix>_layer``, ``_neuron``, ``_pole``, ``_<value>``) as (ids, values), tagged
    with the input it reaches where ``channel`` is given; None where the table has no such list."""
    if not HAS_QUERY or f"{prefix}_layer" not in table.column_names:
        return None
    ids = query_ids(*(mat(table, f"{prefix}_{x}", np.int32) for x in ("layer", "neuron", "pole")))
    return (ids if channel is None else through(ids, channel)), mat(table, f"{prefix}_{value}")


def query_targets(table):
    """``k_out_qk`` and ``q_out_qk`` (the weight edges into later QK neurons' key and query rows) as one top-K
    list per row, each id tagged with the side it reaches; None where the table has neither."""
    lists = [x for x in (query_list(table, "k_out_qk", "push", KEY), query_list(table, "q_out_qk", "push", QUERY)) if x is not None]
    return merge_lists(lists) if lists else None


# A sparse model's experts a layer, from its experts tables (0 without them).
EXPERTS = int(col(pq.read_table(f"{catalog}/experts/acts.parquet", columns=["expert"]), "expert").max()) + 1 if HAS_EXPERTS else 0


def expert_ids(layer, expert):
    """A list of experts' global ids (layer × experts + expert), NONE where the list is padded."""
    return np.where(layer >= 0, layer.astype(np.int64) * EXPERTS + expert.astype(np.int64), NONE).astype("<u4")


def through(ids, channel):
    """Ids tagged with the input their link reaches (CHANNEL_SHIFT), NONE kept."""
    return np.where(ids != NONE, ids | (np.uint32(channel) << np.uint32(CHANNEL_SHIFT)), NONE).astype("<u4")


def merge_lists(lists):
    """Several (ids, values) lists, each [rows, k], as one top-K list per row by |value|."""
    all_ids = np.concatenate([i for i, _ in lists], axis=1)
    all_vals = np.concatenate([np.where(i != NONE, np.nan_to_num(v), 0.0) for i, v in lists], axis=1).astype(np.float32)
    score = np.where(all_ids != NONE, np.abs(all_vals), -1.0)
    order = np.argsort(-score, axis=1, kind="stable")[:, :K]
    rows = np.arange(len(all_ids))[:, None]
    out_ids = all_ids[rows, order]
    return out_ids, np.where(out_ids != NONE, all_vals[rows, order], 0.0)


def attn_list(table, prefix, value, channel=None):
    """An OV neuron list's columns (``<prefix>_layer``, ``_neuron``, ``_pole``, ``_<value>``) as (ids, values),
    tagged with the input it reaches where ``channel`` is given; None where the table has no such list."""
    if f"{prefix}_layer" not in table.column_names:
        return None
    ids = attn_ids(*(mat(table, f"{prefix}_{x}", np.int32) for x in ("layer", "neuron", "pole")))
    return (ids if channel is None else through(ids, channel)), mat(table, f"{prefix}_{value}")


def expert_list(table, prefix, value, channel=None):
    """An expert list's columns (``<prefix>_layer``, ``<prefix>``, ``<prefix>_<value>``: as a head list's) as (ids,
    values), tagged with the input it reaches where ``channel`` is given; None where the table has no such list."""
    if f"{prefix}_layer" not in table.column_names:
        return None
    ids = expert_ids(mat(table, f"{prefix}_layer", np.int32), mat(table, prefix, np.int32))
    return (ids if channel is None else through(ids, channel)), mat(table, f"{prefix}_{value}")


def expert_targets(table, prefix):
    """``o_<prefix>`` and ``r_<prefix>`` expert lists (later experts, through their output and their router) as one
    top-K list per row, each id tagged with the input it reaches; None where the table has neither."""
    lists = [x for x in (expert_list(table, f"o_{prefix}", "push", 0), expert_list(table, f"r_{prefix}", "push", ROUTER)) if x is not None]
    return merge_lists(lists) if lists else None


def blank_wires(n, dtype, relations):
    rec = np.zeros(n, dtype)
    for r in relations:
        rec[r]["id"] = NONE
    return rec


def put_wires(rec, relation, ids, vals):
    rec[relation]["id"] = ids[:, :K]
    rec[relation]["v"] = np.nan_to_num(vals[:, :K]).astype("<f2")


def put_rows(rec, relation, rows, ids, vals):
    """``put_wires`` into the records at ``rows``, a table's rows' places among the records."""
    rec[relation]["id"][rows] = ids[:, :K]
    rec[relation]["v"][rows] = np.nan_to_num(vals[:, :K]).astype("<f2")


def merge_channel_heads(table, prefix):
    """Merge ``{v,q,k}_<prefix>`` head edge lists into top-K ``(head_id | channel<<CHANNEL_SHIFT, push)`` per row."""
    ids_list, vals_list = [], []
    for channel, c in enumerate("vqk"):
        if f"{c}_{prefix}_layer" not in table.column_names:
            continue
        hid = head_ids(mat(table, f"{c}_{prefix}_layer", np.int32), mat(table, f"{c}_{prefix}", np.int32))
        packed = np.where(hid != NONE, hid | (np.uint32(channel) << np.uint32(CHANNEL_SHIFT)), NONE).astype("<u4")
        val = np.where(hid != NONE, np.nan_to_num(mat(table, f"{c}_{prefix}_push")), -1.0).astype(np.float32)
        ids_list.append(packed)
        vals_list.append(val)
    if not ids_list:
        return None
    all_ids = np.concatenate(ids_list, axis=1)
    all_vals = np.concatenate(vals_list, axis=1)
    score = np.where(all_ids != NONE, np.abs(all_vals), -1.0)
    order = np.argsort(-score, axis=1, kind="stable")[:, :K]
    rows = np.arange(len(all_ids))[:, None]
    out_ids = all_ids[rows, order]
    out_vals = np.where(out_ids != NONE, all_vals[rows, order], 0.0)
    return out_ids, out_vals


def matched_reads(columns, trusted, primary=()):
    """The header of reads with no plan of their own: each as trusted as the weight read through its lens on its side."""
    out = []
    for c in columns:
        fam = c.removesuffix("_z")
        weight = WEIGHT_READ_OF.get(fam)
        trust = "primary" if fam in primary else "trusted" if weight is None or weight in trusted or f"{weight}_z" in trusted else "weak"
        out.append({"col": c, "trust": trust})
    return out


def read_header(order, primary, trusted, by_family=False):
    """The reads every unit of a file lists, in order: [{col, trust}]. Neurons trust single columns;
    heads trust a family (a read and its z read) at once."""
    out = []
    for c in order:
        key = c.removesuffix("_z") if by_family else c
        out.append({"col": c, "trust": "primary" if key in primary else "trusted" if key in trusted else "weak"})
    return out


def label_weights(texts):
    """Word -> weight for a pole known only by its labels: each label word at a label's weight in search_weights."""
    weights, display = collections.Counter(), {}
    for text in texts:
        for word in label_words(text):
            k = stem(word)
            if k:
                weights[k] = 5
                display.setdefault(k, word)
    return weights, display


# What a posting's unit is (write_search): an MLP neuron's pole, a head, an OV neuron's pole, an expert or a QK
# neuron's pole.
POLE, HEAD, ATTN, EXPERT, QUERY_KIND = 0, 1, 2, 3, 4


class Postings:
    """The word index's rows as gathered, one layer (or the heads, or the experts) at a time: word, unit and its kind,
    weight, whether the word is in the unit's title, and how surely it was labelled (which orders a word's units)."""

    def __init__(self):
        self.forms, self.display, self.rows = {}, collections.defaultdict(collections.Counter), []

    def add(self, unit, kind, weights, shown, said, rank):
        for k, w in weights.items():
            if "\n" in k or "\r" in k:
                continue  # a token with a line break inside: nothing anyone types, and the index is a word a line
            self.display[k][shown.get(k, k)] += 1  # each way the word was written, counted: the commonest shows
            self.rows.append((self.forms.setdefault(k, len(self.forms)), unit, kind, w, k in said, rank))

    def packed(self):
        rows = np.array(self.rows, dtype=[("f", "<u4"), ("id", "<u4"), ("kind", "u1"), ("w", "u1"), ("said", "?"), ("rank", "<f4")])
        return {"forms": list(self.forms), "display": self.display, "rows": rows}


def search_weights(header, reads, peaks, label_texts):
    """Word -> weight for one pole or head: label words, trusted read tokens, peaks, and translations."""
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
            w = (3 if rank < 8 else 2 if rank < 24 else 1) + (2 if flags & 1 else 0) + (2 if flags & 2 else 0)
            put(stem(text), w, text.strip())
            en = TERMS.get(text.strip())
            if en:
                for word in label_words(en[0]):
                    put(stem(word), max(1, w - 2), word)
    for t, _ in peaks:
        if not junk_text(t):
            put(stem(t), 4, t.strip())
    for text in label_texts:
        for word in label_words(text):
            put(stem(word), 5, word)
    return weights, display


def table_or_none(path, columns=None):
    return pq.read_table(path, columns=columns) if os.path.exists(path) else None


# ---------- Gemma 4's images and sounds

MEDIA_COLS = ["label", "label_z", "labels_str", "sig", "stable", "auroc_heldout", "top_doc", "top_val",
              "text_fire_rank", "text_read_rank", "text_write_rank", "write_R_ids", "write_R_z_ids"]


def num(v, digits=3):
    v = float(v)
    return None if v != v else float(f"{v:.{digits}g}")


def optimised(modality):
    """(layer, neuron, pole) -> the optimised read (15_media_optimised.py) and its held-out gain:
    an image patch as a PNG data URL, or a 40 ms frame as 640 int16 samples, base64, peak-normalised."""
    t = table_or_none(f"{catalog}/mlp_neurons/{modality}_optimised.parquet")
    if t is None:
        return {}
    out = {}
    for r in t.to_pylist():
        o = {"gain": num(r["gain"]), "lens": num(r["gain_lens"]), "base": num(r["act_base"])}
        if modality == "image":
            o["png"] = "data:image/png;base64," + base64.b64encode(r["opt_png"]["bytes"]).decode()
        else:
            wave = np.asarray(r["opt_wave"], np.float32)
            wave = wave / max(float(np.abs(wave).max()), 1e-6)
            o["wave"] = base64.b64encode(np.round(wave * 32767).astype("<i2").tobytes()).decode()
        out[r["layer"], r["neuron"], r["pole"]] = o
    return out


def media_layer(L, modality, opt):
    """Per row of the layer: the pole's media evidence (findings §16, §17), or None."""
    t = table_or_none(f"{catalog}/mlp_neurons/{modality}/L{L:02d}.parquet", ["neuron", "pole", *MEDIA_COLS])
    if t is None:
        return None
    rows = t.to_pylist()
    w_ids, wz_ids = mat(t, "write_R_ids", np.int32), mat(t, "write_R_z_ids", np.int32)
    hub = hubs_of(w_ids)
    out = []
    for i, r in enumerate(rows):
        ranks = [num(r[f"text_{k}_rank"]) for k in ("fire", "read", "write")]
        raw = merged([int(x) for x in w_ids[i] if not hub[x]], limit=16)
        # label_z is signed like the activation; the page shows it toward this pole.
        m = {"label": r["label"], "z": num(r["label_z"] * r["pole"]), "auroc": num(r["auroc_heldout"]),
             "reliable": bool(r["sig"] and r["stable"]),
             "labels": [x.strip() for x in (r["labels_str"] or "").split(" | ") if x.strip()][:6],
             "top": [[int(d), num(v)] for d, v in zip(r["top_doc"][:8], r["top_val"][:8])],
             "write": encoded(raw), "writeZ": encoded(merged([int(x) for x in wz_ids[i]], skip=frozenset(k for _, _, k in raw), limit=12)),
             "ranks": ranks if any(x is not None for x in ranks) else None}
        o = opt.get((L, r["neuron"], r["pole"]))
        if o:
            m["opt"] = o
        out.append(m)
    return out


def crossmodal(m):
    return bool(m and m["reliable"] and m["ranks"] and all(x is not None and x >= CROSS for x in m["ranks"]))


# ---------- MLP neurons, one layer per process

OPTIMISED = {m: optimised(m) for m in P["media"]}


def neuron_layer(L):
    lit = neuron_lit(L)
    trusted = [c for c in lit if c.removesuffix("_z") not in P["broken"]]
    path = lambda t: f"{catalog}/mlp_neurons/{t}/L{L:02d}.parquet"
    if not os.path.exists(path("reads")):
        print(f"L{L:02d}: no reads, skipped", flush=True)
        return None
    cols = []
    for c in NEURON_READS + ORTH_READS:
        cols += [f"{c}_ids", f"{c}_val"]
    reads = pq.read_table(path("reads"), columns=["neuron", "pole", "vocab_skew", "vocab_kurt", "cos_write_gate", "cos_write_up", *cols])
    acts = pq.read_table(path("acts"), columns=["neuron", "pole", "act_top", "act_max", "rate", "rate_dclm", "rate_zh",
                                                 "rate_code", "rate_chat", "pos_share", "peak_tokens", "next_tokens", "contexts",
                                                 "cur_mode", "next_mode"])
    firings = table_or_none(path("firings"))
    edges = table_or_none(path("edges"))
    sources = table_or_none(path("sources"))
    drivers = pq.read_table(path("drivers"), columns=["neuron", "pole", "drivers_ids", "drivers_val"])
    labels = table_or_none(path("labels"))
    n = reads.num_rows
    assert n == POLES * MLP, f"L{L}: expected {POLES * MLP} rows, got {n}"
    neuron, pole = col(reads, "neuron").astype(int), col(reads, "pole").astype(int)
    for t in (acts, drivers, labels, firings, edges, sources):  # the tables mirror one another, row for row
        assert t is None or ((col(t, "neuron") == neuron).all() and (col(t, "pole") == pole).all()), f"L{L}: tables out of order"
    media = {m: media_layer(L, m, OPTIMISED[m]) for m in P["media"]}

    ids = {c: mat(reads, f"{c}_ids", np.int32) for c in NEURON_READS + ORTH_READS}
    vals = {c: mat(reads, f"{c}_val") for c in NEURON_READS + ORTH_READS}
    if firings is not None:
        ids |= {c: mat(firings, f"{c}_ids", np.int32) for c in STREAM_READS}
        vals |= {c: mat(firings, f"{c}_val") for c in STREAM_READS}
    # A pole that never fired has NaN firing reads: it ranks last.
    mean_top = {c: np.nan_to_num(v[:, :8]).mean(1) for c, v in vals.items()}
    pct = {c: np.searchsorted(np.sort(m), m) * 100 // n for c, m in mean_top.items()}
    hubs = {c: (np.zeros(VOCAB, bool) if c.endswith("_z") else hubs_of(ids[c])) for c in ids}
    kurt = col(reads, "vocab_kurt")
    kurt_pct = np.searchsorted(np.sort(kurt), kurt) * 100 // n
    skew = col(reads, "vocab_skew")

    silent = ~(np.nan_to_num(col(acts, "act_top").astype(float)) >= SILENT)
    cur_mode = np.nan_to_num(col(acts, "cur_mode").astype(float))
    next_mode = np.nan_to_num(col(acts, "next_mode").astype(float))
    detector = (cur_mode >= 1 / 3) | (next_mode >= 1 / 3)
    if labels is not None:
        fires, writes = ([x or "" for x in labels.column(c).to_pylist()] for c in ("fires", "writes"))
        fc = np.nan_to_num(col(labels, "fires_conf").astype(float))
        wc = np.nan_to_num(col(labels, "writes_conf").astype(float))
    else:
        fires, writes = [""] * n, [""] * n
        fc, wc = np.zeros(n), np.zeros(n)
    # Easiest to read: how sure the labeller was, of the pole's title label first, then of its other label.
    pole_score = np.where(silent, -1.0, np.maximum(fc, wc) + np.minimum(fc, wc) / 3)
    if POLES == 2:
        plus, minus = pole_score[:MLP], pole_score[MLP:]
        neuron_score = np.maximum(plus, minus) + 0.25 * np.minimum(plus, minus)
    else:
        neuron_score = pole_score[:MLP]

    act_rows = acts.select(["act_top", "act_max", "rate", "rate_dclm", "rate_zh", "rate_code", "rate_chat", "pos_share",
                            "peak_tokens", "next_tokens", "contexts"]).to_pylist()
    drv_ids, drv_val = mat(drivers, "drivers_ids", np.int32), mat(drivers, "drivers_val")

    def measured_stems(i, peaks):
        s = {STEM[t] for t in drv_ids[i][:20] if not JUNK[t]} | {stem(t) for t, _ in peaks}
        s.discard("")
        return s

    header = read_header(trusted + [c for c in NEURON_READS if c not in trusted], {c for c in trusted if not c.endswith("_z")}, set(trusted))
    # A measurement of the stream is as trusted as the weight read the plan lights on its side, even where that read fails.
    orth_header = matched_reads(ORTH_READS, set(lit))
    stream_header = matched_reads(STREAM_READS, set(lit), primary={"pred"}) if firings is not None else []
    flow = {c: col(firings, c).astype(float) for c in ("parallel", "orthogonal", "n_firings")} if firings is not None else None
    cos_gate, cos_up = col(reads, "cos_write_gate").astype(float), col(reads, "cos_write_up").astype(float)

    def lists_of(head, i, every=frozenset(), meas=frozenset()):
        """Each read of a header for pole i: [percentile, tokens]."""
        out = []
        for h in head:
            c = h["col"]
            toks = merged([int(t) for t in ids[c][i] if t >= 0 and not hubs[c][t]], limit=LIMIT[h["trust"]])
            out.append([int(pct[c][i]), encoded(toks, every, meas)])
        return out

    def pole_detail(i):
        a = act_rows[i]
        peaks = parse_counts(a["peak_tokens"], 6)
        meas = measured_stems(i, peaks)
        rd, fam_keys = [], collections.defaultdict(set)
        for h in header:
            c, fam = h["col"], h["col"].removesuffix("_z")
            toks = merged([int(t) for t in ids[c][i] if not hubs[c][t]], limit=LIMIT[h["trust"]])
            if h["trust"] != "weak":
                fam_keys[fam] |= {k for _, _, k in toks[:24] if k and not k.startswith("\u0001")}
            rd.append((int(pct[c][i]), toks))
        fams = list(fam_keys.values())
        shared = set().union(*[x & y for j, x in enumerate(fams) for y in fams[j + 1:]]) if len(fams) > 1 else set()
        every = set().union(*fams) if fams else set()
        p = {"pole": int(pole[i]), "reads": [[v, encoded(toks, shared, meas)] for v, toks in rd],
             "shared": sorted(shared)[:12], "measured": sorted(meas & every)[:12],
             "label": {"fires": fires[i], "fc": round(float(fc[i]), 2), "writes": writes[i], "wc": round(float(wc[i]), 2)},
             "act": {"top": round(a["act_top"], 3), "max": round(a["act_max"], 3), "rate": float(f"{a['rate']:.3g}"),
                     "slices": [float(f"{a[k]:.3g}") for k in ("rate_dclm", "rate_zh", "rate_code", "rate_chat")],
                     "pos": round(a["pos_share"], 3)},
             "orth": lists_of(orth_header, i, every, meas), "cos": [num(cos_gate[i]), num(cos_up[i])],
             "peaks": peaks, "next": parse_counts(a["next_tokens"], 6), "contexts": contexts_of(a["contexts"]),
             "drivers": drivers_of(drv_ids[i], drv_val[i]),
             "silent": bool(silent[i]),
             "detector": "token" if cur_mode[i] >= 1 / 3 else "next" if next_mode[i] >= 1 / 3 else None,
             "score": round(float(max(pole_score[i], 0)), 3)}
        if flow is not None:
            # Tokens the weights or a measurement also name are marked: nothing here reached the labeller.
            p["stream"] = lists_of(stream_header, i, every, meas)
            p["flow"] = [num(flow["parallel"][i]), num(flow["orthogonal"][i]), int(flow["n_firings"][i])]
        if L >= P["late"] and np.isfinite(kurt[i]) and np.isfinite(skew[i]):  # a pole that never fired has no shape
            p["shape"] = {"kurtPct": int(kurt_pct[i]), "skew": round(float(skew[i]), 3),
                          "kind": ("predicts" if skew[i] > 0 else "suppresses") if kurt_pct[i] >= 90 else None}
        if media:
            p["media"] = {m: rows[i] for m, rows in media.items() if rows}
        return p

    def title(i):
        """The pole's clearer label, shortened; True when it is the writes label. Unlabelled (or left unlabelled),
        its reliable media label or its peak tokens stand in."""
        if not (fires[i] or writes[i]):
            for m, rows in media.items():
                if rows and rows[i]["reliable"]:
                    return f"{m}: {rows[i]['label']}", False, 0.0
            return ", ".join(t.strip() for t, _ in parse_counts(act_rows[i]["peak_tokens"], 4)), False, 0.0
        return (shorten(writes[i]), True, wc[i]) if wc[i] > fc[i] else (shorten(fires[i]), False, fc[i])

    def media_flags(poles):
        flags = 0
        for p in poles:
            got = p.get("media") or {}
            flags |= ((FLAG_IMAGE if (got.get("image") or {}).get("reliable") else 0)
                      | (FLAG_AUDIO if (got.get("audio") or {}).get("reliable") else 0)
                      | (FLAG_CROSSMODAL if any(crossmodal(x) for x in got.values()) else 0))
        return flags

    d_out = f"{out}/mlp/L{L:02d}"
    os.makedirs(d_out, exist_ok=True)
    wires = blank_wires(n, WIRE, POLE_LINKS)
    if edges is not None:
        for r in ("in", "out"):
            layer, neuron, sign = (mat(edges, f"{r}_mlp_{x}", np.int32) for x in ("layer", "neuron", "pole"))
            put_wires(wires, r, pole_ids(layer, neuron, sign), mat(edges, f"{r}_mlp_push"))
        if "in_head_layer" in edges.column_names:
            put_wires(wires, "in_heads", head_ids(mat(edges, "in_head_layer", np.int32), mat(edges, "in_head", np.int32)), mat(edges, "in_head_push"))
        out_h = merge_channel_heads(edges, "out_head")
        if out_h is not None:
            put_wires(wires, "out_heads", *out_h)
    if sources is not None:
        for r, name, value in (("driven", "driven_mlp", "share"), ("with", "with_mlp", "co")):
            layer, neuron, sign = (mat(sources, f"{name}_{x}", np.int32) for x in ("layer", "neuron", "pole"))
            put_wires(wires, r, pole_ids(layer, neuron, sign), mat(sources, f"{name}_{value}"))
        put_wires(wires, "heads", head_ids(mat(sources, "driven_head_layer", np.int32), mat(sources, "driven_head", np.int32)), mat(sources, "driven_head_share"))
        wires["mix"] = np.nan_to_num(np.stack([col(sources, k).astype(float) for k in ("mlp_share", "head_share", "emb_share")], 1)).astype("<f2")
    if HAS_ATTN:
        if edges is not None:
            if (got := attn_list(edges, "in_ov", "push")) is not None:
                put_wires(wires, "in_attn", *got)
            outs = [x for x in (attn_list(edges, "v_out_ov", "push", 0), attn_list(edges, "g_out_ov", "push", GATE)) if x is not None]
            if outs:
                put_wires(wires, "out_attn", *merge_lists(outs))
        if sources is not None and (got := attn_list(sources, "driven_ov", "share")) is not None:
            put_wires(wires, "driven_attn", *got)
    if HAS_EXPERTS and edges is not None:
        if (got := expert_list(edges, "in_expert", "push")) is not None:
            put_wires(wires, "in_experts", *got)
        if (got := expert_targets(edges, "out_expert")) is not None:
            put_wires(wires, "out_experts", *got)
    if HAS_QUERY and edges is not None and (got := query_targets(edges)) is not None:
        put_wires(wires, "out_query", *got)
    if HAS_KQ and edges is not None:
        for s in "kq":
            if (got := kq_list(edges, s, f"out_{s}", "push")) is not None:
                put_wires(wires, f"out_{s}", *got)
    for relation, target in (("drives", "pole"), ("drives_heads", "head"), ("drives_attn", "attn"),
                             ("drives_experts", "expert"), ("drives_query", "query"), ("drives_k", "k"), ("drives_q", "q")):
        if ("pole", target) in DRIVES:
            found, values = DRIVES["pole", target]
            wires[relation]["id"], wires[relation]["v"] = found[L * 2 * MLP:L * 2 * MLP + n], values[L * 2 * MLP:L * 2 * MLP + n].astype("<f2")

    # The easiest, by the labeller; an unlabelled model has none, and its search finds heads and addresses only.
    chosen = sorted(range(MLP), key=lambda k: -neuron_score[k])[:KEEP_PER_LAYER] if LABELLED else []
    chosen += [n for layer, n in P["pinned"] if layer == L and n not in chosen]  # the site's own examples stay listed and searchable
    easiest = set(chosen)
    postings = Postings()

    pack, written, stream = 0, 0, open(f"{d_out}/units-{0:02d}.bin", "wb")
    rows = []
    for nrn in range(MLP):
        idxs = (nrn, MLP + nrn) if POLES == 2 else (nrn,)
        poles = [pole_detail(i) for i in idxs]
        # Its words for search: every label word of each pole, and an easiest MLP neuron's poles by all their words.
        for i, p in zip(idxs, poles) if LABELLED else ():
            texts = [fires[i], writes[i], *[m["label"] for m in (p.get("media") or {}).values() if m["reliable"]]]
            if nrn in easiest:
                weights, shown = search_weights(header, p["reads"], p["peaks"], texts)
                weights = dict(weights.most_common(40))
            else:
                weights, shown = label_weights(texts)
            said = {stem(w) for w in label_words(writes[i] if wc[i] > fc[i] else fires[i])}  # its title's words (title())
            postings.add(L * 2 * MLP + i, POLE, weights, shown, said, pole_score[i])
        record = zlib.compress(json.dumps({"n": nrn, "poles": poles}, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode("utf-8"), 9)
        if written + len(record) > PACK:
            stream.close()
            pack, written, stream = pack + 1, 0, open(f"{d_out}/units-{pack + 1:02d}.bin", "wb")
        stream.write(record)
        for i in idxs:
            wires[i]["pack"], wires[i]["off"], wires[i]["len"] = pack, written, len(record)
        written += len(record)
        tp, wp, cp = title(nrn)
        tm, wm, cm = title(MLP + nrn) if POLES == 2 else ("", False, 0.0)
        flags = ((FLAG_DETECTOR if any(p["detector"] for p in poles) else 0)
                 | (FLAG_PREDICTS if any((p.get("shape") or {}).get("kind") == "predicts" for p in poles) else 0)
                 | (FLAG_SUPPRESSES if any((p.get("shape") or {}).get("kind") == "suppresses" for p in poles) else 0)
                 | (FLAG_PLUS_WRITES if wp else 0) | (FLAG_MINUS_WRITES if wm else 0)
                 | media_flags(poles))
        rows.append([nrn, tp, tm, round(float(max(neuron_score[nrn], 0)), 3), flags, int(round(cp * 100)), int(round(cm * 100))])
        for i, (text, is_writes, conf) in zip(idxs, ((tp, wp, cp), (tm, wm, cm))):
            wires[i]["title"] = utf8_fit(text, 110)
            wires[i]["conf"] = int(round(conf * 100))
            wires[i]["flags"] = (1 if is_writes else 0) | (2 if silent[i] else 0)
    stream.close()
    if SPLIT_GRAPH:  # + poles in graph.bin, − poles in graph-1.bin
        wires[:MLP].tofile(f"{d_out}/graph.bin")
        wires[MLP:].tofile(f"{d_out}/graph-1.bin")
    else:
        wires.tofile(f"{d_out}/graph.bin")
    json.dump({"layer": L, "neurons": rows}, open(f"{d_out}/index.json", "w"), ensure_ascii=False, separators=(",", ":"), allow_nan=False)

    curated = [{"row": [L, *rows[nrn]]} for nrn in chosen]
    meta = {"layer": L, "band": band(L), "count": len(chosen), "reads": header, "orth": orth_header, "stream": stream_header,
            "stats": {"silent": round(float(silent.mean()), 4), "detector": round(float((detector & ~silent).mean()), 4),
                      "conf": round(float(np.maximum(fc, wc).mean()), 4)}}
    for m, rows_m in media.items():
        if rows_m:
            meta["stats"][m] = round(float(np.mean([x["reliable"] for x in rows_m])), 4)
    if L in P["global"]:
        meta["global"] = True
    print(f"L{L:02d}: {MLP} MLP neurons, curated {len(chosen)}, silent {meta['stats']['silent']:.2f}", flush=True)
    return {"meta": meta, "curated": curated, "scores": neuron_score.astype(np.float32), "postings": postings.packed()}


# ---------- OV neurons, one layer per process

def attn_reads(L):
    """An OV neuron's input reads at this depth, as neuron-lens's ``arch.ov_reads`` gives its label cards
    (findings §31): the value's S read through the plan's ``ov_s_last`` (its ``s_last`` where the plan sets none;
    Qwen3.5-4B's OV neurons turn to the R-lens three layers before its neurons) and at L0, its R read after, both
    from ``late`` (a late value often carries a token to copy, which the S read names by its form); the gate's S read
    through the same layer, its R read after."""
    s = L <= (PLAN["s_last"] if PLAN.get("ov_s_last") is None else PLAN["ov_s_last"]) or L == 0
    return {"value": ["value_S"] if s else ["value_R", "value_S"] if L >= PLAN["late"] else ["value_R"],
            "gate": ["gate_S" if s else "gate_R"]}


def attn_header(L):
    """An OV neuron file's reads: the plan's value and gate reads (``attn_reads``) and the R-lens's write, lit;
    the other lens's version of each beside it, trusted, as the cards weigh its agreement. L0 has no R input read."""
    reads = attn_reads(L)
    lit = [*reads["value"], *reads["gate"], "write_R"]
    flip = lambda c: f"{c[:-1]}{'R' if c[-1] == 'S' else 'S'}"
    fams = list(dict.fromkeys(c for b in lit for c in (b, flip(b))))
    trusted = {c for f in fams if not (L == 0 and f.endswith("_R") and f != "write_R") for c in (f, f"{f}_z")}
    order = [c for f in fams for c in (f, f"{f}_z")]
    return read_header(order + [c for c in ATTN_READS if c not in order], set(lit), trusted)


def attn_layer(L):
    """A layer's OV neurons as ``neuron_layer`` writes its MLP neurons, under ``ov/L<layer>/``: an index row each,
    a ``ATTN_WIRE`` record per pole and their details in units packs, no media. Labelled (``ov_neurons/labels/``: an
    MLP neuron's columns and, since its relabel, ``attends``, what it picks up at the positions its head reads, as a gated
    head's), its titles are its labels, and its legibility and label words go to ``ov/scores.json`` and the word index
    as a layer's MLP neurons' do."""
    path = lambda t: f"{catalog}/ov_neurons/{t}/L{L:02d}.parquet"
    if not os.path.exists(path("reads")):
        return None
    header = attn_header(L)
    cols = [c for r in ATTN_READS for c in (f"{r}_ids", f"{r}_val")]
    reads = pq.read_table(path("reads"), columns=["neuron", "pole", "head", "channel", "vocab_skew", "vocab_kurt", "gate_shared",
                                                    "cos_write_value", "cos_write_gate", *cols])
    acts = pq.read_table(path("acts"), columns=["neuron", "pole", "act_top", "act_max", "rate", "rate_dclm", "rate_zh", "rate_code",
                                                 "rate_chat", "pos_share", "peak_tokens", "next_tokens", "contexts", "cur_mode", "next_mode"])
    drivers = pq.read_table(path("drivers"), columns=["neuron", "pole", "drivers_ids", "drivers_val"])
    firings, edges, sources = table_or_none(path("firings")), table_or_none(path("edges")), table_or_none(path("sources"))
    labels = table_or_none(path("labels"))
    n = reads.num_rows
    per = n // 2
    neuron, pole = col(reads, "neuron").astype(int), col(reads, "pole").astype(int)
    for t in (acts, drivers, labels, firings, edges, sources):
        assert t is None or ((col(t, "neuron") == neuron).all() and (col(t, "pole") == pole).all()), f"attn L{L}: tables out of order"
    head, channel = col(reads, "head").astype(int), col(reads, "channel").astype(int)

    ids = {c: mat(reads, f"{c}_ids", np.int32) for c in ATTN_READS}
    vals = {c: mat(reads, f"{c}_val") for c in ATTN_READS}
    if firings is not None:
        ids |= {c: mat(firings, f"{c}_ids", np.int32) for c in ATTN_STREAM_READS}
        vals |= {c: mat(firings, f"{c}_val") for c in ATTN_STREAM_READS}
    with np.errstate(all="ignore"):
        mean_top = {c: np.nan_to_num(np.nanmean(np.where(ids[c][:, :8] >= 0, v[:, :8], np.nan), axis=1)) for c, v in vals.items()}
    pct = {c: np.searchsorted(np.sort(m), m) * 100 // n for c, m in mean_top.items()}
    hubs = {c: (np.zeros(VOCAB, bool) if c.endswith("_z") else hubs_of(ids[c])) for c in ids}
    silent = ~(np.nan_to_num(col(acts, "act_top").astype(float)) >= SILENT)
    cur_mode = np.nan_to_num(col(acts, "cur_mode").astype(float))
    next_mode = np.nan_to_num(col(acts, "next_mode").astype(float))
    detector = (cur_mode >= 1 / 3) | (next_mode >= 1 / 3)
    fires, attends, writes = [""] * n, [""] * n, [""] * n
    fc, ac, wc = np.zeros(n), np.zeros(n), np.zeros(n)
    if labels is not None:
        fires, writes = ([x or "" for x in labels.column(c).to_pylist()] for c in ("fires", "writes"))
        fc = np.nan_to_num(col(labels, "fires_conf").astype(float))
        wc = np.nan_to_num(col(labels, "writes_conf").astype(float))
        if "attends" in labels.column_names:  # labelled before the relabel: two fields, no attends
            attends = [x or "" for x in labels.column("attends").to_pylist()]
            ac = np.nan_to_num(col(labels, "attends_conf").astype(float))
    # Its legibility, as an MLP neuron's: how sure the labeller was of its surest label, then a third of each other.
    best = np.maximum.reduce([fc, ac, wc])
    pole_score = np.where(silent, -1.0, best + (fc + ac + wc - best) / 3)
    neuron_score = np.maximum(pole_score[:per], pole_score[per:]) + 0.25 * np.minimum(pole_score[:per], pole_score[per:])
    act_rows = acts.select(["act_top", "act_max", "rate", "rate_dclm", "rate_zh", "rate_code", "rate_chat", "pos_share",
                            "peak_tokens", "next_tokens", "contexts"]).to_pylist()
    drv_ids, drv_val = mat(drivers, "drivers_ids", np.int32), mat(drivers, "drivers_val")
    cos_value, cos_gate = col(reads, "cos_write_value").astype(float), col(reads, "cos_write_gate").astype(float)
    # What each top firing looked at (``sources``' ``src_*``, as a head's), where the sources ran with it: the contexts
    # with the looked-at token in ⟪ ⟫, its commonest tokens, and the share of firings that looked at the commonest.
    looked = sources is not None and "src_contexts" in sources.column_names
    if looked:
        src_contexts, src_tokens = sources.column("src_contexts").to_pylist(), sources.column("src_tokens").to_pylist()
        src_seen = (mat(sources, "src_pos", np.int32) >= 0).sum(1)
    gate_shared = col(reads, "gate_shared").astype(float)
    # A zero value row (DeltaNet taps summing to zero in bf16) has empty value reads: its reads say so by being empty.
    stream_trusted = {f"before_{attn_reads(L)['value'][0][-1]}", "attn_R", "pred"}
    stream_header = ([{"col": c, "trust": "primary" if c == "pred" else "trusted" if c.removesuffix("_z") in stream_trusted else "weak"}
                      for c in ATTN_STREAM_READS] if firings is not None else [])

    def pole_detail(i):
        a = act_rows[i]
        peaks = parse_counts(a["peak_tokens"], 6)
        meas = {STEM[t] for t in drv_ids[i][:20] if t >= 0 and not JUNK[t]} | {stem(t) for t, _ in peaks}
        meas.discard("")
        rd, fam_keys = [], collections.defaultdict(set)
        for h in header:
            c, fam = h["col"], h["col"].removesuffix("_z")
            toks = merged([int(t) for t in ids[c][i] if t >= 0 and not hubs[c][t]], limit=LIMIT[h["trust"]])
            if h["trust"] != "weak":
                fam_keys[fam] |= {k for _, _, k in toks[:24] if k and not k.startswith("\u0001")}
            rd.append((int(pct[c][i]), toks))
        fams = list(fam_keys.values())
        shared = set().union(*[x & y for j, x in enumerate(fams) for y in fams[j + 1:]]) if len(fams) > 1 else set()
        every = set().union(*fams) if fams else set()
        p = {"pole": int(pole[i]), "reads": [[v, encoded(toks, shared, meas)] for v, toks in rd],
             "shared": sorted(shared)[:12], "measured": sorted(meas & every)[:12],
             "label": {"fires": fires[i], "fc": round(float(fc[i]), 2), "writes": writes[i], "wc": round(float(wc[i]), 2),
                       **({"attends": attends[i], "ac": round(float(ac[i]), 2)} if attends[i] else {})},
             "act": {"top": round(a["act_top"], 3), "max": round(a["act_max"], 3), "rate": float(f"{a['rate']:.3g}"),
                     "slices": [float(f"{a[k]:.3g}") for k in ("rate_dclm", "rate_zh", "rate_code", "rate_chat")],
                     "pos": round(a["pos_share"], 3)},
             "orth": [], "cos": [num(cos_value[i]), num(cos_gate[i])], "gateShared": num(gate_shared[i]),
             "peaks": peaks, "next": parse_counts(a["next_tokens"], 6), "contexts": contexts_of(src_contexts[i] if looked else a["contexts"]),
             "drivers": drivers_of(drv_ids[i], drv_val[i]), "silent": bool(silent[i]),
             "detector": "token" if cur_mode[i] >= 1 / 3 else "next" if next_mode[i] >= 1 / 3 else None,
             "score": round(float(max(pole_score[i], 0)), 3)}
        if looked:
            p["sources"] = parse_counts(src_tokens[i], 6)
            p["sourceShare"] = round(p["sources"][0][1] / int(src_seen[i]), 3) if p["sources"] and src_seen[i] else 0
        if firings is not None:
            p["stream"] = []
            for h in stream_header:
                c = h["col"]
                toks = merged([int(t) for t in ids[c][i] if t >= 0 and not hubs[c][t]], limit=LIMIT[h["trust"]])
                p["stream"].append([int(pct[c][i]), encoded(toks, every, meas)])
        return p

    d_out = f"{out}/ov/L{L:02d}"
    os.makedirs(d_out, exist_ok=True)
    wires = blank_wires(n, ATTN_WIRE, ATTN_RELATIONS + ATTN_LINKS)
    if sources is not None:
        for c, into, mix in (("v", "", "mix"), ("g", "g_", "mix_g")):
            put_wires(wires, f"{into}driven", pole_ids(*(mat(sources, f"{c}_driven_mlp_{x}", np.int32) for x in ("layer", "neuron", "pole"))), mat(sources, f"{c}_driven_mlp_share"))
            put_wires(wires, f"{into}heads", head_ids(mat(sources, f"{c}_driven_head_layer", np.int32), mat(sources, f"{c}_driven_head", np.int32)), mat(sources, f"{c}_driven_head_share"))
            if (got := attn_list(sources, f"{c}_driven_ov", "share")) is not None:
                put_wires(wires, f"{into}driven_attn", *got)
            wires[mix] = np.nan_to_num(np.stack([col(sources, f"{c}_{k}").astype(float) for k in ("mlp_share", "head_share", "emb_share")], 1)).astype("<f2")
        put_wires(wires, "with", pole_ids(*(mat(sources, f"with_mlp_{x}", np.int32) for x in ("layer", "neuron", "pole"))), mat(sources, "with_mlp_co"))
    if edges is not None:
        for c, into in (("v", ""), ("g", "g_")):
            put_wires(wires, f"{into}in", pole_ids(*(mat(edges, f"{c}_in_mlp_{x}", np.int32) for x in ("layer", "neuron", "pole"))), mat(edges, f"{c}_in_mlp_push"))
            if (got := attn_list(edges, f"{c}_in_ov", "push")) is not None:
                put_wires(wires, f"{into}in_attn", *got)
        put_wires(wires, "out", pole_ids(*(mat(edges, f"out_mlp_{x}", np.int32) for x in ("layer", "neuron", "pole"))), mat(edges, "out_mlp_push"))
        outs = [x for x in (attn_list(edges, "v_out_ov", "push", 0), attn_list(edges, "g_out_ov", "push", GATE)) if x is not None]
        if outs:
            put_wires(wires, "out_attn", *merge_lists(outs))
        if HAS_QUERY and (got := query_targets(edges)) is not None:
            put_wires(wires, "out_query", *got)
        if HAS_KQ:
            for s in "kq":
                if (got := kq_list(edges, s, f"out_{s}", "push")) is not None:
                    put_wires(wires, f"out_{s}", *got)
    # The QK neurons (DeltaNet) or K & Q neurons (softmax) its firings are read through.
    if HAS_QUERY and sources is not None and (got := query_list(sources, "driven_qk", "share")) is not None:
        put_wires(wires, "driven_query", *got)
    if HAS_KQ and sources is not None:
        for s in "kq":
            if (got := kq_list(sources, s, f"driven_{s}", "share")) is not None:
                put_wires(wires, f"driven_{s}", *got)
    for relation, target in (("drives", "pole"), ("drives_heads", "head"), ("drives_attn", "attn"),
                             ("drives_experts", "expert"), ("drives_query", "query"), ("drives_k", "k"), ("drives_q", "q")):
        if ("attn", target) in DRIVES:
            found, values = DRIVES["attn", target]
            start = L * 2 * ATTN_N
            own = np.concatenate([np.arange(per), ATTN_N + np.arange(per)]) + start
            wires[relation]["id"], wires[relation]["v"] = found[own], values[own].astype("<f2")

    pack, written, stream = 0, 0, open(f"{d_out}/units-{0:02d}.bin", "wb")
    rows, postings = [], Postings()
    for nrn in range(per):
        idxs = (nrn, per + nrn)
        poles = [pole_detail(i) for i in idxs]
        # Its words for search, labelled: each pole's label words, as an MLP neuron's outside the easiest. A pole's id is as
        # the explorer reads it, its layer's + poles then − poles on the widest layer's grid (ov_neurons.width).
        for side, i in enumerate(idxs) if labels is not None else ():
            weights, shown = label_weights([fires[i], attends[i], writes[i]])
            said = {stem(w) for w in label_words(writes[i] if wc[i] > fc[i] else fires[i])}
            postings.add(L * 2 * ATTN_N + side * ATTN_N + nrn, ATTN, weights, shown, said, pole_score[i])
        record = zlib.compress(json.dumps({"n": nrn, "h": int(head[nrn]), "c": int(channel[nrn]), "poles": poles},
                                          ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode("utf-8"), 9)
        if written + len(record) > PACK:
            stream.close()
            pack, written, stream = pack + 1, 0, open(f"{d_out}/units-{pack + 1:02d}.bin", "wb")
        stream.write(record)
        titles = []
        for i in idxs:
            wires[i]["pack"], wires[i]["off"], wires[i]["len"] = pack, written, len(record)
            # Its clearer label, or unlabelled its peak tokens.
            title = (((shorten(writes[i]), True, wc[i]) if wc[i] > fc[i] else (shorten(fires[i]), False, fc[i])) if fires[i] or writes[i]
                     else (", ".join(t.strip() for t, _ in parse_counts(act_rows[i]["peak_tokens"], 4)), False, 0.0))
            wires[i]["title"] = utf8_fit(title[0], 110)
            wires[i]["conf"] = int(round(title[2] * 100))
            wires[i]["flags"] = (1 if title[1] else 0) | (2 if silent[i] else 0)
            titles.append(title)
        written += len(record)
        (tp, wp, cp), (tm, wm, cm) = titles
        flags = (FLAG_DETECTOR if any(p["detector"] for p in poles) else 0) | (FLAG_PLUS_WRITES if wp else 0) | (FLAG_MINUS_WRITES if wm else 0)
        rows.append([nrn, tp, tm, round(float(max(neuron_score[nrn], 0)), 3), flags, int(round(cp * 100)), int(round(cm * 100))])
    stream.close()
    wires.tofile(f"{d_out}/graph.bin")
    json.dump({"layer": L, "neurons": rows}, open(f"{d_out}/index.json", "w"), ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    heads_n, width = ATTN_SHAPE[L]
    meta = {"layer": L, "band": band(L), "heads": heads_n, "width": width, "reads": header, "stream": stream_header,
            "stats": {"silent": round(float(silent.mean()), 4), "detector": round(float((detector & ~silent).mean()), 4),
                      "conf": round(float(best.mean()), 4)}}
    print(f"ov L{L:02d}: {per} OV neurons ({heads_n} heads × {width}), silent {meta['stats']['silent']:.2f}", flush=True)
    return {"meta": meta, "scores": neuron_score.astype(np.float32), "postings": postings.packed()}


# ---------- QK neurons, one layer per process

def query_reads(L):
    """A QK neuron side's reads (findings §34: its key or query row, the convolution's taps summed, through the S-lens
    at the mixer's input and the R-lens from the previous layer's output). The two lenses hit rows nearly independently,
    so a card shows both and both are lit: the S read first through the plan's ``ov_s_last`` (``s_last`` where it sets
    none) and at L0, the R read first after it (late, R reads the query side better). L0 has no R read."""
    s_first = L == 0 or L <= (PLAN["s_last"] if PLAN.get("ov_s_last") is None else PLAN["ov_s_last"])
    fams = ["read_S"] if L == 0 else ["read_S", "read_R"] if s_first else ["read_R", "read_S"]
    order = [c for f in fams for c in (f, f"{f}_z")]
    return read_header(order, set(fams), set(order))


def query_stream_header(L, fams):
    """A QK neuron side's stream reads (``qk_neurons/firings``, ``QUERY_STREAM``): entering its mixer, at a read's top
    writer, the whole mixer's write, the side's own write and the next word; or a K or Q neuron's (``KQ_STREAM``). The
    stream through the depth's input lens, the writes through the R-lens, and the next word primary."""
    inp = "S" if (L == 0 or L <= PLAN["s_last"]) else "R"
    trusted = {f"before_{inp}", f"src_{inp}", "attn_R", "write_R", "pred"}
    order = [c for f in fams for c in (f, f"{f}_z")]
    return [{"col": c, "trust": "primary" if c == "pred" else "trusted" if c.removesuffix("_z") in trusted else "weak"} for c in order]


def query_layer(L):
    """A DeltaNet layer's QK neurons as ``attn_layer`` writes its OV neurons, under ``qk/L<layer>/``: an
    index row each, a ``QUERY_WIRE`` record per pole and their details in units packs. A pole has two sides, its key
    (``k``: where the slot is written) and its query (``q``: where it is read), each with its reads, firings and stream;
    a read's top writer is marked ⟪ ⟫ in its contexts, with how far back it was and its exact share. Labelled
    (``qk_neurons/labels/``: ``key``, ``query`` and ``writes``, each with ``_conf``), its title is ``key → query``
    (the slot story the clean ones tell, §34) and its legibility the labeller's; unlabelled, its title is what its key
    holds (its peak tokens, or a key that holds the token a step or two back its summed drivers) → its query's peak
    tokens, and its shade how often both sides fire."""
    path = lambda t: f"{catalog}/qk_neurons/{t}/L{L:02d}.parquet"
    if not os.path.exists(path("reads")):
        return None
    header = query_reads(L)
    stream_header = {side: query_stream_header(L, QUERY_STREAM[side]) for side in "kq"}
    keyed = ["neuron", "pole", "head", "channel"]
    reads = pq.read_table(path("reads"), columns=[*keyed, "cos_key_query", *[f"{side}_{x}" for side in "kq" for x in ("lag", "tap")],
                                                   *[f"{side}_{c}_{x}" for side in "kq" for c in QUERY_READS for x in ("ids", "val")]])
    act_cols = ["act_top", "act_max", "rate", "rate_dclm", "rate_zh", "rate_code", "rate_chat", "pos_share", "peak_tokens", "next_tokens",
                "contexts", "cur_mode", "next_mode", "top_pos"]
    acts = pq.read_table(path("acts"), columns=[*keyed, *[f"{side}_{c}" for side in "kq" for c in act_cols], "k_top_beta", "q_top_query"])
    drivers = pq.read_table(path("drivers"), columns=[*keyed, *[f"{side}_{c}" for side in "kq" for c in ("drivers_ids", "drivers_val", "drivers_sum_ids")]])
    firings, edges, sources = table_or_none(path("firings")), table_or_none(path("edges")), table_or_none(path("sources"))
    labels = table_or_none(path("labels"))
    n = reads.num_rows
    per = n // 2
    neuron, pole = col(reads, "neuron").astype(int), col(reads, "pole").astype(int)
    for t in (acts, drivers, labels, firings, edges, sources):
        assert t is None or ((col(t, "neuron") == neuron).all() and (col(t, "pole") == pole).all()), f"query L{L}: tables out of order"
    head, channel = col(reads, "head").astype(int), col(reads, "channel").astype(int)

    ids, vals = {}, {}
    for side in "kq":
        for c in QUERY_READS:
            ids[side, c], vals[side, c] = mat(reads, f"{side}_{c}_ids", np.int32), mat(reads, f"{side}_{c}_val")
        for h in stream_header[side] if firings is not None else ():
            c = h["col"]
            ids[side, c], vals[side, c] = mat(firings, f"{side}_{c}_ids", np.int32), mat(firings, f"{side}_{c}_val")
    with np.errstate(all="ignore"):
        mean_top = {k: np.nan_to_num(np.nanmean(np.where(ids[k][:, :8] >= 0, v[:, :8], np.nan), axis=1)) for k, v in vals.items()}
    pct = {k: np.searchsorted(np.sort(m), m) * 100 // n for k, m in mean_top.items()}
    hubs = {k: (np.zeros(VOCAB, bool) if k[1].endswith("_z") else hubs_of(ids[k])) for k in ids}
    rows_of = {side: acts.select([f"{side}_{c}" for c in act_cols if c != "top_pos"]).to_pylist() for side in "kq"}
    top_pos = {side: mat(acts, f"{side}_top_pos", np.int32) for side in "kq"}
    gate = {side: np.nanmean(mat(acts, col_name)[:, :16], axis=1) for side, col_name in (("k", "k_top_beta"), ("q", "q_top_query"))}
    tops = {side: np.nan_to_num(col(acts, f"{side}_act_top").astype(float)) for side in "kq"}
    # A side's activation has its own scale (a query's is its read's size, a key's its write strength): a side is silent
    # under a tenth of its layer's median top firing.
    silent_side = {side: tops[side] < 0.1 * float(np.median(tops[side][tops[side] > 0])) if (tops[side] > 0).any() else np.ones(n, bool) for side in "kq"}
    silent = silent_side["k"] & silent_side["q"]
    lag, tap = {side: col(reads, f"{side}_lag").astype(int) for side in "kq"}, {side: col(reads, f"{side}_tap").astype(float) for side in "kq"}
    cos_kq = col(reads, "cos_key_query").astype(float)
    drv = {side: (mat(drivers, f"{side}_drivers_ids", np.int32), mat(drivers, f"{side}_drivers_val"), mat(drivers, f"{side}_drivers_sum_ids", np.int32)) for side in "kq"}
    rate = {side: np.nan_to_num(col(acts, f"{side}_rate").astype(float)) for side in "kq"}
    if labels is not None:
        lab = {k: [x or "" for x in labels.column(k).to_pylist()] for k in ("key", "query", "writes")}
        conf = {k: np.nan_to_num(col(labels, f"{k}_conf").astype(float)) for k in ("key", "query", "writes")}
        labelled = any(any(v) for v in lab.values())
    else:
        lab = {k: [""] * n for k in ("key", "query", "writes")}
        conf = {k: np.zeros(n) for k in ("key", "query", "writes")}
        labelled = False
    if labelled:
        # As a head's: its surest label, then all three.
        best = np.maximum.reduce([conf[k] for k in conf])
        pole_score = np.where(silent, -1.0, best + sum(conf.values()) / 9)
    else:
        # Unlabelled: how often both its sides fire (a layer uses few of its slots, §34), on a log scale from its
        # layer's median to its top.
        both = np.log10(np.sqrt(rate["k"] * rate["q"]) + 1e-7)
        lo, hi = np.percentile(both, 50), both.max()
        pole_score = np.where(silent, -1.0, np.clip((both - lo) / max(hi - lo, 1e-6), 0, 1))
    neuron_score = np.maximum(pole_score[:per], pole_score[per:]) + 0.25 * np.minimum(pole_score[:per], pole_score[per:])
    looked = sources is not None and "q_src_contexts" in sources.column_names
    if looked:
        src_contexts, src_tokens = sources.column("q_src_contexts").to_pylist(), sources.column("q_src_tokens").to_pylist()
        src_pos, src_share = mat(sources, "q_src_pos", np.int32), mat(sources, "q_src_share")

    def side_detail(i, side):
        a = rows_of[side][i]
        x = lambda c: a[f"{side}_{c}"]
        peaks = parse_counts(x("peak_tokens"), 6)
        d_ids, d_val, d_sum = drv[side]
        meas = {STEM[t] for t in d_ids[i][:20] if t >= 0 and not JUNK[t]} | {stem(t) for t, _ in peaks}
        meas.discard("")
        rd, fam_keys = [], collections.defaultdict(set)
        for h in header:
            c, fam = h["col"], h["col"].removesuffix("_z")
            toks = merged([int(t) for t in ids[side, c][i] if t >= 0 and not hubs[side, c][t]], limit=LIMIT[h["trust"]])
            if h["trust"] != "weak":
                fam_keys[fam] |= {k for _, _, k in toks[:24] if k and not k.startswith("\u0001")}
            rd.append((int(pct[side, c][i]), toks))
        fams = list(fam_keys.values())
        shared = set().union(*[u & v for j, u in enumerate(fams) for v in fams[j + 1:]]) if len(fams) > 1 else set()
        every = set().union(*fams) if fams else set()
        contexts = contexts_of(src_contexts[i] if side == "q" and looked else x("contexts"))
        if side == "k" and lag[side][i] > 0:
            contexts = [[mark_held(c[0], int(lag[side][i])), *c[1:]] for c in contexts]
        out = {"reads": [[v, encoded(toks, shared, meas)] for v, toks in rd], "shared": sorted(shared)[:12],
               "lag": int(lag[side][i]), "tap": num(tap[side][i]),
               "act": {"top": num(x("act_top")), "max": num(x("act_max")), "rate": num(x("rate")),
                       "slices": [num(x(k)) for k in ("rate_dclm", "rate_zh", "rate_code", "rate_chat")], "pos": num(x("pos_share"))},
               "gate": num(gate[side][i]),
               "peaks": peaks, "next": parse_counts(x("next_tokens"), 6), "contexts": contexts,
               "drivers": drivers_of(d_ids[i], d_val[i]), "silent": bool(silent_side[side][i]),
               "detector": "token" if (x("cur_mode") or 0) >= 1 / 3 else "next" if (x("next_mode") or 0) >= 1 / 3 else None}
        if side == "k" and lag[side][i] > 0:  # a key holding the token a step or two back: what its summed drivers name
            out["holds"] = encoded(merged([int(t) for t in d_sum[i] if t >= 0 and not JUNK[t]], limit=8))
        if side == "q" and looked:
            # Each shown read's top writer: how far back it was, and its exact share of the read (signed).
            out["src"] = [[int(top_pos["q"][i][j] - src_pos[i][j]), num(src_share[i][j])] if src_pos[i][j] >= 0 else None for j in range(len(contexts))]
            out["sources"] = parse_counts(src_tokens[i], 6)
        if firings is not None:
            out["stream"] = [[int(pct[side, h["col"]][i]), encoded(merged([int(t) for t in ids[side, h["col"]][i] if t >= 0 and not hubs[side, h["col"]][t]],
                                                                           limit=LIMIT[h["trust"]]), every, meas)] for h in stream_header[side]]
        return out

    def title(i):
        """Labelled: key → query, with the surer of the two; unlabelled: what its key holds → where its query reads."""
        if labelled and (lab["key"][i] or lab["query"][i]):
            return f"{shorten(lab['key'][i], 52)} → {shorten(lab['query'][i], 52)}", False, float(min(conf["key"][i], conf["query"][i]))
        held = [TOKS[t].strip() for t in (drv["k"][2][i] if lag["k"][i] > 0 else []) if t >= 0 and not JUNK[t]]
        held = list(dict.fromkeys(held))[:3] or [t.strip() for t, _ in parse_counts(rows_of["k"][i]["k_peak_tokens"], 3)]
        reads_at = [t.strip() for t, _ in parse_counts(rows_of["q"][i]["q_peak_tokens"], 3)]
        return f"{', '.join(held)} → {', '.join(reads_at)}", False, 0.0

    d_out = f"{out}/qk/L{L:02d}"
    os.makedirs(d_out, exist_ok=True)
    wires = blank_wires(n, QUERY_WIRE, QUERY_RELATIONS)
    if sources is not None:
        for c, into, mix in (("k", "", "mix"), ("q", "q_", "mix_q")):
            put_wires(wires, f"{into}driven", pole_ids(*(mat(sources, f"{c}_driven_mlp_{x}", np.int32) for x in ("layer", "neuron", "pole"))), mat(sources, f"{c}_driven_mlp_share"))
            put_wires(wires, f"{into}heads", head_ids(mat(sources, f"{c}_driven_head_layer", np.int32), mat(sources, f"{c}_driven_head", np.int32)), mat(sources, f"{c}_driven_head_share"))
            if (got := attn_list(sources, f"{c}_driven_ov", "share")) is not None:
                put_wires(wires, f"{into}driven_attn", *got)
            wires[mix] = np.nan_to_num(np.stack([col(sources, f"{c}_{k}").astype(float) for k in ("mlp_share", "head_share", "emb_share")], 1)).astype("<f2")
            put_wires(wires, f"{c}_with" if c == "q" else "with", pole_ids(*(mat(sources, f"{c}_with_mlp_{x}", np.int32) for x in ("layer", "neuron", "pole"))), mat(sources, f"{c}_with_mlp_co"))
        if (got := attn_list(sources, "q_feeds_ov", "share", 0)) is not None:
            put_wires(wires, "drives_attn", *got)
    if edges is not None:
        for c, into in (("k", ""), ("q", "q_")):
            put_wires(wires, f"{into}in", pole_ids(*(mat(edges, f"{c}_in_mlp_{x}", np.int32) for x in ("layer", "neuron", "pole"))), mat(edges, f"{c}_in_mlp_push"))
            if (got := attn_list(edges, f"{c}_in_ov", "push")) is not None:
                put_wires(wires, f"{into}in_attn", *got)

    pack, written, stream = 0, 0, open(f"{d_out}/units-{0:02d}.bin", "wb")
    rows, postings = [], Postings()
    for nrn in range(per):
        idxs = (nrn, per + nrn)
        poles = []
        for i in idxs:
            poles.append({"pole": int(pole[i]), "k": side_detail(i, "k"), "q": side_detail(i, "q"), "cos": num(cos_kq[i]),
                          "label": {"key": lab["key"][i], "kc": round(float(conf["key"][i]), 2), "query": lab["query"][i],
                                    "qc": round(float(conf["query"][i]), 2), "writes": lab["writes"][i], "wc": round(float(conf["writes"][i]), 2)},
                          "silent": bool(silent[i]), "score": round(float(max(pole_score[i], 0)), 3)})
        # Its words for search, labelled: each pole's label words. A pole's id is its layer's + poles then − poles on the
        # widest DeltaNet layer's grid (qk_neurons.width).
        for side_i, i in enumerate(idxs) if labelled else ():
            weights, shown = label_weights([lab["key"][i], lab["query"][i], lab["writes"][i]])
            said = {stem(w) for w in label_words(lab["key"][i] + " " + lab["query"][i])}
            postings.add(L * 2 * QUERY_N + side_i * QUERY_N + nrn, QUERY_KIND, weights, shown, said, pole_score[i])
        record = zlib.compress(json.dumps({"n": nrn, "h": int(head[nrn]), "c": int(channel[nrn]), "poles": poles},
                                          ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode("utf-8"), 9)
        if written + len(record) > PACK:
            stream.close()
            pack, written, stream = pack + 1, 0, open(f"{d_out}/units-{pack + 1:02d}.bin", "wb")
        stream.write(record)
        titles = []
        for i in idxs:
            wires[i]["pack"], wires[i]["off"], wires[i]["len"] = pack, written, len(record)
            t = title(i)
            wires[i]["title"] = utf8_fit(t[0], 110)
            wires[i]["conf"] = int(round(t[2] * 100))
            wires[i]["flags"] = 2 if silent[i] else 0
            titles.append(t)
        written += len(record)
        (tp, _, cp), (tm, _, cm) = titles
        flags = FLAG_DETECTOR if any(p[s]["detector"] for p in poles for s in "kq") else 0
        rows.append([nrn, tp, tm, round(float(max(neuron_score[nrn], 0)), 3), flags, int(round(cp * 100)), int(round(cm * 100))])
    stream.close()
    wires.tofile(f"{d_out}/graph.bin")
    json.dump({"layer": L, "neurons": rows}, open(f"{d_out}/index.json", "w"), ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    heads_n, width = QUERY_SHAPE[L]
    meta = {"layer": L, "band": band(L), "heads": heads_n, "width": width, "reads": header, "stream": stream_header if firings is not None else None,
            "stats": {"silent": round(float(silent.mean()), 4), "conf": round(float(np.maximum.reduce([conf[k] for k in conf]).mean()), 4)}}
    print(f"qk L{L:02d}: {per} QK neurons ({heads_n} key heads × {width}), silent {meta['stats']['silent']:.2f}", flush=True)
    return {"meta": meta, "scores": neuron_score.astype(np.float32), "postings": postings.packed(), "labelled": labelled}


# ---------- K and Q neurons, one layer and kind per process

def kq_layer(kind, L):
    """A softmax layer's K neurons (``kind`` "k": its key-value heads' key channels) or Q neurons ("q": its query heads'
    query channels) in their fitted basis (findings §35), as ``query_layer`` writes a QK neuron's side, under
    ``k/L<layer>/`` or ``q/L<layer>/``: an index row each, a ``KN_WIRE`` or ``QN_WIRE`` record per pole and their details
    in units packs. A pole's row is read as a QK neuron side's (``query_reads``); its partners are the other kind's poles
    that raise the logit with it through ``M`` (``pairs_*``, by |M|); each top firing's match is the other side of its
    strongest pairing there (a Q neuron's earlier key, a K neuron's later query: ``match_*``), marked ⟪ ⟫ in its
    contexts, with how far away it was, its share of the query's work, and the partner carrying most of it. Unlabelled:
    its title reads query → key (a Q neuron's peak tokens → its matches', a K neuron's matches' → its peak tokens), and
    its score is 0, or −1 silent (a shade is the labeller's confidence alone); its fit's stability is in its record."""
    other = "q" if kind == "k" else "k"
    path = lambda t, k=kind: f"{catalog}/{k}_neurons/{t}/L{L:02d}.parquet"
    if not os.path.exists(path("reads")):
        return None
    header = query_reads(L)
    stream_header = query_stream_header(L, KQ_STREAM)
    keyed = ["neuron", "pole", "head", "channel"]
    pair_cols = [f"pairs_{other}_{x}" for x in ("layer", "neuron", "pole", "val")]
    reads = pq.read_table(path("reads"), columns=[*keyed, "live", "stability", "kurtosis", *(["beta"] if kind == "k" else []), *pair_cols,
                                                   *[f"{c}_{x}" for c in QUERY_READS for x in ("ids", "val")]])
    act_cols = ["act_top", "act_max", "rate", "rate_dclm", "rate_zh", "rate_code", "rate_chat", "pos_share", "peak_tokens", "next_tokens", "contexts"]
    acts = pq.read_table(path("acts"), columns=[*keyed, *act_cols, "cur_mode", "next_mode", "top_pos"])
    drivers = table_or_none(path("drivers"), [*keyed, "drivers_ids", "drivers_val"])
    firings, edges, sources = table_or_none(path("firings")), table_or_none(path("edges")), table_or_none(path("sources"))
    n = reads.num_rows
    per = n // 2
    neuron, pole = col(reads, "neuron").astype(int), col(reads, "pole").astype(int)
    for t in (acts, drivers, firings, edges, sources):
        assert t is None or ((col(t, "neuron") == neuron).all() and (col(t, "pole") == pole).all()), f"{kind} L{L}: tables out of order"
    assert (neuron[:per] == np.arange(per)).all() and (pole[:per] == 1).all(), f"{kind} L{L}: + poles first, by neuron"
    head, channel = col(reads, "head").astype(int), col(reads, "channel").astype(int)
    live = col(reads, "live").astype(bool)
    stability, kurtosis = col(reads, "stability").astype(float), col(reads, "kurtosis").astype(float)
    beta = col(reads, "beta").astype(float) if kind == "k" else None
    rep = KQ_SHAPE["q"][L][0] // KQ_SHAPE["k"][L][0] if L in KQ_SHAPE["q"] and L in KQ_SHAPE["k"] else 1  # query heads a key-value head
    d_ids, d_val = (mat(drivers, "drivers_ids", np.int32), mat(drivers, "drivers_val")) if drivers is not None else (None, None)

    ids, vals = {}, {}
    for c in QUERY_READS:
        ids[c], vals[c] = mat(reads, f"{c}_ids", np.int32), mat(reads, f"{c}_val")
    for h in stream_header if firings is not None else ():
        c = h["col"]
        ids[c], vals[c] = mat(firings, f"{c}_ids", np.int32), mat(firings, f"{c}_val")
    with np.errstate(all="ignore"):
        mean_top = {c: np.nan_to_num(np.nanmean(np.where(ids[c][:, :8] >= 0, v[:, :8], np.nan), axis=1)) for c, v in vals.items()}
    pct = {c: np.searchsorted(np.sort(m), m) * 100 // n for c, m in mean_top.items()}
    hubs = {c: (np.zeros(VOCAB, bool) if c.endswith("_z") else hubs_of(ids[c])) for c in ids}
    act_rows = acts.select(act_cols).to_pylist()
    top_pos = mat(acts, "top_pos", np.int32)
    tops = np.nan_to_num(col(acts, "act_top").astype(float))
    # Silent as a QK neuron side is (under a tenth of its layer's median top firing), or in its head's null space.
    silent = ~live | (tops < 0.1 * float(np.median(tops[tops > 0])) if (tops > 0).any() else np.ones(n, bool))
    cur_mode = np.nan_to_num(col(acts, "cur_mode").astype(float))
    next_mode = np.nan_to_num(col(acts, "next_mode").astype(float))
    pole_score = np.where(silent, -1.0, 0.0)
    neuron_score = np.maximum(pole_score[:per], pole_score[per:])

    # Its partners through M: the other kind's poles, each on the sign of pole · M (a − pole's list is its + pole's, the
    # partners' poles flipped).
    p_layer, p_neuron, p_pole = (mat(reads, f"pairs_{other}_{x}", np.int32) for x in ("layer", "neuron", "pole"))
    p_val = mat(reads, f"pairs_{other}_val")
    pair_ids = kq_ids(other, p_layer, p_neuron, p_pole)

    # Each top firing's match (``sources``): where, its share of the query's work, its partner pole (and a K neuron's
    # query head). Grouped by (partner neuron, partner pole) so both graph links and ``via`` carry the active pole.
    if sources is not None:
        m_pos, m_share = mat(sources, "match_pos", np.int32), mat(sources, "match_share")
        m_partner = mat(sources, "match_partner_neuron", np.int32)
        m_partner_pole = mat(sources, "match_partner_pole", np.int32)
        m_head = mat(sources, "match_head", np.int32) if kind == "k" else None
        m_contexts, m_tokens = sources.column("match_contexts").to_pylist(), sources.column("match_tokens").to_pylist()
        self_share = col(sources, "self_share").astype(float)
    matched_ids, matched_vals = np.full((n, K), NONE, "<u4"), np.zeros((n, K), np.float32)
    via = [[] for _ in range(n)]
    for i in range(n) if sources is not None else ():
        ok = (m_pos[i] >= 0) & (m_partner[i] >= 0) & (m_partner_pole[i] != 0)
        total = int((m_pos[i] >= 0).sum())
        if not ok.any():
            continue
        keys = m_partner[i][ok].astype(np.int64) * 2 + (m_partner_pole[i][ok] < 0)
        uniq, counts = np.unique(keys, return_counts=True)
        order = np.argsort(-counts, kind="stable")[:K]
        uniq, counts = uniq[order], counts[order]
        partners = (uniq // 2).astype(np.int32)
        poles = np.where(uniq % 2 == 0, 1, -1).astype(np.int32)
        matched_ids[i, :len(partners)] = kq_ids(other, np.full(len(partners), L), partners, poles)
        matched_vals[i, :len(partners)] = counts / total
        via[i] = [[int(x), int(s), round(float(c) / total, 3)] for x, s, c in zip(partners[:8], poles[:8], counts[:8])]

    def title(i):
        """Query → key: a Q neuron's peak tokens → its matches', a K neuron's matches' → its peak tokens (three each)."""
        top3 = lambda s: ", ".join(dict.fromkeys(x for x in (t.strip() for t, _ in parse_counts(s, 3)) if x))
        own, match = top3(act_rows[i]["peak_tokens"]), top3(m_tokens[i] if sources is not None else "")
        q_side, k_side = (own, match) if kind == "q" else (match, own)
        return f"{q_side} → {k_side}" if q_side and k_side else q_side or k_side

    def pole_detail(i):
        a = act_rows[i]
        peaks = parse_counts(a["peak_tokens"], 6)
        meas = {stem(t) for t, _ in peaks}
        if d_ids is not None:
            meas |= {STEM[t] for t in d_ids[i][:20] if t >= 0 and not JUNK[t]}
        meas.discard("")
        rd, fam_keys = [], collections.defaultdict(set)
        for h in header:
            c, fam = h["col"], h["col"].removesuffix("_z")
            toks = merged([int(t) for t in ids[c][i] if t >= 0 and not hubs[c][t]], limit=LIMIT[h["trust"]])
            if h["trust"] != "weak":
                fam_keys[fam] |= {k for _, _, k in toks[:24] if k and not k.startswith("\u0001")}
            rd.append((int(pct[c][i]), toks))
        fams = list(fam_keys.values())
        shared = set().union(*[u & v for j, u in enumerate(fams) for v in fams[j + 1:]]) if len(fams) > 1 else set()
        every = set().union(*fams) if fams else set()
        contexts = contexts_of(m_contexts[i] if sources is not None else "") or contexts_of(a["contexts"])
        p = {"pole": int(pole[i]), "reads": [[v, encoded(toks, shared, meas)] for v, toks in rd], "shared": sorted(shared)[:12],
             "act": {"top": num(a["act_top"]), "max": num(a["act_max"]), "rate": num(a["rate"]),
                     "slices": [num(a[k]) for k in ("rate_dclm", "rate_zh", "rate_code", "rate_chat")], "pos": num(a["pos_share"])},
             "peaks": peaks, "next": parse_counts(a["next_tokens"], 6), "contexts": contexts,
             "partners": [[int(x), int(s), num(v)] for x, s, v in zip(p_neuron[i][:K], p_pole[i][:K], p_val[i][:K]) if x >= 0],
             "match": [], "matchTokens": [], "self": None, "via": [],
             "silent": bool(silent[i]), "score": float(pole_score[i]),
             "detector": "token" if cur_mode[i] >= 1 / 3 else "next" if next_mode[i] >= 1 / 3 else None}
        if d_ids is not None:
            p["drivers"] = drivers_of(d_ids[i], d_val[i])
        if sources is not None:
            # Each shown firing's match: how far away (a Q neuron's key back, a K neuron's query ahead) and its share of the
            # query's work; a K neuron's adds the query head that drew on it.
            far = lambda j: int(top_pos[i][j] - m_pos[i][j]) if kind == "q" else int(m_pos[i][j] - top_pos[i][j])
            p["match"] = [([far(j), num(m_share[i][j])] + ([int(m_head[i][j])] if kind == "k" else [])) if m_pos[i][j] >= 0 else None
                          for j in range(min(len(contexts), m_pos.shape[1]))]
            p["matchTokens"] = parse_counts(m_tokens[i], 6)
            p["self"] = num(self_share[i])
            p["via"] = via[i]
        if firings is not None:
            p["stream"] = [[int(pct[h["col"]][i]), encoded(merged([int(t) for t in ids[h["col"]][i] if t >= 0 and not hubs[h["col"]][t]],
                                                                 limit=LIMIT[h["trust"]]), every, meas)] for h in stream_header]
        return p

    d_out = f"{out}/{kind}/L{L:02d}"
    os.makedirs(d_out, exist_ok=True)
    wires = blank_wires(n, KN_WIRE if kind == "k" else QN_WIRE, KQ_RELATIONS)
    if sources is not None and "driven_mlp_layer" in sources.column_names:
        put_wires(wires, "driven", pole_ids(*(mat(sources, f"driven_mlp_{x}", np.int32) for x in ("layer", "neuron", "pole"))), mat(sources, "driven_mlp_share"))
        put_wires(wires, "heads", head_ids(mat(sources, "driven_head_layer", np.int32), mat(sources, "driven_head", np.int32)), mat(sources, "driven_head_share"))
        if HAS_ATTN and (got := attn_list(sources, "driven_ov", "share")) is not None:
            put_wires(wires, "driven_attn", *got)
        if HAS_ATTN and (got := attn_list(sources, "feeds_ov", "share", 0)) is not None:
            put_wires(wires, "drives_attn", *got)
        put_wires(wires, "with", pole_ids(*(mat(sources, f"with_mlp_{x}", np.int32) for x in ("layer", "neuron", "pole"))), mat(sources, "with_mlp_co"))
        wires["mix"] = np.nan_to_num(np.stack([col(sources, k).astype(float) for k in ("mlp_share", "head_share", "emb_share")], 1)).astype("<f2")
    if edges is not None:
        put_wires(wires, "in", pole_ids(*(mat(edges, f"in_mlp_{x}", np.int32) for x in ("layer", "neuron", "pole"))), mat(edges, "in_mlp_push"))
        if HAS_ATTN and (got := attn_list(edges, "in_ov", "push")) is not None:
            put_wires(wires, "in_attn", *got)
    put_wires(wires, "pairs", pair_ids, p_val)
    put_wires(wires, "matched", matched_ids, matched_vals)

    pack, written, stream = 0, 0, open(f"{d_out}/units-{0:02d}.bin", "wb")
    rows = []
    for nrn in range(per):
        idxs = (nrn, per + nrn)
        unit = {"n": nrn, "h": int(head[nrn]), "c": int(channel[nrn]), **({"g": int(head[nrn]) // rep} if kind == "q" else {}),
                "live": bool(live[nrn]), "stability": num(stability[nrn]), "kurtosis": num(kurtosis[nrn]),
                **({"beta": num(beta[nrn])} if kind == "k" else {}), "poles": [pole_detail(i) for i in idxs]}
        record = zlib.compress(json.dumps(unit, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode("utf-8"), 9)
        if written + len(record) > PACK:
            stream.close()
            pack, written, stream = pack + 1, 0, open(f"{d_out}/units-{pack + 1:02d}.bin", "wb")
        stream.write(record)
        titles = []
        for i in idxs:
            wires[i]["pack"], wires[i]["off"], wires[i]["len"] = pack, written, len(record)
            titles.append(title(i))
            wires[i]["title"] = utf8_fit(titles[-1], 110)
            wires[i]["conf"] = 0
            wires[i]["flags"] = 2 if silent[i] else 0
        written += len(record)
        flags = FLAG_DETECTOR if any(p["detector"] for p in unit["poles"]) else 0
        rows.append([nrn, titles[0], titles[1], float(neuron_score[nrn]), flags, 0, 0])
    stream.close()
    wires.tofile(f"{d_out}/graph.bin")
    json.dump({"layer": L, "neurons": rows}, open(f"{d_out}/index.json", "w"), ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    heads_n, width = KQ_SHAPE[kind][L]
    meta = {"layer": L, "band": band(L), "heads": heads_n, "width": width, "reads": header, "stream": stream_header if firings is not None else None,
            "stats": {"silent": round(float(silent.mean()), 4), "live": round(float(live.mean()), 4), "conf": 0.0}}
    print(f"{kind} L{L:02d}: {per} {kind.upper()} neurons ({heads_n} heads × {width}), silent {meta['stats']['silent']:.2f}", flush=True)
    return {"meta": meta, "scores": neuron_score.astype(np.float32)}


# ---------- tokens: each kept token's two rows read end to end (findings §28)

def tokens():
    """``tokens/index.json``: the kept tokens by how often they're seen, with their counts; ``tokens/b<block>.json``:
    ``TOKEN_BLOCK`` token ids to a file, each kept one as [id, count, write_R, write_R_z, read_S, read_S_z]."""
    t = pq.read_table(f"{catalog}/tokens/reads.parquet", columns=["token", "count", *[f"{c}_ids" for c in TOKEN_READS]])
    ids = {c: mat(t, f"{c}_ids", np.int32) for c in TOKEN_READS}
    hubs = {c: (np.zeros(VOCAB, bool) if c.endswith("_z") else hubs_of(ids[c])) for c in TOKEN_READS}
    token, count = col(t, "token").astype(int), col(t, "count").astype(int)
    limit = {"write_R": 24, "write_R_z": 12, "read_S": 24, "read_S_z": 12}
    os.makedirs(f"{out}/tokens", exist_ok=True)
    blocks = collections.defaultdict(list)
    for i in range(len(token)):
        lists = {c: merged([int(x) for x in ids[c][i] if x >= 0 and not hubs[c][x]], limit=limit[c]) for c in TOKEN_READS}
        fams = [{k for _, _, k in lists[c][:24] if k and not k.startswith("\u0001")} for c in ("write_R", "read_S")]
        shared = fams[0] & fams[1]
        blocks[int(token[i]) // TOKEN_BLOCK].append([int(token[i]), int(count[i]), *[encoded(lists[c], shared) for c in TOKEN_READS]])
    for b, entries in blocks.items():
        json.dump({"first": b * TOKEN_BLOCK, "tokens": entries}, open(f"{out}/tokens/b{b:03d}.json", "w"), ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    order = np.lexsort((token, -count))
    json.dump({"ids": token[order].tolist(), "counts": count[order].tolist(), "block": TOKEN_BLOCK, "reads": TOKEN_READS},
              open(f"{out}/tokens/index.json", "w"), separators=(",", ":"), allow_nan=False)
    print(f"tokens: {len(token)} kept, {len(blocks)} blocks", flush=True)
    return len(token)


# ---------- heads

def head_memory():
    """Per DeltaNet head, the QK neurons its reads of its memory go through most: its OV neurons' firings split
    exactly over its key head's channels (``ov_neurons/sources``' ``driven_qk``), each QK neuron pole's share
    averaged over the head's + poles, the K largest by size: {(layer, head): [[neuron, pole, share], ...]}."""
    out = {}
    for L in sorted(set(QUERY_SHAPE) & set(ATTN_SHAPE)):
        t = table_or_none(f"{catalog}/ov_neurons/sources/L{L:02d}.parquet", ["pole", "head", "driven_qk_layer", "driven_qk_neuron", "driven_qk_pole", "driven_qk_share"])
        if t is None or "driven_qk_layer" not in t.column_names:
            continue
        plus = col(t, "pole") > 0
        head = col(t, "head").astype(int)[plus]
        ql, qn, qp = (mat(t, f"driven_qk_{x}", np.int32)[plus] for x in ("layer", "neuron", "pole"))
        share = np.nan_to_num(mat(t, "driven_qk_share")[plus])
        for h in np.unique(head):
            rows = head == h
            used = ql[rows] >= 0
            key = qn[rows][used].astype(np.int64) * 2 + (qp[rows][used] < 0)
            total = np.bincount(key, weights=share[rows][used], minlength=2 * QUERY_N) / max(int(rows.sum()), 1)
            top = np.argsort(-np.abs(total))[:K]
            out[L, int(h)] = [[int(k // 2), -1 if k % 2 else 1, num(total[k])] for k in top if total[k] != 0]
    return out


def heads():
    names = ["acts", "drivers", "reads"] + (["labels"] if LABELLED else [])
    t = {name: pq.read_table(f"{catalog}/heads/{name}.parquet") for name in names}
    media_t = {m: x for m in P["media"] if (x := table_or_none(f"{catalog}/heads/{m}.parquet")) is not None}
    sources = table_or_none(f"{catalog}/heads/sources.parquet")
    edges = table_or_none(f"{catalog}/heads/edges.parquet")
    firings = table_or_none(f"{catalog}/heads/firings.parquet")
    layer, head = col(t["reads"], "layer").astype(int), col(t["reads"], "head").astype(int)
    for x in [*t.values(), *media_t.values(), *([sources] if sources is not None else []), *([edges] if edges is not None else []),
              *([firings] if firings is not None else [])]:
        assert (col(x, "layer") == layer).all() and (col(x, "head") == head).all(), "head tables out of order"
    n = len(layer)
    delta_cols = [c for c in DELTA_READS if f"{c}_ids" in t["reads"].column_names]
    gate_cols = [c for c in HEAD_GATE_READS if f"{c}_ids" in t["reads"].column_names]
    all_cols = HEAD_READS + delta_cols + gate_cols
    ids = {c: mat(t["reads"], f"{c}_ids", np.int32) for c in all_cols}
    vals = {c: mat(t["reads"], f"{c}_val") for c in all_cols}
    pct, hubs = {}, {}
    for c in all_cols:
        with np.errstate(all="ignore"):
            m = np.nanmean(vals[c][:, :8], axis=1)
        valid = ~np.isnan(m)
        p = np.zeros(n, np.int64)
        if valid.any():
            s = np.sort(m[valid])
            p[valid] = np.searchsorted(s, m[valid]) * 100 // len(s)
        pct[c] = p
        has_row = ids[c][:, 0] >= 0
        hubs[c] = np.zeros(VOCAB, bool) if (c.endswith("_z") or not has_row.any()) else hubs_of(ids[c][has_row])
    layer_headers = {}
    stream_headers = {}
    for L in range(LAYERS):
        mask = layer == L
        has_ds = "beta_S" in delta_cols and bool((ids["beta_S"][mask, 0] >= 0).any())
        has_dr = "beta_R" in delta_cols and bool((ids["beta_R"][mask, 0] >= 0).any())
        has_gate = "gate_S" in gate_cols and bool((ids["gate_S"][mask, 0] >= 0).any())
        layer_headers[L] = head_header(L, has_ds, has_dr, has_gate)
        if firings is not None:
            stream_headers[L] = head_stream_header(L)
    f_ids, f_pct, f_hubs, n_firings = {}, {}, {}, None
    if firings is not None:
        n_firings = col(firings, "n_firings").astype(int)
        for c in HEAD_STREAM_READS:
            f_ids[c] = mat(firings, f"{c}_ids", np.int32)
            v = mat(firings, f"{c}_val")
            with np.errstate(all="ignore"):
                m = np.nanmean(v[:, :8], axis=1)
            valid = ~np.isnan(m)
            p = np.zeros(n, np.int64)
            if valid.any():
                s = np.sort(m[valid])
                p[valid] = np.searchsorted(s, m[valid]) * 100 // len(s)
            f_pct[c] = p
            has_row = f_ids[c][:, 0] >= 0
            f_hubs[c] = np.zeros(VOCAB, bool) if (c.endswith("_z") or not has_row.any()) else hubs_of(f_ids[c][has_row])
    a, r = (t[k].to_pylist() for k in ("acts", "reads"))
    lab = t["labels"].to_pylist() if LABELLED else [None] * n
    med = {m: x.to_pylist() for m, x in media_t.items()}
    # What its firings write in context: 2.x catalogs' acts carry it; 3.0's leave it to heads/firings (attn_R).
    out_rz = mat(t["acts"], "out_R_z_ids", np.int32) if "out_R_z_ids" in t["acts"].column_names else np.full((n, 0), -1, np.int32)
    drv = {k: (mat(t["drivers"], f"{k}_ids", np.int32), mat(t["drivers"], f"{k}_val")) for k in ("drivers", "keys")}
    r3 = lambda v: None if v is None or v != v else round(float(v), 3)

    def head_media(i):
        """In image and audio contexts (checks/head_media.py): reading the media against an even spread,
        attention within it and to grid neighbours, the content-carrier z, and the label-writer score."""
        return {m: {"read": num(rows[i]["read_ratio"]), "within": num(rows[i]["within"]), "nbr": num(rows[i]["nbr"]),
                    "content": num(rows[i]["content_z"]), "write": num(rows[i]["write_mid"]), "writeQ": num(rows[i]["write_mid_q"])}
                for m, rows in med.items()} or None

    memory = head_memory() if HAS_QUERY and HAS_ATTN else {}
    rows, details, postings = [], collections.defaultdict(list), Postings()
    for i in range(n):
        L, h = int(layer[i]), int(head[i])
        A, R, B = a[i], r[i], lab[i]
        header = layer_headers[L]
        rd = []
        for hd in header:
            c = hd["col"]
            toks = merged([int(x) for x in ids[c][i] if x >= 0 and not hubs[c][x]], limit=LIMIT[hd["trust"]])
            rd.append([int(pct[c][i]), encoded(toks)])
        hm = head_media(i)
        img = (hm or {}).get("image") or {}
        roles = ((ROLE_INDUCTION if A["induction"] > 0.3 else 0) | (ROLE_DUPLICATE if A["duplicate"] > 0.3 else 0)
                 | (ROLE_PREVIOUS if A["prev"] > 0.5 else 0) | (ROLE_SELF if A["self"] > 0.5 else 0)
                 | (ROLE_SINK if A["sink"] > 0.9 else 0)
                 | (ROLE_CARRIES if (img.get("content") or 0) > 3 else 0)
                 | (ROLE_NAMES if img.get("writeQ") is not None and img["writeQ"] <= Q else 0))
        got = B or {}
        B = {k: got.get(k) or "" for k in ("fires", "attends", "writes")}
        conf = [sure(got.get(f"{k}_conf")) for k in ("fires", "attends", "writes")]
        modes = [float(A["cur_mode"] or 0), float(A["src_mode"] or 0)]
        score = max(conf) + sum(conf) / 9  # how sure the labeller was: its surest label, then all three
        pattern = [round(A[k], 3) for k in ("sink", "prev", "self", "induction", "duplicate")]
        peaks = parse_counts(A["peak_tokens"], 6)
        detail = {
            "h": h, "kv": int(A["kv_head"]),
            "label": {"fires": B["fires"], "fc": round(conf[0], 2), "attends": B["attends"], "ac": round(conf[1], 2),
                      "writes": B["writes"], "wc": round(conf[2], 2)},
            "pattern": pattern, "roles": roles,
            "act": {"top": round(A["out_top"], 2), "max": round(A["out_max"], 2), "rate": float(f"{A['rate']:.3g}"),
                    "slices": [float(f"{A[k]:.3g}") for k in ("rate_dclm", "rate_zh", "rate_code", "rate_chat")]},
            "copy": {"ovR": r3(R["ov_R_copy"]), "ovS": r3(R["ov_S_copy"]), "selfS": r3(R["qk_self_S"]), "selfR": r3(R["qk_self_R"]),
                     "qkOv": r3(R["qk_ov_rho"]), "qkCtx": r3(R["qk_ctx_rho"])},
            "reads": rd,
            "outRz": encoded(merged([int(x) for x in out_rz[i]], limit=16)),
            "drivers": drivers_of(drv["drivers"][0][i], drv["drivers"][1][i]),
            "keys": drivers_of(drv["keys"][0][i], drv["keys"][1][i]),
            "peaks": peaks, "sources": parse_counts(A["src_tokens"], 6), "contexts": contexts_of(A["contexts"]),
            "modes": [round(m, 3) for m in modes], "score": round(score, 3)}
        if hm:
            detail["media"] = hm
        if (L, h) in memory:
            detail["memory"] = memory[L, h]
        if firings is not None:
            srd = []
            for hd in stream_headers[L]:
                c = hd["col"]
                toks = merged([int(x) for x in f_ids[c][i] if x >= 0 and not f_hubs[c][x]], limit=LIMIT[hd["trust"]])
                srd.append([int(f_pct[c][i]), encoded(toks)])
            detail["stream"] = srd
            detail["firings"] = int(n_firings[i])
        details[L].append(detail)
        rows.append([L, h, int(A["kv_head"]), shorten(B["fires"], 72), shorten(B["attends"], 72), shorten(B["writes"], 72),
                     *[int(round(c * 100)) for c in conf], roles, round(score, 3), pattern])
        weights, shown = search_weights(header, rd, peaks, [B["fires"], B["attends"], B["writes"]])
        postings.add(L * HEADS + h, HEAD, dict(weights.most_common(40)), shown, (), score)
    os.makedirs(f"{out}/heads", exist_ok=True)
    slots = (layer * HEADS + head).astype(np.int64)
    wires = blank_wires(LAYERS * HEADS, HEAD_WIRE, (*HEAD_RELATIONS, *HEAD_LINKS))
    for i in range(n):
        B = lab[i] or {}
        wires[slots[i]]["title"] = utf8_fit(shorten(B.get("writes"), 110), 110)
        wires[slots[i]]["conf"] = int(round(sure(B.get("writes_conf")) * 100))
    if sources is not None:
        for c, into, mix in (("v", "", "mix"), ("q", "q_", "mix_q"), ("k", "k_", "mix_k")):
            wires[f"{into}driven"]["id"][slots] = pole_ids(*(mat(sources, f"{c}_driven_mlp_{x}", np.int32) for x in ("layer", "neuron", "pole")))[:, :K]
            wires[f"{into}driven"]["v"][slots] = np.nan_to_num(mat(sources, f"{c}_driven_mlp_share")[:, :K]).astype("<f2")
            wires[f"{into}heads"]["id"][slots] = head_ids(mat(sources, f"{c}_driven_head_layer", np.int32), mat(sources, f"{c}_driven_head", np.int32))[:, :K]
            wires[f"{into}heads"]["v"][slots] = np.nan_to_num(mat(sources, f"{c}_driven_head_share")[:, :K]).astype("<f2")
            wires[mix][slots] = np.nan_to_num(np.stack([col(sources, f"{c}_{k}").astype(float) for k in ("mlp_share", "head_share", "emb_share")], 1)).astype("<f2")
        if HAS_ATTN:
            for c, into in (("v", ""), ("q", "q_"), ("k", "k_")):
                if (got := attn_list(sources, f"{c}_driven_ov", "share")) is not None:
                    wires[f"{into}driven_attn"]["id"][slots] = got[0][:, :K]
                    wires[f"{into}driven_attn"]["v"][slots] = np.nan_to_num(got[1][:, :K]).astype("<f2")
        wires["with"]["id"][slots] = pole_ids(*(mat(sources, f"with_mlp_{x}", np.int32) for x in ("layer", "neuron", "pole")))[:, :K]
        wires["with"]["v"][slots] = np.nan_to_num(mat(sources, "with_mlp_co")[:, :K]).astype("<f2")
    if edges is not None:
        for c, into in (("v", ""), ("q", "q_"), ("k", "k_")):
            wires[f"{into}in"]["id"][slots] = pole_ids(*(mat(edges, f"{c}_in_mlp_{x}", np.int32) for x in ("layer", "neuron", "pole")))[:, :K]
            wires[f"{into}in"]["v"][slots] = np.nan_to_num(mat(edges, f"{c}_in_mlp_push")[:, :K]).astype("<f2")
            wires[f"{into}in_heads"]["id"][slots] = head_ids(mat(edges, f"{c}_in_head_layer", np.int32), mat(edges, f"{c}_in_head", np.int32))[:, :K]
            wires[f"{into}in_heads"]["v"][slots] = np.nan_to_num(mat(edges, f"{c}_in_head_push")[:, :K]).astype("<f2")
        wires["out"]["id"][slots] = pole_ids(*(mat(edges, f"out_mlp_{x}", np.int32) for x in ("layer", "neuron", "pole")))[:, :K]
        wires["out"]["v"][slots] = np.nan_to_num(mat(edges, "out_mlp_push")[:, :K]).astype("<f2")
        out_h = merge_channel_heads(edges, "out_head")
        if out_h is not None:
            put_rows(wires, "out_heads", slots, *out_h)
        if HAS_EXPERTS:
            for c, into in (("v", ""), ("q", "q_"), ("k", "k_")):
                if (got := expert_list(edges, f"{c}_in_expert", "push")) is not None:
                    put_rows(wires, f"{into}in_experts", slots, *got)
            if (got := expert_targets(edges, "out_expert")) is not None:
                put_rows(wires, "out_experts", slots, *got)
    for relation, target in (("drives", "pole"), ("drives_heads", "head"), ("drives_attn", "attn"),
                             ("drives_experts", "expert"), ("drives_query", "query"), ("drives_k", "k"), ("drives_q", "q")):
        if ("head", target) in DRIVES:
            wires[relation]["id"], wires[relation]["v"] = DRIVES["head", target][0], DRIVES["head", target][1].astype("<f2")
    wires.tofile(f"{out}/heads/graph.bin")
    for L, hs in details.items():
        obj = {"layer": L, "reads": layer_headers[L], "heads": hs}
        if firings is not None:
            obj["stream"] = stream_headers[L]
        json.dump(obj, open(f"{out}/heads/L{L:02d}.json", "w"), ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    json.dump({"heads": rows}, open(f"{out}/heads/index.json", "w"), ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    print(f"heads: {n}", flush=True)
    return rows, postings.packed()


def shared_gates():
    """A sparse model's per-layer shared expert gate reads (``experts/shared.parquet``): ``(shared_start, {L: {header, reads}})``."""
    tbl = table_or_none(f"{catalog}/experts/shared.parquet")
    if tbl is None or len(tbl) == 0:
        return None, {}
    layers = col(tbl, "layer").astype(int)
    shared_start = int(col(tbl, "shared_start")[0])
    n = len(layers)
    ids = {c: mat(tbl, f"{c}_ids", np.int32) for c in SHARED_READS}
    vals = {c: mat(tbl, f"{c}_val") for c in SHARED_READS}
    pct = {}
    for c in SHARED_READS:
        with np.errstate(all="ignore"):
            m = np.nanmean(vals[c][:, :8], axis=1)
        valid = ~np.isnan(m)
        p = np.zeros(n, np.int64)
        if valid.any():
            s = np.sort(m[valid])
            p[valid] = np.searchsorted(s, m[valid]) * 100 // len(s)
        pct[c] = p
    by_layer = {}
    for i, L in enumerate(layers.tolist()):
        header = shared_header(L)
        rd = []
        for hd in header:
            c = hd["col"]
            toks = merged([int(x) for x in ids[c][i] if x >= 0], limit=LIMIT[hd["trust"]])
            rd.append([int(pct[c][i]), encoded(toks)])
        by_layer[L] = {"header": header, "reads": rd}
    print(f"shared gates: {len(by_layer)} layers (sharedStart={shared_start})", flush=True)
    return shared_start, by_layer


def expert_header(L):
    """An expert file's reads: where the router chooses it, through the depth's input lens first (an MLP neuron's input read:
    the S-lens through ``s_last``, then the R-lens), then its mean map read as a head's OV map is (the plan's head line)."""
    route = "router_S" if L <= PLAN["s_last"] else "router_R"
    other_route = "router_R" if route == "router_S" else "router_S"
    ov = PLAN["heads_early_read"] if L <= PLAN["heads_early"] else "ov_R"
    other = "ov_R" if ov == "ov_S" else "ov_S"
    fams = [route, ov, f"{ov}_neg", other_route, other, f"{other}_neg"]
    return read_header([c for f in fams for c in (f, f"{f}_z")], {route, ov}, {route, ov, f"{ov}_neg"}, by_family=True)


def expert_stream_header(L):
    """An expert file's stream reads (``experts/firings.parquet``): ``before`` entering its MLP (the depth's input lens
    first), ``out`` its own write and ``mlp`` its whole MLP's (through its mean map's lens first), and ``pred`` (primary)."""
    before = ["before_S", "before_R"] if L <= PLAN["s_last"] else ["before_R", "before_S"]
    w, o = ("S", "R") if (PLAN["heads_early_read"] if L <= PLAN["heads_early"] else "ov_R") == "ov_S" else ("R", "S")
    fams = [*before, f"out_{w}", f"out_{o}", f"mlp_{w}", f"mlp_{o}", "pred"]
    return read_header([c for f in fams for c in (f"{f}_z", f)], {"pred"}, {before[0], f"out_{w}", f"mlp_{w}", "pred"}, by_family=True)


def percentiles(ids, vals):
    """Each row's mean top-8 value as a percentile of the rows' (0 for a row with none)."""
    with np.errstate(all="ignore"):
        m = np.nanmean(np.where(ids[:, :8] >= 0, vals[:, :8], np.nan), axis=1)
    valid = ~np.isnan(m)
    p = np.zeros(len(ids), np.int64)
    if valid.any():
        p[valid] = np.searchsorted(np.sort(m[valid]), m[valid]) * 100 // valid.sum()
    return p


def experts():
    """A sparse model's experts, units as heads are (neuron-lens's 06, 07, 08, 17, 16 and 10 write their tables):
    ``experts/index.json`` a row each, ``[layer, expert, fires, routed, writes, fires_conf, routed_conf, writes_conf
    (0-100), routed share, routing weight, rate, score]`` (unlabelled, the fires title is its peak tokens);
    ``experts/L<layer>.json`` the reads every expert of the layer lists and each one's detail; ``experts/graph.bin`` an
    ``EXPERT_WIRE`` record each, by its id. An expert's activation is its output's norm: its rate is the share of
    positions past a quarter of its typical top output, its routed share the share the router sends it. Returns the
    index's ``experts`` field, or None."""
    if not HAS_EXPERTS:
        return None, None
    path = lambda t: f"{catalog}/experts/{t}.parquet"
    acts = pq.read_table(path("acts"), columns=["layer", "expert", "routed", *[f"routed_{x}" for x in SLICES], "rate", *[f"rate_{x}" for x in SLICES],
                                                "weight", "out_top", "out_max", "peak_tokens", "next_tokens", "contexts", "cur_mode", "next_mode"])
    reads = pq.read_table(path("reads"))
    drivers = table_or_none(path("drivers"))
    firings = table_or_none(path("firings"))
    sources = table_or_none(path("sources"))
    edges = table_or_none(path("edges"))
    labels = table_or_none(path("labels"))
    layer, expert = col(reads, "layer").astype(int), col(reads, "expert").astype(int)
    for x in (acts, drivers, firings, sources, edges, labels):
        if x is not None:
            assert (col(x, "layer") == layer).all() and (col(x, "expert") == expert).all(), "expert tables out of order"
    n = len(layer)
    cols = [c for c in EXPERT_READS if f"{c}_ids" in reads.column_names]
    ids = {c: mat(reads, f"{c}_ids", np.int32) for c in cols}
    pct = {c: percentiles(ids[c], mat(reads, f"{c}_val")) for c in cols}
    hubs = {c: np.zeros(VOCAB, bool) if (c.endswith("_z") or not (ids[c][:, 0] >= 0).any()) else hubs_of(ids[c][ids[c][:, 0] >= 0]) for c in cols}
    copy = {k: col(reads, f"{k}_copy").astype(float) if f"{k}_copy" in reads.column_names else np.full(n, np.nan) for k in ("ov_R", "ov_S")}
    width = pq.read_schema(path("acts")).field("mean_cg").type.list_size
    layers = sorted(set(layer.tolist()))
    headers = {L: [h for h in expert_header(L) if h["col"] in cols] for L in layers}
    f_cols = [c for c in EXPERT_STREAM_READS if firings is not None and f"{c}_ids" in firings.column_names]
    f_ids = {c: mat(firings, f"{c}_ids", np.int32) for c in f_cols}
    f_pct = {c: percentiles(f_ids[c], mat(firings, f"{c}_val")) for c in f_cols}
    f_hubs = {c: np.zeros(VOCAB, bool) if (c.endswith("_z") or not (f_ids[c][:, 0] >= 0).any()) else hubs_of(f_ids[c][f_ids[c][:, 0] >= 0]) for c in f_cols}
    stream_headers = {L: [h for h in expert_stream_header(L) if h["col"] in f_cols] for L in layers}
    drv = {k: (mat(drivers, f"{k}_ids", np.int32), mat(drivers, f"{k}_val")) for k in ("drivers", "routes")} if drivers is not None else {}
    lab = labels.to_pylist() if labels is not None else [None] * n
    r3 = lambda v: None if v != v else round(float(v), 3)
    g3 = lambda v: float(f"{float(v):.3g}")
    tokens_of = lambda c, i, idx, hub, trust: encoded(merged([int(t) for t in idx[c][i] if t >= 0 and not hub[c][t]], limit=LIMIT[trust]))
    rows, details, titles, postings = [], collections.defaultdict(list), [], Postings()
    for i, A in enumerate(acts.to_pylist()):
        L, e = int(layer[i]), int(expert[i])
        B = {k: (lab[i] or {}).get(k) or "" for k in ("fires", "routed", "writes")}
        conf = [sure((lab[i] or {}).get(f"{k}_conf")) for k in ("fires", "routed", "writes")]
        has_label = any(B.values())  # the labeller may leave an expert unlabelled: its peak tokens stand in
        score = max(conf) + sum(conf) / 9 if has_label else 0.0  # as a head's: its surest label, then all three
        peaks = parse_counts(A["peak_tokens"], 6)
        peak_title = ", ".join(t.strip() for t, _ in peaks[:4])
        detail = {
            "e": e,
            "label": {"fires": B["fires"], "fc": round(conf[0], 2), "routed": B["routed"], "rc": round(conf[1], 2),
                      "writes": B["writes"], "wc": round(conf[2], 2)},
            "act": {"rate": g3(A["rate"]), "slices": [g3(A[f"rate_{x}"]) for x in SLICES],
                    "routed": g3(A["routed"]), "routedSlices": [g3(A[f"routed_{x}"]) for x in SLICES],
                    "weight": round(float(A["weight"]), 3), "top": r3(A["out_top"]), "max": r3(A["out_max"])},
            "copy": {"ovR": r3(copy["ov_R"][i]), "ovS": r3(copy["ov_S"][i])},
            "reads": [[int(pct[h["col"]][i]), tokens_of(h["col"], i, ids, hubs, h["trust"])] for h in headers[L]],
            "peaks": peaks, "next": parse_counts(A["next_tokens"], 6), "contexts": contexts_of(A["contexts"]),
            "modes": [round(float(A["cur_mode"] or 0), 3), round(float(A["next_mode"] or 0), 3)],
            "score": round(score, 3)}
        if drv:
            detail["drivers"] = drivers_of(drv["drivers"][0][i], drv["drivers"][1][i])
            detail["routes"] = drivers_of(drv["routes"][0][i], drv["routes"][1][i])
        if firings is not None:
            detail["stream"] = [[int(f_pct[h["col"]][i]), tokens_of(h["col"], i, f_ids, f_hubs, h["trust"])] for h in stream_headers[L]]
            detail["firings"] = int(col(firings, "n_firings")[i])
        details[L].append(detail)
        rows.append([L, e, shorten(B["fires"], 72) if has_label else peak_title, shorten(B["routed"], 72), shorten(B["writes"], 72),
                     *[int(round(c * 100)) for c in conf], g3(A["routed"]), round(float(A["weight"]), 3), g3(A["rate"]), round(score, 3)])
        titles.append((B["writes"], conf[2]) if has_label else (peak_title, 0.0))
        if has_label:  # its words for search: its labels' words, as an MLP neuron's outside the easiest
            weights, shown = label_weights(B.values())
            postings.add(L * EXPERTS + e, EXPERT, weights, shown, {stem(w) for w in label_words(B["writes"])}, score)
    os.makedirs(f"{out}/experts", exist_ok=True)
    for L, xs in details.items():
        obj = {"layer": L, "reads": headers[L], "experts": xs}
        if firings is not None:
            obj["stream"] = stream_headers[L]
        json.dump(obj, open(f"{out}/experts/L{L:02d}.json", "w"), ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    json.dump({"experts": rows}, open(f"{out}/experts/index.json", "w"), ensure_ascii=False, separators=(",", ":"), allow_nan=False)

    # Its record: its writes label (unlabelled, its peak tokens), what drives its output and its router in context and
    # by weight, and what it is wired to; nothing names an expert among a unit's drivers, so it has no `drives`.
    slots = (layer * EXPERTS + expert).astype(np.int64)
    wires = blank_wires(LAYERS * EXPERTS, EXPERT_WIRE, EXPERT_RELATIONS)
    for i, (title, c) in enumerate(titles):
        wires[slots[i]]["title"] = utf8_fit(shorten(title, 110), 110)
        wires[slots[i]]["conf"] = int(round(c * 100))
    if sources is not None:
        for c, into, mix in (("o", "", "mix"), ("r", "r_", "mix_r")):
            put_rows(wires, f"{into}driven", slots, pole_ids(*(mat(sources, f"{c}_driven_mlp_{x}", np.int32) for x in ("layer", "neuron", "pole"))), mat(sources, f"{c}_driven_mlp_share"))
            put_rows(wires, f"{into}heads", slots, head_ids(mat(sources, f"{c}_driven_head_layer", np.int32), mat(sources, f"{c}_driven_head", np.int32)), mat(sources, f"{c}_driven_head_share"))
            if HAS_ATTN and (got := attn_list(sources, f"{c}_driven_ov", "share")) is not None:
                put_rows(wires, f"{into}driven_attn", slots, *got)
            wires[mix][slots] = np.nan_to_num(np.stack([col(sources, f"{c}_{k}").astype(float) for k in ("mlp_share", "head_share", "emb_share")], 1)).astype("<f2")
        put_rows(wires, "with", slots, pole_ids(*(mat(sources, f"with_mlp_{x}", np.int32) for x in ("layer", "neuron", "pole"))), mat(sources, "with_mlp_co"))
    if edges is not None:
        for c, into in (("o", ""), ("r", "r_")):
            put_rows(wires, f"{into}in", slots, pole_ids(*(mat(edges, f"{c}_in_mlp_{x}", np.int32) for x in ("layer", "neuron", "pole"))), mat(edges, f"{c}_in_mlp_push"))
            put_rows(wires, f"{into}in_heads", slots, head_ids(mat(edges, f"{c}_in_head_layer", np.int32), mat(edges, f"{c}_in_head", np.int32)), mat(edges, f"{c}_in_head_push"))
            if (got := expert_list(edges, f"{c}_in_expert", "push")) is not None:
                put_rows(wires, f"{into}in_experts", slots, *got)
        put_rows(wires, "out", slots, pole_ids(*(mat(edges, f"out_mlp_{x}", np.int32) for x in ("layer", "neuron", "pole"))), mat(edges, "out_mlp_push"))
        if (got := merge_channel_heads(edges, "out_head")) is not None:
            put_rows(wires, "out_heads", slots, *got)
        if (got := expert_targets(edges, "out_expert")) is not None:
            put_rows(wires, "out_experts", slots, *got)
    wires.tofile(f"{out}/experts/graph.bin")
    labelled = labels is not None
    print(f"experts: {n} ({EXPERTS} a layer × {width} neurons){', labelled' if labelled else ''}"
          f"{', sources' if sources is not None else ''}{', edges' if edges is not None else ''}{', firings' if firings is not None else ''}", flush=True)
    return {"perLayer": EXPERTS, "width": int(width), "wire": EXPERT_WIRE.itemsize, "layout": wire_layout(EXPERT_WIRE), "labelled": labelled}, postings.packed()


# ---------- Gemma 4's media documents

def media_docs():
    """Each image's or sound's source, labels (without the source prefix), caption and link, in blocks of
    DOC_BLOCK: {s, l, c, u}, with en: [English, language] for a translated caption and h: [pack, offset,
    length] for one media.py packed. AudioSet links go to the clip's place in its video."""
    for m in P["media"]:
        t = table_or_none(f"{catalog}/media/{m}_docs.parquet")
        if t is None:
            continue
        hosted_path = f"{out}/media/{m}/hosted.json"
        hosted = {int(k): v for k, v in json.load(open(hosted_path)).items()} if os.path.exists(hosted_path) else {}
        rows = sorted(t.to_pylist(), key=lambda r: r["doc"])
        os.makedirs(f"{out}/media/{m}", exist_ok=True)
        for b in range(0, len(rows), DOC_BLOCK):
            block = []
            for r in rows[b:b + DOC_BLOCK]:
                labels = [x.split(":", 1)[-1].strip() for x in (r["labels"] or "").split(" | ") if x.strip()]
                link = r["link"] if isinstance(r["link"], str) else ""
                ref = json.loads(r["ref"]) if r["ref"] else {}
                if r["source"] == "audioset" and ref.get("video_id"):
                    start = ref.get("start_seconds") or ref.get("start") or 0
                    link = f"https://www.youtube.com/watch?v={ref['video_id']}" + (f"&t={int(float(start))}s" if start else "")
                caption = r["caption"] if isinstance(r["caption"], str) else ""
                row = {"s": r["source"], "l": labels[:4], "c": shorten(caption, 160), "u": link}
                if caption in CAPTION_EN:
                    row["en"] = [shorten(CAPTION_EN[caption][0], 160), CAPTION_EN[caption][1]]
                if r["doc"] in hosted:
                    row["h"] = hosted[r["doc"]]
                block.append(row)
            json.dump({"first": rows[b]["doc"], "docs": block}, open(f"{out}/media/{m}/d{b // DOC_BLOCK:03d}.json", "w"),
                      ensure_ascii=False, separators=(",", ":"), allow_nan=False)
        print(f"media docs, {m}: {len(rows)}, shown {len(hosted)}", flush=True)


# What each unit drives, inverted from every `sources` table: (kind of source, kind of target) -> (ids, shares), each [units, K].
DRIVES = {}
# Triples an inversion holds before it folds them into its running top K: a mixture of experts' sources name some 650
# million (Qwen3.5-35B-A3B), which sorted at once take more memory than a 64 GB machine has.
FOLD = 50_000_000


def inverted(sources, count):
    """Per source, the K targets it holds the largest |share| of: (ids, shares), each [count, K]."""
    source = np.concatenate([s for s, _, _ in sources])
    target = np.concatenate([t for _, t, _ in sources])
    share = np.concatenate([v for _, _, v in sources])
    order = np.lexsort((-np.abs(share), source))
    source, target, share = source[order], target[order], share[order]
    rank = np.arange(len(source)) - np.searchsorted(source, source)
    keep = rank < K
    ids, vals = np.full((count, K), NONE, "<u4"), np.zeros((count, K), np.float32)
    ids[source[keep], rank[keep]], vals[source[keep], rank[keep]] = target[keep], share[keep]
    return ids, vals


def invert_sources():
    """What each pole, head and OV neuron drives: the units that name it among their sources, read off every
    `sources` table (`driven_*`), an expert's included."""
    found, held = collections.defaultdict(list), collections.Counter()
    count = {"pole": LAYERS * 2 * MLP, "head": LAYERS * HEADS, "attn": LAYERS * 2 * ATTN_N}

    def fold(kinds):
        """Fold the held triples into the running top K, which goes first: a stable sort keeps what came first ahead of
        an equal share, so the result is the one sorting every triple at once would give."""
        lists = found.pop(kinds, [])
        if kinds in DRIVES:
            ids, vals = DRIVES[kinds]
            filled = ids != NONE
            lists.insert(0, (np.nonzero(filled)[0].astype(np.int64), ids[filled], vals[filled]))
        DRIVES[kinds] = inverted(lists, count[kinds[0]])
        held[kinds] = 0

    def add(kinds, source, target, share):
        # A share past 1 is a target firing near zero with its sources cancelling: it says nothing about who drives it.
        used = (source != NONE) & (np.abs(np.nan_to_num(share)) <= 1)
        found[kinds].append((source[used].astype(np.int64), np.broadcast_to(target[:, None], source.shape)[used], np.nan_to_num(share[used])))
        held[kinds] += int(used.sum())
        if held[kinds] > FOLD:
            fold(kinds)

    attn = ["driven_ov_layer", "driven_ov_neuron", "driven_ov_pole", "driven_ov_share"] if HAS_ATTN else []
    for L in range(1, LAYERS):
        t = table_or_none(f"{catalog}/mlp_neurons/sources/L{L:02d}.parquet", ["driven_mlp_layer", "driven_mlp_neuron", "driven_mlp_pole", "driven_mlp_share", "driven_head_layer", "driven_head", "driven_head_share", *attn])
        if t is None:
            continue
        target = L * 2 * MLP + np.arange(t.num_rows, dtype=np.uint32)
        add(("pole", "pole"), pole_ids(*(mat(t, f"driven_mlp_{x}", np.int32) for x in ("layer", "neuron", "pole"))), target, mat(t, "driven_mlp_share"))
        add(("head", "pole"), head_ids(mat(t, "driven_head_layer", np.int32), mat(t, "driven_head", np.int32)), target, mat(t, "driven_head_share"))
        if attn:
            got = attn_list(t, "driven_ov", "share")
            add(("attn", "pole"), got[0], target, got[1])
    t = table_or_none(f"{catalog}/heads/sources.parquet")
    if t is not None:
        head_slot = (col(t, "layer").astype(int) * HEADS + col(t, "head").astype(int)).astype(np.uint32)
        assert (head_slot < LAYERS * HEADS).all() and (np.diff(head_slot.astype(np.int64)) > 0).all(), "head sources out of order"
        for channel, c in enumerate("vqk"):
            target = head_slot | (np.uint32(channel) << np.uint32(CHANNEL_SHIFT))
            add(("pole", "head"), pole_ids(*(mat(t, f"{c}_driven_mlp_{x}", np.int32) for x in ("layer", "neuron", "pole"))), target, mat(t, f"{c}_driven_mlp_share"))
            add(("head", "head"), head_ids(mat(t, f"{c}_driven_head_layer", np.int32), mat(t, f"{c}_driven_head", np.int32)), target, mat(t, f"{c}_driven_head_share"))
            if HAS_ATTN and (got := attn_list(t, f"{c}_driven_ov", "share")) is not None:
                add(("attn", "head"), got[0], target, got[1])
    # What drives each OV neuron, through its value and its gate.
    for L in sorted(ATTN_SHAPE):
        t = table_or_none(f"{catalog}/ov_neurons/sources/L{L:02d}.parquet")
        if t is None:
            continue
        rows = np.arange(t.num_rows, dtype=np.uint32)
        per = t.num_rows // 2
        own = (L * 2 * ATTN_N + rows % per + (rows >= per) * ATTN_N).astype(np.uint32)
        for channel, c in ((0, "v"), (GATE, "g")):
            target = through(own, channel)
            add(("pole", "attn"), pole_ids(*(mat(t, f"{c}_driven_mlp_{x}", np.int32) for x in ("layer", "neuron", "pole"))), target, mat(t, f"{c}_driven_mlp_share"))
            add(("head", "attn"), head_ids(mat(t, f"{c}_driven_head_layer", np.int32), mat(t, f"{c}_driven_head", np.int32)), target, mat(t, f"{c}_driven_head_share"))
            if (got := attn_list(t, f"{c}_driven_ov", "share")) is not None:
                add(("attn", "attn"), got[0], target, got[1])
    # What drives each QK neuron, through its key and its query.
    for L in sorted(QUERY_SHAPE):
        t = table_or_none(f"{catalog}/qk_neurons/sources/L{L:02d}.parquet")
        if t is None:
            continue
        rows = np.arange(t.num_rows, dtype=np.uint32)
        per = t.num_rows // 2
        own = (L * 2 * QUERY_N + rows % per + (rows >= per) * QUERY_N).astype(np.uint32)
        for channel, c in ((KEY, "k"), (QUERY, "q")):
            target = through(own, channel)
            add(("pole", "query"), pole_ids(*(mat(t, f"{c}_driven_mlp_{x}", np.int32) for x in ("layer", "neuron", "pole"))), target, mat(t, f"{c}_driven_mlp_share"))
            add(("head", "query"), head_ids(mat(t, f"{c}_driven_head_layer", np.int32), mat(t, f"{c}_driven_head", np.int32)), target, mat(t, f"{c}_driven_head_share"))
            if HAS_ATTN and (got := attn_list(t, f"{c}_driven_ov", "share")) is not None:
                add(("attn", "query"), got[0], target, got[1])
    # What drives each K and Q neuron, in a model with softmax K/Q neurons.
    for kind in ("k", "q") if HAS_KQ else ():
        N = KQ_N[kind]
        for L in sorted(KQ_SHAPE[kind]):
            t = table_or_none(f"{catalog}/{kind}_neurons/sources/L{L:02d}.parquet")
            if t is None or "driven_mlp_layer" not in t.column_names:
                continue
            rows = np.arange(t.num_rows, dtype=np.uint32)
            per = t.num_rows // 2
            target = (L * 2 * N + rows % per + (rows >= per) * N).astype(np.uint32)
            add(("pole", kind), pole_ids(*(mat(t, f"driven_mlp_{x}", np.int32) for x in ("layer", "neuron", "pole"))), target, mat(t, "driven_mlp_share"))
            add(("head", kind), head_ids(mat(t, "driven_head_layer", np.int32), mat(t, "driven_head", np.int32)), target, mat(t, "driven_head_share"))
            if HAS_ATTN and (got := attn_list(t, "driven_ov", "share")) is not None:
                add(("attn", kind), got[0], target, got[1])
    # What drives each expert, through its output and its router.
    t = table_or_none(f"{catalog}/experts/sources.parquet") if HAS_EXPERTS else None
    if t is not None:
        slot = (col(t, "layer").astype(np.int64) * EXPERTS + col(t, "expert").astype(np.int64)).astype(np.uint32)
        for channel, c in ((0, "o"), (ROUTER, "r")):
            target = through(slot, channel)
            add(("pole", "expert"), pole_ids(*(mat(t, f"{c}_driven_mlp_{x}", np.int32) for x in ("layer", "neuron", "pole"))), target, mat(t, f"{c}_driven_mlp_share"))
            add(("head", "expert"), head_ids(mat(t, f"{c}_driven_head_layer", np.int32), mat(t, f"{c}_driven_head", np.int32)), target, mat(t, f"{c}_driven_head_share"))
            if HAS_ATTN and (got := attn_list(t, f"{c}_driven_ov", "share")) is not None:
                add(("attn", "expert"), got[0], target, got[1])
    for kinds in list(found):
        fold(kinds)
    if ("pole", "pole") in DRIVES:
        print(f"sources inverted: {(DRIVES['pole', 'pole'][0][:, 0] != NONE).mean():.2f} of poles drive a pole, {(DRIVES.get(('pole', 'head'), (np.full((1, K), NONE),))[0][:, 0] != NONE).mean():.3f} a head", flush=True)


# A posting: the unit's id in the low ID_BITS (a pole's as in graph.bin, a head's layer × heads + head, an OV or QK
# neuron pole's as the explorer numbers them, an expert's layer × experts + expert), then whether it is a head, whether
# the word is in its title, the word's weight for it (search_weights), and whether it is an OV neuron's pole
# (UNIT_BIT alone) or an expert (with HEAD_BIT): an MLP neuron's pole has neither bit; a QK neuron's pole has QUERY_BIT
# alone.
ID_BITS = 22
HEAD_BIT, SAID_BIT, WEIGHT_SHIFT, UNIT_BIT, QUERY_BIT = 1 << ID_BITS, 1 << (ID_BITS + 1), ID_BITS + 2, 1 << (ID_BITS + 6), 1 << (ID_BITS + 7)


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


def write_search(parts):
    """The word index: ``search/words.json`` lists every word (as stem() keys it), sorted and front-coded
    (``front_coded``), with how many units each has, how each shows (``shown_as``, a line per word), and the word
    each postings pack starts at; ``search/p<NN>.bin``
    holds each word's postings (uint32, ID_BITS and above) end to end in the words' order, a word's best first
    (by weight, then in its title, then by how surely the unit was labelled), so a search reads only the head of a
    long list. Returns how many words there are."""
    where, written, chunks = {}, collections.defaultdict(collections.Counter), []
    for part in parts:
        remap = np.array([where.setdefault(k, len(where)) for k in part["forms"]], np.int64)
        for k, ways in part["display"].items():
            written[k].update(ways)
        rows = part["rows"]
        chunks.append((remap[rows["f"]] if len(rows) else np.zeros(0, np.int64), rows))
    words = sorted(where)
    display = ["\n" not in (x := written[k].most_common(1)[0][0]) and shown_as(k, x) or "" for k in words]
    place = np.empty(len(words), np.int64)
    place[[where[k] for k in words]] = np.arange(len(words))
    f = place[np.concatenate([c for c, _ in chunks])]
    rows = np.concatenate([r for _, r in chunks])
    assert int(rows["id"].max(initial=0)) < 1 << ID_BITS, "unit ids outgrow the posting"
    assert rows["w"].max(initial=0) < 16
    order = np.lexsort((-rows["rank"], ~rows["said"], -rows["w"].astype(int), f))
    rows = rows[order]
    postings = (rows["id"].astype(np.uint32) | np.where(np.isin(rows["kind"], (HEAD, EXPERT)), HEAD_BIT, 0).astype(np.uint32)
                | np.where(np.isin(rows["kind"], (ATTN, EXPERT)), UNIT_BIT, 0).astype(np.uint32)
                | np.where(rows["kind"] == QUERY_KIND, QUERY_BIT, 0).astype(np.uint32)
                | np.where(rows["said"], SAID_BIT, 0).astype(np.uint32) | (rows["w"].astype(np.uint32) << WEIGHT_SHIFT)).astype("<u4")
    counts = np.bincount(f, minlength=len(words))
    os.makedirs(f"{out}/search", exist_ok=True)
    starts, at, size = [0], 0, 0
    for k, n in enumerate(counts):
        if size and size + 4 * n > SEARCH_PACK:
            starts.append(k)
            size = 0
        size += 4 * int(n)
    bounds = np.concatenate([[0], np.cumsum(counts)])
    for p, first in enumerate(starts):
        last = starts[p + 1] if p + 1 < len(starts) else len(words)
        postings[bounds[first]:bounds[last]].tofile(f"{out}/search/p{p:02d}.bin")
    json.dump({"forms": front_coded(words), "counts": counts.tolist(), "shown": "\n".join(display), "packs": starts},
              open(f"{out}/search/words.json", "w"), ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    print(f"search: {len(words)} words, {len(postings)} postings in {len(starts)} packs", flush=True)
    return len(words)


def main():
    os.makedirs(out, exist_ok=True)
    invert_sources()
    head_rows, head_postings = heads()
    shared_start, shared_by_layer = shared_gates()
    expert_meta, expert_postings = experts()
    media_docs()
    # Six layers at once; fewer (BUILD_JOBS) where a layer is large: a mixture of experts' takes 7-8 times a dense 14B's.
    with multiprocessing.get_context("fork").Pool(min(int(os.environ.get("BUILD_JOBS", 6)), len(ONLY))) as pool:
        layers = dict(zip(ONLY, pool.map(neuron_layer, ONLY)))
        attn_only = [L for L in ONLY if L in ATTN_SHAPE]
        attn_layers = dict(zip(attn_only, pool.map(attn_layer, attn_only))) if attn_only else {}
        query_only = [L for L in ONLY if L in QUERY_SHAPE]
        query_layers = dict(zip(query_only, pool.map(query_layer, query_only))) if query_only else {}
        kq_only = [(kind, L) for kind, has in (("k", HAS_KN), ("q", HAS_QN)) if has for L in ONLY if L in KQ_SHAPE[kind]]
        kq_layers = dict(zip(kq_only, pool.starmap(kq_layer, kq_only))) if kq_only else {}
    n_tokens = tokens() if HAS_TOKENS else 0

    metas, curated, scores = [], [], []
    for L in range(LAYERS):
        res = layers.get(L)
        meta = res["meta"] if res else {"layer": L, "band": band(L), "missing": True, **({"global": True} if L in P["global"] else {})}
        if L in shared_by_layer:
            meta["shared"] = shared_by_layer[L]
        metas.append(meta)
        if res:
            curated += res["curated"]
    top = max(float(res["scores"].max()) for res in layers.values() if res)
    for L in range(LAYERS):
        res = layers.get(L)
        values = np.zeros(MLP, np.uint8) if not res or top <= 0 else np.clip(np.round(255 * (np.maximum(res["scores"], 0) / top) ** 0.8), 0, 255).astype(np.uint8)
        scores.append(base64.b64encode(values.tobytes()).decode())
    json.dump({"layers": scores}, open(f"{out}/scores.json", "w"), separators=(",", ":"), allow_nan=False)
    if HAS_ATTN:
        os.makedirs(f"{out}/ov", exist_ok=True)
        attn_top = max((float(res["scores"].max()) for res in attn_layers.values() if res), default=0.0)
        attn_scores = ["" if not (res := attn_layers.get(L)) else base64.b64encode(
            (np.zeros(len(res["scores"]), np.uint8) if attn_top <= 0 else np.clip(np.round(255 * (np.maximum(res["scores"], 0) / attn_top) ** 0.8), 0, 255).astype(np.uint8)).tobytes()).decode()
            for L in range(LAYERS)]
        json.dump({"top": round(attn_top, 4), "layers": attn_scores}, open(f"{out}/ov/scores.json", "w"), separators=(",", ":"), allow_nan=False)
    query_labelled = any(res["labelled"] for res in query_layers.values() if res)
    if HAS_QUERY:
        os.makedirs(f"{out}/qk", exist_ok=True)
        query_top = max((float(res["scores"].max()) for res in query_layers.values() if res), default=0.0)
        query_scores = ["" if not (res := query_layers.get(L)) else base64.b64encode(
            (np.zeros(len(res["scores"]), np.uint8) if query_top <= 0 else np.clip(np.round(255 * (np.maximum(res["scores"], 0) / query_top) ** 0.8), 0, 255).astype(np.uint8)).tobytes()).decode()
            for L in range(LAYERS)]
        json.dump({"top": round(query_top, 4), "by": "labels" if query_labelled else "rate", "layers": query_scores},
                  open(f"{out}/qk/scores.json", "w"), separators=(",", ":"), allow_nan=False)
    # K and Q neurons are unlabelled, and a shade is the labeller's confidence: their scores are all zero.
    for kind, has in (("k", HAS_KN), ("q", HAS_QN)):
        if has:
            os.makedirs(f"{out}/{kind}", exist_ok=True)
            json.dump({"top": 0.0, "by": "labels", "layers": ["" if not (res := kq_layers.get((kind, L))) else base64.b64encode(
                np.zeros(len(res["scores"]), np.uint8).tobytes()).decode() for L in range(LAYERS)]},
                open(f"{out}/{kind}/scores.json", "w"), separators=(",", ":"), allow_nan=False)

    forms = write_search([head_postings, *(res["postings"] for res in layers.values() if res),
                          *(res["postings"] for res in attn_layers.values() if res), *(res["postings"] for res in query_layers.values() if res),
                          *([expert_postings] if expert_postings else [])])
    json.dump(TERMS, open(f"{out}/terms.json", "w"), ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    json.dump(TOKS, open(f"{out}/vocab.json", "w"), ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    json.dump({"model": P["name"], "id": MODEL, "layers": LAYERS, "neuronsPerLayer": MLP, "headsPerLayer": HEADS,
               "wire": WIRE.itemsize, "wireLayout": wire_layout(WIRE), **({"graphParts": 2} if SPLIT_GRAPH else {}),
               "headWire": HEAD_WIRE.itemsize, "headWireLayout": wire_layout(HEAD_WIRE), "connections": K,
               "docBlock": DOC_BLOCK, "labelled": LABELLED, "media": P["media"],
               **({"sharedStart": shared_start} if shared_start is not None else {}),
               **({"ov": {"perLayer": ATTN_N, "wire": ATTN_WIRE.itemsize, "layout": wire_layout(ATTN_WIRE),
                          "layerMeta": [(attn_layers.get(L) or {"meta": {"layer": L, "missing": True}})["meta"] for L in range(LAYERS)]}}
                  if HAS_ATTN else {}),
               **({"experts": expert_meta} if expert_meta else {}),
               **({"qk": {"perLayer": QUERY_N, "wire": QUERY_WIRE.itemsize, "layout": wire_layout(QUERY_WIRE), "labelled": query_labelled,
                          "layerMeta": [(query_layers.get(L) or {"meta": {"layer": L, "missing": True}})["meta"] for L in range(LAYERS)]}}
                  if HAS_QUERY else {}),
               **{kind: {"perLayer": KQ_N[kind], "wire": wire.itemsize, "layout": wire_layout(wire), "labelled": False,
                         "layerMeta": [(kq_layers.get((kind, L)) or {"meta": {"layer": L, "missing": True}})["meta"] for L in range(LAYERS)]}
                  for kind, has, wire in (("k", HAS_KN, KN_WIRE), ("q", HAS_QN, QN_WIRE)) if has},
               **({"tokens": {"kept": n_tokens, "block": TOKEN_BLOCK}} if HAS_TOKENS else {}),
               "layerMeta": metas, "neurons": [c["row"] for c in curated],
               "columns": ["layer", "neuron", "titlePlus", "titleMinus", "score", "flags", "confPlus", "confMinus"]},
              open(f"{out}/index.json", "w"), ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    print(f"curated {len(curated)}, search words {forms}, terms {len(TERMS)}, contexts translated {len(CONTEXT_EN)}")


if __name__ == "__main__":
    main()
