-- Give or take admin rights from the admin panel.
-- Only a signed-in admin with 2FA (aal2) can call it, and only after typing their own
-- password again (a wrong password returns false). An admin cannot change their own role, so the studio always keeps at
-- least one admin; the last-admin check below is a second guard. Every attempt is logged.

create function public.admin_set_role(p_user uuid, p_role text, p_password text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := app.require_admin();
  old text;
  confirmed boolean;
begin
  if p_role not in ('customer', 'admin') then
    perform app.fail('validation', 'Невалидна роля.');
  end if;
  if p_user = me then
    perform app.fail('self', 'Не можете да променяте собствените си права. Помолете друг администратор.');
  end if;
  if not app.check_own_password(p_password) then
    -- Returned, not raised, so the failed attempt stays in the audit log.
    perform app.audit('admin.role.changed', 'user', p_user::text, jsonb_build_object('to', p_role), 'failure', 'wrong_password');
    return false;
  end if;
  -- One role change at a time, so two admins cannot remove each other at once.
  perform pg_advisory_xact_lock(hashtext('app.users.role'));
  select u.role, au.email_confirmed_at is not null into old, confirmed
  from app.users u join auth.users au on au.id = u.id where u.id = p_user for update of u;
  if old is null then
    perform app.fail('not_found', 'Клиентът не е намерен.');
  end if;
  if old = p_role then
    perform app.fail('unchanged', case when p_role = 'admin' then 'Този профил вече е администратор.' else 'Този профил не е администратор.' end);
  end if;
  if p_role = 'admin' and not confirmed then
    perform app.fail('unconfirmed', 'Профилът трябва първо да потвърди имейла си.');
  end if;
  if p_role = 'customer' and (select count(*) from app.users where role = 'admin') <= 1 then
    perform app.fail('last_admin', 'Това е последният администратор.');
  end if;
  update app.users set role = p_role, updated_at = now() where id = p_user;
  perform app.audit(case when p_role = 'admin' then 'admin.role.granted' else 'admin.role.revoked' end, 'user', p_user::text,
    jsonb_build_object('role', jsonb_build_object('from', old, 'to', p_role)));
  return true;
end $$;

revoke execute on function public.admin_set_role(uuid, text, text) from public, anon;
grant execute on function public.admin_set_role(uuid, text, text) to authenticated;
