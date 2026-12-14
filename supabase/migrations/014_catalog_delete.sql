-- =====================================================================
-- 014 · Xóa danh mục, dự án, vị trí, hạng mục, PO (v2.5)
--  Nguyên tắc chung: CHƯA phát sinh ở phân hệ khác thì xóa được; ĐÃ phát sinh thì không xóa
--  (không còn "Ngừng dùng" trên giao diện; cột active giữ nguyên trong dữ liệu).
--  1. Phân hệ "Danh mục" và "Dự án, vị trí, hạng mục" có thêm dấu tích Xóa.
--     - Danh mục vật tư, ĐVT, tổ đội, lý do hủy, danh mục chi phí: cần tích Xóa ở Danh mục.
--       Người tạo mã vật tư tự xóa được mã của mình (giống phiếu Nháp).
--       Kho: vẫn chỉ Quản trị.
--     - Vị trí, hạng mục: trước đây dùng tích Sửa, nay cần tích Xóa ở "Dự án, vị trí, hạng mục".
--     - Dự án: ai có tích Xóa ở "Dự án, vị trí, hạng mục" của dự án đó (không riêng Quản trị),
--       qua hàm project_delete(): chỉ khi chưa có PO, phiếu kho, phiếu CCDC, thẻ tài sản, phiếu quỹ, tiến độ.
--       Xóa kèm vị trí, hạng mục, kho dự án (còn trống), khóa sổ, danh sách người được làm việc.
--  2. PO: trước đây chỉ xóa được PO Nháp. Nay xóa được PO mọi trạng thái nếu CHƯA có phiếu kho nào gắn PO.
--  Đã phát sinh → cơ sở dữ liệu chặn (khóa ngoại + kiểm tra), báo lỗi tiếng Việt.
--
--  3. Bỏ công tắc "Đang dùng" ở Danh mục vật tư, Danh mục khác, vị trí, hạng mục. Mục đang tắt được bật lại
--     (để không còn mục bị ẩn mà không bật lại được). Riêng vật tư: chỉ bật lại mã đã phát sinh;
--     mã đã gộp / tắt mà chưa phát sinh giữ Ngừng dùng (xóa được). Dự án vẫn giữ "Đang dùng" (dự án đã xong).
--
-- Chuyển dữ liệu cũ: ai đang có tích Sửa ở "Danh mục" hoặc "Dự án, vị trí, hạng mục" được tự tích thêm Xóa
--   (để không ai mất quyền xóa vị trí / hạng mục đang có). Quản trị nên rà lại.
--
-- Quay lại (rollback), chạy trong SQL Editor:
--   update public.user_perms set can_delete = false where module in ('catalog','zone');
--   drop policy p_del on public.items; drop policy p_del on public.units; drop policy p_del on public.crews;
--   drop policy p_del on public.cancel_reasons; drop policy p_del on public.expense_categories;
--   drop policy p_ins on public.zones; drop policy p_upd on public.zones; drop policy p_del on public.zones;
--   drop policy p_ins on public.work_items; drop policy p_upd on public.work_items; drop policy p_del on public.work_items;
--   rồi chạy lại 2 policy p_all của zones, work_items trong 010; chạy lại guard_po trong 001;
--   drop function public.project_delete(uuid);
--   Mục được bật lại ở bước 6: giá trị cũ nằm trong Nhật ký (audit_log, thao tác update, cột active).
-- =====================================================================

-- ---------- 1. Tự tích Xóa cho người đang có Sửa ----------
update public.user_perms set can_delete = true where module in ('catalog','zone') and can_edit and not can_delete;

-- ---------- 2. Danh mục ----------
drop policy if exists p_del on public.items;
create policy p_del on public.items for delete to authenticated
  using (perm_any('catalog','delete') or created_by = auth.uid());

do $$
declare t text;
begin
  foreach t in array array['units','crews','cancel_reasons','expense_categories'] loop
    execute format('drop policy if exists p_del on public.%I', t);
    execute format('create policy p_del on public.%I for delete to authenticated using (perm_any(''catalog'',''delete''))', t);
  end loop;
end $$;
-- warehouses: policy p_all (chỉ Quản trị) đã gồm xóa.

-- ---------- 3. Vị trí, hạng mục: tách Sửa / Xóa ----------
drop policy if exists p_all on public.zones;
drop policy if exists p_ins on public.zones;
drop policy if exists p_upd on public.zones;
drop policy if exists p_del on public.zones;
create policy p_ins on public.zones for insert to authenticated with check (has_perm(project_id, 'zone', 'edit'));
create policy p_upd on public.zones for update to authenticated using (has_perm(project_id, 'zone', 'edit')) with check (has_perm(project_id, 'zone', 'edit'));
create policy p_del on public.zones for delete to authenticated using (has_perm(project_id, 'zone', 'delete'));

drop policy if exists p_all on public.work_items;
drop policy if exists p_ins on public.work_items;
drop policy if exists p_upd on public.work_items;
drop policy if exists p_del on public.work_items;
create policy p_ins on public.work_items for insert to authenticated
  with check (exists (select 1 from zones z where z.id = zone_id and has_perm(z.project_id, 'zone', 'edit')));
create policy p_upd on public.work_items for update to authenticated
  using (exists (select 1 from zones z where z.id = zone_id and has_perm(z.project_id, 'zone', 'edit')))
  with check (exists (select 1 from zones z where z.id = zone_id and has_perm(z.project_id, 'zone', 'edit')));
create policy p_del on public.work_items for delete to authenticated
  using (exists (select 1 from zones z where z.id = zone_id and has_perm(z.project_id, 'zone', 'delete')));

-- ---------- 4. PO: xóa được khi chưa có phiếu kho ----------
create or replace function public.guard_po() returns trigger language plpgsql
security definer set search_path = public as $$
begin
  if public.via_rpc() then return coalesce(new, old); end if;
  if tg_op = 'INSERT' then
    new.status := 'draft';
    if new.no is null then new.no := next_no('PO', new.project_id, new.date); end if;
    if new.source_wh_id is null then select id into new.source_wh_id from warehouses where kind = 'central' order by code limit 1; end if;
  elsif tg_op = 'UPDATE' then
    if new.status <> old.status then raise exception 'Trạng thái PO đổi qua nút Gửi / Đóng'; end if;
    if old.status = 'closed' then raise exception 'PO đã đóng, không sửa được'; end if;
    if new.project_id <> old.project_id or new.no <> old.no then raise exception 'Không đổi được dự án hoặc số PO'; end if;
  else
    if exists (select 1 from stock_vouchers where po_id = old.id)
       or exists (select 1 from stock_lines l join po_lines pl on pl.id = l.po_line_id where pl.po_id = old.id) then
      raise exception 'PO % đã có phiếu kho, không xóa được. Hãy Đóng PO', old.no;
    end if;
  end if;
  return coalesce(new, old);
end $$;

-- Dòng PO bị xóa theo PO (cascade): không chặn vì PO đã đóng
create or replace function public.guard_po_lines() returns trigger language plpgsql
security definer set search_path = public as $$
declare st text;
begin
  if public.via_rpc() then return coalesce(new, old); end if;
  select status into st from pos where id = coalesce(new.po_id, old.po_id);
  if st = 'closed' and pg_trigger_depth() = 1 then raise exception 'PO đã đóng, không sửa được dòng'; end if;
  if tg_op <> 'DELETE' then
    if not exists (select 1 from items where id = new.item_id and kind = 'VT') then
      raise exception 'PO chỉ chọn được vật tư (không chọn CCDC / tài sản)';
    end if;
    if not exists (select 1 from work_items w where w.id = new.work_item_id and w.zone_id = new.zone_id) then
      raise exception 'Hạng mục không thuộc phân khu đã chọn';
    end if;
  end if;
  return coalesce(new, old);
end $$;

-- ---------- 5. Xóa dự án ----------
create or replace function public.project_delete(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare p projects; used text[] := '{}';
begin
  select * into p from projects where id = p_id for update;
  if not found then raise exception 'Không tìm thấy dự án'; end if;
  if not has_perm(p_id, 'zone', 'delete') then raise exception 'Bạn không có quyền Xóa ở "Dự án, vị trí, hạng mục" của dự án này'; end if;
  if exists (select 1 from pos where project_id = p_id) then used := used || 'PO'::text; end if;
  if exists (select 1 from stock_vouchers where project_id = p_id) then used := used || 'phiếu kho'::text; end if;
  if exists (select 1 from asset_vouchers where p_id in (project_id, to_project_id)) then used := used || 'phiếu bàn giao TS, CCDC'::text; end if;
  if exists (select 1 from assets where p_id in (project_id, transit_to_project_id)) then used := used || 'thẻ tài sản, CCDC'::text; end if;
  if exists (select 1 from cash_vouchers where project_id = p_id) then used := used || 'phiếu thu chi'::text; end if;
  if exists (select 1 from progress_updates where project_id = p_id) then used := used || 'tiến độ'::text; end if;
  if array_length(used, 1) > 0 then
    raise exception 'Dự án % đã phát sinh % nên không xóa được', p.code, array_to_string(used, ', ');
  end if;
  delete from work_items where zone_id in (select id from zones where project_id = p_id);
  update zones set parent_id = null where project_id = p_id and parent_id is not null;
  delete from zones where project_id = p_id;
  delete from projects where id = p_id;
  delete from warehouses w where w.id = p.warehouse_id
    and not exists (select 1 from projects x where x.warehouse_id = w.id)
    and not exists (select 1 from stock_vouchers v where v.warehouse_id = w.id)
    and not exists (select 1 from pos o where o.source_wh_id = w.id);
end $$;

-- ---------- 6. Bật lại mục đang Ngừng dùng (bỏ công tắc Đang dùng) ----------
update public.units set active = true where not active;
update public.crews set active = true where not active;
update public.cancel_reasons set active = true where not active;
update public.expense_categories set active = true where not active;
update public.warehouses set active = true where not active;
update public.zones set active = true where not active;
update public.work_items set active = true where not active;
update public.items i set active = true where not i.active and i.kind = 'VT' and (
  exists (select 1 from po_lines where item_id = i.id) or exists (select 1 from stock_lines where item_id = i.id)
  or exists (select 1 from assets where item_id = i.id));
