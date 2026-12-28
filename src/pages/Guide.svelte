<script lang="ts">
  import { onMount } from "svelte";
  import "./pages.css";
  import Part from "./Part.svelte";
  import { reveal } from "./reveal";
  import { COVERAGE, COVERED, MODELS, hubHomes } from "../lib/models";

  // How to use Neuron Lens in research, for a researcher (or the assistant working for one) who wants to know what a
  // neuron does, find the units behind an idea or a behaviour, use the catalog from an assistant or from code, or run
  // the same pipeline on another model. Each part answers one such question, in the order someone new would ask them;
  // every claim is the research repository's (its README and docs/findings.md), linked where it is made.
  const REPO = "https://github.com/stdlogits/neuron-lens";
  // The findings are a document per topic, each section under its global number (the index, docs/findings/README.md).
  const FINDINGS = `${REPO}/blob/main/docs/findings`;
  // Each family has its catalog and its lenses in repos of its own on the Hub, with a card covering its models; every
  // model here has both (the lenses are fitted before a model is catalogued).
  const QWEN3 = hubHomes("Qwen3");
  const homes = COVERED.map(({ family, phrase }) => ({ family, phrase, ...hubHomes(family) }));
  // Gemma 4 12B's images and sound, where its build has them.
  const media = (MODELS["gemma-4-12b"]?.media.length ?? 0) > 0;
  const QUERY = `import pandas as pd

base = "hf://datasets/stdlogits/neuron-lens-qwen3/qwen3-8b"
labels = pd.read_parquet(f"{base}/mlp_neurons/labels/L08.parquet")
labels.query("unit == 344 and pole == 1")[["fires", "fires_conf", "writes", "writes_conf"]]`;
  const FIT = `uv pip install -e .
python scripts/pipeline/fit_lenses.py --lens R --model Qwen/Qwen3-8B --docs 1000 --device cuda
python scripts/pipeline/fit_lenses.py --lens S --model Qwen/Qwen3-8B --docs 1000 --device cuda`;
  const CITE = `@software{neuron_lens_2026,
  title  = {neuron-lens: every MLP neuron and attention head of open language models},
  author = {a9lim and treetown},
  year   = {2026},
  url    = {https://neuron-lens.com},
  note   = {Code: https://github.com/stdlogits/neuron-lens; data and lenses: https://huggingface.co/stdlogits}
}`;

  $effect(() => { document.title = "Guide · Neuron Lens"; });
  // (The page comes after its address, too late for the browser to go to the part that it names.)
  onMount(() => { if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView(); });
</script>

<article class="pg">
  <header class="pg-hero" use:reveal>
    <h1>Guide</h1>
    <p class="pg-lead">How to use Neuron Lens in research: find out what a neuron or an attention head does, find the units behind an idea or a behaviour, use the catalog from an AI assistant or from code, and label neurons and fit the lenses for another model.</p>
  </header>

  <Part id="one-unit" title="Find out what a neuron does">
    {#snippet caption()}
      <p>Every neuron and head of {COVERAGE} has an address. Open one, and its labels come first, then the evidence they were written from; a unit not labelled yet has the tokens it fires on in their place.</p>
    {/snippet}
    <ol class="steps">
      <li>Open the unit. <a class="prose-link" href="/qwen3-8b/L8/n344">/qwen3-8b/L8/n344</a> is MLP neuron 344 of layer 8 in Qwen3-8B, and <a class="prose-link" href="/qwen3-8b/L20/Q17">/qwen3-8b/L20/Q17</a> Q head 17 of layer 20. An ID typed into the explorer's search, such as L8n344, opens it too.</li>
      <li>Read its labels: what it fires on and what it makes the model say, and for a head what it attends to and what it writes. Each says how sure the labeller, Claude Haiku 5.5, was.</li>
      <li>Check them against the evidence beneath: <b>Weights</b>, what the R-lens and the S-lens read from the unit's weights alone; <b>Stream</b>, what the model holds where it fires; <b>Firings</b>, the text it fires on hardest, the exact tokens that drive it, and what the model says next there.</li>
      <li>Note its depth band, beside its number. It says which read to trust at that depth; <a class="prose-link" href="/about">About</a> explains each.</li>
    </ol>
    <p>A neuron in these models has two sides, + and −, which often mean different things. The explorer opens the clearer one.</p>
    <p>Attention has neurons of its own. A Q neuron is something a token looks for, a K neuron something a token can be found by, and an OV neuron what a head carries back; each page lists the K neurons a Q neuron matches, or the other way round, and the OV neurons read through them. Those in yellow are <b>synthetic</b>: directions found in the head's activations, since its own channels mean nothing one at a time. Check its Stability before relying on one: how well a fit to only half of the text finds the same direction.</p>
  </Part>

  <Part id="search" title="Find the units behind an idea">
    {#snippet caption()}
      <p>The search reads every label, every read and every token a unit fires on, in any language.</p>
    {/snippet}
    <p>Type a word or a phrase, such as owl, Bible, 圣经 or she, and the units it describes come back best first: MLP neurons, attention's OV, K, Q and QK neurons, heads, experts, and tokens by their text.</p>
    <p>Behaviours are found the same way. Search refusal, an assistant's identity or a language, then read each unit's firings before relying on its label.</p>
  </Part>

  <Part id="connections" title="Trace what feeds a unit and what it feeds">
    {#snippet caption()}
      <p>Beside every unit is a graph of its strongest connections, drawn at true depth.</p>
    {/snippet}
    <p>Three relations stay apart: <b>Wired to</b>, its direct edges through the weights; <b>Driven by</b>, what pushes it where it actually fires; and <b>Fires with</b>, the units that fire alongside it. Near shows the units most of its flow passes through, and Far and All follow it further. An address with ?graph opens the graph full screen, where Find narrows it to the units an ID or a word finds.</p>
  </Part>

  <Part id="models" title="Compare models, sizes and training">
    {#snippet caption()}
      <p>{COVERAGE}.</p>
    {/snippet}
    <p>Pick a family, then a size: the explorer keeps your place, the same layer and unit, clipped to the new model's shape. Most Qwen3 and Qwen3.5 sizes have their base model beside them, shown with the post-trained model's labels over its own evidence, so what post-training changed can be read unit by unit, OLMo 3 7B is here at seven stages of its training, from its base through Instruct and Think, each shown with Instruct's labels, and Olmo Hybrid 7B at four, each shown with Instruct DPO's. Qwen3-4B and Qwen3-0.6B were pruned from Qwen3-8B and Qwen3-1.7B, and Qwen3.5-4B and Qwen3.5-0.8B from Qwen3.5-9B and Qwen3.5-2B, and a neuron of either names its traced counterpart in the other (<a class="prose-link" href="{FINDINGS}/qwen3-sizes.md#20-qwen3-4b-and-06b-are-pruned-from-the-8b-and-the-17b" rel="external noreferrer">findings §20</a>).{#if media} Gemma 4 12B's MLP neurons are also read through about 50,000 images and 50,000 sounds.{/if}</p>
  </Part>

  <Part id="safety" title="Uses in safety, alignment and interpretability research">
    {#snippet caption()}
      <p>What the catalog has been used for so far, each with the finding that shows it.</p>
    {/snippet}
    <ul class="uses">
      <li><b>Check a claimed unit against its evidence.</b> Before building on a neuron someone has named, see where it fires. Comparing outside labels with the catalog's, a refusal neuron found by gradients (L14n7924 +) fires on light, playful framing of a request (<a class="prose-link" href="{FINDINGS}/labels.md#14-outside-labels" rel="external noreferrer">§14</a>).</li>
      <li><b>Find units tied to a behaviour.</b> L9n8548 − fires on an AI assistant's self-reference, such as "my training" and "been programmed" (<a class="prose-link" href="{FINDINGS}/labels.md#13-labels-from-the-evidence" rel="external noreferrer">§13</a>). Search the labels, then read the firings.</li>
      <li><b>See what post-training changed.</b> Every Qwen3 size is read the same way as its base model (<a class="prose-link" href="{FINDINGS}/qwen3-sizes.md#19-the-qwen3-family-what-changes-with-size" rel="external noreferrer">§19</a>).</li>
      <li><b>Trace how a model answers.</b> Ten kinds of question, self-knowledge, knowing what it knows and theory of mind among them, were traced exactly through Qwen3-8B's MLP neurons and heads, and removing the top units flips the answers (<a class="prose-link" href="{FINDINGS}/task-circuits.md#26-circuits-by-task-ten-kinds-of-question-traced" rel="external noreferrer">§26</a>).</li>
      <li><b>Know what pushing an MLP neuron will do, before running the model.</b> An MLP neuron's write, read through the R-lens, predicts what steering it does: a median correlation of 0.9 or more from layer 23 of Qwen3-8B (<a class="prose-link" href="{FINDINGS}/reading-neurons.md#3-a-writes-lens-read-predicts-what-steering-it-does" rel="external noreferrer">§3</a>). <a class="prose-link" href="https://drowse.ai" rel="external noreferrer">Drowse</a> steers models and monitors traits with the same lenses.</li>
      <li><b>Know where the lenses fall short.</b> Some directions the R-lens barely reads (<a class="prose-link" href="{FINDINGS}/residual-geometry.md#21-the-dark-sector-what-the-r-lens-barely-reads" rel="external noreferrer">§21</a>), and every label is a model's reading of the evidence, with its confidence.</li>
    </ul>
  </Part>

  <Part id="assistants" title="Use it from an AI assistant">
    {#snippet caption()}
      <p>Neuron Lens is an MCP server as well as a site, open to any assistant, with no account or key.</p>
    {/snippet}
    <p>Add <b>https://neuron-lens.com/mcp</b> as a custom connector: in Claude, under Customize, Connectors; in ChatGPT, where a workspace adds custom MCP servers. Then ask in words: which Qwen3-8B neurons respond to owls, what does L20Q17 do, what feeds L8n344. Its tools are list_models, search_units, get_unit and get_layer.</p>
    <p>In a browser with WebMCP, an agent working in the page gets the same tools, with search over every unit, and can show you what it finds. An agent reading the site can start at <a class="prose-link" href="/llms.txt">/llms.txt</a>; every address answers in plain HTML.</p>
  </Part>

  <Part id="data" title="Use the data in code">
    {#snippet caption()}
      <p>Every unit's evidence is a row in the catalog on Hugging Face, under CC BY 4.0, a dataset for each family (<a class="prose-link" href={QWEN3.catalog} rel="external noreferrer">Qwen3's</a> below), whose card documents every column.</p>
    {/snippet}
    <pre class="code" aria-label="Python: read a neuron's labels from the catalog">{QUERY}</pre>
    <p>The tables hold each neuron's and head's lens reads, activation statistics and top firings, exact token drivers, connections and labels, by model and layer. The lenses themselves are in a repo for each family beside it, such as <a class="prose-link" href={QWEN3.lenses} rel="external noreferrer">stdlogits/rs-lenses-qwen3</a>: the research repository's README reads a neuron's write and its drivers with them in a few lines.</p>
  </Part>

  <Part id="your-model" title="Label neurons and fit the lenses for another model">
    {#snippet caption()}
      <p>The pipeline that built the catalog is open source, under the MIT licence.</p>
    {/snippet}
    <p>Lenses are already fitted for every model here, each family's with its catalog:</p>
    <ul class="homes">
      {#each homes as home (home.family)}
        <li>{home.phrase}{#if home.family === "Gemma 4"}{media ? ", in text, images and sound" : ", with S-lenses for images and sound too"}{/if}: <a class="prose-link" href={home.lenses} rel="external noreferrer">lenses</a> · <a class="prose-link" href={home.catalog} rel="external noreferrer">catalog</a></li>
      {/each}
    </ul>
    <p>For another model built like the ones catalogued (Qwen3, dense or mixture-of-experts, Qwen3.5, Olmicro, Olmo Hybrid, OLMo 3, Gemma 4 and Pythia, training checkpoints included), fit both lenses:</p>
    <pre class="code" aria-label="Shell: fit the R-lens and the S-lens for a model">{FIT}</pre>
    <p>A lens has no training objective: it is an average of exact linearizations over 1,000 documents, about three hours per lens for an 8B model on one H100. The rest of the pipeline reads every unit's activations, exact drivers, weights and firings in a few hours on one GPU, and <b>scripts/pipeline/labels.py</b> labels the neurons and heads with Claude Haiku 5.5 on the Batch API, about $34 for Qwen3-8B, from a card holding the reads that model's reading plan trusts at that depth and the unit's top firings. The labels were checked blind (<a class="prose-link" href="{FINDINGS}/labels.md#13-labels-from-the-evidence" rel="external noreferrer">§13</a>). A Mac runs everything but the fits and the GPU passes. The <a class="prose-link" href={REPO} rel="external noreferrer">README</a> lists each stage with its cost; a new architecture needs its geometry described in the package (neuron_lens/arch.py).</p>
  </Part>

  <Part id="cite" title="Contribute, report a label, cite">
    {#snippet caption()}
      <p>Findings, code and data are open, and corrections are welcome.</p>
    {/snippet}
    <p>The research, its code and its findings are <a class="prose-link" href={REPO} rel="external noreferrer">stdlogits/neuron-lens</a>, which takes issues and pull requests; read its findings before making a claim about a neuron or a lens. A label that looks wrong is worth an issue there with the unit's address. This site is <a class="prose-link" href="https://github.com/stdlogits/neuron-lens.com" rel="external noreferrer">stdlogits/neuron-lens.com</a>. Cite a unit by its address, and the project as:</p>
    <pre class="code" aria-label="BibTeX citation">{CITE}</pre>
  </Part>

  <footer class="end" use:reveal>
    <a class="pg-go" href="/">Open the explorer</a>
    <a class="prose-link" href="/about">About</a>
    <a class="prose-link" href={REPO} rel="external noreferrer">Research and findings</a>
  </footer>
</article>

<style>
  /* (Each step and use is an item of its part, on the site's spacing steps: site.css.) */
  .steps, .uses { display: grid; gap: var(--space-item); }
  /* The families' repos: one short line each, read as one list. */
  .homes { display: grid; gap: var(--s2); }
  .steps li, .uses li, .homes li { color: var(--ink2); }
  .steps b, .uses b, p b { color: var(--ink); font-weight: 600; }
  p { color: var(--ink2); }
  /* Code as Logprob sets all text, in Wix Madefor (it has no monospace), kept to its lines: a long one scrolls inside
     the block, never the page. */
  .code { margin: 0; padding: var(--s4); border-radius: var(--r-box); background: var(--wash); color: var(--ink); font: var(--type-small); font-variant-numeric: tabular-nums; white-space: pre; overflow-x: auto; max-width: 100%; }
  .end { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-item); }
</style>
