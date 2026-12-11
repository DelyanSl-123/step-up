import { expect, type Page } from "@playwright/test";
import { randomBytes } from "node:crypto";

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
  const { sw, vw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, vw: window.innerWidth }));
  expect(sw, "page must not scroll sideways").toBeLessThanOrEqual(vw);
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
