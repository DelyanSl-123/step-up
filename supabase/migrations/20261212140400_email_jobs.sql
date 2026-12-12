-- E-mails and scheduled jobs, all inside Supabase (there is no server of our own).
--   * E-mails wait in app.email_outbox. Every minute pg_cron sends them through the
--     Resend API with pg_net. The API key lives in Supabase Vault (secret "resend_api_key");
--     until it is set, e-mails simply wait (nothing is lost).
--   * Hourly: reminders for classes in the next 24 hours.
--   * Every 5 minutes: devices idle for 30 minutes or signed in for over 8 hours are signed out.
--   * Daily: expire visit cards, clean up rate limits and old audit rows (365 days).

create extension if not exists pg_net;
create extension if not exists pg_cron;

create function app.esc(s text) returns text
language sql immutable set search_path = '' as $$
  select replace(replace(replace(replace(replace(coalesce(s, ''), '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), '"', '&quot;'), '''', '&#39;')
$$;

-- subject, html and text of one e-mail. Values from the payload are always escaped.
create function app.render_email(p_template text, p jsonb, out subject text, out html text, out body_text text)
language plpgsql stable set search_path = '' as $$
declare
  site text := rtrim(coalesce(app.setting('site_url'), ''), '/');
  title text;
  lines text[];
  cta_label text;
  cta_url text;
  when_line text := app.esc(p ->> 'className') || ' – ' || app.esc(p ->> 'date') || ' от ' || app.esc(p ->> 'time') || ' ч.'
    || case when p ->> 'room' is not null then ', ' || app.esc(p ->> 'room') else '' end;
begin
  case p_template
    when 'booking_confirmed' then
      subject := 'Записахте се: ' || (p ->> 'className'); title := 'Мястото ви е запазено';
      lines := array[when_line,
        case when p ->> 'paidWith' is not null then 'Ползва се посещение от: ' || app.esc(p ->> 'paidWith') || '.' else 'Плащането е на място в студиото.' end,
        'Ако не можете да дойдете, откажете поне 12 часа по-рано от профила си.'];
      cta_label := 'Моите резервации'; cta_url := site || '/profil/';
    when 'booking_waitlisted' then
      subject := 'Списък на чакащи: ' || (p ->> 'className'); title := 'Вие сте в списъка на чакащи';
      lines := array[when_line, 'Позиция: ' || app.esc(p ->> 'position') || '. Ако се освободи място, ще ви запишем автоматично и ще ви изпратим имейл.'];
      cta_label := 'Моите резервации'; cta_url := site || '/profil/';
    when 'booking_promoted' then
      subject := 'Освободи се място: ' || (p ->> 'className'); title := 'Имате място!';
      lines := array[when_line, 'Освободи се място и ви записахме автоматично от списъка на чакащи. Ако не можете да дойдете, откажете от профила си.'];
      cta_label := 'Моите резервации'; cta_url := site || '/profil/';
    when 'booking_cancelled' then
      subject := 'Отказана резервация: ' || (p ->> 'className'); title := 'Резервацията е отказана';
      lines := array[when_line] || case when (p ->> 'refunded')::boolean then array['Посещението е върнато в картата ви.']
        when (p ->> 'late')::boolean then array['Отказът е по-малко от 12 часа преди началото, затова посещението се отчита.'] else '{}'::text[] end;
    when 'session_cancelled' then
      subject := 'Отменен клас: ' || (p ->> 'className'); title := 'Класът е отменен';
      lines := array[when_line, 'Съжаляваме, студиото отмени този час. Ако сте ползвали карта, посещението е върнато.']
        || case when p ->> 'note' is not null then array['Бележка: ' || app.esc(p ->> 'note')] else '{}'::text[] end;
      cta_label := 'Избери друг час'; cta_url := site || '/grafik/';
    when 'booking_reminder' then
      subject := 'Напомняне: ' || (p ->> 'className') || ' утре'; title := 'Ще се видим скоро!';
      lines := array[when_line, 'Носете удобни дрехи и вода.'];
      cta_label := 'Моите резервации'; cta_url := site || '/profil/';
    when 'membership_requested' then
      subject := 'Заявка за ' || (p ->> 'planName'); title := 'Получихме заявката ви';
      lines := array['Карта: ' || app.esc(p ->> 'planName') || ' – ' || app.esc(p ->> 'price') || '.', 'Платете на рецепцията в студиото и ще я активираме веднага.'];
    when 'membership_activated' then
      subject := 'Картата ви е активна: ' || (p ->> 'planName'); title := 'Картата е активна';
      lines := array[app.esc(p ->> 'planName') || ' е активна от ' || app.esc(p ->> 'startsOn') || ' до ' || app.esc(p ->> 'endsOn') || '.'];
      cta_label := 'Запиши се за клас'; cta_url := site || '/grafik/';
    when 'contact_message' then
      subject := 'Ново съобщение от сайта: ' || coalesce(p ->> 'topic', 'obshto'); title := 'Ново съобщение';
      lines := array['От: ' || app.esc(p ->> 'name') || ' &lt;' || app.esc(p ->> 'email') || '&gt; ' || app.esc(p ->> 'phone'),
        replace(app.esc(p ->> 'message'), E'\n', '<br>')];
    else
      raise exception 'unknown e-mail template %', p_template;
  end case;
  html := '<!doctype html><html lang="bg"><body style="margin:0;background:#fbfaff;font-family:Arial,sans-serif">'
    || '<div style="max-width:560px;margin:0 auto;padding:32px 24px">'
    || '<div style="background:#3b2a7a;color:#fff;border-radius:24px 24px 0 0;padding:24px;font-size:22px;font-weight:700">Step Up with Plamy</div>'
    || '<div style="background:#fff;border-radius:0 0 24px 24px;padding:28px 24px;border:1px solid #ecebfc">'
    || '<h1 style="font-size:22px;margin:0 0 16px;color:#211848">' || app.esc(title) || '</h1>'
    || (select string_agg('<p style="margin:0 0 14px;font-size:16px;line-height:1.55;color:#1b1735">' || l || '</p>', '') from unnest(lines) l)
    || case when cta_url is not null and site <> '' then '<p style="margin:24px 0"><a href="' || app.esc(cta_url)
      || '" style="background:#2dc86f;color:#0a4a29;font-weight:700;padding:14px 24px;border-radius:999px;text-decoration:none;display:inline-block">'
      || app.esc(cta_label) || '</a></p>' else '' end
    || '</div><p style="font-size:12px;color:#6e6a88;margin-top:16px">Получавате този имейл, защото имате профил в Step Up with Plamy.</p></div></body></html>';
  body_text := title || E'\n\n' || regexp_replace(array_to_string(lines, E'\n'), '<[^>]+>', '', 'g')
    || case when cta_url is not null and site <> '' then E'\n\n' || cta_label || ': ' || cta_url else '' end;
  body_text := replace(replace(replace(replace(body_text, '&lt;', '<'), '&gt;', '>'), '&quot;', '"'), '&amp;', '&');
end $$;

-- Sends up to 50 waiting e-mails and records the answers of earlier ones.
create function app.process_outbox() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  api_key text;
  sender text := coalesce(app.setting('email_from'), 'Step Up with Plamy <onboarding@resend.dev>');
  e record;
  r record;
  rendered record;
  rid bigint;
  queued int := 0;
  done int := 0;
begin
  -- 1) answers to earlier requests
  for e in select id, request_id, attempts from app.email_outbox where status = 'sending' for update skip locked loop
    select status_code, error_msg, timed_out into r from net._http_response where id = e.request_id;
    if not found then
      continue; -- not answered yet
    end if;
    if r.status_code between 200 and 299 then
      update app.email_outbox set status = 'sent', sent_at = now(), last_error = null where id = e.id;
      done := done + 1;
    else
      update app.email_outbox set
        status = case when e.attempts >= 5 then 'failed' else 'pending' end,
        send_after = now() + make_interval(mins => 5 * e.attempts),
        last_error = left(coalesce(r.status_code::text, '') || ' ' || coalesce(r.error_msg, ''), 300)
      where id = e.id;
    end if;
  end loop;

  -- 2) new e-mails
  select decrypted_secret into api_key from vault.decrypted_secrets where name = 'resend_api_key' limit 1;
  if api_key is null or api_key = '' then
    return jsonb_build_object('queued', 0, 'sent', done, 'note', 'resend_api_key is not set in Vault');
  end if;
  for e in select * from app.email_outbox where status = 'pending' and send_after <= now() order by id limit 50 for update skip locked loop
    begin
      select * into rendered from app.render_email(e.template, e.payload);
      select net.http_post(
        url := 'https://api.resend.com/emails',
        headers := jsonb_build_object('Authorization', 'Bearer ' || api_key, 'Content-Type', 'application/json'),
        body := jsonb_build_object('from', sender, 'to', jsonb_build_array(e.to_email), 'subject', rendered.subject,
          'html', rendered.html, 'text', rendered.body_text),
        timeout_milliseconds := 10000) into rid;
      update app.email_outbox set status = 'sending', attempts = attempts + 1, request_id = rid where id = e.id;
      queued := queued + 1;
    exception when others then
      update app.email_outbox set status = 'failed', attempts = attempts + 1, last_error = left(sqlerrm, 300) where id = e.id;
    end;
  end loop;
  return jsonb_build_object('queued', queued, 'sent', done);
end $$;

-- Reminders for classes starting in 2–24 hours.
create function app.send_reminders() returns int
language plpgsql security definer set search_path = '' as $$
declare d record; n int := 0;
begin
  for d in
    select b.id, u.email, s as sess from app.bookings b
    join app.users u on u.id = b.user_id
    join app.class_sessions s on s.id = b.session_id
    where b.status = 'confirmed' and b.reminder_sent_at is null and s.status = 'scheduled'
      and s.starts_at > now() + interval '2 hours' and s.starts_at <= now() + interval '24 hours'
    for update of b skip locked
  loop
    perform app.enqueue_email(d.email, 'booking_reminder', app.session_email(d.sess));
    update app.bookings set reminder_sent_at = now() where id = d.id;
    n := n + 1;
  end loop;
  return n;
end $$;

-- 30 minutes without activity or 8 hours in total = signed out on the server too.
-- (The site also signs out after 30 minutes without clicks or typing.)
create function app.end_idle_sessions() returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  delete from auth.sessions
  where coalesce(refreshed_at, updated_at, created_at) < now() - interval '30 minutes'
     or created_at < now() - interval '8 hours'
     or (not_after is not null and not_after < now());
  get diagnostics n = row_count;
  return n;
end $$;

create function app.daily_maintenance() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare expired int; purged int; hits int; mails int;
begin
  expired := app.expire_memberships();
  delete from app.rate_limit_hits where at < now() - interval '2 days';
  get diagnostics hits = row_count;
  delete from app.email_outbox where status in ('sent', 'failed') and created_at < now() - interval '90 days';
  get diagnostics mails = row_count;
  perform set_config('app.audit_purge', 'on', true);
  delete from app.audit_log where at < now() - interval '365 days';
  get diagnostics purged = row_count;
  perform set_config('app.audit_purge', 'off', true);
  perform app.audit('system.maintenance.daily', null, null,
    jsonb_build_object('expired', expired, 'audit_purged', purged, 'rate_hits', hits, 'emails', mails), 'success', null, 'system', null);
  return jsonb_build_object('expired', expired, 'audit_purged', purged);
end $$;

-- Schedule (UTC). Re-running the migration replaces jobs with the same name.
select cron.schedule('step-up-emails', '* * * * *', 'select app.process_outbox()');
select cron.schedule('step-up-idle-sessions', '*/5 * * * *', 'select app.end_idle_sessions()');
select cron.schedule('step-up-reminders', '7 * * * *', 'select app.send_reminders()');
select cron.schedule('step-up-daily', '17 2 * * *', 'select app.daily_maintenance()');
