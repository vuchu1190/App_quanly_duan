-- =====================================================================
-- 012 · Bỏ bước Duyệt (v2.3)
--  1. Mọi phiếu ghi sổ ngay khi bấm Ghi sổ, không còn trạng thái Chờ duyệt:
--     Trả kho tổng, Xuất hủy (phiếu kho), Điều chuyển (CCDC), phiếu chi vượt hạn mức (quỹ).
--  2. Việc trước đây cần quyền Duyệt nay chỉ cần quyền Sửa của phân hệ đó: bỏ ghi sổ / hủy phiếu của người khác,
--     cập nhật giá trị còn lại của CCDC. Ai đang có dấu Duyệt được tích thêm Sửa (để không mất việc đang làm).
--     (Cột can_approve vẫn còn trong user_perms nhưng không dùng nữa.)
--  3. Phiếu đang Chờ duyệt (nếu có) được đưa về Nháp, ghi chú "Bỏ bước duyệt – bấm Ghi sổ lại".
--  4. Thẻ CCDC: chỉ thấy thẻ thuộc dự án được làm việc (bỏ quyền xem mọi dự án của người có quyền Duyệt).
-- Quay lại: chạy lại has_perm trong 010, cash_action / asset_action trong 010, stock_action trong 011,
--   policy p_sel của assets trong 010. Phiếu đã về Nháp không tự quay lại Chờ duyệt.
-- =====================================================================

-- 2. "Duyệt" = "Sửa"
create or replace function public.has_perm(p uuid, m text, act text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or (
    exists (select 1 from profiles where id = auth.uid() and active)
    and (p is null or exists (select 1 from user_projects where user_id = auth.uid() and project_id = p))
    and exists (select 1 from user_perms u where u.user_id = auth.uid() and u.module = m and
      case act when 'view' then u.can_view when 'edit' then u.can_edit when 'delete' then u.can_delete
               when 'approve' then u.can_edit else false end))
$$;

-- Người đang có dấu Duyệt (ví dụ Chỉ huy trưởng sau 010) được tích thêm Sửa để vẫn bỏ ghi sổ / hủy phiếu được như trước
update public.user_perms set can_edit = true where can_approve and not can_edit;

-- 3. Phiếu đang chờ duyệt → Nháp
select set_config('app.rpc', 'on', true);
update public.stock_vouchers set status = 'draft', reject_reason = 'Bỏ bước duyệt (v2.3) – bấm Ghi sổ lại' where status = 'pending';
update public.cash_vouchers  set status = 'draft', reject_reason = 'Bỏ bước duyệt (v2.3) – bấm Ghi sổ lại' where status = 'pending';
update public.asset_vouchers set status = 'draft', reject_reason = 'Bỏ bước duyệt (v2.3) – bấm Ghi sổ lại' where status = 'pending';
select set_config('app.rpc', 'off', true);

-- 4. Thẻ CCDC
drop policy if exists p_sel on public.assets;
create policy p_sel on public.assets for select to authenticated
  using (in_project(project_id) or in_project(transit_to_project_id));

-- 1. Ghi sổ ngay
create or replace function public.stock_action(p_id uuid, p_action text, p_reason text default null) returns text
language plpgsql security definer set search_path = public as $$
declare
  v stock_vouchers; uid uuid := auth.uid(); needs boolean; r record; n int;
begin
  perform set_config('app.rpc', 'on', true);
  select * into v from stock_vouchers where id = p_id for update;
  if not found then raise exception 'Không tìm thấy phiếu'; end if;
  if not in_project(v.project_id) then raise exception 'Bạn không có quyền ở dự án này'; end if;
  needs := false;                      -- 012: bỏ bước duyệt

  if p_action = 'submit' then
    if v.status <> 'draft' then raise exception 'Phiếu không ở trạng thái Nháp'; end if;
    if v.type = 'DK' then
      if not is_admin() then raise exception 'Chỉ Quản trị được ghi sổ tồn đầu kỳ'; end if;
    elsif not has_perm(v.project_id, 'stock', 'edit') then raise exception 'Bạn không có quyền Sửa ở Phiếu kho'; end if;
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
    if v.no is null then
      update stock_vouchers set no = stock_no(v.project_id, v.type, v.date) where id = v.id;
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
    if not has_perm(v.project_id, 'stock', 'approve') then raise exception 'Bạn không có quyền Duyệt ở Phiếu kho'; end if;
    perform assert_open(v.project_id, v.date);
    update stock_vouchers set status = 'posted', posted_at = now(), posted_by = uid, approved_by = uid where id = v.id;

  elsif p_action = 'reject' then
    if v.status <> 'pending' then raise exception 'Phiếu không ở trạng thái Chờ duyệt'; end if;
    if not has_perm(v.project_id, 'stock', 'approve') then raise exception 'Bạn không có quyền Duyệt (trả lại phiếu) ở Phiếu kho'; end if;
    if coalesce(trim(p_reason), '') = '' then raise exception 'Phải ghi lý do trả lại'; end if;
    update stock_vouchers set status = 'draft', reject_reason = p_reason where id = v.id;
    return 'draft';

  elsif p_action in ('unpost','cancel') then
    if p_action = 'cancel' and v.status in ('draft','pending') then
      if v.created_by <> uid and not has_perm(v.project_id, 'stock', 'approve') then raise exception 'Không có quyền hủy phiếu này'; end if;
      update stock_vouchers set status = 'cancelled', reject_reason = p_reason where id = v.id;
      return 'cancelled';
    end if;
    if v.status <> 'posted' then raise exception 'Phiếu chưa ghi sổ'; end if;
    perform assert_open(v.project_id, v.date);
    if not can_unpost_m(v.project_id, v.created_by, v.posted_at, case when v.type = 'DK' then '__admin' else 'stock' end) then
      raise exception 'Bạn cần quyền Sửa ở phân hệ này để bỏ ghi sổ / hủy phiếu';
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

create or replace function public.cash_action(p_id uuid, p_action text, p_reason text default null) returns text
language plpgsql security definer set search_path = public as $$
declare v cash_vouchers; uid uuid := auth.uid(); lim numeric;
begin
  perform set_config('app.rpc', 'on', true);
  select * into v from cash_vouchers where id = p_id for update;
  if not found then raise exception 'Không tìm thấy phiếu'; end if;
  if not in_project(v.project_id) then raise exception 'Bạn không có quyền ở dự án này'; end if;

  if p_action = 'submit' then
    if v.status <> 'draft' then raise exception 'Phiếu không ở trạng thái Nháp'; end if;
    if not has_perm(v.project_id, 'cash', 'edit') then raise exception 'Bạn không có quyền Sửa ở Quỹ tiền mặt'; end if;
    perform assert_open(v.project_id, v.date);
    if v.type = 'PT' and coalesce(trim(v.source), '') = '' then raise exception 'Phải chọn nguồn thu'; end if;
    if v.type = 'PC' then
      if v.expense_category_id is null then raise exception 'Phiếu chi phải chọn danh mục chi phí'; end if;
      -- 012: bỏ bước duyệt phiếu chi vượt hạn mức
    end if;
    update cash_vouchers set status = 'posted', posted_at = now(), posted_by = uid, reject_reason = null where id = v.id;

  elsif p_action = 'withdraw' then
    if v.status <> 'pending' then raise exception 'Phiếu không ở trạng thái Chờ duyệt'; end if;
    if v.created_by <> uid and not is_admin() then raise exception 'Chỉ người lập được rút lại'; end if;
    update cash_vouchers set status = 'draft' where id = v.id;
    return 'draft';

  elsif p_action = 'approve' then
    if v.status <> 'pending' then raise exception 'Phiếu không ở trạng thái Chờ duyệt'; end if;
    if not has_perm(v.project_id, 'cash', 'approve') then raise exception 'Bạn không có quyền Duyệt ở Quỹ tiền mặt'; end if;
    perform assert_open(v.project_id, v.date);
    update cash_vouchers set status = 'posted', posted_at = now(), posted_by = uid, approved_by = uid where id = v.id;

  elsif p_action = 'reject' then
    if v.status <> 'pending' then raise exception 'Phiếu không ở trạng thái Chờ duyệt'; end if;
    if not has_perm(v.project_id, 'cash', 'approve') then raise exception 'Bạn không có quyền Duyệt (trả lại phiếu) ở Quỹ tiền mặt'; end if;
    if coalesce(trim(p_reason), '') = '' then raise exception 'Phải ghi lý do trả lại'; end if;
    update cash_vouchers set status = 'draft', reject_reason = p_reason where id = v.id;
    return 'draft';

  elsif p_action in ('unpost','cancel') then
    if p_action = 'cancel' and v.status in ('draft','pending') then
      if v.created_by <> uid and not has_perm(v.project_id, 'cash', 'approve') then raise exception 'Không có quyền hủy phiếu này'; end if;
      update cash_vouchers set status = 'cancelled', reject_reason = p_reason where id = v.id;
      return 'cancelled';
    end if;
    if v.status <> 'posted' then raise exception 'Phiếu chưa ghi sổ'; end if;
    perform assert_open(v.project_id, v.date);
    if not can_unpost_m(v.project_id, v.created_by, v.posted_at, 'cash') then
      raise exception 'Bạn cần quyền Sửa ở phân hệ này để bỏ ghi sổ / hủy phiếu';
    end if;
    update cash_vouchers set status = case when p_action = 'cancel' then 'cancelled' else 'draft' end,
      posted_at = null, posted_by = null, approved_by = null where id = v.id;
  else
    raise exception 'Thao tác không hợp lệ: %', p_action;
  end if;

  perform assert_cash_ok(v.project_id);
  return (select status from cash_vouchers where id = v.id);
end $$;

create or replace function public.asset_action(p_id uuid, p_action text, p_reason text default null) returns text
language plpgsql security definer set search_path = public as $$
declare v asset_vouchers; uid uuid := auth.uid(); needs boolean;
begin
  perform set_config('app.rpc', 'on', true);
  select * into v from asset_vouchers where id = p_id for update;
  if not found then raise exception 'Không tìm thấy phiếu'; end if;
  if not in_project(v.project_id) then raise exception 'Bạn không có quyền ở dự án này'; end if;
  needs := false;                      -- 012: bỏ bước duyệt

  if p_action = 'submit' then
    if v.status <> 'draft' then raise exception 'Phiếu không ở trạng thái Nháp'; end if;
    if not has_perm(v.project_id, 'asset', 'edit') then raise exception 'Bạn không có quyền Sửa ở CCDC & Tài sản'; end if;
    perform assert_open(v.project_id, v.date);
    if not exists (select 1 from asset_voucher_lines where voucher_id = v.id) then raise exception 'Phiếu chưa có dòng'; end if;
    if v.type = 'GIAO' and coalesce(trim(v.holder), '') = '' then raise exception 'Phải ghi người / tổ đội nhận'; end if;
    if v.type = 'DIEU_CHUYEN' and v.to_project_id = v.project_id then raise exception 'Nơi đến phải khác dự án hiện tại'; end if;
    if needs then
      update asset_vouchers set status = 'pending', submitted_at = now(), reject_reason = null where id = v.id;
      return 'pending';
    end if;
    update asset_vouchers set status = 'posted', posted_at = now(), posted_by = uid, reject_reason = null where id = v.id returning * into v;
    perform asset_post_lines(v);

  elsif p_action = 'withdraw' then
    if v.status <> 'pending' then raise exception 'Phiếu không ở trạng thái Chờ duyệt'; end if;
    if v.created_by <> uid and not is_admin() then raise exception 'Chỉ người lập được rút lại'; end if;
    update asset_vouchers set status = 'draft' where id = v.id;

  elsif p_action = 'approve' then
    if v.status <> 'pending' then raise exception 'Phiếu không ở trạng thái Chờ duyệt'; end if;
    if not has_perm(v.project_id, 'asset', 'approve') then raise exception 'Bạn không có quyền Duyệt ở CCDC & Tài sản'; end if;
    perform assert_open(v.project_id, v.date);
    update asset_vouchers set status = 'posted', posted_at = now(), posted_by = uid, approved_by = uid where id = v.id returning * into v;
    perform asset_post_lines(v);

  elsif p_action = 'reject' then
    if v.status <> 'pending' then raise exception 'Phiếu không ở trạng thái Chờ duyệt'; end if;
    if not has_perm(v.project_id, 'asset', 'approve') then raise exception 'Bạn không có quyền Duyệt (trả lại phiếu) ở CCDC & Tài sản'; end if;
    if coalesce(trim(p_reason), '') = '' then raise exception 'Phải ghi lý do trả lại'; end if;
    update asset_vouchers set status = 'draft', reject_reason = p_reason where id = v.id;

  elsif p_action in ('unpost','cancel') then
    if p_action = 'cancel' and v.status in ('draft','pending') then
      if v.created_by <> uid and not has_perm(v.project_id, 'asset', 'approve') then raise exception 'Không có quyền hủy phiếu này'; end if;
      update asset_vouchers set status = 'cancelled', reject_reason = p_reason where id = v.id;
      return 'cancelled';
    end if;
    if v.status <> 'posted' then raise exception 'Phiếu chưa ghi sổ'; end if;
    perform assert_open(v.project_id, v.date);
    if not can_unpost_m(v.project_id, v.created_by, v.posted_at, 'asset') then
      raise exception 'Bạn cần quyền Sửa ở phân hệ này để bỏ ghi sổ / hủy phiếu';
    end if;
    perform asset_unpost_lines(v);
    update asset_vouchers set status = case when p_action = 'cancel' then 'cancelled' else 'draft' end,
      posted_at = null, posted_by = null, approved_by = null where id = v.id;
  else
    raise exception 'Thao tác không hợp lệ: %', p_action;
  end if;
  return (select status from asset_vouchers where id = v.id);
end $$;
