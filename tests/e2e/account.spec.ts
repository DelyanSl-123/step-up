import { expect, test } from "@playwright/test";
import { base32Decode, totpAt } from "../../src/lib/security/core";
import { expectNoHorizontalScroll, login, PASSWORD, register, uniqueEmail, watchErrors } from "./helpers";

test.describe("customer account", () => {
  test("register shows password rules and rejects a weak password", async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto("/registratsiya");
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

  test("register, book a class from the schedule, see it in the profile and cancel it", async ({ page }) => {
    const errors = watchErrors(page);
    await register(page, uniqueEmail("book"));
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

    await page.goto("/grafik");
    await page.getByRole("link", { name: "Следваща седмица" }).click();
    await expect(page).toHaveURL(/sedmitsa=/);
    const book = page.getByRole("button", { name: "Запиши" }).first();
    await expect(book).toBeVisible();
    await book.click();
    await expect(page.getByText("Мястото ви е запазено").first()).toBeVisible();
    await expect(page.getByText("Записан/а").first()).toBeVisible();

    await page.goto("/profil/rezervatsii");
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

  test("2FA: enroll with the text secret, sign in again with a code", async ({ page }) => {
    const email = uniqueEmail("tfa");
    await register(page, email);
    await page.goto("/profil/sigurnost");
    await page.getByRole("button", { name: "Включи двуфакторно влизане" }).click();
    const secret = (await page.getByTestId("totp-secret").innerText()).replace(/\s+/g, "");
    expect(base32Decode(secret).length).toBeGreaterThanOrEqual(20);
    await expect(page.getByRole("img", { name: /QR код/ })).toBeVisible();
    await page.getByLabel(/6-цифрения код/).fill(totpAt(secret, Date.now()));
    await page.getByRole("button", { name: "Потвърди и включи" }).click();
    const codes = page.getByRole("region", { name: "Кодове за възстановяване" });
    await expect(codes).toBeVisible();

    await page.goto("/profil");
    await page.getByRole("button", { name: /Изход/ }).first().click();
    await expect(page).toHaveURL(/vhod/);

    await login(page, email);
    await expect(page).toHaveURL(/vhod\/kod/);
    await page.getByLabel("Код от приложението").fill("000000");
    await page.getByRole("button", { name: "Потвърди" }).click();
    await expect(page.getByRole("alert").first()).toBeVisible();
    // Wait for the next 30-second step so the code used at enrollment can't be replayed.
    const next = Math.ceil((Date.now() + 1) / 30_000) * 30_000;
    await page.waitForTimeout(Math.max(0, next - Date.now()) + 300);
    await page.getByLabel("Код от приложението").fill(totpAt(secret, Date.now()));
    await page.getByRole("button", { name: "Потвърди" }).click();
    await expect(page).toHaveURL(/\/profil/);
    await expect(page.getByText("Включено")).toHaveCount(0); // profile overview, not the security page
  });

  test("account pages need a session", async ({ page }) => {
    await page.goto("/profil/rezervatsii");
    await expect(page).toHaveURL(/\/vhod\?next=/);
  });

  test("password field: show/hide toggle", async ({ page }) => {
    await page.goto("/vhod");
    const input = page.getByLabel("Парола", { exact: true });
    await input.fill(PASSWORD);
    await expect(input).toHaveAttribute("type", "password");
    await page.getByRole("button", { name: "Покажи паролата" }).click();
    await expect(input).toHaveAttribute("type", "text");
  });
});
