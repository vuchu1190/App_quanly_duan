export const STATUS: Record<string, { text: string; color: string }> = {
  draft: { text: 'Nháp', color: 'default' },
  pending: { text: 'Chờ duyệt', color: 'orange' },
  posted: { text: 'Đã ghi sổ', color: 'blue' },
  cancelled: { text: 'Đã hủy', color: 'default' },
}

export const ROLES: Record<string, string> = {
  QS: 'QS',
  CBKT: 'Cán bộ kỹ thuật',
  CHT: 'Chỉ huy trưởng',
  THU_QUY: 'Thủ quỹ',
  KE_TOAN: 'Kế toán công ty',
}

// 5 luồng kho (quy tắc dự án) + tồn đầu kỳ (Quản trị, một lần)
export const STOCK_TYPES: Record<string, { label: string; short: string; flow: string; approval: boolean; form: '01-VT' | '02-VT'; sign: 1 | -1 }> = {
  NK: { label: 'Phiếu nhập kho dự án', short: 'Nhập kho', flow: 'Kho tổng → Kho dự án', approval: false, form: '01-VT', sign: 1 },
  XK: { label: 'Phiếu xuất thi công', short: 'Xuất thi công', flow: 'Kho dự án → Thi công (vị trí – hạng mục)', approval: false, form: '02-VT', sign: -1 },
  TL: { label: 'Phiếu trả lại kho dự án', short: 'Trả lại kho DA', flow: 'Thi công → Kho dự án (kể cả hàng lỗi)', approval: false, form: '01-VT', sign: 1 },
  TT: { label: 'Phiếu trả kho tổng', short: 'Trả kho tổng', flow: 'Kho dự án → Kho tổng', approval: false, form: '02-VT', sign: -1 },
  XH: { label: 'Phiếu xuất hủy', short: 'Xuất hủy', flow: 'Kho dự án → Hủy', approval: false, form: '02-VT', sign: -1 },
  DK: { label: 'Phiếu tồn đầu kỳ', short: 'Tồn đầu kỳ', flow: 'Số tồn khi bắt đầu dùng app', approval: false, form: '01-VT', sign: 1 },
}
export const FLOW_TYPES = ['NK', 'XK', 'TL', 'TT', 'XH']

// Quỹ tiền mặt: thu, chi, số dư đầu kỳ (v3.0 – cộng vào quỹ, nhập ở Hệ thống → Số dư đầu kỳ)
export const CASH_TYPES: Record<string, { label: string; short: string; sign: 1 | -1 }> = {
  PT: { label: 'Phiếu thu', short: 'Thu', sign: 1 },
  PC: { label: 'Phiếu chi', short: 'Chi', sign: -1 },
  DK: { label: 'Số dư đầu kỳ quỹ', short: 'Số dư đầu kỳ', sign: 1 },
}
export const cashSigned = (r: { type: string; amount: any }) => (CASH_TYPES[r.type]?.sign ?? 1) * Number(r.amount || 0)

export const PO_STATUS: Record<string, { text: string; color: string }> = {
  draft: { text: 'Nháp', color: 'default' },
  sent: { text: 'Đã gửi Tổng kho', color: 'cyan' },
  supplying: { text: 'Đang cấp', color: 'orange' },
  done: { text: 'Đã cấp đủ', color: 'blue' },
  closed: { text: 'Đóng', color: 'default' },
}
export const PO_TYPES: Record<string, string> = { GOC: 'Gốc', BO_SUNG: 'Bổ sung', PHAT_SINH: 'Phát sinh' }

export const ITEM_KINDS: Record<string, string> = { VT: 'Vật tư', CCDC: 'CCDC', TS: 'Tài sản' }
// Loại thẻ ở Sổ tài sản & CCDC (v2.4)
export const ASSET_KINDS: Record<string, string> = { TS: 'Tài sản cố định', CCDC: 'CCDC' }
// Gợi ý nhóm tài sản / CCDC (gõ tự do được)
export const ASSET_GROUPS = ['Máy thi công', 'Dụng cụ cầm tay', 'Thiết bị đo', 'Giàn giáo, cốp pha', 'Phương tiện vận tải', 'Thiết bị văn phòng']
export const ITEM_CATS: Record<string, string> = { CHINH: 'VT chính', PHU: 'VT phụ' }

export const ASSET_TYPES: Record<string, { label: string; approval: boolean }> = {
  NHAN: { label: 'Nhận về dự án', approval: false },
  GIAO: { label: 'Bàn giao', approval: false },
  THU_HOI: { label: 'Thu hồi', approval: false },
  DIEU_CHUYEN: { label: 'Điều chuyển đi', approval: false },
  HONG_MAT: { label: 'Báo hỏng / mất', approval: false },
}
// Tình trạng chọn tay ở Sổ ("Đang dùng" chỉ có qua phiếu bàn giao)
export const ASSET_MANUAL_STATUS = ['TRONG_KHO', 'SUA_CHUA', 'HONG', 'MAT', 'THANH_LY']
export const ASSET_STATUS: Record<string, { text: string; color: string }> = {
  TRONG_KHO: { text: 'Trong kho', color: 'default' },
  DANG_DUNG: { text: 'Đang dùng', color: 'green' },
  SUA_CHUA: { text: 'Đang sửa chữa', color: 'gold' },
  HONG: { text: 'Hỏng chờ xử lý', color: 'volcano' },
  MAT: { text: 'Mất', color: 'magenta' },
  THANH_LY: { text: 'Thanh lý', color: 'default' },
  TREN_DUONG: { text: 'Trên đường', color: 'gold' },
  DA_DIEU_CHUYEN: { text: 'Đã điều chuyển', color: 'default' },
}

export const CASH_SOURCES = ['Tạm ứng từ công ty', 'Hoàn ứng', 'Thu khác', 'Tồn quỹ đầu kỳ', 'Chênh lệch kiểm kê']

// ---------- Phân quyền dạng tích (v2.3) ----------
// Mỗi người: danh sách dự án được làm việc + bảng tích Xem / Sửa / Xóa theo phân hệ. Không còn bước Duyệt:
// Sửa gồm cả ghi sổ, bỏ ghi sổ và hủy phiếu.
export type Act = 'view' | 'edit' | 'delete'    // v2.3 bỏ bước Duyệt
export const ACTS: Record<Act, { label: string; hint: string }> = {
  view: { label: 'Xem', hint: 'Thấy phân hệ trên menu, xem dữ liệu' },
  edit: { label: 'Sửa', hint: 'Thêm, sửa, lưu, ghi sổ / gửi duyệt' },
  delete: { label: 'Xóa', hint: 'Xóa phiếu / dữ liệu (người lập luôn xóa được phiếu Nháp của mình)' },
}
export const MODULES: { key: string; label: string; acts: Act[]; note?: string }[] = [
  { key: 'catalog', label: 'Danh mục (vật tư, tổ đội, đơn vị, lý do…)', acts: ['view', 'edit', 'delete'], note: 'Xóa = xóa mục chưa phát sinh; người tạo mã vật tư tự xóa được mã của mình' },
  { key: 'zone', label: 'Dự án, vị trí, hạng mục', acts: ['view', 'edit', 'delete'], note: 'Xóa = xóa dự án, vị trí, hạng mục chưa phát sinh' },
  { key: 'po', label: 'Cấp vật tư (PO)', acts: ['view', 'edit', 'delete'] },
  { key: 'stock', label: 'Phiếu kho', acts: ['view', 'edit', 'delete'] },
  { key: 'asset', label: 'CCDC & Tài sản', acts: ['view', 'edit', 'delete'], note: 'Gồm Sổ tài sản & CCDC và Phiếu bàn giao; Sửa gồm cả cập nhật giá trị còn lại' },
  { key: 'cash', label: 'Quỹ tiền mặt', acts: ['view', 'edit', 'delete'] },
  { key: 'progress', label: 'Tiến độ thi công', acts: ['view', 'edit', 'delete'], note: 'Xóa = sửa / xóa lần cập nhật đã nhập' },
  { key: 'report', label: 'Báo cáo', acts: ['view'], note: 'Sổ quỹ cần thêm quyền Xem ở Quỹ tiền mặt' },
  { key: 'lock', label: 'Khóa sổ', acts: ['view', 'edit'] },
  { key: 'system', label: 'Hệ thống (Nhật ký, Đánh số phiếu)', acts: ['view', 'edit'], note: 'Người dùng & phân quyền: chỉ Quản trị' },
]

// ---------- Danh mục khác (v3.5 dùng chung cho màn Danh mục khác và hộp Thêm nhanh trong phiếu) ----------
export type CatalogField = { key: string; title: string; type?: 'parent' }
// defaults: giá trị ghi kèm khi thêm mới. Kho thêm tay là kho cấp hàng (Kho tổng); kho dự án do app tự tạo theo dự án.
export const SMALL_CATALOGS: { key: string; table: string; label: string; data: string; fields: CatalogField[]; adminOnly?: boolean; defaults?: Record<string, any> }[] = [
  { key: 'units', table: 'units', label: 'Đơn vị tính', data: 'units', fields: [{ key: 'code', title: 'Mã' }, { key: 'name', title: 'Tên' }] },
  { key: 'crews', table: 'crews', label: 'Tổ đội thi công', data: 'crews', fields: [{ key: 'code', title: 'Mã' }, { key: 'name', title: 'Tên' }, { key: 'leader', title: 'Tổ trưởng' }, { key: 'phone', title: 'Điện thoại' }] },
  { key: 'reasons', table: 'cancel_reasons', label: 'Lý do hủy', data: 'reasons', fields: [{ key: 'code', title: 'Mã' }, { key: 'name', title: 'Tên' }] },
  { key: 'exp', table: 'expense_categories', label: 'Danh mục chi phí', data: 'expenseCats', fields: [{ key: 'parent_id', title: 'Nhóm', type: 'parent' }, { key: 'code', title: 'Mã' }, { key: 'name', title: 'Tên' }] },
  { key: 'wh', table: 'warehouses', label: 'Kho', data: 'warehouses', fields: [{ key: 'code', title: 'Mã' }, { key: 'name', title: 'Tên' }], adminOnly: true, defaults: { kind: 'central' } },
]
