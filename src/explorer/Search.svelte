<script lang="ts">
  import { onMount, tick, untrack } from "svelte";
  import { flip } from "svelte/animate";
  import { FAST, FOREIGN, GLIDE, Icon, LabelText, MorphText, Token, ease, expand, fadeIn, fadeOut, glide, reducedMotion, swell } from "@stdlogits/logprob";
  import { anyMatch, noMatches, useLens } from "./lens.svelte";
  import { go } from "../lib/router.svelte";
  import { TOKEN_LAYER, findId, findLayer, findTokens, findWords, type Found, type Result } from "./search/engine";
  import {
    attnId, attnPoleId, expertId, expertKey, headId, keyHeadId, kqId, kvHeadId, loadAttn, loadAttnWire, loadExpertWire, loadHeadLayer, loadKQ, loadKQPoleWire, loadLayerIndex, loadNeuron, loadPoleWire,
    loadQuery, loadQueryWire, loadTokenIndex, loadVocabulary, loadWords, neuronId, parseRefs, poleId, queryId, queryPoleId, type TokenIndex, type Unit, type UnitRef, type Words,
  } from "../lib/data";
  import { MODELS, bandOf, depthColor, depthColor2 } from "../lib/models";
  import UnitMark from "./UnitMark.svelte";
  import type { Kind } from "./graph/trace";
  import { ensureTerms, termFor, translation } from "../lib/translate.svelte";
  import { keys } from "../lib/keys.svelte";

  // The search under the intro, as wide as the atlas under it: a word finds the neurons, OV neurons, QK
  // neurons, heads and experts whose labels hold it and the kept tokens whose text does, an ID (or a unit's pasted
  // address) opens its unit, and "L8" its layer.
  // The results open below the field as part of the same wash box, and every match lights up on the atlas
  // and in the list (lens.matches) for as long as the query has them; the one looked at (arrowed to or
  // pointed at) is picked out on the atlas too (lens.peek). Each result carries its layer's depth colour and
  // where it sits in depth, and the query is marked in its title. A word with nothing close is matched
  // within a typo (≈), and a query that finds nothing offers what it might mean. Focus on an empty field
  // shows the recent searches. The word index (about 1–2 MB) loads on first hover or focus; each word's units
  // are read from it by range as it is asked for, and a result's title, if it isn't among the easiest, as it shows.
  // As the query changes, what stays glides to its new place, what goes fades, and what comes rises; a result
  // looked at for a moment starts loading its unit, so it opens with its evidence already there.
  const lens = useLens();
  const SHOWN = 10;
  /** The mark a result's unit has in the connections graph (a token has none: it keeps the depth chip). */
  const KIND: Record<Unit, Kind | "token" | "kn" | "qn"> = { neurons: "neuron", heads: "head", attn: "attn", query: "query", kn: "kn", qn: "qn", experts: "expert", tokens: "token" };
  const MOST = 50;
  const RECENT = 6;
  const RECENT_KEY = "neuron-lens:recent-searches";

  let query = $state("");
  /** The query as last run (typing settles for 70 ms first). */
  let asked = $state("");
  let open = $state(false);
  let active = $state(-1);
  let data = $state.raw<{ model: string; words: Words } | null>(null);
  let loading = $state(false);
  /** The word index didn't load. */
  let failed = $state(false);
  /** The query whose words' units didn't load, and how many times the viewer has asked to try again. */
  let missed = $state<string | null>(null);
  let attempt = $state(0);
  /** Enter pressed before the query's results were in: chosen once they are. */
  let enterFor = $state<string | null>(null);
  /** Focus arrived from the keyboard (Tab or /): the ring shows. */
  let keyboard = $state(false);
  let input: HTMLInputElement | undefined = $state();
  let root: HTMLElement | undefined = $state();
  // Random stands beside the examples only where both fit one line (the markup's .under).
  let room = $state(0);
  let tryNeed = $state(0);
  let randomNeed = $state(0);
  const randomFits = $derived(room > 0 && tryNeed > 0 && tryNeed + 16 + randomNeed <= room);
  /** The examples' row opening or closing with its model: by a share of whatever height it has, since Random joins it
   * a frame after it opens (once measured) and a height taken at the start would end a row short. */
  function unfold(_node: Element) {
    if (reducedMotion()) return { duration: FAST, css: (t: number) => `opacity: ${t}` };
    return { duration: GLIDE, easing: ease, css: (t: number) => `overflow: hidden; grid-template-rows: ${t}fr; opacity: ${t}` };
  }
  // The whole prompt where it fits the field (about 520 px with the field's padding), a shorter one where it would be cut.
  const placeholder = $derived(room > 0 && room < 520 ? "Search words, IDs or layers" : "Search a word, an ID like L33 12225, or a layer like L8");
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pointerDown = false;
  /** How many results show, and which kind. */
  let limit = $state(SHOWN);
  let kind = $state<"all" | Unit>("all");
  /** The model's kept tokens and their text, for finding tokens (read with the word index). */
  let vocab = $state.raw<{ model: string; list: string[]; index: TokenIndex } | null>(null);
  let recent = $state<string[]>([]);

  const id = $props.id();
  const listId = `${id}-results`;
  const optionId = (i: number) => `${id}-option-${i}`;

  function warm() {
    if (data?.model === lens.modelId || loading) return;
    const model = lens.modelId;
    loading = true;
    failed = false;
    loadWords(model).then(
      (words) => { if (lens.modelId === model) data = { model, words }; },
      () => { if (lens.modelId === model) failed = true; },
    ).finally(() => { if (lens.modelId === model) loading = false; });
    if (vocab?.model !== model && lens.index?.id === model && lens.index.tokens) {
      Promise.all([loadVocabulary(model), loadTokenIndex(model)]).then(([list, index]) => { if (lens.modelId === model) vocab = { model, list, index }; }, () => {});
    }
  }

  // Another model: its own word index, and a fresh field.
  $effect(() => {
    void lens.modelId;
    untrack(() => {
      clearTimeout(timer);
      query = asked = "";
      open = false;
      loading = false;
      failed = false;
      if (data && data.model !== lens.modelId) data = null;
    });
  });

  const foreign = $derived(FOREIGN.test(asked));
  // A word in another script is also looked up in its English, which needs the terms.
  $effect(() => { if (foreign) void ensureTerms(); });

  /** What the query found, and the query it is for: while the next is read, the last stays. */
  let answer = $state.raw<{ text: string; found: Found } | null>(null);
  $effect(() => {
    const text = asked.trim();
    const index = lens.index?.id === lens.modelId ? lens.index : null;
    const model = lens.model;
    if (!text || !index) { answer = null; return; }
    const byId = findId(text, model, index, lens.heads);
    if (byId) { answer = { text, found: byId }; return; }
    const layer = findLayer(text, model);
    if (layer !== null) { answer = { text, found: { results: [], matches: noMatches(), byId: false, terms: [], layer } }; return; }
    if (data?.model !== lens.modelId) return;
    void attempt;
    let live = true;
    findWords(text, model, index, lens.heads, data.words, foreign ? translation.terms : null).then(
      (found) => { if (live) { answer = { text, found }; if (missed === text) missed = null; } },
      () => { if (live) missed = text; },
    );
    return () => { live = false; };
  });
  /** This query's reads failed: it shows that, not the last query's results. */
  const lost = $derived(failed || (missed !== null && missed === asked.trim()));
  /** Null while what the query needs is still loading. */
  const found = $derived(answer && asked.trim() && !(missed !== null && missed === asked.trim()) ? answer.found : null);
  /** The kept tokens the query's text is in (none for an ID or a layer). */
  const tokens = $derived(found && !found.byId && found.layer === undefined && vocab?.model === lens.modelId ? findTokens(asked, vocab.list, vocab.index) : null);
  /** The units first, then the tokens; on the tokens' own tab, the tokens first. */
  const results = $derived.by(() => {
    const units = found?.results ?? [], toks = tokens?.results ?? [];
    return lens.unit === "tokens" ? [...toks, ...units] : [...units, ...toks];
  });
  /** Titles read for results outside the easiest, by model, kind, unit and side (an MLP neuron and an OV neuron of a
   * layer can share a number). */
  let titles = $state.raw<Record<string, string>>({});
  const titleKey = (r: Result) => `${lens.modelId}:${r.unit}:${r.layer}:${r.index}:${r.side}`;
  const titleOf = (r: Result) => r.title || titles[titleKey(r)] || "";
  /** The kinds the results hold, with how many of each, in the order the tabs have them. */
  const KINDS: [Unit, string][] = [["neurons", "MLP neurons"], ["attn", "OV neurons"], ["query", "QK neurons"], ["kn", "K neurons"], ["qn", "Q neurons"], ["heads", "Heads"], ["experts", "Experts"], ["tokens", "Tokens"]];
  /** A result's kind among the chips: a QK head is a head, and so is a key-value head. */
  const kindOf = (r: Result): Unit => (r.keyHead || r.kvHead ? "heads" : r.unit);
  const kinds = $derived(KINDS.map(([unit, label]) => [unit, label, results.filter((r) => kindOf(r) === unit).length] as const).filter(([, , n]) => n > 0));
  const kept = $derived(kind === "all" ? results : results.filter((r) => kindOf(r) === kind));
  const settled = $derived((answer !== null && answer.text === asked.trim()) || lost);
  // A new query starts at the top, with every kind and the first ten.
  $effect(() => { void asked; untrack(() => { limit = SHOWN; kind = "all"; }); });

  /** What the list holds: the layer an "L8" names, the results, or with an empty field the recent searches. */
  type Row = { kind: "layer"; layer: number } | { kind: "unit"; r: Result } | { kind: "recent"; text: string };
  const rows = $derived.by<Row[]>(() => {
    if (!query.trim()) return recent.map((text) => ({ kind: "recent" as const, text }));
    const out: Row[] = [];
    if (found?.layer !== undefined) out.push({ kind: "layer", layer: found.layer });
    for (const r of kept.slice(0, limit)) out.push({ kind: "unit", r });
    return out;
  });

  // A title the results don't carry (a neuron outside the easiest, an OV neuron, a QK neuron, an expert): from
  // its record.
  $effect(() => {
    const model = lens.modelId, info = lens.model;
    const perLayer = lens.index?.id === model ? lens.index.ov?.perLayer ?? info.attn ?? 1 : info.attn ?? 1;
    const perQuery = lens.index?.id === model ? lens.index.qk?.perLayer ?? info.query ?? 1 : info.query ?? 1;
    const perKQ = (kind: "kn" | "qn") => (lens.index?.id === model ? lens.index[kind === "kn" ? "k" : "q"]?.perLayer : undefined) ?? info[kind] ?? 1;
    for (const row of rows) {
      if (row.kind !== "unit" || row.r.title || row.r.keyHead || row.r.kvHead || titleKey(row.r) in titles) continue;
      const r = row.r, sign = r.side === 1 ? -1 : 1;
      const wire = r.unit === "kn" || r.unit === "qn" ? loadKQPoleWire(model, r.unit, poleId(perKQ(r.unit), r.layer, r.index, sign))
        : r.unit === "neurons" ? loadPoleWire(model, poleId(info.mlp, r.layer, r.index, sign))
        : r.unit === "attn" ? loadAttnWire(model, attnPoleId(perLayer, r.layer, r.index, sign))
        : r.unit === "query" ? loadQueryWire(model, queryPoleId(perQuery, r.layer, r.index, sign))
        : r.unit === "experts" ? loadExpertWire(model, expertKey(info.experts ?? 1, r.layer, r.index)) : null;
      if (!wire) continue;
      const key = titleKey(r);
      // A record that doesn't load leaves the row's title empty ("Open"), not asked for again with every other title.
      wire.then((w) => { titles = { ...titles, [key]: w.title }; }, () => { titles = { ...titles, [key]: "" }; });
    }
  });

  // Every match lights up across the explorer while the query has any; none once it clears.
  $effect(() => {
    const matches = found ? { ...found.matches, tokens: tokens?.lit ?? new Set<number>() } : null;
    untrack(() => {
      active = rows.length && (matches || found?.layer !== undefined) ? 0 : -1;
      const empty = !anyMatch(lens.matches);
      if (!matches) { if (!empty) lens.matches = noMatches(); return; }
      if (empty && !anyMatch(matches)) return;
      lens.matches = { ...matches, from: results.find((r) => r.layer !== TOKEN_LAYER)?.layer };
    });
  });

  const recentShown = $derived(open && !query.trim() && recent.length > 0);
  const waiting = $derived(asked.trim() !== "" && !settled && loading);
  // While the next query's units are read, the last query's results stay up rather than the panel closing between them.
  const panel = $derived(recentShown || (open && query.trim() !== "" && asked.trim() !== "" && (settled || waiting || answer !== null)));
  // The result looked at, picked out on the atlas; nothing once the panel closes.
  $effect(() => {
    const row = panel && active >= 0 ? rows[active] : undefined;
    const next = row?.kind === "unit" ? { unit: row.r.unit, layer: row.r.layer, index: row.r.keyHead ? row.r.index * (lens.model.queryWidth ?? 0) : row.r.kvHead ? row.r.index * (lens.model.kqWidth ?? 0) : row.r.index } : row?.kind === "layer" ? { unit: lens.unit, layer: row.layer, index: -1 } : null;
    untrack(() => {
      const was = lens.peek;
      if (was?.unit === next?.unit && was?.layer === next?.layer && was?.index === next?.index) return;
      lens.peek = next;
    });
  });
  $effect(() => () => { lens.peek = null; });
  // A result looked at for a moment (not just passed over): its unit's detail and its layer's list, ahead of a choice.
  $effect(() => {
    const row = panel && active >= 0 ? rows[active] : undefined;
    if (row?.kind !== "unit") return;
    const { unit, layer, index, kvHead } = row.r;
    const model = lens.modelId;
    const wait = setTimeout(() => {
      const quiet = () => {};
      if (unit === "heads") loadHeadLayer(model, layer).catch(quiet);
      else if (unit === "attn") loadAttn(model, layer, index).catch(quiet);
      else if (unit === "query") loadQuery(model, layer, index).catch(quiet);
      else if ((unit === "kn" || unit === "qn") && !kvHead) loadKQ(model, unit, layer, index).catch(quiet);
      else if (unit === "neurons") { loadNeuron(model, layer, index).catch(quiet); loadLayerIndex(model, layer).catch(quiet); }
    }, 180);
    return () => clearTimeout(wait);
  });
  /** The rows glide to a new order (instantly under reduced motion). */
  const move = (node: Element, places: { from: DOMRect; to: DOMRect }) => flip(node, places, { duration: reducedMotion() ? 0 : GLIDE, easing: ease });
  // The sliding wash under the chosen row is placed from where rows are as they start to glide: place it again once they land.
  $effect(() => {
    void rows;
    const node = list;
    if (!node) return;
    const settle = setTimeout(() => node.toggleAttribute("data-landed"), GLIDE + 20);
    return () => clearTimeout(settle);
  });

  const status = $derived(
    !asked.trim() || !settled ? ""
    : lost && !found ? "Search didn't load."
    : found?.layer !== undefined ? `Layer ${found.layer}.`
    : !results.length ? `No match for “${asked.trim()}”.${found?.suggestion ? ` Did you mean ${found.suggestion}?` : ""}`
    : results.length === 1 && !found?.more ? "1 match." : `${results.length.toLocaleString("en-US")}${found?.more ? "+" : ""} matches.`,
  );

  function changed() {
    open = true;
    enterFor = null;
    clearTimeout(timer);
    if (!query.trim()) { asked = ""; return; }
    warm();
    timer = setTimeout(() => (asked = query), 70);
  }

  function clear() {
    clearTimeout(timer);
    query = asked = "";
    open = false;
    input?.focus();
  }

  function idOf(r: Result) {
    return r.unit === "tokens" ? `t${r.index}` : r.keyHead ? keyHeadId(r.layer, r.index) : r.kvHead ? kvHeadId(r.layer, r.index) : r.unit === "heads" ? headId(lens.model, r.layer, r.index)
      : r.unit === "kn" || r.unit === "qn" ? kqId(r.unit, r.layer, r.index)
      : (r.unit === "attn" ? attnId : r.unit === "query" ? queryId : r.unit === "experts" ? expertId : neuronId)(r.layer, r.index);
  }
  /** A key-value head's own address, in a model (this one's by default): its K neurons in it. */
  const kvHeadHref = (layer: number, head: number, model = lens.modelId) => lens.hrefFor({ model, unit: "kn", layer, index: head * (MODELS[model].kqWidth ?? 0), group: true, kvHead: true });
  // (A QK head has no page of its own: its address opens its QK neurons in it. A key-value head's opens its K neurons.)
  const hrefOf = (r: Result) => (r.keyHead ? lens.keyHeadHref(r.layer, r.index) : r.kvHead ? kvHeadHref(r.layer, r.index) : lens.unitHref(r.unit, r.layer, r.index));
  /** What an ID names, as a result to open. */
  const refResult = (ref: UnitRef): Result => ({ unit: ref.unit, layer: ref.layer, index: ref.index, side: ref.unit === "heads" || ref.keyHead || ref.kvHead ? 2 : 0, title: "", matched: "", score: 1, ...(ref.keyHead ? { keyHead: true } : {}), ...(ref.kvHead ? { kvHead: true } : {}) });
  /** The address of what an ID names in another model, pasted whole (a QK head's in that model's key head width). */
  const refHref = (ref: UnitRef) => ref.keyHead
    ? lens.hrefFor({ model: ref.model, unit: "query", layer: ref.layer, index: ref.index * (MODELS[ref.model ?? lens.modelId].queryWidth ?? 0), group: true, keyHead: true })
    : ref.kvHead ? kvHeadHref(ref.layer, ref.index, ref.model ?? lens.modelId)
    : lens.hrefFor({ model: ref.model, unit: ref.unit, layer: ref.layer, index: ref.index, group: false });

  // ---------- recent searches: kept in this browser only, and gone without complaint where storage is off

  function readRecent(): string[] {
    try {
      const stored = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
      return Array.isArray(stored) ? stored.filter((x): x is string => typeof x === "string").slice(0, RECENT) : [];
    } catch { return []; }
  }
  function writeRecent(list: string[]) {
    recent = list;
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(list)); } catch { /* storage off: this visit only */ }
  }
  function remember(text: string) {
    const t = text.trim();
    if (!t) return;
    writeRecent([t, ...recent.filter((x) => x.toLowerCase() !== t.toLowerCase())].slice(0, RECENT));
  }
  function forget(text: string) {
    writeRecent(recent.filter((x) => x !== text));
    input?.focus();
  }
  onMount(() => { recent = readRecent(); });

  /** Bring the layer's panes into view if they aren't, aiming for where they'll be once the panel has closed. */
  function reveal() {
    const shrink = panelNode?.offsetHeight ?? 0;
    open = false;
    requestAnimationFrame(() => {
      const panes = document.getElementById("layer");
      if (!panes) return;
      const margin = parseFloat(getComputedStyle(panes).scrollMarginTop) || 0;
      const top = panes.getBoundingClientRect().top - shrink;
      if (top >= margin && top < window.innerHeight * 0.4) return;
      window.scrollTo({ top: window.scrollY + top - margin, behavior: reducedMotion() ? "auto" : "smooth" });
    });
  }
  /** Open a unit, then bring its layer's panes into view. */
  function choose(r: Result) {
    remember(query);
    if (r.keyHead || r.kvHead) go(hrefOf(r));
    else lens.open(r.unit, r.layer, r.index);
    reveal();
  }
  function pick(row: Row, event?: MouseEvent) {
    if (row.kind === "recent") { run(row.text); return; }
    if (row.kind === "layer") { remember(query); lens.setLayer(row.layer); reveal(); return; }
    // ⌘/ctrl/shift-click: a new tab, the list left as it is.
    if (event && (event.metaKey || event.ctrlKey || event.shiftKey)) { window.open(hrefOf(row.r), "_blank", "noopener"); return; }
    choose(row.r);
  }
  /** Search for this at once (a recent search, a suggestion, an example). */
  function run(text: string) {
    clearTimeout(timer);
    query = asked = text;
    open = true;
    warm();
    if (!matchMedia("(pointer: coarse)").matches) input?.focus({ preventScroll: true });
  }

  function key(event: KeyboardEvent) {
    // A key that composes text (pinyin, kana) belongs to the input method, Enter included.
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!open) { open = true; return; }
      if (rows.length) active = Math.min(rows.length - 1, active + 1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (rows.length) active = Math.max(0, active - 1);
    } else if (event.key === "Home" && panel && rows.length && event.ctrlKey) {
      event.preventDefault();
      active = 0;
    } else if (event.key === "End" && panel && rows.length && event.ctrlKey) {
      event.preventDefault();
      active = rows.length - 1;
    } else if (event.key === "Enter") {
      // An ID opens at once, without waiting for the list; one that names two (only case tells them apart) opens the
      // first, the one the case typed names, as the list shows both.
      const ref = parseRefs(query, lens.model)[0];
      if (ref?.model) { event.preventDefault(); remember(query); go(refHref(ref)); reveal(); return; }
      if (ref) { event.preventDefault(); choose(refResult(ref)); return; }
      // Results still the last query's: run this one now, and choose once its results are in.
      if (query.trim() && answer?.text !== query.trim() && !lost) {
        event.preventDefault();
        clearTimeout(timer);
        asked = query;
        enterFor = query.trim();
        return;
      }
      if (panel && rows[active]) {
        event.preventDefault();
        const row = rows[active];
        if ((event.metaKey || event.ctrlKey) && row.kind === "unit") window.open(hrefOf(row.r), "_blank", "noopener");
        else pick(row);
      }
    } else if (event.key === "Escape") {
      if (panel) { event.preventDefault(); open = false; }
      else if (query) { event.preventDefault(); clear(); }
    }
  }

  $effect(() => {
    if (enterFor === null || !settled || answer?.text !== enterFor) return;
    untrack(() => {
      enterFor = null;
      const row = rows[active] ?? rows[0];
      if (row && panel) pick(row);
    });
  });

  /** Somewhere new: a unit at random, among the curated neurons and every head alike, never the one open now. */
  function random() {
    const index = lens.index?.id === lens.modelId ? lens.index : null;
    const neurons = index?.neurons ?? [];
    const heads = lens.heads ?? [];
    const total = neurons.length + heads.length;
    if (!total) return;
    for (let tries = 0; tries < 8; tries += 1) {
      const at = Math.floor(Math.random() * total);
      const [unit, layer, index_] = at < neurons.length ? ["neurons", neurons[at][0], neurons[at][1]] as const : ["heads", heads[at - neurons.length][0], heads[at - neurons.length][1]] as const;
      if (unit === lens.unit && layer === lens.layer && index_ === lens.selected && tries < 7) continue;
      lens.open(unit, layer, index_);
      reveal();
      return;
    }
  }
  // "r" opens one from anywhere, unless typing.
  $effect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "r" || event.metaKey || event.ctrlKey || event.altKey || lens.graphOpen) return;
      if ((event.target as HTMLElement | null)?.closest("input, textarea, select, [contenteditable]:not([contenteditable='false'])")) return;
      event.preventDefault();
      random();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  function tryExample(text: string) {
    const ref = parseRefs(text, lens.model)[0];
    if (ref && !ref.model) { clearTimeout(timer); query = asked = text; choose(refResult(ref)); return; }
    run(text);
  }

  // "/" finds the search from anywhere, unless typing somewhere else.
  $effect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable]:not([contenteditable='false'])")) return;
      event.preventDefault();
      keyboard = true;
      input?.focus();
      input?.select();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });
  // A press anywhere else puts the results away (the query and the atlas's matches stay).
  $effect(() => {
    if (!panel) return;
    const away = (event: PointerEvent) => { if (root && !root.contains(event.target as Node)) open = false; };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  });

  // The panel follows its content's height as results come and go.
  let panelNode: HTMLElement | undefined = $state();
  function follow(node: HTMLElement) {
    const inner = node.firstElementChild as HTMLElement;
    let first = true;
    const size = () => {
      if (first) { node.style.transition = "none"; void node.offsetHeight; }
      node.style.height = `${inner.offsetHeight}px`;
      if (first) { void node.offsetHeight; node.style.transition = ""; first = false; }
    };
    const observer = new ResizeObserver(size);
    observer.observe(inner);
    size();
    return { destroy: () => observer.disconnect() };
  }

  // ---------- marking the query in the titles, with the browser's highlights: the titles stay LabelText, whose
  // foreign terms keep their tips, and nothing is wrapped. Where highlights aren't supported, nothing is marked.
  const HIGHLIGHT = "search-terms";
  let list: HTMLElement | undefined = $state();
  const pattern = $derived.by(() => {
    const terms = found?.terms ?? [];
    if (!terms.length) return null;
    const escape = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    // A word of three letters or more marks the whole word it begins (a stem marks "animals" from "anim");
    // a shorter one only where it stands alone.
    const long = terms.filter((t) => t.length >= 3).map(escape);
    const short = terms.filter((t) => t.length < 3).map(escape);
    const parts: string[] = [];
    if (long.length) parts.push(`(?:${long.join("|")})[\\p{L}\\p{N}]*`);
    if (short.length) parts.push(`(?<![\\p{L}\\p{N}])(?:${short.join("|")})(?![\\p{L}\\p{N}])`);
    try { return new RegExp(parts.join("|"), "giu"); } catch { return null; }
  });
  $effect(() => {
    const re = pattern;
    const node = list;
    void rows;
    if (typeof CSS === "undefined" || !("highlights" in CSS)) return;
    const highlights = (CSS as unknown as { highlights: Map<string, unknown> }).highlights;
    const Made = (window as unknown as { Highlight?: new (...ranges: Range[]) => unknown }).Highlight;
    if (!re || !node || !Made) { highlights.delete(HIGHLIGHT); return; }
    let cancelled = false;
    // After the rows (and their LabelText) are in place.
    void tick().then(() => {
      if (cancelled) return;
      const ranges: Range[] = [];
      for (const title of node.querySelectorAll(".title")) {
        const walker = document.createTreeWalker(title, NodeFilter.SHOW_TEXT);
        for (let text = walker.nextNode() as Text | null; text; text = walker.nextNode() as Text | null) {
          re.lastIndex = 0;
          for (const m of text.data.matchAll(re)) {
            if (!m[0]) continue;
            const range = document.createRange();
            range.setStart(text, m.index!);
            range.setEnd(text, m.index! + m[0].length);
            ranges.push(range);
          }
        }
      }
      highlights.set(HIGHLIGHT, new Made(...ranges));
    });
    return () => { cancelled = true; highlights.delete(HIGHLIGHT); };
  });

  const exampleLang = (text: string) => termFor(text)?.[2] || (FOREIGN.test(text) && /\p{Script=Han}/u.test(text) ? "zh" : undefined);
  const matchLang = (text: string) => (FOREIGN.test(text) ? termFor(text)?.[2] || undefined : undefined);
  const last = $derived(lens.model.layers - 1);
  /** The count in the field once the panel is put away, so the lit atlas still says what lit it. */
  const tally = $derived(!panel && asked.trim() && results.length ? (results.length === 1 && !found?.more ? "1 match" : `${results.length.toLocaleString("en-US")}${found?.more ? "+" : ""} matches`) : "");
  const nearOnly = $derived(results.length > 0 && results.every((r) => r.fuzzy));
</script>

<div class="search" role="search" bind:this={root} onpointerenter={warm}>
  <div class="box" class:keyboard class:open={panel}>
    <div class="field">
      <span class="glass"><Icon name="search" size={18} /></span>
      <input
        bind:this={input}
        bind:value={query}
        type="search"
        role="combobox"
        aria-label="Search"
        aria-autocomplete="list"
        aria-expanded={panel}
        aria-controls={panel && rows.length && !waiting ? listId : undefined}
        aria-activedescendant={panel && active >= 0 && rows[active] ? optionId(active) : undefined}
        {placeholder}
        autocomplete="off"
        spellcheck="false"
        enterkeyhint="search"
        style:padding-right={tally ? "160px" : query || keys.on ? "48px" : "16px"}
        oninput={changed}
        onpointerdown={() => { pointerDown = true; open = true; }}
        onfocus={() => { keyboard = keyboard || !pointerDown; pointerDown = false; open = true; warm(); }}
        onblur={() => (keyboard = false)}
        onkeydown={key}
      />
      <span class="end">
        {#if tally}<button type="button" class="tally meta" in:swell out:fadeOut onclick={() => { open = true; input?.focus(); }}><MorphText text={tally} /></button>{/if}
        {#if query}
          <button type="button" class="clear" aria-label="Clear the search" in:swell onclick={clear}><Icon name="close" size={16} /></button>
        {:else if keys.on}
          <kbd aria-hidden="true" in:swell>/</kbd>
        {/if}
      </span>
    </div>
    {#if panel}
      <div class="panel" bind:this={panelNode} use:follow transition:expand>
        <div class="inner">
          {#if recentShown}
            <p class="head meta">Recent</p>
          {:else if kinds.length > 1 && !found?.byId}
            <div class="kinds-wrap" transition:expand>
              <div class="kinds" role="group" aria-label="Show" use:glide>
                {#each [["all", "All", results.length] as const, ...kinds] as [value, label, n] (value)}
                  <button type="button" class="kind" aria-pressed={kind === value} onmousedown={(event) => event.preventDefault()} onclick={() => { kind = value; limit = SHOWN; active = 0; }}>{label} <span class="n"><MorphText text={n.toLocaleString("en-US")} /></span></button>
                {/each}
              </div>
            </div>
          {/if}
          {#if nearOnly && found?.suggestion}
            <p class="near" transition:expand>Close matches for “{asked.trim()}”. Did you mean <button type="button" class="prose-link" onmousedown={(event) => event.preventDefault()} onclick={() => run(found!.suggestion!)}>{found.suggestion}</button>?</p>
          {/if}
          {#if found?.partial && !nearOnly}
            <p class="near" transition:expand>Nothing matches every word of “{asked.trim()}”; these match some.</p>
          {/if}
          {#if waiting}
            <p class="none">Loading the search…</p>
          {:else if rows.length}
            <div class="list" role="listbox" id={listId} aria-label={recentShown ? "Recent searches" : "Matches"} bind:this={list} use:glide>
              {#each rows as row, i (row.kind === "unit" ? `${row.r.keyHead ? "key" : row.r.kvHead ? "kv" : row.r.unit}:${row.r.layer}:${row.r.index}` : row.kind === "layer" ? `layer:${row.layer}` : `recent:${row.text}`)}
                <!-- Keys reach an option through the field (aria-activedescendant), never by focusing it. -->
                <!-- svelte-ignore a11y_click_events_have_key_events -->
                <div
                  class="option rise"
                  animate:move
                  out:fadeOut
                  class:recent={row.kind === "recent"}
                  role="option"
                  id={optionId(i)}
                  aria-selected={i === active}
                  tabindex="-1"
                  style:--i={i % SHOWN}
                  style:--c={row.kind === "unit" ? (row.r.unit === "tokens" ? "var(--tint)" : (row.r.unit === "kn" || row.r.unit === "qn" ? depthColor2 : depthColor)(lens.model, row.r.layer)) : row.kind === "layer" ? depthColor(lens.model, row.layer) : undefined}
                  onmousedown={(event) => event.preventDefault()}
                  onpointermove={() => (active = i)}
                  onclick={(event) => pick(row, event)}
                  onauxclick={(event) => { if (event.button === 1 && row.kind === "unit") window.open(hrefOf(row.r), "_blank", "noopener"); }}
                >
                  {#if row.kind === "recent"}
                    <span class="id"><Icon name="search" size={14} /></span>
                    <span class="title">{row.text}</span>
                    <button type="button" class="forget" aria-label={`Forget “${row.text}”`} onmousedown={(event) => event.preventDefault()} onclick={(event) => { event.stopPropagation(); forget(row.text); }}><Icon name="close" size={14} /></button>
                  {:else if row.kind === "layer"}
                    <span class="id"><i class="swatch"></i>L{row.layer}</span>
                    <span class="title">Layer {row.layer} <span class="dim">· {bandOf(lens.model, row.layer).name}</span></span>
                    <span class="match"></span>
                    <span class="depth" aria-hidden="true" style:--at={row.layer / Math.max(1, last)}><i></i></span>
                  {:else}
                    {@const r = row.r}
                    <span class="id"><UnitMark kind={KIND[kindOf(r)]} color="var(--c)" />{idOf(r)}{#if r.side !== 2}{" "}<span class="sign" aria-label={r.side === 0 ? "plus side" : "minus side"}>{r.side === 0 ? "+" : "−"}</span>{/if}</span>
                    {@const title = titleOf(r)}
                    {#if r.unit === "tokens"}
                      <span class="title"><Token token={title} /></span>
                      <span class="match"></span>
                      <span class="depth none" aria-hidden="true"></span>
                    {:else}
                      <span class="title" class:dim={!title}>{#if title}<LabelText text={title} lent={!!lens.model.labelsFrom && (r.unit === "neurons" || r.unit === "heads")} />{:else if r.keyHead}QK head{:else if r.kvHead}KV head{:else if r.unit === "heads" || titleKey(r) in titles}Open{:else}&nbsp;{/if}</span>
                      <span class="match" class:fuzzy={r.fuzzy} lang={matchLang(r.matched)}>{#if r.matched}{r.fuzzy ? "≈ " : ""}{r.matched}{/if}</span>
                      <span class="depth" aria-hidden="true" style:--at={r.layer / Math.max(1, last)}><i></i></span>
                    {/if}
                  {/if}
                </div>
              {/each}
            </div>
            {#if !recentShown && kept.length > rows.filter((row) => row.kind === "unit").length}
              <div class="foot">
                <span><MorphText text={`${Math.min(limit, kept.length)} of ${kept.length.toLocaleString("en-US")}`} /></span>
                {#if limit < MOST}<button type="button" class="more" onmousedown={(event) => event.preventDefault()} onclick={() => (limit = Math.min(MOST, limit + SHOWN))}>Show {Math.min(SHOWN, kept.length - limit)} more</button>{/if}
              </div>
            {/if}
          {:else}
            <p class="none">
              {#if lost && !found}Search didn't load. <button type="button" class="prose-link" onclick={() => { failed = false; missed = null; attempt += 1; warm(); }}>Try again</button>
              {:else if found?.suggestion}No match for “{asked.trim()}”. Did you mean <button type="button" class="prose-link" onmousedown={(event) => event.preventDefault()} onclick={() => run(found!.suggestion!)}>{found.suggestion}</button>?
              {:else}No match. Try another word, an ID like L33 12225, or a layer like L8.{/if}
            </p>
          {/if}
        </div>
      </div>
    {/if}
  </div>
  <!-- The width there is, for Random and the field's prompt. -->
  <div class="room" aria-hidden="true" bind:clientWidth={room}></div>
  {#if lens.model.examples.length}
    <!-- Only two models have examples: the row opens and closes with them, folded together with the gap above it, so
         what is under the search glides to its place rather than jumping a row. -->
    <div class="fold" transition:unfold>
      <div class="folded">
        <div class="under">
          <p class="try">
            <span>Try</span>
            {#each lens.model.examples as example, i (example)}
              {#if i}<span class="dot" aria-hidden="true">·</span>{/if}<button type="button" class="prose-link" lang={exampleLang(example)} onclick={() => tryExample(example)}>{example}</button>
            {/each}
          </p>
          {#if randomFits}<button type="button" class="random" data-tip={keys.on ? "r" : undefined} disabled={!lens.index && !lens.heads} onclick={random} in:fadeIn>Random</button>{/if}
        </div>
      </div>
    </div>
    <!-- The examples' and Random's widths, measured unseen (as ModelPicker.svelte does). -->
    <div class="ruler" aria-hidden="true" inert>
      <p class="try" bind:clientWidth={tryNeed}><span>Try</span>{#each lens.model.examples as example, i (example)}{#if i}<span class="dot">·</span>{/if}<span lang={exampleLang(example)}>{example}</span>{/each}</p>
      <span class="random" bind:clientWidth={randomNeed}>Random</span>
    </div>
  {/if}
  <p class="sr-only" aria-live="polite">{status}</p>
</div>

<style>
  /* A container, so the results lay out by the width the search has (as wide as the atlas). */
  .search { container: search / inline-size; position: relative; display: grid; min-width: 0; }
  .box { min-width: 0; border-radius: var(--r-box); background: var(--wash); color: var(--ink3); }
  .box.keyboard:focus-within { outline: 2px solid var(--ink); outline-offset: 2px; }
  /* The input spans the whole field, so a press anywhere on it lands in the text. */
  .field { position: relative; height: 48px; transition: color var(--fast) var(--ease); }
  .box:focus-within .field { color: var(--ink); }
  .glass { position: absolute; inset: 0 auto 0 var(--s4); display: grid; place-items: center; pointer-events: none; }
  .end { position: absolute; inset: 0 var(--s2) 0 auto; display: flex; align-items: center; gap: var(--s1); pointer-events: none; }
  .end > * { pointer-events: auto; }
  input {
    display: block;
    width: 100%;
    height: 100%;
    padding: 0 160px 0 46px;
    border-radius: var(--r-box);
    border: 0;
    background: transparent;
    color: var(--ink);
    font: var(--type-body);
    text-overflow: ellipsis;
    outline: none;
    appearance: none;
  }
  input::placeholder { color: var(--ink3); opacity: 1; }
  input::-webkit-search-cancel-button, input::-webkit-search-decoration { appearance: none; }
  kbd { display: grid; place-items: center; min-width: 24px; height: 24px; margin-inline-end: var(--s2); pointer-events: none; padding: 0 var(--s2); border-radius: var(--r-chip); background: var(--paper); color: var(--ink3); font: var(--type-meta); }
  kbd { transition: opacity var(--fast) var(--ease); }
  .box:focus-within kbd { opacity: 0; }
  .tally { height: 28px; padding: 0 var(--s3); border: 0; border-radius: var(--r-pill); background: var(--paper); color: var(--ink2); font-weight: 500; font-variant-numeric: tabular-nums; cursor: pointer; transition: background-color var(--fast) var(--ease), scale var(--fast) var(--ease); }
  .tally:active { scale: 0.97; }
  .clear, .forget {
    flex: none;
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    padding: 0;
    border: 0;
    border-radius: var(--r-pill);
    background: transparent;
    color: var(--ink3);
    cursor: pointer;
    transition: background-color var(--fast) var(--ease), color var(--fast) var(--ease), scale var(--fast) var(--ease);
  }
  .forget { width: 28px; height: 28px; margin-block: -6px; }
  .clear:active, .forget:active { scale: 0.94; }
  @media (hover: hover) { .clear:hover, .forget:hover { background: var(--wash2); color: var(--ink); } .tally:hover { color: var(--ink); } }

  .panel { overflow: hidden; transition: height var(--glide) var(--ease); }
  .inner { display: grid; gap: var(--s1); padding: 0 var(--s1) var(--s1); }
  .head { margin: 0; padding: var(--s1) var(--s3) 0; color: var(--ink3); font: var(--type-head); }
  .kinds-wrap { padding: 0 var(--s2); }
  /* The pressed chip's paper slides from one to the next (Logprob's glide), as a segmented control's does. */
  .kinds { --glide-bg: var(--paper); --glide-radius: var(--r-pill); display: flex; flex-wrap: wrap; gap: var(--s1); }
  .kind { height: 28px; padding: 0 var(--s3); border: 0; border-radius: var(--r-pill); background: transparent; color: var(--ink2); font: var(--type-meta); cursor: pointer; transition: background-color var(--fast) var(--ease), color var(--fast) var(--ease), scale var(--fast) var(--ease); }
  .kind .n { color: var(--ink3); font-variant-numeric: tabular-nums; font-weight: 400; }
  .kind[aria-pressed="true"] { color: var(--ink); }
  .kind:active { scale: 0.97; }
  @media (hover: hover) { .kind:hover { color: var(--ink); } }
  .near { margin: 0; padding: var(--s1) var(--s3); color: var(--ink2); font: var(--type-small); }
  .near button, .none button { padding: 0; border: 0; background: transparent; font: inherit; cursor: pointer; }
  .list { --glide-bg: var(--wash2); --glide-radius: var(--r-col); display: grid; }
  /* ID with its depth colour, the title with the query marked, what it matched, and where it sits in depth. */
  .option {
    display: grid;
    grid-template-columns: 7rem minmax(0, 1fr) minmax(0, max-content) 56px;
    align-items: center;
    gap: var(--s4);
    padding: 10px var(--s3);
    border-radius: var(--r-col);
    color: var(--ink2);
    font: var(--type-small);
    cursor: pointer;
    transition: color var(--fast) var(--ease);
  }
  .option.recent { grid-template-columns: 1.5rem minmax(0, 1fr) auto; }
  .option[aria-selected="true"] { color: var(--ink); }
  .option:active { scale: 0.99; transition: scale var(--fast) var(--ease), color var(--fast) var(--ease); }
  .id { display: inline-flex; align-items: center; gap: var(--s2); color: var(--ink3); font: var(--type-meta); font-variant-numeric: tabular-nums; white-space: nowrap; transition: color var(--fast) var(--ease); }
  .option[aria-selected="true"] .id { color: var(--ink); }
  .swatch { flex: none; width: 10px; height: 6px; border-radius: 2px; background: var(--c); }
  .sign { color: var(--ink3); font-family: var(--display); font-weight: 600; }
  .title { min-width: 0; overflow: hidden; font-weight: 500; text-overflow: ellipsis; white-space: nowrap; }
  .title :global(.label-text) { overflow-wrap: normal; }
  .title :global(.term) { white-space: nowrap; }
  .title.dim, .dim { color: var(--ink3); font-weight: 400; }
  .match { max-width: 18ch; overflow: hidden; color: var(--ink3); font: var(--type-meta); font-weight: 400; text-overflow: ellipsis; white-space: nowrap; }
  .match.fuzzy { font-style: italic; }
  /* Depth: the model's layers as a track, this one's place on it in its colour. */
  .depth { position: relative; height: 4px; border-radius: 2px; background: var(--wash2); }
  .depth.none { background: none; }
  .depth i { position: absolute; top: -1px; left: calc(var(--at) * (100% - 8px)); width: 8px; height: 6px; border-radius: 2px; background: var(--c); }
  .foot { display: flex; align-items: center; justify-content: space-between; gap: var(--s3); padding: var(--s1) var(--s3) var(--s2); color: var(--ink3); font: var(--type-meta); font-weight: 400; }
  .more { height: 28px; padding: 0 var(--s3); border: 0; border-radius: var(--r-pill); background: var(--paper); color: var(--ink); font: var(--type-meta); cursor: pointer; transition: scale var(--fast) var(--ease), background-color var(--fast) var(--ease); }
  .more:active { scale: 0.97; }
  .none { margin: 0; padding: var(--s1) var(--s3) var(--s3); color: var(--ink3); font: var(--type-small); }
  /* The query in the titles: the tint's wash, as a selection is. */
  :global(::highlight(search-terms)) { background-color: color-mix(in oklch, var(--tint) 26%, transparent); color: var(--ink); }

  /* Random keeps to the right of the examples, and only where it fits beside them: on a line of its own (a phone, or a
     model with no examples) it would be a row for one button, and r still finds one from a keyboard. */
  .under { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s2) var(--s4); }
  /* The fold holds the gap between the field and the row as its own (a block of that height over the row), and is a
     grid of one row, so that a share of that row's height opens and closes both. */
  .fold { display: grid; grid-template-rows: 1fr; }
  .folded { min-height: 0; }
  .folded::before { content: ""; display: block; height: var(--space-group); }
  .room { position: absolute; inset: 0 0 auto 0; height: 0; pointer-events: none; }
  .ruler { position: absolute; top: 0; left: 0; width: 0; height: 0; overflow: hidden; visibility: hidden; pointer-events: none; }
  .ruler > * { width: max-content; flex-wrap: nowrap; }
  .ruler .random { display: inline-flex; align-items: center; }
  .random { margin-left: auto; height: 32px; padding: 0 var(--s4); border: 0; border-radius: var(--r-pill); background: var(--wash); color: var(--ink); font: var(--type-control); cursor: pointer; transition: background-color var(--fast) var(--ease), scale var(--fast) var(--ease); }
  .random:active { scale: 0.97; }
  .random:disabled { color: var(--ink3); cursor: default; }
  @media (hover: hover) { .random:hover:not(:disabled) { background: var(--wash2); } }
  .try { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--s1) var(--s2); margin: 0; color: var(--ink3); font: var(--type-small); }
  .try span:first-child { margin-inline-end: var(--s1); }
  .try button { padding: 0; border: 0; background: transparent; font: inherit; cursor: pointer; }
  .dot { color: var(--ink3); }

  /* Narrower: the depth track goes, then what matched; on a phone the title takes a line of its own, two at most. */
  @container search (max-width: 760px) {
    .option { grid-template-columns: 6.5rem minmax(0, 1fr) minmax(0, max-content); }
    .depth { display: none; }
  }
  @container search (max-width: 560px) {
    input { padding-right: 132px; }
    .option { grid-template-columns: minmax(0, 1fr) auto; gap: 2px var(--s3); padding-block: var(--s2); }
    .option.recent { grid-template-columns: 1.5rem minmax(0, 1fr) auto; }
    .option .title { grid-column: 1 / -1; grid-row: 2; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; white-space: normal; }
    .option.recent .title { grid-column: 2; grid-row: 1; display: block; }
    .match { justify-self: end; max-width: 14ch; }
  }
  @media (forced-colors: active) { .option[aria-selected="true"] { outline: 2px solid Highlight; } }
</style>
