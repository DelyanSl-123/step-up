-- Photos and short videos: public bucket "media". Everyone can view; only an admin
-- with 2FA (public.is_admin()) can upload, replace or delete. Size and types are
-- limited by the bucket itself.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('media', 'media', true, 6 * 1024 * 1024, array['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'video/mp4'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create policy "media: admin uploads" on storage.objects for insert to authenticated
  with check (bucket_id = 'media' and public.is_admin()
    and name ~ '^(gallery|instructors|events)/[0-9]{4}-[0-9]{2}/[a-f0-9]{24}\.(jpg|png|webp|avif|mp4)$');
create policy "media: admin updates" on storage.objects for update to authenticated
  using (bucket_id = 'media' and public.is_admin());
create policy "media: admin deletes" on storage.objects for delete to authenticated
  using (bucket_id = 'media' and public.is_admin());
-- Listing the bucket is not needed by the site (files are opened by their public URL).
create policy "media: admin lists" on storage.objects for select to authenticated
  using (bucket_id = 'media' and public.is_admin());
