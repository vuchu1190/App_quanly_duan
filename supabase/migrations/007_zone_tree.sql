-- =====================================================================
-- 007 · Cây vị trí nhiều cấp (v2.1)
-- Đã chốt 07/12/2026:
--  · Phân khu (bảng zones) lồng nhau được: Tháp → Tầng → Khu / Căn → Phòng …, mỗi nhánh
--    sâu bao nhiêu tùy ý (tối đa 8 cấp). Cần thì thêm cấp con, không cần thì gắn hạng mục luôn.
--  · Hạng mục (work_items) gắn vào BẤT KỲ vị trí nào. PO, phiếu, tiến độ, phiếu chi vẫn lưu
--    zone_id + work_item_id như cũ → luật ghi sổ không đổi.
--  · Mã vị trí chỉ cần không trùng trong cùng một vị trí cha (T05 có ở cả Tháp 1 và Tháp 2).
--  · Tên gọi các cấp (projects.level_names) chỉ là nhãn cột báo cáo. QS, CHT, Quản trị đặt được.
--  · Hàm zone_clone: nhân bản một vị trí (ví dụ Tầng 05) thành nhiều vị trí anh em
--    (Tầng 06…30) kèm toàn bộ cây con và hạng mục, trong MỘT giao dịch.
-- Dữ liệu cũ: không cần chuyển. Mọi phân khu hiện có thành vị trí cấp 1 (parent_id rỗng).
-- Quay lại (khi chưa có vị trí con nào):
--   drop function zone_clone, zone_copy_children, set_level_names;
--   drop trigger t_tree on zones; drop function zone_tree_check;
--   drop index zones_code_uniq; alter table zones drop column parent_id;
--   alter table zones add constraint zones_project_id_code_key unique (project_id, code);
--   alter table projects drop column level_names;
-- =====================================================================

alter table public.zones add column parent_id uuid references public.zones(id) on delete restrict;
create index zones_parent on public.zones (parent_id);
alter table public.zones drop constraint zones_project_id_code_key;
create unique index zones_code_uniq on public.zones (project_id, coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), code);

alter table public.projects add column level_names text[] not null default '{}';

-- Vị trí cha phải cùng dự án, không tạo vòng lặp, tối đa 8 cấp
create or replace function public.zone_tree_check() returns trigger
language plpgsql security definer set search_path = public as $$
declare pp uuid; cur uuid; d int := 1;
begin
  if new.parent_id is null then return new; end if;
  if new.parent_id = new.id then raise exception 'Vị trí không thể là con của chính nó'; end if;
  select project_id into pp from zones where id = new.parent_id;
  if pp is distinct from new.project_id then raise exception 'Vị trí cha phải cùng dự án'; end if;
  cur := new.parent_id;
  while cur is not null loop
    d := d + 1;
    if cur = new.id then raise exception 'Không chuyển vị trí vào nhánh con của chính nó'; end if;
    if d > 8 then raise exception 'Cây vị trí tối đa 8 cấp'; end if;
    select parent_id into cur from zones where id = cur;
  end loop;
  return new;
end $$;
create trigger t_tree before insert or update of parent_id, project_id on public.zones for each row execute function public.zone_tree_check();

-- Đặt tên các cấp (QS, CHT, Quản trị)
create or replace function public.set_level_names(p_project uuid, p_names text[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not has_role(p_project, array['QS','CHT']) then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
  update projects set level_names = coalesce(array_remove(p_names, ''), '{}') where id = p_project;
end $$;

-- Chép cây con của p_src sang p_dst (chạy theo quyền người gọi: QS / CHT mới thêm được).
-- p_find / p_repl: thay chữ trong tên vị trí con, ví dụ "Căn 05-01" → "Căn 06-01".
create or replace function public.zone_copy_children(p_src uuid, p_dst uuid, p_qty boolean, p_find text, p_repl text) returns void
language plpgsql set search_path = public as $$
declare c record; nid uuid; pid uuid;
begin
  select project_id into pid from zones where id = p_dst;
  insert into work_items(zone_id, code, name, unit, design_qty, sort)
  select p_dst, w.code, w.name, w.unit, case when p_qty then w.design_qty else 0 end, w.sort
  from work_items w
  where w.zone_id = p_src and w.active
    and not exists (select 1 from work_items x where x.zone_id = p_dst and x.code = w.code);
  for c in select * from zones where parent_id = p_src and active order by sort, code loop
    select id into nid from zones where parent_id = p_dst and code = c.code;
    if nid is null then
      insert into zones(project_id, parent_id, code, name, sort)
      values (pid, p_dst, c.code,
              case when coalesce(p_find, '') = '' then c.name else replace(c.name, p_find, coalesce(p_repl, '')) end, c.sort)
      returning id into nid;
    end if;
    perform zone_copy_children(c.id, nid, p_qty, p_find, p_repl);
  end loop;
end $$;

-- p_targets: [{"code":"T06","name":"Tầng 06","repl":"06"}, …] → vị trí anh em của p_src.
-- Vị trí đã có (trùng mã) thì chỉ bổ sung phần còn thiếu. Trả về số vị trí, hạng mục đã tạo.
create or replace function public.zone_clone(p_src uuid, p_targets jsonb, p_qty boolean default true, p_find text default null)
returns jsonb language plpgsql set search_path = public as $$
declare s record; t jsonb; nid uuid; z0 int; w0 int; z1 int; w1 int;
begin
  select * into s from zones where id = p_src;
  if s.id is null then raise exception 'Không tìm thấy vị trí mẫu'; end if;
  if not has_role(s.project_id, array['QS','CHT']) then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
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
