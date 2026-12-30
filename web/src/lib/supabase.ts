import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export const configured = !!url && !!key
export const sb = createClient(url || 'http://localhost:54321', key || 'chua-cau-hinh', {
  auth: { persistSession: true, autoRefreshToken: true },
})

// Đổi thông báo lỗi kỹ thuật thường gặp sang tiếng Việt dễ hiểu
export function viError(msg: string): string {
  if (/row-level security/i.test(msg)) return 'Bạn không có quyền thực hiện thao tác này'
  if (/duplicate key.*code/i.test(msg)) return 'Mã đã tồn tại, hãy chọn mã khác'
  if (/duplicate key/i.test(msg)) return 'Dữ liệu bị trùng'
  if (/failed to fetch|networkerror|load failed|network request failed|err_network|err_internet/i.test(msg)) return 'Mất kết nối mạng. Kiểm tra mạng rồi thử lại'
  if (/dynamically imported module|importing a module script/i.test(msg)) return 'Mất mạng, hoặc app vừa có bản mới: tải lại trang rồi thử lại'
  if (/jwt expired|invalid jwt|refresh token/i.test(msg)) return 'Hết phiên đăng nhập, hãy đăng nhập lại'
  if (/foreign key.*po_line/i.test(msg)) return 'Dòng PO đã có phiếu kho, không xóa được'
  if (/violates foreign key.*expense_categories_parent/i.test(msg)) return 'Nhóm còn mục con, hãy xóa mục con trước'
  if (/violates foreign key.*on table "(items|assets)"/i.test(msg) && /units/.test(msg)) return 'Đơn vị tính đang dùng ở danh mục vật tư / thẻ tài sản, không xóa được'
  if (/violates foreign key/i.test(msg)) return 'Đã phát sinh ở PO, phiếu hoặc tiến độ, không xóa được'
  if (/Invalid login credentials/i.test(msg)) return 'Sai email hoặc mật khẩu'
  if (/items_category_chk/.test(msg)) return 'Vật tư phải chọn phân loại VT chính / VT phụ'
  return msg
}

// Chạy truy vấn Supabase, ném lỗi tiếng Việt nếu có
export async function q<T = any>(p: PromiseLike<{ data: any; error: any }>): Promise<T> {
  const { data, error } = await p
  if (error) throw new Error(viError(error.message))
  return data as T
}

// Lấy hết dữ liệu (Supabase trả tối đa 1.000 dòng mỗi lần)
export async function fetchAll<T = any>(make: () => any, page = 1000): Promise<T[]> {
  const out: T[] = []
  for (let from = 0; ; from += page) {
    const rows = await q<T[]>(make().range(from, from + page - 1))
    out.push(...rows)
    if (rows.length < page) return out
  }
}

/** Như fetchAll nhưng tải các trang cùng lúc, cho bảng vài nghìn dòng. make nhận tùy chọn { count } để đưa vào select(). */
export async function fetchBig<T = any>(make: (opt?: { count: 'exact' }) => any, page = 1000): Promise<T[]> {
  const { data, error, count } = await make({ count: 'exact' }).range(0, page - 1)
  if (error) throw new Error(viError(error.message))
  if (data.length < page) return data
  if (!count) return fetchAll(make, page)
  const rest = await Promise.all(Array.from({ length: Math.ceil(count / page) - 1 }, (_, i) => q<T[]>(make().range((i + 1) * page, (i + 2) * page - 1))))
  return data.concat(...rest)
}

export async function rpc<T = any>(fn: string, args: Record<string, any>): Promise<T> {
  return q<T>(sb.rpc(fn, args))
}
