-- 003: Bỏ bắt buộc ảnh khi ghi sổ (xuất hủy, phiếu chi, báo hỏng / mất) và cho đính ảnh sau.
-- Chạy trên cơ sở dữ liệu đã có 001 + 002. Cài mới thì 001 đã gồm sẵn thay đổi này, chạy 003 cũng không sao.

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
      if v.po_id is null then raise exception 'Phiếu nhập kho phải chọn PO'; end if;
      if not exists (select 1 from pos where id = v.po_id and project_id = v.project_id and status in ('sent','supplying','done')) then
        raise exception 'PO chưa gửi Tổng kho, đã đóng hoặc không thuộc dự án';
      end if;
      if exists (select 1 from stock_lines l where l.voucher_id = v.id and
                 (l.po_line_id is null or not exists (select 1 from po_lines pl where pl.id = l.po_line_id and pl.po_id = v.po_id and pl.item_id = l.item_id))) then
        raise exception 'Mỗi dòng phiếu nhập phải gắn đúng một dòng của PO đã chọn';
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
      if exists (select 1 from stock_lines l where l.voucher_id = v.id and
                 (l.po_line_id is null or not exists (select 1 from po_lines pl join pos po on po.id = pl.po_id
                   where pl.id = l.po_line_id and po.project_id = v.project_id and pl.item_id = l.item_id))) then
        raise exception 'Mỗi dòng trả kho tổng phải gắn dòng PO (để trừ vào %% cấp)';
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

  -- Sau khi ghi sổ / bỏ ghi: kiểm tra tồn và cập nhật PO
  for r in select distinct item_id from stock_lines where voucher_id = v.id loop
    perform assert_stock_ok(v.warehouse_id, r.item_id);
  end loop;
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
    if not has_role(v.project_id, array['THU_QUY']) then raise exception 'Chỉ Thủ quỹ được ghi sổ phiếu thu / chi'; end if;
    perform assert_open(v.project_id, v.date);
    if v.type = 'PT' and coalesce(trim(v.source), '') = '' then raise exception 'Phải chọn nguồn thu'; end if;
    if v.type = 'PC' then
      if v.expense_category_id is null then raise exception 'Phiếu chi phải chọn danh mục chi phí'; end if;
      select cash_limit into lim from projects where id = v.project_id;
      if v.amount > lim then
        update cash_vouchers set status = 'pending', submitted_at = now(), reject_reason = null where id = v.id;
        return 'pending';
      end if;
    end if;
    update cash_vouchers set status = 'posted', posted_at = now(), posted_by = uid, reject_reason = null where id = v.id;

  elsif p_action = 'withdraw' then
    if v.status <> 'pending' then raise exception 'Phiếu không ở trạng thái Chờ duyệt'; end if;
    if v.created_by <> uid and not is_admin() then raise exception 'Chỉ người lập được rút lại'; end if;
    update cash_vouchers set status = 'draft' where id = v.id;
    return 'draft';

  elsif p_action = 'approve' then
    if v.status <> 'pending' then raise exception 'Phiếu không ở trạng thái Chờ duyệt'; end if;
    if not has_role(v.project_id, array['CHT']) then raise exception 'Chỉ Chỉ huy trưởng được duyệt'; end if;
    perform assert_open(v.project_id, v.date);
    update cash_vouchers set status = 'posted', posted_at = now(), posted_by = uid, approved_by = uid where id = v.id;

  elsif p_action = 'reject' then
    if v.status <> 'pending' then raise exception 'Phiếu không ở trạng thái Chờ duyệt'; end if;
    if not has_role(v.project_id, array['CHT']) then raise exception 'Chỉ Chỉ huy trưởng được trả lại'; end if;
    if coalesce(trim(p_reason), '') = '' then raise exception 'Phải ghi lý do trả lại'; end if;
    update cash_vouchers set status = 'draft', reject_reason = p_reason where id = v.id;
    return 'draft';

  elsif p_action in ('unpost','cancel') then
    if p_action = 'cancel' and v.status in ('draft','pending') then
      if v.created_by <> uid and not has_role(v.project_id, array['CHT']) then raise exception 'Không có quyền hủy phiếu này'; end if;
      update cash_vouchers set status = 'cancelled', reject_reason = p_reason where id = v.id;
      return 'cancelled';
    end if;
    if v.status <> 'posted' then raise exception 'Phiếu chưa ghi sổ'; end if;
    perform assert_open(v.project_id, v.date);
    if not can_unpost(v.project_id, v.created_by, v.posted_at, array['THU_QUY']) then
      raise exception 'Chỉ Chỉ huy trưởng, hoặc người lập trong 24 giờ đầu, được bỏ ghi sổ';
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
  needs := v.type = 'DIEU_CHUYEN';

  if p_action = 'submit' then
    if v.status <> 'draft' then raise exception 'Phiếu không ở trạng thái Nháp'; end if;
    if not has_role(v.project_id, array['CBKT']) then raise exception 'Chỉ CBKT được ghi sổ phiếu CCDC / tài sản'; end if;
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
    if not has_role(v.project_id, array['CHT']) then raise exception 'Chỉ Chỉ huy trưởng được duyệt'; end if;
    perform assert_open(v.project_id, v.date);
    update asset_vouchers set status = 'posted', posted_at = now(), posted_by = uid, approved_by = uid where id = v.id returning * into v;
    perform asset_post_lines(v);

  elsif p_action = 'reject' then
    if v.status <> 'pending' then raise exception 'Phiếu không ở trạng thái Chờ duyệt'; end if;
    if not has_role(v.project_id, array['CHT']) then raise exception 'Chỉ Chỉ huy trưởng được trả lại'; end if;
    if coalesce(trim(p_reason), '') = '' then raise exception 'Phải ghi lý do trả lại'; end if;
    update asset_vouchers set status = 'draft', reject_reason = p_reason where id = v.id;

  elsif p_action in ('unpost','cancel') then
    if p_action = 'cancel' and v.status in ('draft','pending') then
      if v.created_by <> uid and not has_role(v.project_id, array['CHT']) then raise exception 'Không có quyền hủy phiếu này'; end if;
      update asset_vouchers set status = 'cancelled', reject_reason = p_reason where id = v.id;
      return 'cancelled';
    end if;
    if v.status <> 'posted' then raise exception 'Phiếu chưa ghi sổ'; end if;
    perform assert_open(v.project_id, v.date);
    if not can_unpost(v.project_id, v.created_by, v.posted_at, array['CBKT']) then
      raise exception 'Chỉ Chỉ huy trưởng, hoặc người lập trong 24 giờ đầu, được bỏ ghi sổ';
    end if;
    perform asset_unpost_lines(v);
    update asset_vouchers set status = case when p_action = 'cancel' then 'cancelled' else 'draft' end,
      posted_at = null, posted_by = null, approved_by = null where id = v.id;
  else
    raise exception 'Thao tác không hợp lệ: %', p_action;
  end if;
  return (select status from asset_vouchers where id = v.id);
end $$;

create or replace function public.add_images(p_table text, p_id uuid, p_paths text[]) returns void
language plpgsql security definer set search_path = public as $$
declare proj uuid; st text;
begin
  if p_table not in ('stock_vouchers','cash_vouchers','asset_vouchers') then raise exception 'Bảng không hợp lệ'; end if;
  execute format('select project_id, status from %I where id = $1', p_table) into proj, st using p_id;
  if proj is null then raise exception 'Không tìm thấy phiếu'; end if;
  if not (is_admin() or in_project(proj)) then raise exception 'Bạn không thuộc dự án này'; end if;
  if st = 'cancelled' then raise exception 'Phiếu đã hủy'; end if;
  perform set_config('app.rpc', 'on', true);
  execute format('update %I set images = images || $1, updated_at = now(), updated_by = auth.uid() where id = $2', p_table) using p_paths, p_id;
end $$;
