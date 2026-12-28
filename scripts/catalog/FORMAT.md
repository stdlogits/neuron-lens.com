# The built catalog, format 5

What `scripts/neurons/build` writes for a model, `upload.sh` puts on R2 and `src/lib/data.ts` reads. It is built from
a neuron-lens v4.0 catalog and keeps its names: a unit's kind is its `site` there (`mlp`, `ov`, `qk`, `k`, `q`, `head`,
`expert`), and every kind is stored the same way, so a kind added there is a folder more here.

| Site | Unit | Its block | In |
|---|---|---|---|
| `mlp` | an MLP neuron | an expert (sparse layers) | every layer |
| `ov` | an OV neuron: what a head carries, a channel at a time | a Q or V head | every attention layer |
| `k`, `q` | a K neuron (what a position can be found by), a Q neuron (what it looks for) | a KV head, a Q head | softmax layers |
| `qk` | a QK neuron: a slot of the memory, a key and a query | a QK head | DeltaNet layers |
| `head`, `expert` | a head, an expert | | |

Neurons have two signs, `+` and `−` (an ungated MLP's one); heads and experts have none. Where a head has no channels
of its own its OV neurons, and every K and Q neuron, are synthetic: directions fitted to the layer's activations (an ICA basis; `src/lib/ladder.json` says
which). The site draws them in yellow.

## Files

```
index.json                         the model, its sites layer by layer, the reads each lists, the link relations
vocab.json  terms.json             every token by id; translations of tokens and quoted words
<site>/scores.json                 how clearly each unit reads, a byte each (Scores, below)
<site>/L<ll>/rows.json             a neuron site's layer: every unit's titles, score and flags
<site>/rows.json                   head and expert: every layer's, for the atlas
<site>/L<ll>/links.bin             a record per sign: its title, its connections and where its detail is
<site>/L<ll>/links-1.bin           the − signs' records, where both would pass one object's size (`split`)
<site>/L<ll>/units-<pp>.bin        details, each deflated JSON, packed to 20 MiB
tokens/index.json  tokens/b<bbb>.json   the kept tokens, and their own reads in blocks of ids
search/words.json  search/p<nn>.bin     the word index and its postings
media/<image|audio>/…              Gemma 4's images and sounds
```

A unit page needs one range of `links.bin` (about 2 kB) and one of a `units` pack (3 to 12 kB).

## Numbering

Each sign of each unit has one number across the model: sites in the order above (`mlp`, `ov`, `qk`, `k`, `q`,
`head`, `expert`), layers in order, a layer's `+` signs and then its `−` signs. `src/lib/units.ts` (`idOf`, `atOf`) and
the builder (`shape.py`) both count it off the layers' shapes. A number alone says which kind of unit it is, so
links and postings carry nothing else. The largest model's last is under 2^24.

## `index.json`

```jsonc
{
  "format": 5, "id": "qwen3-8b", "model": "Qwen3-8B", "labelled": true, "media": [], "docBlock": 2048,
  "relations": ["weight:read", "weight:v", …],       // a link group's code is its place here
  "tokens": { "kept": 68211, "block": 512 },
  "sites": {
    "ov": {
      "labelled": true,
      "easiest": [ …rows, with their layer and unit… ],   // the 48 a layer the labeller was surest of; mlp alone
      "layers": [ {                                   // null at a layer without them
        "units": 4096, "blocks": 32, "record": 1864,  // bytes to a record of links.bin
        "reads":  [{ "col": "value_S", "trust": "trusted" }, …],   // its weights' reads, in order
        "stream": [ … ],                                          // what the stream holds where it fires
        "key": { "reads": [ … ], "stream": [ … ] },               // qk alone: its key's (the rest is its query's)
        "stats": { "silent": 0.03, "detector": 0.21, "conf": 0.44 }
      } ]
    }
  }
}
```

`trust` is how far a read is believed at its depth (`primary` the one label cards rest on, `trusted`, `weak`).

## Titles and scores

A labelled neuron's title is its clearest label. A K, Q or QK neuron's is both ends of what finds a position, the key's side
first in what it holds (`held → asked`; a Q neuron's own side leads, `asked ← held`). Before a kind is labelled its titles are the
tokens its top firings peak on, joined by ` · `, and a head's or expert's row carries them as `title`.

A unit's score orders its layer, decides which search results come first, and is how strongly the atlas draws it.
`scores.json` keeps it a byte a unit (255 · (score / `top`)^0.8, base64 a layer) and says what it is `by`:

- `labels`: the labeller's confidence, the surest of a sign's labels and a third of each other.
- `firings`: before labels, how far a sign's top firings agree (the share of the 64 on their four commonest tokens). A synthetic
  unit's is times its `stability`, since a direction that a fit to half of the text doesn't find again says little.

A unit with two signs scores its better one and a quarter of the other.

## `links.bin`

Records of one length per file (`record`), in the numbering's order, so an id finds its bytes. Little-endian.

| At | | |
|---|---|---|
| 0 | u8 | its title's confidence, 0–100 |
| 1 | u8 | flags: 1 the title is what it writes, 2 near-silent |
| 2 | u16 | the `units` pack its detail is in |
| 4 | u32, u32 | the detail's offset and length there |
| 12 | u8 | link groups |
| 13 | u8 | inputs with shares |
| 16 | 110 bytes | its title, UTF-8, zero-padded |
| 128 | 3 × f16 an input | the share of that input from MLP neurons, attention and the embedding (NaN for an input it lacks, as a synthetic OV neuron has no gate) |
| then | u8, u8 a group | the group's relation (its place in `relations`) and how many links it has |
| then, on a multiple of 4 | u32, f16, f16 a link | the other unit's number (24 bits) and, over it, the input the link arrives through (3 bits: read, v, g, k, q, o, r); its value; its second value, or NaN |

Relations, each group by the size of its value:

| | From neuron-lens's | Value | Second |
|---|---|---|---|
| `weight:<input>` | `weight`, into that input | push | cosine |
| `weight:out` | `weight`, out | push | cosine |
| `driven:<input>` | `context_driven` | share of the firing | |
| `driven:out` | the same, turned round | share of the other's firing | |
| `with:<input>` | `context_with` | lift | how often together |
| `through` | `context_through`, on an OV neuron | share of its firing that came through this K, Q or QK neuron | |
| `feeds` | `context_feed`, on a K, Q or QK neuron | share of its output that goes through this OV neuron | |
| `pairs` | `bilinear_M`, between a K and a Q neuron | \|M\| | |
| `matches` | `context_match`, between a K and a Q neuron | share of the match | how often this one won it |

A head's `through` group averages its OV neurons' `+` signs. A neuron's links name neurons and experts. Heads are named by heads' and experts' links alone: a head's part in
anything is its OV neurons', and listing both would count it twice.

## Details

```jsonc
{ "unit": 300,
  "fit": { "live": true, "stability": 0.95, "kurtosis": 1.6, "rotary": true },   // synthetic units
  "poles": [ {
    "pole": 1, "score": 0.42, "silent": false, "detector": null,
    "labels": { "fires": ["…", 0.6], "attends": ["…", 0.5], "writes": ["…", 0.4] },
    "reads": [ [87, [[1234, 2, 1], 881, …]], … ],  // per read of the layer's header: percentile among peers, tokens
    "stream": [ … ],                               // [id, variants merged, flags]: 1 two reads name it, 2 a firing confirms it
    "act": { "top": 3.1, "max": 5.2, "rate": 0.002, "slices": [ …web, Chinese, code, chat ], "pos": 0.97 },
    "peaks": [["the", 4], …], "next": [ … ], "contexts": [["… ⟦token⟧ …"], …], "drivers": [[id, value], …],
    "elsewhere": {                                 // the other position its top firings turn on
      "tokens": [["she", 6], …], "at": [[12, 0.43, 17], …], "share": 0.3, "self": 0.1 },
    "key": { … }                                   // qk: its key, with the same fields; the rest is its query
  } ] }
```

`elsewhere` is where an OV neuron or a head looked, what a Q neuron found, what found a K neuron, and what wrote the
slot a QK neuron's query read. `at` gives, for each context, how many tokens away it was, its share, (null where it wasn't kept),
and for a K neuron the head that asked. A kind's own figures sit beside these (`cos`, `flow`, `gateShared`, `beta`, `lag`, `tap`,
`gate`, and a head's or expert's under `head` or `expert`). JSON holds no NaN: a missing figure is `null`.

## On R2

Files are stored once by their contents (`o/<hash><ext>`), and a build is a manifest from these paths to those
objects (`<model>/<build>.json`), named in `src/lib/catalog.json`. `format` changes when a loader written for the
old one could not read the new; the site reads one format, so its builds move together.
