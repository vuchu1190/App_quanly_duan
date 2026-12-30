---
name: btc-db-change
description: Dùng khi sửa cơ sở dữ liệu app Ban Thi công (BTC): thêm/sửa bảng, cột, quy tắc ghi sổ, phân quyền RLS, hàm *_action() trong supabase/migrations.
---

# Sửa cơ sở dữ liệu BTC

Áp dụng sau khi tôi đã duyệt đề xuất. Mẫu chuẩn nằm trong `supabase/migrations/001_schema.sql` – luôn bắt chước cách làm sẵn có, không tự nghĩ kiểu mới.

## 1. Đọc trước
- Tìm bảng/hàm liên quan trong `001_schema.sql` và các migration sau (`grep -n`).
- Ghi lại: bảng nào bị ảnh hưởng, vai trò nào đang được quyền gì, có dữ liệu cũ cần chuyển không.

## 2. Tạo file migration mới
- Tên: số tiếp theo + mô tả ngắn, ví dụ `021_ten_ngan.sql`. **Không sửa file migration cũ.**
- Đầu file comment tiếng Việt: mục đích, ảnh hưởng dữ liệu cũ, và **SQL quay lại** (rollback) nếu lỗi.

## 3. Checklist bảng / cột mới
- Số tiền, khối lượng: `numeric(18,2)`; số không âm thì thêm `check`.
- Truy vết: `created_by, created_at, updated_by, updated_at` như bảng `projects`.
- Gắn `project_id` nếu là dữ liệu theo dự án.
- Nhật ký: tạo trigger `t_log` gọi `log_change()` cho bảng mới (giống vòng lặp ở 001).
- Bật RLS + policy dùng `has_perm(project_id, 'phân hệ', 'view' | 'edit' | 'delete')`, `in_project()`, `is_admin()` (vai trò `has_role` đã bỏ từ v2.3). Ai xem / tạo / sửa phải khớp đề xuất đã duyệt.
- Phiếu có trạng thái: đổi trạng thái chỉ qua hàm `*_action()`; kiểm tra khóa sổ tháng như các bảng phiếu đang có.
- Xóa dữ liệu theo HUONG_DAN mục 4 (chưa phát sinh thì xóa được, tháng khóa sổ không xóa, Nhật ký giữ nội dung); không thêm công tắc Ngừng dùng.

## 4. Kiểm thử (bắt buộc)
- Thêm file migration mới vào danh sách `readFileSync` trong `supabase/test/run.mjs` (nối tiếp file cuối cùng; các file nạp ở nhiều chỗ, đúng thứ tự số).
- Viết thêm ca kiểm tra bằng `ok(...)` cho trường hợp đúng và `throws(...)` cho: sai quyền, số âm, tồn âm, phiếu đã ghi sổ bị sửa, tháng đã khóa (cái nào liên quan).
- Chạy `cd supabase/test && npm test`; tất cả phải ✓.

## 5. Bàn giao
- Hướng dẫn tôi chạy trên Supabase: SQL Editor → New query → dán nội dung file → Run. Nhắc chạy **trước** khi đưa bản web mới lên.
- Nếu đổi cách dùng / quy tắc nghiệp vụ → cập nhật `HUONG_DAN.md` mục 4.
- Kết thúc: Đã làm / Cách kiểm tra / Còn tồn.
