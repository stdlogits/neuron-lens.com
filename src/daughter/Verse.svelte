<script lang="ts">
  // A line of her Chinese and its English in one place. Turning it over, the characters soak away one after another as
  // the English soaks in, and it can be turned back half way.
  import { gloss } from "./neurons";
  import { reading } from "./reading.svelte";

  let { text, english, on }: { text: string; english: string; on: boolean } = $props();

  type Piece = { text: string; hit: boolean; to: boolean };
  /** The line cut into its characters, or the English into its words, each saying whether it is the marked one, and
   * whether it is the one that a neuron of attention there looks at. */
  function pieces(line: string, words: boolean): Piece[] {
    const out: Piece[] = [], plain = { hit: false, to: false };
    for (const [, before = "", hit = "", to = ""] of line.matchAll(/([^⟦⟪]*)(?:⟦([^⟧]*)⟧|⟪([^⟫]*)⟫)?/g)) {
      out.push(...(words ? before.match(/\s+|[^\s]+/g) ?? [] : [...before]).map((text) => ({ text, ...plain })));
      if (hit || to) out.push({ text: hit || to, hit: Boolean(hit), to: Boolean(to) });
    }
    return out;
  }
  const chinese = $derived(pieces(text.replace(/^~|~$/g, ""), false));
  const words = $derived(pieces(english, true));
  const shown = (token: string) => (token === "~" ? "\u3000" : token === "⏎" ? "\u3000" : token);
  /** The characters with what follows them on their line, since no line of Chinese begins with a stop, a comma or a space. */
  const kept = $derived.by(() => {
    const out: [Piece, number][][] = [];
    chinese.forEach((piece, i) => { if (i && /^[\s。，、？！；：…～」』）,.?!;:]/.test(shown(piece.text))) out.at(-1)!.push([piece, i]); else out.push([[piece, i]]); });
    return out;
  });

  // A thread from where it fires back to what it looks at: over the line, or, where that is on the line above, up to its foot.
  let line = $state<HTMLElement>(), thread = $state("");
  const joined = $derived(chinese.some(({ to }) => to));
  $effect(() => {
    if (!joined || !line) return;
    const side = line, lay = () => {
      const [hit, to] = [".hit", ".to"].map((of) => side.querySelector<HTMLElement>(of)!), at = (of: HTMLElement) => [of.offsetLeft + of.offsetWidth / 2, of.offsetTop + of.offsetHeight * 0.1];
      const [x0, y0] = at(hit), [x1, y1] = at(to), rise = Math.min(15, 6 + Math.abs(x1 - x0) * 0.09), foot = to.offsetTop + to.offsetHeight * 0.92, half = (y0 - 4 + foot) / 2;
      thread = y0 - y1 > to.offsetHeight / 2 ? `M ${x0} ${y0 - 4} C ${x0} ${half} ${x1} ${half} ${x1} ${foot}` : `M ${x0} ${y0 - 4} C ${x0 + (x1 - x0) * 0.2} ${Math.min(y0, y1) - rise} ${x0 + (x1 - x0) * 0.8} ${Math.min(y0, y1) - rise} ${x1} ${y1 + 1}`;
    };
    const watch = new ResizeObserver(lay);
    watch.observe(side);
    return () => watch.disconnect();
  });
</script>

<span class="verse" class:on>
  <span class="side" lang="zh-Hant" aria-hidden={on} bind:this={line}>
    {#each kept as together, n (n)}<span class="together">{#each together as [piece, i] (i)}<span class="piece" class:hit={piece.hit} class:to={piece.to} class:same={reading.letter && piece.text === reading.letter} style:--i={i} data-zi={gloss(piece.text) && !/[~⏎ ]/.test(piece.text) ? piece.text : undefined}>{shown(piece.text)}</span>{/each}</span>{/each}
    {#if thread}<svg class="thread" aria-hidden="true"><path pathLength="1" d={thread} /></svg>{/if}
  </span>
  <span class="side english" aria-hidden={!on}>
    {#each words as piece, i (i)}{#if /^\s+$/.test(piece.text)}{" "}{:else}<span class="piece" class:hit={piece.hit} class:to={piece.to} class:cut={piece.text === "/"} style:--i={i}>{piece.text.trim() === "/" ? "/" : piece.text}</span>{/if}{/each}
  </span>
</span>

<style>
  .verse { display: grid; align-items: center; }
  .side { grid-area: 1 / 1; min-width: 0; }
  .side[aria-hidden="true"] { pointer-events: none; user-select: none; }
  .piece { position: relative; display: inline-block; white-space: pre; transition: opacity 420ms var(--soak), filter 420ms var(--soak), translate 420ms var(--soak), color 800ms var(--soak), text-decoration-color 800ms var(--soak); transition-delay: calc(var(--i) * 14ms); }
  /* Whichever side is away has soaked into the paper: gone soft and a little sunk. */
  .side[aria-hidden="true"] .piece { opacity: 0; filter: blur(5px); translate: 0 0.12em; }
  .english .piece { white-space: normal; transition-delay: calc(var(--i) * 26ms); }
  .side[lang] { font-family: var(--chinese); letter-spacing: 0.06em; }
  .together { white-space: nowrap; }
  .english { font-family: var(--serif); font-size: 0.74em; font-style: italic; line-height: 1.5; text-wrap: pretty; }
  .cut { color: var(--ink3); font-style: normal; }
  .hit { color: var(--red); }
  /* The character it fired on sits in a wash of the blossoms' red, and has the open ring that marks a fine word in a Chinese poem. */
  .side[lang] .hit::before { content: ""; position: absolute; z-index: -1; inset: -0.12em -0.22em -0.16em -0.28em; border-radius: 56% 44% 52% 48% / 47% 58% 42% 53%; --own: var(--wet); background: radial-gradient(closest-side, color-mix(in srgb, var(--own) 15%, transparent), color-mix(in srgb, var(--own) 21%, transparent) 74%, color-mix(in srgb, var(--own) 34%, transparent) 90%, transparent); rotate: calc(var(--i) * 37deg); transition: scale 620ms var(--soak), --own 800ms var(--soak); }
  .side[lang][aria-hidden="true"] .hit::before { scale: 0.2; }
  .side[lang] .hit::after { content: ""; position: absolute; left: calc(50% - 0.03em); top: -0.22em; width: 0.2em; height: 0.2em; translate: -50% 0; border: 1.5px solid var(--red); border-radius: 50%; transition: border-color 800ms var(--soak); }
  .same { color: var(--red); }
  .to { text-decoration: underline; text-decoration-color: var(--red); text-decoration-thickness: 1.5px; text-underline-offset: 0.24em; }
  .side[lang] { position: relative; }
  .thread { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; fill: none; stroke: var(--red); stroke-width: 1.25; stroke-linecap: round; pointer-events: none; transition: opacity 300ms, stroke 800ms var(--soak); }
  .thread path { stroke-dasharray: 1; animation: drawn 900ms 500ms var(--soak) both; }
  .side[aria-hidden="true"] .thread { opacity: 0; }
  @keyframes drawn { from { stroke-dashoffset: 1; opacity: 0; } to { stroke-dashoffset: 0; opacity: 0.75; } }
  @media (prefers-reduced-motion: reduce) { .piece { transition: opacity 120ms; transition-delay: 0s; filter: none !important; translate: none !important; } }
</style>
