-- =====================================================================
-- Web App Ban Thi công – MVP
-- Nguyên tắc: tồn kho / tồn quỹ luôn cộng từ phiếu đã ghi sổ, không lưu tay.
-- Mọi thay đổi trạng thái phiếu đi qua hàm *_action() để kiểm tra quyền và số liệu.
-- Trạng thái phiếu: draft (Nháp) · pending (Chờ duyệt) · posted (Đã ghi sổ) · cancelled (Đã hủy)
-- Vai trò theo dự án: QS · CBKT · CHT · THU_QUY · KE_TOAN ; Quản trị = profiles.is_admin
-- =====================================================================

-- ---------- Người dùng & phân quyền ----------
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  full_name text,
  is_admin boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  owner_name text,
  start_date date,
  end_date date,
  cash_limit numeric(18,2) not null default 5000000,   -- hạn mức phiếu chi cần CHT duyệt
  warehouse_id uuid,                                    -- kho dự án mặc định (tự tạo)
  active boolean not null default true,
  created_by uuid, created_at timestamptz default now(),
  updated_by uuid, updated_at timestamptz default now()
);

create table public.project_roles (
  user_id uuid not null references public.profiles(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  role text not null check (role in ('QS','CBKT','CHT','THU_QUY','KE_TOAN')),
  primary key (user_id, project_id, role)
);

-- ---------- Hàm quyền ----------
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin from profiles where id = auth.uid() and active), false)
$$;

create or replace function public.has_role(p uuid, roles text[]) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or exists (
    select 1 from project_roles r join profiles pr on pr.id = r.user_id and pr.active
    where r.user_id = auth.uid() and r.project_id = p and r.role = any(roles))
$$;

create or replace function public.in_project(p uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.has_role(p, array['QS','CBKT','CHT','THU_QUY','KE_TOAN'])
$$;

create or replace function public.has_any_role(roles text[]) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or exists (
    select 1 from project_roles r join profiles pr on pr.id = r.user_id and pr.active
    where r.user_id = auth.uid() and r.role = any(roles))
$$;

-- ---------- Tiện ích chung ----------
-- Lưu vết người tạo / sửa (không cho người dùng tự điền giả)
create or replace function public.stamp() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
    new.created_at := now();
  else
    new.created_by := old.created_by;
    new.created_at := old.created_at;
  end if;
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  new.updated_at := now();
  return new;
end $$;

create table public.counters (key text primary key, n int not null);

-- Số phiếu liên tục theo loại, dự án, năm: NK-DA01-2026-0001
create or replace function public.next_no(prefix text, proj uuid, d date) returns text
language plpgsql security definer set search_path = public as $$
declare pcode text; k text; v int;
begin
  select code into pcode from projects where id = proj;
  k := prefix || '-' || coalesce(pcode, 'X') || '-' || extract(year from coalesce(d, current_date))::int;
  insert into counters values (k, 1)
    on conflict (key) do update set n = counters.n + 1 returning n into v;
  return k || '-' || lpad(v::text, 4, '0');
end $$;

-- ---------- Khóa sổ ----------
create table public.period_locks (
  project_id uuid not null references public.projects(id) on delete cascade,
  month date not null,                      -- ngày 1 của tháng
  locked boolean not null default true,
  note text,
  updated_by uuid default auth.uid(),
  updated_at timestamptz default now(),
  primary key (project_id, month)
);

create or replace function public.assert_open(p uuid, d date) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if exists (select 1 from period_locks where project_id = p and month = date_trunc('month', d)::date and locked) then
    raise exception 'Kỳ %/% đã khóa sổ, không tạo hay sửa phiếu được', extract(month from d), extract(year from d);
  end if;
end $$;

-- ---------- Nhật ký ----------
create table public.audit_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  user_id uuid default auth.uid(),
  table_name text not null,
  record_id text,
  action text not null,
  old_data jsonb,
  new_data jsonb
);

create or replace function public.log_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare act text := lower(tg_op); o jsonb; n jsonb;
begin
  if tg_op <> 'INSERT' then o := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then n := to_jsonb(new); end if;
  if tg_op = 'UPDATE' and o ? 'status' and (o->>'status') is distinct from (n->>'status') then
    act := 'status:' || coalesce(o->>'status','') || '>' || coalesce(n->>'status','');
  end if;
  if tg_op = 'UPDATE' and o = n then return null; end if;
  insert into audit_log(table_name, record_id, action, old_data, new_data)
  values (tg_table_name, coalesce(n->>'id', o->>'id', n->>'project_id'), act, o, n);
  return null;
end $$;

-- ---------- Danh mục ----------
create table public.units (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  active boolean not null default true
);

create table public.warehouses (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  kind text not null default 'project' check (kind in ('central','project')),
  project_id uuid references public.projects(id) on delete set null,
  active boolean not null default true
);
alter table public.projects add constraint projects_wh_fk foreign key (warehouse_id) references public.warehouses(id);

create table public.crews (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  leader text, phone text,
  active boolean not null default true
);

create table public.cancel_reasons (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  active boolean not null default true
);

create table public.expense_categories (
  id uuid primary key default gen_random_uuid(),
  parent_id uuid references public.expense_categories(id),
  code text not null unique,
  name text not null,
  active boolean not null default true
);

create table public.items (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('VT','CCDC','TS')),        -- vật tư / CCDC / tài sản
  code text not null unique,
  name text not null,
  unit_id uuid not null references public.units(id),
  category text check (category in ('CHINH','PHU')),             -- chỉ với vật tư
  spec text,
  images text[] not null default '{}',
  note text,
  active boolean not null default true,
  created_by uuid, created_at timestamptz default now(),
  updated_by uuid, updated_at timestamptz default now(),
  constraint items_category_chk check (kind <> 'VT' or category is not null)
);

-- Dự án → Phân khu → Hạng mục
create table public.zones (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  code text not null,
  name text not null,
  sort int not null default 0,
  active boolean not null default true,
  unique (project_id, code)
);

create table public.work_items (
  id uuid primary key default gen_random_uuid(),
  zone_id uuid not null references public.zones(id) on delete restrict,
  code text not null,
  name text not null,
  unit text not null default 'm²',
  design_qty numeric(18,2) not null default 0,
  sort int not null default 0,
  active boolean not null default true,
  unique (zone_id, code)
);

-- Tạo kho dự án tự động khi tạo dự án
create or replace function public.project_after_insert() returns trigger
language plpgsql security definer set search_path = public as $$
declare wid uuid;
begin
  insert into warehouses(code, name, kind, project_id)
  values ('K-' || new.code, 'Kho dự án ' || new.name, 'project', new.id)
  returning id into wid;
  update projects set warehouse_id = wid where id = new.id;
  return null;
end $$;

-- ---------- PO vật tư ----------
create table public.pos (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id),
  no text unique,
  date date not null default current_date,
  source_wh_id uuid references public.warehouses(id),
  basis text not null,
  attachments text[] not null default '{}',
  po_type text not null default 'GOC' check (po_type in ('GOC','BO_SUNG','PHAT_SINH')),
  status text not null default 'draft' check (status in ('draft','sent','supplying','done','closed')),
  note text,
  created_by uuid, created_at timestamptz default now(),
  updated_by uuid, updated_at timestamptz default now()
);

create table public.po_lines (
  id uuid primary key default gen_random_uuid(),
  po_id uuid not null references public.pos(id) on delete cascade,
  zone_id uuid not null references public.zones(id),
  work_item_id uuid not null references public.work_items(id),
  item_id uuid not null references public.items(id),
  qty numeric(18,2) not null check (qty >= 0),
  need_date date,
  note text,
  sort int not null default 0
);

-- ---------- Phiếu kho vật tư ----------
-- Loại: NK nhập kho (theo PO) · XK xuất cho tổ đội · TL tổ đội trả lại kho dự án
--       TT trả lại kho tổng · XH xuất hủy · DK tồn đầu kỳ (Quản trị, nhập một lần)
create table public.stock_vouchers (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id),
  type text not null check (type in ('NK','XK','TL','TT','XH','DK')),
  no text unique,
  date date not null default current_date,
  warehouse_id uuid not null references public.warehouses(id),
  po_id uuid references public.pos(id),
  central_no text,                         -- số phiếu xuất của Tổng kho
  crew_id uuid references public.crews(id),
  cancel_reason_id uuid references public.cancel_reasons(id),
  reason text,                             -- lý do trả kho tổng
  deliverer text,
  receiver text,
  description text,
  images text[] not null default '{}',
  status text not null default 'draft' check (status in ('draft','pending','posted','cancelled')),
  reject_reason text,
  submitted_at timestamptz,
  posted_at timestamptz,
  posted_by uuid,
  approved_by uuid,
  created_by uuid, created_at timestamptz default now(),
  updated_by uuid, updated_at timestamptz default now()
);

create table public.stock_lines (
  id uuid primary key default gen_random_uuid(),
  voucher_id uuid not null references public.stock_vouchers(id) on delete cascade,
  item_id uuid not null references public.items(id),
  qty numeric(18,2) not null check (qty > 0),
  po_line_id uuid references public.po_lines(id) on delete restrict,
  zone_id uuid references public.zones(id),
  work_item_id uuid references public.work_items(id),
  note text,
  sort int not null default 0
);

-- ---------- CCDC & tài sản ----------
create table public.assets (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.items(id),
  code text not null unique,
  serial text,
  qty numeric(18,2) not null default 1,
  original_value numeric(18,2) not null default 0,
  residual_value numeric(18,2) not null default 0,
  residual_updated_at timestamptz,
  project_id uuid references public.projects(id),          -- null = không còn ở dự án nào (đã về Tổng kho)
  transit_to_project_id uuid references public.projects(id),
  holder text,                                              -- người / tổ đội đang giữ
  status text not null default 'TRONG_KHO'
    check (status in ('TRONG_KHO','DANG_DUNG','HONG','MAT','TREN_DUONG','DA_DIEU_CHUYEN')),
  received_date date,
  images text[] not null default '{}',
  note text,
  created_voucher_id uuid,
  last_voucher_id uuid,
  created_by uuid, created_at timestamptz default now(),
  updated_by uuid, updated_at timestamptz default now()
);

create table public.asset_value_history (
  id bigserial primary key,
  asset_id uuid not null references public.assets(id) on delete cascade,
  value numeric(18,2) not null,
  note text,
  updated_by uuid default auth.uid(),
  updated_at timestamptz not null default now()
);

-- Loại: NHAN nhận về · GIAO giao sử dụng · THU_HOI thu hồi · DIEU_CHUYEN điều chuyển đi · HONG_MAT báo hỏng/mất
create table public.asset_vouchers (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id),
  type text not null check (type in ('NHAN','GIAO','THU_HOI','DIEU_CHUYEN','HONG_MAT')),
  no text unique,
  date date not null default current_date,
  source text,                         -- NHAN: Tổng kho / dự án khác / mua mới
  to_project_id uuid references public.projects(id),   -- DIEU_CHUYEN: null = về Tổng kho
  holder text,                         -- GIAO: người / tổ đội nhận
  carrier text,                        -- DIEU_CHUYEN: người vận chuyển
  responsible text,                    -- HONG_MAT: người chịu trách nhiệm
  description text,
  images text[] not null default '{}',
  status text not null default 'draft' check (status in ('draft','pending','posted','cancelled')),
  reject_reason text,
  submitted_at timestamptz,
  posted_at timestamptz,
  posted_by uuid,
  approved_by uuid,
  created_by uuid, created_at timestamptz default now(),
  updated_by uuid, updated_at timestamptz default now()
);

create table public.asset_voucher_lines (
  id uuid primary key default gen_random_uuid(),
  voucher_id uuid not null references public.asset_vouchers(id) on delete cascade,
  asset_id uuid references public.assets(id),
  -- Thẻ mới (chỉ với NHAN khi mua mới / chưa có thẻ)
  new_item_id uuid references public.items(id),
  new_code text,
  new_serial text,
  new_qty numeric(18,2),
  new_value numeric(18,2),
  condition text check (condition in ('TOT','HONG','MAT')),  -- THU_HOI: TOT/HONG ; HONG_MAT: HONG/MAT
  note text,
  prev jsonb,                          -- trạng thái thẻ trước khi ghi sổ, để bỏ ghi
  sort int not null default 0
);

-- ---------- Quỹ tiền mặt ----------
create table public.cash_vouchers (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id),
  type text not null check (type in ('PT','PC')),
  no text unique,
  date date not null default current_date,
  person text not null,
  source text,                                    -- PT: nguồn thu
  expense_category_id uuid references public.expense_categories(id),  -- PC
  reason text not null,
  amount numeric(18,2) not null check (amount > 0),
  zone_id uuid references public.zones(id),
  work_item_id uuid references public.work_items(id),
  images text[] not null default '{}',
  status text not null default 'draft' check (status in ('draft','pending','posted','cancelled')),
  reject_reason text,
  submitted_at timestamptz,
  posted_at timestamptz,
  posted_by uuid,
  approved_by uuid,
  created_by uuid, created_at timestamptz default now(),
  updated_by uuid, updated_at timestamptz default now()
);

-- =====================================================================
-- Khung bảo vệ phiếu: chỉ sửa được khi Nháp, trạng thái chỉ đổi qua hàm *_action
-- =====================================================================
create or replace function public.via_rpc() returns boolean language sql stable as $$
  select coalesce(current_setting('app.rpc', true), '') = 'on'
$$;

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
    if old.status <> 'draft' then raise exception 'Chỉ xóa được phiếu Nháp'; end if;
  end if;
  return coalesce(new, old);
end $$;

create or replace function public.guard_lines() returns trigger language plpgsql
security definer set search_path = public as $$
declare st text; vid uuid;
begin
  if public.via_rpc() then return coalesce(new, old); end if;
  if tg_op = 'DELETE' then vid := old.voucher_id; else vid := new.voucher_id; end if;
  execute format('select status from %I where id = $1', tg_argv[0]) into st using vid;
  if st is distinct from 'draft' then raise exception 'Phiếu không ở trạng thái Nháp, không sửa được dòng'; end if;
  if tg_op = 'UPDATE' and old.voucher_id <> new.voucher_id then raise exception 'Không chuyển dòng sang phiếu khác'; end if;
  if tg_argv[0] = 'asset_vouchers' and tg_op <> 'DELETE' then new.prev := null; end if;
  return coalesce(new, old);
end $$;

create or replace function public.guard_asset() returns trigger language plpgsql
security definer set search_path = public as $$
begin
  if public.via_rpc() then return new; end if;
  if tg_op = 'INSERT' then raise exception 'Thẻ CCDC/tài sản được tạo qua phiếu Nhận về dự án'; end if;
  if new.status is distinct from old.status or new.project_id is distinct from old.project_id
     or new.transit_to_project_id is distinct from old.transit_to_project_id or new.holder is distinct from old.holder
     or new.residual_value is distinct from old.residual_value or new.last_voucher_id is distinct from old.last_voucher_id
     or new.created_voucher_id is distinct from old.created_voucher_id or new.item_id is distinct from old.item_id then
    raise exception 'Vị trí, người giữ, tình trạng, giá trị còn lại chỉ đổi qua phiếu hoặc nút Cập nhật giá trị';
  end if;
  return new;
end $$;

-- PO: chỉ sửa khi chưa Đóng; trạng thái đổi qua po_action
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
    if old.status <> 'draft' then raise exception 'Chỉ xóa được PO Nháp'; end if;
  end if;
  return coalesce(new, old);
end $$;

create or replace function public.guard_po_lines() returns trigger language plpgsql
security definer set search_path = public as $$
declare st text;
begin
  if public.via_rpc() then return coalesce(new, old); end if;
  select status into st from pos where id = coalesce(new.po_id, old.po_id);
  if st = 'closed' then raise exception 'PO đã đóng, không sửa được dòng'; end if;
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

-- Gắn trigger
create trigger t_stamp before insert or update on public.projects for each row execute function public.stamp();
create trigger t_stamp before insert or update on public.items for each row execute function public.stamp();
create trigger t_stamp before insert or update on public.pos for each row execute function public.stamp();
create trigger t_stamp before insert or update on public.stock_vouchers for each row execute function public.stamp();
create trigger t_stamp before insert or update on public.asset_vouchers for each row execute function public.stamp();
create trigger t_stamp before insert or update on public.cash_vouchers for each row execute function public.stamp();
create trigger t_stamp before insert or update on public.assets for each row execute function public.stamp();

create trigger t_project_wh after insert on public.projects for each row execute function public.project_after_insert();

create trigger t_guard before insert or update or delete on public.stock_vouchers for each row execute function public.guard_voucher();
create trigger t_guard before insert or update or delete on public.asset_vouchers for each row execute function public.guard_voucher();
create trigger t_guard before insert or update or delete on public.cash_vouchers for each row execute function public.guard_voucher();
create trigger t_guard before insert or update or delete on public.stock_lines for each row execute function public.guard_lines('stock_vouchers');
create trigger t_guard before insert or update or delete on public.asset_voucher_lines for each row execute function public.guard_lines('asset_vouchers');
create trigger t_guard before insert or update on public.assets for each row execute function public.guard_asset();
create trigger t_guard before insert or update or delete on public.pos for each row execute function public.guard_po();
create trigger t_guard before insert or update or delete on public.po_lines for each row execute function public.guard_po_lines();

do $$
declare t text;
begin
  foreach t in array array['projects','project_roles','profiles','items','zones','work_items','units','warehouses','crews',
    'cancel_reasons','expense_categories','pos','po_lines','stock_vouchers','stock_lines','assets','asset_vouchers',
    'asset_voucher_lines','cash_vouchers','period_locks'] loop
    execute format('create trigger t_log after insert or update or delete on public.%I for each row execute function public.log_change()', t);
  end loop;
end $$;

-- =====================================================================
-- Views: tồn kho, tiến độ cấp hàng, tồn quỹ (chạy theo quyền người xem)
-- =====================================================================
create view public.stock_moves with (security_invoker = true) as
select l.id as line_id, v.id as voucher_id, v.project_id, v.type, v.no, v.date, v.warehouse_id,
       v.crew_id, v.cancel_reason_id, v.po_id, l.item_id, l.po_line_id, l.zone_id, l.work_item_id,
       l.qty, l.note,
       case when v.type in ('NK','TL','DK') then l.qty else -l.qty end as signed_qty
from public.stock_lines l join public.stock_vouchers v on v.id = l.voucher_id
where v.status = 'posted';

create view public.stock_balance with (security_invoker = true) as
select warehouse_id, item_id, sum(signed_qty) as qty
from public.stock_moves group by warehouse_id, item_id;

create view public.po_line_progress with (security_invoker = true) as
select pl.id, pl.po_id, pl.zone_id, pl.work_item_id, pl.item_id, pl.qty, pl.need_date, pl.note, pl.sort,
       po.project_id, po.no as po_no, po.po_type, po.status as po_status, po.date as po_date,
       coalesce(sum(m.qty) filter (where m.type = 'NK'), 0) as received,
       coalesce(sum(m.qty) filter (where m.type = 'TT'), 0) as returned,
       coalesce(sum(m.qty) filter (where m.type = 'NK'), 0) - coalesce(sum(m.qty) filter (where m.type = 'TT'), 0) as supplied
from public.po_lines pl
join public.pos po on po.id = pl.po_id
left join public.stock_moves m on m.po_line_id = pl.id
group by pl.id, po.id;

create view public.cash_balance with (security_invoker = true) as
select project_id, sum(case when type = 'PT' then amount else -amount end) as balance
from public.cash_vouchers where status = 'posted' group by project_id;

-- =====================================================================
-- Kiểm tra số liệu khi ghi sổ / bỏ ghi
-- =====================================================================
-- Tồn kho không được âm tại bất kỳ ngày nào
create or replace function public.assert_stock_ok(wh uuid, itm uuid) returns void
language plpgsql security definer set search_path = public as $$
declare bad record;
begin
  select d, run into bad from (
    select d, sum(q) over (order by d) as run
    from (select date as d, sum(signed_qty) as q from stock_moves where warehouse_id = wh and item_id = itm group by date) x
  ) s where run < -0.0001 order by d limit 1;
  if found then
    raise exception 'Không đủ tồn kho: % (thiếu % vào ngày %)',
      (select code || ' - ' || name from items where id = itm), -bad.run, to_char(bad.d, 'DD/MM/YYYY');
  end if;
end $$;

-- Tồn quỹ không được âm tại bất kỳ ngày nào
create or replace function public.assert_cash_ok(p uuid) returns void
language plpgsql security definer set search_path = public as $$
declare bad record;
begin
  select d, run into bad from (
    select d, sum(q) over (order by d) as run
    from (select date as d, sum(case when type = 'PT' then amount else -amount end) as q
          from cash_vouchers where project_id = p and status = 'posted' group by date) x
  ) s where run < -0.001 order by d limit 1;
  if found then
    raise exception 'Tồn quỹ bị âm % đồng vào ngày %', to_char(-bad.run, 'FM999G999G999G999'), to_char(bad.d, 'DD/MM/YYYY');
  end if;
end $$;

-- Cập nhật trạng thái PO theo số đã cấp
create or replace function public.refresh_po_status(p_po uuid) returns void
language plpgsql security definer set search_path = public as $$
declare st text; has_in boolean; all_done boolean;
begin
  if p_po is null then return; end if;
  select status into st from pos where id = p_po;
  if st not in ('sent','supplying','done') then return; end if;
  select bool_or(received > 0), bool_and(supplied >= qty) into has_in, all_done from po_line_progress where po_id = p_po;
  perform set_config('app.rpc', 'on', true);
  update pos set status = case when coalesce(all_done, false) and coalesce(has_in, false) then 'done'
                              when coalesce(has_in, false) then 'supplying' else 'sent' end
  where id = p_po;
end $$;

-- Quyền bỏ ghi sổ: CHT mọi phiếu dự án mình; người lập trong 24 giờ đầu
create or replace function public.can_unpost(p uuid, creator uuid, posted timestamptz, maker_roles text[]) returns boolean
language sql stable security definer set search_path = public as $$
  select has_role(p, array['CHT'])
      or (creator = auth.uid() and posted > now() - interval '24 hours' and has_role(p, maker_roles))
$$;

-- =====================================================================
-- Thao tác phiếu kho
-- action: submit (Ghi sổ / Gửi duyệt) · withdraw (Rút lại) · approve · reject · unpost · cancel
-- =====================================================================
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

-- =====================================================================
-- Thao tác PO: send (Gửi Tổng kho) · close (Đóng) · reopen (Mở lại)
-- =====================================================================
create or replace function public.po_action(p_id uuid, p_action text) returns text
language plpgsql security definer set search_path = public as $$
declare p pos;
begin
  perform set_config('app.rpc', 'on', true);
  select * into p from pos where id = p_id for update;
  if not found then raise exception 'Không tìm thấy PO'; end if;
  if not has_role(p.project_id, array['QS']) then raise exception 'Chỉ QS được thao tác PO'; end if;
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

-- =====================================================================
-- Thao tác phiếu quỹ
-- =====================================================================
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

-- =====================================================================
-- Thao tác phiếu CCDC / tài sản
-- =====================================================================
create or replace function public.asset_post_lines(v asset_vouchers) returns void
language plpgsql security definer set search_path = public as $$
declare l asset_voucher_lines; a assets; kind text; newid uuid; ncode text;
begin
  for l in select * from asset_voucher_lines where voucher_id = v.id order by sort loop
    if l.asset_id is null then
      if v.type <> 'NHAN' then raise exception 'Dòng chưa chọn thẻ CCDC / tài sản'; end if;
      select i.kind into kind from items i where i.id = l.new_item_id;
      if kind is null or kind not in ('CCDC','TS') then raise exception 'Thẻ mới phải chọn danh mục CCDC hoặc tài sản'; end if;
      ncode := coalesce(nullif(trim(l.new_code), ''), next_no(case kind when 'TS' then 'TS' else 'CC' end, v.project_id, v.date));
      insert into assets(item_id, code, serial, qty, original_value, residual_value, residual_updated_at, project_id, status,
                         received_date, created_voucher_id, last_voucher_id)
      values (l.new_item_id, ncode, l.new_serial, coalesce(l.new_qty, 1), coalesce(l.new_value, 0), coalesce(l.new_value, 0), now(),
              v.project_id, 'TRONG_KHO', v.date, v.id, v.id)
      returning id into newid;
      update asset_voucher_lines set asset_id = newid, prev = null where id = l.id;
      continue;
    end if;

    select * into a from assets where id = l.asset_id for update;
    update asset_voucher_lines set prev = to_jsonb(a) where id = l.id;

    if v.type = 'NHAN' then
      if not ((a.status = 'TREN_DUONG' and a.transit_to_project_id = v.project_id) or (a.project_id is null and a.status = 'DA_DIEU_CHUYEN')) then
        raise exception 'Thẻ % không ở trạng thái chờ nhận về dự án này', a.code;
      end if;
      update assets set project_id = v.project_id, transit_to_project_id = null, status = 'TRONG_KHO', holder = null,
             received_date = v.date, last_voucher_id = v.id where id = a.id;
    else
      if a.project_id is distinct from v.project_id or a.status = 'TREN_DUONG' then
        raise exception 'Thẻ % không đang ở dự án này', a.code;
      end if;
      if v.type = 'GIAO' then
        if a.status not in ('TRONG_KHO','DANG_DUNG') then raise exception 'Thẻ % đang %, không giao được', a.code, a.status; end if;
        update assets set status = 'DANG_DUNG', holder = v.holder, last_voucher_id = v.id where id = a.id;
      elsif v.type = 'THU_HOI' then
        if a.status <> 'DANG_DUNG' then raise exception 'Thẻ % không đang được sử dụng', a.code; end if;
        update assets set status = case when l.condition = 'HONG' then 'HONG' else 'TRONG_KHO' end, holder = null,
               last_voucher_id = v.id where id = a.id;
      elsif v.type = 'DIEU_CHUYEN' then
        if a.status = 'MAT' then raise exception 'Thẻ % đã báo mất', a.code; end if;
        if v.to_project_id is not null then
          update assets set status = 'TREN_DUONG', transit_to_project_id = v.to_project_id, holder = null, last_voucher_id = v.id where id = a.id;
        else
          update assets set status = 'DA_DIEU_CHUYEN', project_id = null, holder = null, last_voucher_id = v.id where id = a.id;
        end if;
      elsif v.type = 'HONG_MAT' then
        if l.condition not in ('HONG','MAT') then raise exception 'Dòng thẻ % phải chọn Hỏng hoặc Mất', a.code; end if;
        update assets set status = l.condition, last_voucher_id = v.id where id = a.id;
      end if;
    end if;
  end loop;
end $$;

create or replace function public.asset_unpost_lines(v asset_vouchers) returns void
language plpgsql security definer set search_path = public as $$
declare l asset_voucher_lines; a assets;
begin
  for l in select * from asset_voucher_lines where voucher_id = v.id loop
    select * into a from assets where id = l.asset_id for update;
    if not found then continue; end if;
    if a.last_voucher_id is distinct from v.id then
      raise exception 'Thẻ % đã có phiếu sau phiếu này; bỏ ghi phiếu sau trước', a.code;
    end if;
    if l.prev is null and a.created_voucher_id = v.id then
      update asset_voucher_lines set asset_id = null where id = l.id;
      delete from assets where id = a.id;
    else
      update assets set status = l.prev->>'status',
        project_id = (l.prev->>'project_id')::uuid,
        transit_to_project_id = (l.prev->>'transit_to_project_id')::uuid,
        holder = l.prev->>'holder',
        received_date = (l.prev->>'received_date')::date,
        last_voucher_id = (l.prev->>'last_voucher_id')::uuid
      where id = a.id;
      update asset_voucher_lines set prev = null where id = l.id;
    end if;
  end loop;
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

-- Kế toán công ty cập nhật giá trị còn lại (lưu lịch sử)
create or replace function public.update_residual(p_asset uuid, p_value numeric, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare a assets;
begin
  perform set_config('app.rpc', 'on', true);
  select * into a from assets where id = p_asset for update;
  if not found then raise exception 'Không tìm thấy thẻ'; end if;
  if not (is_admin() or has_role(coalesce(a.project_id, a.transit_to_project_id), array['KE_TOAN'])) then
    raise exception 'Chỉ Kế toán công ty được cập nhật giá trị còn lại';
  end if;
  if p_value < 0 then raise exception 'Giá trị không được âm'; end if;
  update assets set residual_value = p_value, residual_updated_at = now() where id = a.id;
  insert into asset_value_history(asset_id, value, note) values (a.id, p_value, p_note);
end $$;

-- Gộp mã danh mục trùng (Quản trị)
create or replace function public.merge_items(p_keep uuid, p_drop uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Chỉ Quản trị được gộp mã'; end if;
  if p_keep = p_drop then raise exception 'Hai mã phải khác nhau'; end if;
  if (select kind from items where id = p_keep) is distinct from (select kind from items where id = p_drop) then
    raise exception 'Chỉ gộp được hai mã cùng loại';
  end if;
  perform set_config('app.rpc', 'on', true);
  update po_lines set item_id = p_keep where item_id = p_drop;
  update stock_lines set item_id = p_keep where item_id = p_drop;
  update assets set item_id = p_keep where item_id = p_drop;
  update asset_voucher_lines set new_item_id = p_keep where new_item_id = p_drop;
  update items set active = false, note = coalesce(note || ' · ', '') || 'Đã gộp vào ' || (select code from items where id = p_keep)
  where id = p_drop;
end $$;

-- Khóa / mở khóa sổ theo tháng (Quản trị)
create or replace function public.lock_period(p_project uuid, p_month date, p_lock boolean, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare m date := date_trunc('month', p_month)::date; e date := (date_trunc('month', p_month) + interval '1 month')::date; cnt int;
begin
  if not is_admin() then raise exception 'Chỉ Quản trị được khóa sổ'; end if;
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

-- Hồ sơ người dùng tự tạo khi đăng ký; người đầu tiên là Quản trị
-- Đính thêm ảnh / file vào phiếu bất kỳ lúc nào (kể cả đã ghi sổ). Ảnh không bắt buộc khi ghi sổ.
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

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles(id, email, full_name, is_admin)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)),
          not exists (select 1 from profiles));
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- =====================================================================
-- Phân quyền theo dòng (RLS)
-- =====================================================================
alter table public.profiles enable row level security;
alter table public.projects enable row level security;
alter table public.project_roles enable row level security;
alter table public.counters enable row level security;
alter table public.period_locks enable row level security;
alter table public.audit_log enable row level security;
alter table public.units enable row level security;
alter table public.warehouses enable row level security;
alter table public.crews enable row level security;
alter table public.cancel_reasons enable row level security;
alter table public.expense_categories enable row level security;
alter table public.items enable row level security;
alter table public.zones enable row level security;
alter table public.work_items enable row level security;
alter table public.pos enable row level security;
alter table public.po_lines enable row level security;
alter table public.stock_vouchers enable row level security;
alter table public.stock_lines enable row level security;
alter table public.assets enable row level security;
alter table public.asset_value_history enable row level security;
alter table public.asset_vouchers enable row level security;
alter table public.asset_voucher_lines enable row level security;
alter table public.cash_vouchers enable row level security;

-- Người dùng: ai đăng nhập cũng thấy tên (để hiện trên phiếu); chỉ Quản trị sửa
create policy p_sel on public.profiles for select to authenticated using (true);
create policy p_upd on public.profiles for update to authenticated using (is_admin()) with check (is_admin());

-- Tên dự án không nhạy cảm: ai đăng nhập cũng xem được (để chọn nơi điều chuyển). Ô chọn dự án chỉ hiện dự án được phân quyền.
create policy p_sel on public.projects for select to authenticated using (true);
create policy p_ins on public.projects for insert to authenticated with check (is_admin());
create policy p_upd on public.projects for update to authenticated using (is_admin()) with check (is_admin());

create policy p_sel on public.project_roles for select to authenticated using (user_id = auth.uid() or is_admin());
create policy p_all on public.project_roles for all to authenticated using (is_admin()) with check (is_admin());

create policy p_sel on public.period_locks for select to authenticated using (in_project(project_id));
create policy p_sel on public.audit_log for select to authenticated using (is_admin() or has_any_role(array['KE_TOAN','CHT']));

-- Danh mục dùng chung: ai cũng xem; QS/CBKT/CHT tạo nhanh; Quản trị toàn quyền
do $$
declare t text;
begin
  foreach t in array array['units','crews','cancel_reasons','expense_categories'] loop
    execute format('create policy p_sel on public.%I for select to authenticated using (true)', t);
    execute format('create policy p_ins on public.%I for insert to authenticated with check (has_any_role(array[''QS'',''CBKT'',''CHT'']))', t);
    execute format('create policy p_upd on public.%I for update to authenticated using (is_admin()) with check (is_admin())', t);
  end loop;
end $$;
create policy p_sel on public.warehouses for select to authenticated using (true);
create policy p_all on public.warehouses for all to authenticated using (is_admin()) with check (is_admin());

create policy p_sel on public.items for select to authenticated using (true);
create policy p_ins on public.items for insert to authenticated with check (has_any_role(array['QS','CBKT']));
create policy p_upd on public.items for update to authenticated using (is_admin() or created_by = auth.uid()) with check (is_admin() or created_by = auth.uid());

create policy p_sel on public.zones for select to authenticated using (in_project(project_id));
create policy p_all on public.zones for all to authenticated using (has_role(project_id, array['QS','CHT'])) with check (has_role(project_id, array['QS','CHT']));
create policy p_sel on public.work_items for select to authenticated using (exists (select 1 from zones z where z.id = zone_id and in_project(z.project_id)));
create policy p_all on public.work_items for all to authenticated
  using (exists (select 1 from zones z where z.id = zone_id and has_role(z.project_id, array['QS','CHT'])))
  with check (exists (select 1 from zones z where z.id = zone_id and has_role(z.project_id, array['QS','CHT'])));

-- PO: QS lập; người trong dự án xem
create policy p_sel on public.pos for select to authenticated using (in_project(project_id));
create policy p_all on public.pos for all to authenticated using (has_role(project_id, array['QS'])) with check (has_role(project_id, array['QS']));
create policy p_sel on public.po_lines for select to authenticated using (exists (select 1 from pos p where p.id = po_id and in_project(p.project_id)));
create policy p_all on public.po_lines for all to authenticated
  using (exists (select 1 from pos p where p.id = po_id and has_role(p.project_id, array['QS'])))
  with check (exists (select 1 from pos p where p.id = po_id and has_role(p.project_id, array['QS'])));

-- Phiếu (kho, CCDC, quỹ): người trong dự án xem; người lập tạo/sửa/xóa khi Nháp
create policy p_sel on public.stock_vouchers for select to authenticated using (in_project(project_id));
create policy p_ins on public.stock_vouchers for insert to authenticated with check (has_role(project_id, array['CBKT']));
create policy p_upd on public.stock_vouchers for update to authenticated using (has_role(project_id, array['CBKT'])) with check (has_role(project_id, array['CBKT']));
create policy p_del on public.stock_vouchers for delete to authenticated using (created_by = auth.uid() or is_admin());
create policy p_sel on public.stock_lines for select to authenticated using (exists (select 1 from stock_vouchers v where v.id = voucher_id and in_project(v.project_id)));
create policy p_all on public.stock_lines for all to authenticated
  using (exists (select 1 from stock_vouchers v where v.id = voucher_id and has_role(v.project_id, array['CBKT'])))
  with check (exists (select 1 from stock_vouchers v where v.id = voucher_id and has_role(v.project_id, array['CBKT'])));

create policy p_sel on public.asset_vouchers for select to authenticated using (in_project(project_id) or in_project(to_project_id));
create policy p_ins on public.asset_vouchers for insert to authenticated with check (has_role(project_id, array['CBKT']));
create policy p_upd on public.asset_vouchers for update to authenticated using (has_role(project_id, array['CBKT'])) with check (has_role(project_id, array['CBKT']));
create policy p_del on public.asset_vouchers for delete to authenticated using (created_by = auth.uid() or is_admin());
create policy p_sel on public.asset_voucher_lines for select to authenticated using (exists (select 1 from asset_vouchers v where v.id = voucher_id and (in_project(v.project_id) or in_project(v.to_project_id))));
create policy p_all on public.asset_voucher_lines for all to authenticated
  using (exists (select 1 from asset_vouchers v where v.id = voucher_id and has_role(v.project_id, array['CBKT'])))
  with check (exists (select 1 from asset_vouchers v where v.id = voucher_id and has_role(v.project_id, array['CBKT'])));

create policy p_sel on public.assets for select to authenticated
  using (in_project(project_id) or in_project(transit_to_project_id) or has_any_role(array['KE_TOAN']) or is_admin());
create policy p_upd on public.assets for update to authenticated using (has_role(project_id, array['CBKT'])) with check (has_role(project_id, array['CBKT']));
create policy p_sel on public.asset_value_history for select to authenticated using (exists (select 1 from assets a where a.id = asset_id));

create policy p_sel on public.cash_vouchers for select to authenticated using (has_role(project_id, array['CHT','THU_QUY','KE_TOAN']));
create policy p_ins on public.cash_vouchers for insert to authenticated with check (has_role(project_id, array['THU_QUY']));
create policy p_upd on public.cash_vouchers for update to authenticated using (has_role(project_id, array['THU_QUY'])) with check (has_role(project_id, array['THU_QUY']));
create policy p_del on public.cash_vouchers for delete to authenticated using (created_by = auth.uid() or is_admin());

-- =====================================================================
-- Dữ liệu mẫu ban đầu cho danh mục nhỏ
-- =====================================================================
insert into public.units(code, name) values
  ('m2','m²'), ('md','md'), ('tam','tấm'), ('kg','kg'), ('bao','bao'), ('cai','cái'), ('bo','bộ'), ('m3','m³'), ('lit','lít'), ('hop','hộp');
insert into public.warehouses(code, name, kind) values ('TK-NM', 'Tổng kho nhà máy', 'central');
insert into public.cancel_reasons(code, name) values
  ('VO-VC','Vỡ khi vận chuyển'), ('VO-CAT','Vỡ / hỏng khi cắt'), ('SAI-MAU','Sai màu vân, không dùng được'),
  ('THIEU-KK','Thiếu khi kiểm kê'), ('KHAC','Lý do khác');
insert into public.expense_categories(code, name) values ('CPC','Chi phí chung'), ('VC','Vận chuyển'), ('VTL','Vật tư mua lẻ'), ('MM','Máy móc, sửa chữa');
insert into public.expense_categories(code, name, parent_id) values
  ('CPC-VPP','Văn phòng phẩm', (select id from public.expense_categories where code='CPC')),
  ('CPC-DN','Điện, nước, internet', (select id from public.expense_categories where code='CPC')),
  ('CPC-TK','Tiếp khách', (select id from public.expense_categories where code='CPC')),
  ('VC-XE','Thuê xe, bốc xếp', (select id from public.expense_categories where code='VC')),
  ('VTL-PHU','Vật tư phụ mua tại chỗ', (select id from public.expense_categories where code='VTL')),
  ('MM-SC','Sửa chữa máy, thay lưỡi cắt', (select id from public.expense_categories where code='MM'));
