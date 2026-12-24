// Daughter's page (src/daughter), without its graphics: they are slow where there is no graphics card, and all that can be
// read or pressed is there without them.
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
