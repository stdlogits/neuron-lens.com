# Neuron Lens

[neuron-lens.com](https://neuron-lens.com) shows what each neuron and attention head inside open
language models (Qwen3 from 0.6B to 14B, post-trained and base, and Qwen3-30B-A3B; Qwen3.5 from 0.8B to 9B, post-trained
and base, and Qwen3.5-35B-A3B; Gemma 4 12B, post-trained and base; OLMo 3 7B at seven stages of its training; Olmo Hybrid 7B at four; Olmicro from 275M to 2.7B, base; and Pythia from 14M to 6.9B)
responds to and what it makes the model say: the words and ideas that set it off, the examples where it fired hardest,
and what pushing it promotes. Besides the MLP neurons and the heads, attention has neurons of its own: what a head carries
(OV neurons), what a position looks for (Q neurons) and can be found by (K neurons), and in a Gated DeltaNet the slots of its
memory (QK neurons). Where a model has no channels of its own for these they are synthetic, directions fitted to its
activations, and shown in yellow. Every unit has an address (`/qwen3-8b/L8/n344`, `/gemma-4-12b/L35/Q14`,
`/qwen3.5-2b/L10/ov371`, `/qwen3-8b/L20/k300`, `/qwen3.5-2b/L8/qk100`): units are in lower case (an MLP neuron is `n`), and
blocks in capitals (a sparse model's experts as `N17`, and heads by the weights they own: a softmax layer's Q heads and KV
heads, a Gated DeltaNet's V heads and QK heads). Earlier addresses
(`mlp344`, `MLP17`, `a371`, `q100`, `h14`, `e17`, `/attn`, `/query`) become the new ones.

The readings come from the neuron-lens analysis (weight lenses, top firings, steering checks), with
labels by Claude Haiku 5.5.

For people: the [Guide](https://neuron-lens.com/guide) shows how to use it in research. For AI agents:
[/llms.txt](https://neuron-lens.com/llms.txt); an MCP server at `https://neuron-lens.com/mcp` (tools `list_models`,
`search_units`, `get_unit`, `get_layer`; no sign-in), named by its Server Card (`/mcp/server-card`) and
`/.well-known/ai-catalog.json`; and, in a browser with WebMCP, the same tools in the page. Every address also answers in
plain HTML for a reader that runs no script.

## Run it

Node 24 or newer.

```bash
npm ci
npm run dev          # http://localhost:5180
npm run check        # svelte-check
npm run test:e2e     # Playwright, on a small mock catalog
npm run build        # dist/
```

The site is a static single-page app: Vite, Svelte 5 and TypeScript. Its one piece of server code,
`scripts/site/unfurl.js`, runs in front of a unit's address to give a shared link that unit's words and picture.

## The data

The explorer reads a prebuilt catalog of static JSON (and, for Gemma 4, packs of images and sounds):
on the site from `data.neuron-lens.com` (Cloudflare R2), in development from `catalog/`, which the dev
server serves at `/data`. It is several gigabytes and not in the repository: `scripts/neurons/` builds
it from neuron-lens's release on Hugging Face (a dataset per model family), and `scripts/catalog/upload.sh` puts it on R2 (see `AGENTS.md`, "The
catalog"). Without it the dev server shows the explorer's shell and an error where the data goes, unless
it is started with `VITE_CATALOG=live` to read the live catalog; the e2e tests bring their own mock catalog
(`e2e/fixtures`).

## Deploy

`scripts/deploy.sh` builds from a clean, pushed `main` whose catalog builds (named in
`src/lib/catalog.json`) are already on R2, uploads `dist` to Cloudflare Pages with Wrangler, and checks
the live site with `scripts/verify-deployment.mjs`. A new catalog goes up first, with
`scripts/catalog/upload.sh <model>`. It
needs `CLOUDFLARE_ACCOUNT_ID` (in the environment or `~/.config/cloudflare/neuron-lens.env`) and signs
in with `CLOUDFLARE_API_TOKEN` if set, else with `wrangler login`; `--dry-run` stops before the upload.

## Credits

By a9lim and treetown. Images and sounds are shown under their collections' licences, listed
on the site's Credits page. The design is Logprob ([`stdlogits/logprob`](https://github.com/stdlogits/logprob)),
whose Wix Madefor faces are under the SIL Open Font License. So is Noto Serif TC, which Daughter's page
is set in where a device has no Song face ([licence](src/daughter/song-license.txt)).

## License

[AGPL-3.0](LICENSE).
