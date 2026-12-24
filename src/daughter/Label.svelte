<script lang="ts">
  // A neuron's label: what it says, with its characters ready to be looked at, and what stands in brackets set back.
  import { gloss } from "./neurons";
  import { reading } from "./reading.svelte";

  let { text }: { text: string } = $props();
  const parts = $derived.by(() => {
    const out: { text: string; aside: boolean; letter: boolean }[] = [];
    let depth = 0;
    for (const letter of text.replace(/'([^']*)'/g, "‘$1’")) {
      if (letter === "(") depth += 1;
      const chinese = gloss(letter) !== undefined && /[\u3400-\u9fff]/.test(letter), last = out.at(-1);
      if (!chinese && last && !last.letter && last.aside === depth > 0) last.text += letter;
      else out.push({ text: letter, aside: depth > 0, letter: chinese });
      if (letter === ")") depth -= 1;
    }
    return out;
  });
</script>

{#each parts as part, i (i)}{#if part.letter}<span class="letter" class:aside={part.aside} class:same={part.text === reading.letter} lang="zh-Hant" data-zi={part.text}>{part.text}</span>{:else}<span class:aside={part.aside}>{part.text}</span>{/if}{/each}

<style>
  .aside { color: var(--ink3); }
  .letter { font-family: var(--chinese); }
  .letter.aside { color: var(--ink2); }
  .letter.same { color: var(--red); }
</style>
