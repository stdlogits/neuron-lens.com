<script lang="ts">
  import type { Snippet } from "svelte";

  // One column of a unit's evidence, under its name (Columns.svelte says when the name shows).
  let { title, tip, level = 4, children }: { title: string; tip?: string; /** Its heading's level: under a basket's (h3), or a page's. */ level?: 3 | 4; children: Snippet } = $props();
</script>

<div class="column">
  <svelte:element this={`h${level}`} class="col-head head" data-tip={tip}>{title}</svelte:element>
  {@render children()}
</div>

<style>
  .column { display: grid; gap: var(--space-item); align-content: start; min-width: 0; }
  .col-head { width: fit-content; color: var(--ink); }
  .col-head[data-tip] { cursor: help; }
</style>
