// Tính toán dùng chung cho phiếu kho (danh sách + form)
import { STOCK_TYPES } from './constants'
import { fmtDate, fmtDateTime, fmtQty } from './format'
import { sb, q, fetchAll } from './supabase'

/** Thay đổi tồn của một nhóm dòng: vật tư → số cộng (+) / trừ (−). Các dòng cùng vật tư được cộng lại. */
export function stockDelta(type: string, lines: any[], times: 1 | -1 = 1, into = new Map<string, number>()) {
  const sign = (STOCK_TYPES[type]?.sign ?? 1) * times
  for (const l of lines) if (l.item_id && Number(l.qty)) into.set(l.item_id, (into.get(l.item_id) ?? 0) + sign * Number(l.qty))
  return into
}

/**
 * Vật tư sẽ âm tồn sau khi áp thay đổi (chỉ báo khi thay đổi làm tồn GIẢM). App vẫn cho ghi, chỉ cảnh báo.
 * Ví dụ: tồn 245 m², xuất 2 dòng × 200 m² → còn −155 (v3.4 cộng các dòng cùng vật tư; trước đây so từng dòng nên lọt).
 */
export const negativeItems = (balance: Record<string, number>, delta: Map<string, number>) =>
  [...delta].filter(([id, d]) => d < 0 && (balance[id] ?? 0) + d < -0.0001).map(([item_id, d]) => ({ item_id, before: balance[item_id] ?? 0, after: (balance[item_id] ?? 0) + d }))

export const fetchBalance = async (warehouseId: string): Promise<Record<string, number>> =>
  Object.fromEntries((await fetchAll<any>(() => sb.from('stock_balance').select('item_id, qty').eq('warehouse_id', warehouseId).order('item_id'))).map((x) => [x.item_id, Number(x.qty)]))

/** Cảnh báo tồn âm khi ghi sổ (times = 1) hoặc xóa (times = −1) các phiếu đang có. */
async function vouchersWarnings(vouchers: any[], times: 1 | -1, itemLabel: (id: string) => string): Promise<string[]> {
  if (!vouchers.length) return []
  const lines: any[] = []
  for (let i = 0; i < vouchers.length; i += 100) {
    const ids = vouchers.slice(i, i + 100).map((v) => v.id)
    lines.push(...await fetchAll(() => sb.from('stock_lines').select('id, voucher_id, item_id, qty').in('voucher_id', ids).order('id')))
  }
  const out: string[] = []
  for (const wh of new Set(vouchers.map((v) => v.warehouse_id))) {
    const delta = new Map<string, number>()
    for (const v of vouchers) if (v.warehouse_id === wh) stockDelta(v.type, lines.filter((l) => l.voucher_id === v.id), times, delta)
    out.push(...negativeItems(await fetchBalance(wh), delta).map((x) => `${itemLabel(x.item_id)}: tồn ${fmtQty(x.before)} → còn ${fmtQty(x.after)}`))
  }
  return out
}
export const stockPostWarnings = (drafts: any[], itemLabel: (id: string) => string) => vouchersWarnings(drafts.filter((v) => v.status === 'draft'), 1, itemLabel)
export const stockDeleteWarnings = (vouchers: any[], itemLabel: (id: string) => string) => vouchersWarnings(vouchers.filter((v) => v.status === 'posted'), -1, itemLabel)

/** Phiếu nhập khác đã ghi cùng số phiếu xuất Tổng kho (có thể nhập trùng một chuyến hàng) */
export async function sameCentralNo(projectId: string, no: string, exceptId?: string): Promise<string[]> {
  let x = sb.from('stock_vouchers').select('id, no, date').eq('project_id', projectId).eq('type', 'NK').eq('central_no', no).neq('status', 'cancelled')
  if (exceptId) x = x.neq('id', exceptId)
  return (await q<any[]>(x)).map((r) => `Số phiếu xuất Tổng kho "${no}" đã nhập ở ${r.no || 'phiếu nháp'} ngày ${fmtDate(r.date)}`)
}

/**
 * v3.5: phiếu khác có nội dung giống hệt (hai người cùng nhập một chuyến hàng): cùng loại, ngày, vật tư, số lượng;
 * xuất thi công / trả lại thì cùng cả tổ đội và hạng mục (hai nhà WC cùng 4,8 m² là chuyện thường, không hỏi).
 */
export async function sameContent(projectId: string, type: string, date: string, crewId: string | null | undefined, lines: any[], userName: (id: string) => string): Promise<string[]> {
  const byWi = type === 'XK' || type === 'TL'
  const sig = (ls: any[]) => {
    const m = new Map<string, number>()
    for (const l of ls) { const k = l.item_id + (byWi ? '|' + l.work_item_id : ''); m.set(k, (m.get(k) ?? 0) + Math.round(Number(l.qty) * 100)) }
    return [...m].map(([k, n]) => k + '=' + n).sort().join(';')
  }
  const want = sig(lines)
  if (!want) return []
  const rows = await fetchAll<any>(() => {
    let x = sb.from('stock_vouchers').select('id, no, created_by, created_at, stock_lines(item_id, work_item_id, qty)').eq('project_id', projectId).eq('type', type).eq('date', date).neq('status', 'cancelled').order('id')
    if (byWi && crewId) x = x.eq('crew_id', crewId)
    return x
  })
  return rows.filter((r) => sig(r.stock_lines) === want).slice(0, 3)
    .map((r) => `Giống hệt ${r.no ? 'phiếu ' + r.no : 'một phiếu Nháp'} do ${userName(r.created_by)} lập lúc ${fmtDateTime(r.created_at)}`)
}

/** Cấu hình xóa phiếu kho dùng chung cho danh sách và form (F8) */
export const stockDeleteOptions = (itemLabel: (id: string) => string) => ({
  statuses: ['draft', 'posted', 'cancelled'], everyone: true,
  warn: (picked: any[]) => stockDeleteWarnings(picked, itemLabel),
})
