-- =====================================================================
-- 013 · Sổ tài sản & CCDC + Phiếu bàn giao (v2.4)
--  1. Thẻ tài sản / CCDC tự mang thông tin (tên, loại, ĐVT, nhóm, model, nguồn gốc, thời gian phân bổ…),
--     không còn phụ thuộc danh mục "CCDC / Tài sản" (danh mục chỉ còn Vật tư).
--     - Thẻ cũ: chép tên, loại, ĐVT, quy cách từ danh mục sang thẻ.
--     - Mã CCDC / tài sản trong danh mục CHƯA có thẻ (ví dụ MC01): tự tạo thẻ ở Tổng kho, SL 0, giữ nguyên mã,
--       để người dùng sửa lại số lượng, giá trị, nơi quản lý.
--     - Mã CCDC / tài sản trong danh mục chuyển sang Ngừng dùng (không xóa).
--  2. Tạo / sửa thẻ trực tiếp ở Sổ qua hàm asset_save() (mã tự sinh TS-0001 / CC-0001).
--     Đổi tình trạng (Trong kho, Đang sửa chữa, Hỏng, Mất, Thanh lý) và nơi quản lý sửa ở Sổ, ghi Nhật ký.
--     "Đang dùng" + người giữ chỉ có qua Phiếu bàn giao.
--     Xóa thẻ qua asset_delete(): chỉ khi thẻ chưa có phiếu nào; đã có phiếu thì chuyển Thanh lý.
--  3. Phiếu bàn giao = phiếu loại GIAO: bắt buộc người nhận + ngày giờ bàn giao (cột handed_at).
--     Dòng có thể giao một phần lô CCDC (cột qty): giao 2 / 4 cái → tách thẻ con CC-0001.1 (2 cái),
--     thẻ gốc còn 2 cái; nguyên giá, giá trị còn lại chia theo tỉ lệ số lượng (làm tròn đồng).
--     Bỏ ghi sổ phiếu → gộp lại như cũ.
--  4. Thẻ ở Tổng kho (không thuộc dự án nào): ai có quyền Xem ở CCDC & Tài sản đều thấy.
--  Phân quyền: dùng chung phân hệ "CCDC & Tài sản" (Xem / Sửa / Xóa) cho cả Sổ và Phiếu bàn giao.
--
-- Quay lại (rollback), chạy trong SQL Editor:
--   update public.items set active = true where kind in ('CCDC','TS');
--   (thẻ tự tạo từ danh mục có note bắt đầu bằng 'Chuyển từ danh mục' – xóa nếu muốn:
--    select set_config('app.rpc','on',false); delete from public.assets where note like 'Chuyển từ danh mục%' and created_voucher_id is null;)
--   drop function public.asset_save(uuid, jsonb); drop function public.asset_delete(uuid); drop function public.asset_next_code(text);
--   rồi chạy lại asset_post_lines / asset_unpost_lines trong 001, asset_action trong 012, policy p_sel của assets trong 012.
--   Các cột mới để lại không ảnh hưởng bản web cũ (item_id của thẻ cũ vẫn giữ nguyên).
-- =====================================================================

-- ---------- 1. Cột mới ----------
alter table public.assets
  add column if not exists kind text check (kind in ('CCDC','TS')),
  add column if not exists name text,
  add column if not exists unit_id uuid references public.units(id),
  add column if not exists group_name text,              -- nhóm: Máy thi công, Dụng cụ cầm tay…
  add column if not exists brand_model text,             -- nhãn hiệu / model
  add column if not exists origin text,                  -- nước SX / năm SX
  add column if not exists spec text,                    -- thông số kỹ thuật / quy cách
  add column if not exists unit_price numeric(18,2) check (unit_price >= 0),
  add column if not exists voucher_ref text,             -- chứng từ gốc: số HĐ / PO
  add column if not exists supplier text,
  add column if not exists use_start_date date,          -- ngày bắt đầu sử dụng (tính phân bổ)
  add column if not exists useful_months int check (useful_months > 0),  -- trống = giá trị còn lại nhập tay
  add column if not exists warranty_until date,
  add column if not exists location text,                -- vị trí cụ thể trong dự án / kho
  add column if not exists parent_id uuid references public.assets(id); -- thẻ con tách từ lô khi bàn giao một phần

alter table public.assets alter column item_id drop not null;
alter table public.assets drop constraint if exists assets_status_check;
alter table public.assets add constraint assets_status_check
  check (status in ('TRONG_KHO','DANG_DUNG','SUA_CHUA','HONG','MAT','THANH_LY','TREN_DUONG','DA_DIEU_CHUYEN'));
alter table public.assets drop constraint if exists assets_qty_chk;
alter table public.assets add constraint assets_qty_chk check (qty >= 0 and original_value >= 0 and residual_value >= 0);

alter table public.asset_vouchers add column if not exists handed_at timestamptz;      -- ngày giờ bàn giao
alter table public.asset_voucher_lines
  add column if not exists qty numeric(18,2) check (qty > 0),                      -- SL giao (trống = cả thẻ)
  add column if not exists split_asset_id uuid references public.assets(id);       -- thẻ con tạo khi giao một phần

-- ---------- 2. Chuyển dữ liệu cũ ----------
select set_config('app.rpc', 'on', true);

update public.assets a set kind = i.kind, name = i.name, unit_id = i.unit_id, spec = coalesce(a.spec, i.spec),
  images = case when coalesce(array_length(a.images, 1), 0) = 0 then i.images else a.images end,
  use_start_date = coalesce(a.use_start_date, a.received_date)
from public.items i where i.id = a.item_id and a.name is null;

insert into public.assets(item_id, kind, code, name, unit_id, spec, images, qty, original_value, residual_value,
                          residual_updated_at, project_id, status, note)
select i.id, i.kind,
       case when exists (select 1 from public.assets x where x.code = i.code) then i.code || '-DM' else i.code end,
       i.name, i.unit_id, i.spec, i.images, 0, 0, 0, now(), null, 'TRONG_KHO',
       'Chuyển từ danh mục (v2.4) – sửa lại số lượng, giá trị, nơi quản lý'
from public.items i
where i.kind in ('CCDC','TS') and not exists (select 1 from public.assets a where a.item_id = i.id);

update public.items set active = false where kind in ('CCDC','TS') and active;

select set_config('app.rpc', 'off', true);

alter table public.assets alter column kind set not null, alter column name set not null, alter column unit_id set not null;

-- ---------- 3. Xem thẻ ở Tổng kho ----------
drop policy if exists p_sel on public.assets;
create policy p_sel on public.assets for select to authenticated
  using (in_project(project_id) or in_project(transit_to_project_id)
         or (project_id is null and transit_to_project_id is null and perm_any('asset', 'view')));

-- ---------- 4. Mã thẻ TS-0001 / CC-0001 ----------
create or replace function public.asset_next_code(k text) returns text
language plpgsql security definer set search_path = public as $$
declare v int; c text;
begin
  loop
    insert into counters values ('ASSET-' || k, 1)
      on conflict (key) do update set n = counters.n + 1 returning n into v;
    c := case k when 'TS' then 'TS-' else 'CC-' end || lpad(v::text, 4, '0');
    exit when not exists (select 1 from assets where code = c);
  end loop;
  return c;
end $$;

-- ---------- 5. Tạo / sửa thẻ ở Sổ ----------
create or replace function public.asset_save(p_id uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare a assets; rid uuid;
  newp uuid := nullif(p->>'project_id', '')::uuid;
  k text := p->>'kind';
  st text := coalesce(nullif(p->>'status', ''), 'TRONG_KHO');
  q numeric := coalesce(nullif(p->>'qty', '')::numeric, 0);
  ov numeric := round(coalesce(nullif(p->>'original_value', '')::numeric, 0));
  up numeric := nullif(p->>'unit_price', '')::numeric;
  m int := nullif(p->>'useful_months', '')::int;
  manual constant text[] := array['TRONG_KHO','SUA_CHUA','HONG','MAT','THANH_LY'];
begin
  perform set_config('app.rpc', 'on', true);
  if coalesce(trim(p->>'name'), '') = '' then raise exception 'Phải nhập Tên gọi'; end if;
  if k is null or k not in ('CCDC','TS') then raise exception 'Loại phải là Tài sản cố định hoặc CCDC'; end if;
  if nullif(p->>'unit_id', '') is null then raise exception 'Phải chọn Đơn vị tính'; end if;
  if q < 0 then raise exception 'Số lượng không được âm'; end if;
  if ov < 0 or coalesce(up, 0) < 0 then raise exception 'Giá trị không được âm'; end if;
  if m is not null and m <= 0 then raise exception 'Thời gian phân bổ phải lớn hơn 0 tháng'; end if;
  if not has_perm(newp, 'asset', 'edit') then raise exception 'Bạn không có quyền Sửa ở CCDC & Tài sản (nơi quản lý đã chọn)'; end if;

  if p_id is null then
    if st <> all(manual) then raise exception 'Tình trạng "Đang dùng" chỉ có khi Ghi phiếu bàn giao'; end if;
    insert into assets(kind, code, name, unit_id, group_name, brand_model, serial, origin, spec, qty, unit_price,
      original_value, residual_value, residual_updated_at, received_date, voucher_ref, supplier, use_start_date,
      useful_months, warranty_until, project_id, location, status, note, images)
    values (k, asset_next_code(k), trim(p->>'name'), (p->>'unit_id')::uuid, p->>'group_name', p->>'brand_model',
      p->>'serial', p->>'origin', p->>'spec', q, up, ov, ov, now(), nullif(p->>'received_date', '')::date,
      p->>'voucher_ref', p->>'supplier', nullif(p->>'use_start_date', '')::date, m,
      nullif(p->>'warranty_until', '')::date, newp, p->>'location', st, p->>'note',
      coalesce(array(select jsonb_array_elements_text(p->'images')), '{}'))
    returning id into rid;
    return rid;
  end if;

  select * into a from assets where id = p_id for update;
  if not found then raise exception 'Không tìm thấy thẻ'; end if;
  if not has_perm(a.project_id, 'asset', 'edit') then raise exception 'Bạn không có quyền Sửa ở CCDC & Tài sản'; end if;
  if a.status = 'TREN_DUONG' and (st is distinct from a.status or newp is distinct from a.project_id) then
    raise exception 'Thẻ % đang trên đường điều chuyển, nhận về xong mới đổi được', a.code;
  end if;
  if st is distinct from a.status and st <> all(manual) then
    raise exception 'Tình trạng "Đang dùng" chỉ có khi Ghi phiếu bàn giao';
  end if;

  update assets set kind = k, name = trim(p->>'name'), unit_id = (p->>'unit_id')::uuid, group_name = p->>'group_name',
    brand_model = p->>'brand_model', serial = p->>'serial', origin = p->>'origin', spec = p->>'spec', qty = q,
    unit_price = up, original_value = ov, received_date = nullif(p->>'received_date', '')::date,
    voucher_ref = p->>'voucher_ref', supplier = p->>'supplier', use_start_date = nullif(p->>'use_start_date', '')::date,
    useful_months = m, warranty_until = nullif(p->>'warranty_until', '')::date, location = p->>'location',
    note = p->>'note', images = coalesce(array(select jsonb_array_elements_text(p->'images')), '{}'),
    status = st, project_id = newp,
    holder = case when st = 'TRONG_KHO' then null else holder end,
    -- đổi tình trạng / nơi quản lý ở Sổ → phiếu trước đó không bỏ ghi được nữa (tránh đè lên thay đổi này)
    last_voucher_id = case when st is distinct from a.status or newp is distinct from a.project_id then null else last_voucher_id end
  where id = a.id;
  return a.id;
end $$;

-- ---------- 6. Xóa thẻ (chỉ khi chưa có phiếu) ----------
create or replace function public.asset_delete(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare a assets;
begin
  perform set_config('app.rpc', 'on', true);
  select * into a from assets where id = p_id for update;
  if not found then raise exception 'Không tìm thấy thẻ'; end if;
  if not has_perm(a.project_id, 'asset', 'delete') then raise exception 'Bạn không có quyền Xóa ở CCDC & Tài sản'; end if;
  if a.created_voucher_id is not null or a.parent_id is not null
     or exists (select 1 from asset_voucher_lines where asset_id = a.id or split_asset_id = a.id)
     or exists (select 1 from assets where parent_id = a.id) then
    raise exception 'Thẻ % đã có phiếu, không xóa được – chuyển tình trạng sang Thanh lý', a.code;
  end if;
  delete from asset_value_history where asset_id = a.id;
  delete from assets where id = a.id;
end $$;

-- ---------- 7. Ghi sổ / bỏ ghi phiếu: thêm giao một phần lô ----------
create or replace function public.asset_post_lines(v asset_vouchers) returns void
language plpgsql security definer set search_path = public as $$
declare l asset_voucher_lines; a assets; it items; newid uuid; ncode text; cv numeric; cr numeric; n int;
begin
  for l in select * from asset_voucher_lines where voucher_id = v.id order by sort loop
    update asset_voucher_lines set split_asset_id = null where id = l.id and split_asset_id is not null;
    if l.asset_id is null then
      if v.type <> 'NHAN' then raise exception 'Dòng chưa chọn thẻ CCDC / tài sản'; end if;
      select * into it from items i where i.id = l.new_item_id;
      if it.kind is null or it.kind not in ('CCDC','TS') then raise exception 'Thẻ mới phải chọn danh mục CCDC hoặc tài sản'; end if;
      ncode := coalesce(nullif(trim(l.new_code), ''), asset_next_code(it.kind));
      insert into assets(item_id, kind, name, unit_id, spec, code, serial, qty, original_value, residual_value, residual_updated_at,
                         project_id, status, received_date, use_start_date, created_voucher_id, last_voucher_id)
      values (it.id, it.kind, it.name, it.unit_id, it.spec, ncode, l.new_serial, coalesce(l.new_qty, 1), coalesce(l.new_value, 0),
              coalesce(l.new_value, 0), now(), v.project_id, 'TRONG_KHO', v.date, v.date, v.id, v.id)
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
        if a.status not in ('TRONG_KHO','DANG_DUNG') then
          raise exception 'Thẻ % đang ở tình trạng khác (sửa chữa / hỏng / mất / thanh lý), không giao được', a.code;
        end if;
        if l.qty is not null and l.qty > a.qty then
          raise exception 'Thẻ % chỉ còn %, không giao được %', a.code, a.qty, l.qty;
        end if;
        if l.qty is not null and l.qty < a.qty then
          -- giao một phần lô: tách thẻ con
          cv := round(a.original_value * l.qty / a.qty);
          cr := round(a.residual_value * l.qty / a.qty);
          select count(*) + 1 into n from assets where parent_id = a.id;
          loop
            ncode := a.code || '.' || n;
            exit when not exists (select 1 from assets where code = ncode);
            n := n + 1;
          end loop;
          insert into assets(code, item_id, kind, name, unit_id, group_name, brand_model, serial, origin, spec, qty, unit_price,
            original_value, residual_value, residual_updated_at, received_date, voucher_ref, supplier, use_start_date,
            useful_months, warranty_until, project_id, location, status, holder, images, note, parent_id,
            created_voucher_id, last_voucher_id)
          values (ncode, a.item_id, a.kind, a.name, a.unit_id, a.group_name, a.brand_model, null, a.origin, a.spec, l.qty, a.unit_price,
            cv, cr, a.residual_updated_at, a.received_date, a.voucher_ref, a.supplier, a.use_start_date,
            a.useful_months, a.warranty_until, a.project_id, a.location, 'DANG_DUNG', v.holder, a.images,
            'Tách từ thẻ ' || a.code, a.id, v.id, v.id)
          returning id into newid;
          update assets set qty = qty - l.qty, original_value = original_value - cv, residual_value = residual_value - cr,
                 last_voucher_id = v.id where id = a.id;
          update asset_voucher_lines set split_asset_id = newid where id = l.id;
        else
          update assets set status = 'DANG_DUNG', holder = v.holder, last_voucher_id = v.id where id = a.id;
        end if;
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
declare l asset_voucher_lines; a assets; c assets;
begin
  for l in select * from asset_voucher_lines where voucher_id = v.id loop
    select * into a from assets where id = l.asset_id for update;
    if not found then continue; end if;
    if a.last_voucher_id is distinct from v.id then
      raise exception 'Thẻ % đã có phiếu hoặc thay đổi sau phiếu này; bỏ ghi phiếu sau trước', a.code;
    end if;
    if l.split_asset_id is not null then
      select * into c from assets where id = l.split_asset_id for update;
      if found then
        if c.last_voucher_id is distinct from v.id or exists (select 1 from assets where parent_id = c.id) then
          raise exception 'Thẻ % đã có phiếu hoặc thay đổi sau phiếu này; bỏ ghi phiếu sau trước', c.code;
        end if;
        update asset_voucher_lines set split_asset_id = null where id = l.id;
        delete from assets where id = c.id;
      end if;
      update assets set qty = (l.prev->>'qty')::numeric, original_value = (l.prev->>'original_value')::numeric,
        residual_value = (l.prev->>'residual_value')::numeric, last_voucher_id = (l.prev->>'last_voucher_id')::uuid
      where id = a.id;
      update asset_voucher_lines set prev = null where id = l.id;
    elsif l.prev is null and a.created_voucher_id = v.id then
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

-- ---------- 8. Ghi sổ phiếu bàn giao: bắt buộc người nhận + ngày giờ ----------
create or replace function public.asset_action(p_id uuid, p_action text, p_reason text default null) returns text
language plpgsql security definer set search_path = public as $$
declare v asset_vouchers; uid uuid := auth.uid();
begin
  perform set_config('app.rpc', 'on', true);
  select * into v from asset_vouchers where id = p_id for update;
  if not found then raise exception 'Không tìm thấy phiếu'; end if;
  if not in_project(v.project_id) then raise exception 'Bạn không có quyền ở dự án này'; end if;

  if p_action = 'submit' then
    if v.status <> 'draft' then raise exception 'Phiếu không ở trạng thái Nháp'; end if;
    if not has_perm(v.project_id, 'asset', 'edit') then raise exception 'Bạn không có quyền Sửa ở CCDC & Tài sản'; end if;
    if v.type = 'GIAO' then
      if coalesce(trim(v.holder), '') = '' then raise exception 'Phải chọn Người nhận'; end if;
      if v.handed_at is null then raise exception 'Phải ghi Ngày giờ bàn giao'; end if;
      update asset_vouchers set date = (handed_at at time zone 'Asia/Ho_Chi_Minh')::date where id = v.id returning * into v;
    end if;
    perform assert_open(v.project_id, v.date);
    if not exists (select 1 from asset_voucher_lines where voucher_id = v.id) then raise exception 'Phiếu chưa có dòng'; end if;
    if v.type = 'DIEU_CHUYEN' and v.to_project_id = v.project_id then raise exception 'Nơi đến phải khác dự án hiện tại'; end if;
    if exists (select asset_id from asset_voucher_lines where voucher_id = v.id and asset_id is not null group by asset_id having count(*) > 1) then
      raise exception 'Một thẻ chỉ ghi một dòng trong phiếu';
    end if;
    update asset_vouchers set status = 'posted', posted_at = now(), posted_by = uid, reject_reason = null where id = v.id returning * into v;
    perform asset_post_lines(v);

  elsif p_action = 'withdraw' then
    if v.status <> 'pending' then raise exception 'Phiếu không ở trạng thái Chờ duyệt'; end if;
    if v.created_by <> uid and not is_admin() then raise exception 'Chỉ người lập được rút lại'; end if;
    update asset_vouchers set status = 'draft' where id = v.id;

  elsif p_action in ('unpost','cancel') then
    if p_action = 'cancel' and v.status in ('draft','pending') then
      if v.created_by <> uid and not has_perm(v.project_id, 'asset', 'edit') then raise exception 'Không có quyền hủy phiếu này'; end if;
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
