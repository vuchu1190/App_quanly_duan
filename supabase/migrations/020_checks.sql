-- =====================================================================
-- 020 · Sửa lỗi sau đợt test 30/12/2026 (v3.4)
--  1. PO tự tính lại trạng thái khi thêm / sửa khối lượng / xóa dòng PO.
--     Ví dụ: PO 20 m² đã cấp đủ, tăng lên 100 m² → về "Đang cấp" (trước đây vẫn "Đã cấp đủ").
--  2. Đổi KL thiết kế của hạng mục → tính lại % các lần cập nhật tiến độ có nhập khối lượng.
--     Ví dụ: làm 500 / 1.000 m² = 50%; sửa thiết kế còn 500 m² → 100%.
--  3. Chặn lẫn dự án: PO, phiếu kho, phiếu quỹ chỉ dùng hạng mục, kho, PO của chính dự án đó.
--  4. voucher_save: header có updated_at (lúc mở phiếu) mà phiếu đã đổi sau đó → báo lỗi, không ghi đè.
--     Bản web cũ không gửi updated_at thì chạy như trước.
--  5. Tháng đã khóa sổ: không thêm / sửa / xóa cập nhật tiến độ (đính thêm ảnh vẫn được). PO không bị khóa.
-- Quyền: không đổi.
-- Dữ liệu cũ: chạy file này tự tính lại trạng thái PO (mục 1) và % tiến độ (mục 2). Phiếu cũ đang lẫn dự án (nếu có)
--   giữ nguyên, chỉ chặn từ lần ghi sau. Muốn biết có phiếu nào lẫn không, chạy trước câu CHỈ ĐỌC này:
--     select 'phiếu kho' loai, v.no, v.date from stock_lines l join stock_vouchers v on v.id = l.voucher_id join zones z on z.id = l.zone_id where z.project_id <> v.project_id
--     union all select 'PO', o.no, o.date from po_lines l join pos o on o.id = l.po_id join zones z on z.id = l.zone_id where z.project_id <> o.project_id
--     union all select 'phiếu quỹ', c.no, c.date from cash_vouchers c join zones z on z.id = c.zone_id where z.project_id <> c.project_id
--     union all select 'phiếu kho (sai kho)', v.no, v.date from stock_vouchers v join projects p on p.id = v.project_id join warehouses w on w.id = v.warehouse_id
--       where v.warehouse_id is distinct from p.warehouse_id and w.project_id is distinct from v.project_id;
-- Quay lại: drop trigger t_po_refresh on po_lines; drop trigger t_design on work_items; drop trigger t_lock on progress_updates;
--   drop trigger t_same_project on stock_vouchers, stock_lines, po_lines, cash_vouchers (mỗi bảng một lệnh);
--   drop function po_lines_refresh(), work_item_design(), progress_lock(), same_project();
--   chạy lại refresh_po_status (001), progress_check (004), voucher_save (015).
-- =====================================================================

-- ---------- 1. Trạng thái PO ----------
-- Như 001, thêm: chỉ ghi khi trạng thái thật sự đổi (đỡ rác Nhật ký) và trả lại cờ app.rpc như trước khi gọi
create or replace function public.refresh_po_status(p_po uuid) returns void
language plpgsql security definer set search_path = public as $$
declare st text; has_in boolean; all_done boolean; nst text; prev text := coalesce(current_setting('app.rpc', true), '');
begin
  if p_po is null then return; end if;
  select status into st from pos where id = p_po;
  if st is null or st not in ('sent','supplying','done') then return; end if;
  select bool_or(received > 0), bool_and(supplied >= qty) into has_in, all_done from po_line_progress where po_id = p_po;
  nst := case when coalesce(all_done, false) and coalesce(has_in, false) then 'done'
              when coalesce(has_in, false) then 'supplying' else 'sent' end;
  if nst = st then return; end if;
  perform set_config('app.rpc', 'on', true);
  update pos set status = nst where id = p_po;
  perform set_config('app.rpc', prev, true);
end $$;

create or replace function public.po_lines_refresh() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.via_rpc() then return null; end if;      -- đang xóa dữ liệu dự án (019)
  perform refresh_po_status(case when tg_op = 'DELETE' then old.po_id else new.po_id end);
  return null;
end $$;
drop trigger if exists t_po_refresh on public.po_lines;
create trigger t_po_refresh after insert or delete or update of qty on public.po_lines for each row execute function public.po_lines_refresh();

-- ---------- 2. % tiến độ theo KL thiết kế ----------
-- Như 004, thêm chặn trên 99.999,99 (KL thiết kế gõ nhầm quá nhỏ không làm vỡ phép ghi)
create or replace function public.progress_check() returns trigger
language plpgsql security definer set search_path = public as $$
declare dq numeric; zp uuid;
begin
  select w.design_qty, z.project_id into dq, zp
  from work_items w join zones z on z.id = w.zone_id
  where w.id = new.work_item_id and w.zone_id = new.zone_id;
  if zp is null then raise exception 'Hạng mục không thuộc phân khu đã chọn'; end if;
  if zp <> new.project_id then raise exception 'Phân khu không thuộc dự án'; end if;
  if new.date > current_date + 1 then raise exception 'Ngày cập nhật không được ở tương lai'; end if;
  if coalesce(dq, 0) > 0 then
    if new.qty_done is null then raise exception 'Nhập khối lượng lũy kế đã làm xong'; end if;
    new.pct := least(round(new.qty_done / dq * 100, 2), 99999.99);
  elsif new.pct is null then
    raise exception 'Hạng mục chưa có khối lượng thiết kế, hãy nhập %% hoàn thành';
  end if;
  if new.pct > 100 and coalesce(dq, 0) = 0 then raise exception '%% hoàn thành tối đa 100'; end if;
  return new;
end $$;

create or replace function public.work_item_design() returns trigger
language plpgsql security definer set search_path = public as $$
declare prev text := coalesce(current_setting('app.rpc', true), '');
begin
  if new.design_qty is not distinct from old.design_qty or coalesce(new.design_qty, 0) <= 0 then return null; end if;
  perform set_config('app.rpc', 'on', true);          -- tháng đã khóa sổ vẫn tính lại % (khối lượng không đổi)
  update progress_updates set qty_done = qty_done where work_item_id = new.id and qty_done is not null;   -- t_check tính lại pct
  perform set_config('app.rpc', prev, true);
  return null;
end $$;
drop trigger if exists t_design on public.work_items;
create trigger t_design after update of design_qty on public.work_items for each row execute function public.work_item_design();

-- ---------- 3. Không lẫn dự án ----------
create or replace function public.same_project() returns trigger
language plpgsql security definer set search_path = public as $$
declare p uuid;
begin
  if tg_table_name = 'stock_vouchers' then
    if not exists (select 1 from projects x where x.id = new.project_id and x.warehouse_id = new.warehouse_id)
       and not exists (select 1 from warehouses w where w.id = new.warehouse_id and w.project_id = new.project_id) then
      raise exception 'Kho không thuộc dự án của phiếu';
    end if;
    if new.po_id is not null and not exists (select 1 from pos where id = new.po_id and project_id = new.project_id) then
      raise exception 'PO không thuộc dự án của phiếu';
    end if;
    return new;
  end if;
  if new.zone_id is null then
    if new.work_item_id is not null then raise exception 'Hạng mục phải đi kèm vị trí'; end if;
    return new;
  end if;
  if tg_table_name = 'cash_vouchers' then p := new.project_id;
  elsif tg_table_name = 'po_lines' then select project_id into p from pos where id = new.po_id;
  else select project_id into p from stock_vouchers where id = new.voucher_id; end if;
  if not exists (select 1 from zones where id = new.zone_id and project_id = p) then
    raise exception 'Vị trí – hạng mục không thuộc dự án này';
  end if;
  if new.work_item_id is not null and not exists (select 1 from work_items where id = new.work_item_id and zone_id = new.zone_id) then
    raise exception 'Hạng mục không thuộc vị trí đã chọn';
  end if;
  return new;
end $$;
drop trigger if exists t_same_project on public.stock_vouchers;
drop trigger if exists t_same_project on public.stock_lines;
drop trigger if exists t_same_project on public.po_lines;
drop trigger if exists t_same_project on public.cash_vouchers;
create trigger t_same_project before insert or update of project_id, warehouse_id, po_id on public.stock_vouchers for each row execute function public.same_project();
create trigger t_same_project before insert or update of voucher_id, zone_id, work_item_id on public.stock_lines for each row execute function public.same_project();
create trigger t_same_project before insert or update of po_id, zone_id, work_item_id on public.po_lines for each row execute function public.same_project();
create trigger t_same_project before insert or update of project_id, zone_id, work_item_id on public.cash_vouchers for each row execute function public.same_project();

-- ---------- 5. Khóa sổ gồm cả tiến độ ----------
create or replace function public.progress_lock() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.via_rpc() then return coalesce(new, old); end if;      -- tính lại % (mục 2), xóa dữ liệu dự án (019)
  if tg_op = 'UPDATE' and new.date = old.date and new.qty_done is not distinct from old.qty_done and new.pct is not distinct from old.pct
     and new.work_item_id = old.work_item_id and new.note is not distinct from old.note then return new; end if;   -- chỉ đính ảnh
  if tg_op <> 'INSERT' then perform assert_open(old.project_id, old.date); end if;
  if tg_op <> 'DELETE' then perform assert_open(new.project_id, new.date); end if;
  return coalesce(new, old);
end $$;
drop trigger if exists t_lock on public.progress_updates;
create trigger t_lock before insert or update or delete on public.progress_updates for each row execute function public.progress_lock();

-- ---------- 4. Hai người cùng sửa một phiếu (chép từ 015, thêm kiểm updated_at) ----------
create or replace function public.voucher_save(p_kind text, p_id uuid, p_header jsonb, p_lines jsonb, p_post boolean)
returns jsonb language plpgsql set search_path = public as $$
declare
  vt text; lt text; fn text; cols text; lcols text;
  vid uuid := p_id; old_status text; old_date date; new_date date; st text; ls jsonb; old_upd timestamptz;
begin
  case p_kind
    when 'stock' then vt := 'stock_vouchers'; lt := 'stock_lines'; fn := 'stock_action';
    when 'cash'  then vt := 'cash_vouchers';  lt := null;          fn := 'cash_action';
    when 'asset' then vt := 'asset_vouchers'; lt := 'asset_voucher_lines'; fn := 'asset_action';
    else raise exception 'Loại phiếu không hợp lệ: %', p_kind;
  end case;

  -- Cột được phép ghi từ web: cột thật của bảng có trong header, trừ cột do hệ thống quản lý
  select string_agg(quote_ident(c.column_name), ',') into cols
  from information_schema.columns c
  where c.table_schema = 'public' and c.table_name = vt and p_header ? c.column_name
    and c.column_name not in ('id','no','no_history','status','posted_at','posted_by','approved_by','submitted_at',
                              'reject_reason','created_by','created_at','updated_by','updated_at');
  if cols is null then raise exception 'Phiếu chưa có thông tin'; end if;

  if vid is not null then
    execute format('select status, date, updated_at from %I where id = $1', vt) into old_status, old_date, old_upd using vid;
    if old_status is null then raise exception 'Không tìm thấy phiếu'; end if;
    if old_status = 'cancelled' then raise exception 'Phiếu đã hủy không sửa được'; end if;
    if p_header->>'updated_at' is not null and (p_header->>'updated_at')::timestamptz is distinct from old_upd then
      raise exception 'Phiếu vừa được người khác sửa. Bấm Esc rồi mở lại phiếu để xem nội dung mới';
    end if;
    new_date := coalesce((p_header->>'date')::date, old_date);
    if extract(year from new_date) <> extract(year from old_date) then
      raise exception 'Không đổi được ngày phiếu sang năm khác (phiếu thuộc năm %)', extract(year from old_date);
    end if;
    if old_status = 'posted' then
      execute format('select %I($1, ''unpost'', null)', fn) using vid;
      perform set_config('app.rpc', 'off', true);   -- các bước sau lại qua đủ kiểm tra của trigger
    end if;
    execute format('update %I set (%s) = (select %s from jsonb_populate_record(null::%I, $1)) where id = $2', vt, cols, cols, vt)
      using p_header, vid;
  else
    execute format('insert into %I (%s) select %s from jsonb_populate_record(null::%I, $1) returning id', vt, cols, cols, vt)
      into vid using p_header;
  end if;

  if lt is not null then
    execute format('delete from %I where voucher_id = $1', lt) using vid;
    select coalesce(jsonb_agg(e || jsonb_build_object('voucher_id', vid)), '[]') into ls from jsonb_array_elements(coalesce(p_lines, '[]')) e;
    if jsonb_array_length(ls) > 0 then
      select string_agg(quote_ident(c.column_name), ',') into lcols
      from information_schema.columns c
      where c.table_schema = 'public' and c.table_name = lt and c.column_name not in ('id','prev','split_asset_id')
        and exists (select 1 from jsonb_array_elements(ls) e where e ? c.column_name);
      execute format('insert into %I (%s) select %s from jsonb_populate_recordset(null::%I, $1)', lt, lcols, lcols, lt) using ls;
    end if;
  end if;

  if p_post then
    execute format('select %I($1, ''submit'', null)', fn) using vid;
    perform set_config('app.rpc', 'off', true);
  end if;
  execute format('select status from %I where id = $1', vt) into st using vid;
  return jsonb_build_object('id', vid, 'status', st);
end $$;

grant execute on function public.voucher_save(text, uuid, jsonb, jsonb, boolean) to authenticated;

-- ---------- Tính lại dữ liệu đang có ----------
select public.refresh_po_status(id) from public.pos where status in ('sent','supplying','done');
select set_config('app.rpc', 'on', true);
update public.progress_updates u set qty_done = u.qty_done from public.work_items w
 where w.id = u.work_item_id and w.design_qty > 0 and u.qty_done is not null and u.pct is distinct from least(round(u.qty_done / w.design_qty * 100, 2), 99999.99);
select set_config('app.rpc', 'off', true);
