-- =====================================================================
-- 011 · Đánh số phiếu kho theo quy tắc mới (v2.3)
--  Mẫu: Tháng + Ký hiệu loại phiếu + Số thứ tự, ví dụ 12.26-NK-001. Đếm lại từ 001 mỗi tháng, mỗi dự án, mỗi loại.
--  Sửa được ở Hệ thống › Đánh số phiếu: kiểu tháng (MM.YY / MMYY / YYMM), dấu nối (- / .), số chữ số (3 / 4),
--  ký hiệu từng loại phiếu (mặc định NK, XK, TL, TT, XH, DK).
--  1. Phiếu Nháp chưa có số; số được cấp khi Ghi sổ / Gửi duyệt. Bỏ ghi sổ vẫn giữ số.
--  2. Đánh lại số (renumber_stock): theo dự án + tháng + loại, xếp theo ngày chứng từ rồi lúc ghi sổ.
--     Chỉ tháng chưa khóa sổ; chỉ người có quyền Sửa ở Hệ thống (hoặc Quản trị). Số cũ lưu ở cột no_history.
--  3. Số phiếu nay chỉ cần không trùng trong cùng dự án (trước đây không trùng toàn hệ thống).
--  Dữ liệu cũ: phiếu đã có số giữ nguyên số cũ (NK-DA01-2026-0001); chỉ phiếu ghi sổ từ nay dùng mẫu mới,
--  hoặc khi bấm Đánh lại số cho tháng đó. PO, phiếu CCDC, phiếu thu chi: không đổi.
-- Quay lại: chạy lại guard_voucher (009) và stock_action (010); alter table stock_vouchers drop constraint
--   stock_vouchers_project_no_key, add constraint stock_vouchers_no_key unique (no);
--   drop function renumber_stock, stock_no, fmt_stock_no; drop table numbering_settings;
--   alter table stock_vouchers drop column no_history. (Phiếu Nháp chưa có số thì phải cấp số tay trước khi thêm lại unique.)
-- =====================================================================

create table if not exists public.numbering_settings (
  id int primary key default 1 check (id = 1),
  month_fmt text not null default 'MM.YY' check (month_fmt in ('MM.YY','MMYY','YYMM')),
  sep text not null default '-' check (sep in ('-','/','.')),
  digits int not null default 3 check (digits in (3, 4)),
  codes jsonb not null default '{"NK":"NK","XK":"XK","TL":"TL","TT":"TT","XH":"XH","DK":"DK"}',
  updated_by uuid, updated_at timestamptz default now()
);
insert into public.numbering_settings(id) values (1) on conflict do nothing;
alter table public.numbering_settings enable row level security;
create policy p_sel on public.numbering_settings for select to authenticated using (true);
create policy p_upd on public.numbering_settings for update to authenticated using (perm_any('system','edit')) with check (perm_any('system','edit'));
create trigger t_log after insert or update or delete on public.numbering_settings for each row execute function public.log_change();

-- Ký hiệu chỉ gồm chữ / số, 1–6 ký tự (để số phiếu dễ đọc, không lẫn dấu nối)
create or replace function public.numbering_check() returns trigger language plpgsql as $$
declare k text; v text;
begin
  for k, v in select * from jsonb_each_text(new.codes) loop
    if v !~ '^[A-Za-z0-9]{1,6}$' then raise exception 'Ký hiệu "%" không hợp lệ: chỉ chữ và số, 1–6 ký tự', v; end if;
  end loop;
  new.codes := (select jsonb_object_agg(key, upper(value)) from jsonb_each_text(new.codes));
  new.updated_by := auth.uid(); new.updated_at := now();
  return new;
end $$;
create trigger t_check before update on public.numbering_settings for each row execute function public.numbering_check();

-- Số phiếu chỉ cần không trùng trong cùng dự án
alter table public.stock_vouchers drop constraint if exists stock_vouchers_no_key;
alter table public.stock_vouchers add constraint stock_vouchers_project_no_key unique (project_id, no);
alter table public.stock_vouchers add column if not exists no_history text[] not null default '{}';

-- Ghép số phiếu theo quy tắc hiện hành: fmt_stock_no('NK', '2026-12-05', 1) → 12.26-NK-001
create or replace function public.fmt_stock_no(p_type text, d date, n int) returns text
language sql stable security definer set search_path = public as $$
  select case s.month_fmt when 'MM.YY' then to_char(d, 'MM.YY') when 'MMYY' then to_char(d, 'MMYY') else to_char(d, 'YYMM') end
         || s.sep || coalesce(nullif(s.codes->>p_type, ''), p_type) || s.sep || lpad(n::text, s.digits, '0')
  from numbering_settings s where s.id = 1
$$;

-- Cấp số tiếp theo cho dự án / loại / tháng (bỏ qua số đã có người dùng)
create or replace function public.stock_no(p_project uuid, p_type text, d date) returns text
language plpgsql security definer set search_path = public as $$
declare k text := 'S|' || p_project || '|' || p_type || '|' || to_char(d, 'YYYY-MM'); v int; candidate text;
begin
  loop
    insert into counters values (k, 1) on conflict (key) do update set n = counters.n + 1 returning n into v;
    candidate := fmt_stock_no(p_type, d, v);
    exit when not exists (select 1 from stock_vouchers where project_id = p_project and no = candidate);
  end loop;
  return candidate;
end $$;

-- Phiếu kho: không cấp số khi tạo (cấp khi ghi sổ); không ai tự sửa số / lịch sử số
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
      if new.type = 'DK' and not is_admin() then raise exception 'Chỉ Quản trị được nhập tồn đầu kỳ'; end if;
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

-- Đánh lại số: p_apply = false chỉ xem trước. Trả về danh sách số cũ → số mới.
create or replace function public.renumber_stock(p_project uuid, p_month date, p_type text, p_apply boolean default false)
returns table(id uuid, date date, status text, old_no text, new_no text)
language plpgsql security definer set search_path = public as $$
declare m date := date_trunc('month', p_month)::date; e date := (date_trunc('month', p_month) + interval '1 month')::date; cnt int;
begin
  if not has_perm(p_project, 'system', 'edit') then raise exception 'Bạn không có quyền Sửa ở Hệ thống'; end if;
  if p_type not in ('NK','XK','TL','TT','XH','DK') then raise exception 'Loại phiếu không hợp lệ'; end if;
  create temp table if not exists _renum(id uuid, date date, status text, old_no text, new_no text) on commit drop;
  delete from _renum;
  insert into _renum
  select v.id, v.date, v.status, v.no, fmt_stock_no(p_type, m, (row_number() over (order by v.date, v.posted_at nulls last, v.submitted_at nulls last, v.created_at, v.id))::int)
  from stock_vouchers v
  where v.project_id = p_project and v.type = p_type and v.date >= m and v.date < e and v.no is not null;
  if p_apply then
    perform assert_open(p_project, m);
    perform set_config('app.rpc', 'on', true);
    update stock_vouchers v set no = 'tmp-' || v.id from _renum r where r.id = v.id and r.old_no <> r.new_no;
    update stock_vouchers v set no = r.new_no, no_history = v.no_history || r.old_no from _renum r where r.id = v.id and r.old_no <> r.new_no;
    select count(*) into cnt from _renum;
    insert into counters values ('S|' || p_project || '|' || p_type || '|' || to_char(m, 'YYYY-MM'), cnt)
      on conflict (key) do update set n = excluded.n;
    insert into audit_log(table_name, record_id, action, new_data)
    values ('stock_vouchers', p_project::text, 'renumber', jsonb_build_object('month', to_char(m, 'MM/YYYY'), 'type', p_type,
      'changes', (select coalesce(jsonb_agg(jsonb_build_object('old', x.old_no, 'new', x.new_no)), '[]') from _renum x where x.old_no <> x.new_no)));
  end if;
  return query select r.id, r.date, r.status, r.old_no, r.new_no from _renum r order by r.new_no;
end $$;

-- Ghi sổ / gửi duyệt: cấp số nếu phiếu chưa có số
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
