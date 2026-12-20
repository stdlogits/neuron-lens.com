<!-- A unit's mark beside its name, in its layer's colour: the shape the connections graph gives its kind (graph/layout.ts).
     The MLP's are round and the attention's cornered at a quarter of the shorter side, as Logprob's tile is: a neuron a
     dot, an OV neuron a tile of the dot's area, a QK neuron that tile turned a quarter (a rounded diamond, its
     corner easing from 12% at 5 px to the tile's quarter from 10 px up, so its points survive small), a head a slab, an
     expert a pill. A softmax layer's synthetic units split that diamond in two, on the second ramp: a K neuron its top half
     (▲) and a Q neuron its bottom half (▼), as the K neurons' band stands above the Q neurons' (a9), rounded as the diamond is. A token, which the graph doesn't
     draw, is a cross (×, since a + beside a neuron's name is its pole). Each sits centred in a slot as wide as the
     oblongs, so names beside marks of different kinds still line up. --mark-scale sizes it (1: an 8 px dot). -->
<script lang="ts">
  import type { Kind } from "./graph/trace";

  let { kind, color }: { kind: Kind | "token" | "kn" | "qn"; color: string } = $props();
</script>

<i class="unit-mark {kind}" style:--mark={color} aria-hidden="true"></i>

<style>
  .unit-mark {
    --k: var(--mark-scale, 1);
    flex: none;
    width: calc(8px * var(--k));
    height: calc(8px * var(--k));
    margin-inline: calc(2px * var(--k));
    border-radius: 50%;
    background: var(--mark);
  }
  .attn { width: calc(7.3px * var(--k)); height: calc(7.3px * var(--k)); margin-inline: calc(2.35px * var(--k)); border-radius: 25%; }
  /* A turned square looks larger than the square of its area, so its side is 0.84 of the dot's (its points 1.19 apart). */
  .query {
    --d: calc(8 * var(--k));
    width: calc(6.72px * var(--k)); height: calc(6.72px * var(--k)); margin-inline: calc(2.64px * var(--k));
    border-radius: calc(100% * (0.12 + 0.13 * clamp(0, (var(--d) - 5) / 5, 1)));
    rotate: 45deg;
  }
  /* Half a diamond: the QK neuron's, its points 13 apart (its rounding takes about a px off each, so the half reads
     about as large as the dot), cut along the line through its side points by a box that shows only the half. */
  .qn, .kn { position: relative; overflow: hidden; width: calc(13px * var(--k)); height: calc(6.5px * var(--k)); margin-inline: calc(-0.5px * var(--k)); border-radius: 0; background: none; }
  .qn::before, .kn::before {
    --d: calc(8 * var(--k));
    content: "";
    position: absolute;
    left: 50%;
    width: calc(9.19px * var(--k));
    height: calc(9.19px * var(--k));
    border-radius: calc(100% * (0.12 + 0.13 * clamp(0, (var(--d) - 5) / 5, 1)));
    background: var(--mark);
    translate: -50% -50%;
    rotate: 45deg;
  }
  .kn::before { top: 100%; }
  .qn::before { top: 0; }
  .head, .expert { width: calc(12px * var(--k)); height: calc(6px * var(--k)); margin-inline: 0; }
  .head { border-radius: calc(1.5px * var(--k)); }
  .expert { border-radius: calc(3px * var(--k)); }
  .token { position: relative; border-radius: 0; background: none; }
  .token::before, .token::after {
    content: "";
    position: absolute;
    inset: 50% auto auto 50%;
    width: calc(10px * var(--k));
    height: calc(2px * var(--k));
    border-radius: calc(1px * var(--k));
    background: var(--mark);
    translate: -50% -50%;
    rotate: 45deg;
  }
  .token::after { rotate: -45deg; }
</style>
