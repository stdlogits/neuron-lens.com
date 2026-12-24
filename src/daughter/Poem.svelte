<script lang="ts">
  // A poem of Daughter's at the foot of the page. When another is asked for the wind takes this one, its characters
  // turning to petals as they go, and the next comes in on the same wind, each petal soaking into the paper as a character.
  import { untrack } from "svelte";
  import PoemSheet from "./PoemSheet.svelte";

  let { text, english, on }: { text: string; english: string; on: boolean } = $props();
  let sheets = $state.raw([{ key: 0, text: untrack(() => text), english: untrack(() => english) }]);
  $effect(() => { const next = { text, english }; untrack(() => { const last = sheets.at(-1)!; if (last.text !== next.text) sheets = [...sheets, { ...next, key: last.key + 1 }]; }); });
  let height = $state(0);
</script>

<div class="poem" style:height={height ? `${height}px` : undefined}>
  {#each sheets as sheet, i (sheet.key)}
    <PoemSheet text={sheet.text} english={sheet.english} {on} blown={sheet.key > 0} gone={i < sheets.length - 1} size={(tall) => { height = tall; }} done={() => { sheets = sheets.filter(({ key }) => key !== sheet.key); }} />
  {/each}
</div>

<style>
  .poem { position: relative; display: grid; place-items: center; width: 100%; transition: height .9s var(--soak); }
</style>
