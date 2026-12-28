<script lang="ts">
  import Column from "./Column.svelte";
  import Columns from "./Columns.svelte";
  import Facts from "./Facts.svelte";
  import Group from "./Group.svelte";
  import Reads from "./Reads.svelte";
  import RealText from "./RealText.svelte";
  import type { Detail } from "../../lib/data";
  import type { ModelInfo } from "../../lib/models";
  import { reading } from "../../lib/reading.svelte";
  import { sharedAt } from "../../lib/units";
  import { ATTENDING, COPYING, WEIGHTS, headAgreement, headAttending, headCopying, oneOfEach, readsFrom } from "./evidence";

  // A head's weights under its columns: under Attends to every read of where it looks, under Writes every read of what it
  // copies, each closing on its scores, with a column before them for the gates of a head that has any (a DeltaNet's write
  // strength and forgetting, a gated head's shared output gate). They name themselves, since they don't line up with the
  // three of the faces table. On the About page (`about`) a Fires on column stands first and the first two open with what
  // the head does in real text.
  let { detail, model, about = false }: { detail: Detail; model: ModelInfo; about?: boolean } = $props();

  const pole = $derived(detail.poles[0]), head = $derived(detail.head!);
  const agree = $derived(headAgreement(detail));
  const of = (...starts: string[]) => oneOfEach(readsFrom(pole.reads, ...starts), reading.distinctive);
  const [memory, gate, qk, ov] = $derived([of("beta_", "decay_"), of("gate_"), of("qk_"), of("ov_")]);
  const gates = $derived(!about && memory.length + gate.length > 0);
  const level = $derived(about ? 3 as const : 4 as const);
</script>

<Columns count={about || gates ? 3 : 2} named gutter={!about}>
  {#if about}
    <Column title="Fires on" {level}><RealText {detail} {pole} only="left" /></Column>
  {:else if gates}
    <Column title="Gates">
      {#if memory.length}<Group title="Memory gates" tip="Memory writes and forgetting"><Reads reads={memory} {agree} scope="all heads" /></Group>{/if}
      {#if gate.length}<Group title="Output gate" tip="Its channels' shared gate"><Reads reads={gate} {agree} scope="all heads" /></Group>{/if}
    </Column>
  {/if}
  <Column title="Attends to" {level}>
    {#if about}<RealText {detail} {pole} only="right" />{/if}
    <Group title="From its weights" tip={WEIGHTS}><Reads reads={qk} {agree} scope="all heads" /></Group>
    {#if !about}<Group title="How it attends" tip={ATTENDING}><Facts facts={headAttending(head, sharedAt(model, detail.layer))} /></Group>{/if}
  </Column>
  <Column title="Writes" {level}>
    <Group title="From its weights" tip={WEIGHTS}><Reads reads={ov} {agree} scope="all heads" /></Group>
    {#if !about}<Group title="Copying" tip={COPYING}><Facts facts={headCopying(head)} /></Group>{/if}
  </Column>
</Columns>
