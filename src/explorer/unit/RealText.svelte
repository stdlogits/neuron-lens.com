<script lang="ts">
  import { Swap, Token, stem } from "@stdlogits/logprob";
  import Group, { type Item } from "./Group.svelte";
  import { percent, type Detail, type LensToken, type Pole, type Side } from "../../lib/data";
  import { reading } from "../../lib/reading.svelte";
  import { TURNS, agreeing, nth, headAgreement, oneOfEach, readTip, readsFrom } from "./evidence";
  import { fit } from "./fit";

  // What a unit does in real text, as lists of tokens: what most makes it fire, where its top firings land, and beside
  // those what they turned on (what it looked at, found, or was found from) or what comes next, and what the model says
  // will. A token is tinted when two of the unit's lists name it. They stand two by two, a column on the left and one
  // on the right, whose rows line up. `only`: the lists of one column, in a column of the caller's own; `side`, a QK
  // neuron's key or query.
  let { detail, pole, side = pole, only, next = true }: { detail: Detail; pole: Pole; side?: Side; only?: "left" | "right" | "all"; /** What comes next, and what the model says will. */ next?: boolean } = $props();

  interface Listed { title: string; tip: string; items: Item[]; share?: { value: number; label: string }; empty?: string }
  const { head, expert, site } = $derived(detail);
  const agree = $derived(head ? headAgreement(detail) : expert ? agreeing(pole, expert.routes) : agreeing(side));
  const lit = (token: string) => (agree.has(stem(token)) ? 1 : 0);
  const measured = (list: [string, number][]) => list.map(([token, value]) => ({ token, value, flags: lit(token) }));
  const counted = (list: [string, number][]) => list.map(([token, times]) => ({ token, times, flags: lit(token) }));
  const held = (list: LensToken[]) => list.map(([token, count, flags]) => ({ token, count, flags: (flags & 3) !== 0 ? 1 : lit(token) }));
  const common = (value: number | null | undefined, of: string) => (value == null ? undefined : { value, label: `${percent(value)} ${of}` });

  const left = $derived<Listed[]>([
    // A key that reads a token back isn't driven by a token alone: what it holds stands for its drivers.
    side.holds?.length ? { title: "Holds", tip: "The token its convolution reads: its summed drivers", items: held(side.holds) }
      : { title: "In real text", tip: head ? "Queries with its largest output" : expert ? "Largest output" : "Its strongest drivers", items: measured(side.drivers), empty: "None measured" },
    ...(side.peaks.length ? [{ title: "Peaks on", tip: "Its top firings", items: counted(side.peaks), share: common(head?.modes[0] ?? expert?.modes[0], "of its top firings on one token") }] : []),
  ]);
  const turned = $derived<Listed[]>(TURNS[site] && side.elsewhere?.tokens.length ? [{ title: TURNS[site].title, tip: TURNS[site].tip, items: counted(side.elsewhere.tokens), share: common(side.elsewhere.share, TURNS[site].common) }] : []);
  // What comes next is of its own token: beside what a K or a Q neuron fires on, not under what its match found.
  const matched = $derived(site === "k" || site === "q");
  const following = $derived<Listed[]>(next && !head && side.next.length ? [{ title: "Comes next", tip: "Right after its top firings", items: counted(side.next), share: common(expert?.modes[1], "of its top firings before one token") }] : []);
  const right = $derived<Listed[]>([
    ...(head ? [{ title: "Attends to", tip: "Keys it looks at most", items: measured(head.keys), empty: "None measured" }] : []),
    ...(expert ? [{ title: "Routed on", tip: "Router weighs it most", items: measured(expert.routes), empty: "None measured" }] : []),
    ...turned,
    ...(matched ? [] : following),
  ]);
  // (A head's and an expert's stand in their stream.)
  const says = $derived(next && !head && !expert ? oneOfEach(readsFrom(side.stream, "pred"), reading.distinctive)[0] : undefined);
  const shown = $derived([only === "right" ? [] : [...left, ...(matched ? following : [])], only === "left" ? [] : right]);
</script>

{#snippet group(list: Listed)}<Group title={list.title} tip={list.tip} items={list.items} share={list.share} empty={list.empty} />{/snippet}
{#snippet model()}
  {#if says?.tokens.length}
    <Group title={says.lens.name} morph tip={readTip(says)} share={{ value: says.pct / 100, label: `${nth(says.pct)} percentile of the layer` }}>
      <div use:fit>
        <div>
          <Swap key={says.col}>
            <div class="toks">{#each says.tokens as [token, count, flags], i (i)}<Token {token} {count} flags={(flags & 3) !== 0 ? 1 : lit(token)} {i} />{/each}</div>
          </Swap>
        </div>
      </div>
    </Group>
  {/if}
{/snippet}

{#if only}
  {#each shown.flat() as list (list.title)}{@render group(list)}{/each}
  {#if only !== (matched ? "right" : "left")}{@render model()}{/if}
{:else}
  <div class="grid">
    {#each shown as column, c (c)}
      {#each column as list, r (list.title)}<div class="cell" style:--area="{r + 1} / {c + 1}">{@render group(list)}</div>{/each}
    {/each}
    {#if says?.tokens.length}<div class="cell" style:--area="{right.length + 1} / 2">{@render model()}</div>{/if}
  </div>
{/if}

<style>
  .grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--space-item) var(--s7); min-width: 0; }
  .cell { grid-area: var(--area); min-width: 0; }
  @container unit (max-width: 600px) {
    .grid { grid-template-columns: minmax(0, 1fr); }
    .cell { grid-area: auto; }
  }
</style>
