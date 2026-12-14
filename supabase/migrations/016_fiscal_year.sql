-- =====================================================================
-- 016 · Năm tài chính + Số dư đầu kỳ (v3.0)
--  1. Bảng fiscal_years: năm tài chính = năm dương lịch. Chỉ Quản trị tạo / xóa / chuyển năm (hàm fiscal_year_*).
--     Năm có sẵn: mọi năm đã có phiếu, PO, tiến độ + năm hiện tại.
--     Phiếu (kho, quỹ, bàn giao), PO, tiến độ chỉ lập được ngày thuộc năm đã tạo (kiểm ở assert_open).
--  2. Số dư chuyển sang năm sau TỰ ĐỘNG: tồn kho, tồn quỹ vẫn cộng dồn từ phiếu đầu tiên, nên số đầu năm
--     mới luôn = số cuối năm cũ (kể cả khi sửa phiếu năm cũ). Không chép phiếu.
--     "Chuyển năm" (fiscal_year_carry) = tạo năm sau (nếu chưa có) + khóa sổ 12 tháng năm cũ của mọi dự án.
--     Mở lại tháng nào thì vào Khóa sổ, ghi lý do (như cũ).
--  3. Số dư đầu kỳ (dự án mới bắt đầu dùng app): tồn kho = phiếu DK (đã có); quỹ = phiếu quỹ loại DK
--     (cộng vào quỹ, số tiền được âm); tài sản / CCDC = thẻ ở Sổ (giá trị còn lại tự tính hoặc nhập tay).
--     Nhập / ghi sổ số dư đầu kỳ: Quản trị hoặc người có tích Sửa ở Hệ thống của dự án (trước chỉ Quản trị).
-- Dữ liệu cũ: không đổi; bảng fiscal_years tự điền các năm đang có dữ liệu.
-- Quay lại: drop function fiscal_year_create, fiscal_year_delete, fiscal_year_carry, can_voucher, can_opening;
--   drop table fiscal_years; chạy lại assert_open (001), stock_action / cash_action (012), guard_voucher (011),
--   policy phiếu kho / quỹ (010), view cash_balance (001); xóa phiếu quỹ loại DK rồi đặt lại check type in ('PT','PC').
-- =====================================================================

-- ---------- 1. Năm tài chính ----------
create table if not exists public.fiscal_years (
  year int primary key check (year between 2000 and 2100),
  created_by uuid default auth.uid(),
  created_at timestamptz default now()
);
alter table public.fiscal_years enable row level security;
create policy p_sel on public.fiscal_years for select to authenticated using (true);
create trigger t_log after insert or update or delete on public.fiscal_years for each row execute function public.log_change();

insert into public.fiscal_years(year)
select distinct extract(year from d)::int from (
  select date d from public.stock_vouchers union select date from public.cash_vouchers
  union select date from public.asset_vouchers union select date from public.pos
  union select date from public.progress_updates union select current_date) x
on conflict do nothing;
-- Lấp năm trống ở giữa (năm tài chính liền nhau)
insert into public.fiscal_years(year)
select g from generate_series((select min(year) from public.fiscal_years), (select max(year) from public.fiscal_years)) g
on conflict do nothing;

create or replace function public.assert_open(p uuid, d date) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if d is not null and not exists (select 1 from fiscal_years where year = extract(year from d)::int) then
    raise exception 'Năm tài chính % chưa được tạo (Hệ thống → Năm tài chính)', extract(year from d);
  end if;
  if exists (select 1 from period_locks where project_id = p and month = date_trunc('month', d)::date and locked) then
    raise exception 'Kỳ %/% đã khóa sổ, không tạo hay sửa phiếu được', extract(month from d), extract(year from d);
  end if;
end $$;

-- Tạo năm: năm liền trước năm đầu hoặc liền sau năm cuối
create or replace function public.fiscal_year_create(p_year int) returns void
language plpgsql security definer set search_path = public as $$
declare lo int; hi int;
begin
  if not is_admin() then raise exception 'Chỉ Quản trị tạo năm tài chính'; end if;
  select min(year), max(year) into lo, hi from fiscal_years;
  if exists (select 1 from fiscal_years where year = p_year) then raise exception 'Năm % đã có', p_year; end if;
  if lo is not null and p_year not in (lo - 1, hi + 1) then
    raise exception 'Chỉ tạo được năm % (năm cũ) hoặc % (năm tiếp theo)', lo - 1, hi + 1;
  end if;
  insert into fiscal_years(year) values (p_year);
end $$;

-- Xóa năm: chỉ năm đầu / năm cuối, chưa có dữ liệu nào
create or replace function public.fiscal_year_delete(p_year int) returns void
language plpgsql security definer set search_path = public as $$
declare lo int; hi int; s date := make_date(p_year, 1, 1); e date := make_date(p_year, 12, 31); n int;
begin
  if not is_admin() then raise exception 'Chỉ Quản trị xóa năm tài chính'; end if;
  select min(year), max(year) into lo, hi from fiscal_years;
  if not exists (select 1 from fiscal_years where year = p_year) then raise exception 'Không có năm %', p_year; end if;
  if lo = hi then raise exception 'Phải còn ít nhất một năm tài chính'; end if;
  if p_year not in (lo, hi) then raise exception 'Chỉ xóa được năm đầu (%) hoặc năm cuối (%)', lo, hi; end if;
  select (select count(*) from stock_vouchers where date between s and e) + (select count(*) from cash_vouchers where date between s and e)
       + (select count(*) from asset_vouchers where date between s and e) + (select count(*) from pos where date between s and e)
       + (select count(*) from progress_updates where date between s and e) into n;
  if n > 0 then raise exception 'Năm % đã có % phiếu / PO / tiến độ, không xóa được', p_year, n; end if;
  delete from period_locks where month between s and e;
  delete from fiscal_years where year = p_year;
end $$;

-- Chuyển năm: tạo năm sau (nếu chưa có) + khóa sổ 12 tháng năm p_year của mọi dự án.
-- Số dư không phải chép: đầu năm sau = cuối năm p_year (tồn cộng dồn).
create or replace function public.fiscal_year_carry(p_year int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s date := make_date(p_year, 1, 1); e date := make_date(p_year, 12, 31); n int; locked int := 0; pr record; m date;
begin
  if not is_admin() then raise exception 'Chỉ Quản trị chuyển năm'; end if;
  if not exists (select 1 from fiscal_years where year = p_year) then raise exception 'Không có năm %', p_year; end if;
  select (select count(*) from stock_vouchers where date between s and e and status in ('draft','pending'))
       + (select count(*) from cash_vouchers where date between s and e and status in ('draft','pending'))
       + (select count(*) from asset_vouchers where date between s and e and status in ('draft','pending')) into n;
  if n > 0 then raise exception 'Năm % còn % phiếu Nháp: ghi sổ hoặc xóa trước khi chuyển năm', p_year, n; end if;
  insert into fiscal_years(year) values (p_year + 1) on conflict do nothing;
  for pr in select id from projects loop
    for m in select generate_series(s, make_date(p_year, 12, 1), interval '1 month')::date loop
      insert into period_locks(project_id, month, locked, note, updated_by, updated_at)
      values (pr.id, m, true, 'Chuyển năm ' || p_year || ' → ' || (p_year + 1), auth.uid(), now())
      on conflict (project_id, month) do update set locked = true, note = excluded.note, updated_by = excluded.updated_by, updated_at = excluded.updated_at
      where not period_locks.locked;
      locked := locked + 1;
    end loop;
  end loop;
  return jsonb_build_object('year', p_year + 1, 'months', locked);
end $$;

grant execute on function public.fiscal_year_create(int), public.fiscal_year_delete(int), public.fiscal_year_carry(int) to authenticated;

-- ---------- 3. Số dư đầu kỳ: quyền + phiếu quỹ loại DK ----------
create or replace function public.can_opening(p uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select is_admin() or has_perm(p, 'system', 'edit')
$$;
-- Quyền ghi phiếu: loại DK (số dư đầu kỳ) theo Hệ thống, loại khác theo phân hệ
create or replace function public.can_voucher(p uuid, m text, typ text) returns boolean
language sql stable security definer set search_path = public as $$
  select case when typ = 'DK' then can_opening(p) else has_perm(p, m, 'edit') end
$$;

alter table public.cash_vouchers drop constraint if exists cash_vouchers_type_check;
alter table public.cash_vouchers add constraint cash_vouchers_type_check check (type in ('PT','PC','DK'));
alter table public.cash_vouchers drop constraint if exists cash_vouchers_amount_check;
alter table public.cash_vouchers add constraint cash_vouchers_amount_check check (amount > 0 or (type = 'DK' and amount <> 0));

create or replace view public.cash_balance with (security_invoker = true) as
select project_id, sum(case when type in ('PT','DK') then amount else -amount end) as balance
from public.cash_vouchers where status = 'posted' group by project_id;

drop policy if exists p_ins on public.stock_vouchers;
drop policy if exists p_upd on public.stock_vouchers;
drop policy if exists p_del on public.stock_vouchers;
create policy p_ins on public.stock_vouchers for insert to authenticated with check (can_voucher(project_id, 'stock', type));
create policy p_upd on public.stock_vouchers for update to authenticated using (can_voucher(project_id, 'stock', type)) with check (can_voucher(project_id, 'stock', type));
create policy p_del on public.stock_vouchers for delete to authenticated
  using (has_perm(project_id, 'stock', 'delete') or (created_by = auth.uid() and status = 'draft') or (type = 'DK' and can_opening(project_id)));
drop policy if exists p_all on public.stock_lines;
create policy p_all on public.stock_lines for all to authenticated
  using (exists (select 1 from stock_vouchers v where v.id = voucher_id and can_voucher(v.project_id, 'stock', v.type)))
  with check (exists (select 1 from stock_vouchers v where v.id = voucher_id and can_voucher(v.project_id, 'stock', v.type)));

drop policy if exists p_sel on public.cash_vouchers;
drop policy if exists p_ins on public.cash_vouchers;
drop policy if exists p_upd on public.cash_vouchers;
drop policy if exists p_del on public.cash_vouchers;
create policy p_sel on public.cash_vouchers for select to authenticated using (has_perm(project_id, 'cash', 'view') or (type = 'DK' and can_opening(project_id)));
create policy p_ins on public.cash_vouchers for insert to authenticated with check (can_voucher(project_id, 'cash', type));
create policy p_upd on public.cash_vouchers for update to authenticated using (can_voucher(project_id, 'cash', type)) with check (can_voucher(project_id, 'cash', type));
create policy p_del on public.cash_vouchers for delete to authenticated
  using (has_perm(project_id, 'cash', 'delete') or (created_by = auth.uid() and status = 'draft') or (type = 'DK' and can_opening(project_id)));

-- Hàm ghi sổ / trigger: chép từ 011 / 012, chỉ đổi chỗ kiểm quyền số dư đầu kỳ (DK)

create or replace function public.guard_voucher() returns trigger language plpgsql
security definer set search_path = public as $$
declare prefix text;
begin
  if public.via_rpc() then return coalesce(new, old); end if;
  if tg_op = 'INSERT' then
    if new.status <> 'draft' then raise exception 'Phiếu mới phải ở trạng thái Nháp'; end if;
    new.reject_reason := null; new.posted_at := null; new.posted_by := null; new.approved_by := null; new.submitted_at := null;
    perform assert_open(new.project_id, new.date);
    if tg_table_name = 'stock_vouchers' then
      if new.type = 'DK' and not can_opening(new.project_id) then raise exception 'Cần quyền Sửa ở Hệ thống để nhập số dư đầu kỳ'; end if;
      new.no := null; new.no_history := '{}';
    elsif new.no is null then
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
    if new.type <> old.type or new.project_id <> old.project_id or new.no is distinct from old.no then
      raise exception 'Không đổi được loại phiếu, dự án hoặc số phiếu';
    end if;
    if tg_table_name = 'stock_vouchers' then new.no_history := old.no_history; end if;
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
      if not can_opening(v.project_id) then raise exception 'Cần quyền Sửa ở Hệ thống để ghi số dư đầu kỳ'; end if;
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
    if not can_unpost_m(v.project_id, v.created_by, v.posted_at, case when v.type = 'DK' then 'system' else 'stock' end) then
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
    if not can_voucher(v.project_id, 'cash', v.type) then raise exception 'Bạn không có quyền Sửa ở Quỹ tiền mặt (số dư đầu kỳ: quyền Sửa ở Hệ thống)'; end if;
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
    if not can_unpost_m(v.project_id, v.created_by, v.posted_at, case when v.type = 'DK' then 'system' else 'cash' end) then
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
