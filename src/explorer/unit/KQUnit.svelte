<script lang="ts">
  import type { ModelInfo } from "../../lib/models";
  import { Context, Swap, formatValue, stem } from "@stdlogits/logprob";
  import Basket from "./Basket.svelte";
  import BasketBar from "./BasketBar.svelte";
  import ContextKeys from "./ContextKeys.svelte";
  import Faces from "./Faces.svelte";
  import Facts from "./Facts.svelte";
  import Group from "./Group.svelte";
  import Reads from "./Reads.svelte";
  import PartnerList from "./PartnerList.svelte";
  import { useLens } from "../lens.svelte";
  import { headId, percent, type KQDetail, type KQPole, type KQUnit, type LensRead } from "../../lib/data";
  import { reading } from "../../lib/reading.svelte";
  import { WEIGHTS_BASKET, agreement, family, oftenFacts, oneOfEach, signed, tokenCell, type Fact } from "./evidence";

  // A K or Q neuron (synthetic, on trial): one channel of a softmax layer's keys (a key-value head's) or queries (a query
  // head's) in an ICA basis fitted to them, so the logit splits exactly into Q neuron × K neuron pairs through a matrix
  // M the weights fix. Its faces read query → key: a Q neuron fires on its token and looks for the keys its matches
  // land on; a K neuron fires on its token and is found by the queries whose matches land on it. Its partners stand on
  // the other side of M (Weights) and of its matches in real text (Firings), each linked.
  let { detail, kind, model, layer }: { detail: KQDetail; kind: KQUnit; model: ModelInfo; layer: number } = $props();
  const lens = useLens();
  const other: KQUnit = $derived(kind === "kn" ? "qn" : "kn");
  let held: 0 | 1 = 0;
  const side = $derived.by<0 | 1>(() => {
    if (lens.kqDetail === detail) held = lens.side;
    return held;
  });
  const pole = $derived<KQPole>(detail.poles[side] ?? detail.poles[0]);
  const isQ = $derived(kind === "qn");
  const MATCH = $derived(isQ ? "Looks for" : "Found by");
  const MATCH_TIP = $derived(isQ ? "The earlier keys its strongest pairing reaches in real text" : "The later queries that draw on it most in real text");

  const rows = $derived(detail.poles.map((p) => ({
    sign: p.pole > 0 ? "+" : "−",
    name: p.pole > 0 ? "Positive pole" : "Negative pole",
    tip: p.pole > 0 ? "Its direction as fitted" : "Its direction negated",
    cells: [tokenCell(p.peaks.map(([token]) => token)), tokenCell(p.matchTokens.map(([token]) => token))],
  })));

  const shown = (reads: LensRead[]) => oneOfEach(reads, reading.distinctive);
  const of = (reads: LensRead[] | undefined, ...families: string[]) => families.flatMap((f) => shown((reads ?? []).filter((read) => family(read.col) === f)));
  const reads = $derived(shown(pole.reads));
  const stream = $derived({ at: of(pole.stream, "before_R", "before_S"), says: of(pole.stream, "pred") });
  const agree = $derived(agreement([
    ...[...new Set(pole.reads.filter((read) => read.trust !== "weak").map((read) => family(read.col)))].map((f) => pole.reads.filter((read) => family(read.col) === f).flatMap((read) => read.tokens.map(([token]) => token))),
    [...(pole.drivers ?? []), ...pole.peaks].map(([token]) => token),
  ]));
  const items = (list: [string, number][], set: Set<string>, value = false) => list.map(([token, n]) => ({ token, ...(value ? { value: n } : { times: n }), flags: set.has(stem(token)) ? 1 : 0 }));

  // Through M: its partners as stored (the other kind's poles by |M|, signed by which pole raises the logit with this one).
  const pairs = $derived(pole.partners.slice(0, 8).map(([n, p, value]) => ({ n, pole: p, value })));
  const via = $derived(pole.via.map(([n, p, share]) => ({ n, pole: p, value: share, share: true })));
  const share = (value: number) => `${Math.round(value * 100)}%`;
  const facts = $derived<Fact[]>([
    { k: "Stability", v: detail.stability.toFixed(2), tip: "How closely its direction recurs in fits on two halves of the corpus (1 is the same)" },
    { k: "Heavy tails", v: formatValue(detail.kurtosis), tip: "Excess kurtosis of its activation: how far from Gaussian (what ICA looks for)" },
    ...(detail.beta === undefined || detail.beta === null ? [] : [{ k: "Pull from the mean query", v: signed(detail.beta * pole.pole), tip: "β: how much the average query raises its logit, through its pairs" }]),
  ]);
  const matchFacts = $derived<Fact[]>([
    ...(pole.self === null ? [] : [{ k: "At its own position", v: share(pole.self), tip: isQ ? "Share of its work landing on its own token" : "Share of the query at its own position's work it carries" }]),
  ]);
  const strength = $derived<Fact[]>([
    { k: "Typical peak", v: formatValue(pole.act.top), tip: "Its activation at its top firings" },
    { k: "Top", v: formatValue(pole.act.max), tip: "Largest seen" },
    { k: "Past the first token", v: percent(pole.act.pos), tip: "Top firings not on the first token" },
  ]);
  const away = (d: number) => (isQ ? `${d} back` : `${d} ahead`);

  const panel = $props.id();
  const baskets = $derived([
    { value: "weights", label: "Weights", hint: WEIGHTS_BASKET },
    ...(pole.stream?.length ? [{ value: "stream", label: "Stream", hint: "Where it fires" }] : []),
    { value: "firings", label: "Firings", hint: "In real text" },
  ]);
</script>

{#snippet column(name: string, tip: string)}<h3 class="head colname" data-tip={tip}>{name}</h3>{/snippet}

<div class="unit" data-link-scope>
  <Faces columns={["Fires on", MATCH]} {rows} bind:selected={() => side, (next) => lens.setSide(next as 0 | 1)} {model} labelled={false} {panel} />
  <BasketBar {baskets} />

  <div class="side" id={panel} role="tabpanel" aria-label={rows[side]?.name ?? rows[0].name}>
    <Swap key={side}>
      <div class="stack">
        <Basket id="weights" title="Weights" tip={WEIGHTS_BASKET}>
          <div class="ev">
            <span aria-hidden="true"></span>
            <div class="col">
              {@render column("Fires on", isQ ? "Its query direction" : "Its key direction")}
              <Group title="From its weights" tip={isQ ? "Its filter through the query norm's gain and the query projection" : "Its filter through the key norm's gain and the key projection"}><Reads {reads} {agree} /></Group>
              <Group title="Its direction" tip="From the basis fit"><Facts {facts} /></Group>
            </div>
            <div class="col">
              {@render column(MATCH, isQ ? "The K neurons it pairs with through M, the matrix the weights fix" : "The Q neurons that pair with it through M, the matrix the weights fix")}
              <Group title="Through M" tip="The other side's poles that raise the logit with this one, by |M|"><PartnerList kind={other} {layer} items={pairs} /></Group>
            </div>
          </div>
        </Basket>

        {#if pole.stream?.length}
          <Basket id="stream" title="Stream" tip="Where it fires">
            <div class="ev">
              <span aria-hidden="true"></span>
              <div class="col">
                {@render column("Fires on", "The stream at its top firings")}
                <Group title="Where it fires" tip="The stream entering its layer, over its top firings"><Reads reads={stream.at} skipEmpty /></Group>
              </div>
              <div class="col">
                {@render column("Comes next", "What the model says there")}
                <Group title="What the model says" tip="The model's prediction at its top firings"><Reads reads={stream.says} skipEmpty /></Group>
              </div>
            </div>
          </Basket>
        {/if}

        <Basket id="firings" title="Firings" tip="In real text">
          <div class="ev">
            <span aria-hidden="true"></span>
            <div class="col">
              {@render column("Fires on", "Its top firings, each with the position its strongest pairing reaches")}
              <div class="fires">
                {#if pole.match.some(Boolean)}<ContextKeys hit={isQ ? "Its query here" : "Its key here"} src={isQ ? "The key it drew on most" : "The query that drew on it most"} hitLabel={isQ ? "asks here" : "found here"} srcLabel={isQ ? "finds there" : "asked there"} />{/if}
                {#each pole.contexts as context, i (i)}
                  <div class="read">
                    <Context {context} {i} />
                    {#if pole.match[i]}{@const [d, part, h] = pole.match[i]!}<span class="meta src-of" data-tip={isQ ? "How far back its key was, and its share of this query's work through the pair" : "How far ahead the query was, its share of its work through the pair, and which query head drew on it"}>{away(d)} · {share(part)}{h !== undefined ? ` · ${headId(model, layer, h)}` : ""}</span>{/if}
                  </div>
                {:else}<p class="meta none">No firings recorded</p>{/each}
              </div>
              {#if pole.drivers?.length}<Group title="In real text" tip="Its strongest drivers" items={items(pole.drivers, agree, true)} />{/if}
              {#if pole.peaks.length}<Group title="Peaks on" tip="Its top firings" items={items(pole.peaks, agree)} />{/if}
              {#if pole.next.length}<Group title="Comes next" tip="Right after its top firings" items={items(pole.next, agree)} />{/if}
              <div class="figures">
                <Group title="How often" tip="Share of tokens"><Facts facts={oftenFacts(pole.act)} /></Group>
                <Group title="How hard" tip="Its activation"><Facts facts={strength} /></Group>
              </div>
            </div>
            <div class="col">
              {@render column(MATCH, MATCH_TIP)}
              {#if pole.matchTokens.length}<Group title={isQ ? "Its keys" : "Its queries"} tip={isQ ? "The tokens its matches land on" : "The tokens of the queries that find it"} items={items(pole.matchTokens, agree)} />{/if}
              <Group title="In context" tip={isQ ? "The K neurons its matches ran through, by share of its matches" : "The Q neurons its matches ran through, by share of its matches"}><PartnerList kind={other} {layer} items={via} /></Group>
              {#if matchFacts.length}<Group title="Its own position" tip="Matches never land on the firing's own position; this is how much does"><Facts facts={matchFacts} /></Group>{/if}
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
  .col { display: grid; gap: var(--space-item); align-content: start; min-width: 0; }
  .colname { width: fit-content; color: var(--ink); cursor: help; }
  @container unit (max-width: 600px) {
    .ev { grid-template-columns: minmax(0, 1fr); }
    .ev > span { display: none; }
  }
</style>
