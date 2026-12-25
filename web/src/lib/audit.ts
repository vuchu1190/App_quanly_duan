// Nhãn và cách đọc Nhật ký – dùng chung cho màn Nhật ký và bản sao lưu trên PC
import { STATUS } from './constants'

export const AUDIT_TABLES: Record<string, string> = {
  stock_vouchers: 'Phiếu kho', stock_lines: 'Dòng phiếu kho', pos: 'PO', po_lines: 'Dòng PO', cash_vouchers: 'Phiếu thu / chi',
  asset_vouchers: 'Phiếu CCDC', asset_voucher_lines: 'Dòng phiếu CCDC', assets: 'Thẻ CCDC / tài sản', items: 'Danh mục vật tư',
  projects: 'Dự án', zones: 'Vị trí', work_items: 'Hạng mục', project_roles: 'Vai trò (cũ)', user_perms: 'Phân quyền', user_projects: 'Dự án được làm việc', numbering_settings: 'Quy tắc số phiếu', profiles: 'Người dùng', period_locks: 'Khóa sổ', auth_users: 'Tài khoản',
  units: 'Đơn vị tính', crews: 'Tổ đội', cancel_reasons: 'Lý do hủy', expense_categories: 'Danh mục chi phí', warehouses: 'Kho', backup_log: 'Lưu dữ liệu về PC', fiscal_years: 'Năm tài chính', progress_updates: 'Cập nhật tiến độ',
}
export const auditAction = (a: string) => {
  if (a === 'insert') return 'Tạo'
  if (a === 'update') return 'Sửa'
  if (a === 'delete') return 'Xóa'
  if (a === 'create_user') return 'Tạo tài khoản'
  if (a === 'reset_password') return 'Đặt lại mật khẩu'
  if (a === 'delete_user') return 'Xóa tài khoản'
  if (a === 'purge') return 'Xóa dữ liệu dự án'
  if (a === 'renumber') return 'Đánh lại số phiếu'
  const [, from, to] = a.match(/status:(\w*)>(\w*)/) || []
  if (to === 'posted') return 'Ghi sổ'
  if (to === 'pending') return 'Gửi duyệt'
  if (to === 'cancelled') return 'Hủy'
  if (from === 'posted' && to === 'draft') return 'Bỏ ghi sổ'
  if (from === 'pending' && to === 'draft') return 'Trả lại / rút lại'
  return `${STATUS[from]?.text ?? from} → ${STATUS[to]?.text ?? to}`
}

/** Các trường có thay đổi: giá trị cũ → mới */
export function auditDiff(r: any): { k: string; o: string; n: string }[] {
  const o = r.old_data || {}, n = r.new_data || {}
  return [...new Set([...Object.keys(o), ...Object.keys(n)])]
    .filter((k) => !['updated_at', 'updated_by'].includes(k) && JSON.stringify(o[k]) !== JSON.stringify(n[k]))
    .map((k) => ({ k, o: JSON.stringify(o[k] ?? ''), n: JSON.stringify(n[k] ?? '') }))
}
