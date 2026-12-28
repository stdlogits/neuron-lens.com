// The site's tools for an AI agent working in the reader's browser, through WebMCP (the W3C Web Machine Learning
// Community Group's draft, document.modelContext; Chrome ships it behind a flag and an origin trial). main.ts loads this
// only where the browser has document.modelContext. The tools are the ones lib/agent-tools.ts describes, which the MCP
// server at /mcp also offers (scripts/site/mcp.js), and their answers are lib/agent-answers.ts's; here they read the
// catalog through lib/data.ts as the explorer does, search with the explorer's own engine, and can show a view in the
// explorer. A tool's result is any JSON value: the browser hands it to the agent as JSON.
import { AGENT_TOOLS } from "./agent-tools";
import { KIND_OF, Refused, addressOf, getLayer, getUnit, layerOf, listModels, modelOf, placeOf, searchUnits, siteOf, type AgentReader, type Hit, type Input } from "./agent-answers";
import { loadBlocks, loadDetail, loadIndex, loadRows, loadWire, loadWords } from "./data";
import { DEFAULT_MODEL, MODELS } from "./models";
import { go, href, parse, router, type ExploreRoute } from "./router.svelte";
import { SITE, blockId, countAt, idOf, isNeuron, polesOf, unitId, widthAt, type Site } from "./units";

/** The part of WebMCP this uses (its IDL: ModelContext.registerTool, waitForToolsUntil). */
export interface ModelContext {
  registerTool(tool: {
    name: string; title?: string; description: string; inputSchema?: object; outputSchema?: object;
    annotations?: { readOnlyHint?: boolean; untrustedContentHint?: boolean; consequentialHint?: boolean };
    execute: (input: Record<string, unknown>, options: { signal: AbortSignal }) => Promise<unknown>;
  }, options?: { signal?: AbortSignal }): Promise<void>;
  waitForToolsUntil?(promise: Promise<unknown>): void;
}

const reader: AgentReader = {
  async unit(model, site, layer, unit) {
    const [detail, wires] = await Promise.all([
      loadDetail(model.id, site, layer, unit),
      Promise.all(Array.from({ length: polesOf(model, site) }, (_, i) => loadWire(model.id, idOf(model, site, layer, unit, i ? -1 : 1)))),
    ]);
    // (A loaded detail is a stored one with its tokens in words.)
    return detail && { detail: detail as never, wires, words: detail.poles.map(({ reads, drivers }) => ({ reads, drivers })) };
  },
  titles: (model, ids) => Promise.all(ids.map((id) => loadWire(model.id, id).then((wire) => wire.title, () => null))),
  blocks: (model, site) => loadBlocks(model.id, site),
  rows: (model, site, layer) => loadRows(model.id, site, layer),
  async words(model, query, sites, most) {
    const { findWords } = await import("../explorer/search/engine");
    const [index, words] = await Promise.all([loadIndex(model.id), loadWords(model.id)]);
    const blocks = (await Promise.all((["head", "expert"] as const).filter((site) => site === "head" || model.experts).map((site) => loadBlocks(model.id, site).catch(() => [])))).flat();
    const found = await findWords(query, model, index, blocks, words, null);
    const hits = await Promise.all(found.results
      .filter(({ kind }) => kind !== "token" && sites.includes(kind))
      .slice(0, most)
      .map(async ({ kind, layer, index: unit, side, title }): Promise<Hit> => {
        const site = kind as Site, pole = side === 1 ? -1 : 1;
        // A unit outside the easiest has its title in its record.
        const label = title || await loadWire(model.id, idOf(model, site, layer, unit, pole)).then((wire) => wire.title, () => "");
        return { site, layer, unit, ...(isNeuron(site) ? { pole } : {}), label };
      }));
    const note = !model.labelled ? `${model.name} isn't labelled yet: its search finds the tokens units fire on, and ids.` : found.more ? "There are more matches than these." : found.partial ? "No unit matches every word; these match some." : undefined;
    return { hits, note };
  },
};

function openInExplorer(input: Input) {
  const model = modelOf(input), site = siteOf(input);
  const route: ExploreRoute = { page: "explore", model: model.id, layer: null, kind: site, index: null, group: false };
  if (input.index !== undefined) Object.assign(route, { layer: placeOf(input).layer, index: placeOf(input).unit });
  else if (input.layer !== undefined) route.layer = layerOf(input, model);
  const path = href(route);
  if (parse(path).page === "missing") throw new Refused(`${path} names nothing in ${model.name}.`);
  go(path);
  return { opened: addressOf(path) };
}

function currentView() {
  const { route } = router;
  if (route.page !== "explore") return { page: route.page, address: route.page === "missing" ? null : addressOf(href(route)) };
  const { kind, index, block } = route, model = MODELS[route.model], layer = route.layer ?? model.start[kind];
  const of = kind === "token" ? null : block && block !== "kv" && block !== "qk" ? null : block && index !== null ? blockId(model, block, layer, index / widthAt(model, kind, layer)) : index !== null && countAt(model, kind, layer) ? unitId(model, kind, layer, index) : null;
  return {
    page: "explore", model: model.id, modelName: model.name, kind: kind === "token" ? "token" : KIND_OF[kind], ...(kind === "token" ? {} : { layer }), index,
    ...(of ? { id: of } : {}), address: addressOf(href(route).split("?")[0]),
  };
}

const RUN: Record<string, (input: Input) => unknown> = {
  list_models: listModels, search_units: (input) => searchUnits(input, reader), get_unit: (input) => getUnit(input, reader), get_layer: (input) => getLayer(input, reader),
  open_in_explorer: openInExplorer, get_current_view: currentView,
};

/** Registers every tool with the page's model context. A tool given what names nothing answers { error } with why,
 * so the agent can correct itself; anything else that fails rejects, as WebMCP reports a failed tool. */
export function registerAgentTools(context: ModelContext): Promise<unknown> {
  return Promise.allSettled(AGENT_TOOLS.map((tool) => context.registerTool({
    name: tool.name,
    title: tool.title,
    description: tool.description,
    inputSchema: tool.inputSchema,
    ...(tool.outputSchema ? { outputSchema: tool.outputSchema } : {}),
    annotations: { readOnlyHint: tool.readOnly, untrustedContentHint: tool.untrusted, consequentialHint: false },
    execute: async (input) => {
      try {
        return await RUN[tool.name](input ?? {});
      } catch (error) {
        if (error instanceof Refused) return { error: error.message };
        throw error;
      }
    },
  })));
}
