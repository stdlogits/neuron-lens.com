<script lang="ts">
  // The search box. It works as the site's own does (explorer/Search.svelte): what is found opens under it as part of the same
  // box, best first, in every kind of neuron at once, and all of it is lit on the tree for as long as the query stands; the
  // arrow keys and Enter choose, Escape puts it away, and an empty box offers what was looked for before. Here the box opens
  // into a pane of frosted glass over the tree, each neuron is shown by its own flower, and the one that is looked at is
  // washed in its colour.
  import { onMount, untrack } from "svelte";
  import { flip } from "svelte/animate";
  import { GLIDE, Icon, MorphText, ease, expand, fadeOut, glide, reducedMotion, swell } from "@stdlogits/logprob";
  import { keys } from "../lib/keys.svelte";
  import { VIEWS, beds, type View } from "./beds.svelte";
  import { director } from "./director.svelte";
  import { KINDS } from "./kinds";
  import { book, search, type Answer, type Hit, type Piece } from "./search";
  import { written } from "./paint";
  import Bloom from "./Bloom.svelte";

  let { query = $bindable(""), lit = $bindable(null), field = $bindable(), peek, visit, tally }: {
    query?: string;
    /** The flowers it has found in each bed, or null while it isn't asked for any. */
    lit?: Answer["lit"] | null;
    field?: HTMLInputElement;
    /** One is looked at, by a pointer or the arrow keys; or none is. */
    peek: (hit: Hit | null) => void;
    visit: (view: View, layer: number, index: number) => void;
    /** What to say in the box of so many found on the tree, while the pane is shut. */
    tally: string;
  } = $props();

  const SHOWN = 8, MOST = 64, RECENT = 5, KEY = "daughter:recent-searches";
  const NAMES: Record<View, string> = { mlp: "MLP", ov: "OV", q: "Q", k: "K", tokens: "Tokens" };
  /** Things to try: a word, a character, a feeling and an ID. */
  const TRY = ["moon", "愛", "longing", "L1ov56"];

  /** The query as last run: typing settles for a moment first. */
  let asked = $state(""), open = $state(false), active = $state(-1), limit = $state(SHOWN), sort = $state<"all" | View>("all");
  let recent = $state.raw<string[]>([]);
  let keyboard = $state(false), pressed = false, typed = "", timer = 0;
  let root = $state<HTMLElement>(), box = $state<HTMLElement>(), list = $state<HTMLElement>(), room = $state(360);
  const id = $props.id(), optionId = (i: number) => `${id}-${i}`;

  const answer = $derived.by(() => { void beds.have; return asked ? untrack(() => search(asked, director.view)) : null; });
  const sorts = $derived(answer ? VIEWS.map((view) => [view, answer.lit[view]!.size] as const).filter(([, n]) => n > 0) : []);
  const kept = $derived(answer ? (sort === "all" ? answer.hits : answer.hits.filter(({ view }) => view === sort)) : []);
  type Row = { key: string; hit: Hit } | { key: string; text: string };
  const rows = $derived<Row[]>(!query ? recent.map((text) => ({ key: `said ${text}`, text })) : kept.slice(0, limit).map((hit) => ({ key: hit.key, hit })));
  const pane = $derived(open && (!query || answer !== null));
  const now = $derived.by(() => { const row = pane ? rows[active] : undefined; return row && "hit" in row ? row.hit : null; });

  $effect(() => { const of = answer?.lit ?? null; untrack(() => { lit = of; }); });
  // A new query starts from the top, with every kind of neuron.
  $effect(() => { void asked; untrack(() => { limit = SHOWN; sort = "all"; active = asked ? 0 : -1; looking = false; }); });
  // (The page itself asks for a character that is pressed.)
  $effect(() => { const text = query; untrack(() => { if (text !== typed) { typed = text; clearTimeout(timer); asked = text; } }); });
  /** Whether it was the visitor who went to the row that is marked, and not only the first of them. */
  let looking = $state(false);
  $effect(() => { const hit = looking ? now : null; untrack(() => peek(hit)); });

  function warm() {
    for (const view of VIEWS) void beds.load(view).then(() => setTimeout(() => book(view))).catch(() => {});
  }
  function changed() {
    typed = query;
    open = true;
    clearTimeout(timer);
    if (!query) { asked = ""; return; }
    timer = window.setTimeout(() => { asked = query; }, 60);
  }
  function run(text: string) { query = text; open = true; field?.focus({ preventScroll: true }); }
  function clear() { query = ""; open = false; field?.focus(); }
  function look(i: number) { if (active !== i || !looking) { active = i; looking = true; } }
  /** Go to a row, and see that it can be seen. */
  function step(to: number) {
    if (!rows.length) return;
    look(Math.max(0, Math.min(rows.length - 1, to)));
    requestAnimationFrame(() => list?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" }));
  }
  function choose(row: Row) {
    if ("text" in row) { run(row.text); return; }
    remember(query);
    open = false;
    if (matchMedia("(pointer: coarse)").matches) field?.blur();
    visit(row.hit.view, row.hit.one.layer, row.hit.one.index);
  }
  function key(event: KeyboardEvent) {
    // (A key that composes a character is the input method's, Enter and Escape too.)
    if (event.isComposing || event.keyCode === 229) return;
    const to = event.key === "ArrowDown" ? active + 1 : event.key === "ArrowUp" ? active - 1 : event.ctrlKey && event.key === "Home" ? 0 : event.ctrlKey && event.key === "End" ? rows.length - 1 : null;
    if (to !== null) { event.preventDefault(); if (!pane) open = true; else step(looking || active < 0 ? to : event.key === "ArrowDown" ? 1 : to); return; }
    if (event.key === "Enter") {
      event.preventDefault();
      if (asked !== query) { clearTimeout(timer); asked = query; }
      // (What was typed a moment ago may not have been looked for yet.)
      requestAnimationFrame(() => { const row = rows[Math.max(0, active)]; if (row && query) choose(row); });
    } else if (event.key === "Escape") {
      event.preventDefault();
      if (pane) open = false; else clear();
    }
  }

  // What was looked for is kept in this browser only, and where nothing can be kept, for this visit.
  function keep(all: string[]) { recent = all; try { localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* storage off */ } }
  function remember(text: string) { const said = text.trim(); if (said) keep([said, ...recent.filter((one) => one !== said)].slice(0, RECENT)); }
  onMount(() => {
    try { const had: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]"); if (Array.isArray(had)) recent = had.filter((one) => typeof one === "string").slice(0, RECENT); } catch { /* storage off */ }
    return () => { clearTimeout(timer); peek(null); };
  });

  // Room for it: as much as there is under the box, and where that is little the page moves up to make more.
  // (It opens on the focus that a tap gives, and not as the finger comes down: were the page to move under it, an iPhone
  // would take that for the start of a scroll, and the box would open without its keyboard.)
  const high = () => visualViewport?.height ?? innerHeight, stands = () => box!.getBoundingClientRect().top + scrollY - (visualViewport?.pageTop ?? scrollY);
  function measure() { if (box) room = Math.max(160, high() - stands() - 44 - 18); }
  function widen() {
    const top = stands(), wants = Math.min(430, high() - 110);
    if (high() - top - 62 < wants) scrollBy({ top: Math.max(0, Math.min(top - 16, wants - (high() - top - 62))), behavior: reducedMotion() ? "instant" : "smooth" });
    measure();
  }
  $effect(() => {
    if (!pane) return;
    // (A keyboard that comes up takes half of the room: on a phone the page waits for it, and so moves only once.)
    let had = high(), settled = 0;
    const once = (ms: number) => { measure(); clearTimeout(settled); settled = window.setTimeout(widen, ms); };
    if (matchMedia("(pointer: coarse)").matches) untrack(() => once(450)); else untrack(widen);
    const resized = () => { const now = high(); if (now < had - 80) once(320); else measure(); had = now; };
    const away = (event: PointerEvent) => { if (!root?.contains(event.target as Node)) open = false; };
    document.addEventListener("pointerdown", away);
    addEventListener("scroll", measure, { passive: true });
    addEventListener("resize", measure);
    visualViewport?.addEventListener("resize", resized);
    return () => { clearTimeout(settled); document.removeEventListener("pointerdown", away); removeEventListener("scroll", measure); removeEventListener("resize", measure); visualViewport?.removeEventListener("resize", resized); };
  });
  /** The pane is as tall as what is in it, and follows it. */
  function follow(node: HTMLElement) {
    const inner = node.firstElementChild as HTMLElement, size = () => { node.style.height = `${inner.offsetHeight}px`; }, watch = new ResizeObserver(size);
    node.style.transition = "none";
    size();
    void node.offsetHeight;
    node.style.transition = "";
    watch.observe(inner);
    return { destroy: () => watch.disconnect() };
  }
  const move = (node: Element, places: { from: DOMRect; to: DOMRect }) => flip(node, places, { duration: reducedMotion() ? 0 : GLIDE, easing: ease });
  // (The wash under a row is placed where the row was as it set out: it is placed again when they have all arrived.)
  $effect(() => { void rows; const node = list; if (!node) return; const landed = setTimeout(() => node.toggleAttribute("data-landed"), GLIDE + 20); return () => clearTimeout(landed); });
  const status = $derived(!asked || !answer ? "" : answer.hits.length ? `${answer.hits.length} found.` : `Nothing found for “${asked.trim()}”.${answer.meant ? ` Did you mean ${answer.meant}?` : ""}`);
</script>

{#snippet text(pieces: Piece[])}{#each pieces as piece, i (i)}{#if piece.hit}<mark>{piece.text}</mark>{:else}{piece.text}{/if}{/each}{/snippet}

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="find" class:pane data-in role="search" bind:this={root} onpointerenter={warm} onpointermove={(event) => event.stopPropagation()}>
  <div class="box" class:keyboard bind:this={box}>
    <div class="line">
      <span class="glass"><Icon name="search" size={17} /></span>
      <input
        type="search" bind:this={field} bind:value={query} placeholder="Find a word, a character or an ID"
        role="combobox" aria-label="Find a neuron" aria-autocomplete="list" aria-expanded={pane} aria-controls={pane && rows.length ? id : undefined} aria-activedescendant={pane && rows[active] ? optionId(active) : undefined}
        autocomplete="off" spellcheck="false" enterkeyhint="search"
        style:padding-right="{!query ? (keys.on ? 46 : 14) : !pane && tally ? 136 : 44}px" oninput={changed} onkeydown={key} onpointerdown={() => { pressed = true; }} onclick={() => { open = true; }} onfocus={() => { keyboard = !pressed; pressed = false; open = true; warm(); }} onblur={() => { keyboard = false; }}
      />
      <span class="end">
        {#if query && !pane && tally}<button type="button" class="count" in:swell onclick={() => { open = true; field?.focus(); }}>{tally}</button>{/if}
        {#if query}<button type="button" class="clear" aria-label="Clear the search" in:swell onclick={clear}><Icon name="close" size={15} /></button>
        {:else if keys.on}<kbd aria-hidden="true" in:swell>/</kbd>{/if}
      </span>
    </div>
    {#if pane}
      <div class="under" use:follow transition:expand>
        <div class="inner" style:max-height="{room}px">
          {#if !query}
            {#if recent.length}<p class="head">Recent</p>{/if}
          {:else if sorts.length > 1}
            <div class="sorts" role="group" aria-label="Show" use:glide>
              {#each [["all", answer!.hits.length] as const, ...sorts] as [value, n] (value)}
                <button type="button" aria-pressed={sort === value} onmousedown={(event) => event.preventDefault()} onclick={() => { sort = value; limit = SHOWN; active = 0; looking = false; }}>{value === "all" ? "All" : NAMES[value]} <span><MorphText text={n.toLocaleString("en-US")} /></span></button>
              {/each}
            </div>
          {/if}
          {#if answer?.some}<p class="note">Nothing has all of “{asked.trim()}”. These have some of it.</p>{/if}
          {#if answer?.meant}
            <p class="note">{answer.some ? "" : `Nothing found for “${asked.trim()}”. `}Did you mean <button type="button" onmousedown={(event) => event.preventDefault()} onclick={() => run(answer.meant!)}>{answer.meant}</button>?</p>
          {:else if answer && !answer.hits.length}<p class="note">Nothing found. Try another word, a character, or an ID like L1n82.</p>{/if}
          {#if rows.length}
            <div class="list" role="listbox" {id} aria-label={query ? "Found" : "Recent searches"} bind:this={list} use:glide style:--now={now ? KINDS[now.one.kind].pigment[1] : "var(--ink3)"}>
              {#each rows as row, i (row.key)}
                <!-- svelte-ignore a11y_click_events_have_key_events -->
                <div
                  class="option" class:said={"text" in row} role="option" id={optionId(i)} aria-selected={i === active} tabindex="-1" animate:move out:fadeOut style:--i={i % SHOWN}
                  style:--day={"hit" in row ? KINDS[row.hit.one.kind].ink[0] : undefined} style:--night={"hit" in row ? KINDS[row.hit.one.kind].ink[1] : undefined} style:--petal={"hit" in row ? KINDS[row.hit.one.kind].pigment[1] : undefined}
                  onmousedown={(event) => event.preventDefault()} onpointermove={(event) => { if (event.pointerType !== "touch") look(i); }} onclick={() => choose(row)}
                >
                  {#if "text" in row}
                    <Icon name="search" size={14} /><span class="title">{row.text}</span>
                    <button type="button" class="clear" aria-label="Forget “{row.text}”" onmousedown={(event) => event.preventDefault()} onclick={(event) => { event.stopPropagation(); keep(recent.filter((one) => one !== row.text)); }}><Icon name="close" size={13} /></button>
                  {:else}
                    {@const { hit } = row}
                    {@const said = hit.says()}
                    <Bloom view={hit.view} flower={hit.f} size={44} />
                    <span class="title">{#if hit.view === "tokens"}<b lang="zh-Hant">{written(hit.one.token)}</b> {/if}{@render text(said.title)}</span>
                    <span class="says"><span class="id">{hit.view === "tokens" ? `Token ${hit.one.index}` : hit.one.id}</span>{#if said.where}<span class="where">{said.where}</span>{/if}<span class="bit">{@render text(said.bit)}</span></span>
                  {/if}
                </div>
              {/each}
            </div>
          {/if}
          {#if query && kept.length > limit}
            <div class="foot"><span>{limit} of {kept.length.toLocaleString("en-US")}</span>{#if limit < MOST}<button type="button" onmousedown={(event) => event.preventDefault()} onclick={() => { limit += SHOWN; }}>Show more</button>{/if}</div>
          {/if}
          {#if !query}
            <p class="note try">Try {#each TRY as one, i (one)}{#if i}{", "}{/if}<button type="button" lang={/[\u3400-\u9fff]/.test(one) ? "zh-Hant" : undefined} onmousedown={(event) => event.preventDefault()} onclick={() => run(one)}>{one}</button>{/each}</p>
          {/if}
        </div>
      </div>
    {/if}
  </div>
  <p class="hidden" aria-live="polite">{status}</p>
</div>

<style>
  .find { position: relative; z-index: 1; height: 44px; margin-top: 12px; }
  /* The box, which grows into the pane. */
  .box { position: absolute; left: 0; top: 0; width: 100%; isolation: isolate; border-radius: 10px; transition: width .38s var(--soak), border-radius .3s; }
  /* (Its glass lies under it. With the field in the glass itself, an iPhone drew the cursor above the box, as far off as the
     glass's shadow reaches.) */
  .box::before { content: ""; position: absolute; inset: 0; z-index: -1; border-radius: inherit; background: var(--card); box-shadow: inset 0 0 0 1px var(--line); transition: background-color .25s, box-shadow .25s; }
  .pane .box { width: max(100%, min(600px, 100vw - var(--gutter-left) - var(--gutter-right))); border-radius: 15px 17px 16px 18px; }
  .pane .box::before { background: color-mix(in srgb, var(--card) 58%, transparent); -webkit-backdrop-filter: blur(18px) saturate(1.5); backdrop-filter: blur(18px) saturate(1.5); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ink3) 26%, transparent), 0 20px 60px -12px #1a141040; }
  /* (Glass that doesn't frost what is behind it can't be read on.) */
  @media (prefers-reduced-transparency: reduce) { .pane .box::before { background: var(--card); } }
  @supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) { .pane .box::before { background: var(--card); } }
  .keyboard:focus-within::before { box-shadow: inset 0 0 0 1px var(--red), 0 0 0 1px var(--red), 0 20px 60px -12px #1a141040; }
  .line { position: relative; height: 44px; }
  .glass { position: absolute; inset: 0 auto 0 14px; display: grid; place-items: center; color: var(--ink3); pointer-events: none; transition: color .2s; }
  .box:focus-within .glass { color: var(--red); }
  input { display: block; width: 100%; height: 100%; padding: 0 0 0 42px; border: 0; border-radius: inherit; background: none; color: var(--ink); font: 17px var(--serif); text-overflow: ellipsis; outline: none !important; appearance: none; }
  input::placeholder { color: var(--ink3); opacity: 1; }
  input::-webkit-search-cancel-button, input::-webkit-search-decoration { display: none; }
  .end { position: absolute; inset: 0 7px 0 auto; display: flex; align-items: center; gap: 2px; pointer-events: none; }
  .end > * { pointer-events: auto; }
  kbd { min-width: 23px; margin-right: 4px; padding: 0 6px; border-radius: 7px 8px 6px 9px; background: var(--wash); color: var(--ink3); font: 14px/23px var(--serif); text-align: center; pointer-events: none; transition: opacity .2s; }
  .box:focus-within kbd { opacity: 0; }
  button { border: 0; background: none; cursor: pointer; }
  .count { padding: 0 6px; color: var(--red); font: 15px/30px var(--serif); transition: color .8s var(--soak); }
  .clear { flex: none; display: grid; place-items: center; width: 30px; height: 30px; padding: 0; border-radius: 50%; color: var(--ink3); transition: background-color .15s, color .15s; }

  .under { overflow: hidden; transition: height .24s var(--ease); }
  .inner { box-sizing: border-box; overflow: auto; overscroll-behavior: contain; padding: 2px 7px 8px; scrollbar-width: thin; scrollbar-color: color-mix(in srgb, var(--ink3) 45%, transparent) transparent; }
  p { margin: 0; }
  .head { padding: 2px 10px; color: var(--ink3); font: var(--type-meta); }
  .note { padding: 6px 10px 8px; color: var(--ink2); font: var(--type-small); text-wrap: pretty; }
  .note button { position: relative; padding: 0; color: var(--red); font: inherit; text-decoration: underline; text-decoration-color: color-mix(in srgb, currentColor 40%, transparent); text-underline-offset: 3px; }
  .note button::before { content: ""; position: absolute; inset: -9px -5px; }
  .try button:lang(zh-Hant) { font-family: var(--chinese); }
  .sorts { --glide-bg: color-mix(in srgb, var(--ink) 9%, transparent); --glide-radius: 13px 15px 12px 16px / 15px 12px 16px 13px; display: flex; flex-wrap: wrap; gap: 2px; padding: 2px 3px 6px; }
  .sorts button { height: 30px; padding: 0 11px; border-radius: 15px; color: var(--ink2); font: var(--type-meta); transition: color .2s; }
  .sorts button span { color: var(--ink3); }
  .sorts [aria-pressed="true"] { color: var(--ink); }

  /* The one looked at lies in a wash of its own petals' colour, which runs from row to row and turns from one to the next. */
  .list { --glide-bg: color-mix(in srgb, var(--now) 30%, transparent); --glide-radius: 13px 16px 12px 17px / 16px 13px 17px 12px; display: grid; }
  .list > :global(.glide-thumb) { transition: transform .2s var(--ease), height .2s var(--ease), width .2s var(--ease), opacity .15s, background-color .28s; }
  .option { --tone: var(--day); display: grid; grid-template-columns: 44px minmax(0, 1fr); gap: 0 11px; align-items: center; padding: 5px 12px 5px 7px; border-radius: 13px; color: var(--ink); cursor: pointer; animation: come .42s calc(var(--i) * 24ms) var(--soak) both; }
  :global(:root[data-theme="dark"]) .option { --tone: var(--night); }
  @media (prefers-color-scheme: dark) { :global(:root:not([data-theme])) .option { --tone: var(--night); } }
  @keyframes come { from { opacity: 0; translate: 0 7px; filter: blur(4px); } }
  .option > :global(canvas) { grid-row: span 2; transition: scale .35s var(--soak), rotate .45s var(--soak); }
  .option[aria-selected="true"] > :global(canvas) { scale: 1.1; rotate: -5deg; }
  .title { align-self: end; min-width: 0; overflow: hidden; font: 400 17.5px/23px var(--serif); text-overflow: ellipsis; white-space: nowrap; transition: color .2s; }
  .title b { margin-right: 3px; font: 700 19px/1 var(--chinese); }
  .option[aria-selected="true"] .title { color: var(--tone); }
  .says { align-self: start; display: flex; gap: 9px; min-width: 0; overflow: hidden; color: var(--ink2); font: var(--type-meta); white-space: nowrap; }
  .id { flex: none; color: var(--tone); }
  .where { flex: none; color: var(--ink3); }
  .bit { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  /* What was asked for, with a stroke of the same colour drawn under it. */
  mark { padding: 0 1px; margin: 0 -1px; border-radius: 3px; background: linear-gradient(transparent 58%, color-mix(in srgb, var(--petal, var(--wet)) 62%, transparent) 62% 88%, transparent 92%); color: inherit; }
  .said { grid-template-columns: 20px minmax(0, 1fr) auto; min-height: 40px; padding: 0 5px 0 12px; color: var(--ink3); }
  .said .title { align-self: center; color: var(--ink); }
  .foot { display: flex; align-items: center; justify-content: space-between; padding: 6px 12px 2px; color: var(--ink3); font: var(--type-meta); }
  .foot button { height: 30px; padding: 0 13px; border-radius: 13px 16px 12px 17px / 16px 13px 17px 12px; background: color-mix(in srgb, var(--ink) 8%, transparent); color: var(--ink); font: var(--type-meta); }
  @media (hover: hover) { .clear:hover, .foot button:hover { background: color-mix(in srgb, var(--ink) 13%, transparent); color: var(--ink); } .sorts button:hover { color: var(--ink); } }
  @media (max-width: 480px) {
    .title { white-space: normal; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; }
    .sorts { flex-wrap: nowrap; justify-content: space-between; overflow-x: auto; scrollbar-width: none; gap: 0; }
    .sorts button { flex: none; padding: 0 clamp(4px, 5vw - 13px, 8px); }
    .where { display: none; }
  }
  @media (max-width: 374px) { .sorts button { font-size: 14px; } }
  @media (max-width: 343px) { .sorts { padding-right: 20px; -webkit-mask-image: linear-gradient(90deg, #000 calc(100% - 22px), transparent); mask-image: linear-gradient(90deg, #000 calc(100% - 22px), transparent); } }
  @media (forced-colors: active) { .option[aria-selected="true"] { outline: 2px solid Highlight; } }
</style>
