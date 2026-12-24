// Daughter's page (src/daughter), without its graphics: they are slow where there is no graphics card, and all that can be
// read or pressed is there without them.
import { readdirSync, readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

test.use({ launchOptions: { args: ["--disable-3d-apis"] } });

/** The page takes no key and no press until it has come in. */
const arrived = (page: Page) => expect(page.locator(".daughter.resting")).toBeVisible({ timeout: 15_000 });

test("an address of Daughter's opens its unit, under its own name and icon", async ({ page }) => {
  await page.goto("/daughter/L1/ov56");
  await arrived(page);
  await expect(page.locator(".unit h2")).toContainText("L1ov56");
  await expect(page).toHaveTitle(/^L1ov56, .* · Daughter · Neuron Lens$/);
  await expect(page.locator('link[rel="icon"]')).toHaveCount(1);
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute("href", /^data:image\/png/);
});

test("eight clicks on the site's name open Daughter's page, and its own leads back", async ({ page }) => {
  await page.goto("/");
  const name = page.locator(".site").getByRole("link", { name: "Neuron Lens", exact: true });
  for (let i = 0; i < 8; i += 1) await name.click();
  await expect(page).toHaveURL(/\/daughter$/);
  await arrived(page);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Daughter");
  await page.locator(".daughter").getByRole("link", { name: "Neuron Lens", exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator(".daughter")).toHaveCount(0);
  await expect(page.locator('link[rel="icon"]')).toHaveCount(2);
  // (Nothing is left behind that would hold the page, or its pointer.)
  await expect(page.locator("html")).not.toHaveAttribute("data-held");
  await expect(page.locator("html")).not.toHaveAttribute("data-cursor");
});

test("Daughter's search finds words, characters and IDs in every kind of neuron", async ({ page }) => {
  await page.goto("/daughter");
  await arrived(page);
  const field = page.getByRole("combobox", { name: "Find a neuron" }), found = page.getByRole("listbox", { name: "Found" }).getByRole("option");
  await field.fill("moon");
  await expect(found.first()).toContainText("月");
  await expect(page.getByRole("group", { name: "Show", exact: true }).getByRole("button", { name: /^Tokens / })).toBeVisible();
  // Its simplified form finds a character that the model knows by the other.
  await field.fill("梦");
  await expect(found.first()).toContainText("夢");
  await field.fill("mothre");
  await expect(page.getByRole("button", { name: "mother", exact: true })).toBeVisible();
  // An ID of another kind is on another tree.
  await field.fill("L1ov56");
  await expect(found).toHaveCount(1);
  await field.press("Enter");
  await expect(page).toHaveURL(/\/daughter\/L1\/ov56$/);
  await expect(page.locator(".unit h2")).toContainText("L1ov56");
});

test("j and k step through Daughter's neurons", async ({ page }) => {
  await page.goto("/daughter/L1/n82");
  await arrived(page);
  await page.keyboard.press("j");
  await expect(page).toHaveURL(/\/daughter\/L1\/n83$/);
  await expect(page.locator(".unit h2")).toContainText("L1n83");
  await page.keyboard.press("k");
  await expect(page).toHaveURL(/\/daughter\/L1\/n82$/);
  await expect(page.locator(".unit h2")).toContainText("L1n82");
});

test("a circuit of Daughter's leads to the neurons in it", async ({ page }) => {
  await page.goto("/daughter/L1/n82");
  await arrived(page);
  const row = page.getByRole("complementary", { name: "Circuit" }).locator(".row").first(), id = (await row.locator(".id").innerText()).trim();
  await row.click();
  await expect(page.locator(".unit h2")).toContainText(id);
});

test("the Song face it sends has every Chinese character of the page", async ({ page }) => {
  // (search.ts lists the simplified forms that someone may type. None is shown.)
  const dir = new URL("../src/daughter/", import.meta.url), files = readdirSync(dir).filter((name) => /\.(json|svelte|ts|css)$/.test(name) && name !== "search.ts");
  const text = files.map((name) => { const own = readFileSync(new URL(name, dir), "utf8"); return name.endsWith(".json") ? JSON.stringify(JSON.parse(own)) : own; }).join("");
  const characters = [...new Set(text.match(/[\u3001-\u303f\u3400-\u9fff\uff01-\uffe6]/g))];
  expect(characters.length).toBeGreaterThan(300);
  await page.goto("/");
  const lacking = await page.evaluate(async (list) => {
    document.fonts.add(await new FontFace("Sent", "url(/src/daughter/song.woff2)").load());
    const canvas = Object.assign(document.createElement("canvas"), { width: 40, height: 48 }), ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    const drawn = (faces: string, letter: string) => {
      ctx.clearRect(0, 0, 40, 48);
      ctx.font = `32px ${faces}`;
      ctx.fillText(letter, 4, 36);
      return ctx.getImageData(0, 0, 40, 48).data.join();
    };
    // (One it lacks is drawn by the device, as it would be without it.)
    return list.filter((letter) => drawn("Sent, monospace", letter) === drawn("monospace", letter)).join("");
  }, characters);
  expect(lacking).toBe("");
});

test.describe("on a small phone", () => {
  test.use({ viewport: { width: 320, height: 480 }, isMobile: true, hasTouch: true });

  test("one tap opens the search, and nothing lies over it", async ({ page }) => {
    await page.goto("/daughter");
    await arrived(page);
    const field = page.getByRole("combobox", { name: "Find a neuron" });
    // (The card of the chosen neuron floats at the foot of the screen, and the search is as far down as that here: a tap
    // on what is covered fails.)
    await field.tap();
    await expect(field).toBeFocused();
    await expect(field).toHaveAttribute("aria-expanded", "true");
    await field.fill("moon");
    await page.getByRole("listbox", { name: "Found" }).getByRole("option").first().tap();
    await expect(field).toHaveAttribute("aria-expanded", "false");
    await expect(page).toHaveURL(/\/daughter\/L\d\//);
  });

  test("eight taps on the site's name open Daughter's page, however quick", async ({ page }) => {
    await page.goto("/");
    const name = page.locator(".site").getByRole("link", { name: "Neuron Lens", exact: true });
    // (Of quick taps an iPhone makes fewer clicks: here, none at all.)
    await name.evaluate((link) => { for (let i = 0; i < 8; i += 1) link.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerType: "touch", clientX: 60, clientY: 30 })); });
    await arrived(page);
    await page.goBack();
    await expect(page.locator(".daughter")).toHaveCount(0);
    await page.waitForTimeout(1500);
    for (let i = 0; i < 8; i += 1) await name.tap();
    await arrived(page);
  });

  for (const path of ["/daughter", "/daughter/L1/ov144", "/daughter/tokens/15"])
    test(`${path} is no wider than the screen`, async ({ page }) => {
      await page.goto(path);
      await arrived(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    });

  test("a circuit in full screen fits it, with its way out in the corner", async ({ page }) => {
    await page.goto("/daughter/L1/n82");
    await arrived(page);
    await page.getByRole("button", { name: "Full screen, with every title" }).tap();
    const circuit = page.getByRole("dialog", { name: /^Circuit of/ }), out = circuit.getByRole("button", { name: "Close" });
    await expect(out).toBeInViewport({ ratio: 1 });
    expect((await out.boundingBox())!.y).toBeLessThan(40);
    for (const box of await circuit.locator(".node button").evaluateAll((all) => all.map((one) => { const { left, right } = one.getBoundingClientRect(); return [left, right]; })))
      expect(box[0] >= -1 && box[1] <= 321, `a flower from ${box[0]} to ${box[1]}`).toBe(true);
    await out.tap();
    await expect(circuit).toHaveCount(0);
  });
});
