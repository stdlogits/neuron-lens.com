import { expect, test, type Page } from "@playwright/test";
import type { CatalogIndex } from "../src/lib/data";
import { MODELS } from "../src/lib/models";
import { HOME_TITLE } from "../src/lib/site";
import { fixture, serveCatalog, silentClip } from "./fixtures/catalog.mjs";

// The explorer on the mock catalog (e2e/fixtures). These tests hold the address and the state behind
// it to account, and touch the markup only through roles and names; the atlas, search, connections,
// baskets, sound tiles and the Distinctive and English switches are tested at the bottom.

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await serveCatalog(page);
});

const settle = (page: Page) => page.waitForLoadState("networkidle");
const path = (page: Page) => { const url = new URL(page.url()); return url.pathname + url.search; };
/** A layer's MLP neurons as the mock keeps them (every other is a blank, scored nothing), clearest first: the order j
 * and k step through. */
const ranked = async (model: string, layer: number) =>
  Object.entries((await fixture<{ rows: Record<string, [string, string, number]> }>(`${model}/mlp/L${String(layer).padStart(2, "0")}/rows.json`)).rows)
    .map(([unit, row]) => [Number(unit), row[2]]).sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(([unit]) => unit);

test("the explorer opens on all of Qwen3.5-9B's neurons", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Explorer" })).toBeVisible();
  await expect(page.getByRole("group", { name: "Model family" }).getByRole("button", { name: "Qwen3.5", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("group", { name: "Size" }).getByRole("button", { name: "9B" })).toHaveAttribute("aria-pressed", "true");
  // 32 layers of 12,288 neurons, under the MLP tab's All.
  await expect(page.getByRole("group", { name: "Units" }).getByRole("button", { name: "MLP" })).toHaveAttribute("aria-pressed", "true");
  const all = page.getByRole("group", { name: "Which units" }).getByRole("button", { name: /^All/ });
  await expect(all).toHaveAttribute("aria-pressed", "true");
  await expect(all).toContainText("393,216");
  await expect(page).toHaveTitle(HOME_TITLE);
  expect(path(page)).toBe("/");
});

test("switching model changes the address, the figures and the title", async ({ page }) => {
  await page.goto("/");
  const families = page.getByRole("group", { name: "Model family" });
  // A family opens on its post-trained model (which the mock doesn't hold: its shape and title still show).
  await families.getByRole("button", { name: "Gemma 4" }).click();
  await expect(page).toHaveURL(/\/gemma-4-12b-it$/);
  await expect(page.getByRole("group", { name: "Size" }).getByRole("button", { name: "12B" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("main")).toContainText("737,280");
  await expect(page).toHaveTitle("Gemma 4 12B IT neurons and attention heads · Neuron Lens");

  // Olmicro, base models only, opens on its largest.
  await families.getByRole("button", { name: "Olmicro" }).click();
  await expect(page).toHaveURL(/\/olmicro-2\.7b-base$/);

  // Olmo Hybrid opens on Instruct DPO, the stage labelled from its own cards.
  await families.getByRole("button", { name: "Olmo Hybrid" }).click();
  await expect(page).toHaveURL(/\/olmo-hybrid-instruct-dpo-7b$/);

  // Qwen3 opens on its 8B, Qwen3.5 on the default, whose address is /.
  await families.getByRole("button", { name: "Qwen3", exact: true }).click();
  await expect(page).toHaveURL(/\/qwen3-8b$/);
  await families.getByRole("button", { name: "Qwen3.5", exact: true }).click();
  await expect(page).toHaveURL(/127\.0\.0\.1:\d+\/$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/qwen3-8b$/);
});

test("switching model keeps the place, clipped to the new model's shape", async ({ page }) => {
  // Gemma 4 12B: 48 layers of 15,360 neurons and 16 heads; Qwen3-8B: 36 of 12,288 and 32.
  await page.goto("/gemma-4-12b/L40/n15000");
  await page.getByRole("group", { name: "Model family" }).getByRole("button", { name: "Qwen3", exact: true }).click();
  await expect(page).toHaveURL(/\/qwen3-8b\/L35\/n12287$/);

  await page.goto("/qwen3-8b/L8/Q31");
  await page.getByRole("group", { name: "Model family" }).getByRole("button", { name: "Gemma 4" }).click();
  await expect(page).toHaveURL(/\/gemma-4-12b-it\/L8\/Q15$/);

  await page.goto("/gemma-4-12b/L33");
  await page.getByRole("group", { name: "Model family" }).getByRole("button", { name: "Qwen3", exact: true }).click();
  await expect(page).toHaveURL(/\/qwen3-8b\/L33$/);
});

test("switching model carries a head, and an attention neuron's own head, across families", async ({ page }) => {
  const family = (name: string) => page.getByRole("group", { name: "Model family" }).getByRole("button", { name, exact: true }).click();
  // A head keeps its number, whichever kind of head it is there.
  await page.goto("/qwen3-8b/L20/Q17");
  await family("Qwen3.5");
  await expect.poll(() => path(page)).toBe("/qwen3.5-9b/L20/V17");

  // Every model has OV neurons. A softmax layer has K and Q neurons where a Gated DeltaNet's has QK ones, so one gives
  // way to the other, at the layer's first.
  await page.goto("/qwen3.5-9b/L18/ov300");
  await family("Qwen3");
  await expect.poll(() => path(page)).toBe("/qwen3-8b/L18/ov300");
  await page.goto("/qwen3.5-9b/L18/qk300");
  await family("Qwen3");
  await expect.poll(() => path(page)).toBe("/qwen3-8b/L18/q");
});

test("a tab opens where it was left, while the layer is the one it was left at", async ({ page }) => {
  const tab = (name: string) => page.getByRole("group", { name: "Units" }).getByRole("button", { name, exact: true }).click();
  await page.goto("/qwen3-8b/L20/Q17");
  await tab("MLP");
  await expect.poll(() => path(page)).toBe("/qwen3-8b/L20");
  await tab("Attention");
  await expect.poll(() => path(page)).toBe("/qwen3-8b/L20/Q17");

  // Another layer since: the tab opens at its All there.
  await tab("MLP");
  await page.goto("/qwen3-8b/L8/n344");
  await tab("Attention");
  await expect.poll(() => path(page)).toBe("/qwen3-8b/L8/ov");
});

test("switching model never reads the last model's units as the new model's", async ({ page }) => {
  // The rail holds the last unit's graph a moment while the next one's is walked. Its units are numbered by the last
  // model's shape and mean nothing in another's: read with Qwen3-8B's (36 layers of 12,288 neurons), Gemma 4 12B's
  // (48 of 15,360) fall on layers it hasn't, and their titles would be asked of files it hasn't (as a Qwen3.5-9B head's,
  // asked of the 0.8B's heads file, was a record past its end: a 416 from R2, and from the mock).
  const refused: string[] = [];
  page.on("response", (response) => { if (response.url().endsWith("links.bin") && response.status() >= 400) refused.push(`${response.status()} ${response.url()}`); });
  await page.goto("/gemma-4-12b/L33/n12225");
  const rail = page.getByRole("complementary", { name: "Connections" });
  await expect(rail.getByRole("link", { name: /^L\d+/ }).first()).toBeVisible();
  await settle(page);
  // Every unit the rail names from here on, as the page draws it.
  await rail.evaluate((aside) => {
    const named = ((window as unknown as { named: string[] }).named = [] as string[]);
    const look = () => { for (const link of aside.querySelectorAll("a")) { const id = /^L\d+[a-zA-Z]+\d+/.exec(link.textContent?.trim() ?? ""); if (id) named.push(id[0]); } };
    new MutationObserver(look).observe(aside, { subtree: true, childList: true, characterData: true });
  });
  await page.getByRole("group", { name: "Model family" }).getByRole("button", { name: "Qwen3", exact: true }).click();
  await expect(page).toHaveURL(/\/qwen3-8b\/L33\/n12225$/);
  await settle(page);
  const named: string[] = await page.evaluate(() => (window as unknown as { named: string[] }).named);
  expect(named.filter((id) => Number(/^L(\d+)/.exec(id)![1]) >= 36)).toEqual([]);
  expect(refused).toEqual([]);
});

test("a base model reads with its post-trained model's labels and easiest", async ({ page }) => {
  // Qwen3-8B-Base's owl neuron: the base's own evidence, under the label Haiku wrote for Qwen3-8B's, which says so.
  await page.goto("/qwen3-8b-base/L8/n344");
  await expect(unitHeading(page, "L8n344")).toBeVisible();
  await expect(page.getByText("Labels by Claude Haiku 5.5, written for Qwen3-8B")).toBeVisible();
  await expect(page.locator("#unit")).toContainText("nocturnal night imagery");
  const scope = page.getByRole("group", { name: "Which units" });
  await expect(scope.getByRole("button", { name: /^All/ })).toHaveAttribute("aria-pressed", "true");
  await settle(page);
  expect(path(page)).toBe("/qwen3-8b-base/L8/n344");
});

test("a deep link loads that neuron", async ({ page }) => {
  const record = page.waitForRequest((request) => request.url().endsWith("/data/qwen3-8b/mlp/L08/links.bin"));
  await page.goto("/qwen3-8b/L8/n344");
  await record;
  await expect(page).toHaveTitle(/^L8n344 · .+ · Qwen3-8B · Neuron Lens$/);
  await settle(page);
  expect(path(page)).toBe("/qwen3-8b/L8/n344");
});

test("a unit's connections open full screen at ?graph and close back to its page", async ({ page }) => {
  await page.goto("/qwen3-8b/L8/n344");
  await page.getByRole("button", { name: "Full screen, with every title" }).click();
  await expect(page).toHaveURL(/\/qwen3-8b\/L8\/n344\?graph$/);
  const navigator = page.getByRole("dialog", { name: /^Connections of L8n344/ });
  await expect(navigator).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(navigator).toHaveCount(0);
  expect(path(page)).toBe("/qwen3-8b/L8/n344");

  // A deep link opens it directly, and the canonical address leaves it out.
  await page.goto("/qwen3-8b/L8/n344?graph");
  await expect(navigator).toBeVisible();
  await expect(page.locator("link[rel=canonical]")).toHaveAttribute("href", /\/qwen3-8b\/L8\/n344$/);

  // A layer's page shows a unit its address doesn't name: full screen names it.
  await page.goto("/qwen3-8b/L8");
  await page.getByRole("button", { name: "Full screen, with every title" }).click();
  await expect(page).toHaveURL(/\/qwen3-8b\/L8\/n\d+\?graph$/);
  await expect(page.getByRole("dialog", { name: /^Connections of L8n/ })).toBeVisible();
});

test("full screen, Find narrows the graph to what an ID names, and Escape clears it before closing", async ({ page }) => {
  await page.goto("/qwen3-8b/L8/n344?graph");
  const navigator = page.getByRole("dialog", { name: /^Connections of L8n344/ });
  await expect(navigator.locator(".node.focus")).toBeVisible();
  await page.keyboard.press("/");
  const field = navigator.getByRole("searchbox", { name: "Find in the graph" });
  await expect(field).toBeFocused();
  for (const typed of ["L8n344", "L8mlp344"]) {
    await field.fill(typed);
    await expect(navigator.locator(".count")).toHaveText("1 found");
    await expect(navigator.locator(".node.found")).toHaveCount(1);
    await field.fill("");
    await expect(navigator.locator(".node.found")).toHaveCount(0);
  }
  await field.fill("L8n344");
  await field.press("Escape");
  await expect(field).toHaveValue("");
  await field.press("Escape");
  await expect(field).toHaveCount(0);
  await expect(navigator).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(navigator).toHaveCount(0);
});

test("a deep link loads that head", async ({ page }) => {
  const layer = page.waitForRequest((request) => request.url().endsWith("/data/qwen3-8b/head/L20/links.bin"));
  await page.goto("/qwen3-8b/L20/Q17");
  await layer;
  await expect(page).toHaveTitle(/^L20Q17 · .+ · Qwen3-8B · Neuron Lens$/);
  await expect(page.getByRole("group", { name: "Units" }).getByRole("button", { name: "Attention" })).toHaveAttribute("aria-pressed", "true");
  expect(path(page)).toBe("/qwen3-8b/L20/Q17");
});

test("a neuron whose detail doesn't load says so, and loads when tried again", async ({ page }) => {
  const units = "**/data/qwen3-8b/mlp/L08/units-*.bin";
  await page.route(units, (route) => route.abort());
  await page.goto("/qwen3-8b/L8/n344");
  const again = page.getByRole("button", { name: "Try again" });
  await expect(again).toBeVisible();
  await page.unroute(units);
  await again.click();
  await expect(unitHeading(page, "L8n344")).toBeVisible();
  await expect(again).toHaveCount(0);
});

test("a neuron outside the layer's easiest opens at its own address", async ({ page }) => {
  const { easiest } = (await fixture<CatalogIndex>("gemma-4-12b/index.json")).sites.mlp!;
  const outside = (await ranked("gemma-4-12b", 14)).find((unit) => !easiest.some((row) => row.layer === 14 && row.unit === unit))!;
  const rows = page.waitForRequest((request) => request.url().endsWith("/data/gemma-4-12b/mlp/L14/rows.json"));
  await page.goto(`/gemma-4-12b/L14/n${outside}`);
  await rows;
  await expect(page).toHaveURL(new RegExp(`/gemma-4-12b/L14/n${outside}$`));
  await expect(page).toHaveTitle(new RegExp(`^L14n${outside}( · .+)? · Gemma 4 12B · Neuron Lens$`));
});

test.describe("drowse.ai's old links become paths", () => {
  for (const [from, to] of [
    ["/?model=gemma-4-12b&layer=14&neuron=8313", /\/gemma-4-12b\/L14\/n8313$/],
    ["/neuron-lens?layer=8&neuron=344", /\/qwen3-8b\/L8\/n344$/],
    ["/neurons?layer=20&head=17", /\/qwen3-8b\/L20\/Q17$/],
    ["/neuron-lens?model=gemma-4-12b&unit=heads", /\/gemma-4-12b\/heads$/],
    ["/neuron-lens?model=gemma-4-12b&layer=33&all=1", /\/gemma-4-12b\/L33$/],
    ["/neuron-lens", /127\.0\.0\.1:\d+\/$/],
  ] as const) {
    test(from, async ({ page }) => {
      await page.goto(from);
      await expect(page).toHaveURL(to);
      await expect(page.getByRole("group", { name: "Model family" })).toBeVisible();
    });
  }
});

// An MLP neuron was mlp for a few days before it was N. 3.x named the kinds n, a and q (and the levels /attn and /query), and 3.x and 4.0 a head h and an expert e; a shared
// link to one opens at its new address (a head's Q or V by its layer: qwen3.5-9b's L6 is a Gated DeltaNet's, L7 softmax
// attention's).
test.describe("earlier addresses become the new ones", () => {
  for (const [from, to] of [
    ["/qwen3-8b/L20/h17", /\/qwen3-8b\/L20\/Q17$/],
    ["/qwen3-8b/L20/h17?graph", /\/qwen3-8b\/L20\/Q17\?graph$/],
    ["/qwen3.5-9b/L6/h3", /\/qwen3\.5-9b\/L6\/V3$/],
    ["/qwen3.5-9b/L7/h3", /\/qwen3\.5-9b\/L7\/Q3$/],
    ["/qwen3-30b-a3b/L24/e17", /\/qwen3-30b-a3b\/L24\/N17$/],
    ["/qwen3-30b-a3b/L24/MLP17", /\/qwen3-30b-a3b\/L24\/N17$/],
    ["/qwen3-8b/L8/mlp344", /\/qwen3-8b\/L8\/n344$/],
    ["/gemma-4-12b/L14/mlp8313?graph", /\/gemma-4-12b\/L14\/n8313\?graph$/],
    ["/qwen3-30b-a3b/L24/mlp17?expert", /\/qwen3-30b-a3b\/L24\/n17\?expert$/],
    ["/qwen3.5-9b/attn", /\/qwen3\.5-9b\/ov$/],
    ["/qwen3.5-9b/L7/attn", /\/qwen3\.5-9b\/L7\/ov$/],
    ["/qwen3.5-9b/L7/a5", /\/qwen3\.5-9b\/L7\/ov5$/],
    ["/qwen3.5-9b/query", /\/qwen3\.5-9b\/qk$/],
    ["/qwen3.5-9b/L6/query", /\/qwen3\.5-9b\/L6\/qk$/],
    ["/qwen3.5-9b/L6/q100?head", /\/qwen3\.5-9b\/L6\/qk100\?head$/],
  ] as const) {
    test(from, async ({ page }) => {
      await page.goto(from);
      await expect(page).toHaveURL(to);
    });
  }
});

// The search, the graph's Find and the agent tools read an ID through parseRefs. (Read here from its module: the mock
// has no sparse model to search.)
test("an ID typed in an earlier form still names its unit", async ({ page }) => {
  await page.goto("/about");
  const read = (query: string, model: string) => page.evaluate(async ([query, model]) => {
    const load = (path: string) => import(/* @vite-ignore */ path);
    const [data, { MODELS }] = await Promise.all([load("/src/lib/units.ts"), load("/src/lib/models.ts")]);
    return data.parseRefs(query, MODELS[model]).map((ref: { site: string; layer: number; index: number }) => `${ref.site} ${ref.layer} ${ref.index}`);
  }, [query, model]);
  for (const typed of ["L8n344", "l8N344", "8n344", "L8 344", "L8 mlp344", "L8mlp344", "/qwen3-8b/L8/n344", "/qwen3-8b/L8/mlp344"]) expect(await read(typed, "qwen3-8b"), typed).toEqual(["mlp 8 344"]);
  // In a sparse layer n17 is an MLP neuron and N17 an expert (mlp17 and MLP17 before): typed, both are offered, the case typed first.
  expect(await read("L24n17", "qwen3-30b-a3b")).toEqual(["mlp 24 17", "expert 24 17"]);
  expect(await read("L24N17", "qwen3-30b-a3b")).toEqual(["expert 24 17", "mlp 24 17"]);
  expect(await read("/qwen3-30b-a3b/L24/N17", "qwen3-30b-a3b")).toEqual(["expert 24 17"]);
  expect(await read("L24 17", "qwen3-30b-a3b")).toEqual(["mlp 24 17"]);
  expect(await read("L24mlp17", "qwen3-30b-a3b")).toEqual(["mlp 24 17", "expert 24 17"]);
  expect(await read("L24MLP17", "qwen3-30b-a3b")).toEqual(["expert 24 17", "mlp 24 17"]);
});

// A block's letters are in capitals, so case tells a QK head from a QK neuron: a QK head's address (which opens its QK
// neurons in it) keeps its own, and a head's letter must be its layer's.
test.describe("blocks are written in capitals", () => {
  for (const [path, to] of [
    ["/qwen3.5-9b/L6/QK3", /\/qwen3\.5-9b\/L6\/QK3$/],
    ["/qwen3.5-9b/L6/V3", /\/qwen3\.5-9b\/L6\/V3$/],
    ["/qwen3-30b-a3b/L24/N17", /\/qwen3-30b-a3b\/L24\/N17$/],
    ["/qwen3-30b-a3b/L24/n17", /\/qwen3-30b-a3b\/L24\/n17$/],
  ] as const) {
    test(path, async ({ page }) => {
      await page.goto(path);
      await expect(page).toHaveURL(to);
      await expect(page.getByText("Nothing fires here")).toHaveCount(0);
    });
  }
  for (const path of ["/qwen3.5-9b/L6/Q3", "/qwen3.5-9b/L7/V3", "/qwen3.5-9b/L7/QK3", "/qwen3.5-9b/L6/QK16", "/qwen3-8b/L20/N17", "/qwen3-8b/L20/V17"]) {
    test(`${path} is missing`, async ({ page }) => {
      await page.goto(path);
      await expect(page.locator("main h1")).toHaveText("Nothing fires here");
    });
  }
});

test("j and k step through the layer's neurons, most legible first, wrapping", async ({ page }) => {
  const order = await ranked("qwen3-8b", 8);
  await page.goto(`/qwen3-8b/L8/n${order[0]}`);
  await settle(page);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("j");
  await expect(page).toHaveURL(new RegExp(`/qwen3-8b/L8/n${order[1]}$`));
  await page.keyboard.press("k");
  await expect(page).toHaveURL(new RegExp(`/qwen3-8b/L8/n${order[0]}$`));
  await page.keyboard.press("k");
  // The last of 12,288: one the mock left blank.
  await expect(page).toHaveURL(/\/qwen3-8b\/L8\/n12287$/);
});

test("a Gemma neuron shows its images from the media pack", async ({ page }) => {
  await page.goto("/gemma-4-12b/L33/n12225");
  await expect.poll(
    () => page.locator('img[src^="blob:"]').evaluateAll((images) => images.filter((img) => (img as HTMLImageElement).naturalWidth > 0).length),
    { timeout: 15_000 },
  ).toBeGreaterThan(0);
});

// ---------- the atlas, the search, the connections, the baskets, the sound tiles and the switches

const atlas = (page: Page) => page.getByRole("slider", { name: "Layer" });
const place = (page: Page, at: number, of: number) => page.getByText(`${at} of ${of}`, { exact: true });
const unitHeading = (page: Page, id: string) => page.getByRole("heading", { level: 2, name: id });

test("clicking a layer in the atlas opens that layer", async ({ page }) => {
  const { layers } = MODELS["gemma-4-12b"];
  await page.goto("/gemma-4-12b/L23");
  await expect(atlas(page)).toHaveAttribute("aria-valuenow", "23");
  await expect(atlas(page)).toHaveAttribute("aria-valuemax", String(layers - 1));
  await expect(unitHeading(page, `L23n${(await ranked("gemma-4-12b", 23))[0]}`)).toBeVisible();

  // The foot of a column is the layer, not one of its units.
  await atlas(page).scrollIntoViewIfNeeded();
  const box = (await atlas(page).boundingBox())!;
  await page.mouse.click(box.x + (33.5 * box.width) / layers, box.y + box.height - 2);
  await expect(page).toHaveURL(/\/gemma-4-12b\/L33$/);
  await expect(atlas(page)).toHaveAttribute("aria-valuenow", "33");
  await expect(atlas(page)).toHaveAttribute("aria-valuetext", /^Layer 33, Motor layers/);
  await expect(unitHeading(page, `L33n${(await ranked("gemma-4-12b", 33))[0]}`)).toBeVisible();
  await expect(page).toHaveTitle("Gemma 4 12B layer 33 MLP neurons · Neuron Lens");

  // Each choice is a history entry.
  await page.goBack();
  await expect(page).toHaveURL(/\/gemma-4-12b\/L23$/);
  await expect(atlas(page)).toHaveAttribute("aria-valuenow", "23");
});

test("search finds a word and opens one of its units", async ({ page }) => {
  await page.goto("/qwen3-8b");
  const search = page.getByRole("combobox", { name: "Search" });
  const matches = page.getByRole("listbox", { name: "Matches" });

  // "/" finds the field. "night" is in the labels of two of the easiest neurons: n11865's title, and the owl
  // neuron's other label (what it writes), so n11865 comes first.
  await page.keyboard.press("/");
  await expect(search).toBeFocused();
  await page.keyboard.type("night");
  await expect(search).toHaveAttribute("aria-expanded", "true");
  await expect(matches.getByRole("option")).toHaveCount(2);
  await expect(matches.getByRole("option", { name: /^L8n11865 plus side/ })).toHaveAttribute("aria-selected", "true");
  await expect(matches.getByRole("option", { name: /^L8n344 plus side/ })).toHaveAttribute("aria-selected", "false");
  await expect(page.getByText("2 matches.")).toBeAttached();

  // Choosing a match opens it and closes the results, keeping the query.
  await matches.getByRole("option", { name: /^L8n344/ }).click();
  await expect(page).toHaveURL(/\/qwen3-8b\/L8\/n344$/);
  await expect(unitHeading(page, "L8n344")).toBeVisible();
  await expect(search).toHaveAttribute("aria-expanded", "false");
  await expect(matches).toHaveCount(0);
  await expect(search).toHaveValue("night");

  // Clearing it empties the field.
  await page.getByRole("button", { name: "Clear the search" }).click();
  await expect(search).toHaveValue("");

  // A word nothing has says so; a word that names a head opens it, in its own layer.
  await search.fill("zzyzx");
  await expect(page.getByText("No match. Try another word")).toBeVisible();
  await search.fill("she");
  await matches.getByRole("option", { name: /^L20Q17/ }).click();
  await expect(page).toHaveURL(/\/qwen3-8b\/L20\/Q17$/);
  await expect(page.getByRole("group", { name: "Units" }).getByRole("button", { name: "Attention" })).toHaveAttribute("aria-pressed", "true");
  await expect(atlas(page)).toHaveAttribute("aria-valuenow", "20");
});

test("search reads an ID in any case, and both readings where only case tells them apart", async ({ page }) => {
  const search = page.getByRole("combobox", { name: "Search" });
  const matches = page.getByRole("listbox", { name: "Matches" });

  // A head's ID in another case, or as 4.0 wrote it, opens it at its own address.
  await page.goto("/qwen3-8b");
  await search.fill("l20 q17");
  await expect(matches.getByRole("option", { name: /^L20Q17/ })).toBeVisible();
  await search.fill("L20h17");
  await search.press("Enter");
  await expect(page).toHaveURL(/\/qwen3-8b\/L20\/Q17$/);

  // In a Gated DeltaNet layer qk3 is QK neuron 3 and QK head 3: both, the case typed first. (The mock has qwen3.5-9b's
  // L7, a softmax attention layer; L6 is a DeltaNet's.)
  await page.goto("/qwen3.5-9b/L7");
  await search.fill("L6 qk3");
  await expect(matches.getByRole("option")).toHaveCount(2);
  await expect(matches.getByRole("option").first()).toHaveAccessibleName(/^L6qk3/);
  await expect(matches.getByRole("option", { name: /^L6QK3 QK head/ })).toBeVisible();
  await search.fill("L6 QK3");
  await expect(matches.getByRole("option").first()).toHaveAccessibleName(/^L6QK3/);
  // Its head is a V head there, and the old QK neuron's q still reads as one.
  await search.fill("l6 v3");
  await expect(matches.getByRole("option", { name: /^L6V3/ })).toBeVisible();
  await search.fill("L6 q3");
  await expect(matches.getByRole("option", { name: /^L6qk3/ })).toBeVisible();
  await search.fill("L6 QK3");
  await search.press("Enter");
  await expect(page).toHaveURL(/\/qwen3\.5-9b\/L6\/QK3$/);
});

test("search forgives a typo, names a layer, and remembers what was chosen", async ({ page }) => {
  await page.goto("/qwen3-8b");
  const search = page.getByRole("combobox", { name: "Search" });
  const matches = page.getByRole("listbox", { name: "Matches" });

  // A letter swapped still finds both units "miami" finds (in n3908's and n6321's labels), as close matches, and offers the word.
  await search.fill("maimi");
  await expect(matches.getByRole("option")).toHaveCount(2);
  await expect(page.getByText(/Did you mean/)).toBeVisible();
  await page.getByRole("button", { name: /^miami$/i }).click();
  await expect(search).toHaveValue(/^miami$/i);

  // "L8" offers its layer, which opens it.
  await search.fill("L8");
  await matches.getByRole("option", { name: /^L8 Layer 8/ }).click();
  await expect(page).toHaveURL(/\/qwen3-8b\/L8$/);

  // What was searched for shows again on an empty field.
  await search.fill("");
  await search.focus();
  await expect(page.getByRole("listbox", { name: "Recent searches" }).getByRole("option", { name: /L8/ })).toBeVisible();
});

test("All lists every neuron of the layer, and its address is the layer's", async ({ page }) => {
  const everyone = await ranked("gemma-4-12b", 33);
  const { mlp } = MODELS["gemma-4-12b"];
  await page.goto("/gemma-4-12b/L33");
  const scope = page.getByRole("group", { name: "Which units" });
  await expect(scope.getByRole("button", { name: /^All/ })).toHaveAttribute("aria-pressed", "true");
  await expect(place(page, 1, mlp)).toBeAttached();
  await expect(unitHeading(page, `L33n${everyone[0]}`)).toBeVisible();

  // j steps to the next, with nothing added to the address.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("j");
  await expect(page).toHaveURL(new RegExp(`/gemma-4-12b/L33/n${everyone[1]}$`));
  await expect(unitHeading(page, `L33n${everyone[1]}`)).toBeVisible();
  await expect(place(page, 2, mlp)).toBeAttached();
});

test("the rail draws a unit's connections, in three views", async ({ page }) => {
  await page.goto("/qwen3-8b/L8/n344");
  const rail = page.getByRole("complementary", { name: "Connections" });
  const views = rail.getByRole("group", { name: "Which connections" });
  await expect(views.getByRole("button", { name: "In context" })).toHaveAttribute("aria-pressed", "true");
  await expect(rail.getByRole("link", { name: /^L8n344 [+−]/ })).toBeAttached();
  await expect(rail.getByRole("heading", { name: "Driven by" })).toBeVisible();
  await expect(rail.getByRole("heading", { name: "Drives" })).toBeVisible();

  await views.getByRole("button", { name: "In the weights" }).click();
  await expect(rail.getByRole("heading", { name: "Wired from" })).toBeVisible();
  await expect(rail.getByRole("heading", { name: "Wired to" })).toBeVisible();

  await views.getByRole("button", { name: "Fires with" }).click();
  await expect(rail.getByRole("heading", { name: "Fires with" })).toBeVisible();
  await expect(rail.getByRole("heading", { name: "Wired from" })).toHaveCount(0);

  // A row is a link to that unit.
  const row = rail.getByRole("heading", { name: "Fires with" }).locator("..").getByRole("link").first();
  const href = (await row.getAttribute("href"))!;
  await row.click();
  await expect(page).toHaveURL(new RegExp(`${href}$`));
});

test("a head's rail splits what drives it over its three inputs", async ({ page }) => {
  await page.goto("/qwen3-8b/L20/Q17");
  const rail = page.getByRole("complementary", { name: "Connections" });
  const views = rail.getByRole("group", { name: "Which connections" });
  const inputs = rail.getByRole("group", { name: "Which input" });
  await expect(views.getByRole("button", { name: "In context" })).toHaveAttribute("aria-pressed", "true");
  await expect(inputs.getByRole("button", { name: "Value" })).toHaveAttribute("aria-pressed", "true");
  const drivenBy = rail.getByRole("heading", { name: "Driven by" }).locator("..").getByRole("link");
  await expect(rail.getByRole("heading", { name: "Drives" })).toBeVisible();
  await expect(drivenBy.first()).toBeVisible();
  const value = await drivenBy.allTextContents();

  await inputs.getByRole("button", { name: "Query" }).click();
  await expect(inputs.getByRole("button", { name: "Query" })).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => drivenBy.allTextContents()).not.toEqual(value);

  await views.getByRole("button", { name: "Fires with" }).click();
  await expect(rail.getByRole("heading", { name: "Fires with" })).toBeVisible();
  await expect(rail.getByRole("heading", { name: "Driven by" })).toHaveCount(0);
  await expect(inputs).toHaveCount(0);
});

test("a head's weights are drawn for each of its inputs", async ({ page }) => {
  await page.goto("/olmicro-810m-base/L4/Q3");
  const rail = page.getByRole("complementary", { name: "Connections" });
  const inputs = rail.getByRole("group", { name: "Which input" });
  await rail.getByRole("group", { name: "Which connections" }).getByRole("button", { name: "In the weights" }).click();
  await expect(rail.getByRole("heading", { name: "Wired to" })).toBeVisible();
  const from = rail.getByRole("heading", { name: "Wired from" }).locator("..").getByRole("link");
  await expect(from.first()).toBeVisible();
  const value = await from.allTextContents();
  await inputs.getByRole("button", { name: "Key" }).click();
  await expect.poll(() => from.allTextContents()).not.toEqual(value);
});

test("the baskets sort a neuron's evidence and take you to each", async ({ page }) => {
  await page.goto("/qwen3-8b/L8/n344");
  const baskets = page.getByRole("navigation", { name: "Baskets" });
  await expect(baskets.getByRole("button").first()).toHaveText("Weights");
  await expect(baskets.getByRole("button", { name: "Weights" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#firings")).toContainText(/The model (distinctively )?says next/);
  await expect(page.locator("#stream")).not.toContainText(/The model (distinctively )?says next/);

  await baskets.getByRole("button", { name: "Stream" }).click();
  await expect(baskets.getByRole("button", { name: "Stream" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#stream")).toBeInViewport();
});

test("the baskets sort a head's evidence the same way", async ({ page }) => {
  await page.goto("/qwen3-8b/L20/Q17");
  const baskets = page.getByRole("navigation", { name: "Baskets" });
  await expect(baskets.getByRole("button")).toHaveText(["Weights", "Stream", "Firings"]);
  await expect(baskets.getByRole("button", { name: "Weights" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#firings")).toContainText("Looked at");
  await expect(page.locator("#firings")).toContainText("How often");
  await expect(page.locator("#weights")).toContainText("How it attends");
  await expect(page.locator("#weights")).not.toContainText("In real text");
  await expect(page.locator("#stream")).toContainText("Its attention layer writes");

  await baskets.getByRole("button", { name: "Firings" }).click();
  await expect(baskets.getByRole("button", { name: "Firings" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#firings")).toBeInViewport();
});

// The unit and its connections by the width there is (Explorer.svelte's panes): narrow, the unit first and its
// connections after it, a tap away from the basket bar; from 736 px of explorer, the connections on the left beside it.
for (const [width, beside] of [[390, false], [768, false], [1024, true], [1280, true]] as const) {
  test(`at ${width} px the unit and its connections stand ${beside ? "side by side" : "one above the other, the unit first"}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/qwen3-8b/L8/n344");
    const baskets = page.getByRole("navigation", { name: "Baskets" }).getByRole("button");
    await expect(baskets).toHaveText(beside ? ["Weights", "Stream", "Firings"] : ["Weights", "Stream", "Firings", "Connections"]);
    const unit = (await page.locator("#unit").boundingBox())!;
    const rail = (await page.getByRole("complementary", { name: "Connections" }).boundingBox())!;
    if (beside) {
      expect(rail.x + rail.width).toBeLessThan(unit.x);
      expect(Math.abs(rail.y - unit.y)).toBeLessThan(2);
    } else expect(rail.y).toBeGreaterThan(unit.y + unit.height - 1);
  });
}

test("on a phone the basket bar's last stop is the unit's connections", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/qwen3-8b/L8/n344");
  await page.getByRole("navigation", { name: "Baskets" }).getByRole("button", { name: "Connections" }).click();
  await expect(page.getByRole("complementary", { name: "Connections" })).toBeInViewport();
});

test("side by side, the unit and its connections scroll with the page", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 700 });
  await page.goto("/qwen3-8b/L8/n344");
  await settle(page);
  const overflow = await page.evaluate(() => ["connections", "unit"].map((id) => getComputedStyle(document.getElementById(id)!).overflowY));
  expect(overflow).toEqual(["visible", "visible"]);
  const before = await page.evaluate(() => scrollY);
  await page.mouse.move(700, 400);
  await page.mouse.wheel(0, 600);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(before);
  await page.getByRole("navigation", { name: "Baskets" }).getByRole("button", { name: "Firings" }).click();
  await expect(page.locator("#firings")).toBeInViewport();
});

test("j and k don't close the full-screen connections", async ({ page }) => {
  await page.goto("/qwen3-8b/L8/n344?graph");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("j");
  await expect(page).toHaveURL(/\/qwen3-8b\/L8\/n344\?graph$/);
  await expect(page.getByRole("dialog")).toBeVisible();
});

test("closing the full-screen connections goes back to where they were opened", async ({ page }) => {
  await page.goto("/qwen3-8b/L8/n344");
  await settle(page);
  const length = await page.evaluate(() => history.length);
  await page.getByRole("button", { name: /Full screen/ }).click();
  await expect(page).toHaveURL(/\?graph$/);
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/\/qwen3-8b\/L8\/n344$/);
  expect(await page.evaluate(() => history.length)).toBe(length + 1);
  await page.goForward();
  await expect(page).toHaveURL(/\?graph$/);
});

test("a pasted address of another model opens that model's unit", async ({ page }) => {
  await page.goto("/qwen3-8b/L8/n344");
  const field = page.getByRole("combobox", { name: "Search" });
  await field.fill("https://neuron-lens.com/gemma-4-12b/L14/n8313");
  await field.press("Enter");
  await expect(page).toHaveURL(/\/gemma-4-12b\/L14\/n8313/);
});

test("a bare number is a word, not an ID", async ({ page }) => {
  await page.goto("/qwen3-8b/L8/n344");
  const field = page.getByRole("combobox", { name: "Search" });
  await field.fill("3.14");
  await field.press("Enter");
  await settle(page);
  expect(path(page)).toBe("/qwen3-8b/L8/n344");
  await field.fill("L3 14");
  await field.press("Enter");
  await expect(page).toHaveURL(/\/qwen3-8b\/L3\/n14/);
});

test("Distinctive swaps each read for its version against the layer, and is remembered", async ({ page }) => {
  await page.goto("/qwen3-8b/L8/n344");
  const distinctive = page.getByRole("switch", { name: "Distinctive" });
  const weights = page.locator("#weights");
  await expect(distinctive).toHaveAttribute("aria-checked", "false");
  await expect(weights.getByText("Ideas that trigger it", { exact: true })).toBeAttached();

  await distinctive.click();
  await expect(distinctive).toHaveAttribute("aria-checked", "true");
  await expect(weights.getByText("Distinctive ideas that trigger it", { exact: true })).toBeAttached();
  await expect(weights.getByText("Ideas that trigger it", { exact: true })).toHaveCount(0);

  await page.reload();
  await expect(distinctive).toHaveAttribute("aria-checked", "true");
  await expect(weights.getByText("Distinctive ideas that trigger it", { exact: true })).toBeAttached();
});

test("a sound tile plays its clip, and only one plays at a time", async ({ page }) => {
  // The mock's sounds are synthetic: two silent MP3 frames, about 50 ms, over before anything could
  // see one playing. Serve three seconds of the same silence for every range of the pack instead
  // (each tile still keys its clip by its own offset, so each gets a clip of its own).
  const silence = silentClip(3);
  await page.route("**/data/gemma-4-12b/media/audio/*.bin", (route) => route.fulfill({
    status: 206,
    contentType: "application/octet-stream",
    headers: { "content-range": `bytes 0-${silence.length - 1}/${silence.length}`, "accept-ranges": "bytes" },
    body: silence,
  }));
  // The audio elements the page has started, to read what they are doing.
  await page.addInitScript(() => {
    const started: HTMLMediaElement[] = [];
    Object.assign(window, { started });
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) { started.push(this); return play.call(this); };
  });
  const clips = () => page.evaluate(() => (window as unknown as { started: HTMLMediaElement[] }).started.map((audio) => ({ playing: !audio.paused && !audio.ended, time: audio.currentTime })));

  await page.goto("/gemma-4-12b/L23/n9658");
  const tiles = page.getByRole("list", { name: "The sounds it fires on most" }).getByRole("button");
  await expect(tiles.nth(1)).toBeEnabled();
  const [one, two] = [tiles.nth(0), tiles.nth(1)];
  await expect(one).toHaveAttribute("aria-pressed", "false");
  // What each sound is called comes from the catalog; "Play" is the page's, and aria-pressed says whether it plays.
  const called = async (tile: typeof one) => (await tile.getAttribute("aria-label"))!.replace(/^Play /, "");
  const [oneName, twoName] = [await called(one), await called(two)];
  expect(await clips()).toEqual([]);

  // A tile plays its clip: pressed, its name unchanged, and its audio is running.
  await one.click();
  await expect(one).toHaveAttribute("aria-pressed", "true");
  await expect(one).toHaveAttribute("aria-label", `Play ${oneName}`);
  await expect.poll(async () => (await clips()).map((clip) => clip.playing)).toEqual([true]);
  await expect.poll(async () => (await clips())[0].time).toBeGreaterThan(0);

  // Starting another stops the first.
  await two.click();
  await expect(two).toHaveAttribute("aria-pressed", "true");
  await expect(two).toHaveAttribute("aria-label", `Play ${twoName}`);
  await expect(one).toHaveAttribute("aria-pressed", "false");
  await expect(one).toHaveAttribute("aria-label", `Play ${oneName}`);
  await expect(page.getByRole("list", { name: "The sounds it fires on most" }).getByRole("button", { pressed: true })).toHaveCount(1);
  await expect.poll(async () => (await clips()).map((clip) => clip.playing)).toEqual([false, true]);

  // Pressing the playing one stops it.
  await two.click();
  await expect(two).toHaveAttribute("aria-pressed", "false");
  await expect(two).toHaveAttribute("aria-label", `Play ${twoName}`);
  await expect.poll(async () => (await clips()).map((clip) => clip.playing)).toEqual([false, false]);
});

test("Translate to English swaps tokens, labels and examples", async ({ page }) => {
  // Qwen's n6321 fires on 罚款 (fines) on its + side, which isn't its clearer one, so it is chosen: the mock's
  // terms.json and its contexts carry Haiku's English.
  await page.goto("/qwen3-8b/L8/n6321");
  const english = page.getByRole("switch", { name: "English" });
  const side = page.getByRole("tab", { name: /^Positive side/ });
  await side.click();
  const token = page.getByRole("button", { name: /^罚款 \(two reads agree\) 8\.0$/ });
  const translated = page.getByRole("button", { name: /^fine \(two reads agree, translated from 罚款\) 8\.0$/ });
  const original = page.getByText("燒烤場）亂拋垃圾可被罰");
  const inEnglish = page.getByText("barbecue area) littering can be fined");
  const language = page.getByRole("button", { name: /^Chinese\b/ });

  // Off: the source language everywhere.
  await expect(english).toHaveAttribute("aria-checked", "false");
  await expect(token).toBeVisible();
  await expect(original).toBeVisible();
  await expect(side).toContainText("罚款");
  await expect(translated).toHaveCount(0);
  await expect(inEnglish).toHaveCount(0);
  await expect(language).toHaveCount(0);

  // On: the token, the label and the examples are in English.
  await english.click();
  await expect(english).toHaveAttribute("aria-checked", "true");
  await expect(translated).toBeVisible();
  await expect(token).toHaveCount(0);
  await expect(side).toHaveAccessibleName(/penalty \(translated from 处罚\)/);
  await expect(inEnglish).toBeVisible();
  // An example in English says what it was written in, and keeps the original in that button's name.
  await expect(language.first()).toBeVisible();
  await expect(language.first()).toHaveAccessibleName(/Original: .*燒烤場/);
  // The address is unchanged: the switch is the viewer's, not the page's.
  expect(path(page)).toBe("/qwen3-8b/L8/n6321");

  // The choice is remembered for the viewer.
  await page.reload();
  await side.click();
  await expect(english).toHaveAttribute("aria-checked", "true");
  await expect(translated).toBeVisible();
  await expect(inEnglish).toBeVisible();

  // Off again: back to the original.
  await english.click();
  await expect(english).toHaveAttribute("aria-checked", "false");
  await expect(token).toBeVisible();
  await expect(original).toBeVisible();
  await expect(translated).toHaveCount(0);
  await expect(language).toHaveCount(0);
});

// ---------- attention's neurons: K, Q, QK and OV, and the synthetic ones

/** How far a part's accent leans to yellow (OKLab's b), as the browser has it. */
const tint = (page: Page, of = ".explorer") => page.locator(of).evaluate((node) => {
  const probe = document.createElement("i");
  probe.style.color = `color-mix(in oklab, ${getComputedStyle(node).getPropertyValue("--tint")} 100%, transparent 0%)`;
  document.body.append(probe);
  const [, , , b] = /oklab\(([\d.-]+) ([\d.-]+) ([\d.-]+)/.exec(getComputedStyle(probe).color)!;
  probe.remove();
  return Number(b);
});

for (const [address, synthetic] of [
  ["/olmicro-810m-base/L4/k300", true],
  ["/olmicro-810m-base/L4/q12", true],
  ["/olmicro-810m-base/L3/qk1386", false],
  ["/olmicro-810m-base/L4/ov300", false],
  ["/qwen3-8b/L8/ov700", true],
  ["/qwen3-8b/L8/n344", false],
] as const) {
  test(`${address} is ${synthetic ? "synthetic, and yellow" : "the model's own, on the depth ramp"}`, async ({ page }) => {
    await page.goto(address);
    await expect(unitHeading(page, `L${address.split("/L")[1].replace("/", "")}`)).toBeVisible();
    await expect(page.locator("#unit .shown")).toBeVisible();
    await expect.poll(async () => (await page.locator("#unit").innerText()).includes("Synthetic")).toBe(synthetic);
    // Yellow leans to OKLab's +b, the depth ramp (violet to cyan) to its −b; the page, the unit and the rail agree.
    for (const part of [".explorer", "#unit .shown", "#connections"]) await expect.poll(async () => (await tint(page, part)) > 0).toBe(synthetic);
  });
}

test("the legend names attention's kinds, those the layer has not faint", async ({ page }) => {
  await page.goto("/olmicro-810m-base/L4/k300");
  const kinds = page.locator(".kinds");
  await expect(kinds).toHaveText(/K\s*Q\s*QK\s*OV/);
  await expect(kinds.getByRole("link")).toHaveText([/K/, /Q/, /OV/]);
  await kinds.getByRole("link", { name: /^Q/ }).click();
  await expect(page).toHaveURL(/\/olmicro-810m-base\/L4\/q$/);
  await page.goto("/olmicro-810m-base/L3/qk1386");
  await expect(kinds.getByRole("link")).toHaveText([/QK/, /OV/]);
});

test("a K neuron lists the Q neurons it matches, and each lists it back", async ({ page }) => {
  await page.goto("/olmicro-810m-base/L4/k300");
  const matches = page.locator("#weights").getByRole("link", { name: /^L4q\d+/ });
  await expect(page.locator("#weights")).toContainText("Q neurons it matches");
  await expect(matches.first()).toHaveAccessibleName(/^L4q661/);
  await matches.first().click();
  await expect(page).toHaveURL(/\/olmicro-810m-base\/L4\/q661$/);
  await expect(page.locator("#weights")).toContainText("K neurons it matches");
  await expect(page.locator("#weights").getByRole("link", { name: /^L4k300/ })).toBeVisible();
});

test("an OV neuron says which K and Q neurons it was read through", async ({ page }) => {
  await page.goto("/olmicro-810m-base/L4/ov300");
  const through = page.getByRole("complementary", { name: "Connections" }).getByRole("heading", { name: "Read through" }).locator("..");
  await expect(through.getByRole("link", { name: /^L4[kq]\d+/ }).first()).toBeVisible();
});

test("a base model's synthetic neurons are its own, not lent labels", async ({ page }) => {
  await page.goto("/qwen3-8b-base/L8/q40");
  await expect(unitHeading(page, "L8q40")).toBeVisible();
  await expect(page.locator("#unit")).toContainText("Looks for");
  await expect(page.getByText("written for Qwen3-8B")).toHaveCount(0);
});

test("the accent never mixes the two ramps on its way from one to the other", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/olmicro-810m-base/L4/ov300");
  await settle(page);
  // Every frame's colours, as a gated OV neuron (blue) gives way to a K neuron (yellow).
  await page.evaluate(() => {
    const seen = ((window as unknown as { seen: string[] }).seen = [] as string[]);
    const look = () => { for (const part of [".explorer", "#connections"]) seen.push(getComputedStyle(document.querySelector(part)!).getPropertyValue("--tint")); requestAnimationFrame(look); };
    look();
  });
  await page.locator(".kinds").getByRole("link", { name: /^K/ }).click();
  await expect.poll(async () => (await tint(page, "#connections")) > 0).toBe(true);
  const seen = await page.evaluate(() => (window as unknown as { seen: string[] }).seen);
  const mixed = seen.filter((colour) => {
    const lab = /oklab\([\d.]+ ([\d.e-]+) ([\d.e-]+)(?: \/ ([\d.e-]+))?/.exec(colour);
    return lab && Number(lab[3] ?? 1) > 0.05 && Math.hypot(Number(lab[1]), Number(lab[2])) < 0.1;
  });
  expect(mixed).toEqual([]);
});

test("the atlas arrives as one plot, and is left at rest", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".atlas .field canvas")).not.toHaveCount(0);
  await expect(page.locator(".atlas .bars")).toHaveCount(1);
  await expect(page.locator(".atlas .arrive")).toHaveCount(0);
});
