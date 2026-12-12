import { describe, expect, it } from "vitest";
import { safeData } from "@/lib/audit";
import { PASSWORD_MESSAGES, passwordProblems } from "@/lib/auth/password";
import { safeNextPath } from "@/lib/auth/service";
import { cronAuthorized } from "@/lib/maintenance";
import { aiRobotsTxt, matchAiBot, totpAt, verifyTotp, base32Encode } from "@/lib/security/core";
import { buildCsp, STATIC_SECURITY_HEADERS } from "@/lib/security/headers";

describe("password policy (NIST)", () => {
  it("accepts a long passphrase with Cyrillic and spaces", () => {
    expect(passwordProblems("Танци в студиото всяка сряда 42", "ana@example.com")).toEqual([]);
  });
  it.each([
    ["short", "too_short"],
    ["a".repeat(12), "repetitive"],
    ["x".repeat(129), "too_long"],
  ])("rejects %s", (pw, problem) => {
    expect(passwordProblems(pw)).toContain(problem);
  });
  it("boundary: 11 code points fail, 12 pass (emoji count as one)", () => {
    expect(passwordProblems("Плюс9Тигър!")).toContain("too_short");
    expect(passwordProblems("Плюс9Тигър!🙂")).not.toContain("too_short");
  });
  it("rejects a password containing the email name or the site name", () => {
    expect(passwordProblems("ivanpetrov-and-more-words", "ivanpetrov@example.com").length).toBeGreaterThan(0);
    expect(passwordProblems("stepup-forever-and-ever").length).toBeGreaterThan(0);
  });
  it("has a Bulgarian message for every problem", () => {
    for (const msg of Object.values(PASSWORD_MESSAGES)) expect(msg).toMatch(/[а-я]/i);
  });
});

describe("safeNextPath (open redirect)", () => {
  it.each(["/profil", "/grafik?sedmitsa=2026-12-14"])("keeps %s", (p) => expect(safeNextPath(p)).toBe(p));
  it.each(["https://evil.com", "//evil.com", "/\\evil.com", "javascript:alert(1)", "/a\r\nSet-Cookie: x=1", "", null, undefined, "/" + "a".repeat(400)])(
    "drops %s",
    (p) => expect(safeNextPath(p as string)).toBeNull(),
  );
});

describe("CSP and headers", () => {
  const csp = buildCsp("abc123", false, true);
  it("uses a nonce with strict-dynamic and no unsafe-inline scripts", () => {
    expect(csp).toContain("script-src 'self' 'nonce-abc123' 'strict-dynamic'");
    expect(csp).not.toMatch(/script-src[^;]*unsafe-inline/);
    expect(csp).not.toContain("unsafe-eval");
  });
  it("allows Turnstile, forbids framing and plugins", () => {
    expect(csp).toContain("https://challenges.cloudflare.com");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
  });
  it("upgrade-insecure-requests only over https; unsafe-eval only in dev", () => {
    expect(buildCsp("n", false, false)).not.toContain("upgrade-insecure-requests");
    expect(buildCsp("n", true, false)).toContain("'unsafe-eval'");
  });
  it("static headers", () => {
    expect(STATIC_SECURITY_HEADERS["X-Content-Type-Options"]).toBe("nosniff");
    expect(STATIC_SECURITY_HEADERS["X-Frame-Options"]).toBe("DENY");
  });
});

describe("AI bot matching", () => {
  it.each([
    "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2; +https://openai.com/gptbot)",
    "ClaudeBot/1.0; +claudebot@anthropic.com",
    "Mozilla/5.0 (compatible; PerplexityBot/1.0)",
    "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0",
    "CCBot/2.0 (https://commoncrawl.org/faq/)",
    "meta-externalagent/1.1",
  ])("blocks %s", (ua) => expect(matchAiBot(ua)).not.toBeNull());
  it.each([
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36",
    "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)",
    "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
    "Twitterbot/1.0",
    undefined,
    "",
  ])("lets through %s", (ua) => expect(matchAiBot(ua)).toBeNull());
  it("only blocks the chosen groups", () => {
    expect(matchAiBot("ChatGPT-User/1.0", ["training"])).toBeNull();
    expect(matchAiBot("GPTBot/1.2", ["training"])).not.toBeNull();
  });
  it("robots.txt has Google-Extended but never Googlebot", () => {
    const txt = aiRobotsTxt();
    expect(txt).toContain("User-agent: Google-Extended");
    expect(txt).not.toMatch(/User-agent: Googlebot\b/);
  });
});

describe("audit redaction", () => {
  it("never stores secrets and masks personal data", () => {
    const out = safeData({ password: "Танци в студиото", code: "123456", token: "abc", email: "delyan@example.com", phone: "+359888123456", count: 3 });
    expect(out.password).toBe("[redacted]");
    expect(out.code).toBe("[redacted]");
    expect(out.token).toBe("[redacted]");
    expect(out.email).not.toContain("delyan");
    expect(String(out.phone)).toMatch(/3456$/);
    expect(out.count).toBe(3);
  });
  it("redacts inside a diff", () => {
    const out = safeData({ email: { from: "a.person@example.com", to: "b.person@example.com" } }) as Record<string, Record<string, string>>;
    expect(out.email.from).not.toContain("a.person");
    expect(out.email.to).not.toContain("b.person");
  });
});

describe("TOTP", () => {
  const secret = base32Encode(Buffer.from("12345678901234567890"));
  it("matches RFC 6238 (T = 59 s → 287082)", () => {
    expect(totpAt(secret, 59_000)).toBe("287082");
  });
  it("accepts ±1 step, refuses replay and older steps", () => {
    const now = 1_800_000_000_000;
    const step = verifyTotp(secret, totpAt(secret, now - 30_000), null, now);
    expect(step).not.toBeNull();
    expect(verifyTotp(secret, totpAt(secret, now - 30_000), step, now)).toBeNull();
    expect(verifyTotp(secret, totpAt(secret, now - 90_000), null, now)).toBeNull();
  });
});

describe("cron secret", () => {
  it("needs the exact bearer secret", () => {
    process.env.CRON_SECRET = "s".repeat(32);
    expect(cronAuthorized(`Bearer ${"s".repeat(32)}`)).toBe(true);
    expect(cronAuthorized(`Bearer ${"s".repeat(31)}`)).toBe(false);
    expect(cronAuthorized("s".repeat(32))).toBe(false);
    expect(cronAuthorized(null)).toBe(false);
    process.env.CRON_SECRET = "short";
    expect(cronAuthorized("Bearer short")).toBe(false);
  });
});
