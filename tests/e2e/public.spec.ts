import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { expectNoHorizontalScroll, watchErrors } from "./helpers";

const PAGES = [
  ["/", /Step Up/],
  ["/grafik", "График"],
  ["/sabitiya", /Събития/],
  ["/tseni", /Цени/],
  ["/galeriya", /Галерия/],
  ["/kontakti", /Контакти/],
  ["/vhod", "Вход"],
  ["/registratsiya", /Регистрация/],
  ["/poveritelnost", /поверителност/i],
  ["/obshti-usloviya", /условия/i],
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

test("security headers on HTML", async ({ request }) => {
  const res = await request.get("/");
  const h = res.headers();
  expect(h["content-security-policy"]).toContain("nonce-");
  expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(h["x-content-type-options"]).toBe("nosniff");
  expect(h["x-robots-tag"]).toBe("noai, noimageai");
  expect(h["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/);
  expect(h["x-powered-by"]).toBeUndefined();
});

test.describe("AI bots", () => {
  const BOTS = ["Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; GPTBot/1.2; +https://openai.com/gptbot", "ClaudeBot/1.0", "Mozilla/5.0 (compatible; PerplexityBot/1.0)", "ChatGPT-User/1.0", "CCBot/2.0"];
  const PEOPLE = [
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
    "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    "facebookexternalhit/1.1",
  ];
  for (const ua of BOTS) {
    test(`blocks ${ua.match(/(GPTBot|ClaudeBot|PerplexityBot|ChatGPT-User|CCBot)/)?.[1]}`, async ({ playwright }) => {
      const ctx = await playwright.request.newContext({ extraHTTPHeaders: { "User-Agent": ua } });
      const res = await ctx.get("/grafik");
      expect(res.status()).toBe(403);
      expect(res.headers()["cache-control"]).toBe("no-store");
      // robots.txt stays readable so the bot can see it is excluded.
      expect((await ctx.get("/robots.txt")).status()).toBe(200);
      await ctx.dispose();
    });
  }
  for (const ua of PEOPLE) {
    test(`allows ${ua.slice(0, 40)}`, async ({ playwright }) => {
      const ctx = await playwright.request.newContext({ extraHTTPHeaders: { "User-Agent": ua } });
      expect((await ctx.get("/grafik")).status()).toBe(200);
      await ctx.dispose();
    });
  }
  test("robots.txt lists AI crawlers and keeps search engines", async ({ request }) => {
    const txt = await (await request.get("/robots.txt")).text();
    expect(txt).toMatch(/User-Agent: GPTBot\s+Disallow: \//);
    expect(txt).toMatch(/User-Agent: Google-Extended/);
    expect(txt).toMatch(/User-Agent: \*\s+Allow: \//);
    expect(txt).toContain("Sitemap:");
  });
});

test("contact form: validation and a successful message", async ({ page }) => {
  await page.goto("/kontakti");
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

test("health check", async ({ request }) => {
  const res = await request.get("/api/health");
  expect(res.status()).toBe(200);
  expect(await res.json()).toEqual({ status: "ok" });
});

test("cron endpoints need the secret", async ({ request }) => {
  expect((await request.post("/api/cron/frequent")).status()).toBe(401);
  expect((await request.post("/api/cron/frequent", { headers: { Authorization: "Bearer wrong-secret-wrong-secret-123" } })).status()).toBe(401);
  expect((await request.post("/api/cron/nope")).status()).toBe(404);
});
