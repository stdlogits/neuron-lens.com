<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { cubicInOut } from "svelte/easing";
  import { fade } from "svelte/transition";
  import { MorphText, Segmented, Tabs, ThemeButton, hideTip, reducedMotion, showTip, tips } from "@stdlogits/logprob";
  import { percent } from "../lib/data";
  import { go, href, router } from "../lib/router.svelte";
  import { passage } from "../lib/passage.svelte";
  import { theme } from "../lib/theme";
  import { FIRSTS, beds, isSide, ofLetter, placeOf, type Bed, type Side, type View } from "./beds.svelte";
  import { director } from "./director.svelte";
  import { tabIcon } from "./favicon";
  import { KINDS, tintTip } from "./kinds";
  import { reading } from "./reading.svelte";
  import { moonNow } from "./moon";
  import { gloss, neuron } from "./neurons";
  import type { Answer } from "./search";
  import { written } from "./paint";
  import { FAMILY, LINES, REPORT, WEIGHTS } from "./words";
  import { nearest, type Seat, type Tree } from "./tree";
  import Circuit from "./Circuit.svelte";
  import Find from "./Find.svelte";
  import Mark from "./Mark.svelte";
  import Poem from "./Poem.svelte";
  import Whole from "./Whole.svelte";
  import UnitView from "./Unit.svelte";
  import "./daughter.css";

  /** A pointer on its way elsewhere crosses the name too, so the site is made ready behind only once one stays on it. */
  let lingers = 0;
  let root: HTMLElement, hero: HTMLElement, words: HTMLElement, mark: HTMLElement, tools: HTMLElement, below: HTMLElement;
  let field = $state<HTMLInputElement>();

  const tree = $derived(director.tree);
  /** The links that stand on the flowers. After a sweep they are changed for the new tree's a few at a time, so that no
   * one frame has all of them to do. */
  interface Link { at: Seat; of: Bed["ones"][number]; view: View }
  const linksOf = (tree: Tree | null, { view, ones }: Bed): Link[] => tree?.seats.map((at) => ({ at, of: ones[at.f], view })).sort((a, b) => a.at.f - b.at.f) ?? [];
  let links = $state.raw<Link[]>(linksOf(director.tree, director.bed));
  let laying = $state(false);
  let borne = director.view;
  $effect.pre(() => {
    const next = linksOf(tree, director.bed), { view } = director;
    return untrack(() => {
      const swept = view !== borne && director.landed;
      borne = view;
      if (!swept) { links = next; laying = false; return; }
      laying = true;
      let from = 0, frame = requestAnimationFrame(function lay() {
        const to = from + 90, done = to >= next.length && to >= links.length;
        links = done ? next : [...next.slice(0, to), ...links.slice(to)];
        from = to;
        if (done) laying = false; else frame = requestAnimationFrame(lay);
      });
      return () => cancelAnimationFrame(frame);
    });
  });

  // --- the chosen one -----------------------------------------------------------------------------------------------
  const route = $derived(router.route);
  interface Spot { view: View; layer: number; index: number }
  let kept: Spot = { view: "mlp", ...FIRSTS.mlp };
  /** What the address asks for. */
  const asked = $derived.by(() => {
    if (route.page === "daughter" && !route.whole) kept = { view: route.view, ...(route.layer === null || route.index === null ? FIRSTS[route.view] : { layer: route.layer, index: route.index }) };
    return kept;
  });
  /** What the page below the tree is on. It changes with the tree, or at once when the tree is off the screen. */
  let chosen = $state.raw<{ view: View; flower: number }>({ view: "mlp", flower: 0 });
  /** What the circuit, the page's colour and heading, and the text under it are on: the same, each a little after the one
   * before, so that no one frame has all of a change to do and the petals fall on through it. The text is changed once the
   * last one's words have dried away. */
  let toned = $state.raw(untrack(() => chosen)), traced = $state.raw(untrack(() => chosen)), read = $state.raw(untrack(() => chosen));
  /** How long the words take to go (daughter.css), and a frame over. */
  const DRY = 190;
  $effect(() => {
    const next = chosen;
    if (untrack(() => toned === next && traced === next && read === next)) return;
    const rest: [after: number, change: () => void][] = [[0, () => { traced = next; }], [0, () => { toned = next; }], [reducedMotion() ? 0 : DRY, () => { read = next; }]];
    let frame = 0, timer = 0;
    // (Each in a task of its own. Changed inside a frame, letters that turn would show the new text for that one first.)
    const go = () => { frame = requestAnimationFrame(() => {
      const [after, change] = rest.shift()!;
      timer = window.setTimeout(() => { change(); if (rest.length) go(); }, after);
    }); };
    go();
    return () => { cancelAnimationFrame(frame); clearTimeout(timer); };
  });
  /** The last looked at in each view, to come back to. */
  const last: Partial<Record<View, Spot>> = {};
  let lastSide = $state<Side>("ov");
  const settle = () => {
    const { view, layer, index } = asked, bed = beds.have[view];
    if (!bed) { void beds.load(view).catch(() => {}); return; }
    const flower = beds.at(view, layer, index);
    // (An address may name one that isn't in the catalog, because it never fires.)
    if (flower < 0) { if (route.page === "daughter") go(href({ page: "daughter", view, layer: null, index: null }), { replace: true }); return; }
    last[view] = asked;
    if (view !== director.view && director.inSight()) return;
    if (view !== chosen.view || flower !== chosen.flower) chosen = { view, flower };
  };
  settle();
  untrack(() => { toned = traced = read = chosen; });
  // (A tree that has just been changed for another has its links to lay first.)
  $effect(() => {
    void [asked, beds.have, director.view, laying];
    if (!laying) untrack(settle);
  });
  $effect(() => { const { view } = asked; untrack(() => { if (isSide(view)) lastSide = view; director.show(view); }); });

  const bed = $derived(beds.have[chosen.view]!);
  const one = $derived(bed.ones[chosen.flower]);
  const seat = $derived(director.view === chosen.view ? tree?.seats.find(({ f }) => f === chosen.flower) : undefined);
  /** What the chosen one is for: the pointer, the tab and the page below take its colour. */
  const role = $derived(beds.have[toned.view]!.ones[toned.flower].kind);
  $effect(() => { const of = role; untrack(() => director.colour(of)); });
  $effect(() => {
    // (At an address of its own there is no other page whose icon this could be.)
    const pigment = director.resting || passage.site === "off" ? KINDS[role].pigment : null, { view } = read;
    // (A tab's icon can wait for the page.)
    const later = setTimeout(() => tabIcon(pigment, view), pigment ? 260 : 0);
    return () => clearTimeout(later);
  });
  function open(view: View, layer: number, index: number, replace = false) {
    hideTip();
    go(href(placeOf(view, { layer, index })), { replace });
  }
  // --- all of it at once --------------------------------------------------------------------------------------------
  const whole = $derived(route.page === "daughter" && Boolean(route.whole) && !director.plain);
  /** Whether that was opened from here, so that closing it goes back rather than on. */
  let from = false;
  let soon = $state(false);
  function widen() { hideTip(); from = true; go("/daughter/whole"); }
  $effect(() => { if (!whole) from = false; });
  function narrow() { if (from) history.back(); else go(href(placeOf(chosen.view, one)), { replace: true }); from = false; }
  const pick = (of: Bed, f: number, replace = false) => open(of.view, of.ones[f].layer, of.ones[f].index, replace);
  const step = (by: number, replace = true) => pick(bed, (chosen.flower + by + bed.ones.length) % bed.ones.length, replace);

  $effect(() => {
    const at = seat;
    if (at) untrack(() => director.choose(at));
  });

  // --- what the tree bears ------------------------------------------------------------------------------------------
  const KIND_OF = { mlp: "mlp", ov: "attention", q: "attention", k: "attention", tokens: "tokens" } as const;
  const group = $derived(KIND_OF[asked.view]);
  const GROUPS = [{ value: "mlp" as const, label: "MLP" }, { value: "attention" as const, label: "Attention" }, { value: "tokens" as const, label: "Tokens" }];
  const SIDE_TABS = [{ value: "ov" as const, label: "OV", hint: "What it carries forward" }, { value: "q" as const, label: "Q", hint: "What it looks back for" }, { value: "k" as const, label: "K", hint: "What it can be found by" }];
  /** Another view on the tree, at the one last looked at there. */
  function turnTo(view: View) {
    hideTip();
    const at = last[view];
    go(href(at ? placeOf(view, at) : { page: "daughter", view, layer: null, index: null }));
  }
  const SAYS: [View, string][] = [
    ["mlp", "Each blossom is one of its 256 MLP neurons, in the colour of what it fires on."], ["ov", "Each flower is one of its 424 OV neurons, which carry an earlier character forward."],
    ["q", "Each flower is one of its 492 Q neurons, which choose what to look back for."], ["k", "Each flower is one of its 495 K neurons, which mark a character to be found."], ["tokens", "Each petal is one of the 383 characters and marks it knows."],
  ];
  const WHAT = { mlp: ["blossom", "blossoms"], ov: ["flower", "flowers"], q: ["flower", "flowers"], k: ["flower", "flowers"], tokens: ["petal", "petals"] } as const;

  // --- the tree under the pointer -----------------------------------------------------------------------------------
  let over = $state.raw<Seat | null>(null);
  let query = $state("");
  /** The flowers that the search has found, in every bed; and the one of them that is looked at. */
  let lit_ = $state.raw<Answer["lit"] | null>(null), peeked = $state<number | null>(null);
  /** One chosen from the search may be on another tree, or further down than the window: it is shown once it stands there. */
  let sought = $state.raw<Spot | null>(null);
  function visit(view: View, layer: number, index: number) { sought = { view, layer, index }; open(view, layer, index); }
  $effect(() => {
    const to = sought, at = seat;
    if (!to || !at || director.sweeping || chosen.view !== to.view || one.layer !== to.layer || one.index !== to.index) return;
    untrack(() => {
      sought = null;
      const y = hero.getBoundingClientRect().top + at.y;
      if (y < 90 || y > innerHeight - 110) scrollBy({ top: y - innerHeight * 0.42, behavior: reducedMotion() ? "instant" : "smooth" });
    });
  });
  /** Find what has to do with a character in the tree, which may be off the screen by now. */
  function seek(letter: string) {
    query = letter;
    const box = field?.getBoundingClientRect();
    if (box && (box.bottom < 0 || box.top > innerHeight)) field!.scrollIntoView({ block: "center", behavior: reducedMotion() ? "instant" : "smooth" });
  }
  /** One kind of neuron asked for, from the key under the tree. */
  let kind = $state<number | null>(null);
  const found = $derived.by(() => {
    const hits = lit_ ? lit_[director.view] ?? new Set<number>() : null;
    if (kind === null) return hits;
    return new Set(director.bed.ones.flatMap((of, f) => (of.kind === kind && (!hits || hits.has(f)) ? [f] : [])));
  });
  const lifted = $derived(new Set([...(reading.letter ? ofLetter(director.bed, reading.letter) : []), ...(over ? [over.f] : []), ...(peeked === null ? [] : [peeked])]));
  const tally = $derived.by(() => { const { ones } = beds.have[asked.view] ?? director.bed; return KINDS.map((_, k) => ones.filter((of) => of.kind === k).length); });
  $effect(() => { const shown = found, up = lifted; if (!director.sweeping) untrack(() => director.mood(shown, up)); });
  $effect(() => { if (director.sweeping) untrack(() => { over = null; moonlit = false; hideTip(); }); });

  function hover(event: PointerEvent) {
    const box = hero.getBoundingClientRect(), x = event.clientX - box.left, y = event.clientY - box.top;
    if (event.pointerType === "touch") return;
    director.stir(x, y);
    const next = tree && !director.sweeping && !(event.target as Element).closest(".words, header") ? nearest(tree, x / director.across, y, 0.72) : null;
    if (next === over && (next || moonlit === onMoon(x, y))) return;
    over = next;
    moonlit = !next && onMoon(x, y);
    if (next) say(next); else if (moonlit) sayMoon(box); else hideTip();
  }
  /** The pointer is on the moon, by night. */
  let moonlit = false;
  const onMoon = (x: number, y: number) => theme.mode === "dark" && !!tree && !director.sweeping && Math.hypot(x - tree.moon.x * director.across, y - tree.moon.y) < tree.moon.r;
  function sayMoon({ left, top }: DOMRect) {
    const { x, y, r } = tree!.moon, { name, english, lit } = moonNow(new Date()), half = r * 0.5;
    tintTip(null);
    showTip(new DOMRect(left + x * director.across - half, top + y - half, half * 2, half * 2), { title: name, lang: "zh", body: english, sub: `Tonight, ${percent(lit, 0)} lit` }, { wait: true });
  }
  function say(at: Seat) {
    const { view, ones } = director.bed, of = ones[at.f], box = hero.getBoundingClientRect(), r = at.r * 1.1, entry = gloss(of.token);
    const act = view === "mlp" ? neuron(of.layer, of.index).act : isSide(view) ? beds.unit(view, of.layer, of.index)?.act : null;
    tintTip(of.kind);
    showTip(new DOMRect(box.left + at.x * director.across - r, box.top + at.y - r, r * 2, r * 2), {
      title: written(of.token), lang: "zh", roman: entry ? [entry[0], view === "tokens" ? "" : entry[1]].filter(Boolean).join(", ") || undefined : undefined, body: of.title || undefined,
      sub: act ? `${of.id}, fires on ${percent(act.rate, 1)} of characters` : seenAs(of.token),
    }, { wait: true });
  }
  const seenAs = (token: string) => { const to = beds.letters?.find((of) => of.token === token); return to ? `Seen ${to.count.toLocaleString("en-US")} times` : undefined; };
  function press(event: MouseEvent) {
    if (!tree || director.sweeping || (event.target as Element).closest("a, button, input, .words, header")) return;
    const box = hero.getBoundingClientRect(), at = nearest(tree, (event.clientX - box.left) / director.across, event.clientY - box.top, 1.6);
    if (at) pick(director.bed, at.f);
  }
  /** The nearest flower that way on the tree. */
  function toward(dx: number, dy: number) {
    if (!tree || !seat) return;
    let best: Seat | null = null, least = Infinity;
    for (const one of tree.seats) {
      const x = one.x - seat.x, y = one.y - seat.y, on = x * dx + y * dy, off = Math.abs(x * dy - y * dx);
      if (on < tree.gap * 0.3) continue;
      const far = on + off * 2.6;
      if (far < least) { least = far; best = one; }
    }
    if (best) pick(director.bed, best.f, true);
  }
  function keys(event: KeyboardEvent) {
    if (director.waiting) return;
    // (The site is laid out behind this page, and listens for some of the same keys.)
    if (/^[jk/r]$/.test(event.key)) event.stopPropagation();
    if (!director.resting || whole || event.metaKey || event.ctrlKey || event.altKey || (event.target as Element).closest?.("input")) return;
    const { key } = event;
    // (Not from a circuit in full screen, which the search box is behind.)
    if (key === "/") { event.preventDefault(); if (!root.querySelector('[aria-modal="true"]')) field?.focus(); return; }
    const by = key === "ArrowRight" || key === "j" ? 1 : key === "ArrowLeft" || key === "k" ? -1 : 0, on = Boolean((event.target as Element).closest?.(".blossoms"));
    if (on && key.startsWith("Arrow")) { event.preventDefault(); toward(key === "ArrowRight" ? 1 : key === "ArrowLeft" ? -1 : 0, key === "ArrowDown" ? 1 : key === "ArrowUp" ? -1 : 0); }
    else if (by && (on || key === "j" || key === "k" || !(event.target as Element).closest?.("button"))) { event.preventDefault(); step(by); }
    else return;
    if (on) requestAnimationFrame(() => hero.querySelector<HTMLElement>('.blossoms a[aria-current="true"]')?.focus({ preventScroll: true }));
  }

  // --- characters, wherever they stand ------------------------------------------------------------------------------
  let lit: Element | null = null;
  const HEARS = { mlp: ["neuron fires on it", "neurons fire on it"], ov: ["OV neuron carries it", "OV neurons carry it"], q: ["Q neuron fires on it", "Q neurons fire on it"], k: ["K neuron fires on it", "K neurons fire on it"] } as const;
  function letterAt(event: Event) {
    const on = event.target as Element, at = on.closest?.<HTMLElement>("[data-zi]") ?? null;
    // Only a flower's card takes its colour.
    if (on.closest?.("button, [data-tip], [data-zi]") && !on.closest(".node, .blossoms")) tintTip(null);
    // (A tap tells of it once more, the tips having put away whatever showed as the finger came down.)
    if (at === lit && event.type !== "click") return;
    if (lit && !at) hideTip();
    lit = at;
    reading.letter = at?.dataset.zi ?? "";
    if (!at?.dataset.zi) return;
    const token = at.dataset.zi, entry = gloss(token), { view } = director.bed, count = view === "tokens" ? 0 : ofLetter(director.bed, token).size;
    if (entry) showTip(at, { title: written(token), lang: "zh", roman: entry[0] || undefined, body: entry[2], sub: view === "tokens" ? seenAs(token) : count ? `${count} ${HEARS[view][count === 1 ? 0 : 1]}` : undefined });
  }
  const letterGone = () => { if (lit) { lit = null; reading.letter = ""; hideTip(); } };

  let said = $state(0);

  // --- the ring round the chosen blossom ----------------------------------------------------------------------------
  let ring = $state<SVGSVGElement>();
  // How far the ring stands off its place, and how much of it shows, which the passage says.
  let away = $state(false), words_ = $state(false);

  /** What is written among the flowers soaks into the paper once they have come to rest, one name after another. */
  const soaks = (_: Element, { nth }: { nth: number }) => ({ delay: director.resting ? 220 + nth * 70 : 0, duration: director.resting && !reducedMotion() ? 1000 : 0, easing: cubicInOut, css: (t: number) => `opacity: ${t}; filter: blur(${(1 - t) * 5}px)` });

  onMount(() => {
    director.hold({ root, hero, words, mark, tools, lamp: () => root.querySelector(".theme") });
    director.onframe = (x, y, shown, drawn) => {
      if (!ring) return;
      ring.style.transform = `translate(${x}px, ${y}px)`;
      ring.style.opacity = String(shown * Math.min(1, drawn * 6));
      ring.style.strokeDasharray = drawn < 1 ? `${drawn} 2` : "none";
    };
    const watch = new IntersectionObserver(([entry]) => { away = !entry.isIntersecting && entry.boundingClientRect.top > 0; });
    watch.observe(below);
    // (On a low screen the page's first words reach down to where the card of the chosen one floats. It waits for them.)
    const under = new IntersectionObserver(([entry]) => { words_ = entry.isIntersecting; }, { rootMargin: "-80% 0px 0px" });
    under.observe(words);
    const seen = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) director.wake(); }, { rootMargin: "60px" });
    seen.observe(hero);
    let wide = innerWidth, tall = innerHeight;
    // (Only the large tree is as tall as the window lets it be; a phone's bars coming and going change nothing.)
    const refit = () => {
      if (innerWidth === wide && (innerHeight === tall || director.tree?.groups.length)) return;
      [wide, tall] = [innerWidth, innerHeight];
      over = null;
      hideTip();
      director.resized();
    };
    addEventListener("resize", refit);
    // The page moves under the hover card: it fades, and comes back when the pointer next moves. (A finger's stays until
    // then, since lifting it is not leaving.)
    const scrolled = () => { letterGone(); if (over || moonlit) { over = null; moonlit = false; hideTip(); } };
    addEventListener("scroll", scrolled, { passive: true });
    // (Left at once, the name would still have the other page made ready: which is by then this one, behind the site.)
    return () => { clearTimeout(lingers); director.hold(null); director.onframe = null; watch.disconnect(); seen.disconnect(); removeEventListener("resize", refit); removeEventListener("scroll", scrolled); hideTip(); tabIcon(null); };
  });

  // The page's title while it is up. (The site behind it has set its own, and it is given back.)
  $effect(() => {
    if (!director.resting) return;
    const before = document.title, mine = (document.title = `${whole ? "The whole model" : `${bed.view === "tokens" ? written(one.token) : one.id}, ${one.title}`} · Daughter · Neuron Lens`);
    return () => { if (document.title === mine) document.title = before; };
  });
</script>

<svelte:window onkeydowncapture={keys} />

<!-- svelte-ignore a11y_no_static_element_interactions, a11y_mouse_events_have_key_events, a11y_click_events_have_key_events -->
<div class="daughter" class:over={director.over} class:resting={director.resting} class:sweeping={director.sweeping} class:english={reading.english} inert={!director.resting && director.over ? true : undefined} style:--by-day={KINDS[role].ink[0]} style:--by-night={KINDS[role].ink[1]} bind:this={root} onpointerover={letterAt} onfocusin={letterAt} onclick={(event) => { if (matchMedia("(hover: none)").matches) letterAt(event); }} onpointerleave={(event) => { if (event.pointerType !== "touch") letterGone(); }}>
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <section class="hero" data-leaf bind:this={hero} onpointermove={hover} onpointerleave={() => { over = null; moonlit = false; hideTip(); }} onclick={press}>
    <header use:tips>
      <a class="mark" href="/" bind:this={mark} onpointerenter={() => { lingers = window.setTimeout(() => director.ready(), 140); }} onpointerleave={() => clearTimeout(lingers)} onfocus={() => director.ready()}>Neuron Lens</a>
      <div class="tools" data-in bind:this={tools}><ThemeButton theme={director.light} /></div>
    </header>

    <div class="words" bind:this={words} use:tips>
      <h1><span data-in>Daughter</span> <span class="seal" lang="zh" data-in="0.5">神镜</span></h1>
      <p class="lead" data-in>A very small language model that seventeen AI agents trained on their own Chinese poetry.</p>
      <p class="lead bears" data-in>{#each SAYS as [view, text] (view)}<span class:off={view !== asked.view} aria-hidden={view !== asked.view}>{text}</span>{/each}</p>
      <div class="views" data-in>
        <Segmented options={GROUPS} value={group} onchange={(to: "mlp" | "attention" | "tokens") => turnTo(to === "attention" ? lastSide : to)} label="What the tree shows" />
        <div class="sides" class:off={group !== "attention"} inert={group !== "attention"}><Tabs options={SIDE_TABS} value={lastSide} onchange={(to: Side) => turnTo(to)} label="Kind of attention neuron" /></div>
      </div>
      {#if !director.plain}<button type="button" class="widen" data-in onpointerenter={() => { soon = true; }} onfocus={() => { soon = true; }} onclick={widen}><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M6.5 7.200C9 11.500 15 11.500 18.200 8M5.200 14C9.500 12 13 13.500 16.800 18M12 4.500C11 9 13.500 14 9.500 19" />{#each [0, 1, 2, 3, 4, 5, 6, 7, 8] as k (k)}<circle cx={12 + 9 * Math.cos(k * 0.698)} cy={12 + 9 * Math.sin(k * 0.698)} r={k % 3 ? 2 : 2.7} />{/each}</svg>See the whole model</button>{/if}
      <Find bind:query bind:lit={lit_} bind:field peek={(hit) => { peeked = hit && hit.view === director.view ? hit.f : null; }} {visit} tally={found ? `${found.size} ${WHAT[director.view][found.size === 1 ? 0 : 1]}` : ""} />
    </div>

    {#if tree}
      <nav class="blossoms" class:plain={director.plain} class:moving={director.moving || director.across !== 1} inert={director.sweeping || laying} aria-label={director.view === "tokens" ? "Tokens" : "Neurons"}>
        {#each links as { at, of, view } (at.f)}
          {@const current = at.f === seat?.f}
          <a href={href(placeOf(view, of))} style:left="{at.x * director.across}px" style:top="{at.y}px" style:width="{at.r * 1.9}px" style:height="{at.r * 1.9}px" style:font-size={director.plain ? `${at.r}px` : null} style:--wash={director.plain ? [...KINDS[of.kind].pigment].reverse().join() : null} data-letter={director.plain ? written(of.token) : undefined} class:faint={found && !found.has(at.f)} tabindex={current ? 0 : -1} aria-current={current ? "true" : undefined} aria-label="{of.id}: {of.title}" onclick={hideTip} onfocus={(event) => { if (event.currentTarget.matches(":focus-visible")) say(at); }} onblur={hideTip}></a>
        {/each}
        {#each tree.names as at, nth (`${director.view} ${at.text}`)}<span class="limb" in:soaks={{ nth }} class:over={tree.groups.length > 0} style:left="{at.x * director.across}px" style:top="{at.y}px" data-in="1.2">{at.text}</span>{/each}
        {#each tree.groups as at, nth (`${director.view} ${at.layer} ${at.kind}`)}<button type="button" class="group" in:soaks={{ nth }} out:fade={{ duration: director.resting ? 200 : 0 }} style:left="{at.x * director.across}px" style:top="{at.y}px" data-in="1.2" aria-pressed={kind === at.kind} class:dim={kind !== null && kind !== at.kind} onclick={() => { kind = kind === at.kind ? null : at.kind; }}><Mark kind={at.kind} size={16} view={director.view} />{KINDS[at.kind].name} <span class="many">{at.count}</span></button>{/each}
        {#if seat}
          <span class="ring" style:translate="{seat.x * director.across}px {seat.y}px" aria-hidden="true">
            <svg bind:this={ring} viewBox="-50 -50 100 100" style:width="{(director.view === "tokens" ? seat.r * 2.1 : tree.gap) * 1.62}px"><path pathLength="1" d="M 30 -29 C 12 -46 -21 -43 -35 -22 C -49 2 -36 35 -8 41 C 20 46 44 24 42 -3 C 41 -20 31 -32 15 -38" /></svg>
          </span>
        {/if}
      </nav>
    {/if}

  </section>

  {#if !tree?.groups.length}<div class="kinds" transition:fade={{ duration: director.resting ? 320 : 0 }} data-in="0.6" use:tips role="group" aria-label="What they are for">
    {#each KINDS as { name, note }, k (name)}
      <button type="button" aria-pressed={kind === k} class:dim={kind !== null && kind !== k} data-tip={note} onclick={() => { kind = kind === k ? null : k; }}><span class="shape">{#key asked.view}<span transition:fade={{ duration: 420 }}><Mark kind={k} size={18} view={asked.view} /></span>{/key}</span>{name} <span class="count"><MorphText text={String(tally[k])} /></span></button>
    {/each}
  </div>{/if}

  <main id="daughter-reading" tabindex="-1" bind:this={below} use:tips>
    <Circuit view={traced.view} flower={traced.flower} {open} />
    <UnitView view={read.view} flower={read.flower} to={toned} {seek} />
  </main>

  <footer class="colophon" data-leaf use:tips>
    <div class="spoken">
      <Poem text={LINES[said][0]} english={LINES[said][1]} on={reading.english} />
      <p class="signed">– Daughter</p>
    </div>
    <div class="family">
      <h2>Her family</h2>
      <p>Seventeen agents, a lead and sixteen it called on, each took a one-character name and raised Daughter together. It was born on December 18, 2026.</p>
      <ul class="seals">
        {#each FAMILY as [name, meaning, given], i (name)}<li><button type="button" class="chop" style:--i={i} lang="zh-Hant" data-tip-title={meaning} data-tip={given} aria-label="{name}, {meaning}: {given}">{name}</button></li>{/each}
      </ul>
      <div class="links">
        <button type="button" class="another" onclick={() => { said = (said + 1) % LINES.length; }}>Another line by Daughter</button>
        <a href={REPORT} target="_blank" rel="noopener">OpenAI’s report</a>
        <a href={WEIGHTS} target="_blank" rel="noopener">Weights</a>
        <a href="/">Back to Neuron Lens</a>
      </div>
    </div>
  </footer>

  {#if director.resting && away && !words_}
    <a class="slip" out:fade={{ duration: 180 }} href="#daughter-reading" onclick={(event) => { event.preventDefault(); below.focus({ preventScroll: true }); below.scrollIntoView({ behavior: reducedMotion() ? "instant" : "smooth", block: "start" }); }}>
      <span class="slip-letter" lang="zh-Hant">{written(one.token)}</span><span class="slip-label">{one.title}</span><span class="id">{chosen.view === "tokens" ? "" : one.id}</span>
    </a>
  {/if}
  {#if director.resting && !director.plain}<Whole want={whole} {soon} close={narrow} visit={open} />{/if}
</div>
