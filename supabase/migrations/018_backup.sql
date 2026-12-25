-- =====================================================================
-- 018 · Sao lưu dự án về PC (v3.2)
--  1. Nhật ký (audit_log) thêm cột project_id: biết mỗi dòng thuộc dự án nào, để sao lưu Nhật ký theo dự án.
--     Dòng phiếu / dòng PO / hạng mục lấy dự án theo phiếu, PO, vị trí cha.
--  2. backup_log: mỗi lần sao lưu xong ghi một dòng (ai, lúc nào, đủ hay một phần, số lượng).
--     Không ai ghi thẳng được, chỉ qua hàm backup_record().
--  3. project_counts(): đếm dữ liệu trên web theo đúng quyền Xem của người gọi, để đối chiếu với bản trên PC.
--  Quyền: mọi tài khoản sao lưu được dự án mình làm việc, chỉ gồm phân hệ có tích Xem.
--     Bản "đủ" = người sao lưu có Xem ở PO, Phiếu kho, CCDC & Tài sản, Quỹ, Tiến độ và Hệ thống (Nhật ký).
-- Dữ liệu cũ: Nhật ký cũ được điền project_id; dòng không thuộc dự án nào (danh mục, người dùng…) để trống.
-- Quay lại:
--   drop function public.backup_record(uuid, jsonb, int, int), public.project_counts(uuid), public.backup_is_full(uuid);
--   drop table public.backup_log; drop trigger t_project on public.audit_log; drop function public.audit_fill_project();
--   drop function public.audit_project(text, jsonb); alter table public.audit_log drop column project_id;
--   drop index if exists public.audit_log_record;
-- =====================================================================

-- ---------- 1. Nhật ký theo dự án ----------
alter table public.audit_log add column project_id uuid;   -- không khóa ngoại: dự án xóa rồi vẫn giữ dòng Nhật ký
create index audit_log_project on public.audit_log (project_id, id);
create index audit_log_record on public.audit_log (record_id);

create or replace function public.audit_project(tbl text, r jsonb) returns uuid
language plpgsql stable security definer set search_path = public as $$
declare pid uuid; par_tbl text; par_id text;
begin
  if r is null then return null; end if;
  if tbl = 'projects' then return (r->>'id')::uuid; end if;
  if r ? 'project_id' then return nullif(r->>'project_id', '')::uuid; end if;
  if tbl = 'stock_lines' then
    par_tbl := 'stock_vouchers'; par_id := r->>'voucher_id';
    select project_id into pid from stock_vouchers where id = par_id::uuid;
  elsif tbl = 'asset_voucher_lines' then
    par_tbl := 'asset_vouchers'; par_id := r->>'voucher_id';
    select project_id into pid from asset_vouchers where id = par_id::uuid;
  elsif tbl = 'po_lines' then
    par_tbl := 'pos'; par_id := r->>'po_id';
    select project_id into pid from pos where id = par_id::uuid;
  elsif tbl = 'work_items' then
    par_tbl := 'zones'; par_id := r->>'zone_id';
    select project_id into pid from zones where id = par_id::uuid;
  end if;
  -- Phiếu cha đã xóa trước (xóa phiếu kéo theo dòng): tìm dự án trong Nhật ký của phiếu cha
  if pid is null and par_id is not null then
    select a.project_id into pid from audit_log a
    where a.record_id = par_id and a.table_name = par_tbl and a.project_id is not null order by a.id desc limit 1;
  end if;
  return pid;
end $$;
revoke execute on function public.audit_project(text, jsonb) from public, anon, authenticated;

-- Tự điền dự án cho mọi dòng Nhật ký mới (kể cả dòng do hàm khác ghi, như Đánh lại số phiếu)
create or replace function public.audit_fill_project() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.action = 'renumber' then new.project_id := new.record_id::uuid;   -- đánh lại số: record_id là dự án
  else new.project_id := coalesce(audit_project(new.table_name, new.new_data), audit_project(new.table_name, new.old_data)); end if;
  return new;
end $$;
create trigger t_project before insert on public.audit_log for each row execute function public.audit_fill_project();

-- Điền cho Nhật ký cũ: phiếu, PO, vị trí trước; dòng chi tiết sau (dòng dựa vào Nhật ký của phiếu cha)
update public.audit_log set project_id = record_id::uuid where action = 'renumber';
update public.audit_log set project_id = coalesce(audit_project(table_name, new_data), audit_project(table_name, old_data))
 where action <> 'renumber' and table_name not in ('stock_lines', 'asset_voucher_lines', 'po_lines', 'work_items', 'auth_users');
update public.audit_log set project_id = coalesce(audit_project(table_name, new_data), audit_project(table_name, old_data))
 where table_name in ('stock_lines', 'asset_voucher_lines', 'po_lines', 'work_items');

-- ---------- 2. Lịch sử sao lưu ----------
create table public.backup_log (
  id bigserial primary key,
  project_id uuid not null references public.projects(id) on delete cascade,
  is_full boolean not null,                                  -- đủ mọi phân hệ
  counts jsonb not null,                                     -- số dòng từng bảng, đã đối chiếu
  files int not null check (files >= 0),                     -- số ảnh / file có trong bản sao
  files_missing int not null default 0 check (files_missing >= 0),   -- không tải được
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index backup_log_project on public.backup_log (project_id, created_at desc);
create trigger t_log after insert or update or delete on public.backup_log for each row execute function public.log_change();
alter table public.backup_log enable row level security;
create policy p_sel on public.backup_log for select to authenticated using (in_project(project_id));

-- ---------- 3. Đối chiếu ----------
create or replace function public.backup_is_full(p uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select in_project(p) and not exists (
    select 1 from unnest(array['po','stock','asset','cash','progress','system']) m where not has_perm(p, m, 'view'))
$$;

create or replace function public.project_counts(p uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if not in_project(p) then raise exception 'Bạn không làm việc ở dự án này'; end if;
  r := jsonb_build_object(
    'zones', (select count(*) from zones where project_id = p),
    'work_items', (select count(*) from work_items w join zones z on z.id = w.zone_id where z.project_id = p),
    'period_locks', (select count(*) from period_locks where project_id = p));
  if has_perm(p, 'po', 'view') then r := r || jsonb_build_object(
    'pos', (select count(*) from pos where project_id = p),
    'po_lines', (select count(*) from po_lines l join pos o on o.id = l.po_id where o.project_id = p)); end if;
  if has_perm(p, 'stock', 'view') then r := r || jsonb_build_object(
    'stock_vouchers', (select count(*) from stock_vouchers where project_id = p),
    'stock_lines', (select count(*) from stock_lines l join stock_vouchers v on v.id = l.voucher_id where v.project_id = p)); end if;
  if has_perm(p, 'asset', 'view') then r := r || jsonb_build_object(
    'assets', (select count(*) from assets where p in (project_id, transit_to_project_id)),
    'asset_value_history', (select count(*) from asset_value_history h join assets a on a.id = h.asset_id where p in (a.project_id, a.transit_to_project_id)),
    'asset_vouchers', (select count(*) from asset_vouchers where p in (project_id, to_project_id)),
    'asset_voucher_lines', (select count(*) from asset_voucher_lines l join asset_vouchers v on v.id = l.voucher_id where p in (v.project_id, v.to_project_id))); end if;
  if has_perm(p, 'cash', 'view') then r := r || jsonb_build_object('cash_vouchers', (select count(*) from cash_vouchers where project_id = p)); end if;
  if has_perm(p, 'progress', 'view') then r := r || jsonb_build_object('progress_updates', (select count(*) from progress_updates where project_id = p)); end if;
  if has_perm(p, 'system', 'view') then r := r || jsonb_build_object('audit_log', (select count(*) from audit_log where project_id = p)); end if;
  return r;
end $$;

-- Ghi nhận một lần sao lưu. p_counts = số dòng đã lưu trên PC, phải khớp số trên web.
create or replace function public.backup_record(p_project uuid, p_counts jsonb, p_files int, p_missing int) returns backup_log
language plpgsql security definer set search_path = public as $$
declare cur jsonb := project_counts(p_project); k text; b backup_log;
begin
  for k in select jsonb_object_keys(cur) loop
    if (cur->>k)::bigint is distinct from (p_counts->>k)::bigint then
      raise exception 'Bản trên PC chưa khớp với web (%: PC % / web %). Có người vừa nhập liệu, hãy sao lưu lại', k, coalesce(p_counts->>k, '0'), cur->>k;
    end if;
  end loop;
  insert into backup_log(project_id, is_full, counts, files, files_missing)
  values (p_project, backup_is_full(p_project), cur, p_files, p_missing) returning * into b;
  return b;
end $$;
revoke execute on function public.backup_record(uuid, jsonb, int, int), public.project_counts(uuid), public.backup_is_full(uuid) from public, anon;
grant execute on function public.backup_record(uuid, jsonb, int, int), public.project_counts(uuid), public.backup_is_full(uuid) to authenticated;
grant select on public.backup_log to authenticated;
