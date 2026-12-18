-- =====================================================================
-- 017 · Xóa phiếu thu chi và phiếu bàn giao TS, CCDC Đã ghi sổ (v3.1)
--  Làm giống Phiếu kho (từ v2.3): xóa được phiếu Nháp, Đã ghi sổ, Đã hủy.
--  Ai được xóa: giữ nguyên policy p_del (không đổi):
--    phiếu thu chi: người có tích Xóa ở Quỹ tiền mặt; người lập xóa phiếu Nháp của mình; Số dư đầu kỳ (DK): người có Sửa ở Hệ thống.
--    phiếu bàn giao: người có tích Xóa ở CCDC & Tài sản; người lập xóa phiếu Nháp của mình.
--  Phiếu thu chi: tồn quỹ tự tính lại (view cash_balance chỉ cộng phiếu đã ghi sổ), quỹ âm không chặn (như v2.6).
--  Phiếu bàn giao Đã ghi sổ: trước khi xóa, trả thẻ về như trước phiếu bằng asset_unpost_lines (như Bỏ ghi sổ):
--    tình trạng, người giữ, gộp lại thẻ con đã tách (giao 2/4 máy CC-0001 → xóa thẻ CC-0001.1, CC-0001 lại 4 máy).
--    Thẻ đã có phiếu / thay đổi sau phiếu này thì báo lỗi, không xóa (xóa phiếu sau trước).
--  Vẫn chặn: tháng đã khóa sổ (assert_open). Nội dung phiếu vẫn lưu ở Nhật ký (trigger log_change).
-- Dữ liệu cũ: không đổi.
-- Quay lại: chạy lại hàm guard_voucher trong 016_fiscal_year.sql (phiếu thu chi, bàn giao lại chỉ xóa được Nháp).
-- =====================================================================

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
      if new.type = 'DK' and not can_opening(new.project_id) then raise exception 'Cần quyền Sửa ở Hệ thống để nhập số dư đầu kỳ'; end if;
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
    -- 017: mọi loại phiếu xóa được Nháp, Đã ghi sổ, Đã hủy (ai được xóa: policy p_del)
    if tg_table_name = 'asset_vouchers' and old.status = 'posted' then
      perform set_config('app.rpc', 'on', true);      -- cho phép sửa dòng phiếu đã ghi sổ (prev, split_asset_id)
      perform asset_unpost_lines(old);                -- trả thẻ về như trước phiếu; lỗi thì không xóa
      perform set_config('app.rpc', 'off', true);
    end if;
  end if;
  return coalesce(new, old);
end $$;
