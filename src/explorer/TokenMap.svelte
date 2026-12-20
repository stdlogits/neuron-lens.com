<script lang="ts">
  import { untrack } from "svelte";
  import { fadeIn, tokenParts } from "@stdlogits/logprob";
  import PixelField from "./PixelField.svelte";
  import { useLens } from "./lens.svelte";
  import { go } from "../lib/router.svelte";
  import { formatCount, loadVocabulary } from "../lib/data";

  // The token level (findings §28) has no layers, so no atlas: the kept tokens stand as one wide field instead, a cell
  // each in id order, as strong as the token is often seen (by its rank among them; a token the catalog doesn't keep
  // leaves its cell blank), the one shown dotted. The search above finds tokens by their text, and lights them here.
  const lens = useLens();
  const TALL = 320;
  let words = $state.raw<{ model: string; list: string[] } | null>(null);
  $effect(() => {
    const model = lens.modelId;
    untrack(() => loadVocabulary(model).then((list) => { if (lens.modelId === model) words = { model, list }; }, () => {}));
  });
  const index = $derived(lens.tokenIndex?.model === lens.modelId ? lens.tokenIndex.index : null);
  const ready = $derived(words?.model === lens.modelId && !!index?.ids.length);
  /** Every id's count (0 where the catalog doesn't keep it) and its cell's strength (NaN there). */
  const byId = $derived.by(() => {
    if (!ready) return null;
    const { ids, counts } = index!;
    let n = words!.list.length;
    for (const id of ids) n = Math.max(n, id + 1);
    const count = new Int32Array(n);
    const shade = new Float32Array(n).fill(NaN);
    // By rank (the index lists them most often seen first), so the field spans faint to full however skewed the counts.
    for (let r = 0; r < ids.length; r += 1) {
      count[ids[r]] = counts[r];
      shade[ids[r]] = 1 - r / Math.max(1, ids.length - 1);
    }
    return { n, count, shade };
  });
  const lit = $derived(lens.matches.tokens.size ? lens.matches.tokens : null);
  const shade = (i: number) => byId?.shade[i] ?? NaN;
  const shown = (raw: string) => { const p = tokenParts(raw); return `${p.lead ? "·" : ""}${p.text}`; };
  const tip = (i: number) => ({ title: `t${i}`, body: shown(words!.list[i] ?? ""), sub: `Seen ${formatCount(byId!.count[i])} times` });
  const open = (i: number, step: boolean) => go(lens.unitHref("tokens", 0, i), { replace: step });
</script>

{#if ready && byId}
  <div class="tokens" in:fadeIn>
    <PixelField n={byId.n} strength={shade} color="var(--tint)" selected={lens.unit === "tokens" ? lens.route.index : null} tall={TALL} {tip} {open}
      {lit} label="Every kept token, by id" />
  </div>
{:else}
  <div class="waiting" style:height="{TALL}px" aria-hidden="true"></div>
{/if}

<style>
  .tokens { display: grid; min-width: 0; }
  .waiting { border-radius: 2px; background: var(--wash); }
</style>
