-- =====================================================================
-- 021 · Ghi PO trọn gói (v3.6)
--  Trước đây web ghi PO rồi ghi từng dòng: đứt mạng giữa chừng → PO thiếu dòng, bấm Ghi lại → ra 2 PO.
--  po_save ghi đầu phiếu + mọi dòng trong một lần: đủ hết, hoặc không ghi gì.
--  Mã PO (p_id) do web đặt sẵn cho PO mới. Đã ghi xong mà mất mạng lúc trả lời, bấm Ghi lại → cập nhật đúng PO đó, không ra PO thứ hai.
--     Ví dụ: PO 3 dòng, mất mạng, bấm Ghi 2 lần → vẫn 1 PO 3 dòng.
--  Đang có: header.updated_at (lúc mở PO) phải còn khớp, không thì báo PO vừa được người khác sửa (như v3.4).
-- Quyền: không đổi. Hàm chạy theo quyền người gọi (RLS + trigger của pos, po_lines): cần tích Sửa ở PO.
-- Dữ liệu cũ: không đổi. Web cũ (ghi từng dòng) vẫn chạy bình thường sau khi có hàm này.
-- Quay lại: đưa web v3.5.1 lên lại, rồi  drop function public.po_save(uuid, jsonb, jsonb);
-- =====================================================================
create or replace function public.po_save(p_id uuid, p_header jsonb, p_lines jsonb)
returns jsonb language plpgsql set search_path = public as $$
declare cur pos; h pos; added uuid[]; r pos;
begin
  if p_id is null or p_header is null or jsonb_typeof(p_lines) is distinct from 'array' then raise exception 'PO chưa có thông tin'; end if;
  h := jsonb_populate_record(null::pos, p_header);
  select * into cur from pos where id = p_id for update;      -- không có quyền Sửa thì không thấy → insert bên dưới bị RLS chặn
  if not found then
    insert into pos(id, project_id, date, po_type, source_wh_id, basis, note, attachments)
    values (p_id, h.project_id, coalesce(h.date, current_date), coalesce(h.po_type, 'GOC'), h.source_wh_id, h.basis, h.note, coalesce(h.attachments, '{}'));
  else
    -- Không gửi updated_at = ghi lại PO vừa tạo: chỉ chính người đó, còn Nháp
    if (h.updated_at is null and (cur.created_by is distinct from auth.uid() or cur.status <> 'draft'))
       or (h.updated_at is not null and h.updated_at <> cur.updated_at) then
      raise exception 'PO vừa được người khác sửa. Bấm Esc rồi mở lại PO để xem nội dung mới';
    end if;
    update pos set date = coalesce(h.date, cur.date), po_type = coalesce(h.po_type, cur.po_type), source_wh_id = h.source_wh_id,
      basis = h.basis, note = h.note, attachments = coalesce(h.attachments, '{}') where id = p_id;
  end if;

  update po_lines l set zone_id = x.zone_id, work_item_id = x.work_item_id, item_id = x.item_id, qty = x.qty, need_date = x.need_date, note = x.note, sort = x.sort
    from jsonb_populate_recordset(null::po_lines, p_lines) x where l.id = x.id and l.po_id = p_id
     and (l.zone_id, l.work_item_id, l.item_id, l.qty, l.need_date, l.note, l.sort) is distinct from (x.zone_id, x.work_item_id, x.item_id, x.qty, x.need_date, x.note, x.sort);
  with ins as (
    insert into po_lines(po_id, zone_id, work_item_id, item_id, qty, need_date, note, sort)
    select p_id, x.zone_id, x.work_item_id, x.item_id, x.qty, x.need_date, x.note, coalesce(x.sort, 0)
      from jsonb_populate_recordset(null::po_lines, p_lines) x where x.id is null
    returning id)
  select coalesce(array_agg(id), '{}') into added from ins;
  -- Xóa dòng đã bỏ sau cùng, để trạng thái PO không nhảy qua lại
  delete from po_lines l where l.po_id = p_id and l.id <> all (added)
     and not exists (select 1 from jsonb_populate_recordset(null::po_lines, p_lines) x where x.id = l.id);

  select * into r from pos where id = p_id;
  return jsonb_build_object('id', r.id, 'no', r.no);
end $$;
grant execute on function public.po_save(uuid, jsonb, jsonb) to authenticated;
