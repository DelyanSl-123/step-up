import { expect, type Page } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { totpAt } from "../../src/lib/security/core";
import { createSql } from "../../src/lib/db";

export const PASSWORD = "Танци в студиото всяка сряда 42";

export function uniqueEmail(tag: string): string {
  return `e2e-${tag}-${Date.now()}-${randomBytes(3).toString("hex")}@example.com`;
}

/** Collects console errors and uncaught exceptions for the page. */
export function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error" && !/Failed to load resource.*(401|403|404)/.test(m.text())) errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(String(e)));
  return errors;
}

export async function expectNoHorizontalScroll(page: Page) {
  // html/body use overflow-x: clip, so scrollWidth alone can't see a layout that
  // is wider than the screen: also check that <main> fits.
  const { sw, vw, mainRight } = await page.evaluate(() => ({
    sw: document.documentElement.scrollWidth,
    vw: window.innerWidth,
    mainRight: document.querySelector("main")?.getBoundingClientRect().right ?? 0,
  }));
  expect(sw, "page must not scroll sideways").toBeLessThanOrEqual(vw);
  expect(mainRight, "main content must fit the screen").toBeLessThanOrEqual(vw + 1);
}

export async function register(page: Page, email: string, name = "Тест Клиент") {
  await page.goto("/registratsiya");
  await page.getByLabel("Име и фамилия").fill(name);
  await page.getByLabel("Имейл").fill(email);
  await page.getByLabel("Парола", { exact: true }).fill(PASSWORD);
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Създай профил" }).click();
  await expect(page).toHaveURL(/\/profil/);
}

export async function login(page: Page, email: string, password = PASSWORD) {
  await page.goto("/vhod");
  await page.getByLabel("Имейл").fill(email);
  await page.getByLabel("Парола", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Вход", exact: true }).click();
}


/** Direct DB access for test setup only (e.g. granting the admin role). */
export async function promoteToAdmin(email: string) {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL must be set for admin e2e tests");
  const sql = createSql(url, 1);
  try {
    await sql`update app.users set role = 'admin' where email = ${email}`;
  } finally {
    await sql.end();
  }
}

/** Enrolls 2FA on the security page and returns the secret. */
export async function enroll2fa(page: Page): Promise<string> {
  await page.goto("/profil/sigurnost");
  await page.getByRole("button", { name: "Включи двуфакторно влизане" }).click();
  const secret = (await page.getByTestId("totp-secret").innerText()).replace(/\s+/g, "");
  await page.getByLabel(/6-цифрения код/).fill(totpAt(secret, Date.now()));
  await page.getByRole("button", { name: "Потвърди и включи" }).click();
  await expect(page.getByRole("region", { name: "Кодове за възстановяване" })).toBeVisible();
  return secret;
}
