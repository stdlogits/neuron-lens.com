<script lang="ts">
  import { LabelText, Meter, fadeIn } from "@stdlogits/logprob";
  import UnitMark from "../UnitMark.svelte";
  import type { ModelInfo } from "../../lib/models";
  import { syntheticAt, tintAt } from "../../lib/units";
  import type { Row } from "./lists";

  // One connection in words: the unit at its other end, its mark and name over its title, and the link's number beside a
  // meter against the strongest in its list, both in that unit's colour. The rail lists a unit's connections so, and a page
  // what its unit matches.
  let { row, model, top, title, low = false, href, i = 0, on = false, clip = false, point }: {
    row: Row;
    model: ModelInfo;
    /** The list's largest number. */
    top: number;
    /** Its title, once its record is read. */
    title: string;
    /** The labeller wasn't sure of it. */
    low?: boolean;
    href: string;
    i?: number;
    on?: boolean;
    /** Its title keeps to one line, whole in its tip: it comes after the row does, and nothing under it moves. */
    clip?: boolean;
    /** The pointer has come to it, or left (null). */
    point?: (key: string | null) => void;
  } = $props();
</script>

<a class="row rise" style:--i={i} style:--tint={tintAt(model, row.site, row.layer)} class:on {href} onpointerenter={() => point?.(row.key)} onpointerleave={() => point?.(null)} onfocus={() => point?.(row.key)} onblur={() => point?.(null)}>
  <span class="id"><UnitMark site={row.site} color="var(--tint)" />{row.name}{#if row.mirrored}<span class="mirror" data-tip="Other side pushes opposite">±</span>{/if}{#if row.into}<span data-tip="The inputs of it this reaches, strongest first">· {row.into}</span>{/if}</span>
  <span class="value" data-tip={row.tip}><Meter value={Math.abs(row.value) / top} label={row.tip} />{row.shown}</span>
  <span class="title" class:low class:clip data-tip={clip && title ? title : undefined}>{#key title}<span in:fadeIn>{#if title}<LabelText text={title} lent={!!model.labelsFrom && !syntheticAt(model, row.site, row.layer)} />{:else}&nbsp;{/if}</span>{/key}</span>
</a>

<style>
  .row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 2px var(--s2);
    padding: var(--s2) var(--s3);
    border-radius: var(--r-box);
    color: var(--ink);
    text-decoration: none;
    transition: background-color var(--fast) var(--ease), scale var(--fast) var(--ease);
  }
  .row.on { background: var(--wash); }
  .row:active { scale: 0.99; }
  @media (hover: hover) { .row:hover { background: var(--wash); } }
  .id { display: inline-flex; align-items: center; gap: var(--s1); color: var(--ink3); font: var(--type-meta); font-variant-numeric: tabular-nums; }
  .mirror { cursor: help; }
  .value { display: inline-flex; align-items: center; gap: var(--s2); color: var(--ink2); font: var(--type-meta); font-weight: 400; font-variant-numeric: tabular-nums; cursor: help; }
  .title { grid-column: 1 / -1; font: var(--type-small); text-wrap: pretty; }
  .clip { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  .low { color: var(--ink3); }
</style>
