<script lang="ts">
  // The chosen one, laid out as the site's own unit is (explorer/UnitView.svelte): its ID and tools along the top, what it
  // fires on, meets and writes, the lines it fires in, and how often and how hard it does. A neuron of Daughter's attention
  // keeps the site's names for its parts (explorer/unit/KQUnit.svelte); a character, those of the site's token
  // (explorer/TokenView.svelte).
  import { onMount, tick, untrack } from "svelte";
  import { IconButton, MorphText, Switch, reducedMotion } from "@stdlogits/logprob";
  import { percent } from "../lib/data";
  import { href } from "../lib/router.svelte";
  import { beds, isSide, ofLetter, placeOf, type View } from "./beds.svelte";
  import { director } from "./director.svelte";
  import { KINDS } from "./kinds";
  import { gloss, head, neuron } from "./neurons";
  import { written } from "./paint";
  import { reading } from "./reading.svelte";
  import Label from "./Label.svelte";
  import Mark from "./Mark.svelte";
  import Verse from "./Verse.svelte";

  interface Which { view: View; flower: number }
  /** What is read here; and what is chosen, which the heading is on at once. While they differ the last one's words dry
   * away, and its flower closes. */
  let { view, flower, to, seek }: Which & { to: Which; seek: (letter: string) => void } = $props();
  const going = $derived(to.view !== view || to.flower !== flower);
  function all(view: View, flower: number) {
    const bed = beds.have[view]!, here = bed.ones[flower], mlp = view === "mlp" ? neuron(here.layer, here.index) : null, unit = isSide(view) ? beds.unit(view, here.layer, here.index)! : null;
    return { bed, here, mlp, unit, one: mlp ?? unit, letter: view === "tokens" ? beds.letters!.find(({ id }) => id === here.index)! : null };
  }
  const { bed, here, mlp, unit, one, letter } = $derived(all(view, flower));
  const top = $derived(all(to.view, to.flower));
  const lines = $derived(mlp ? mlp.contexts : isSide(view) ? beds.lines?.[view][here.layer][here.index] ?? null : null);
  $effect(() => { if (isSide(view)) void beds.read().catch(() => {}); });
  const beside = (by: number) => href(placeOf(to.view, top.bed.ones[(to.flower + by + top.bed.ones.length) % top.bed.ones.length]));

  /** Whether an OV neuron of layer 1 looks at one character for another that layer 0 has already carried there. */
  const brought = $derived(view === "ov" && here.layer === 1 && unit !== null && unit.meets[0]?.[0] !== here.token);
  type Said = { title: string; tip?: string; text: string; sure: number; letters?: [string, number][]; share?: boolean };
  const says = $derived.by((): Said[] => {
    if (mlp) return [{ title: "Fires on", text: mlp.label.fires, sure: mlp.label.fc }, { title: "Writes", text: mlp.label.writes, sure: mlp.label.wc, letters: mlp.writes.slice(0, 6) }];
    if (!unit) return [];
    const { label } = unit, fires: Said = { title: "Fires on", text: label.fires, sure: label.fc }, meets = { text: label.meets, sure: label.mc, letters: unit.meets.slice(0, 5), share: true };
    if (view === "ov") return [{ title: "Attends to", tip: "The earlier character it carries from", ...meets }, { ...fires, tip: "Where it brings that to" }, { title: "Writes", text: label.writes ?? "", sure: label.wc ?? 0, letters: unit.writes?.slice(0, 6) }];
    return [{ ...fires, tip: view === "q" ? "The character doing the looking" : "The character being looked at" }, view === "q" ? { title: "Looks for", tip: "The earlier characters it finds", ...meets } : { title: "Found by", tip: "The later characters that find it", ...meets }];
  });

  // --- the flower: the characters it is most active on, one to a petal, and what an attention neuron meets there ----------------------------------------------
  const petals = $derived(letter ? [letter.token] : [...new Set([here.token, ...(unit ? unit.meets : mlp!.peaks).map(([token]) => token), ...(mlp?.drivers.map(([token]) => token) ?? [])])].slice(0, bed.petals));
  const onto = (token: string) => (unit ? [...unit.meets, ...one!.peaks] : one?.peaks ?? []).find(([of]) => of === token)?.[1] ?? 0;
  /** Where each stands on it, in shares of its picture. */
  const spot = (i: number) => {
    if (bed.petals === 1) return [50, 50];
    const angle = bed.petals === 5 ? (i * 72 - 90) * (Math.PI / 180) : [-Math.PI / 2, -Math.PI / 2 + 2.22, -Math.PI / 2 - 2.22][i], out = bed.petals === 5 ? 31.5 : i ? 25 : 27.5;
    return [50 + Math.cos(angle) * out, 50 + Math.sin(angle) * out];
  };
  let picture = $state<HTMLCanvasElement>(), size = $state(280);
  const SHARP = typeof devicePixelRatio === "number" ? Math.min(2, devicePixelRatio) : 1;
  // It closes as the last one's words dry away, and opens as the next one, whose colours come up through it.
  let opened = 0, opening = 0, was: HTMLCanvasElement | null = null, left = 0, drawn = "";
  $effect(() => {
    const name = `${view} ${flower}`, goal = going ? 0.42 : 0.72 + 0.28 * here.open;
    cancelAnimationFrame(opening);
    if (drawn && drawn !== name && picture) {
      was = document.createElement("canvas");
      [was.width, was.height] = [picture.width, picture.height];
      was.getContext("2d")!.drawImage(picture, 0, 0);
      left = 1;
    }
    drawn = name;
    if (reducedMotion()) { [opened, left] = [goal, 0]; director.redraw(); return; }
    const from = opened, held = left, began = performance.now(), takes = going ? 180 : 640;
    const move = (now: number) => {
      const t = Math.max(0, Math.min(1, (now - began) / takes)), eased = going ? 1 - (1 - t) ** 2 : t * t * (3 - 2 * t);
      opened = from + ((going ? Math.min(goal, from) : goal) - from) * eased;
      left = Math.max(0, held - Math.max(0, now - began) / 210);
      director.redraw();
      if (t < 1 || left > 0) opening = requestAnimationFrame(move);
    };
    opening = requestAnimationFrame(move);
    return () => cancelAnimationFrame(opening);
  });
  // (A new size empties its canvas.)
  $effect(() => { void size; director.redraw(); });
  onMount(() => director.sit(() => (picture && size ? { canvas: picture, size, view, flower, open: opened, under: was && left > 0 ? [was, left] : undefined } : null)));

  // What stays from one to the next, its headings and its figures, glides to where the new words leave it.
  let article = $state<HTMLElement>();
  const stays = () => new Map([...article?.querySelectorAll<HTMLElement>("[data-stays]") ?? []].map((one) => [one.dataset.stays!, one]));
  $effect.pre(() => {
    void [view, flower];
    untrack(() => {
      if (!article || reducedMotion()) return;
      const before = new Map([...stays()].map(([name, one]) => [name, one.getBoundingClientRect().top]));
      void tick().then(() => {
        for (const [name, one] of stays()) {
          const by = (before.get(name) ?? one.getBoundingClientRect().top) - one.getBoundingClientRect().top;
          if (Math.abs(by) > 0.5) one.animate({ translate: [`0 ${by}px`, "0 0"] }, { duration: 420, easing: "cubic-bezier(.2,.5,.3,1)" });
        }
      });
    });
  });

  // --- lines turned over one at a time ------------------------------------------------------------------------------
  let turned = $state.raw<ReadonlySet<string>>(new Set());
  const turn = (line: string) => { const next = new Set(turned); if (!next.delete(line)) next.add(line); turned = next; };
  const inEnglish = (line: string) => reading.english !== turned.has(line);
  $effect(() => { void reading.english; untrack(() => { turned = new Set(); }); });

  const OFTEN = ["Written freely", "From a prompt", "In dialogue"];
  const often = $derived(one ? ([["All its verse", one.act.rate], ...OFTEN.map((name, i) => [name, one.act.slices[i]])] as [string, number][]) : []);
  const most = $derived(Math.max(...often.map(([, rate]) => rate)));
  const count = (n: number) => n.toLocaleString("en-US");
  const near = $derived(ofLetter(bed, petals[0]).size);
  const HEARD = { mlp: "Neurons that fire on its first character", ov: "OV neurons that carry its first character", q: "Q neurons that look back from its first character", k: "K neurons on its first character", tokens: "" };

  let copied = $state(false);
  async function copy() {
    try { await navigator.clipboard.writeText(location.origin + href(placeOf(to.view, top.here))); copied = true; setTimeout(() => { copied = false; }, 1600); } catch { /* clipboard blocked: the address bar still has the link */ }
  }
</script>

{#snippet faces(token: string)}
  <span class="face" class:off={reading.english} lang="zh-Hant">{written(token)}</span><span class="face word" class:off={!reading.english}>{gloss(token)?.[1] ?? written(token)}</span>
{/snippet}

{#snippet letters(list: [string, number][], most: number, share: boolean, n = 0)}
  <span class="letters soak" style:--n={n}>
    {#each list as [token, value], i (token + i)}
      <button type="button" class="letter" class:same={token === reading.letter} data-zi={token} style:--much={Math.max(0.12, value / most)} aria-label="{written(token)}{gloss(token) ? `, ${gloss(token)![1]}` : ''}{share ? `, ${percent(value / 64)} of its strongest firings` : ''}" onclick={() => seek(token)}>
        {@render faces(token)}{#if share}<span class="share">{percent(value / 64)}</span>{/if}
      </button>
    {/each}
  </span>
{/snippet}

{#snippet drift(list: [string, number][])}
  <ol class="drift">
    {#each list as [token, value], i (token)}
      {@const to = beds.letters!.find((of) => of.token === token)}
      <li class="soak" style:--n={i}>
        <a class="afloat" class:same={token === reading.letter} data-zi={token} style:--much={Math.max(0.12, value / list[0][1])} href={to ? href(placeOf("tokens", { layer: 0, index: to.id })) : undefined}>
          {@render faces(token)}
        </a>
      </li>
    {:else}<li class="none">Nothing distinctive</li>{/each}
  </ol>
{/snippet}

<article class="unit" class:going data-leaf bind:this={article}>
  <header>
    <div class="name">
      <h2>{#if top.letter}<span lang="zh-Hant" class="token">{written(top.letter.token)}</span>{#if gloss(top.letter.token)?.[0]}<span class="roman">{gloss(top.letter.token)![0]}</span>{/if}{:else}<MorphText text={top.here.id} />{/if}</h2>
      <p class="tags">
        <span data-tip={KINDS[top.here.kind].note}><Mark kind={top.here.kind} view={top.bed.view} />{KINDS[top.here.kind].name}</span>
        {#if top.letter}
          <span>Token <MorphText text={String(top.letter.id)} /></span><span data-tip="In all its verse">Seen <MorphText text={count(top.letter.count)} /> times</span>
        {:else if top.one}
          {#if top.unit}<span data-tip={head(top.here.layer, top.here.head).attends}><Mark />Head L{top.here.layer}H{top.here.head}</span>{/if}
          <span data-tip="Past a quarter of its typical peak">Fires on <MorphText text={percent(top.one.act.rate, 1)} /> of characters</span>
        {/if}
      </p>
    </div>
    <div class="tools">
      {#if top.letter}<Switch checked={reading.distinctive} onchange={() => { reading.distinctive = !reading.distinctive; }} label="Distinctive" hint="Against every character" />{/if}
      <Switch checked={reading.english} onchange={() => reading.translate()} label="English" hint="Translate the Chinese" />
      <div class="steps">
        <span class="where"><MorphText text={`${to.flower + 1} / ${top.bed.ones.length}`} /></span>
        <IconButton icon="up" label={top.letter ? "Seen more often" : "Previous neuron"} href={beside(-1)} replace />
        <IconButton icon="down" label={top.letter ? "Seen less often" : "Next neuron"} href={beside(1)} replace />
        <IconButton icon={copied ? "check" : "link"} label={copied ? "Link copied" : "Copy link"} onclick={copy} />
      </div>
    </div>
  </header>

  <div class="faces">
    <figure bind:clientWidth={size} class:lone={bed.petals === 1} data-stays="flower">
      <canvas bind:this={picture} width={Math.round(size * SHARP)} height={Math.round(size * SHARP)} aria-hidden="true"></canvas>
      <div class="dries">{#key `${view} ${flower}`}
        {#each petals as token, i (i)}
          {@const [x, y] = spot(i)}
          <button type="button" class="petal" class:same={token === reading.letter} data-zi={token} style:left="{x}%" style:top="{y}%" style:--i={i} style:--much={onto(token) / 64} aria-label="{written(token)}, {gloss(token)?.[1] ?? ''}: find it in the tree" onclick={() => seek(token)}>{@render faces(token)}</button>
        {/each}
      {/key}</div>
    </figure>
    {#key `${view} ${flower}`}
      <div class="words">
        {#if letter}
          <div class="dries"><p class="label soak meaning">{gloss(letter.token)?.[2] ?? ""}</p></div>
          <section>
            <h3 data-tip="Its embedding row, read forward" data-stays="leads">Leads Daughter to say</h3>
            <div class="dries">{@render drift(reading.distinctive ? letter.leadsMost : letter.leads)}</div>
          </section>
          <section>
            <h3 data-tip="Its unembedding row, read back" data-stays="after">Said after</h3>
            <div class="dries">{@render drift(reading.distinctive ? letter.afterMost : letter.after)}</div>
          </section>
        {:else}
          {#each says as { title, tip, text, sure, letters: list, share }, i (title)}
            <section>
              <h3 data-tip={tip} data-stays={title}>{title} <span class="sure dries" data-tip="How sure the label is"><span class="soak">{percent(sure)}</span></span></h3>
              <div class="dries">
                <p class="label soak" style:--n={i}><Label {text} /></p>
                {#if list?.length}{@render letters(list, list[0][1], share ?? false, i + 1)}{/if}
                {#if brought && !i}<p class="by soak" style:--n="2">Layer 0 has already brought {written(here.token)} to them.</p>{/if}
              </div>
            </section>
          {/each}
          <p class="by" data-stays="labels">Labels by Gemini 4 Neon</p>
        {/if}
      </div>
    {/key}
  </div>

  {#if one}
    <section>
      <h3 data-tip="Its strongest firings, each over its hardest" data-stays="poems">In its poems</h3>
      <div class="dries">
      {#key `${view} ${flower} ${lines !== null}`}
        <ol class="lines" style:min-height={lines ? undefined : "194px"}>
          {#each lines ?? [] as [line, english, much], i (line)}
            <li class="soak" style:--n={i}>
              <Verse text={line} {english} on={inEnglish(line)} />
              <span class="much" data-tip="Of its hardest firing"><i style:--much={much}></i>{percent(much)}</span>
              <button type="button" class="turn" aria-pressed={inEnglish(line)} aria-label={inEnglish(line) ? "Show this line in Chinese" : "Translate this line"} data-tip={inEnglish(line) ? "Show the Chinese" : "Translate"} onclick={() => turn(line)}><span lang="zh-Hant" aria-hidden="true">譯</span></button>
            </li>
          {/each}
        </ol>
      {/key}
      {#if unit}<p class="by marks"><span class="on">Circled</span>, where it fires. <span class="to">Underlined</span>, {view === "k" ? "what finds it" : "what it looks at"}.{#if unit.shifted}{" "}<span data-tip="Half of each key is taken one character back" class="aside">{view === "q" ? "It lands one character past its match." : "It marks the character after the one it fires on."}</span>{/if}</p>{/if}
      </div>
    </section>

    <div class="facts">
      {#key `${view} ${flower}`}
        <section>
          <h3 data-tip="The characters its 64 strongest firings are on" data-stays="peaks">Peaks on</h3>
          <div class="dries">{@render letters(one.peaks.slice(0, 5), one.peaks[0][1], true, 2)}</div>
        </section>
        <section>
          <h3 data-tip="The characters after its 64 strongest firings" data-stays="next">Comes next</h3>
          <div class="dries">{@render letters(one.next.slice(0, 5), one.next[0][1], true, 3)}</div>
        </section>
      {/key}
      <section>
        <h3 data-tip="Share of characters past a quarter of its typical peak" data-stays="often">How often</h3>
        <dl class="bars" data-stays="rates">{#each often as [name, rate] (name)}<div><dt>{name}</dt><dd><i style:--much={rate / most}></i><MorphText text={percent(rate, 1)} /></dd></div>{/each}</dl>
      </section>
      <section>
        <h3 data-stays="hard">How hard</h3>
        <dl data-stays="peaks of it">
          <div data-tip="At its top firings"><dt>Typical peak</dt><dd><MorphText text={one.act.top.toFixed(2)} /></dd></div>
          <div data-tip="Largest seen"><dt>Top</dt><dd><MorphText text={one.act.max.toFixed(2)} /></dd></div>
          <div data-tip={HEARD[view]}><dt>Share its {written(petals[0])}</dt><dd><MorphText text={`${near} of ${bed.ones.length}`} /></dd></div>
          {#if unit?.other}<div data-tip="What it fires on with the opposite sign, more weakly"><dt>Other side</dt><dd>{unit.other}</dd></div>{/if}
        </dl>
      </section>
    </div>
  {/if}
</article>
