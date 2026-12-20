<script lang="ts" generics="T extends string">
  import { Icon, Segmented, fadeIn } from "@stdlogits/logprob";

  // One row of the model picker on a narrow screen (ModelPicker.svelte): as wide as the row and as tall as the others,
  // whatever it holds. A choice among many is the system's own menu in Logprob's pill, so every option is in reach; a
  // choice of a few, where `buttons` asks for it, is Logprob's segmented pill stretched across the row; a single option
  // is said in the same pill, with nothing to press.
  let { options, value, onchange, label, buttons = false }: {
    options: { value: T; label: string; hint?: string }[];
    value: T;
    onchange: (value: T) => void;
    label: string;
    buttons?: boolean;
  } = $props();

  const only = $derived(options.length === 1 ? options[0] : null);
</script>

<div class="choice" class:buttons>
  {#if only}
    <p class="only" data-tip={only.hint} in:fadeIn><span class="sr-only">{label}: </span>{only.label}</p>
  {:else if buttons}
    <div in:fadeIn><Segmented {options} {value} {onchange} {label} /></div>
  {:else}
    <label class="menu" in:fadeIn>
      <select aria-label={label} {value} onchange={(event) => onchange(event.currentTarget.value as T)}>
        {#each options as option (option.value)}<option value={option.value}>{option.label}</option>{/each}
      </select>
      <span class="chevron" aria-hidden="true"><Icon name="down" size={16} /></span>
    </label>
  {/if}
</div>

<style>
  /* Every row the same: 40 px (a segmented pill's height), the row's full width, 16 px type, which a phone's browser
     won't zoom to when its menu opens. */
  .choice { --row: 40px; min-width: 0; font: var(--type-control); font-size: 16px; }
  .menu { position: relative; display: flex; align-items: center; }
  select, .only {
    width: 100%;
    height: var(--row);
    margin: 0;
    padding: 0 var(--s7) 0 var(--s4);
    border: 0;
    border-radius: var(--r-pill);
    background: var(--wash);
    color: var(--ink);
    font: inherit;
    line-height: var(--row);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  select {
    appearance: none;
    cursor: pointer;
    transition: background-color var(--fast) var(--ease), scale var(--fast) var(--ease);
  }
  select:active { scale: 0.97; }
  @media (hover: hover) { select:hover { background: var(--wash2); } }
  .only { padding-right: var(--s4); cursor: default; }
  .chevron { position: absolute; right: var(--s4); display: grid; place-items: center; color: var(--ink2); pointer-events: none; }
  /* Logprob's segmented pill, across the row in equal parts. */
  .buttons :global(.seg) { display: flex; width: 100%; }
  .buttons :global(.seg button) { flex: 1 1 0; min-width: 0; padding: 0 var(--s2); font-size: inherit; overflow: hidden; text-overflow: ellipsis; }
  @media (forced-colors: active) { select, .only { border: 1px solid ButtonText; } }
</style>
