-- =====================================================================
-- 015 · Sửa thẳng phiếu đã ghi sổ (v2.6)
--  1. Hàm voucher_save(kind, id, header, lines, post): lưu phiếu (mới hoặc đang có) và ghi sổ / để Nháp
--     trong MỘT lần. Phiếu đang Đã ghi sổ: tự bỏ ghi sổ → lưu nội dung mới → ghi sổ lại (nếu chọn Ghi sổ).
--     Bước nào lỗi thì cả lần lưu bị hủy, phiếu giữ nguyên như trước (vẫn Đã ghi sổ, nội dung cũ).
--     Mọi kiểm tra vẫn là của stock_action / cash_action / asset_action và trigger guard_voucher (không viết lại).
--     Phiếu giữ nguyên số. Phiếu Đã hủy không sửa được.
--  2. Không đổi được ngày phiếu đang có sang năm khác (dữ liệu năm nào thuộc năm đó).
--  3. Tồn quỹ tiền mặt được phép âm (như tồn kho từ 009): không chặn nữa, web cảnh báo trước khi ghi.
-- Dữ liệu cũ: không phải chuyển.
-- Quay lại: drop function public.voucher_save(text, uuid, jsonb, jsonb, boolean);
--   chạy lại assert_cash_ok trong 001_schema.sql.
-- =====================================================================

-- 3. Tồn quỹ âm: không chặn (giữ tên hàm để cash_action vẫn gọi được)
create or replace function public.assert_cash_ok(p uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  return;
end $$;

-- 1 + 2. Lưu phiếu. Hàm chạy với quyền người dùng (không security definer): ghi bảng qua RLS + trigger như khi web ghi thẳng.
create or replace function public.voucher_save(p_kind text, p_id uuid, p_header jsonb, p_lines jsonb, p_post boolean)
returns jsonb language plpgsql set search_path = public as $$
declare
  vt text; lt text; fn text; cols text; lcols text;
  vid uuid := p_id; old_status text; old_date date; new_date date; st text; ls jsonb;
begin
  case p_kind
    when 'stock' then vt := 'stock_vouchers'; lt := 'stock_lines'; fn := 'stock_action';
    when 'cash'  then vt := 'cash_vouchers';  lt := null;          fn := 'cash_action';
    when 'asset' then vt := 'asset_vouchers'; lt := 'asset_voucher_lines'; fn := 'asset_action';
    else raise exception 'Loại phiếu không hợp lệ: %', p_kind;
  end case;

  -- Cột được phép ghi từ web: cột thật của bảng có trong header, trừ cột do hệ thống quản lý
  select string_agg(quote_ident(c.column_name), ',') into cols
  from information_schema.columns c
  where c.table_schema = 'public' and c.table_name = vt and p_header ? c.column_name
    and c.column_name not in ('id','no','no_history','status','posted_at','posted_by','approved_by','submitted_at',
                              'reject_reason','created_by','created_at','updated_by','updated_at');
  if cols is null then raise exception 'Phiếu chưa có thông tin'; end if;

  if vid is not null then
    execute format('select status, date from %I where id = $1', vt) into old_status, old_date using vid;
    if old_status is null then raise exception 'Không tìm thấy phiếu'; end if;
    if old_status = 'cancelled' then raise exception 'Phiếu đã hủy không sửa được'; end if;
    new_date := coalesce((p_header->>'date')::date, old_date);
    if extract(year from new_date) <> extract(year from old_date) then
      raise exception 'Không đổi được ngày phiếu sang năm khác (phiếu thuộc năm %)', extract(year from old_date);
    end if;
    if old_status = 'posted' then
      execute format('select %I($1, ''unpost'', null)', fn) using vid;
      perform set_config('app.rpc', 'off', true);   -- các bước sau lại qua đủ kiểm tra của trigger
    end if;
    execute format('update %I set (%s) = (select %s from jsonb_populate_record(null::%I, $1)) where id = $2', vt, cols, cols, vt)
      using p_header, vid;
  else
    execute format('insert into %I (%s) select %s from jsonb_populate_record(null::%I, $1) returning id', vt, cols, cols, vt)
      into vid using p_header;
  end if;

  if lt is not null then
    execute format('delete from %I where voucher_id = $1', lt) using vid;
    select coalesce(jsonb_agg(e || jsonb_build_object('voucher_id', vid)), '[]') into ls from jsonb_array_elements(coalesce(p_lines, '[]')) e;
    if jsonb_array_length(ls) > 0 then
      select string_agg(quote_ident(c.column_name), ',') into lcols
      from information_schema.columns c
      where c.table_schema = 'public' and c.table_name = lt and c.column_name not in ('id','prev','split_asset_id')
        and exists (select 1 from jsonb_array_elements(ls) e where e ? c.column_name);
      execute format('insert into %I (%s) select %s from jsonb_populate_recordset(null::%I, $1)', lt, lcols, lcols, lt) using ls;
    end if;
  end if;

  if p_post then
    execute format('select %I($1, ''submit'', null)', fn) using vid;
    perform set_config('app.rpc', 'off', true);
  end if;
  execute format('select status from %I where id = $1', vt) into st using vid;
  return jsonb_build_object('id', vid, 'status', st);
end $$;

grant execute on function public.voucher_save(text, uuid, jsonb, jsonb, boolean) to authenticated;
