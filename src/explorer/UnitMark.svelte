<!-- A unit's mark beside its name, in its layer's colour: the shape the connections graph gives its kind (graph/layout.ts).
     The MLP's are round and the attention's cornered at a quarter of the shorter side, as Ledger's tile is: a neuron a
     dot, an attention neuron a tile of the dot's area, a head a slab, an expert a pill. A token, which the graph doesn't
     draw, is a cross (×, since a + beside a neuron's name is its pole). Each sits centred in a slot as wide as the
     oblongs, so names beside marks of different kinds still line up. --mark-scale sizes it (1: an 8 px dot). -->
<script lang="ts">
  import type { Kind } from "./graph/trace";

  let { kind, color }: { kind: Kind | "token"; color: string } = $props();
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
