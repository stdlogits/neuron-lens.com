<script lang="ts">
  import { onDestroy } from "svelte";
  import { IconButton, MorphText, Swap, Switch, Token, tokenParts } from "@stdlogits/ledger";
  import { useLens } from "./lens.svelte";
  import { formatCount, type TokenItem } from "../lib/data";
  import { reading, setDistinctive } from "../lib/reading.svelte";
  import { setTranslate, translation } from "../lib/translate.svelte";
  import { keys } from "../lib/keys.svelte";
  import { nth } from "./unit/evidence";

  // A token (findings §28): its embedding row read forward, through the lens's map from the embeddings to the
  // penultimate layer and the model's own unembedding, beside its unembedding row read back through the S-lens. The
  // first is what the model says next on this token alone, as far as its row decides; the second is which input tokens
  // set the model up to say it. Each token either read names is a link to its own page; a token both name is tinted.
  // Distinctive scores each read against every kept token's, so what they all share drops out.
  const lens = useLens();
  const detail = $derived(lens.tokenDetail);
  const failed = $derived(lens.detailFailed);
  const readOf = (col: string) => {
    const want = reading.distinctive ? `${col}_z` : col;
    return detail?.reads.find((read) => read.col === want)?.items ?? [];
  };
  const leads = $derived(readOf("write_R"));
  const after = $derived(readOf("read_S"));
  const parts = $derived(detail ? tokenParts(detail.token) : null);
  const rank = $derived(lens.position);
  const prev = $derived(lens.stepTo(-1));
  const next = $derived(lens.stepTo(1));
  const where = $derived(rank >= 0 ? `${formatCount(rank + 1)} / ${formatCount(lens.order.length)}` : "");
  const href = (item: TokenItem) => lens.unitHref("tokens", 0, item.id);

  let copied = $state(false);
  let timer = 0;
  async function copy() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      copied = true;
      clearTimeout(timer);
      timer = window.setTimeout(() => (copied = false), 1600);
    } catch { /* clipboard blocked: the address bar still has the link */ }
  }
  onDestroy(() => clearTimeout(timer));
</script>

<article class="view" id="unit" aria-labelledby="unit-title">
  <header class="bar">
    <div class="name">
      <h2 id="unit-title">{#if parts}<span class="ws" aria-hidden="true">{parts.lead ? "·" : ""}</span><MorphText text={parts.empty ? "∅" : parts.text} numbers={false} />{:else}&nbsp;{/if}</h2>
      <p class="meta tags">
        {#if detail}<span>Token {detail.id}</span><span class="tag"><span class="dot" aria-hidden="true">·</span>Seen {formatCount(detail.count)} times</span>{#if rank >= 0}<span class="tag"><span class="dot" aria-hidden="true">·</span>{nth(rank + 1)} most often</span>{/if}{/if}
      </p>
    </div>
    <div class="tools">
      <Switch checked={reading.distinctive} onchange={setDistinctive} label="Distinctive" hint="Score each read against every token's, so what they all share drops out" />
      <Switch checked={translation.on} onchange={setTranslate} label="English" hint="Show text in other languages in English" />
      <span class="gap" aria-hidden="true"></span>
      {#if where}<span class="meta where" data-tip={keys.on ? "Its place by how often it's seen (j, k to step)" : "Its place by how often it's seen"}><span aria-hidden="true"><MorphText text={where} /></span><span class="sr-only">{rank + 1} of {lens.order.length}</span></span>{/if}
      <IconButton icon="up" label="More often seen token" href={prev === null ? undefined : lens.unitHref("tokens", 0, prev)} replace disabled={prev === null} />
      <IconButton icon="down" label="Less often seen token" href={next === null ? undefined : lens.unitHref("tokens", 0, next)} replace disabled={next === null} />
      <IconButton icon={copied ? "check" : "link"} label={copied ? "Link copied" : "Copy link"} onclick={copy} />
    </div>
  </header>

  {#if failed}
    <div class="failed" role="alert">
      <p>This one didn't load.</p>
      <button type="button" class="retry" onclick={() => lens.retry()}>Try again</button>
    </div>
  {:else}
    <Swap key={`${detail?.id ?? "waiting"}/${reading.distinctive}`}>
      <div class="cols" data-link-scope>
        <section class="col">
          <h3 class="head" data-tip="Its embedding row read forward, end to end: what the model says next on this token, as far as its row decides">Leads the model to say</h3>
          <div class="list">
            {#each leads as item, i (item.id)}<a href={href(item)}><Token token={item.token} count={item.count} flags={item.flags} {i} /></a>{:else}{#if detail}<p class="meta none">Nothing distinctive</p>{/if}{/each}
          </div>
        </section>
        <section class="col">
          <h3 class="head" data-tip="Its unembedding row read back, end to end: the input tokens that set the model up to say it">Said after</h3>
          <div class="list">
            {#each after as item, i (item.id)}<a href={href(item)}><Token token={item.token} count={item.count} flags={item.flags} {i} /></a>{:else}{#if detail}<p class="meta none">Nothing distinctive</p>{/if}{/each}
          </div>
        </section>
      </div>
    </Swap>
  {/if}
</article>

<style>
  .view { container: unit / inline-size; display: grid; align-content: start; gap: var(--space-item); min-width: 0; scroll-margin-top: var(--s5); }
  .bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--space-item); min-width: 0; }
  .name { display: grid; gap: var(--s1); min-width: 0; }
  h2 { font: var(--type-heading); letter-spacing: -0.02em; white-space: pre-wrap; overflow-wrap: anywhere; }
  .ws { color: var(--ink3); }
  .tags { display: flex; flex-wrap: wrap; align-items: baseline; column-gap: var(--s4); clip-path: inset(-6px -6px -6px -4px); }
  .tag { position: relative; display: inline-flex; }
  .tag > .dot { position: absolute; left: -10px; color: var(--ink3); }
  .tools { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s2); }
  .gap { width: var(--s2); }
  .where { margin-right: var(--s1); cursor: help; }
  @container unit (max-width: 600px) {
    .tools { flex: 1 1 100%; row-gap: 0; }
    .gap { flex-basis: 100%; width: auto; height: 0; }
    .where { margin-right: auto; }
  }
  .cols { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--space-section) var(--space-item); min-width: 0; }
  @container unit (max-width: 600px) { .cols { grid-template-columns: minmax(0, 1fr); } }
  .col { display: grid; align-content: start; gap: var(--space-group); min-width: 0; }
  .col .head { cursor: help; }
  .list { display: flex; flex-wrap: wrap; gap: var(--s1); min-width: 0; }
  .list a { display: inline-flex; max-width: 100%; color: inherit; text-decoration: none; border-radius: var(--r-chip); transition: scale var(--fast) var(--ease); }
  .list a:active { scale: 0.97; }
  .none { font-weight: 400; }
  .failed { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s2) var(--s4); padding: var(--s5) 0; color: var(--ink2); font: var(--type-body); }
  .retry { height: 36px; padding: 0 var(--s4); border: 0; border-radius: var(--r-pill); background: var(--wash); color: var(--ink); font: var(--type-control); cursor: pointer; transition: background-color var(--fast) var(--ease), scale var(--fast) var(--ease); }
  .retry:active { scale: 0.97; }
  @media (hover: hover) { .retry:hover { background: var(--wash2); } }
</style>
