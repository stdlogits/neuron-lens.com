<script lang="ts">
  // A neuron's own flower, small, as the tree bears it: painted by the same hand (director.bloom), character and all.
  import { untrack } from "svelte";
  import { theme } from "../lib/theme";
  import { beds, type View } from "./beds.svelte";
  import { director } from "./director.svelte";

  let { view, flower, size = 40 }: { view: View; flower: number; size?: number } = $props();
  let canvas = $state<HTMLCanvasElement>();
  $effect(() => {
    const onto = canvas, bed = beds.have[view], f = flower;
    void theme.mode;
    if (!onto || !bed) return;
    let live = true;
    const draw = () => {
      const ctx = onto.getContext("2d");
      if (!live || !ctx) return;
      ctx.clearRect(0, 0, onto.width, onto.height);
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(director.bloom(bed, f, draw), 0, 0, onto.width, onto.height);
    };
    untrack(draw);
    return () => { live = false; };
  });
</script>

<canvas bind:this={canvas} width={size * 2} height={size * 2} style:width="{size}px" style:height="{size}px" aria-hidden="true"></canvas>
