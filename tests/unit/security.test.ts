import { describe, expect, it } from "vitest";
import { safeNext } from "@/lib/actions/util";
import { AI_BOTS, aiBotTokens } from "@/lib/ai-bots";
import { assertPublicKey, mediaUrl, sitePath } from "@/lib/config";
import { PASSWORD_MESSAGES, passwordProblems } from "@/lib/password";

describe("password policy (NIST)", () => {
  it("accepts a long passphrase with Cyrillic and spaces", () => {
    expect(passwordProblems("Танци в студиото всяка сряда 42", "ana@example.com")).toEqual([]);
  });
  it.each([
    ["short", "too_short"],
    ["a".repeat(12), "repetitive"],
    ["x".repeat(73), "too_long"],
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

describe("safeNext (open redirect after login)", () => {
  it.each(["/profil/", "/grafik/?sedmitsa=2026-12-14"])("keeps %s", (p) => expect(safeNext(p)).toBe(p));
  it.each(["https://evil.com", "//evil.com", "/\\evil.com", "javascript:alert(1)", "/a\r\nSet-Cookie: x=1", "", null, undefined, "/" + "a".repeat(400), "/vhod/", "/nova-parola/"])(
    "drops %s",
    (p) => expect(safeNext(p as string)).toBeNull(),
  );
});

describe("AI crawlers in robots.txt", () => {
  it("lists the main AI crawlers but never search engines", () => {
    const t = aiBotTokens();
    for (const bot of ["GPTBot", "ClaudeBot", "PerplexityBot", "ChatGPT-User", "CCBot", "Google-Extended", "meta-externalagent"]) expect(t).toContain(bot);
    for (const bot of ["Googlebot", "bingbot", "facebookexternalhit"]) expect(t).not.toContain(bot);
  });
  it("has training, search and user-fetch groups", () => {
    expect(Object.keys(AI_BOTS)).toEqual(["training", "search", "userFetch"]);
  });
});

describe("public settings", () => {
  it("refuses a secret Supabase key in the public build", () => {
    expect(() => assertPublicKey("sb_secret_abc")).toThrow(/SECRET/);
    const jwt = (role: string) => `x.${Buffer.from(JSON.stringify({ role })).toString("base64url")}.y`;
    expect(() => assertPublicKey(jwt("service_role"))).toThrow();
    expect(() => assertPublicKey(jwt("anon"))).not.toThrow();
    expect(() => assertPublicKey("sb_publishable_abc")).not.toThrow();
  });
  it("builds paths and media URLs", () => {
    expect(sitePath("/grafik/")).toBe("/grafik/");
    expect(mediaUrl(null)).toBeNull();
    expect(mediaUrl("https://cdn.example.com/a.jpg")).toBe("https://cdn.example.com/a.jpg");
  });
});
