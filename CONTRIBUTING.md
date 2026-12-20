# Contributing to neuron-lens.com

Bug reports, fixes and ideas for the site are all welcome. `AGENTS.md` is the full guide to this
repository: its layout, the design, how the catalog is built, the tests and the deploy. This page is
the short version for a first change.

## Running it

Set up as in the README (`npm ci`, `npm run dev`). Without a catalog in `catalog/`, the dev server
draws the explorer's shell and shows an error where the data should be; `VITE_CATALOG=live npm run dev`
reads the live catalog from `data.neuron-lens.com` instead, which is enough for any change that doesn't
touch the catalog's build. The e2e specs (`npm run test:e2e`) bring their own small mock catalog.

To see real units, build the catalog from neuron-lens's public Hub release, a dataset for each family
(such as [`stdlogits/neuron-lens-qwen3`](https://huggingface.co/datasets/stdlogits/neuron-lens-qwen3)):
`scripts/neurons/fetch.py <model>` downloads a model's folder and its `tokenizer.json`, and
`scripts/neurons/build-neuron-catalog.py` builds it.
`NEURON_LAYERS=8,21` builds only those layers. Translations are optional. Gemma 4's images and sounds
need `scripts/neurons/media.py` first. The script's docstring and AGENTS.md ("The catalog") have the
full steps.

## What CI can't check

CI runs `npm run check`, the build, and the e2e specs. It can't catch these:

- **Logprob comes first.** The site's tokens, faces, motion and shared pieces come from
  [`@stdlogits/logprob`](https://github.com/stdlogits/logprob), pinned to a tag. A change to one of them
  lands there first, as a new tag, and reaches this site as a pin bump. Please don't copy a piece into
  the site to change it. This repository's `DESIGN.md` lists what the site draws for itself.
- **The CSP.** The dev server sends no Content-Security-Policy, so a change that shows fetched bytes
  in a new way (another URL scheme, another origin, a worker, an inline script) works locally and
  breaks once deployed. Change `public/_headers` along with it, and say so in the pull request so the
  deployed page's console gets checked.
- **The catalog's shape.** `src/lib/data.ts` mirrors what `scripts/neurons/build-neuron-catalog.py`
  writes. Change both together, then regenerate the mock catalog (`npm run e2e:fixtures`) so the
  specs see the new shape.
- **Narrow phones.** Every view must fit a screen 320 px wide without scrolling sideways.
- **One spacing.** Gaps between blocks take one of the site's three steps in `src/styles/site.css`
  (`--space-group`, `--space-item`, `--space-section`), on every page alike, never a raw `--sN` or a breakpoint of
  their own; `DESIGN.md` says which relation takes which.
- **Keys only with keys.** A hint or tip naming a keyboard shortcut shows only while `keys.on`
  (`src/lib/keys.svelte.ts`), so phones and tablets never show keys they can't press.
- **The worker.** `scripts/site/unfurl.js` (each page's words for readers that run no script, a unit's link preview
  and picture, the 404s) and `scripts/site/mcp.js` (the MCP server, joined to it at build) run only on Cloudflare
  Pages: neither the dev server nor the specs run them, and CI only checks that the joined `_worker.js` parses. Try a
  change with `npm run build`, then `npx wrangler pages dev dist` and `node scripts/verify-deployment.mjs
  http://localhost:8788 --http-only`. They read the catalog's records as `src/lib/data.ts` does, so a change to their
  shape changes them too.
- **What a page says without script.** The words the worker writes at an address never say more than the explorer
  shows there, and say the labels are Claude Haiku's. A page asks to be indexed only where its labels are its model's
  own and sure: a model's, its layers', its easiest MLP neurons' and the heads labelled at 60% or more. The sitemap lists
  the same pages from `scripts/site/sitemap.json`: rerun `node scripts/site/sitemap.mjs` when a labelled model's build
  changes.
- **The agent tools.** The tools agents get are described once, in `src/lib/agent-tools.ts`; the page's WebMCP tools
  (`src/lib/webmcp.ts`) and the MCP server's (`scripts/site/mcp.js`) carry them out. A change to one tool changes
  both, and raises `MCP_VERSION` in `scripts/site/meta.ts`. `e2e/agents.spec.ts` runs the page's tools;
  `scripts/verify-deployment.mjs` the server's.

## Pull requests

Open them against `main`. Deploys are manual (`scripts/deploy.sh`, run from a machine signed in to
the site's Cloudflare account), so a merged change reaches neuron-lens.com at the next deploy.

Contributions are licensed under this repository's licence, [AGPL-3.0](LICENSE).

## Elsewhere

- How neurons and heads are read, labelled and checked, and the Hub release itself, belong to
  [neuron-lens](https://github.com/stdlogits/neuron-lens).
- Please report security issues privately, as [SECURITY.md](SECURITY.md) describes.
