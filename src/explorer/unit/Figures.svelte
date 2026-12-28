<script lang="ts">
  import type { Snippet } from "svelte";
  import Facts from "./Facts.svelte";
  import Group from "./Group.svelte";
  import type { Side } from "../../lib/data";
  import type { Site } from "../../lib/units";
  import { HARD, oftenFacts, strengthFacts, type Fact } from "./evidence";

  // A unit's figures in one row: how often and how hard it fires, and what its kind adds.
  let { side, site, hard = HARD[site], more = [], often = "Share of tokens", children }: { side: Side; site: Site; hard?: string; more?: Fact[]; often?: string; children?: Snippet } = $props();
</script>

<div class="figures">
  <Group title="How often" tip={often}><Facts facts={oftenFacts(side.act)} /></Group>
  <Group title="How hard" tip={hard}><Facts facts={[...strengthFacts(side), ...more]} /></Group>
  {@render children?.()}
</div>

<style>
  .figures { display: flex; flex-wrap: wrap; align-items: start; gap: var(--space-item) var(--s7); min-width: 0; }
</style>
