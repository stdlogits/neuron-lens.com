<script lang="ts">
  import { onMount } from "svelte";
  import SiteHeader from "./SiteHeader.svelte";
  import SiteFooter from "./SiteFooter.svelte";
  import Explorer from "./explorer/Explorer.svelte";
  import { href, router, startRouter } from "./lib/router.svelte";
  import { ORIGIN } from "./lib/site";
  import { theme } from "./lib/theme";
  import { restoreDistinctive } from "./lib/reading.svelte";
  import { restoreTranslate } from "./lib/translate.svelte";
  import { watchKeys } from "./lib/keys.svelte";
  import { follow, passage } from "./lib/passage.svelte";
  import { letTipGo } from "./lib/tips";
  import { tips } from "@stdlogits/logprob";

  // About, the Guide and Credits load when first shown, so the explorer's first visit doesn't carry them; once the page
  // is idle they are fetched anyway, so going to them later is instant.
  const about = () => import("./pages/About.svelte");
  const guide = () => import("./pages/Guide.svelte");
  const credits = () => import("./pages/Credits.svelte");

  let ready = $state(false);
  onMount(() => {
    const stopRouter = startRouter();
    const stopTheme = theme.start();
    const stopKeys = watchKeys();
    restoreTranslate();
    restoreDistinctive();
    ready = true;
    const idle = window.requestIdleCallback ?? ((run: () => void) => setTimeout(run, 2000));
    idle(() => { void about().catch(() => {}); void guide().catch(() => {}); void credits().catch(() => {}); }, { timeout: 5000 });
    return () => { stopRouter(); stopTheme(); stopKeys(); };
  });

  // Daughter's page is not one of the site's (src/daughter): while it comes or goes the site keeps the page it had, and
  // once it is up the site is gone. Both can be on screen between, which lib/passage.svelte.ts says.
  let last: Exclude<typeof router.route.page, "daughter"> = "explore";
  const page = $derived.by(() => (router.route.page === "daughter" ? last : (last = router.route.page)));
  $effect(() => { if (ready) follow(router.route.page); });
  // A unit's address with ?card is its link card and nothing else: no header, no footer (explorer/LinkCard.svelte).
  const card = $derived(router.route.page === "explore" && Boolean(router.route.card) && router.route.index !== null);
  // Every view's address, without the query that only says how it is shown (?head, ?expert, ?graph). The
  // missing page has none and asks not to be indexed (scripts/site/unfurl.js also answers it 404).
  const canonical = $derived(router.route.page === "missing" ? null : ORIGIN + href(router.route).split("?")[0]);
  // One canonical link: the page may arrive with one (scripts/site/unfurl.js writes it for a model, a layer or a unit,
  // and the build for About, the Guide and Credits), which this keeps up to date rather than adding a second.
  $effect(() => {
    let link = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!canonical) return link?.remove();
    if (!link) {
      link = document.createElement("link");
      link.rel = "canonical";
      document.head.append(link);
    }
    link.href = canonical;
  });
</script>

<svelte:document onpointeroutcapture={letTipGo} />

<svelte:head>
  {#if !canonical}<meta name="robots" content="noindex" />{/if}
</svelte:head>

{#if card}
  {#await import("./explorer/LinkCard.svelte") then { default: LinkCard }}<LinkCard />{:catch}<p class="stale">This page has changed since it was opened. <a href={location.href}>Reload it</a>.</p>{/await}
{:else if passage.site !== "off"}
  {#if passage.site === "on"}<a class="skip" href="#main">Skip to content</a>{/if}
  <div class="site" class:under={passage.site === "under"} use:tips>
    <SiteHeader {page} />
    <main id="main" tabindex="-1">
      {#if ready}
        {#if page === "explore"}
          <Explorer />
        {:else if page === "about"}
          {#await about()}<div class="hold"></div>{:then { default: About }}<About />{:catch}<p class="stale">This page has changed since it was opened. <a class="prose-link" href={location.href}>Reload it</a>.</p>{/await}
        {:else if page === "guide"}
          {#await guide()}<div class="hold"></div>{:then { default: Guide }}<Guide />{:catch}<p class="stale">This page has changed since it was opened. <a class="prose-link" href={location.href}>Reload it</a>.</p>{/await}
        {:else if page === "credits"}
          {#await credits()}<div class="hold"></div>{:then { default: Credits }}<Credits />{:catch}<p class="stale">This page has changed since it was opened. <a class="prose-link" href={location.href}>Reload it</a>.</p>{/await}
        {:else}
          <!-- Loaded only for an address with no page: its drawings and the 404 neurons stay out of every other page. -->
          <!-- A tab opened before a deploy asks for a chunk that has since gone: it says so rather than stay blank. -->
          {#await import("./pages/NotFound.svelte") then { default: NotFound }}<NotFound />{:catch}<p class="stale">This page has changed since it was opened. <a class="prose-link" href={location.href}>Reload it</a>.</p>{/await}
        {/if}
      {/if}
    </main>
    <SiteFooter />
  </div>
{/if}
{#if passage.Hers}{@const Hers = passage.Hers}<Hers />{/if}

<style>
  .site { display: flex; flex-direction: column; min-height: 100svh; }
  /* Behind Daughter's page: laid out, so it is there when hers is left, and out of sight, reach and hearing. */
  .site.under { position: fixed; inset: 0; overflow: hidden; visibility: hidden; }
  /* The header sits a section from the page's title (its own padding and this), and the footer a section and its own padding below. */
  main { flex: 1; display: grid; grid-template-columns: minmax(0, 1fr); align-content: start; width: 100%; max-width: var(--page); margin: 0 auto; padding: calc(var(--space-section) - var(--space-item)) var(--gutter-right) var(--space-section) var(--gutter-left); }
  main:focus { outline: none; }
  .skip { position: fixed; left: var(--s2); top: var(--s2); z-index: 60; padding: var(--s2) var(--s4); border-radius: var(--r-pill); background: var(--ink); color: var(--paper); font: var(--type-control); transform: translateY(-200%); }
  .skip:focus { transform: none; }
  .stale { color: var(--ink2); font: var(--type-body); }
  /* While a page's script arrives, the footer stays below the screen rather than jump down once it's in. */
  .hold { min-height: 100svh; }
</style>
