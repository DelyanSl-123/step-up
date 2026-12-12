# Step Up with Plamy

Сайт за студио за танци и фитнес: публични страници (начало, график, събития, цени, галерия, контакти), профил на клиента (резервации, карти, лични данни, сигурност с 2FA) и админ панел (график, резервации, карти, клиенти, класове, събития, инструктори, зали, галерия, съобщения, отчети, журнал).

Устроен е като проекта на Мария Пеева:

- **Сайтът е статичен** (Next.js `output: "export"`) и се публикува на **GitHub Pages** от GitHub Actions: `https://delyansl-123.github.io/step-up/`.
- **Supabase** дава базата (Postgres), профилите и входа (Supabase Auth с потвърждение по имейл и двуфакторно влизане TOTP) и файловете (Storage, кофа `media`).
- Браузърът говори със Supabase само с **публичния (publishable) ключ**. Всички таблици са в схема `app`, недостъпна отвън; браузърът вика само функции в `public` (`supabase/migrations`), които сами проверяват кой е потребителят, ролята му и дали е въвел код от приложението (aal2 за админ).

## Какво къде е

| Папка | Какво има |
| --- | --- |
| `src/app` | Страниците (тънки обвивки за статичния билд) |
| `src/components` | Изгледите: `pages/` публичните, `account/` профила, `admin/views/` админ панела |
| `src/lib` | Връзка със Supabase (`supabase.ts`), вход и 30-минутно изтичане на сесията (`auth.tsx`), действия на формите (`actions/`) |
| `supabase/migrations` | Цялата база: таблици, правила, функции, журнал, имейли, cron задачи, Storage |
| `supabase/tests` | Тестове на базата (pgTAP) |
| `tests/unit`, `tests/e2e` | Unit тестове (Vitest) и браузърни тестове (Playwright) |
| `.github/workflows` | CI, публикуване на GitHub Pages, миграции към Supabase, keepalive |

## Настройка (еднократно)

### 1. GitHub

1. **Settings → Pages → Build and deployment → Source: GitHub Actions.**
   GitHub Pages за частно (private) хранилище иска платен план (GitHub Pro); за безплатния план хранилището трябва да е публично.
2. **Settings → Secrets and variables → Actions → Variables** (публични стойности):
   - `SUPABASE_URL` – Supabase → Project Settings → API → Project URL
   - `SUPABASE_PUBLISHABLE_KEY` – Supabase → Project Settings → API Keys → Publishable key (`sb_publishable_…`). **Никога** secret/service_role ключа.
   - `SUPABASE_PROJECT_REF` – `ldvgdlbynowgfwobcmyv`
   - `TURNSTILE_SITE_KEY` – по желание (виж по-долу)
3. **Settings → Secrets and variables → Actions → Secrets** (само за автоматичните миграции):
   - `SUPABASE_ACCESS_TOKEN` – supabase.com → Account → Access Tokens
   - `SUPABASE_DB_PASSWORD` – паролата на базата на проекта

След всяко сливане в `main` сайтът се публикува сам (workflow „Публикуване на сайта“), а нови файлове в `supabase/migrations` се прилагат към Supabase (workflow „Промени в базата“).

### 2. Supabase (Dashboard)

- **Authentication → URL Configuration:** Site URL `https://delyansl-123.github.io/step-up/`; Redirect URLs: `https://delyansl-123.github.io/step-up/**`.
- **Authentication → Sign In / Providers → Email:** „Confirm email“ включено; минимална дължина на паролата 12; „Secure password change“ включено.
- **Authentication → Multi-Factor:** TOTP включено (enroll + verify).
- **Authentication → Emails → SMTP:** собствен SMTP (напр. Resend: `smtp.resend.com`, порт 465, потребител `resend`, парола = Resend API ключ). Без него Supabase праща писма само до членовете на екипа и с нисък лимит.
- **Authentication → Attack Protection:** по желание Cloudflare Turnstile (secret ключът се слага тук, а site ключът – във Variable `TURNSTILE_SITE_KEY`).
- **Имейли от студиото** (потвърждения на резервации, напомняния, контактна форма) се пращат от базата през Resend. В SQL Editor:
  ```sql
  select vault.create_secret('re_…', 'resend_api_key');            -- Resend API ключ
  update app.settings set value = 'https://delyansl-123.github.io/step-up' where key = 'site_url';
  insert into app.settings (key, value) values ('studio_email', 'имейл@на-студиото')
    on conflict (key) do update set value = excluded.value;
  insert into app.settings (key, value) values ('email_from', 'Step Up with Plamy <no-reply@вашия-домейн>')
    on conflict (key) do update set value = excluded.value;
  ```
- **Първи администратор:** регистрирайте се през сайта, потвърдете имейла и в SQL Editor:
  ```sql
  select app.set_role('вашия@имейл', 'admin');
  ```
  При следващото отваряне на `/admin/` сайтът ще поиска да включите двуфакторно влизане.
- **Още администратори:** Админ → Клиенти → отворете човека → „Права“ → „Направи администратор“ (с вашата парола). Така се премахват и права. Собствените си права никой не може да променя, затова винаги остава поне един администратор. Всяка промяна е в журнала.

## Локално

```bash
npm ci
npx supabase start          # локален Supabase в Docker (база, Auth, Storage, Mailpit за имейли)
cp .env.example .env.local  # и попълнете URL и Publishable key от `npx supabase status`
npm run dev                 # http://localhost:3000
```

Пощата от локалния Supabase се вижда в Mailpit: http://127.0.0.1:54324.

## Тестове

```bash
npm run lint && npm run typecheck
npm run test:unit                      # Vitest
npx supabase test db                   # pgTAP: права, резервации, карти, админ, журнал, 2FA кодове
npm run build && E2E_PORT=3000 npm run test:e2e   # Playwright срещу out/ и локалния Supabase
```

CI (`.github/workflows/ci.yml`) прави всичко това при всеки pull request.

## Сигурност накратко

- Таблиците са в схема `app` с RLS и без политики; браузърът стига само до функциите в `public`, всяка с изрични права (`20261212140600_grants.sql`).
- Админ функциите искат роля `admin` **и** сесия с въведен код от приложението (aal2).
- Пароли: поне 12 знака, проверка в Have I Been Pwned (k-anonymity), bcrypt в Supabase Auth.
- Сесия: изход след 30 минути без действие и най-късно след 8 часа (в браузъра и в базата чрез cron).
- Журнал: всяка стъпка при вход и всяка промяна; само добавяне, с верига от хешове, проверка и CSV експорт от админ панела.
- AI ботове: `robots.txt` и `noai` мета таг. Статичен хост не може да ги спира по User-Agent; данните зад вход са защитени от Supabase.
