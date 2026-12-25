-- =====================================================================
-- 019 · Xóa dữ liệu dự án, xóa tài khoản người dùng (v3.3)
--  1. project_purge(): chỉ Quản trị, phải gửi đúng mã dự án. Xóa cả phiếu đã ghi sổ và tháng đã khóa sổ.
--     p_mode = 'data': xóa phiếu kho, PO, quỹ, bàn giao, thẻ TS / CCDC, tiến độ, khóa sổ, Nhật ký của dự án;
--                      GIỮ dự án, vị trí, hạng mục, người được làm việc.
--     p_mode = 'all' : xóa thêm vị trí, hạng mục, kho dự án và chính dự án.
--     Luôn giữ: danh mục dùng chung, tài khoản, thẻ đã chuyển sang dự án khác, một dòng Nhật ký (ai xóa, lúc nào, bao nhiêu).
--     Chạy trọn gói trong một giao dịch: lỗi thì giữ nguyên tất cả.
--  2. Ảnh trên Storage do web dọn sau khi xóa số liệu: Quản trị được liệt kê và xóa file.
--     files_in_use(): ảnh trong thư mục dự án vẫn còn thẻ / phiếu nơi khác dùng → không xóa.
--  3. Xóa dự án (kể cả dự án chưa phát sinh): chỉ Quản trị (trước đây: người có tích Xóa).
--  4. user_delete(): xóa tài khoản đăng nhập và quyền; giữ lại tên để phiếu cũ, Nhật ký vẫn đọc được.
--     Tạo lại được tài khoản mới cùng email.
-- Dữ liệu cũ: không đổi. Hồ sơ người dùng (profiles) không còn bị xóa theo tài khoản đăng nhập.
-- Quay lại:
--   drop function public.project_purge(uuid, text, text), public.files_in_use(uuid), public.user_delete(uuid), public.project_drop(uuid), public.purging();
--   chạy lại audit_fill_project (018), project_delete (014), stock_lines_po_refresh (009);
--   drop policy files_admin_read on storage.objects; drop policy files_admin_delete on storage.objects;
--   delete from profiles where deleted_at is not null; alter table profiles drop column deleted_at,
--     add constraint profiles_id_fkey foreign key (id) references auth.users(id) on delete cascade;
--   (Dữ liệu dự án đã xóa thì không khôi phục được bằng cách này.)
-- =====================================================================

-- ---------- Chỉ mục cho khóa ngoại: xóa phiếu, PO, hạng mục không phải quét cả bảng ----------
create index if not exists stock_lines_voucher on public.stock_lines (voucher_id);
create index if not exists stock_lines_po_line on public.stock_lines (po_line_id);
create index if not exists stock_lines_wi on public.stock_lines (work_item_id);
create index if not exists stock_lines_zone on public.stock_lines (zone_id);
create index if not exists po_lines_po on public.po_lines (po_id);
create index if not exists po_lines_wi on public.po_lines (work_item_id);
create index if not exists po_lines_zone on public.po_lines (zone_id);
create index if not exists cash_vouchers_wi on public.cash_vouchers (work_item_id);
create index if not exists cash_vouchers_zone on public.cash_vouchers (zone_id);
create index if not exists progress_updates_zone on public.progress_updates (zone_id);

-- ---------- Đang xóa dữ liệu dự án: không ghi Nhật ký từng dòng, không tính lại trạng thái PO ----------
create or replace function public.purging() returns boolean language sql stable as $$
  select coalesce(current_setting('app.purge', true), '') = 'on'
$$;
create or replace function public.audit_fill_project() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if purging() then return null; end if;
  if new.action = 'renumber' then new.project_id := new.record_id::uuid;   -- đánh lại số: record_id là dự án
  elsif new.action <> 'purge' then new.project_id := coalesce(audit_project(new.table_name, new.new_data), audit_project(new.table_name, new.old_data)); end if;
  return new;
end $$;
create or replace function public.stock_lines_po_refresh() returns trigger
language plpgsql security definer set search_path = public as $$
declare po uuid; prev text := coalesce(current_setting('app.rpc', true), '');
begin
  if old.po_line_id is null or purging() then return null; end if;
  select po_id into po from po_lines where id = old.po_line_id;
  perform refresh_po_status(po);
  perform set_config('app.rpc', prev, true);
  return null;
end $$;

-- ---------- Bỏ khung dự án: hạng mục, vị trí, dự án, kho dự án (dùng chung cho 2 hàm xóa) ----------
create or replace function public.project_drop(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare wh uuid;
begin
  select warehouse_id into wh from projects where id = p_id;
  delete from work_items w using zones z where z.id = w.zone_id and z.project_id = p_id;
  -- Bỏ quan hệ cha – con trước khi xóa; đổi mã tạm vì tầng ở các tháp thường trùng mã (T1.T05, T2.T05)
  update zones set parent_id = null, code = id::text where project_id = p_id;
  delete from zones where project_id = p_id;
  delete from projects where id = p_id;
  delete from warehouses w where w.id = wh
    and not exists (select 1 from projects x where x.warehouse_id = w.id)
    and not exists (select 1 from stock_vouchers v where v.warehouse_id = w.id)
    and not exists (select 1 from pos o where o.source_wh_id = w.id);
end $$;
revoke execute on function public.project_drop(uuid) from public, anon, authenticated;

-- ---------- 1. Xóa dữ liệu dự án ----------
create or replace function public.project_purge(p_id uuid, p_mode text, p_code text) returns jsonb
language plpgsql security definer set search_path = public set statement_timeout = '180s' as $$
declare p projects; cnt jsonb; av uuid[]; own uuid[];
begin
  if not is_admin() then raise exception 'Chỉ Quản trị được xóa dữ liệu dự án'; end if;
  if p_mode is null or p_mode not in ('data', 'all') then raise exception 'Mức xóa không hợp lệ'; end if;
  select * into p from projects where id = p_id for update;
  if not found then raise exception 'Không tìm thấy dự án'; end if;
  if trim(coalesce(p_code, '')) <> p.code then raise exception 'Mã dự án gõ vào không đúng (cần gõ %)', p.code; end if;
  cnt := project_counts(p_id);
  perform set_config('app.rpc', 'on', true);
  perform set_config('app.purge', 'on', true);

  delete from stock_lines l using stock_vouchers v where v.id = l.voucher_id and v.project_id = p_id;
  delete from stock_vouchers where project_id = p_id;
  delete from po_lines l using pos o where o.id = l.po_id and o.project_id = p_id;
  delete from pos where project_id = p_id;
  delete from cash_vouchers where project_id = p_id;
  delete from progress_updates where project_id = p_id;

  -- Phiếu bàn giao và thẻ của dự án. Thẻ đang ở dự án khác / Tổng kho: giữ, chỉ bỏ liên kết tới phiếu đã xóa.
  select coalesce(array_agg(id), '{}') into av from asset_vouchers where project_id = p_id;
  select coalesce(array_agg(id), '{}') into own from assets where project_id = p_id;
  delete from asset_voucher_lines where voucher_id = any(av);
  delete from asset_vouchers where id = any(av);
  update assets set last_voucher_id = case when last_voucher_id = any(av) then null else last_voucher_id end,
                    created_voucher_id = case when created_voucher_id = any(av) then null else created_voucher_id end
   where not (id = any(own)) and (last_voucher_id = any(av) or created_voucher_id = any(av));
  -- Phiếu của dự án khác có nhắc tới thẻ sắp xóa: giữ lại mã thẻ dạng chữ để đọc được
  update asset_voucher_lines l set new_code = coalesce(l.new_code, a.code), note = concat_ws(' · ', nullif(l.note, ''), a.name),
         asset_id = case when l.asset_id = any(own) then null else l.asset_id end,
         split_asset_id = case when l.split_asset_id = any(own) then null else l.split_asset_id end
    from assets a where a.id = coalesce(case when l.asset_id = any(own) then l.asset_id end, l.split_asset_id)
     and (l.asset_id = any(own) or l.split_asset_id = any(own));
  update assets set parent_id = null where parent_id = any(own);
  delete from assets where id = any(own);

  delete from period_locks where project_id = p_id;
  -- Số phiếu đánh lại từ đầu
  delete from counters where key like 'S|' || p_id || '|%' or split_part(key, '-' || p.code || '-', 2) ~ '^\d{4}$';

  if p_mode = 'all' then
    update asset_vouchers set to_project_id = null where to_project_id = p_id;
    update assets set transit_to_project_id = null, status = 'TRONG_KHO' where transit_to_project_id = p_id;
    perform project_drop(p_id);
  end if;
  delete from audit_log where project_id = p_id;

  perform set_config('app.purge', 'off', true);
  insert into audit_log(table_name, record_id, action, old_data, project_id)
  values ('projects', p_id::text, 'purge', jsonb_build_object('code', p.code, 'name', p.name,
    'muc', case p_mode when 'all' then 'Xóa cả dự án' else 'Xóa số liệu, giữ vị trí – hạng mục' end, 'so_luong', cnt), p_id);
  return cnt;
end $$;

-- ---------- 2. Ảnh ----------
-- Ảnh nằm trong thư mục của dự án nhưng vẫn còn nơi dùng (thẻ đã chuyển sang dự án khác…)
create or replace function public.files_in_use(p_project uuid) returns setof text
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Chỉ Quản trị được dọn ảnh'; end if;
  return query select distinct f from (
    select unnest(images) f from assets union all select unnest(images) from stock_vouchers union all select unnest(images) from cash_vouchers
    union all select unnest(images) from asset_vouchers union all select unnest(images) from progress_updates
    union all select unnest(images) from items union all select unnest(attachments) from pos) x
  where f like p_project || '/%';
end $$;
do $$ begin
  if to_regclass('storage.objects') is not null then
    execute 'create policy files_admin_read on storage.objects for select to authenticated using (bucket_id = ''files'' and public.is_admin())';
    execute 'create policy files_admin_delete on storage.objects for delete to authenticated using (bucket_id = ''files'' and public.is_admin())';
  end if;
end $$;

-- ---------- 3. Xóa dự án chưa phát sinh: chỉ Quản trị ----------
create or replace function public.project_delete(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare p projects; used text[] := '{}';
begin
  select * into p from projects where id = p_id for update;
  if not found then raise exception 'Không tìm thấy dự án'; end if;
  if not is_admin() then raise exception 'Chỉ Quản trị có quyền xóa dự án'; end if;
  if exists (select 1 from pos where project_id = p_id) then used := used || 'PO'::text; end if;
  if exists (select 1 from stock_vouchers where project_id = p_id) then used := used || 'phiếu kho'::text; end if;
  if exists (select 1 from asset_vouchers where p_id in (project_id, to_project_id)) then used := used || 'phiếu bàn giao TS, CCDC'::text; end if;
  if exists (select 1 from assets where p_id in (project_id, transit_to_project_id)) then used := used || 'thẻ tài sản, CCDC'::text; end if;
  if exists (select 1 from cash_vouchers where project_id = p_id) then used := used || 'phiếu thu chi'::text; end if;
  if exists (select 1 from progress_updates where project_id = p_id) then used := used || 'tiến độ'::text; end if;
  if array_length(used, 1) > 0 then
    raise exception 'Dự án % đã phát sinh %. Muốn xóa hết thì vào Hệ thống → Dữ liệu → Xóa dữ liệu', p.code, array_to_string(used, ', ');
  end if;
  perform project_drop(p_id);
end $$;

-- ---------- 4. Xóa tài khoản ----------
alter table public.profiles add column if not exists deleted_at timestamptz;
alter table public.profiles drop constraint if exists profiles_id_fkey;   -- xóa tài khoản đăng nhập không kéo mất tên trên phiếu cũ

create or replace function public.user_delete(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare u profiles;
begin
  if not is_admin() then raise exception 'Chỉ Quản trị được xóa tài khoản'; end if;
  if p_id = auth.uid() then raise exception 'Không tự xóa tài khoản của mình'; end if;
  select * into u from profiles where id = p_id and deleted_at is null for update;
  if not found then raise exception 'Không tìm thấy tài khoản'; end if;
  delete from user_projects where user_id = p_id;
  delete from user_perms where user_id = p_id;
  delete from project_roles where user_id = p_id;
  update profiles set active = false, is_admin = false, must_change_password = false, deleted_at = now() where id = p_id;
  delete from auth.users where id = p_id;
  insert into audit_log(table_name, record_id, action, old_data)
  values ('auth_users', p_id::text, 'delete_user', jsonb_build_object('email', u.email, 'full_name', u.full_name));
end $$;

revoke execute on function public.project_purge(uuid, text, text), public.files_in_use(uuid), public.user_delete(uuid) from public, anon;
grant execute on function public.project_purge(uuid, text, text), public.files_in_use(uuid), public.user_delete(uuid) to authenticated;
