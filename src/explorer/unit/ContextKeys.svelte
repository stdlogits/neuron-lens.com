<script lang="ts">
  // The key over a unit's top firings where they mark two tokens: the one it fired on (⟦ ⟧) and the one it looked at
  // from there (⟪ ⟫), tinted as the contexts under it tint them.
  let { hit, src }: { hit: string; src: string } = $props();
</script>

<div class="keys">
  <span class="meta key hit" data-tip={hit}>fired here</span>
  <span class="meta key src" data-tip={src}>looked at</span>
</div>

<style>
  .keys { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s2) var(--s4); }
  .key { display: inline-flex; align-items: center; gap: 6px; font-weight: 400; cursor: help; }
  .key::before { content: ""; width: 12px; height: 8px; border-radius: 2px; background: color-mix(in oklch, var(--tint) 22%, transparent); }
  .key.src::before { background: color-mix(in oklch, var(--tint) 9%, transparent); }
</style>
