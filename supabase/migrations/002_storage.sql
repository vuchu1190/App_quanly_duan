-- Kho lưu ảnh / file đính kèm (riêng tư, xem qua link có hạn)
insert into storage.buckets (id, name, public) values ('files', 'files', false)
on conflict (id) do nothing;

-- Đường dẫn file: <project_id>/<tên file>. Ai thuộc dự án thì xem / tải lên được.
-- Ảnh danh mục dùng thư mục "catalog", ai đăng nhập cũng xem được.
create or replace function public.can_use_folder(folder text) returns boolean
language sql stable security definer set search_path = public as $$
  select folder = 'catalog' or exists (select 1 from projects p where p.id::text = folder and public.in_project(p.id))
$$;

create policy files_read on storage.objects for select to authenticated
  using (bucket_id = 'files' and public.can_use_folder((storage.foldername(name))[1]));
create policy files_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'files' and public.can_use_folder((storage.foldername(name))[1]));
