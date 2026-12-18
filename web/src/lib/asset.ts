// Giá trị còn lại của thẻ tài sản / CCDC (v2.4)
// Có "Thời gian phân bổ (tháng)" + "Ngày bắt đầu sử dụng": tự tính đều theo tháng (đường thẳng),
//   mức tháng làm tròn đồng; tháng cuối lấy phần còn lại để tổng phân bổ đúng bằng nguyên giá.
//   Ví dụ: nguyên giá 9.400.000, 12 tháng → 783.333 / tháng; sau 3 tháng đã phân bổ 2.349.999, còn lại 7.050.001.
// Không có: dùng giá trị còn lại kế toán nhập tay (cột residual_value).
import dayjs from 'dayjs'
import { sb, q } from './supabase'

export function assetValue(a: any, at: dayjs.Dayjs = dayjs()) {
  const ov = Number(a?.original_value || 0)
  const m = Number(a?.useful_months || 0)
  if (!m || !a?.use_start_date) return { auto: false, monthly: null as number | null, used: null as number | null, residual: Number(a?.residual_value || 0), months: 0 }
  const monthly = Math.round(ov / m)
  const months = Math.max(0, Math.min(m, at.diff(dayjs(a.use_start_date), 'month')))
  const used = months >= m ? ov : Math.min(ov, monthly * months)
  return { auto: true, monthly, used, residual: ov - used, months }
}

// ---------- Phiếu bàn giao tài sản, CCDC (v3.1) ----------
/** Gợi ý Người nhận: nhân sự đang dùng + tổ đội (form phiếu bàn giao + sửa nhiều phiếu) */
export const holderOptions = (profiles: any[], crews: any[]) =>
  [...profiles.filter((p) => p.active && p.full_name).map((p) => ({ value: p.full_name })), ...crews.filter((c) => c.active).map((c) => ({ value: c.name }))]

/**
 * v3.1: Cấu hình xóa phiếu bàn giao (F8) – giống phiếu kho: Nháp, Đã ghi sổ, Đã hủy.
 * Phiếu Đã ghi sổ: DB trả thẻ về như trước phiếu (giao 2/4 máy CC-0001 → xóa thẻ CC-0001.1, CC-0001 lại 4 máy).
 */
export const assetDeleteOptions = {
  statuses: ['draft', 'posted', 'cancelled'], everyone: true,
  postedNote: 'thẻ tài sản / CCDC trả về như trước phiếu (thẻ con đã tách được gộp lại). Thẻ đã có phiếu sau thì không xóa được',
}

/** Dòng hiện có của phiếu, gửi lại nguyên vẹn khi sửa nhiều phiếu (chỉ đổi phần đầu phiếu) */
export const assetLinesForSave = async (r: any) =>
  q<any[]>(sb.from('asset_voucher_lines').select('sort, asset_id, condition, note, qty').eq('voucher_id', r.id).order('sort'))
