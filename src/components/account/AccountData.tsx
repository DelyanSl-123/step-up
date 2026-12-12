"use client";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { StateForm } from "@/components/ui/StateForm";
import { deleteAccountAction, updateProfileAction } from "@/lib/actions/account";
import { useAuth } from "@/lib/auth";
import { fmtShortDate } from "@/lib/format";
import type { FormState } from "@/lib/types";

export function AccountData() {
  const { profile: user, refresh } = useAuth();
  if (!user) return null;
  const save = async (prev: FormState | null, form: FormData) => {
    const r = await updateProfileAction(prev, form);
    if (r.ok) await refresh();
    return r;
  };
  return (
    <div className="grid max-w-2xl gap-12">
      <section aria-labelledby="pd" className="card p-6 md:p-8">
        <h1 id="pd" className="mb-6 text-[28px] font-bold">Лични данни</h1>
        <StateForm action={save} submitLabel="Запази" pendingLabel="Запазване…">
          <div>
            <label htmlFor="fullName" className="field-label">Име и фамилия</label>
            <input id="fullName" name="fullName" className="field-input" defaultValue={user.full_name} autoComplete="name" required maxLength={100} />
          </div>
          <div>
            <label htmlFor="phone" className="field-label">Телефон</label>
            <input id="phone" name="phone" type="tel" className="field-input" defaultValue={user.phone ?? ""} autoComplete="tel" maxLength={20} />
          </div>
          <div>
            <p className="field-label">Имейл</p>
            <p className="rounded-[var(--radius-sm)] bg-lavender-50 px-4 py-3 text-ink">{user.email}</p>
            <p className="field-hint">За смяна на имейла се свържете със студиото – така никой не може да „открадне“ профила ви с непотвърден адрес.</p>
          </div>
          <p className="text-sm text-muted">Профил от {fmtShortDate(user.created_at)}.</p>
        </StateForm>
      </section>

      <section aria-labelledby="del" className="rounded-[var(--radius-md)] border-2 border-danger/30 bg-white p-6 md:p-8">
        <h2 id="del" className="text-2xl font-bold">Изтриване на профила</h2>
        <p className="mt-2 mb-6 text-muted">Бъдещите ви резервации ще бъдат отказани, а профилът и личните ви данни – изтрити. Действието е необратимо.</p>
        <StateForm action={deleteAccountAction} submitLabel="Изтрий профила" pendingLabel="Изтриване…" submitClass="btn-danger" confirmText="Сигурни ли сте? Профилът ще бъде изтрит необратимо.">
          <PasswordInput name="password" label="Парола" autoComplete="current-password" />
          <div>
            <label htmlFor="confirm" className="field-label">Напишете ИЗТРИЙ</label>
            <input id="confirm" name="confirm" className="field-input" autoComplete="off" required />
          </div>
        </StateForm>
      </section>
    </div>
  );
}
