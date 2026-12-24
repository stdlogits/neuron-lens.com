<script lang="ts">
  // A unit's mark beside its ID, as the site has one for each kind (explorer/UnitMark.svelte), in its kind's colour: an MLP
  // neuron is a blossom, a character a fallen petal, and a whole head a leaf. The neurons of attention are the vine's three
  // flowers, each on its green stem: an OV neuron's open, a Q neuron's a cup held up, and a K neuron's a bell hung down.
  import type { View } from "./beds.svelte";
  import { KINDS } from "./kinds";
  let { kind = -1, size = 14, view = "mlp" }: { kind?: number; size?: number; view?: View } = $props();
</script>

<svg class="flower-mark" viewBox="-10 -10 20 20" width={size} height={size} aria-hidden="true">
  {#if kind < 0}
    <path class="leaf" d="M -7 6 C -8 -3 0 -9 8 -8 C 8 0 3 8 -7 6 Z" />
  {:else if view === "mlp"}
    {#each [0, 72, 144, 216, 288] as turn (turn)}<ellipse cx="0" cy="-5.1" rx="3.9" ry="4.5" transform="rotate({turn})" fill={KINDS[kind].pigment[1]} />{/each}
    <circle r="2.6" fill={KINDS[kind].pigment[0]} />
  {:else if view === "tokens"}
    <path d="M -7.6 6.4 C -9.4 -2.4 -1.6 -9.6 7.4 -8 C 9.8 .6 2 8.8 -7.6 6.4 Z" fill={KINDS[kind].pigment[1]} />
    <path d="M -7.6 6.4 C -3.6 5.2 -.8 2.4 1.4 -1.4 C -2.8 -.8 -6 2 -7.6 6.4 Z" fill={KINDS[kind].pigment[0]} />
  {:else if view === "ov"}
    <path class="stem" d="M .4 -5 C .2 -7.4 1 -9 3 -9.4" />
    <path d="M 0 3 C -10 2.6 -10.4 -6.6 -3.6 -7 C -1.8 -7.1 -.6 -6.4 0 -5.6 C .6 -6.4 1.8 -7.1 3.6 -7 C 10.4 -6.6 10 2.6 0 3 Z" fill={KINDS[kind].pigment[1]} />
    <path d="M 0 .8 C -6 .6 -7.4 6.4 -2.2 9.2 C -.4 8.2 -.2 7.2 0 6.2 C .2 7.2 .4 8.2 2.2 9.2 C 7.4 6.4 6 .6 0 .8 Z" fill={KINDS[kind].pigment[0]} />
  {:else}
    <g transform={view === "k" ? "scale(1 -1)" : undefined}>
      <path class="stem" d="M 0 6 C 0 8 .2 8.8 1 9.6" />
      <path d="M 0 7 C -6 5.6 -9.6 .4 -8.2 -7 C -4.6 -6.4 -2 -3.8 0 0 C 2 -3.8 4.6 -6.4 8.2 -7 C 9.6 .4 6 5.6 0 7 Z" fill={KINDS[kind].pigment[0]} />
      <path d="M 0 7 C -5.6 3.6 -5.8 -4.4 0 -9 C 5.8 -4.4 5.6 3.6 0 7 Z" fill={KINDS[kind].pigment[1]} />
      <path class="cup" d="M -3.4 5 C -2 7.8 2 7.8 3.4 5 C 1.4 6 -1.4 6 -3.4 5 Z" />
    </g>
  {/if}
</svg>

<style>
  svg { flex: none; }
  .leaf, .cup { fill: var(--leaf); }
  .stem { fill: none; stroke: var(--leaf); stroke-width: 1.7; stroke-linecap: round; }
</style>
