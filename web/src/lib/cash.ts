// Tính toán dùng chung cho phiếu thu chi (danh sách + form)
import { cashSigned } from './constants'
import { fmtMoney } from './format'
import { sb, q } from './supabase'

/**
 * v3.1: tồn quỹ trước / sau khi xóa các phiếu Đã ghi sổ.
 * Ví dụ: tồn 8.000.000, xóa phiếu thu 10.000.000 → còn −2.000.000 (quỹ được âm, chỉ cảnh báo).
 */
export async function cashDeleteWarnings(vouchers: any[]): Promise<string[]> {
  const posted = vouchers.filter((v) => v.status === 'posted')
  if (!posted.length) return []
  const cur = Number((await q<any[]>(sb.from('cash_balance').select('balance').eq('project_id', posted[0].project_id)))[0]?.balance ?? 0)
  const after = posted.reduce((s, v) => s - cashSigned(v), cur)
  return [`Tồn quỹ ${fmtMoney(cur)} đ → ${fmtMoney(after)} đ${after < 0 ? ' (quỹ âm)' : ''}`]
}

/** Cấu hình xóa phiếu thu chi dùng chung cho danh sách và form (F8) – giống phiếu kho */
export const cashDeleteOptions = {
  statuses: ['draft', 'posted', 'cancelled'], everyone: true,
  warn: cashDeleteWarnings, warnTitle: 'Sau khi xóa:', postedNote: 'tồn quỹ được tính lại ngay',
}

/** Cây danh mục chi phí: nhóm → mục (form phiếu chi + sửa nhiều phiếu) */
export const expenseTree = (expenseCats: any[]) => expenseCats.filter((c) => !c.parent_id && c.active).map((p) => ({
  value: p.id, title: p.name, children: expenseCats.filter((c) => c.parent_id === p.id && c.active).map((c) => ({ value: c.id, title: c.name })),
}))

/** Thứ tự ghi sổ quỹ (v3.4): theo ngày; cùng ngày thì số dư đầu kỳ → thu → chi, để cột Tồn không âm giả */
const CASH_ORDER: Record<string, number> = { DK: 0, PT: 1, PC: 2 }
export const byCashOrder = (a: any, b: any) => a.date.localeCompare(b.date) || (CASH_ORDER[a.type] ?? 9) - (CASH_ORDER[b.type] ?? 9) || String(a.no ?? '').localeCompare(String(b.no ?? ''))
