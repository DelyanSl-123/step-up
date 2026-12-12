import { expect, test } from "@playwright/test";
import { enroll2fa, expectNoHorizontalScroll, login, nextStep, PASSWORD, register, totp, uniqueEmail, watchErrors } from "./helpers";

test.describe("customer account", () => {
  test("register shows password rules and rejects a weak password", async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto("/registratsiya/");
    await expect(page.getByText("Поне 12 знака", { exact: false }).first()).toBeVisible();
    await page.getByLabel("Име и фамилия").fill("Тест");
    await page.getByLabel("Имейл").fill(uniqueEmail("weak"));
    await page.getByLabel("Парола", { exact: true }).fill("short");
    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: "Създай профил" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "12 знака" }).first()).toBeVisible();
    await expect(page).toHaveURL(/registratsiya/);
    await expectNoHorizontalScroll(page);
    expect(errors).toEqual([]);
  });

  test("register, confirm the e-mail, book a class, see it in the profile and cancel it", async ({ page }) => {
    const errors = watchErrors(page);
    await register(page, uniqueEmail("book"));
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

    await page.goto("/grafik/");
    await page.getByRole("link", { name: "Следваща седмица" }).click();
    await expect(page).toHaveURL(/sedmitsa=/);
    const book = page.getByRole("button", { name: "Запиши" }).first();
    await expect(book).toBeVisible();
    await book.click();
    await expect(page.getByText("Мястото ви е запазено").first()).toBeVisible();
    await expect(page.getByText("Записан/а").first()).toBeVisible();

    await page.goto("/profil/rezervatsii/");
    const cancel = page.getByRole("button", { name: "Откажи" }).first();
    await expect(cancel).toBeVisible();
    page.once("dialog", (d) => d.accept());
    await cancel.click();
    await expect(page.getByText("Резервацията е отказана").first()).toBeVisible();
    await expectNoHorizontalScroll(page);
    expect(errors).toEqual([]);
  });

  test("wrong password gives one generic message", async ({ page }) => {
    await login(page, uniqueEmail("nobody"), "Грешна парола за тест 123");
    await expect(page.getByRole("alert").filter({ hasText: "Грешен имейл или парола" })).toBeVisible();
  });

  test("2FA: enroll, sign in again with a code, then with a recovery code", async ({ page }) => {
    test.setTimeout(120_000);
    const email = uniqueEmail("tfa");
    await register(page, email);
    await page.goto("/profil/sigurnost/");
    await expect(page.getByText("Изключено", { exact: true })).toBeVisible();
    const { secret, codes } = await enroll2fa(page);
    expect(codes).toHaveLength(10);
    expect(secret.length).toBeGreaterThanOrEqual(16);
    await expect(page.getByText("Оставащи кодове за възстановяване: 10")).toBeVisible();

    await page.getByRole("button", { name: /Изход/ }).first().click();
    await expect(page).not.toHaveURL(/profil/);

    await login(page, email);
    await expect(page).toHaveURL(/vhod\/kod/);
    await page.getByLabel("Код от приложението").fill("000000");
    await page.getByRole("button", { name: "Потвърди" }).click();
    await expect(page.getByRole("alert").first()).toBeVisible();
    await nextStep(page);
    await page.getByLabel("Код от приложението").fill(totp(secret));
    await page.getByRole("button", { name: "Потвърди" }).click();
    await expect(page).toHaveURL(/\/profil\//);

    // Lost phone: a recovery code removes the authenticator.
    await page.getByRole("button", { name: /Изход/ }).first().click();
    await login(page, email);
    await expect(page).toHaveURL(/vhod\/kod/);
    await page.getByLabel("Код от приложението").fill(codes[0]);
    await page.getByRole("button", { name: "Потвърди" }).click();
    await expect(page).toHaveURL(/profil\/sigurnost\/\?recovered=1/);
    await expect(page.getByText("Изключено", { exact: true })).toBeVisible();
  });

  test("account pages need a session", async ({ page }) => {
    await page.goto("/profil/rezervatsii/");
    await expect(page).toHaveURL(/\/vhod\/\?next=/);
  });

  test("password field: show/hide toggle", async ({ page }) => {
    await page.goto("/vhod/");
    const input = page.getByLabel("Парола", { exact: true });
    await input.fill(PASSWORD);
    await expect(input).toHaveAttribute("type", "password");
    await page.getByRole("button", { name: "Покажи паролата" }).click();
    await expect(input).toHaveAttribute("type", "text");
  });
});
