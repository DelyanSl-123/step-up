import { expect, type Page } from "@playwright/test";
import { createHmac, randomBytes } from "node:crypto";
import postgres from "postgres";

export const PASSWORD = "Танци в студиото всяка сряда 42";
const DB_URL = process.env.E2E_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const MAILPIT = process.env.E2E_MAILPIT_URL ?? "http://127.0.0.1:54324";

export function uniqueEmail(tag: string): string {
  return `e2e-${tag}-${Date.now()}-${randomBytes(3).toString("hex")}@example.com`;
}

/** Collects console errors and uncaught exceptions for the page. */
export function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (m) => {
    // 4xx answers are expected in negative tests; a tunnel error comes from a sandbox proxy, not the app.
    if (m.type() === "error" && !/Failed to load resource.*(400|401|403|404|422|ERR_TUNNEL_CONNECTION_FAILED)/.test(m.text())) errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(String(e)));
  return errors;
}

export async function expectNoHorizontalScroll(page: Page) {
  const { sw, vw, mainRight } = await page.evaluate(() => ({
    sw: document.documentElement.scrollWidth,
    vw: window.innerWidth,
    mainRight: document.querySelector("main")?.getBoundingClientRect().right ?? 0,
  }));
  expect(sw, "page must not scroll sideways").toBeLessThanOrEqual(vw);
  expect(mainRight, "main content must fit the screen").toBeLessThanOrEqual(vw + 1);
}

/** The confirmation link from the local mail catcher (Mailpit). */
export async function emailLink(email: string, subject: RegExp = /./): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const res = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`);
    const list = (await res.json()) as { messages?: { ID: string; Subject: string }[] };
    const msg = list.messages?.find((m) => subject.test(m.Subject));
    if (msg) {
      const full = (await (await fetch(`${MAILPIT}/api/v1/message/${msg.ID}`)).json()) as { HTML?: string; Text?: string };
      const body = `${full.HTML ?? ""} ${full.Text ?? ""}`;
      const link = body.match(/https?:\/\/[^\s"'<>]+\/auth\/v1\/verify[^\s"'<>]+/)?.[0];
      if (link) return link.replace(/&amp;/g, "&");
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`no email for ${email}`);
}

/** Registers through the form, opens the e-mail link and ends signed in. */
export async function register(page: Page, email: string, name = "Тест Клиент") {
  await page.goto("/registratsiya/");
  await page.getByLabel("Име и фамилия").fill(name);
  await page.getByLabel("Имейл").fill(email);
  await page.getByLabel("Парола", { exact: true }).fill(PASSWORD);
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Създай профил" }).click();
  await expect(page.getByText(/Изпратихме ви имейл/)).toBeVisible();
  await page.goto(await emailLink(email));
  await page.waitForURL(/\/(vhod|profil)\//);
  // The link signs the person in (same browser); otherwise sign in with the password.
  if (/\/vhod\//.test(page.url())) {
    await page.waitForTimeout(500);
    if (/\/vhod\//.test(page.url())) await login(page, email);
  }
  await expect(page).toHaveURL(/\/profil\//);
}

export async function login(page: Page, email: string, password = PASSWORD) {
  await page.goto("/vhod/");
  await page.getByLabel("Имейл").fill(email);
  await page.getByLabel("Парола", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Вход", exact: true }).click();
}

/** Test setup only: gives the admin role straight in the local database. */
export async function promoteToAdmin(email: string) {
  const sql = postgres(DB_URL, { max: 1, onnotice: () => undefined });
  try {
    await sql`update app.users set role = 'admin' where email = ${email}`;
  } finally {
    await sql.end();
  }
}

/** Test setup only: reads an account's id and role from the local database. */
export async function userRow(email: string): Promise<{ id: string; role: string }> {
  const sql = postgres(DB_URL, { max: 1, onnotice: () => undefined });
  try {
    const rows = await sql<{ id: string; role: string }[]>`select id, role from app.users where email = ${email}`;
    return rows[0];
  } finally {
    await sql.end();
  }
}

function base32Decode(s: string): Buffer {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const c of s.replace(/=+$/, "").toUpperCase()) bits += alphabet.indexOf(c).toString(2).padStart(5, "0");
  const out: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(out);
}

/** RFC 6238 code (SHA-1, 6 digits, 30 s) – what an authenticator app shows. */
export function totp(secret: string, at = Date.now()): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const h = createHmac("sha1", base32Decode(secret)).update(counter).digest();
  const o = h[h.length - 1] & 0xf;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

/** Waits for the next 30-second step, so a fresh code is never the one used just before. */
export async function nextStep(page: Page) {
  const next = Math.ceil((Date.now() + 1) / 30_000) * 30_000;
  await page.waitForTimeout(Math.max(0, next - Date.now()) + 300);
}

/** Switches 2FA on from the security page and returns the secret and the recovery codes. */
export async function enroll2fa(page: Page): Promise<{ secret: string; codes: string[] }> {
  if (!/profil\/sigurnost/.test(page.url())) await page.goto("/profil/sigurnost/");
  await page.getByRole("button", { name: "Включи двуфакторно влизане" }).click();
  const secret = (await page.getByTestId("totp-secret").innerText()).replace(/\s+/g, "");
  await page.getByLabel(/6-цифрения код/).fill(totp(secret));
  await page.getByRole("button", { name: "Потвърди и включи" }).click();
  await expect(page.getByRole("region", { name: "Кодове за възстановяване" })).toBeVisible();
  const codes = await page.getByTestId("recovery-codes").locator("li").allInnerTexts();
  await page.getByLabel("Запазих кодовете").check();
  await page.getByRole("button", { name: "Готово" }).click();
  await expect(page.getByText("Включено", { exact: true })).toBeVisible();
  return { secret, codes };
}
