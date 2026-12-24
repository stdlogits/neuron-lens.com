<script lang="ts">
  import { ThemeButton } from "@stdlogits/logprob";
  import { knock } from "./lib/passage.svelte";
  import { theme } from "./lib/theme";

  let { page }: { page: string } = $props();
</script>

<header>
  <a class="mark" href="/" aria-current={page === "explore" ? "page" : undefined} onclick={knock} onpointerup={knock}>Neuron Lens</a>
  <nav aria-label="Site">
    <a href="/guide" aria-current={page === "guide" ? "page" : undefined}>Guide</a>
    <a href="/about" aria-current={page === "about" ? "page" : undefined}>About</a>
    <!-- (Credits is in the footer too, so it leaves the header where four links wouldn't fit beside the mark.) -->
    <a class="roomy" href="/credits" aria-current={page === "credits" ? "page" : undefined}>Credits</a>
    <ThemeButton {theme} />
  </nav>
</header>

<style>
  header { display: flex; align-items: center; justify-content: space-between; gap: var(--s5); width: 100%; max-width: var(--page); margin: 0 auto; padding: var(--space-item) var(--gutter-right) var(--space-item) var(--gutter-left); }
  .mark { color: var(--ink); font: 600 20px/28px var(--display); letter-spacing: -0.02em; white-space: nowrap; position: relative; user-select: none; -webkit-user-select: none; touch-action: manipulation; }
  /* (A line of type is lower than a fingertip.) */
  .mark::before { content: ""; position: absolute; inset: -8px -10px; touch-action: manipulation; }
  nav { display: flex; align-items: center; gap: var(--s5); }
  nav a { display: inline-flex; align-items: center; gap: var(--s1); color: var(--ink3); font: var(--type-small); white-space: nowrap; transition: color var(--fast) var(--ease); }
  nav a[aria-current="page"] { color: var(--ink); }
  @media (hover: hover) { nav a:hover { color: var(--ink); } }
  /* ThemeButton's 36 px wash pads its icon, so it sits a little closer than the links. */
  nav > :global(.theme) { margin-left: calc(var(--s2) * -1); }
  @media (max-width: 520px) { nav { gap: var(--s4); } }
  @media (max-width: 400px) { .roomy { display: none; } }
</style>
