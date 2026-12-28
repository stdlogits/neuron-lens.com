<script lang="ts">
  import type { Snippet } from "svelte";

  // A unit's evidence in columns (Column.svelte) that line up with its faces table's, with the table's gutter for the
  // signs. The faces name them, so each names itself only on a narrow view, where they stack, or with `named`, where
  // there are not as many as faces (or no faces, on the About page, which has no `gutter` either).
  let { count, named = false, gutter = true, children }: { count: number; named?: boolean; gutter?: boolean; children: Snippet } = $props();
</script>

<div class="columns" class:named class:flush={!gutter} style:--cols={count}>{@render children()}</div>

<style>
  .columns { display: grid; grid-template-columns: repeat(var(--cols), minmax(0, 1fr)); column-gap: var(--space-item); row-gap: var(--space-section); min-width: 0; padding-left: calc(32px + var(--space-item)); }
  .flush { column-gap: var(--s7); padding-left: 0; }
  .columns:not(.named) > :global(.column > .col-head) { display: none; }
  @container unit (max-width: 600px) {
    .columns { grid-template-columns: minmax(0, 1fr); padding-left: 0; }
    .columns:not(.named) > :global(.column > .col-head) { display: block; }
  }
</style>
