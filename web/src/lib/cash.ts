// Tính toán dùng chung cho phiếu thu chi (danh sách + form)
import { cashSigned } from './constants'
import { fmtDateTime, fmtMoney } from './format'
import { norm } from './importer'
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

/**
 * v3.5.1: phiếu khác cùng loại, ngày, số tiền, người nộp / nhận (phiếu chi: cùng cả danh mục chi phí).
 * Lý do không so, vì hai người ghi cùng một khoản thường viết khác nhau; nêu lý do của phiếu kia để người lập tự đối chiếu.
 */
export async function sameCash(projectId: string, h: { type: string; date: string; amount: number; person: string; expense_category_id?: string | null }, userName: (id: string) => string): Promise<string[]> {
  let x = sb.from('cash_vouchers').select('no, person, reason, created_by, created_at').eq('project_id', projectId).eq('type', h.type).eq('date', h.date).eq('amount', h.amount).neq('status', 'cancelled')
  if (h.type === 'PC' && h.expense_category_id) x = x.eq('expense_category_id', h.expense_category_id)
  return (await q<any[]>(x)).filter((r) => norm(r.person).trim() === norm(h.person).trim()).slice(0, 3)
    .map((r) => `Trùng người, số tiền với ${r.no ? 'phiếu ' + r.no : 'một phiếu Nháp'} (${r.reason}) do ${userName(r.created_by)} lập lúc ${fmtDateTime(r.created_at)}`)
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
