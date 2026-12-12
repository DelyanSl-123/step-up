import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { expectNoHorizontalScroll, watchErrors } from "./helpers";

const PAGES = [
  ["/", /Step Up/],
  ["/grafik/", "График"],
  ["/sabitiya/", /Събития/],
  ["/tseni/", /Цени/],
  ["/galeriya/", /Галерия/],
  ["/kontakti/", /Контакти/],
  ["/vhod/", "Вход"],
  ["/registratsiya/", /Регистрация/],
  ["/poveritelnost/", /поверителност/i],
  ["/obshti-usloviya/", /условия/i],
] as const;

for (const [path, heading] of PAGES) {
  test(`public page ${path}: loads, one h1, fits the screen, passes axe`, async ({ page }) => {
    const errors = watchErrors(page);
    const res = await page.goto(path);
    expect(res?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(heading);
    await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", /.{20,}/);
    await expectNoHorizontalScroll(page);
    const axe = await new AxeBuilder({ page: page as never }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(", ")}`)).toEqual([]);
    expect(errors).toEqual([]);
  });
}

test("robots.txt lists AI crawlers and keeps search engines; pages carry noai", async ({ request, page }) => {
  const txt = await (await request.get("/robots.txt")).text();
  expect(txt).toMatch(/User-Agent: GPTBot\s+Disallow: \//);
  expect(txt).toMatch(/User-Agent: Google-Extended/);
  expect(txt).toMatch(/User-Agent: \*\s+Allow: \//);
  expect(txt).not.toMatch(/User-Agent: Googlebot/);
  expect(txt).toContain("Sitemap:");
  await page.goto("/");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noai/);
});

test("schedule shows sessions from the database", async ({ page }) => {
  await page.goto("/grafik/");
  await expect(page.getByRole("button", { name: /Запиши|Влез/ }).or(page.getByRole("link", { name: /Запиши|Влез/ })).first()).toBeVisible();
});

test("contact form: validation and a successful message", async ({ page }) => {
  await page.goto("/kontakti/");
  await page.locator("#name").fill("Тест Контакт");
  await page.locator("#email").fill("contact-test@example.com");
  await page.locator("#message").fill("Кратко");
  await page.getByRole("button", { name: /Изпрати/ }).click();
  await expect(page.getByRole("alert").first()).toBeVisible();
  // React restores the kept values after the action; type after that.
  await expect(page.locator("#message")).toHaveValue("Кратко");
  await page.getByRole("checkbox").check();
  await page.locator("#message").fill("Здравейте, искам да попитам за детските класове през уикенда.");
  await page.getByRole("button", { name: /Изпрати/ }).click();
  await expect(page.getByRole("status").filter({ hasText: /Благодарим|получихме/i }).first()).toBeVisible();
});
