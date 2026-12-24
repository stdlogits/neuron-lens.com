<script lang="ts">
  // One poem, in Chinese down its columns and in English across, in the same place. Translated, each column's characters
  // run together into its line of English, which comes up out of them; turned round half way, everything goes back the way
  // it came. (Poem.svelte says when it comes and goes.)
  import { onMount, untrack } from "svelte";
  import { reducedMotion } from "@stdlogits/logprob";
  import { gloss } from "./neurons";
  import { reading } from "./reading.svelte";
  import { seeded } from "./tree";

  let { text, english, on, blown, gone, size, done }: { text: string; english: string; on: boolean; /** It comes in on the wind. */ blown: boolean; /** The wind takes it. */ gone: boolean; size: (height: number) => void; done: () => void } = $props();

  // A sentence to a column, and to a line.
  const columns = $derived(text.match(/[^。]+。?/g)!.map((line) => [...line]));
  const rows = $derived(english.match(/[^.]+\.?\s*/g)!.map((line) => line.trim().split(/\s+/)));
  let own = $state<HTMLElement>(), theirs = $state<HTMLElement>();
  /** Petals are out: it is coming or going. */
  let airborne = $state(untrack(() => blown));
  const flecks = (side: HTMLElement) => [...side.querySelectorAll<HTMLElement>(".piece")];
  const EASE = "cubic-bezier(.3, 0, .25, 1)", random = seeded(untrack(() => text.length * 97 + text.charCodeAt(0)));

  // Its height eases from one side's to the other's, and from one poem's to the next's.
  const measure = () => { const side = on ? theirs : own; if (side && !gone) size(side.offsetHeight); };
  onMount(() => {
    const watch = new ResizeObserver(measure);
    watch.observe(own!); watch.observe(theirs!);
    if (blown) arrive();
    return () => watch.disconnect();
  });
  $effect(() => { void on; untrack(measure); });

  /** Where the wind meets each piece: the right of the page first. */
  function gusts(side: HTMLElement) {
    const box = side.getBoundingClientRect();
    return flecks(side).map((piece) => { const at = piece.getBoundingClientRect(); return { piece, wait: (1 - (at.left - box.left) / Math.max(1, box.width)) * 0.5 + ((at.top - box.top) / Math.max(1, box.height)) * 0.5 }; });
  }
  function arrive() {
    const side = (on ? theirs : own)!, words = on;
    if (reducedMotion()) { side.animate({ opacity: [0, 1] }, { duration: 240 }); airborne = false; return; }
    const all = gusts(side).flatMap(({ piece, wait }) => {
      const delay = 420 + wait * 900, from = 130 + random() * 190, up = -30 - random() * 90, turn = (random() < 0.5 ? -1 : 1) * (240 + random() * 260), [ink, fleck] = piece.children as unknown as HTMLElement[];
      return [
        fleck.animate([
          { transform: `translate(${from}px, ${up}px) rotate(${turn}deg) rotateX(50deg) scale(1.1)`, opacity: 0 },
          { opacity: 1, offset: 0.2 },
          { transform: `translate(${from * 0.32}px, ${up * 0.1 + 14}px) rotate(${turn * 0.36}deg) rotateX(-30deg) scale(1)`, opacity: 1, offset: 0.62 },
          { transform: "translate(0, 0) rotate(0deg) rotateX(0deg) scale(1.15)", opacity: 0.9, offset: 0.88 },
          { transform: "translate(0, 0) rotate(0deg) rotateX(0deg) scale(2)", opacity: 0 },
        ], { duration: 1250, delay, easing: "cubic-bezier(.25, .4, .4, 1)", fill: "both" }),
        ink.animate([{ opacity: 0, filter: `blur(${words ? 5 : 8}px)`, transform: "scale(1.28)" }, { opacity: 0.75, filter: "blur(2.5px)", transform: "scale(1.06)", offset: 0.5 }, { opacity: 1, filter: "blur(0)", transform: "none" }], { duration: 1050, delay: delay + 960, easing: EASE, fill: "backwards" }),
      ];
    });
    void Promise.allSettled(all.map(({ finished }) => finished)).then(() => { airborne = false; });
  }
  $effect(() => { if (gone) untrack(leave); });
  function leave() {
    const side = (on ? theirs : own)!;
    if (reducedMotion()) { void side.animate({ opacity: [1, 0] }, { duration: 200, fill: "forwards" }).finished.then(done); return; }
    morphing?.forEach((one) => one.finish());
    airborne = true;
    requestAnimationFrame(() => {
      const all = gusts(side).flatMap(({ piece, wait }) => {
        const delay = wait * 620, to = -(180 + random() * 240), up = -24 - random() * 80, turn = (random() < 0.5 ? -1 : 1) * (260 + random() * 320), [ink, fleck] = piece.children as unknown as HTMLElement[];
        const timing = { duration: 1300 + random() * 300, delay, fill: "both" } as const;
        return [
          piece.animate([
            { transform: "none", easing: "cubic-bezier(.5, 0, .8, .5)" },
            { transform: `translate(${to * 0.12}px, ${up * 0.5}px) rotate(${turn * 0.12}deg) scale(1)`, offset: 0.28, easing: "cubic-bezier(.3, .4, .7, .8)" },
            { transform: `translate(${to}px, ${up + 70 + random() * 60}px) rotate(${turn}deg) scale(.8)` },
          ], timing),
          ink.animate([{ opacity: 1, filter: "blur(0)" }, { opacity: 0, filter: "blur(4px)", offset: 0.34 }, { opacity: 0, filter: "blur(4px)" }], timing),
          fleck.animate([{ opacity: 0, transform: "scale(1.7)" }, { opacity: 1, transform: "scale(1)", offset: 0.34 }, { opacity: 0.9, transform: "rotateX(60deg)", offset: 0.7 }, { opacity: 0, transform: "rotateX(-20deg)" }], timing),
        ];
      });
      void Promise.allSettled(all.map(({ finished }) => finished)).then(done);
    });
  }

  // --- from one language to the other ---------------------------------------------------------------------------------
  let morphing: Animation[] | null = null, was = untrack(() => on);
  $effect(() => { const now = on; untrack(() => { if (now !== was && !gone) { was = now; morph(now); } }); });
  function morph(to: boolean) {
    if (morphing) { for (const one of morphing) one.reverse(); return; }
    if (!own || !theirs || reducedMotion()) return;
    const from = [...own.children].map((line) => flecks(line as HTMLElement)), into = [...theirs.children].map((line) => flecks(line as HTMLElement));
    const middle = (of: HTMLElement) => { const at = of.getBoundingClientRect(); return [at.left + at.width / 2, at.top + at.height / 2]; };
    // (All of them take as long as each other, so that the way back is the way there, run backward.)
    const LINE = 170, TAKES = 980, long = Math.max(...from.map((line, l) => l * LINE + line.length * 34)) + TAKES + 620, all: Animation[] = [];
    const play = (of: HTMLElement, keys: Keyframe[], delay: number, duration: number) => all.push(of.animate(keys, { delay, duration, endDelay: long - delay - duration, fill: "both" }));
    from.forEach((line, l) => {
      const words = into[Math.min(l, into.length - 1)];
      line.forEach((piece, i) => {
        const word = words[Math.min(words.length - 1, Math.floor((i / line.length) * words.length))], [x0, y0] = middle(piece), [x1, y1] = middle(word), dx = x1 - x0, dy = y1 - y0, bow = Math.sign(dx || 1) * 16 + (i % 3) * 5 - 5;
        play(piece, [
          { transform: "none", opacity: 1, filter: "blur(0)", easing: "cubic-bezier(.45, 0, .6, .6)" },
          { transform: `translate(${dx * 0.42 - dy * 0.05}px, ${dy * 0.42 + bow}px) scale(.84)`, opacity: 0.9, filter: "blur(1px)", offset: 0.5, easing: "cubic-bezier(.4, .4, .5, 1)" },
          { transform: `translate(${dx}px, ${dy}px) scale(.62)`, opacity: 0, filter: "blur(5px)" },
        ], l * LINE + i * 34, TAKES);
      });
      words.forEach((word, j) => play(word, [{ opacity: 0, filter: "blur(6px)", transform: "scale(1.1)" }, { opacity: 0.6, filter: "blur(2px)", transform: "scale(1.02)", offset: 0.55 }, { opacity: 1, filter: "blur(0)", transform: "none" }], l * LINE + Math.floor((j / words.length) * line.length) * 34 + TAKES * 0.6, 760));
    });
    morphing = all;
    if (!to) for (const one of all) { one.currentTime = long; one.playbackRate = -1; }
    const over = () => { void Promise.allSettled(all.map(({ finished }) => finished)).then(() => { if (all.some(({ playState }) => playState === "running")) over(); else { for (const one of all) one.cancel(); if (morphing === all) morphing = null; } }); };
    over();
  }
</script>

<div class="sheet" class:gone aria-hidden={gone}>
  <p class="own" class:away={on} lang="zh-Hant" aria-hidden={on} bind:this={own}>{#each columns as column, l (l)}<span class="line">{#each column as letter, i (i)}<span class="piece" class:same={!gone && reading.letter === letter} data-zi={gone || on || !gloss(letter) ? undefined : letter}><span class="ink">{letter}</span>{#if airborne}<i class="fleck"></i>{/if}</span>{/each}</span>{/each}</p>
  <p class="english" class:away={!on} aria-hidden={!on} bind:this={theirs}>{#each rows as row, l (l)}<span class="line">{#each row as word, i (i)}<span class="piece"><span class="ink">{word}</span>{#if airborne}<i class="fleck"></i>{/if}</span>{" "}{/each}</span>{/each}</p>
</div>

<style>
  .sheet { grid-area: 1 / 1; display: grid; place-items: center; place-content: center; width: 100%; height: 0; }
  .sheet.gone { pointer-events: none; }
  p { grid-area: 1 / 1; margin: 0; }
  .away { pointer-events: none; user-select: none; }
  .away .piece { opacity: 0; }
  .line { display: block; }
  .piece { position: relative; display: inline-block; transition: color .3s; }
  .ink { display: inline-block; }
  .own { height: max-content; max-height: 320px; writing-mode: vertical-rl; font-family: var(--chinese); font-size: 27px; line-height: 1.9; letter-spacing: 0.16em; }
  .english { max-width: 300px; font: italic 400 18.5px/1.6 var(--serif); text-align: center; }
  .same { color: var(--red); }
  /* A petal of the wind's, in the page's colour of the moment, over the middle of its character. */
  .fleck { position: absolute; left: calc(50% - 7px); top: calc(50% - 9px); width: 13px; height: 17px; border-radius: 62% 38% 58% 42% / 78% 74% 26% 22%; background: radial-gradient(120% 90% at 50% 100%, var(--red), color-mix(in srgb, var(--wet) 62%, var(--paper)) 58%, color-mix(in srgb, var(--wet) 34%, var(--paper))); opacity: 0; pointer-events: none; writing-mode: horizontal-tb; }
</style>
