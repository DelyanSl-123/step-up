import { checkPasswordPolicy, normalizePassword, PASSWORD_MAX, PASSWORD_MIN, type PasswordProblem } from "@/lib/security/policy";

/** Words that make a password easy to guess for this site. */
export const SITE_WORDS = ["stepup", "step up", "plamy", "степъп"];

export const PASSWORD_RULES = [
  `Поне ${PASSWORD_MIN} знака (може и фраза от няколко думи с интервали).`,
  "Без името на сайта или частта от имейла преди @.",
  "Без лесни пароли като password123 или повтарящи се знаци.",
];

export const PASSWORD_MESSAGES: Record<PasswordProblem, string> = {
  too_short: `Паролата трябва да е поне ${PASSWORD_MIN} знака.`,
  too_long: `Паролата може да е най-много ${PASSWORD_MAX} знака.`,
  common: "Тази парола е твърде често срещана. Изберете друга.",
  contains_identity: "Паролата не трябва да съдържа имейла ви или името на студиото.",
  repetitive: "Паролата е твърде еднообразна. Използвайте повече различни знаци.",
  breached: "Тази парола е изтекла при пробив в друг сайт. Изберете друга.",
};

export function passwordProblems(password: string, email?: string): PasswordProblem[] {
  const p = checkPasswordPolicy(password, { email, siteWords: SITE_WORDS });
  if (new TextEncoder().encode(normalizePassword(password)).length > PASSWORD_MAX && !p.includes("too_long")) p.push("too_long");
  return p;
}

/**
 * Have I Been Pwned, k-anonymity: only the first 5 characters of the SHA-1 leave the
 * browser. true = found in breaches; null = could not check (then the password is allowed).
 */
export async function isBreachedPassword(password: string): Promise<boolean | null> {
  try {
    const buf = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(normalizePassword(password)));
    const hex = [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
    const res = await fetch(`https://api.pwnedpasswords.com/range/${hex.slice(0, 5)}`, {
      headers: { "Add-Padding": "true" },
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return null;
    const body = await res.text();
    return body.split("\n").some((line) => {
      const [suffix, count] = line.trim().split(":");
      return suffix === hex.slice(5) && Number(count) > 0;
    });
  } catch {
    return null;
  }
}

/** All checks for a new password; returns a message or null. */
export async function newPasswordProblem(password: string, email?: string): Promise<string | null> {
  const p = passwordProblems(password, email);
  if (p.length) return PASSWORD_MESSAGES[p[0]];
  if (await isBreachedPassword(password)) return PASSWORD_MESSAGES.breached;
  return null;
}
