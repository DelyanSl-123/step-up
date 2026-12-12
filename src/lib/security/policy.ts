/** Password policy (NIST SP 800-63B style). Browser-safe: no Node imports. */

export const PASSWORD_MIN = 12;
/** Long passphrases are fine up to the limit of Supabase Auth. */
export const PASSWORD_MAX = 72; // bcrypt (Supabase Auth) uses at most 72 bytes

/** A tiny built-in blocklist; HIBP covers the rest. Extend per site (brand name, city...). */
const COMMON = new Set([
  "password", "password1", "password123", "123456789012", "qwertyuiop12", "iloveyou1234",
  "admin1234567", "welcome12345", "letmein12345", "qwerty123456", "111111111111", "abc123456789",
]);

export type PasswordProblem =
  | "too_short"
  | "too_long"
  | "common"
  | "contains_identity"
  | "repetitive"
  | "breached";

export function normalizePassword(pw: string): string {
  return pw.normalize("NFKC");
}

/** Sync checks. Run on server always; may also run in the browser for instant feedback. */
export function checkPasswordPolicy(
  rawPassword: string,
  context: { email?: string; username?: string; siteWords?: string[] } = {},
): PasswordProblem[] {
  const pw = normalizePassword(rawPassword);
  const problems: PasswordProblem[] = [];
  const length = [...pw].length; // count code points, not UTF-16 units
  if (length < PASSWORD_MIN) problems.push("too_short");
  if (length > PASSWORD_MAX) problems.push("too_long");
  const lower = pw.toLowerCase();
  if (COMMON.has(lower)) problems.push("common");
  const identity = [
    context.email?.split("@")[0],
    context.username,
    ...(context.siteWords ?? []),
  ].filter((w): w is string => !!w && w.length >= 4);
  if (identity.some((w) => lower.includes(w.toLowerCase()))) problems.push("contains_identity");
  if (/^(.)\1+$/u.test(pw) || new Set([...pw]).size <= 3) problems.push("repetitive");
  return problems;
}

