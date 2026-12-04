<script lang="ts">
  import { untrack } from "svelte";
  import { Icon, Token, fadeIn, tokenParts } from "@stdlogits/ledger";
  import PixelField from "./PixelField.svelte";
  import { useLens } from "./lens.svelte";
  import { go } from "../lib/router.svelte";
  import { formatCount, loadVocabulary } from "../lib/data";

  // The token level (findings §28) has no layers, so no atlas: the kept tokens stand as one wide field instead, a cell
  // each in id order, as strong as the token is often seen (by its rank among them; a token the catalog doesn't keep
  // leaves its cell blank), the one shown dotted. Over it a field finds a kept token by its text: what it finds lights in the
  // field and stands under it as links, its text matched whole first, then from its start, then anywhere in it, each
  // most often seen first.
  const lens = useLens();
  const SHOWN = 120;
  const TALL = 320;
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
  const index = $derived(lens.tokenIndex?.model === lens.modelId ? lens.tokenIndex.index : null);
  const ready = $derived(words?.model === lens.modelId && !!index?.ids.length);
  /** Every id's count (0 where the catalog doesn't keep it) and its cell's strength (NaN there). */
  const byId = $derived.by(() => {
    if (!ready) return null;
    const { ids, counts } = index!;
    let n = words!.list.length;
    for (const id of ids) n = Math.max(n, id + 1);
    const count = new Int32Array(n);
    const shade = new Float32Array(n).fill(NaN);
    // By rank (the index lists them most often seen first), so the field spans faint to full however skewed the counts.
    for (let r = 0; r < ids.length; r += 1) {
      count[ids[r]] = counts[r];
      shade[ids[r]] = 1 - r / Math.max(1, ids.length - 1);
    }
    return { n, count, shade };
  });
  /** What the query finds: every kept token it lights, and the first of them as links, best first. */
  const found = $derived.by(() => {
    const q = query.trim().toLowerCase();
    if (!ready || !q) return null;
    const lit = new Set<number>();
    const whole: number[] = [], start: number[] = [], within: number[] = [];
    for (const id of index!.ids) {
      const text = words!.list[id]?.trim().toLowerCase() ?? "";
      if (!text.includes(q)) continue;
      lit.add(id);
      if (text === q) whole.push(id);
      else if (text.startsWith(q)) { if (start.length < SHOWN) start.push(id); }
      else if (within.length < SHOWN) within.push(id);
    }
    return { lit, shown: [...whole, ...start, ...within].slice(0, SHOWN) };
  });
  const shade = (i: number) => byId?.shade[i] ?? NaN;
  const shown = (raw: string) => { const p = tokenParts(raw); return `${p.lead ? "·" : ""}${p.text}`; };
  const tip = (i: number) => ({ title: `Token ${i}`, body: shown(words!.list[i] ?? ""), sub: `Seen ${formatCount(byId!.count[i])} times` });
  const open = (i: number, step: boolean) => go(lens.unitHref("tokens", 0, i), { replace: step });
</script>

<div class="tokens">
  <label class="field" class:keyboard onpointerdown={() => (pressed = true)}>
    <span class="glass" aria-hidden="true"><Icon name="search" size={20} /></span>
    <input type="search" bind:value={query} placeholder="Find a token" aria-label="Find a token" autocomplete="off" spellcheck="false"
      onfocus={() => { keyboard = !pressed; pressed = false; }} onblur={() => (keyboard = false)} />
  </label>
  {#if ready && byId}
    <div class="map" in:fadeIn>
      <PixelField n={byId.n} strength={shade} color="var(--tint)" selected={lens.unit === "tokens" ? lens.route.index : null} tall={TALL} {tip} {open}
        lit={found?.lit ?? null} label="Every kept token, by id" />
      <p class="meta caption">{found ? `${formatCount(found.lit.size)} kept ${found.lit.size === 1 ? "token contains" : "tokens contain"} “${query.trim()}”` : `${formatCount(index!.ids.length)} kept tokens by id, the more often seen the stronger`}</p>
    </div>
    {#if found}
      <div class="chips" data-link-scope>
        {#each found.shown as id, i (id)}
          <a class="chip" class:on={id === lens.selected} href={lens.unitHref("tokens", 0, id)} aria-current={id === lens.selected ? "page" : undefined}
            data-tip={`Seen ${formatCount(byId.count[id])} times`} data-tip-title={`Token ${id}`}><Token token={words!.list[id] ?? ""} {i} /></a>
        {:else}
          <p class="meta none" in:fadeIn>No kept token matches</p>
        {/each}
      </div>
    {/if}
  {:else}
    <div class="waiting" style:height="{TALL}px" aria-hidden="true"></div>
  {/if}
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
  .map { display: grid; gap: var(--s2); min-width: 0; }
  .caption { font-weight: 400; }
  .chips { display: flex; flex-wrap: wrap; align-content: start; gap: var(--s1); min-width: 0; }
  .chip { display: inline-flex; border-radius: var(--r-chip); text-decoration: none; color: inherit; transition: scale var(--fast) var(--ease); }
  .chip:active { scale: 0.97; }
  .chip.on :global(.tok) { background: color-mix(in oklch, var(--tint) 22%, var(--wash)); }
  @media (hover: hover) { .chip:not(.on):hover :global(.tok) { background: var(--wash2); } }
  .none { font-weight: 400; }
  .waiting { border-radius: 2px; background: var(--wash); }
</style>
