import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { enroll2fa, expectNoHorizontalScroll, PASSWORD, promoteToAdmin, register, uniqueEmail, userRow, watchErrors } from "./helpers";

const PAGES = [
  ["/admin/", "Табло"],
  ["/admin/grafik/", "График"],
  ["/admin/rezervatsii/", "Резервации"],
  ["/admin/karti/", "Карти и цени"],
  ["/admin/klienti/", "Клиенти"],
  ["/admin/klasove/", "Класове"],
  ["/admin/sabitiya/", "Събития"],
  ["/admin/instruktori/", "Инструктори"],
  ["/admin/zali/", "Зали"],
  ["/admin/galeriya/", "Галерия"],
  ["/admin/saobshteniya/", "Съобщения"],
  ["/admin/otcheti/", "Отчети"],
  ["/admin/zhurnal/", "Журнал на действията"],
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
  // An admin without 2FA is sent to switch it on first.
  await page.goto("/admin/");
  await expect(page).toHaveURL(/profil\/sigurnost\/\?admin=1/);
  await enroll2fa(page);
  await page.goto("/admin/");
  await expect(page.getByRole("heading", { level: 1, name: "Табло" })).toBeVisible();
  return email;
}

// A tiny valid PNG (1×1) for the upload test.
const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360f8cfc0f01f0005000201e7b5c9b90000000049454e44ae426082", "hex");

test.describe("admin panel", () => {
  test("a customer can't open the admin panel", async ({ page }) => {
    await register(page, uniqueEmail("cust"));
    await page.goto("/admin/zhurnal/");
    await expect(page).toHaveURL(/\/profil\/\?denied=1/);
    await expect(page.getByText("Нямате достъп")).toBeVisible();
  });

  test("an admin can make a customer admin and take it back, with their password", async ({ page, browser }) => {
    test.setTimeout(180_000);
    const errors = watchErrors(page);
    const other = await browser.newContext();
    const otherEmail = uniqueEmail("future-admin");
    await register(await other.newPage(), otherEmail, "Бъдещ Админ");
    await other.close();
    const adminEmail = await signInAdmin(page);
    const target = await userRow(otherEmail);
    const me = await userRow(adminEmail);

    // Own profile: no button.
    await page.goto(`/admin/klienti/klient/?id=${me.id}`);
    await expect(page.getByText("Собствените си права не можете да променяте.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Премахни админ правата" })).toHaveCount(0);

    await page.goto(`/admin/klienti/klient/?id=${target.id}`);
    const rights = page.getByRole("region", { name: "Права" });
    await expect(rights.getByText("Клиент – няма достъп до админ панела.")).toBeVisible();
    page.on("dialog", (d) => d.accept());
    await rights.getByLabel("Вашата парола (за потвърждение)").fill("грешна парола 123");
    await rights.getByRole("button", { name: "Направи администратор" }).click();
    await expect(rights.getByText("Грешна парола.")).toBeVisible();
    expect((await userRow(otherEmail)).role).toBe("customer");

    await rights.getByLabel("Вашата парола (за потвърждение)").fill(PASSWORD);
    await rights.getByRole("button", { name: "Направи администратор" }).click();
    await expect(rights.getByText("Администратор – има достъп до админ панела (с код за вход).")).toBeVisible();
    expect((await userRow(otherEmail)).role).toBe("admin");

    await rights.getByLabel("Вашата парола (за потвърждение)").fill(PASSWORD);
    await rights.getByRole("button", { name: "Премахни админ правата" }).click();
    await expect(rights.getByText("Клиент – няма достъп до админ панела.")).toBeVisible();
    expect((await userRow(otherEmail)).role).toBe("customer");

    await page.goto(`/admin/zhurnal/?target=${target.id}`);
    await expect(page.getByText("Дадени админ права").first()).toBeVisible();
    await expect(page.getByText("Премахнати админ права").first()).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("every section opens without errors, fits the screen and passes axe", async ({ page }) => {
    test.setTimeout(180_000);
    const errors = watchErrors(page);
    await signInAdmin(page);
    for (const [path, heading] of PAGES) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
      await expect(page.getByRole("status").filter({ hasText: "Зареждане" })).toHaveCount(0);
      await expectNoHorizontalScroll(page);
      const axe = await new AxeBuilder({ page: page as never }).withTags(["wcag2a", "wcag2aa"]).analyze();
      expect(axe.violations.map((v) => `${path}: ${v.id} (${v.nodes.length})`)).toEqual([]);
    }
    expect(errors).toEqual([]);
  });

  test("room, class and a session: create, see it in the public schedule; gallery upload", async ({ page }) => {
    test.setTimeout(150_000);
    await signInAdmin(page);
    const tag = Date.now().toString(36);

    await page.goto("/admin/zali/");
    await openPanel(page, "＋ Нова зала");
    await page.locator("#rooms-new-name").fill(`Зала ${tag}`);
    await page.locator("#rooms-new-capacity").fill("8");
    await page.getByRole("button", { name: "Добави" }).click();
    await expect(page.getByText("Добавено.")).toBeVisible();
    await expect(page.getByText(`Зала ${tag}`)).toBeVisible();

    // Validation: capacity over the limit is refused (the database checks again).
    await openPanel(page, "＋ Нова зала");
    await page.locator("#rooms-new-name").fill(`Грешна ${tag}`);
    await page.locator("#rooms-new-capacity").fill("9999");
    await page.locator("#rooms-new-capacity").evaluate((el) => el.removeAttribute("max"));
    await page.getByRole("button", { name: "Добави" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "най-много 500" })).toBeVisible();

    await page.goto("/admin/klasove/");
    await openPanel(page, "＋ Нов клас");
    await page.locator("#class_types-new-name").fill(`Тест клас ${tag}`);
    await page.getByRole("button", { name: "Добави" }).click();
    await expect(page.getByText("Добавено.")).toBeVisible();

    await page.goto("/admin/grafik/");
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

    await page.goto("/grafik/");
    // The session is tomorrow: it's either this week or next.
    await page.waitForTimeout(1000);
    if (!(await page.getByText(`Тест клас ${tag}`).count())) await page.getByRole("link", { name: "Следваща седмица" }).click();
    await expect(page.getByText(`Тест клас ${tag}`).first()).toBeVisible();

    // Gallery: a picture goes to Storage and shows up.
    await page.goto("/admin/galeriya/");
    await page.locator("#up-file").setInputFiles({ name: "x.png", mimeType: "image/png", buffer: PNG });
    await page.locator("#up-alt").fill(`Снимка ${tag}`);
    await page.getByRole("button", { name: "Качи" }).click();
    await expect(page.getByText("Качено.")).toBeVisible();
    await expect(page.getByRole("img", { name: `Снимка ${tag}` })).toBeVisible();
    // A text file dressed as an image is refused.
    await page.locator("#up-file").setInputFiles({ name: "evil.png", mimeType: "image/png", buffer: Buffer.from("<svg onload=alert(1)>") });
    await page.locator("#up-alt").fill(`Лоша ${tag}`);
    await page.getByRole("button", { name: "Качи" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Позволени са" })).toBeVisible();

    await page.goto("/admin/zhurnal/?action=session.create");
    await expect(page.getByRole("link", { name: /Запис \d+/ }).first()).toBeVisible();
    await page.getByRole("link", { name: /Запис \d+/ }).first().click();
    await expect(page.getByRole("heading", { level: 1, name: "Създаден час в графика" })).toBeVisible();
  });
});
