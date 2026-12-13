// Tính toán dùng chung cho phiếu kho (danh sách + form)
import { STOCK_TYPES } from './constants'
import { fmtQty } from './format'
import { sb, q } from './supabase'

/**
 * Cảnh báo tồn âm khi xóa phiếu Đã ghi sổ làm TĂNG tồn (Nhập kho, Trả lại kho DA, Tồn đầu kỳ).
 * Ví dụ: nhập 125,5 m² Kim Sa, đã xuất 100 m² → xóa phiếu nhập thì tồn còn −100 m².
 * App vẫn cho xóa (v2.3 cho phép tồn âm), chỉ hiện cảnh báo trong hộp xác nhận.
 */
export async function stockDeleteWarnings(vouchers: any[], itemLabel: (id: string) => string): Promise<string[]> {
  const ups = vouchers.filter((v) => v.status === 'posted' && STOCK_TYPES[v.type]?.sign === 1)
  if (!ups.length) return []
  const lines = await q<any[]>(sb.from('stock_lines').select('voucher_id, item_id, qty').in('voucher_id', ups.map((v) => v.id)))
  const whOf = new Map(ups.map((v) => [v.id, v.warehouse_id]))
  const minus = new Map<string, number>()                       // kho|vật tư → số sẽ bị trừ
  for (const l of lines) {
    const k = whOf.get(l.voucher_id) + '|' + l.item_id
    minus.set(k, (minus.get(k) ?? 0) + Number(l.qty))
  }
  const whs = [...new Set(ups.map((v) => v.warehouse_id))]
  const bal = await q<any[]>(sb.from('stock_balance').select('warehouse_id, item_id, qty').in('warehouse_id', whs))
  const balOf = new Map(bal.map((b) => [b.warehouse_id + '|' + b.item_id, Number(b.qty)]))
  const out: string[] = []
  for (const [k, m] of minus) {
    const after = (balOf.get(k) ?? 0) - m
    if (after < -0.0001) out.push(`${itemLabel(k.split('|')[1])}: còn ${fmtQty(after)}`)
  }
  return out
}

/** Cấu hình xóa phiếu kho dùng chung cho danh sách và form (F8) */
export const stockDeleteOptions = (itemLabel: (id: string) => string) => ({
  statuses: ['draft', 'posted', 'cancelled'], everyone: true,
  warn: (picked: any[]) => stockDeleteWarnings(picked, itemLabel),
})
