// Giá trị còn lại của thẻ tài sản / CCDC (v2.4)
// Có "Thời gian phân bổ (tháng)" + "Ngày bắt đầu sử dụng": tự tính đều theo tháng (đường thẳng),
//   mức tháng làm tròn đồng; tháng cuối lấy phần còn lại để tổng phân bổ đúng bằng nguyên giá.
//   Ví dụ: nguyên giá 9.400.000, 12 tháng → 783.333 / tháng; sau 3 tháng đã phân bổ 2.349.999, còn lại 7.050.001.
// Không có: dùng giá trị còn lại kế toán nhập tay (cột residual_value).
import dayjs from 'dayjs'

export function assetValue(a: any, at: dayjs.Dayjs = dayjs()) {
  const ov = Number(a?.original_value || 0)
  const m = Number(a?.useful_months || 0)
  if (!m || !a?.use_start_date) return { auto: false, monthly: null as number | null, used: null as number | null, residual: Number(a?.residual_value || 0), months: 0 }
  const monthly = Math.round(ov / m)
  const months = Math.max(0, Math.min(m, at.diff(dayjs(a.use_start_date), 'month')))
  const used = months >= m ? ov : Math.min(ov, monthly * months)
  return { auto: true, monthly, used, residual: ov - used, months }
}
