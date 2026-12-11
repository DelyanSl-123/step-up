import type { Metadata } from "next";
import { changePasswordAction, disableTotpAction, endOtherSessionsAction, endSessionAction } from "@/app/actions/account";
import { RegenerateCodes, TwoFactorSetup } from "@/components/account/TwoFactorSetup";
import { ActionButton } from "@/components/ui/ActionButton";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { StateForm } from "@/components/ui/StateForm";
import { listSessions, recoveryCodesLeft } from "@/lib/auth/service";
import { db } from "@/lib/db";
import { fmtDateTime } from "@/lib/format";
import { requireUser } from "@/lib/request";
import { auditActionLabel } from "@/lib/audit-labels";

export const metadata: Metadata = { title: "Сигурност", robots: { index: false } };

function device(ua: string | null): string {
  if (!ua) return "Неизвестно устройство";
  const os = /iPhone|iPad/.test(ua) ? "iPhone/iPad" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac OS/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux" : "Устройство";
  const br = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "браузър";
  return `${br} на ${os}`;
}

export default async function SecurityPage({ searchParams }: { searchParams: Promise<{ admin2fa?: string }> }) {
  const sp = await searchParams;
  const { user, session } = await requireUser("/profil/sigurnost");
  const sql = db();
  const [sessions, codesLeft, events] = await Promise.all([
    listSessions(sql, user.id, session.idHash),
    user.totp_enabled_at ? recoveryCodesLeft(sql, user.id) : Promise.resolve(0),
    sql<{ at: Date; action: string; result: string; ip: string | null; user_agent: string | null }[]>`
      select at, action, result, ip, user_agent from app.audit_log
      where actor_id = ${user.id} and (action like 'auth.%' or action like 'user.%')
      order by id desc limit 15`,
  ]);

  return (
    <div className="grid max-w-3xl gap-10">
      {sp.admin2fa && <p role="alert" className="rounded-[var(--radius-md)] bg-warn-bg p-4 font-semibold">Администраторският панел изисква включено двуфакторно влизане. Включете го по-долу.</p>}

      <section aria-labelledby="pw" className="card p-6 md:p-8">
        <h1 id="pw" className="mb-6 text-[28px] font-bold">Смяна на паролата</h1>
        <StateForm action={changePasswordAction} submitLabel="Смени паролата" pendingLabel="Смяна…" resetOnSuccess>
          <PasswordInput name="current" label="Текуща парола" autoComplete="current-password" />
          <PasswordInput name="next" label="Нова парола" autoComplete="new-password" withRules />
        </StateForm>
      </section>

      <section aria-labelledby="tfa" className="card p-6 md:p-8">
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <h2 id="tfa" className="text-2xl font-bold">Двуфакторно влизане (2FA)</h2>
          <span className={`chip ${user.totp_enabled_at ? "bg-mint-100 text-mint-900" : "bg-lavender-100 text-plum-800"}`}>{user.totp_enabled_at ? "Включено" : "Изключено"}</span>
        </div>
        {user.totp_enabled_at ? (
          <div className="grid gap-8">
            <p className={codesLeft <= 2 ? "rounded-[var(--radius-sm)] bg-warn-bg p-3 font-semibold" : "text-muted"}>
              Оставащи кодове за възстановяване: <strong>{codesLeft}</strong>{codesLeft <= 2 && " – генерирайте нови."}
            </p>
            <details className="rounded-[var(--radius-sm)] border border-lavender-200 p-4">
              <summary className="cursor-pointer font-bold text-plum-900">Нови кодове за възстановяване</summary>
              <div className="mt-4"><RegenerateCodes /></div>
            </details>
            {user.role !== "admin" && (
              <details className="rounded-[var(--radius-sm)] border border-lavender-200 p-4">
                <summary className="cursor-pointer font-bold text-plum-900">Изключи 2FA</summary>
                <div className="mt-4">
                  <StateForm action={disableTotpAction} submitLabel="Изключи" submitClass="btn-danger btn-sm">
                    <PasswordInput name="password" label="Парола" />
                    <div>
                      <label htmlFor="off-code" className="field-label">Код от приложението</label>
                      <input id="off-code" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} required className="field-input max-w-48" />
                    </div>
                  </StateForm>
                </div>
              </details>
            )}
            <p className="text-sm text-muted">Загубен телефон и няма кодове? Свържете се със студиото – ще потвърдим самоличността ви лично.</p>
          </div>
        ) : (
          <>
            <p className="mb-5 text-muted">При вход ще ви искаме и код от телефона. Дори някой да научи паролата ви, няма да може да влезе.</p>
            <TwoFactorSetup />
          </>
        )}
      </section>

      <section aria-labelledby="sess" className="card p-6 md:p-8">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 id="sess" className="text-2xl font-bold">Активни устройства</h2>
          {sessions.length > 1 && <ActionButton action={async (p) => endOtherSessionsAction(p)} fields={{}} label="Отпиши всички други" className="btn-outline btn-sm" />}
        </div>
        <p className="mb-4 text-sm text-muted">Излизате автоматично след 30 минути неактивност и най-късно 8 часа след вход.</p>
        <ul className="grid gap-3">
          {sessions.map((s) => (
            <li key={s.ref} className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-sm)] bg-lavender-50 p-4">
              <div>
                <p className="font-semibold">{device(s.user_agent)} {s.current && <span className="chip ml-1 bg-mint-100 text-mint-900">Това устройство</span>}</p>
                <p className="text-sm text-muted">Вход: {fmtDateTime(s.created_at)} · последна активност: {fmtDateTime(s.last_seen_at)}</p>
              </div>
              {!s.current && <ActionButton action={endSessionAction} fields={{ ref: s.ref }} label="Отпиши" className="btn-ghost btn-sm" />}
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="ev" className="card p-6 md:p-8">
        <h2 id="ev" className="mb-4 text-2xl font-bold">Последни събития по сигурността</h2>
        <ul className="divide-y divide-lavender-100">
          {events.map((e, i) => (
            <li key={i} className="flex flex-wrap justify-between gap-2 py-2.5 text-sm">
              <span className={e.result === "success" ? "" : "font-semibold text-danger"}>{auditActionLabel(e.action)}</span>
              <span className="text-muted">{fmtDateTime(e.at)}{e.ip ? ` · ${e.ip}` : ""}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
