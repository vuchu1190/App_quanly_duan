-- =====================================================================
-- 010 · Phân quyền dạng tích (v2.3) – thay cho vai trò theo chức vụ (QS, CBKT, CHT, Thủ quỹ, Kế toán)
--
-- Cách mới: mỗi người có
--   1. Danh sách dự án được làm việc (user_projects)
--   2. Bảng tích theo phân hệ (user_perms): Xem · Sửa (thêm / sửa / ghi sổ / gửi) · Xóa · Duyệt
--      Phân hệ: catalog (Danh mục vật tư, danh mục khác) · zone (Dự án, vị trí, hạng mục) · po (PO) · stock (Phiếu kho) · asset (CCDC & Tài sản) · cash (Quỹ tiền mặt)
--               progress (Tiến độ) · report (Báo cáo) · lock (Khóa sổ) · system (Hệ thống: Nhật ký, Đánh số phiếu)
--      Tiến độ: Sửa = nhập lần cập nhật mới; Xóa = sửa / xóa lần cập nhật đã nhập (trước đây chỉ CHT).
--      "Duyệt" chỉ có ở Phiếu kho, CCDC, Quỹ: duyệt phiếu chờ duyệt, trả lại, bỏ ghi sổ / hủy phiếu của người khác
--      (trước đây là việc của Chỉ huy trưởng).
--   Quản trị (profiles.is_admin) vẫn toàn quyền; Người dùng & phân quyền vẫn chỉ Quản trị làm.
--
-- Chuyển dữ liệu cũ: tự đổi vai trò đang có sang dấu tích tương đương (gộp mọi dự án của người đó),
--   và các dự án đang có vai trò → dự án được làm việc. Bảng project_roles giữ nguyên (không dùng nữa) để quay lại.
--   QS      → Danh mục, Vị trí – hạng mục Xem/Sửa; PO Xem/Sửa/Xóa; Phiếu kho, Tiến độ, Báo cáo Xem
--   CBKT    → Danh mục Xem/Sửa; Vị trí – hạng mục, PO Xem; Phiếu kho, CCDC Xem/Sửa/Xóa; Tiến độ Xem/Sửa; Báo cáo Xem
--   CHT     → Danh mục Xem/Sửa (tạo nhanh); Vị trí – hạng mục Xem/Sửa; PO Xem; Phiếu kho, CCDC, Quỹ Xem/Duyệt;
--             Tiến độ Xem/Sửa/Xóa; Báo cáo, Hệ thống (Nhật ký) Xem
--   Thủ quỹ → Danh mục, Vị trí – hạng mục, Tiến độ, Báo cáo Xem; Quỹ Xem/Sửa/Xóa
--   Kế toán → Xem mọi phân hệ trừ Khóa sổ; CCDC thêm Duyệt (cập nhật giá trị còn lại)
--   Khóa sổ: trước đây chỉ Quản trị → không ai được tích sẵn.
--
-- Quay lại: chạy lại các hàm / chính sách tương ứng trong 001, 003, 004, 007, 009 (stock_action, po_action, cash_action,
--   asset_action, update_residual, set_level_names, zone_clone, add_images, lock_period, in_project và các policy),
--   rồi drop table public.user_perms, public.user_projects; drop function has_perm, perm_any, can_unpost_m.
-- =====================================================================

create table if not exists public.user_projects (
  user_id uuid not null references public.profiles(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  primary key (user_id, project_id)
);

create table if not exists public.user_perms (
  user_id uuid not null references public.profiles(id) on delete cascade,
  module text not null check (module in ('catalog','zone','po','stock','asset','cash','progress','report','lock','system')),
  can_view boolean not null default false,
  can_edit boolean not null default false,
  can_delete boolean not null default false,
  can_approve boolean not null default false,
  primary key (user_id, module)
);

alter table public.user_projects enable row level security;
alter table public.user_perms enable row level security;
create policy p_sel on public.user_projects for select to authenticated using (user_id = auth.uid() or is_admin());
create policy p_all on public.user_projects for all to authenticated using (is_admin()) with check (is_admin());
create policy p_sel on public.user_perms for select to authenticated using (user_id = auth.uid() or is_admin());
create policy p_all on public.user_perms for all to authenticated using (is_admin()) with check (is_admin());
create trigger t_log after insert or update or delete on public.user_projects for each row execute function public.log_change();
create trigger t_log after insert or update or delete on public.user_perms for each row execute function public.log_change();

-- ---------- Hàm quyền mới ----------
-- Có quyền act (view / edit / delete / approve) ở phân hệ m của dự án p. p = null: ở bất kỳ dự án nào.
create or replace function public.has_perm(p uuid, m text, act text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or (
    exists (select 1 from profiles where id = auth.uid() and active)
    and (p is null or exists (select 1 from user_projects where user_id = auth.uid() and project_id = p))
    and exists (select 1 from user_perms u where u.user_id = auth.uid() and u.module = m and
      case act when 'view' then u.can_view when 'edit' then u.can_edit when 'delete' then u.can_delete
               when 'approve' then u.can_approve else false end))
$$;

create or replace function public.perm_any(m text, act text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.has_perm(null, m, act)
$$;

-- Thuộc dự án = có trong danh sách dự án được làm việc
create or replace function public.in_project(p uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or exists (
    select 1 from user_projects u join profiles pr on pr.id = u.user_id and pr.active
    where u.user_id = auth.uid() and u.project_id = p)
$$;

-- Bỏ ghi sổ: người có quyền Duyệt; hoặc người lập trong 24 giờ đầu (còn quyền Sửa). module '__admin' = chỉ Quản trị.
create or replace function public.can_unpost_m(p uuid, creator uuid, posted timestamptz, module text) returns boolean
language sql stable security definer set search_path = public as $$
  select has_perm(p, module, 'approve')
      or (creator = auth.uid() and posted > now() - interval '24 hours' and has_perm(p, module, 'edit'))
$$;

-- ---------- Chuyển vai trò cũ sang dấu tích ----------
insert into public.user_projects(user_id, project_id)
select distinct user_id, project_id from public.project_roles
on conflict do nothing;

with m(role, module, v, e, d, a) as (values
  ('QS','catalog',true,true,false,false), ('QS','zone',true,true,false,false), ('QS','po',true,true,true,false), ('QS','stock',true,false,false,false),
  ('QS','progress',true,false,false,false), ('QS','report',true,false,false,false),
  ('CBKT','catalog',true,true,false,false), ('CBKT','zone',true,false,false,false), ('CBKT','po',true,false,false,false), ('CBKT','stock',true,true,true,false),
  ('CBKT','asset',true,true,true,false), ('CBKT','progress',true,true,false,false), ('CBKT','report',true,false,false,false),
  ('CHT','catalog',true,true,false,false), ('CHT','zone',true,true,false,false), ('CHT','po',true,false,false,false), ('CHT','stock',true,false,false,true),
  ('CHT','asset',true,false,false,true), ('CHT','cash',true,false,false,true), ('CHT','progress',true,true,true,false),
  ('CHT','report',true,false,false,false), ('CHT','system',true,false,false,false),
  ('THU_QUY','catalog',true,false,false,false), ('THU_QUY','zone',true,false,false,false), ('THU_QUY','progress',true,false,false,false),
  ('THU_QUY','cash',true,true,true,false), ('THU_QUY','report',true,false,false,false),
  ('KE_TOAN','catalog',true,false,false,false), ('KE_TOAN','zone',true,false,false,false), ('KE_TOAN','po',true,false,false,false), ('KE_TOAN','stock',true,false,false,false),
  ('KE_TOAN','asset',true,false,false,true), ('KE_TOAN','cash',true,false,false,false), ('KE_TOAN','progress',true,false,false,false),
  ('KE_TOAN','report',true,false,false,false), ('KE_TOAN','system',true,false,false,false))
insert into public.user_perms(user_id, module, can_view, can_edit, can_delete, can_approve)
select r.user_id, m.module, bool_or(m.v), bool_or(m.e), bool_or(m.d), bool_or(m.a)
from (select distinct user_id, role from public.project_roles) r join m on m.role = r.role
group by r.user_id, m.module
on conflict (user_id, module) do nothing;

-- ---------- Các hàm thao tác: đổi kiểm tra vai trò sang kiểm tra dấu tích ----------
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
      raise exception 'Chỉ người có quyền Duyệt, hoặc người lập trong 24 giờ đầu, được bỏ ghi sổ';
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

create or replace function public.po_action(p_id uuid, p_action text) returns text
language plpgsql security definer set search_path = public as $$
declare p pos;
begin
  perform set_config('app.rpc', 'on', true);
  select * into p from pos where id = p_id for update;
  if not found then raise exception 'Không tìm thấy PO'; end if;
  if not has_perm(p.project_id, 'po', 'edit') then raise exception 'Bạn không có quyền Sửa ở PO'; end if;
  if p_action = 'send' then
    if p.status <> 'draft' then raise exception 'PO không ở trạng thái Nháp'; end if;
    if not exists (select 1 from po_lines where po_id = p.id) then raise exception 'PO chưa có dòng'; end if;
    update pos set status = 'sent' where id = p.id;
    perform refresh_po_status(p.id);
  elsif p_action = 'close' then
    if p.status in ('draft','closed') then raise exception 'Chỉ đóng được PO đã gửi'; end if;
    update pos set status = 'closed' where id = p.id;
  elsif p_action = 'reopen' then
    if p.status <> 'closed' then raise exception 'PO chưa đóng'; end if;
    update pos set status = 'sent' where id = p.id;
    perform refresh_po_status(p.id);
  else
    raise exception 'Thao tác không hợp lệ';
  end if;
  return (select status from pos where id = p.id);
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
      raise exception 'Chỉ người có quyền Duyệt, hoặc người lập trong 24 giờ đầu, được bỏ ghi sổ';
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
      raise exception 'Chỉ người có quyền Duyệt, hoặc người lập trong 24 giờ đầu, được bỏ ghi sổ';
    end if;
    perform asset_unpost_lines(v);
    update asset_vouchers set status = case when p_action = 'cancel' then 'cancelled' else 'draft' end,
      posted_at = null, posted_by = null, approved_by = null where id = v.id;
  else
    raise exception 'Thao tác không hợp lệ: %', p_action;
  end if;
  return (select status from asset_vouchers where id = v.id);
end $$;

create or replace function public.update_residual(p_asset uuid, p_value numeric, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare a assets;
begin
  perform set_config('app.rpc', 'on', true);
  select * into a from assets where id = p_asset for update;
  if not found then raise exception 'Không tìm thấy thẻ'; end if;
  if not has_perm(coalesce(a.project_id, a.transit_to_project_id), 'asset', 'approve') then
    raise exception 'Bạn không có quyền Duyệt ở CCDC & Tài sản (cập nhật giá trị còn lại)';
  end if;
  if p_value < 0 then raise exception 'Giá trị không được âm'; end if;
  update assets set residual_value = p_value, residual_updated_at = now() where id = a.id;
  insert into asset_value_history(asset_id, value, note) values (a.id, p_value, p_note);
end $$;

create or replace function public.set_level_names(p_project uuid, p_names text[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not has_perm(p_project, 'zone', 'edit') then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
  update projects set level_names = coalesce(array_remove(p_names, ''), '{}') where id = p_project;
end $$;

create or replace function public.zone_clone(p_src uuid, p_targets jsonb, p_qty boolean default true, p_find text default null)
returns jsonb language plpgsql set search_path = public as $$
declare s record; t jsonb; nid uuid; z0 int; w0 int; z1 int; w1 int;
begin
  select * into s from zones where id = p_src;
  if s.id is null then raise exception 'Không tìm thấy vị trí mẫu'; end if;
  if not has_perm(s.project_id, 'zone', 'edit') then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
  if jsonb_array_length(coalesce(p_targets, '[]')) = 0 then raise exception 'Chưa có vị trí đích'; end if;
  if jsonb_array_length(p_targets) > 200 then raise exception 'Mỗi lần nhân bản tối đa 200 vị trí'; end if;
  select count(*) into z0 from zones where project_id = s.project_id;
  select count(*) into w0 from work_items w join zones z on z.id = w.zone_id where z.project_id = s.project_id;
  for t in select * from jsonb_array_elements(p_targets) loop
    if coalesce(t->>'code', '') = '' or coalesce(t->>'name', '') = '' then raise exception 'Vị trí đích thiếu mã hoặc tên'; end if;
    if t->>'code' = s.code then continue; end if;
    select id into nid from zones
    where project_id = s.project_id and parent_id is not distinct from s.parent_id and code = t->>'code';
    if nid is null then
      insert into zones(project_id, parent_id, code, name, sort)
      values (s.project_id, s.parent_id, t->>'code', t->>'name', s.sort) returning id into nid;
    end if;
    perform zone_copy_children(p_src, nid, p_qty, p_find, t->>'repl');
  end loop;
  select count(*) into z1 from zones where project_id = s.project_id;
  select count(*) into w1 from work_items w join zones z on z.id = w.zone_id where z.project_id = s.project_id;
  return jsonb_build_object('zones', z1 - z0, 'work_items', w1 - w0);
end $$;

create or replace function public.add_images(p_table text, p_id uuid, p_paths text[]) returns void
language plpgsql security definer set search_path = public as $$
declare proj uuid; st text; creator uuid;
begin
  if p_table = 'progress_updates' then
    select project_id, created_by into proj, creator from progress_updates where id = p_id;
    if proj is null then raise exception 'Không tìm thấy lần cập nhật'; end if;
    if not (creator = auth.uid() or has_perm(proj, 'progress', 'delete')) then raise exception 'Chỉ người nhập hoặc người có quyền Xóa ở Tiến độ được thêm ảnh'; end if;
    update progress_updates set images = images || p_paths where id = p_id;
    return;
  end if;
  if p_table not in ('stock_vouchers','cash_vouchers','asset_vouchers') then raise exception 'Bảng không hợp lệ'; end if;
  execute format('select project_id, status from %I where id = $1', p_table) into proj, st using p_id;
  if proj is null then raise exception 'Không tìm thấy phiếu'; end if;
  if not (is_admin() or in_project(proj)) then raise exception 'Bạn không thuộc dự án này'; end if;
  if st = 'cancelled' then raise exception 'Phiếu đã hủy'; end if;
  perform set_config('app.rpc', 'on', true);
  execute format('update %I set images = images || $1, updated_at = now(), updated_by = auth.uid() where id = $2', p_table) using p_paths, p_id;
end $$;

create or replace function public.lock_period(p_project uuid, p_month date, p_lock boolean, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare m date := date_trunc('month', p_month)::date; e date := (date_trunc('month', p_month) + interval '1 month')::date; cnt int;
begin
  if not has_perm(p_project, 'lock', 'edit') then raise exception 'Bạn không có quyền Sửa ở Khóa sổ'; end if;
  if p_lock then
    select (select count(*) from stock_vouchers where project_id = p_project and date >= m and date < e and status in ('draft','pending'))
         + (select count(*) from asset_vouchers where project_id = p_project and date >= m and date < e and status in ('draft','pending'))
         + (select count(*) from cash_vouchers  where project_id = p_project and date >= m and date < e and status in ('draft','pending'))
      into cnt;
    if cnt > 0 then raise exception 'Còn % phiếu Nháp / Chờ duyệt trong tháng, cần xử lý trước khi khóa', cnt; end if;
  elsif coalesce(trim(p_note), '') = '' then
    raise exception 'Mở khóa sổ phải ghi lý do';
  end if;
  insert into period_locks(project_id, month, locked, note, updated_by, updated_at)
  values (p_project, m, p_lock, p_note, auth.uid(), now())
  on conflict (project_id, month) do update set locked = excluded.locked, note = excluded.note,
    updated_by = excluded.updated_by, updated_at = excluded.updated_at;
end $$;

-- ---------- Chính sách đọc / ghi theo dấu tích ----------
drop policy if exists p_sel on public.audit_log;
create policy p_sel on public.audit_log for select to authenticated using (is_admin() or perm_any('system','view'));

do $$
declare t text;
begin
  foreach t in array array['units','crews','cancel_reasons','expense_categories'] loop
    execute format('drop policy if exists p_ins on public.%I', t);
    execute format('drop policy if exists p_upd on public.%I', t);
    execute format('create policy p_ins on public.%I for insert to authenticated with check (perm_any(''catalog'',''edit''))', t);
    execute format('create policy p_upd on public.%I for update to authenticated using (perm_any(''catalog'',''edit'')) with check (perm_any(''catalog'',''edit''))', t);
  end loop;
end $$;

drop policy if exists p_ins on public.items;
drop policy if exists p_upd on public.items;
create policy p_ins on public.items for insert to authenticated with check (perm_any('catalog','edit'));
create policy p_upd on public.items for update to authenticated
  using (perm_any('catalog','edit') or created_by = auth.uid()) with check (perm_any('catalog','edit') or created_by = auth.uid());

drop policy if exists p_all on public.zones;
create policy p_all on public.zones for all to authenticated using (has_perm(project_id, 'zone', 'edit')) with check (has_perm(project_id, 'zone', 'edit'));
drop policy if exists p_all on public.work_items;
create policy p_all on public.work_items for all to authenticated
  using (exists (select 1 from zones z where z.id = zone_id and has_perm(z.project_id, 'zone', 'edit')))
  with check (exists (select 1 from zones z where z.id = zone_id and has_perm(z.project_id, 'zone', 'edit')));

drop policy if exists p_all on public.pos;
create policy p_ins on public.pos for insert to authenticated with check (has_perm(project_id, 'po', 'edit'));
create policy p_upd on public.pos for update to authenticated using (has_perm(project_id, 'po', 'edit')) with check (has_perm(project_id, 'po', 'edit'));
create policy p_del on public.pos for delete to authenticated using (has_perm(project_id, 'po', 'delete'));
drop policy if exists p_all on public.po_lines;
create policy p_all on public.po_lines for all to authenticated
  using (exists (select 1 from pos p where p.id = po_id and has_perm(p.project_id, 'po', 'edit')))
  with check (exists (select 1 from pos p where p.id = po_id and has_perm(p.project_id, 'po', 'edit')));

-- Phiếu: Sửa = thêm / sửa; Xóa = có dấu Xóa, hoặc người lập xóa phiếu Nháp của mình
drop policy if exists p_ins on public.stock_vouchers;
drop policy if exists p_upd on public.stock_vouchers;
drop policy if exists p_del on public.stock_vouchers;
create policy p_ins on public.stock_vouchers for insert to authenticated with check (has_perm(project_id, 'stock', 'edit'));
create policy p_upd on public.stock_vouchers for update to authenticated using (has_perm(project_id, 'stock', 'edit')) with check (has_perm(project_id, 'stock', 'edit'));
create policy p_del on public.stock_vouchers for delete to authenticated
  using (has_perm(project_id, 'stock', 'delete') or (created_by = auth.uid() and status = 'draft'));
drop policy if exists p_all on public.stock_lines;
create policy p_all on public.stock_lines for all to authenticated
  using (exists (select 1 from stock_vouchers v where v.id = voucher_id and has_perm(v.project_id, 'stock', 'edit')))
  with check (exists (select 1 from stock_vouchers v where v.id = voucher_id and has_perm(v.project_id, 'stock', 'edit')));

drop policy if exists p_ins on public.asset_vouchers;
drop policy if exists p_upd on public.asset_vouchers;
drop policy if exists p_del on public.asset_vouchers;
create policy p_ins on public.asset_vouchers for insert to authenticated with check (has_perm(project_id, 'asset', 'edit'));
create policy p_upd on public.asset_vouchers for update to authenticated using (has_perm(project_id, 'asset', 'edit')) with check (has_perm(project_id, 'asset', 'edit'));
create policy p_del on public.asset_vouchers for delete to authenticated
  using (has_perm(project_id, 'asset', 'delete') or (created_by = auth.uid() and status = 'draft'));
drop policy if exists p_all on public.asset_voucher_lines;
create policy p_all on public.asset_voucher_lines for all to authenticated
  using (exists (select 1 from asset_vouchers v where v.id = voucher_id and has_perm(v.project_id, 'asset', 'edit')))
  with check (exists (select 1 from asset_vouchers v where v.id = voucher_id and has_perm(v.project_id, 'asset', 'edit')));
drop policy if exists p_sel on public.assets;
drop policy if exists p_upd on public.assets;
create policy p_sel on public.assets for select to authenticated
  using (in_project(project_id) or in_project(transit_to_project_id) or perm_any('asset', 'approve'));
create policy p_upd on public.assets for update to authenticated using (has_perm(project_id, 'asset', 'edit')) with check (has_perm(project_id, 'asset', 'edit'));

drop policy if exists p_sel on public.cash_vouchers;
drop policy if exists p_ins on public.cash_vouchers;
drop policy if exists p_upd on public.cash_vouchers;
drop policy if exists p_del on public.cash_vouchers;
create policy p_sel on public.cash_vouchers for select to authenticated using (has_perm(project_id, 'cash', 'view'));
create policy p_ins on public.cash_vouchers for insert to authenticated with check (has_perm(project_id, 'cash', 'edit'));
create policy p_upd on public.cash_vouchers for update to authenticated using (has_perm(project_id, 'cash', 'edit')) with check (has_perm(project_id, 'cash', 'edit'));
create policy p_del on public.cash_vouchers for delete to authenticated
  using (has_perm(project_id, 'cash', 'delete') or (created_by = auth.uid() and status = 'draft'));

drop policy if exists p_ins on public.progress_updates;
drop policy if exists p_upd on public.progress_updates;
drop policy if exists p_del on public.progress_updates;
create policy p_ins on public.progress_updates for insert to authenticated with check (has_perm(project_id, 'progress', 'edit'));
-- Tiến độ: Sửa = nhập lần cập nhật mới; Xóa = sửa / xóa lần cập nhật đã nhập (trước đây chỉ CHT)
create policy p_upd on public.progress_updates for update to authenticated using (has_perm(project_id, 'progress', 'delete')) with check (has_perm(project_id, 'progress', 'delete'));
create policy p_del on public.progress_updates for delete to authenticated using (has_perm(project_id, 'progress', 'delete'));

-- Hàm cũ theo vai trò không còn dùng
drop function if exists public.can_unpost(uuid, uuid, timestamptz, text[]);
