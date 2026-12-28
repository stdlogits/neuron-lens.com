// What each read says, in plain words: a read is one list of tokens the lenses name for one of a unit's rows of weights,
// or for what the stream holds where it fires. Its column is neuron-lens's (the catalog's `reads` and `firings` tables);
// what it is called depends on whose row it is. Each has a distinctive version (`_z`), scored against the rest of its layer.
import type { Site } from "./units";

/** How far a read is trusted at its depth: the one label cards rest on, one that adds to it, one that is quiet there. */
export type Trust = "primary" | "trusted" | "weak";
export interface LensInfo { short: string; name: string; side: "input" | "output"; describe: string }
type Entry = [short: string, name: string, side: LensInfo["side"], describe: string, distinctive: string];
type Table = Record<string, Entry>;

/** Where any unit fires: the stream entering its sublayer, where it looked, what its sublayer writes, the next word. */
const STREAM: Table = {
  before_R: ["before·R", "Ideas in the stream", "input", "What the model is about to say where it fires.", "Distinctive ideas in the stream"],
  before_S: ["before·S", "Words that put them there", "input", "Input tokens the stream looks like where it fires.", "Distinctive words that put them there"],
  src_R: ["src·R", "Ideas where it looks", "input", "About to say where it looks.", "Distinctive ideas where it looks"],
  src_S: ["src·S", "Words where it looks", "input", "Tokens the stream looks like where it looks.", "Distinctive words where it looks"],
  mlp_R: ["mlp·R", "Its layer writes", "output", "What its whole layer writes where it fires.", "Its layer distinctively writes"],
  mlp_S: ["mlp·S", "Footprints its layer writes", "output", "Input tokens its layer's output imitates there.", "Distinctive footprints its layer writes"],
  attn_R: ["attn·R", "Its attention layer writes", "output", "Its whole attention layer's write.", "Its attention layer distinctively writes"],
  attn_S: ["attn·S", "Footprints its attention layer writes", "output", "Tokens its attention layer's write imitates.", "Distinctive footprints its attention layer writes"],
  pred: ["pred", "The model says next", "output", "What the model guesses next where it fires.", "The model distinctively says next"],
};
const MLP: Table = {
  read_S: ["in·S", "Words that trigger it", "input", "Input tokens that drive it.", "Distinctive words that trigger it"],
  read_R: ["in·R", "Ideas that trigger it", "input", "What the model is about to say when it's driven.", "Distinctive ideas that trigger it"],
  write_S: ["out·S", "Words it acts like", "output", "Input tokens its push looks like to later layers.", "Distinctive words it acts like"],
  write_R: ["out·R", "Pushes the model to say", "output", "What its push makes the model say.", "Distinctive words it pushes the model to say"],
  write_orth_R: ["orth·R", "Adds beyond what it reads", "output", "What its push says once its read is taken out.", "Distinctively adds beyond what it reads"],
  write_orth_S: ["orth·S", "Footprints it adds beyond what it reads", "output", "Input tokens its push imitates, its read taken out.", "Distinctive footprints it adds"],
  // A sparse layer's gated shared expert's row, on its neurons.
  shared_R: ["shared·R", "Opens when about to say", "input", "About to say as the shared expert opens.", "Distinctively opens when about to say"],
  shared_R_neg: ["shared·R −", "Closes when about to say", "input", "About to say as the shared expert closes.", "Distinctively closes when about to say"],
  shared_S: ["shared·S", "Opens on", "input", "Tokens that open the shared expert.", "Distinctively opens on"],
  shared_S_neg: ["shared·S −", "Closes on", "input", "Tokens that close the shared expert.", "Distinctively closes on"],
};
/** An OV neuron: its value row (what it carries from where its head looks) and its gate (what opens it). */
const OV: Table = {
  value_S: ["value·S", "Carries", "input", "Tokens it carries from where its head looks.", "Distinctively carries"],
  value_R: ["value·R", "Carries what is about to be said", "input", "About to say where its value comes from.", "Distinctively carries what is about to be said"],
  gate_S: ["gate·S", "Opens on", "input", "Tokens that open its gate.", "Distinctively opens on"],
  gate_R: ["gate·R", "Opens when about to say", "input", "About to say as its gate opens.", "Distinctively opens when about to say"],
  write_S: ["out·S", "Words it acts like", "output", "Input tokens its push looks like to later layers.", "Distinctive words it acts like"],
  write_R: ["out·R", "Pushes the model to say", "output", "What its push makes the model say.", "Distinctive words it pushes the model to say"],
};
/** A QK neuron's key (where its slot is written) and its query (where it is read). */
const QK_KEY: Table = {
  read_S: ["key·S", "Words that make it write", "input", "Input tokens that write its slot.", "Distinctive words that make it write"],
  read_R: ["key·R", "Ideas when it writes", "input", "What the model is about to say as it writes its slot.", "Distinctive ideas when it writes"],
  before_R: ["before·R", "Ideas in the stream", "input", "What the model is about to say where it writes.", "Distinctive ideas in the stream"],
  before_S: ["before·S", "Words that put them there", "input", "Input tokens the stream looks like where it writes.", "Distinctive words that put them there"],
  attn_R: ["attn·R", "Its attention layer writes", "output", "Its whole mixer's write where it writes.", "Its attention layer distinctively writes"],
  attn_S: ["attn·S", "Footprints its attention layer writes", "output", "Tokens its mixer's write imitates there.", "Distinctive footprints its attention layer writes"],
  write_R: ["write·R", "Its writes push the model to say", "output", "What later reads of its slot write, from its writes.", "Its writes distinctively push the model to say"],
  write_S: ["write·S", "Footprints its writes leave", "output", "Tokens later reads of its slot imitate.", "Distinctive footprints its writes leave"],
  pred: ["pred", "The model says next", "output", "What the model guesses next where it writes.", "The model distinctively says next"],
};
const QK_QUERY: Table = {
  read_S: ["query·S", "Words that make it read", "input", "Input tokens that read its slot.", "Distinctive words that make it read"],
  read_R: ["query·R", "Ideas when it reads", "input", "What the model is about to say as it reads its slot.", "Distinctive ideas when it reads"],
  before_R: ["before·R", "Ideas in the stream", "input", "What the model is about to say where it reads.", "Distinctive ideas in the stream"],
  before_S: ["before·S", "Words that put them there", "input", "Input tokens the stream looks like where it reads.", "Distinctive words that put them there"],
  src_R: ["src·R", "Ideas where it was written", "input", "About to say at each read's top writer.", "Distinctive ideas where it was written"],
  src_S: ["src·S", "Words where it was written", "input", "Tokens the stream looks like at each read's top writer.", "Distinctive words where it was written"],
  attn_R: ["attn·R", "Its attention layer writes", "output", "Its whole mixer's write where it reads.", "Its attention layer distinctively writes"],
  attn_S: ["attn·S", "Footprints its attention layer writes", "output", "Tokens its mixer's write imitates there.", "Distinctive footprints its attention layer writes"],
  write_R: ["write·R", "Reading it pushes the model to say", "output", "What its reads write, through the output projection.", "Reading it distinctively pushes the model to say"],
  write_S: ["write·S", "Footprints reading it leaves", "output", "Tokens its reads' write imitates.", "Distinctive footprints reading it leaves"],
  pred: ["pred", "The model says next", "output", "What the model guesses next where it reads.", "The model distinctively says next"],
};
/** A K neuron (what a position offers to be found by) and a Q neuron (what a position looks for). Neither writes by
 * itself: its write is that of the OV neurons its matches feed. */
const MATCHED: Table = {
  write_R: ["write·R", "Its matches push the model to say", "output", "What the OV neurons it feeds write.", "Its matches distinctively push the model to say"],
  write_S: ["write·S", "Footprints its matches leave", "output", "Tokens the write of its matches imitates.", "Distinctive footprints its matches leave"],
};
const K: Table = {
  read_S: ["key·S", "Words that trigger it", "input", "Input tokens that drive its key.", "Distinctive words that trigger it"],
  read_R: ["key·R", "Ideas that trigger it", "input", "What the model is about to say when its key is driven.", "Distinctive ideas that trigger it"],
  ...MATCHED,
};
const Q: Table = {
  read_S: ["query·S", "Words that trigger it", "input", "Input tokens that drive its query.", "Distinctive words that trigger it"],
  read_R: ["query·R", "Ideas that trigger it", "input", "What the model is about to say when its query is driven.", "Distinctive ideas that trigger it"],
  ...MATCHED,
};
const HEAD: Table = {
  ov_R: ["OV·R", "Copies", "output", "What it makes the model say, reading each token.", "Distinctively copies"],
  ov_R_neg: ["OV·R −", "Suppresses", "output", "What it pushes the model away from saying.", "Distinctively suppresses"],
  ov_S: ["OV·S", "Copies the footprint of", "output", "Tokens its write makes look present.", "Distinctively copies the footprint of"],
  ov_S_neg: ["OV·S −", "Erases the footprint of", "output", "Tokens whose footprint its write removes.", "Distinctively erases"],
  qk_S: ["QK·S", "Attends to", "input", "Key tokens its queries favour.", "Distinctively attends to"],
  qk_S_neg: ["QK·S −", "Avoids", "input", "Key tokens its queries avoid.", "Distinctively avoids"],
  qk_self_S: ["QK self·S", "Seeks itself", "input", "Tokens that look back for an earlier copy of themselves.", "Distinctively seeks itself"],
  qk_self_R: ["QK self·R", "Seeks what it's about to say", "input", "Tokens it looks back for when about to say them.", "Distinctively seeks what it's about to say"],
  beta_R: ["β·R", "Writes harder when about to say", "input", "About to say as it writes harder.", "Distinctively writes harder when about to say"],
  beta_R_neg: ["β·R −", "Holds back writing when about to say", "input", "About to say as it writes less.", "Distinctively holds back writing when about to say"],
  beta_S: ["β·S", "Writes harder on", "input", "Tokens that make it write harder.", "Distinctively writes harder on"],
  beta_S_neg: ["β·S −", "Holds back writing on", "input", "Tokens that make it write less.", "Distinctively holds back writing on"],
  decay_R: ["α·R", "Forgets faster when about to say", "input", "About to say as it forgets faster.", "Distinctively forgets faster when about to say"],
  decay_R_neg: ["α·R −", "Keeps memory when about to say", "input", "About to say as it keeps its memory.", "Distinctively keeps memory when about to say"],
  decay_S: ["α·S", "Forgets faster on", "input", "Tokens that make it forget faster.", "Distinctively forgets faster on"],
  decay_S_neg: ["α·S −", "Keeps memory on", "input", "Tokens that make it keep its memory.", "Distinctively keeps memory on"],
  gate_S: ["gate·S", "Opens on", "input", "Tokens that open its gate.", "Distinctively opens on"],
  gate_R: ["gate·R", "Opens when about to say", "input", "About to say as its gate opens.", "Distinctively opens when about to say"],
  gate_S_neg: ["gate·S −", "Closes on", "input", "Tokens that close its gate.", "Distinctively closes on"],
  gate_R_neg: ["gate·R −", "Closes when about to say", "input", "About to say as its gate closes.", "Distinctively closes when about to say"],
};
const EXPERT: Table = {
  router_S: ["router·S", "Chosen on", "input", "Tokens that get it chosen.", "Distinctively chosen on"],
  router_R: ["router·R", "Chosen when about to say", "input", "About to say where it's chosen.", "Distinctively chosen when about to say"],
  ov_R: ["OV·R", "Copies", "output", "What it makes the model say, reading each token.", "Distinctively copies"],
  ov_R_neg: ["OV·R −", "Suppresses", "output", "What it pushes the model away from saying.", "Distinctively suppresses"],
  ov_S: ["OV·S", "Copies the footprint of", "output", "Tokens its write makes look present.", "Distinctively copies the footprint of"],
  ov_S_neg: ["OV·S −", "Erases the footprint of", "output", "Tokens whose footprint its write removes.", "Distinctively erases"],
  write_R: ["out·R", "It writes", "output", "What its own output makes the model say where it fires.", "It distinctively writes"],
  write_S: ["out·S", "Footprints it writes", "output", "Input tokens its own output imitates where it fires.", "Distinctive footprints it writes"],
};
const TABLES: Record<Site, Table> = { mlp: MLP, ov: OV, qk: QK_QUERY, k: K, q: Q, head: HEAD, expert: EXPERT };
const PEERS: Record<Site, string> = { mlp: "MLP neurons", ov: "OV neurons", qk: "QK neurons", k: "K neurons", q: "Q neurons", head: "heads", expert: "experts" };
const known = new Map<string, LensInfo>();
/** A read's words: whose row it is (`side` tells a QK neuron's key from its query), and its column. */
export function lensOf(site: Site, col: string, side?: "k" | "q"): LensInfo {
  const key = `${site}/${side ?? ""}/${col}`;
  let info = known.get(key);
  if (!info) {
    const distinctive = col.endsWith("_z"), base = distinctive ? col.slice(0, -2) : col;
    const table = site === "qk" && side === "k" ? QK_KEY : TABLES[site];
    const [short, name, lensSide, describe, z] = table[base] ?? STREAM[base];
    const peers = base.startsWith("shared_") ? "routed experts" : `other ${PEERS[site]}`;
    info = distinctive ? { short: `${short} z`, name: z, side: lensSide, describe: `The same, against the layer's ${peers}.` } : { short, name, side: lensSide, describe };
    known.set(key, info);
  }
  return info;
}
