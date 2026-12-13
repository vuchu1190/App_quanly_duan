-- =====================================================================
-- 008 · Bỏ tính năng bản vẽ mặt bằng / bản đồ tiến độ (v2.2)
-- Đã chốt 07/12/2026: hai màn hình "Bản đồ tiến độ" và "Thiết lập bản vẽ" không dùng nữa.
--  · Xóa bảng drawing_shapes (vùng vẽ), drawings (tờ bản vẽ) và hàm kiểm tra shape_check.
--  · KHÔNG đụng tới tiến độ (progress_updates, work_item_progress), phân khu, hạng mục.
--  · Lịch sử sửa đổi (change_log) của hai bảng này vẫn giữ nguyên, không xóa.
-- Dữ liệu cũ: các tờ bản vẽ và vùng đã vẽ bị xóa hẳn khi chạy file này.
--  · File ảnh bản vẽ trong kho Storage "files" KHÔNG tự xóa (Supabase không cho xóa ảnh bằng SQL).
--    Muốn dọn: Supabase → Storage → files → thư mục dự án → xóa các ảnh bản vẽ.
--    Chạy câu sau TRƯỚC file này để biết đường dẫn ảnh cần xóa:
--      select project_id, name, image_path from public.drawings;
-- Quay lại: chạy lại đoạn "Bản vẽ mặt bằng" trong 004_progress.sql (tạo lại bảng rỗng,
--   dữ liệu vùng vẽ cũ không phục hồi) và lấy lại code web từ git tag v2.1.
-- =====================================================================

drop table if exists public.drawing_shapes;
drop table if exists public.drawings;
drop function if exists public.shape_check();
