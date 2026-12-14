<script lang="ts">
  import type { ModelInfo } from "../../lib/models";
  import { Context, Swap, Token, formatValue, stem } from "@stdlogits/ledger";
  import Basket from "./Basket.svelte";
  import BasketBar from "./BasketBar.svelte";
  import ContextKeys from "./ContextKeys.svelte";
  import Faces from "./Faces.svelte";
  import Facts from "./Facts.svelte";
  import Group from "./Group.svelte";
  import Reads from "./Reads.svelte";
  import { useLens } from "../lens.svelte";
  import { LENSES, percent, type LensRead, type QueryDetail, type QueryPole, type QuerySide } from "../../lib/data";
  import { reading } from "../../lib/reading.svelte";
  import { WEIGHTS_BASKET, agreement, family, nth, oftenFacts, oneOfEach, primaryTokens, readTip, signed, tokenCell, type Fact } from "./evidence";
  import { fit } from "./fit";

  // A query neuron (findings §34): one channel of a Gated DeltaNet's key head, a slot of its memory. Its key writes the
  // slot and its query reads it, so each sign has two sides. Its faces read as an attention neuron's and a gated head's
  // do (a9's call): Fires on, its query (read at its own token, as a gate is); Attends to, its key (what the read picks up
  // from the positions before, as a value is); Writes, what reading the slot writes. Its baskets stand in the same order,
  // Fires on and Attends to, and Stream adds Writes. A query's top firings mark the position that wrote most of what it
  // read (⟪ ⟫), how far back and its exact share; a key that reads a token or two back (its convolution) shows the token
  // it holds. Its labels once it has them (query_neurons/labels/), else its tokens stand in: where its query reads, what
  // its key holds, and what reading it writes.
  let { detail, model }: { detail: QueryDetail; model: ModelInfo } = $props();
  const lens = useLens();
  let held: 0 | 1 = 0;
  const side = $derived.by<0 | 1>(() => {
    if (lens.queryDetail === detail) held = lens.side;
    return held;
  });
  const pole = $derived(detail.poles[side] ?? detail.poles[0]);
  const named = (p: QueryPole) => !!(p.label.key || p.label.query || p.label.writes);
  /** What a key holds: a key reading a step or two back, the token its summed drivers name; else where it fires. */
  const holds = (k: QuerySide) => (k.holds?.length ? k.holds.map(([token]) => token) : k.peaks.map(([token]) => token));
  const writes = (p: QueryPole) => primaryTokens(p.q.stream ?? [], "q_write_");

  // The − pole reads the slot negated, which mostly holds what its + key wrote (§34: two-thirds to five-sixths of a −
  // read's writers by share are + keys): said in its sign's tip, as evidence across the layer, not a claim about this one.
  const rows = $derived(detail.poles.map((p) => ({
    sign: p.pole > 0 ? "+" : "−",
    name: p.pole > 0 ? "Positive pole" : "Negative pole",
    tip: p.pole > 0 ? "Its key and query as they are" : "Both negated: it reads its slot negated, mostly what the + key wrote",
    cells: named(p)
      ? [{ label: p.label.query, confidence: p.label.qc }, { label: p.label.key, confidence: p.label.kc }, { label: p.label.writes, confidence: p.label.wc }]
      : [tokenCell(p.q.peaks.map(([token]) => token)), tokenCell(holds(p.k)), tokenCell(writes(p))],
  })));

  const shown = (reads: LensRead[]) => oneOfEach(reads, reading.distinctive);
  /** A side's stream reads of these families, in the order asked (its own write before its whole layer's). */
  const of = (reads: LensRead[] | undefined, ...families: string[]) => families.flatMap((f) => shown((reads ?? []).filter((read) => family(read.col).endsWith(f))));
  const kReads = $derived(shown(pole.k.reads));
  const qReads = $derived(shown(pole.q.reads));
  const kStream = $derived({ at: of(pole.k.stream, "_before_R", "_before_S"), become: of(pole.k.stream, "_write_R", "_write_S", "_attn_R", "_attn_S") });
  const qStream = $derived({ at: of(pole.q.stream, "_before_R", "_before_S"), from: of(pole.q.stream, "_src_R", "_src_S"), become: of(pole.q.stream, "_write_R", "_write_S", "_attn_R", "_attn_S") });
  const says = (s: QuerySide) => of(s.stream, "_pred")[0];
  const hasStream = $derived(!!(pole.k.stream?.length || pole.q.stream?.length));

  // A token two of a side's lists name is tinted, as a neuron's are.
  const agreeOf = (s: QuerySide) => agreement([
    ...[...new Set(s.reads.filter((read) => read.trust !== "weak").map((read) => family(read.col)))].map((f) => s.reads.filter((read) => family(read.col) === f).flatMap((read) => read.tokens.map(([token]) => token))),
    [...s.drivers, ...s.peaks].map(([token]) => token),
    (s.holds ?? []).map(([token]) => token),
    (s.sources ?? []).map(([token]) => token),
  ]);
  const agree = $derived({ k: agreeOf(pole.k), q: agreeOf(pole.q) });
  const items = (list: [string, number][], set: Set<string>, value = false) => list.map(([token, n]) => ({ token, ...(value ? { value: n } : { times: n }), flags: set.has(stem(token)) ? 1 : 0 }));

  const at = (lag: number) => (lag === 0 ? "its own token" : `${lag} back`);
  const facts = $derived<Fact[]>(pole.cos === null ? [] : [{ k: "Toward its key", v: signed(pole.cos), tip: "Cosine of its query row with its key row" }]);
  const strength = (s: QuerySide, key: boolean): Fact[] => [
    { k: "Typical peak", v: formatValue(s.act.top), tip: key ? "Its write's size at its top firings" : "Its read's size at its top firings" },
    { k: "Top", v: formatValue(s.act.max), tip: "Largest seen" },
    { k: "Past the first token", v: percent(s.act.pos), tip: "Top firings not on the first token" },
    ...(s.tap === null ? [] : [{ k: "Its tap", v: percent(s.tap), tip: `Share of its convolution at ${at(s.lag)}` }]),
    ...(s.gate === null ? [] : [key
      ? { k: "Write strength", v: formatValue(s.gate), tip: "Its head's β at its top firings" }
      : { k: "Its asking", v: formatValue(s.gate), tip: "Its query's own size at its top firings" }]),
  ];
  const share = (value: number) => `${Math.round(value * 100)}%`;

  const panel = $props.id();
  const STREAM = "Where it fires";
  const FIRINGS = "In real text";
  const baskets = $derived([
    { value: "weights", label: "Weights", hint: WEIGHTS_BASKET },
    ...(hasStream ? [{ value: "stream", label: "Stream", hint: STREAM }] : []),
    { value: "firings", label: "Firings", hint: FIRINGS },
  ]);
  const QUERY = "Its query: where the slot is read";
  const KEY = "Its key: where the slot is written";
  const WRITES = "What reading the slot writes";
</script>

{#snippet column(name: string, tip: string)}<h3 class="head colname" data-tip={tip}>{name}</h3>{/snippet}

{#snippet said(read: LensRead | undefined, set: Set<string>)}
  {#if read?.tokens.length}
    <Group title={LENSES[read.col].name} morph tip={readTip(read)} share={{ value: read.pct / 100, label: `${nth(read.pct)} percentile of the layer` }}>
      <div use:fit>
        <div>
          <Swap key={read.col}>
            <div class="toks">{#each read.tokens as [token, count, flags], i (i)}<Token {token} {count} flags={(flags & 3) !== 0 || set.has(stem(token)) ? 1 : 0} {i} />{/each}</div>
          </Swap>
        </div>
      </div>
    </Group>
  {/if}
{/snippet}

<div class="unit" data-link-scope>
  <Faces columns={["Fires on", "Attends to", "Writes"]} {rows} bind:selected={() => side, (next) => lens.setSide(next as 0 | 1)} {model} labelled={detail.poles.some(named)} {panel} />
  <BasketBar {baskets} />

  <div class="side" id={panel} role="tabpanel" aria-label={rows[side]?.name ?? rows[0].name}>
    <Swap key={side}>
      <div class="stack">
        <Basket id="weights" title="Weights" tip={WEIGHTS_BASKET}>
          <div class="ev">
            <span aria-hidden="true"></span>
            <div class="col">
              {@render column("Fires on", QUERY)}
              <Group title="From its weights" tip="Its query row, its convolution's taps summed"><Reads reads={qReads} agree={agree.q} /></Group>
              {#if facts.length}<Group title="Against its key" tip="From their rows"><Facts {facts} /></Group>{/if}
            </div>
            <div class="col">
              {@render column("Attends to", KEY)}
              <Group title="From its weights" tip="Its key row, its convolution's taps summed"><Reads reads={kReads} agree={agree.k} /></Group>
            </div>
          </div>
        </Basket>

        {#if hasStream}
          <Basket id="stream" title="Stream" tip={STREAM}>
            <div class="ev three">
              <span aria-hidden="true"></span>
              <div class="col">
                {@render column("Fires on", QUERY)}
                <Group title="Where it reads" tip="The stream entering its layer, over its query's top firings"><Reads reads={qStream.at} skipEmpty /></Group>
                {#if qStream.from.some((read) => read.tokens.length)}<Group title="Where it was written" tip="The stream at each read's top writer"><Reads reads={qStream.from} skipEmpty /></Group>{/if}
              </div>
              <div class="col">
                {@render column("Attends to", KEY)}
                <Group title="Where it writes" tip="The stream entering its layer, over its key's top firings"><Reads reads={kStream.at} skipEmpty /></Group>
                <Group title="What its writes become" tip="What later reads of its slot write, and its whole layer's write"><Reads reads={kStream.become} skipEmpty /></Group>
              </div>
              <div class="col">
                {@render column("Writes", WRITES)}
                <Group title="What reading it writes" tip="Its reads' part of its layer's output, and its whole layer's write"><Reads reads={qStream.become} skipEmpty /></Group>
              </div>
            </div>
          </Basket>
        {/if}

        <Basket id="firings" title="Firings" tip={FIRINGS}>
          <div class="ev">
            <span aria-hidden="true"></span>
            <div class="col">
              {@render column("Fires on", QUERY)}
              <div class="fires">
                {#if pole.q.src?.some(Boolean)}<ContextKeys hit="Its query read the slot" src="The position that wrote most of what it read" hitLabel="read here" srcLabel="written there" />{/if}
                {#each pole.q.contexts as context, i (i)}
                  <div class="read">
                    <Context {context} {i} />
                    {#if pole.q.src?.[i]}{@const [back, part] = pole.q.src[i]!}<span class="meta src-of" data-tip="Its top writer: how far back, and its exact share of the read. Shares are signed, so where other writers pull against it one passes 100%">{back} back · {share(part)}</span>{/if}
                  </div>
                {:else}<p class="meta none">No firings recorded</p>{/each}
              </div>
              {#if pole.q.sources?.length}<Group title="Written by" tip="What its top firings read was written at" items={items(pole.q.sources, agree.q)} />{/if}
              <Group title="In real text" tip="Its strongest drivers" items={items(pole.q.drivers, agree.q, true)} empty="None measured" />
              {#if pole.q.peaks.length}<Group title="Peaks on" tip="Its top firings" items={items(pole.q.peaks, agree.q)} />{/if}
              {#if pole.q.next.length}<Group title="Comes next" tip="Right after its top firings" items={items(pole.q.next, agree.q)} />{/if}
              {@render said(says(pole.q), agree.q)}
              <div class="figures">
                <Group title="How often" tip="Share of tokens"><Facts facts={oftenFacts(pole.q.act)} /></Group>
                <Group title="How hard" tip="Its read"><Facts facts={strength(pole.q, false)} /></Group>
              </div>
            </div>
            <div class="col">
              {@render column("Attends to", KEY)}
              <div class="fires">
                {#if pole.k.lag > 0 && pole.k.contexts.some((context) => context[0].includes("⟪"))}<ContextKeys hit="Its key wrote the slot" src={`The token its convolution reads, ${at(pole.k.lag)}`} hitLabel="written here" srcLabel="the token it holds" />{/if}
                {#each pole.k.contexts as context, i (i)}<Context {context} {i} />{:else}<p class="meta none">No firings recorded</p>{/each}
              </div>
              {#if pole.k.holds?.length}<Group title="Holds" tip={`The token its convolution reads, ${at(pole.k.lag)}: its summed drivers`} items={pole.k.holds.map(([token, count, flags]) => ({ token, count, flags: (flags & 3) !== 0 || agree.k.has(stem(token)) ? 1 : 0 }))} />{/if}
              <!-- A key that reads a token back isn't driven by a token alone: what it holds stands for its drivers. -->
              {#if !pole.k.holds?.length}<Group title="In real text" tip="Its strongest drivers" items={items(pole.k.drivers, agree.k, true)} empty="None measured" />{/if}
              {#if pole.k.peaks.length}<Group title="Peaks on" tip="Its top firings" items={items(pole.k.peaks, agree.k)} />{/if}
              {#if pole.k.next.length}<Group title="Comes next" tip="Right after its top firings" items={items(pole.k.next, agree.k)} />{/if}
              {@render said(says(pole.k), agree.k)}
              <div class="figures">
                <Group title="How often" tip="Share of tokens"><Facts facts={oftenFacts(pole.k.act)} /></Group>
                <Group title="How hard" tip="Its write"><Facts facts={strength(pole.k, true)} /></Group>
              </div>
            </div>
          </div>
        </Basket>
      </div>
    </Swap>
  </div>
</div>

<style>
  .unit { display: grid; gap: var(--space-item); min-width: 0; }
  .stack { display: grid; gap: var(--space-section); min-width: 0; }
  .fires { display: grid; gap: var(--space-item); min-width: 0; }
  .none { font-weight: 400; }
  .read { display: grid; gap: var(--s1); min-width: 0; }
  .src-of { justify-self: end; padding-right: var(--s2); font-weight: 400; cursor: help; }
  .figures { display: flex; flex-wrap: wrap; align-items: start; gap: var(--space-item) var(--s7); min-width: 0; }
  .ev { display: grid; grid-template-columns: 32px repeat(2, minmax(0, 1fr)); column-gap: var(--space-item); row-gap: var(--space-section); min-width: 0; }
  .ev.three { grid-template-columns: 32px repeat(3, minmax(0, 1fr)); }
  .col { display: grid; gap: var(--space-item); align-content: start; min-width: 0; }
  .colname { width: fit-content; color: var(--ink); cursor: help; }
  @container unit (max-width: 600px) {
    .ev, .ev.three { grid-template-columns: minmax(0, 1fr); }
    .ev > span { display: none; }
  }
</style>
