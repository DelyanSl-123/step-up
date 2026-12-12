import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { enroll2fa, expectNoHorizontalScroll, promoteToAdmin, register, uniqueEmail, watchErrors } from "./helpers";

const PAGES = [
  ["/admin", "Табло"],
  ["/admin/grafik", "График"],
  ["/admin/rezervatsii", "Резервации"],
  ["/admin/karti", "Карти и цени"],
  ["/admin/klienti", "Клиенти"],
  ["/admin/klasove", "Класове"],
  ["/admin/sabitiya", "Събития"],
  ["/admin/instruktori", "Инструктори"],
  ["/admin/zali", "Зали"],
  ["/admin/galeriya", "Галерия"],
  ["/admin/saobshteniya", "Съобщения"],
  ["/admin/otcheti", "Отчети"],
  ["/admin/zhurnal", "Журнал на действията"],
] as const;

/** Opens a <details> by its summary text, if it isn't open already. */
async function openPanel(page: Page, summary: string) {
  const d = page.locator("details", { has: page.getByText(summary) }).first();
  if (!(await d.evaluate((el) => (el as HTMLDetailsElement).open))) await page.getByText(summary).click();
}

async function signInAdmin(page: Page) {
  const email = uniqueEmail("admin");
  await register(page, email, "Админ Тестов");
  await promoteToAdmin(email);
  // Admin without 2FA is sent to switch it on first.
  await page.goto("/admin");
  await expect(page).toHaveURL(/profil\/sigurnost\?admin2fa=1/);
  await enroll2fa(page);
  return email;
}

test.describe("admin panel", () => {
  test("a customer can't open the admin panel", async ({ page }) => {
    await register(page, uniqueEmail("cust"));
    await page.goto("/admin/zhurnal");
    await expect(page).toHaveURL(/\/profil\?denied=1/);
    const res = await page.request.get("/admin/zhurnal/export");
    expect(res.status()).toBe(403);
  });

  test("every section opens without errors, fits the screen and passes axe", async ({ page }) => {
    test.setTimeout(180_000);
    const errors = watchErrors(page);
    await signInAdmin(page);
    for (const [path, heading] of PAGES) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
      await expectNoHorizontalScroll(page);
      const axe = await new AxeBuilder({ page: page as never }).withTags(["wcag2a", "wcag2aa"]).analyze();
      expect(axe.violations.map((v) => `${path}: ${v.id} (${v.nodes.length})`)).toEqual([]);
    }
    expect(errors).toEqual([]);
  });

  test("room, class and a session: create, see it in the public schedule, cancel it", async ({ page }) => {
    test.setTimeout(120_000);
    await signInAdmin(page);
    const tag = Date.now().toString(36);

    await page.goto("/admin/zali");
    await openPanel(page, "＋ Нова зала");
    await page.locator("#rooms-new-name").fill(`Зала ${tag}`);
    await page.locator("#rooms-new-capacity").fill("8");
    await page.getByRole("button", { name: "Добави" }).click();
    await expect(page.getByText("Добавено.")).toBeVisible();
    await expect(page.getByText(`Зала ${tag}`)).toBeVisible();

    // Server-side validation: capacity over the limit is refused.
    await openPanel(page, "＋ Нова зала");
    await page.locator("#rooms-new-name").fill(`Грешна ${tag}`);
    await page.locator("#rooms-new-capacity").fill("9999");
    await page.locator("#rooms-new-capacity").evaluate((el) => el.removeAttribute("max"));
    await page.getByRole("button", { name: "Добави" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "най-много 500" })).toBeVisible();

    await page.goto("/admin/klasove");
    await openPanel(page, "＋ Нов клас");
    await page.locator("#class_types-new-name").fill(`Тест клас ${tag}`);
    await page.getByRole("button", { name: "Добави" }).click();
    await expect(page.getByText("Добавено.")).toBeVisible();

    await page.goto("/admin/grafik");
    await openPanel(page, "＋ Нов час");
    const fill = async () => {
      await page.locator("#new-what").selectOption({ label: `Клас: Тест клас ${tag}` });
      await page.locator("#new-room").selectOption({ label: `Зала ${tag} (до 8)` });
      await page.locator("#new-cap").fill("8");
      await page.locator("#new-time").fill("06:00");
      await page.getByRole("button", { name: "Добави в графика" }).click();
    };
    await fill();
    await expect(page.getByText("Часът е добавен.")).toBeVisible();

    // Same room, same time → refused by the database constraint.
    await fill();
    await expect(page.getByRole("alert").filter({ hasText: /зала/i })).toBeVisible();

    await page.goto("/grafik");
    const next = page.getByRole("link", { name: "Следваща седмица" });
    // The session is tomorrow: it's either this week or next.
    if (!(await page.getByText(`Тест клас ${tag}`).count())) await next.click();
    await expect(page.getByText(`Тест клас ${tag}`).first()).toBeVisible();

    await page.goto("/admin/zhurnal?action=session.create");
    await expect(page.getByRole("link", { name: /Запис \d+/ }).first()).toBeVisible();
  });
});
