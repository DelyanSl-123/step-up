import type { EmailTemplate } from "./outbox";

export function escapeHtml(s: unknown): string {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

type P = Record<string, unknown>;
interface Rendered { subject: string; text: string; html: string }

function layout(title: string, paragraphs: string[], cta?: { label: string; url: string }): string {
  const body = paragraphs.map((p) => `<p style="margin:0 0 14px;font-size:16px;line-height:1.55;color:#1b1735">${p}</p>`).join("");
  const button = cta
    ? `<p style="margin:24px 0"><a href="${escapeHtml(cta.url)}" style="background:#2dc86f;color:#0a4a29;font-weight:700;padding:14px 24px;border-radius:999px;text-decoration:none;display:inline-block">${escapeHtml(cta.label)}</a></p>`
    : "";
  return `<!doctype html><html lang="bg"><body style="margin:0;background:#fbfaff;font-family:Arial,sans-serif">
<div style="max-width:560px;margin:0 auto;padding:32px 24px">
<div style="background:#3b2a7a;color:#fff;border-radius:24px 24px 0 0;padding:24px;font-size:22px;font-weight:700">Step Up with Plamy</div>
<div style="background:#fff;border-radius:0 0 24px 24px;padding:28px 24px;border:1px solid #ecebfc">
<h1 style="font-size:22px;margin:0 0 16px;color:#211848">${escapeHtml(title)}</h1>${body}${button}
</div><p style="font-size:12px;color:#6e6a88;margin-top:16px">Получавате този имейл, защото имате профил в Step Up with Plamy.</p></div></body></html>`;
}

function render(subject: string, title: string, lines: string[], cta?: { label: string; url: string }): Rendered {
  const text = [title, "", ...lines.map((l) => l.replace(/<[^>]+>/g, "")), cta ? `\n${cta.label}: ${cta.url}` : ""].join("\n");
  return { subject, text, html: layout(title, lines, cta) };
}

const e = escapeHtml;
const when = (p: P) => `${e(p.className)} – ${e(p.date)} от ${e(p.time)} ч.${p.room ? `, ${e(p.room)}` : ""}`;

export function renderEmail(template: EmailTemplate, p: P, siteUrl: string): Rendered {
  const account = `${siteUrl}/profil`;
  switch (template) {
    case "welcome":
      return render("Добре дошли в Step Up!", `Здравейте, ${e(p.name)}!`, ["Профилът ви е готов. Вече можете да запазвате място в класовете и събитията ни онлайн."], { label: "Виж графика", url: `${siteUrl}/grafik` });
    case "password_reset":
      return render("Нова парола за Step Up", "Смяна на паролата", ["Получихме заявка за нова парола. Линкът е валиден 45 минути и може да се използва веднъж.", "Ако не сте я поискали вие, просто игнорирайте този имейл."], { label: "Задай нова парола", url: String(p.url) });
    case "password_changed":
      return render("Паролата ви е сменена", "Паролата е сменена", ["Паролата на профила ви току-що беше сменена и всички други устройства бяха отписани.", "Ако не сте били вие, свържете се със студиото веднага."]);
    case "twofa_enabled":
      return render("Двуфакторното влизане е включено", "2FA е включено", ["Отсега при вход ще ви искаме и код от приложението за удостоверяване."]);
    case "twofa_disabled":
      return render("Двуфакторното влизане е изключено", "2FA е изключено", ["Двуфакторното влизане на профила ви беше изключено. Ако не сте били вие, сменете паролата си и се свържете с нас."]);
    case "booking_confirmed":
      return render(`Записахте се: ${String(p.className)}`, "Мястото ви е запазено", [when(p), p.paidWith ? `Ползва се посещение от: ${e(p.paidWith)}.` : "Плащането е на място в студиото.", "Ако не можете да дойдете, откажете поне 12 часа по-рано от профила си."], { label: "Моите резервации", url: account });
    case "booking_waitlisted":
      return render(`Списък на чакащи: ${String(p.className)}`, "Вие сте в списъка на чакащи", [when(p), `Позиция: ${e(p.position)}. Ако се освободи място, ще ви запишем автоматично и ще ви изпратим имейл.`], { label: "Моите резервации", url: account });
    case "booking_promoted":
      return render(`Освободи се място: ${String(p.className)}`, "Имате място!", [when(p), "Освободи се място и ви записахме автоматично от списъка на чакащи. Ако не можете да дойдете, откажете от профила си."], { label: "Моите резервации", url: account });
    case "booking_cancelled":
      return render(`Отказана резервация: ${String(p.className)}`, "Резервацията е отказана", [when(p), p.refunded ? "Посещението е върнато в картата ви." : p.late ? "Отказът е по-малко от 12 часа преди началото, затова посещението се отчита." : ""].filter(Boolean));
    case "session_cancelled":
      return render(`Отменен клас: ${String(p.className)}`, "Класът е отменен", [when(p), "Съжаляваме, студиото отмени този час. Ако сте ползвали карта, посещението е върнато.", p.note ? `Бележка: ${e(p.note)}` : ""].filter(Boolean), { label: "Избери друг час", url: `${siteUrl}/grafik` });
    case "booking_reminder":
      return render(`Напомняне: ${String(p.className)} утре`, "Ще се видим скоро!", [when(p), "Носете удобни дрехи и вода."], { label: "Моите резервации", url: account });
    case "membership_requested":
      return render(`Заявка за ${String(p.planName)}`, "Получихме заявката ви", [`Карта: ${e(p.planName)} – ${e(p.price)}.`, "Платете на рецепцията в студиото и ще я активираме веднага."]);
    case "membership_activated":
      return render(`Картата ви е активна: ${String(p.planName)}`, "Картата е активна", [`${e(p.planName)} е активна от ${e(p.startsOn)} до ${e(p.endsOn)}.`], { label: "Запиши се за клас", url: `${siteUrl}/grafik` });
    case "contact_received":
      return render("Получихме съобщението ви", "Благодарим ви!", ["Получихме съобщението ви и ще отговорим възможно най-скоро."]);
    case "contact_to_studio":
      return render(`Ново съобщение от сайта: ${String(p.topic)}`, "Ново съобщение", [`От: ${e(p.name)} &lt;${e(p.email)}&gt; ${p.phone ? e(p.phone) : ""}`, e(p.message).replace(/\n/g, "<br>")]);
  }
}
