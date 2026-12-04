<script lang="ts">
  import { untrack } from "svelte";
  import { Icon, Token, fadeIn } from "@stdlogits/ledger";
  import { useLens } from "./lens.svelte";
  import { formatCount, loadVocabulary } from "../lib/data";

  // The token level (findings §28) has no layers, so no atlas: a field finds a kept token by its text, and under it
  // the kept tokens stand most often seen first, each a link to its page, the one shown marked. Its text matched
  // whole comes first, then from its start, then anywhere in it, each most often seen first.
  const lens = useLens();
  const SHOWN = 120;
  let query = $state("");
  /** Focus arrived from the keyboard: the ring shows, as the search's does. */
  let keyboard = $state(false);
  let pressed = false;
  let words = $state.raw<{ model: string; list: string[] } | null>(null);
  $effect(() => {
    const model = lens.modelId;
    untrack(() => {
      query = "";
      loadVocabulary(model).then((list) => { if (lens.modelId === model) words = { model, list }; }, () => {});
    });
  });
  const ready = $derived(words?.model === lens.modelId && lens.tokenOrder.length > 0);
  /** Each kept token's rank by how often it's seen, and its count. */
  const rank = $derived(new Map(lens.tokenOrder.map((id, i) => [id, i])));
  const countOf = (id: number) => lens.tokenIndex?.index.counts[rank.get(id) ?? -1] ?? 0;
  const shown = $derived.by(() => {
    if (!ready) return [];
    const ids = lens.tokenOrder;
    const q = query.trim().toLowerCase();
    if (!q) return ids.slice(0, SHOWN);
    const whole: number[] = [], start: number[] = [], within: number[] = [];
    for (const id of ids) {
      const text = words!.list[id]?.trim().toLowerCase() ?? "";
      if (text === q) whole.push(id);
      else if (text.startsWith(q)) { if (start.length < SHOWN) start.push(id); }
      else if (within.length < SHOWN && text.includes(q)) within.push(id);
    }
    return [...whole, ...start, ...within].slice(0, SHOWN);
  });
</script>

<div class="tokens">
  <label class="field" class:keyboard onpointerdown={() => (pressed = true)}>
    <span class="glass" aria-hidden="true"><Icon name="search" size={20} /></span>
    <input type="search" bind:value={query} placeholder="Find a token" aria-label="Find a token" autocomplete="off" spellcheck="false"
      onfocus={() => { keyboard = !pressed; pressed = false; }} onblur={() => (keyboard = false)} />
  </label>
  <div class="chips" data-link-scope>
    {#if ready}
      {#each shown as id, i (id)}
        <a class="chip" class:on={id === lens.selected} href={lens.unitHref("tokens", 0, id)} aria-current={id === lens.selected ? "page" : undefined}
          data-tip={`Seen ${formatCount(countOf(id))} times`} data-tip-title={`Token ${id}`}><Token token={words!.list[id] ?? ""} {i} /></a>
      {:else}
        <p class="meta none" in:fadeIn>No kept token matches</p>
      {/each}
    {:else}
      <div class="waiting" aria-hidden="true"></div>
    {/if}
  </div>
</div>

<style>
  .tokens { display: grid; gap: var(--space-item); min-width: 0; }
  .field { position: relative; display: block; height: 48px; border-radius: var(--r-box); background: var(--wash); color: var(--ink3); transition: color var(--fast) var(--ease); }
  .field:focus-within { color: var(--ink); }
  .glass { position: absolute; inset: 0 auto 0 var(--s4); display: grid; place-items: center; pointer-events: none; }
  input {
    display: block;
    width: 100%;
    height: 100%;
    padding: 0 var(--s4) 0 46px;
    border: 0;
    border-radius: var(--r-box);
    background: transparent;
    color: var(--ink);
    font: var(--type-body);
    outline: none;
    appearance: none;
  }
  input::placeholder { color: var(--ink3); opacity: 1; }
  input::-webkit-search-cancel-button, input::-webkit-search-decoration { appearance: none; }
  .field.keyboard:focus-within { outline: 2px solid var(--ink); outline-offset: 2px; }
  .chips { display: flex; flex-wrap: wrap; align-content: start; gap: var(--s1); min-height: 160px; min-width: 0; }
  .chip { display: inline-flex; border-radius: var(--r-chip); text-decoration: none; color: inherit; transition: scale var(--fast) var(--ease); }
  .chip:active { scale: 0.97; }
  .chip.on :global(.tok) { background: color-mix(in oklch, var(--tint) 22%, var(--wash)); }
  @media (hover: hover) { .chip:not(.on):hover :global(.tok) { background: var(--wash2); } }
  .none { font-weight: 400; }
  .waiting { height: 160px; }
</style>
