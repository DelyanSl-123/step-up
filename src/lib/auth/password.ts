import {
  checkPasswordPolicy,
  PASSWORD_MAX,
  PASSWORD_MIN,
  type PasswordProblem,
} from "@/lib/security/policy";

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

/** Same rules in the browser (instant feedback) and on the server (the real check). */
export function passwordProblems(password: string, email?: string): PasswordProblem[] {
  return checkPasswordPolicy(password, { email, siteWords: SITE_WORDS });
}

export function passwordMessage(problems: PasswordProblem[]): string | null {
  return problems.length ? PASSWORD_MESSAGES[problems[0]] : null;
}
