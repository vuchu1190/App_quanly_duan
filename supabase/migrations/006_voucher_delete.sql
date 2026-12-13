-- =====================================================================
-- 006 · Xóa phiếu
--  1. Sửa lỗi: xóa phiếu Nháp có dòng bị báo "Phiếu không ở trạng thái Nháp".
--     Nguyên nhân: khi xóa phiếu, các dòng bị xóa theo (cascade) SAU khi phiếu đã mất,
--     guard_lines tra trạng thái phiếu ra rỗng nên chặn. Nay: phiếu không còn → cho xóa dòng
--     (phiếu chỉ xóa được khi đã qua guard_voucher).
--  2. Quản trị được xóa phiếu Đã hủy (không ảnh hưởng tồn kho / tồn quỹ). Phiếu Chờ duyệt,
--     Đã ghi sổ vẫn không xóa được.
-- Quay lại: chạy lại định nghĩa guard_lines / guard_voucher trong 001_schema.sql.
-- =====================================================================

create or replace function public.guard_lines() returns trigger language plpgsql
security definer set search_path = public as $$
declare st text; vid uuid;
begin
  if public.via_rpc() then return coalesce(new, old); end if;
  if tg_op = 'DELETE' then vid := old.voucher_id; else vid := new.voucher_id; end if;
  execute format('select status from %I where id = $1', tg_argv[0]) into st using vid;
  if tg_op = 'DELETE' and st is null then return old; end if;  -- đang xóa cả phiếu
  if st is distinct from 'draft' then raise exception 'Phiếu không ở trạng thái Nháp, không sửa được dòng'; end if;
  if tg_op = 'UPDATE' and old.voucher_id <> new.voucher_id then raise exception 'Không chuyển dòng sang phiếu khác'; end if;
  if tg_argv[0] = 'asset_vouchers' and tg_op <> 'DELETE' then new.prev := null; end if;
  return coalesce(new, old);
end $$;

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
    if old.status = 'cancelled' and is_admin() then return old; end if;
    if old.status <> 'draft' then raise exception 'Chỉ xóa được phiếu Nháp (Quản trị xóa được thêm phiếu Đã hủy)'; end if;
  end if;
  return coalesce(new, old);
end $$;
