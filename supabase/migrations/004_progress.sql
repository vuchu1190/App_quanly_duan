-- =====================================================================
-- Giai đoạn 2: tiến độ thi công, bản vẽ mặt bằng, vùng phân khu
-- Đã chốt 03/12/2026:
--  · CBKT nhập khối lượng LŨY KẾ đã làm xong; app tự tính % = KL ÷ KL thiết kế.
--    Hạng mục chưa có KL thiết kế thì nhập % tay.
--  · Không duyệt: gửi là có hiệu lực. CHT (và Quản trị) sửa / xóa được, có nhật ký.
--  · Ảnh không bắt buộc, đính sau được.
--  · Bản vẽ là ảnh JPG/PNG, mỗi dự án nhiều tờ; vùng phân khu là đa giác, tọa độ 0..1 theo ảnh.
-- =====================================================================

create table public.progress_updates (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id),
  zone_id uuid not null references public.zones(id),
  work_item_id uuid not null references public.work_items(id),
  date date not null default current_date,
  qty_done numeric(18,2) check (qty_done is null or qty_done >= 0),   -- khối lượng lũy kế đã làm xong
  pct numeric(7,2) not null check (pct >= 0),                          -- % lũy kế (tự tính nếu có KL thiết kế)
  note text,
  images text[] not null default '{}',
  created_by uuid, created_at timestamptz default now(),
  updated_by uuid, updated_at timestamptz default now()
);
create index progress_updates_wi on public.progress_updates (work_item_id, date desc, created_at desc);
create index progress_updates_project on public.progress_updates (project_id, date desc);

-- Kiểm tra hạng mục thuộc phân khu, phân khu thuộc dự án; tính % từ khối lượng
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
    new.pct := round(new.qty_done / dq * 100, 2);
  elsif new.pct is null then
    raise exception 'Hạng mục chưa có khối lượng thiết kế, hãy nhập %% hoàn thành';
  end if;
  if new.pct > 100 and coalesce(dq, 0) = 0 then raise exception '%% hoàn thành tối đa 100'; end if;
  return new;
end $$;

create trigger t_check before insert or update on public.progress_updates for each row execute function public.progress_check();
create trigger t_stamp before insert or update on public.progress_updates for each row execute function public.stamp();
create trigger t_log after insert or update or delete on public.progress_updates for each row execute function public.log_change();

alter table public.progress_updates enable row level security;
create policy p_sel on public.progress_updates for select to authenticated using (in_project(project_id));
create policy p_ins on public.progress_updates for insert to authenticated with check (has_role(project_id, array['CBKT','CHT']));
create policy p_upd on public.progress_updates for update to authenticated using (has_role(project_id, array['CHT'])) with check (has_role(project_id, array['CHT']));
create policy p_del on public.progress_updates for delete to authenticated using (has_role(project_id, array['CHT']));

-- % mới nhất của từng hạng mục (lần cập nhật có ngày lớn nhất, cùng ngày thì lần nhập sau)
create view public.work_item_progress with (security_invoker = true) as
select distinct on (pu.work_item_id)
       pu.work_item_id, pu.zone_id, pu.project_id, pu.id as update_id, pu.date, pu.qty_done, pu.pct, pu.created_by, pu.created_at
from public.progress_updates pu
order by pu.work_item_id, pu.date desc, pu.created_at desc;

-- ---------- Bản vẽ mặt bằng ----------
create table public.drawings (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  name text not null,
  image_path text not null,
  width int not null,
  height int not null,
  sort int not null default 0,
  created_by uuid, created_at timestamptz default now(),
  updated_by uuid, updated_at timestamptz default now()
);

create table public.drawing_shapes (
  id uuid primary key default gen_random_uuid(),
  drawing_id uuid not null references public.drawings(id) on delete cascade,
  zone_id uuid not null references public.zones(id) on delete cascade,
  points jsonb not null,           -- [[x, y], ...] với x, y từ 0 đến 1 theo chiều rộng / cao ảnh
  constraint shape_points_chk check (jsonb_typeof(points) = 'array' and jsonb_array_length(points) >= 3)
);

create or replace function public.shape_check() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from drawings d join zones z on z.project_id = d.project_id
                 where d.id = new.drawing_id and z.id = new.zone_id) then
    raise exception 'Phân khu không thuộc dự án của bản vẽ';
  end if;
  return new;
end $$;
create trigger t_check before insert or update on public.drawing_shapes for each row execute function public.shape_check();

create trigger t_stamp before insert or update on public.drawings for each row execute function public.stamp();
create trigger t_log after insert or update or delete on public.drawings for each row execute function public.log_change();
create trigger t_log after insert or update or delete on public.drawing_shapes for each row execute function public.log_change();

alter table public.drawings enable row level security;
alter table public.drawing_shapes enable row level security;
create policy p_sel on public.drawings for select to authenticated using (in_project(project_id));
create policy p_all on public.drawings for all to authenticated using (has_role(project_id, array['QS','CHT'])) with check (has_role(project_id, array['QS','CHT']));
create policy p_sel on public.drawing_shapes for select to authenticated
  using (exists (select 1 from drawings d where d.id = drawing_id and in_project(d.project_id)));
create policy p_all on public.drawing_shapes for all to authenticated
  using (exists (select 1 from drawings d where d.id = drawing_id and has_role(d.project_id, array['QS','CHT'])))
  with check (exists (select 1 from drawings d where d.id = drawing_id and has_role(d.project_id, array['QS','CHT'])));

-- ---------- Đính ảnh sau: thêm bảng tiến độ (người nhập hoặc CHT) ----------
create or replace function public.add_images(p_table text, p_id uuid, p_paths text[]) returns void
language plpgsql security definer set search_path = public as $$
declare proj uuid; st text; creator uuid;
begin
  if p_table = 'progress_updates' then
    select project_id, created_by into proj, creator from progress_updates where id = p_id;
    if proj is null then raise exception 'Không tìm thấy lần cập nhật'; end if;
    if not (creator = auth.uid() or has_role(proj, array['CHT'])) then raise exception 'Chỉ người nhập hoặc Chỉ huy trưởng được thêm ảnh'; end if;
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
