-- =====================================================================
-- 005 – Quản trị tạo tài khoản, bắt buộc đổi mật khẩu lần đầu
-- Việc tạo tài khoản / đặt lại mật khẩu do Edge Function `admin-users` làm
-- (cần khóa service_role, không được để trong web). File này chỉ thêm:
--   1. Cờ profiles.must_change_password (mặc định false → tài khoản cũ không bị ảnh hưởng)
--   2. Hàm password_changed(): người dùng tự tắt cờ sau khi đổi mật khẩu
--      (người dùng thường không có quyền sửa bảng profiles)
-- Quay lại nếu lỗi:
--   drop function if exists public.password_changed();
--   alter table public.profiles drop column if exists must_change_password;
-- =====================================================================

alter table public.profiles add column if not exists must_change_password boolean not null default false;

create or replace function public.password_changed() returns void
language sql security definer set search_path = public as $$
  update profiles set must_change_password = false where id = auth.uid() and must_change_password;
$$;
revoke execute on function public.password_changed() from public, anon;
grant execute on function public.password_changed() to authenticated;
