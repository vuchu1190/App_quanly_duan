-- =====================================================================
-- 009 · Quy tắc phiếu kho mới (v2.3)
--  1. PO không bắt buộc: phiếu Nhập kho / Trả kho tổng ghi sổ được khi không chọn PO.
--     Dòng không gắn PO không tính vào % cấp của PO (báo cáo Tiến độ cấp hàng gom vào nhóm "Ngoài PO").
--  2. Cho phép tồn kho âm: ghi sổ, bỏ ghi sổ, xóa phiếu không còn bị chặn vì thiếu tồn.
--     Web cảnh báo trước khi làm. Tồn quỹ tiền mặt vẫn không cho âm (không đổi).
--  3. Xóa phiếu kho Đã ghi sổ: được, khi tháng chưa khóa sổ. Ai xóa: người lập hoặc Quản trị (như cũ).
--     Phiếu Chờ duyệt phải Rút lại trước. Mọi lần xóa đều ghi vào Nhật ký (audit_log, có nội dung phiếu).
--  4. Tháng đã khóa sổ: không xóa được phiếu nào (trước đây chỉ chặn tạo / sửa).
--  5. Xóa phiếu nhập có gắn PO: trạng thái PO tự tính lại.
-- Dữ liệu cũ: không đổi gì.
-- Quay lại: chạy lại stock_action trong 003_images_optional.sql, guard_voucher trong 006_voucher_delete.sql,
--   assert_stock_ok trong 001_schema.sql, rồi:
--   drop trigger if exists t_po_refresh on public.stock_lines; drop function if exists public.stock_lines_po_refresh();
-- =====================================================================

-- 2. Tồn âm: không chặn nữa (giữ tên hàm để chỗ nào đang gọi vẫn chạy)
create or replace function public.assert_stock_ok(wh uuid, itm uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  return;
end $$;

-- 1 + 2. Thao tác phiếu kho
create or replace function public.stock_action(p_id uuid, p_action text, p_reason text default null) returns text
language plpgsql security definer set search_path = public as $$
declare
  v stock_vouchers; uid uuid := auth.uid(); needs boolean; r record; n int;
begin
  perform set_config('app.rpc', 'on', true);
  select * into v from stock_vouchers where id = p_id for update;
  if not found then raise exception 'Không tìm thấy phiếu'; end if;
  if not in_project(v.project_id) then raise exception 'Bạn không có quyền ở dự án này'; end if;
  needs := v.type in ('XH','TT');

  if p_action = 'submit' then
    if v.status <> 'draft' then raise exception 'Phiếu không ở trạng thái Nháp'; end if;
    if v.type = 'DK' then
      if not is_admin() then raise exception 'Chỉ Quản trị được ghi sổ tồn đầu kỳ'; end if;
    elsif not has_role(v.project_id, array['CBKT']) then raise exception 'Chỉ CBKT được ghi sổ phiếu kho'; end if;
    perform assert_open(v.project_id, v.date);
    select count(*) into n from stock_lines where voucher_id = v.id;
    if n = 0 then raise exception 'Phiếu chưa có dòng vật tư'; end if;
    if exists (select 1 from stock_lines l join items i on i.id = l.item_id where l.voucher_id = v.id and i.kind <> 'VT') then
      raise exception 'Phiếu kho chỉ dùng cho vật tư';
    end if;
    if v.type = 'NK' then
      -- 009: PO không bắt buộc. Có chọn PO thì PO phải hợp lệ; dòng nào gắn dòng PO thì phải đúng PO đó.
      if v.po_id is not null and not exists (select 1 from pos where id = v.po_id and project_id = v.project_id and status in ('sent','supplying','done')) then
        raise exception 'PO chưa gửi Tổng kho, đã đóng hoặc không thuộc dự án';
      end if;
      if v.po_id is null then
        update stock_lines set po_line_id = null where voucher_id = v.id;
      end if;
      if exists (select 1 from stock_lines l where l.voucher_id = v.id and l.po_line_id is not null and
                 not exists (select 1 from po_lines pl where pl.id = l.po_line_id and pl.po_id = v.po_id and pl.item_id = l.item_id)) then
        raise exception 'Dòng gắn PO phải đúng dòng của PO đã chọn và đúng vật tư';
      end if;
      update stock_lines l set zone_id = pl.zone_id, work_item_id = pl.work_item_id
        from po_lines pl where pl.id = l.po_line_id and l.voucher_id = v.id;
    elsif v.type in ('XK','TL') then
      if v.crew_id is null then raise exception 'Phải chọn tổ đội'; end if;
      if exists (select 1 from stock_lines where voucher_id = v.id and (zone_id is null or work_item_id is null)) then
        raise exception 'Mỗi dòng phải có phân khu và hạng mục';
      end if;
    elsif v.type = 'TT' then
      if coalesce(trim(v.reason), '') = '' then raise exception 'Phải ghi lý do trả kho tổng'; end if;
      -- 009: dòng PO không bắt buộc (không gắn thì không trừ vào % cấp của PO)
      if exists (select 1 from stock_lines l where l.voucher_id = v.id and l.po_line_id is not null and
                 not exists (select 1 from po_lines pl join pos po on po.id = pl.po_id
                   where pl.id = l.po_line_id and po.project_id = v.project_id and pl.item_id = l.item_id)) then
        raise exception 'Dòng PO đã chọn không thuộc dự án hoặc khác vật tư';
      end if;
      update stock_lines l set zone_id = pl.zone_id, work_item_id = pl.work_item_id
        from po_lines pl where pl.id = l.po_line_id and l.voucher_id = v.id;
    elsif v.type = 'XH' then
      if v.cancel_reason_id is null then raise exception 'Phải chọn lý do hủy'; end if;
      -- Quy tắc 5 luồng: chỉ hủy từ kho dự án. Hàng lỗi ở khu thi công phải lập phiếu trả lại kho dự án trước.
      update stock_lines set zone_id = null, work_item_id = null, po_line_id = null where voucher_id = v.id;
    end if;
    if v.type in ('XK','TL','DK') then
      update stock_lines set po_line_id = null where voucher_id = v.id;
    end if;
    if exists (select 1 from stock_lines where voucher_id = v.id and work_item_id is not null and zone_id is not null
               and not exists (select 1 from work_items w where w.id = work_item_id and w.zone_id = stock_lines.zone_id)) then
      raise exception 'Có dòng chọn hạng mục không thuộc phân khu';
    end if;
    if needs then
      update stock_vouchers set status = 'pending', submitted_at = now(), reject_reason = null where id = v.id;
      return 'pending';
    end if;
    update stock_vouchers set status = 'posted', posted_at = now(), posted_by = uid, reject_reason = null where id = v.id;

  elsif p_action = 'withdraw' then
    if v.status <> 'pending' then raise exception 'Phiếu không ở trạng thái Chờ duyệt'; end if;
    if v.created_by <> uid and not is_admin() then raise exception 'Chỉ người lập được rút lại'; end if;
    update stock_vouchers set status = 'draft' where id = v.id;
    return 'draft';

  elsif p_action = 'approve' then
    if v.status <> 'pending' then raise exception 'Phiếu không ở trạng thái Chờ duyệt'; end if;
    if not has_role(v.project_id, array['CHT']) then raise exception 'Chỉ Chỉ huy trưởng được duyệt'; end if;
    perform assert_open(v.project_id, v.date);
    update stock_vouchers set status = 'posted', posted_at = now(), posted_by = uid, approved_by = uid where id = v.id;

  elsif p_action = 'reject' then
    if v.status <> 'pending' then raise exception 'Phiếu không ở trạng thái Chờ duyệt'; end if;
    if not has_role(v.project_id, array['CHT']) then raise exception 'Chỉ Chỉ huy trưởng được trả lại'; end if;
    if coalesce(trim(p_reason), '') = '' then raise exception 'Phải ghi lý do trả lại'; end if;
    update stock_vouchers set status = 'draft', reject_reason = p_reason where id = v.id;
    return 'draft';

  elsif p_action in ('unpost','cancel') then
    if p_action = 'cancel' and v.status in ('draft','pending') then
      if v.created_by <> uid and not has_role(v.project_id, array['CHT']) then raise exception 'Không có quyền hủy phiếu này'; end if;
      update stock_vouchers set status = 'cancelled', reject_reason = p_reason where id = v.id;
      return 'cancelled';
    end if;
    if v.status <> 'posted' then raise exception 'Phiếu chưa ghi sổ'; end if;
    perform assert_open(v.project_id, v.date);
    if not can_unpost(v.project_id, v.created_by, v.posted_at, case when v.type = 'DK' then array['__admin'] else array['CBKT'] end) then
      raise exception 'Chỉ Chỉ huy trưởng, hoặc người lập trong 24 giờ đầu, được bỏ ghi sổ';
    end if;
    update stock_vouchers set status = case when p_action = 'cancel' then 'cancelled' else 'draft' end,
      posted_at = null, posted_by = null, approved_by = null where id = v.id;
  else
    raise exception 'Thao tác không hợp lệ: %', p_action;
  end if;

  -- Sau khi ghi sổ / bỏ ghi: cập nhật PO. 009: cho phép tồn âm (web cảnh báo trước khi ghi).
  for r in select distinct pl.po_id from stock_lines l join po_lines pl on pl.id = l.po_line_id where l.voucher_id = v.id loop
    perform refresh_po_status(r.po_id);
  end loop;
  select status into v.status from stock_vouchers where id = v.id;
  return v.status;
end $$;

-- 3 + 4. Xóa phiếu (giữ nguyên phần thêm / sửa như 006)
create or replace function public.guard_voucher() returns trigger language plpgsql
security definer set search_path = public as $$
declare prefix text;
begin
  if public.via_rpc() then return coalesce(new, old); end if;
  if tg_op = 'INSERT' then
    if new.status <> 'draft' then raise exception 'Phiếu mới phải ở trạng thái Nháp'; end if;
    new.reject_reason := null; new.posted_at := null; new.posted_by := null; new.approved_by := null; new.submitted_at := null;
    perform assert_open(new.project_id, new.date);
    if tg_table_name = 'stock_vouchers' and new.type = 'DK' and not is_admin() then
      raise exception 'Chỉ Quản trị được nhập tồn đầu kỳ';
    end if;
    if new.no is null then
      prefix := case tg_table_name
        when 'asset_vouchers' then case new.type when 'NHAN' then 'NV' when 'GIAO' then 'GS' when 'THU_HOI' then 'TH'
                                                 when 'DIEU_CHUYEN' then 'DC' else 'HM' end
        else new.type end;
      new.no := next_no(prefix, new.project_id, new.date);
    end if;
  elsif tg_op = 'UPDATE' then
    if old.status <> 'draft' or new.status <> 'draft' then
      raise exception 'Chỉ sửa được phiếu Nháp. Phiếu đã ghi sổ phải Bỏ ghi sổ trước';
    end if;
    if new.type <> old.type or new.project_id <> old.project_id or new.no <> old.no then
      raise exception 'Không đổi được loại phiếu, dự án hoặc số phiếu';
    end if;
    new.posted_at := old.posted_at; new.posted_by := old.posted_by; new.approved_by := old.approved_by;
    new.reject_reason := old.reject_reason; new.submitted_at := old.submitted_at;
    perform assert_open(old.project_id, old.date);
    perform assert_open(new.project_id, new.date);
  else
    perform assert_open(old.project_id, old.date);
    if old.status = 'pending' then raise exception 'Phiếu đang Chờ duyệt, phải Rút lại trước khi xóa'; end if;
    if tg_table_name = 'stock_vouchers' then return old; end if;               -- Nháp, Đã ghi sổ, Đã hủy
    if old.status = 'cancelled' and is_admin() then return old; end if;
    if old.status <> 'draft' then raise exception 'Chỉ xóa được phiếu Nháp (Quản trị xóa được thêm phiếu Đã hủy)'; end if;
  end if;
  return coalesce(new, old);
end $$;

-- 5. Xóa dòng phiếu đã gắn PO → tính lại trạng thái PO
create or replace function public.stock_lines_po_refresh() returns trigger
language plpgsql security definer set search_path = public as $$
declare po uuid; prev text := coalesce(current_setting('app.rpc', true), '');
begin
  if old.po_line_id is null then return null; end if;
  select po_id into po from po_lines where id = old.po_line_id;
  perform refresh_po_status(po);
  perform set_config('app.rpc', prev, true);
  return null;
end $$;
drop trigger if exists t_po_refresh on public.stock_lines;
create trigger t_po_refresh after delete on public.stock_lines for each row execute function public.stock_lines_po_refresh();
