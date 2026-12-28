<script lang="ts">
  import Column from "./Column.svelte";
  import Columns from "./Columns.svelte";
  import Facts from "./Facts.svelte";
  import Group from "./Group.svelte";
  import Reads from "./Reads.svelte";
  import type { Detail, Pole } from "../../lib/data";
  import { SITE } from "../../lib/units";
  import { reading } from "../../lib/reading.svelte";
  import { STREAM, agreeing, headAgreement, oneOfEach, readsFrom, streamFacts } from "./evidence";

  // What the stream holds where a unit fires, in the columns its kind has (evidence.ts STREAM).
  let { detail, pole }: { detail: Detail; pole: Pole } = $props();

  const agree = $derived(detail.head ? headAgreement(detail) : detail.expert ? agreeing(pole, detail.expert.routes) : undefined);
  const n = $derived(detail.head?.firings ?? detail.expert?.firings ?? pole.flow?.[2] ?? 0);
  const over = $derived(n ? `, over ${n} top firings` : "");
  const facts = $derived(streamFacts(pole));
  const columns = $derived(STREAM[detail.site].map(({ title, groups }) => ({
    title,
    groups: groups.map((group) => ({ ...group, reads: oneOfEach(readsFrom((group.from ? pole.key : pole)?.stream, ...group.families), reading.distinctive) })).filter(({ reads }) => reads.length),
  })));
</script>

<Columns count={columns.length} named={columns.length !== SITE[detail.site].faces.length || detail.site === "head" || detail.site === "qk"}>
  {#each columns as column, i (column.title)}
    <Column title={column.title}>
      {#each column.groups as group (group.title)}
        <Group level={5} title={group.title} tip={group.tip + over}><Reads reads={group.reads} {agree} skipEmpty /></Group>
      {/each}
      {#if i === 0 && facts.length}<Group level={5} title="Against what it reads" tip="Along and off its read"><Facts {facts} /></Group>{/if}
    </Column>
  {/each}
</Columns>
