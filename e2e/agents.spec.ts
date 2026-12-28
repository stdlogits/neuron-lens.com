import { expect, test, type Page } from "@playwright/test";
import { serveCatalog } from "./fixtures/catalog.mjs";
import { AGENT_TOOLS } from "../src/lib/agent-tools";

// The tools an AI agent in the reader's browser gets through WebMCP (src/lib/webmcp.ts), in a Chromium with WebMCP
// switched on, as an agent would call them: listed with getTools, run with executeTool (whose result is JSON text).
// The MCP server at /mcp runs at Cloudflare, not on the dev server: scripts/verify-deployment.mjs checks it.

test.use({ launchOptions: { args: ["--enable-features=WebMCPTesting"] } });

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await serveCatalog(page);
});

/** Runs a tool by name, as an agent would, once the page has registered it, and its result parsed. (The draft of 29
 * November 2026 takes the input as an object, as Chrome 158 does; earlier Chromiums, Playwright's included, took JSON
 * text, and had no waitForToolsUntil for an agent to wait on.) */
async function run(page: Page, name: string, input: Record<string, unknown>) {
  type Context = { getTools(): Promise<{ name: string }[]>; executeTool(tool: unknown, input: unknown): Promise<string> };
  // (expect.poll, not waitForFunction, which takes an async predicate's promise as already true.)
  await expect.poll(() => page.evaluate(async (name) => (await (document as unknown as { modelContext: Context }).modelContext.getTools()).some((t) => t.name === name), name)).toBe(true);
  return page.evaluate(async ([name, input]) => {
    const context = (document as unknown as { modelContext: Context }).modelContext;
    const tool = (await context.getTools()).find((t) => t.name === name);
    let result: string;
    try {
      result = await context.executeTool(tool, input);
    } catch {
      result = await context.executeTool(tool, JSON.stringify(input));
    }
    return JSON.parse(result);
  }, [name, input] as const);
}

test("the page offers every agent tool, read-only where it changes nothing", async ({ page }) => {
  await page.goto("/qwen3-8b/L8/n344");
  await expect.poll(() => page.evaluate(async () => (await (document as unknown as { modelContext: { getTools(): Promise<unknown[]> } }).modelContext.getTools()).length)).toBe(AGENT_TOOLS.length);
  const tools = await page.evaluate(async () => (await (document as unknown as { modelContext: { getTools(): Promise<{ name: string; annotations: { readOnlyHint: boolean } }[]> } }).modelContext.getTools()).map((t) => [t.name, t.annotations.readOnlyHint]));
  expect(Object.fromEntries(tools)).toEqual(Object.fromEntries(AGENT_TOOLS.map((tool) => [tool.name, tool.readOnly])));
});

test("an agent reads a unit and moves the explorer", async ({ page }) => {
  await page.goto("/qwen3-8b/L8/n344");
  expect(await run(page, "get_current_view", {})).toMatchObject({ page: "explore", model: "qwen3-8b", kind: "mlp_neuron", layer: 8, index: 344, id: "L8n344", address: "https://neuron-lens.com/qwen3-8b/L8/n344" });
  const unit = await run(page, "get_unit", { model: "qwen3-8b", layer: 8, index: 344 });
  expect(unit).toMatchObject({ id: "L8n344", kind: "mlp_neuron", address: "https://neuron-lens.com/qwen3-8b/L8/n344", labelledBy: "Claude Haiku 5.5" });
  expect(unit.sides[0].firesOn).toBeTruthy();
  expect(await run(page, "get_unit", { model: "qwen3-8b", layer: 99, index: 1 })).toEqual({ error: "Qwen3-8B has layers 0 to 35." });
  // A kind the tools don't take (as they were first named, say) is refused, naming the kinds they do.
  expect(await run(page, "get_unit", { model: "qwen3-8b", layer: 8, kind: "neuron", index: 344 })).toEqual({ error: 'No kind "neuron": kind is one of "mlp_neuron", "head", "ov_neuron", "k_neuron", "q_neuron", "qk_neuron", "expert".' });
  // An id as it was first written finds the unit under its name now.
  expect((await run(page, "search_units", { model: "qwen3-8b", query: "L8n344" })).results[0]).toMatchObject({ id: "L8n344", kind: "mlp_neuron", address: "https://neuron-lens.com/qwen3-8b/L8/n344" });
  expect((await run(page, "search_units", { model: "qwen3-8b", query: "L8mlp344" })).results[0]).toMatchObject({ id: "L8n344", kind: "mlp_neuron", address: "https://neuron-lens.com/qwen3-8b/L8/n344" });
  // A head's id and address name it by its layer's kind (a softmax layer's Q head here), and its id as first written
  // (h<k>) finds it under its name now.
  expect((await run(page, "search_units", { model: "qwen3-8b", query: "L20h17" })).results[0]).toMatchObject({ id: "L20Q17", kind: "head", address: "https://neuron-lens.com/qwen3-8b/L20/Q17" });
  expect(await run(page, "open_in_explorer", { model: "qwen3-8b", layer: 20, kind: "head", index: 17 })).toEqual({ opened: "https://neuron-lens.com/qwen3-8b/L20/Q17" });
  await expect(page).toHaveURL(/\/qwen3-8b\/L20\/Q17$/);
  const models = (await run(page, "list_models", {})).models;
  expect(models.map((m: { id: string }) => m.id)).toContain("gemma-4-12b");
  expect(models.find((m: { id: string }) => m.id === "qwen3-8b")).toMatchObject({ mlpNeuronsPerLayer: 12288, mlpNeurons: 36 * 12288 });
});

test("an agent is told which neurons are synthetic, and what a K neuron matches", async ({ page }) => {
  await page.goto("/olmicro-810m-base/L4/k300");
  expect(await run(page, "get_current_view", {})).toMatchObject({ kind: "k_neuron", layer: 4, index: 300, id: "L4k300" });
  expect(await run(page, "get_unit", { model: "olmicro-810m-base", layer: 4, kind: "k_neuron", index: 300 })).toMatchObject({ id: "L4k300", synthetic: true });
  expect(await run(page, "get_unit", { model: "olmicro-810m-base", layer: 4, kind: "ov_neuron", index: 300 })).not.toHaveProperty("synthetic");
});

// (Without WebMCP the tools' code isn't loaded at all: site.spec.ts.)
