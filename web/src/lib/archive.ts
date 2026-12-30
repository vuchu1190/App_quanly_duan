// Dựng hồ sơ dự án từ dữ liệu gốc: một bộ "mục" dùng chung cho bản đọc trên PC (Mo_ho_so.html) và file Excel (So_lieu.xlsx).
// Mã ở đây chỉ sắp xếp dữ liệu, không đọc mạng, không ghi file.
import type * as Xlsx from 'xlsx'
import dayjs from 'dayjs'
import { ASSET_KINDS, ASSET_STATUS, ASSET_TYPES, CASH_TYPES, ITEM_CATS, PO_STATUS, PO_TYPES, STATUS, STOCK_TYPES, cashSigned } from './constants'
import { AUDIT_TABLES, auditAction, auditDiff } from './audit'
import { assetValue } from './asset'
import { fmtDate, fmtDateTime, fmtMoney, fmtQty } from './format'
import { buildZoneTree } from './tree'

export type Raw = Record<string, any[]>
/** Kiểu cột: date 'YYYY-MM-DD' · dt giờ phút · money · qty · pct; bỏ trống = chữ */
export type Col = { t: string; k?: 'date' | 'dt' | 'money' | 'qty' | 'pct' }
export type ARow = { c: any[]; d?: string | null; g?: string; info?: [string, string][]; lines?: any[][]; files?: string[] }
export type Section = { key: string; title: string; cols: Col[]; lineCols?: Col[]; rows: ARow[]; noExcelLines?: boolean }
export type Archive = { app: string; project: { code: string; name: string }; at: string; by: string; full: boolean; missing: string[]; summary: [string, string][]; sections: Section[] }

/** Tên file trên PC của một ảnh / file đính kèm (đường dẫn trên web: <dự án>/<mã>.jpg) */
export const fileName = (path: string) => (path.split('/').pop() || path).replace(/[^\w.-]/g, '_')

const FILE_COLS: [table: string, col: string][] = [
  ['pos', 'attachments'], ['stock_vouchers', 'images'], ['cash_vouchers', 'images'], ['asset_vouchers', 'images'],
  ['assets', 'images'], ['assets_moved', 'images'], ['progress_updates', 'images'], ['items', 'images'],
]
/** Mọi ảnh, file đính kèm cần tải (không trùng). Ảnh vật tư: chỉ mã có dùng ở dự án. */
export function filePaths(raw: Raw): string[] {
  const used = new Set([...(raw.po_lines || []), ...(raw.stock_lines || [])].map((l) => l.item_id))
  return [...new Set<string>(FILE_COLS.flatMap(([t, c]) => (raw[t] || []).filter((r) => t !== 'items' || used.has(r.id)).flatMap((r) => r[c] || [])))]
}

const r2 = (n: number) => Math.round(n * 100) / 100
const num = (v: any) => (v === null || v === undefined || v === '' ? null : Number(v))
const info = (...x: [string, any][]): [string, string][] => x.filter(([, v]) => v !== null && v !== undefined && v !== '').map(([k, v]) => [k, String(v)])
const byDateDesc = (a: any, b: any) => (b.date || '').localeCompare(a.date || '') || (b.no || '').localeCompare(a.no || '')
const group = (rows: any[] = [], key: string) => { const m = new Map<string, any[]>(); rows.forEach((r) => { const g = m.get(r[key]); if (g) g.push(r); else m.set(r[key], [r]) }); return m }

export function buildArchive(o: { project: any; raw: Raw; by: string; full: boolean; missing: string[]; at?: dayjs.Dayjs }): Archive {
  const { project, raw } = o, at = o.at ?? dayjs()
  const map = (t: string) => new Map((raw[t] || []).map((x) => [x.id, x]))
  const items = map('items'), units = map('units'), crews = map('crews'), reasons = map('cancel_reasons'), cats = map('expense_categories')
  const users = map('profiles'), whs = map('warehouses'), pos = map('pos'), wis = map('work_items')
  const assets = new Map([...(raw.assets || []), ...(raw.assets_moved || [])].map((x) => [x.id, x]))
  const tree = buildZoneTree(raw.zones || [], raw.work_items || [])
  const user = (id: any) => users.get(id)?.full_name || users.get(id)?.email || ''
  const item = (id: any) => items.get(id), unitOf = (it: any) => units.get(it?.unit_id)?.name || ''
  const zone = (id: any) => (id ? tree.path(id) : ''), wi = (id: any) => wis.get(id)?.name || ''
  const files = (a: any) => (a || []).map(fileName)
  const st = (s: string, m: any = STATUS) => m[s]?.text ?? s
  const trace = (v: any): [string, any][] => [['Người lập', user(v.created_by)], ['Lập lúc', fmtDateTime(v.created_at)], ['Người ghi sổ', user(v.posted_by)], ['Ghi sổ lúc', fmtDateTime(v.posted_at)], ['Sửa cuối', v.updated_by ? `${user(v.updated_by)} ${fmtDateTime(v.updated_at)}` : '']]
  const sections: Section[] = [], summary: [string, string][] = []

  if (raw.stock_vouchers) {
    const lines = group(raw.stock_lines, 'voucher_id')
    sections.push({
      key: 'stock', title: 'Phiếu kho',
      cols: [{ t: 'Số phiếu' }, { t: 'Ngày', k: 'date' }, { t: 'Loại' }, { t: 'Đối tượng' }, { t: 'Diễn giải' }, { t: 'Số dòng', k: 'qty' }, { t: 'Trạng thái' }],
      lineCols: [{ t: 'Mã vật tư' }, { t: 'Tên vật tư' }, { t: 'ĐVT' }, { t: 'KL', k: 'qty' }, { t: 'Vị trí' }, { t: 'Hạng mục' }, { t: 'Ghi chú' }],
      rows: [...raw.stock_vouchers].sort(byDateDesc).map((v) => {
        const ls = (lines.get(v.id) || []).sort((a, b) => a.sort - b.sort), t = STOCK_TYPES[v.type]
        const crew = crews.get(v.crew_id)?.name, why = reasons.get(v.cancel_reason_id)?.name || v.reason, po = pos.get(v.po_id)?.no
        return {
          d: v.date, g: t?.short ?? v.type, files: files(v.images),
          c: [v.no || '(chưa có số)', v.date, t?.short ?? v.type, v.type === 'NK' ? (po || '') : crew || why || '', v.description || '', ls.length, st(v.status)],
          info: info(['Loại phiếu', t?.label], ['Luồng', t?.flow], ['Kho', whs.get(v.warehouse_id)?.name], ['PO', po], ['Số phiếu Tổng kho', v.central_no], ['Tổ đội', crew], ['Lý do', why],
            ['Người giao', v.deliverer], ['Người nhận', v.receiver], ['Số cũ', (v.no_history || []).join(', ')], ...trace(v)),
          lines: ls.map((l) => { const it = item(l.item_id); return [it?.code ?? '', it?.name ?? '', unitOf(it), num(l.qty), zone(l.zone_id), wi(l.work_item_id), l.note || ''] }),
        }
      }),
    })
    // Tồn kho: cộng mọi phiếu đã ghi sổ
    const posted = new Map(raw.stock_vouchers.filter((v) => v.status === 'posted').map((v) => [v.id, v]))
    const bal = new Map<string, Record<string, number>>()
    for (const l of raw.stock_lines || []) {
      const v = posted.get(l.voucher_id); if (!v) continue
      const b = bal.get(l.item_id) || {}; b[v.type] = (b[v.type] || 0) + Number(l.qty); b.sum = (b.sum || 0) + (STOCK_TYPES[v.type]?.sign ?? 1) * Number(l.qty); bal.set(l.item_id, b)
    }
    const T = ['DK', 'NK', 'XK', 'TL', 'TT', 'XH']
    sections.push({
      key: 'balance', title: 'Tồn kho', cols: [{ t: 'Mã vật tư' }, { t: 'Tên vật tư' }, { t: 'Phân loại' }, { t: 'ĐVT' }, ...T.map((x) => ({ t: STOCK_TYPES[x].short, k: 'qty' as const })), { t: 'Tồn', k: 'qty' }],
      rows: [...bal].map(([id, b]) => { const it = item(id); return { c: [it?.code ?? '', it?.name ?? '', ITEM_CATS[it?.category] || '', unitOf(it), ...T.map((x) => r2(b[x] || 0)), r2(b.sum || 0)] } }).sort((a, b) => String(a.c[0]).localeCompare(String(b.c[0]))),
    })
    summary.push(['Phiếu kho', fmtQty(raw.stock_vouchers.length)], ['Mã còn tồn', fmtQty([...bal.values()].filter((b) => r2(b.sum)).length)])
  }

  if (raw.pos) {
    const lines = group(raw.po_lines, 'po_id'), sup = new Map<string, number>(), seeSup = !!raw.stock_vouchers
    const posted = new Map((raw.stock_vouchers || []).filter((v) => v.status === 'posted').map((v) => [v.id, v.type]))
    for (const l of raw.stock_lines || []) { const t = posted.get(l.voucher_id); if (l.po_line_id && (t === 'NK' || t === 'TT')) sup.set(l.po_line_id, (sup.get(l.po_line_id) || 0) + (t === 'NK' ? 1 : -1) * Number(l.qty)) }
    sections.push({
      key: 'po', title: 'PO', cols: [{ t: 'Số PO' }, { t: 'Ngày', k: 'date' }, { t: 'Loại' }, { t: 'Căn cứ' }, { t: 'Số dòng', k: 'qty' }, { t: 'Trạng thái' }],
      lineCols: [{ t: 'Vị trí' }, { t: 'Hạng mục' }, { t: 'Mã vật tư' }, { t: 'Tên vật tư' }, { t: 'ĐVT' }, { t: 'KL đặt', k: 'qty' }, ...(seeSup ? [{ t: 'Đã cấp', k: 'qty' as const }, { t: '% cấp', k: 'pct' as const }] : []), { t: 'Ngày cần', k: 'date' }, { t: 'Ghi chú' }],
      rows: [...raw.pos].sort(byDateDesc).map((p) => {
        const ls = (lines.get(p.id) || []).sort((a, b) => a.sort - b.sort)
        return {
          d: p.date, g: PO_TYPES[p.po_type] ?? p.po_type, files: files(p.attachments),
          c: [p.no || '', p.date, PO_TYPES[p.po_type] ?? p.po_type, p.basis, ls.length, st(p.status, PO_STATUS)],
          info: info(['Kho cấp', whs.get(p.source_wh_id)?.name], ['Ghi chú', p.note], ...trace(p)),
          lines: ls.map((l) => { const it = item(l.item_id), s = r2(sup.get(l.id) || 0); return [zone(l.zone_id), wi(l.work_item_id), it?.code ?? '', it?.name ?? '', unitOf(it), num(l.qty), ...(seeSup ? [s, Number(l.qty) ? r2((s / Number(l.qty)) * 100) : null] : []), l.need_date, l.note || ''] }),
        }
      }),
    })
    summary.push(['PO', fmtQty(raw.pos.length)])
  }

  if (raw.cash_vouchers) {
    const total = raw.cash_vouchers.filter((v) => v.status === 'posted').reduce((s, v) => s + cashSigned(v), 0)
    sections.push({
      key: 'cash', title: 'Quỹ tiền mặt', cols: [{ t: 'Số phiếu' }, { t: 'Ngày', k: 'date' }, { t: 'Loại' }, { t: 'Người nộp / nhận' }, { t: 'Lý do' }, { t: 'Danh mục chi phí' }, { t: 'Thu', k: 'money' }, { t: 'Chi', k: 'money' }, { t: 'Trạng thái' }],
      rows: [...raw.cash_vouchers].sort(byDateDesc).map((v) => {
        const t = CASH_TYPES[v.type], out = (t?.sign ?? 1) < 0, cat = cats.get(v.expense_category_id), par = cats.get(cat?.parent_id)
        return {
          d: v.date, g: t?.short ?? v.type, files: files(v.images),
          c: [v.no || '(chưa có số)', v.date, t?.short ?? v.type, v.person || '', v.reason || '', cat ? (par ? par.name + ' › ' : '') + cat.name : '', out ? null : num(v.amount), out ? num(v.amount) : null, st(v.status)],
          info: info(['Nguồn thu', v.source], ['Vị trí', zone(v.zone_id)], ['Hạng mục', wi(v.work_item_id)], ...trace(v)),
        }
      }),
    })
    summary.push(['Phiếu thu chi', fmtQty(raw.cash_vouchers.length)], ['Tồn quỹ', fmtMoney(total) + ' đ'])
  }

  if (raw.assets) {
    const hist = group(raw.asset_value_history, 'asset_id')
    const row = (a: any): ARow => ({
      d: a.received_date, g: ASSET_KINDS[a.kind] ?? a.kind, files: files(a.images),
      c: [a.code, a.name, ASSET_KINDS[a.kind] ?? a.kind, num(a.qty), units.get(a.unit_id)?.name || '', a.holder || '', ASSET_STATUS[a.status]?.text ?? a.status, num(a.original_value), assetValue(a, at).residual],
      info: info(['Nhóm', a.group_name], ['Nhãn hiệu, model', a.brand_model], ['Serial', a.serial], ['Xuất xứ', a.origin], ['Quy cách', a.spec], ['Đơn giá', fmtMoney(a.unit_price)], ['Ngày nhận', fmtDate(a.received_date)], ['Chứng từ gốc', a.voucher_ref],
        ['Nhà cung cấp', a.supplier], ['Bắt đầu sử dụng', fmtDate(a.use_start_date)], ['Phân bổ (tháng)', a.useful_months], ['Bảo hành đến', fmtDate(a.warranty_until)], ['Vị trí để', a.location], ['Tách từ thẻ', assets.get(a.parent_id)?.code], ['Ghi chú', a.note],
        ...(hist.get(a.id) || []).map((h): [string, any] => ['Giá trị còn lại ' + fmtDateTime(h.updated_at), `${fmtMoney(h.value)} đ · ${user(h.updated_by)}${h.note ? ' · ' + h.note : ''}`]), ...trace(a)),
    })
    const cols: Col[] = [{ t: 'Mã thẻ' }, { t: 'Tên' }, { t: 'Loại' }, { t: 'SL', k: 'qty' }, { t: 'ĐVT' }, { t: 'Người giữ' }, { t: 'Tình trạng' }, { t: 'Nguyên giá', k: 'money' }, { t: 'Giá trị còn lại', k: 'money' }]
    sections.push({ key: 'asset', title: 'Tài sản, CCDC', cols, rows: [...raw.assets].sort((a, b) => a.code.localeCompare(b.code)).map(row) })
    if (raw.assets_moved?.length) sections.push({ key: 'moved', title: 'Thẻ đã rời dự án', cols, rows: raw.assets_moved.map(row) })
    const lines = group(raw.asset_voucher_lines, 'voucher_id')
    sections.push({
      key: 'handover', title: 'Phiếu bàn giao', cols: [{ t: 'Số phiếu' }, { t: 'Ngày', k: 'date' }, { t: 'Loại' }, { t: 'Người nhận / nơi đến' }, { t: 'Diễn giải' }, { t: 'Trạng thái' }],
      lineCols: [{ t: 'Mã thẻ' }, { t: 'Tên' }, { t: 'SL giao', k: 'qty' }, { t: 'Tình trạng' }, { t: 'Ghi chú' }],
      rows: [...(raw.asset_vouchers || [])].sort(byDateDesc).map((v) => ({
        d: v.date, g: ASSET_TYPES[v.type]?.label ?? v.type, files: files(v.images),
        c: [v.no || '(chưa có số)', v.date, ASSET_TYPES[v.type]?.label ?? v.type, v.holder || v.responsible || v.source || '', v.description || '', st(v.status)],
        info: info(['Giờ bàn giao', fmtDateTime(v.handed_at)], ['Nơi đến từ', v.source], ['Người vận chuyển', v.carrier], ['Người chịu trách nhiệm', v.responsible], ...trace(v)),
        lines: (lines.get(v.id) || []).sort((a, b) => a.sort - b.sort).map((l) => { const a = assets.get(l.asset_id); return [a?.code ?? l.new_code ?? '', a?.name ?? item(l.new_item_id)?.name ?? '', num(l.qty ?? l.new_qty ?? a?.qty), l.condition || '', l.note || ''] }),
      })),
    })
    summary.push(['Thẻ TS, CCDC', fmtQty(raw.assets.length)])
  }

  // Vị trí, hạng mục (kèm % thi công mới nhất nếu được xem Tiến độ)
  const last = new Map<string, any>(), seePg = !!raw.progress_updates
  for (const u of raw.progress_updates || []) { const c = last.get(u.work_item_id); if (!c || u.date > c.date || (u.date === c.date && u.created_at > c.created_at)) last.set(u.work_item_id, u) }
  sections.push({
    key: 'wi', title: 'Vị trí, hạng mục', cols: [{ t: 'Mã vị trí' }, { t: 'Vị trí' }, { t: 'Mã hạng mục' }, { t: 'Hạng mục' }, { t: 'ĐVT' }, { t: 'KL thiết kế', k: 'qty' }, ...(seePg ? [{ t: 'KL đã làm', k: 'qty' as const }, { t: '% thi công', k: 'pct' as const }, { t: 'Cập nhật', k: 'date' as const }] : [])],
    rows: (raw.zones || []).flatMap((z): ARow[] => {
      const w = tree.wiOf(z.id), head = [tree.codePath(z.id), tree.path(z.id)]
      if (w.length) return w.map((x) => { const u = last.get(x.id); return { c: [...head, x.code, x.name, x.unit || '', num(x.design_qty), ...(seePg ? [num(u?.qty_done), num(u?.pct), u?.date ?? null] : [])] } })
      return tree.children(z.id).length ? [] : [{ c: [...head, '', '', '', null, ...(seePg ? [null, null, null] : [])] }]
    }).sort((a, b) => String(a.c[0]).localeCompare(String(b.c[0]), 'vi', { numeric: true })),
  })
  if (seePg) {
    sections.push({
      key: 'progress', title: 'Cập nhật tiến độ', cols: [{ t: 'Ngày', k: 'date' }, { t: 'Vị trí' }, { t: 'Hạng mục' }, { t: 'KL đã làm', k: 'qty' }, { t: '%', k: 'pct' }, { t: 'Ghi chú' }, { t: 'Người nhập' }],
      rows: [...raw.progress_updates].sort((a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at)).map((u) => ({ d: u.date, files: files(u.images), c: [u.date, zone(u.zone_id), wi(u.work_item_id), num(u.qty_done), num(u.pct), u.note || '', user(u.created_by)], info: info(['Nhập lúc', fmtDateTime(u.created_at)]) })),
    })
    summary.push(['Lần cập nhật tiến độ', fmtQty(raw.progress_updates.length)])
  }
  sections.push({
    key: 'locks', title: 'Khóa sổ', cols: [{ t: 'Tháng (ngày đầu)', k: 'date' }, { t: 'Trạng thái' }, { t: 'Ghi chú' }, { t: 'Người cập nhật' }, { t: 'Lúc', k: 'dt' }],
    rows: [...(raw.period_locks || [])].sort((a, b) => b.month.localeCompare(a.month)).map((l) => ({ d: l.month, c: [l.month, l.locked ? 'Đã khóa' : 'Mở', l.note || '', user(l.updated_by), l.updated_at] })),
  })
  if (raw.audit_log) sections.push({
    key: 'audit', title: 'Nhật ký', noExcelLines: true, cols: [{ t: 'Lúc', k: 'dt' }, { t: 'Người' }, { t: 'Loại dữ liệu' }, { t: 'Thao tác' }], lineCols: [{ t: 'Trường' }, { t: 'Giá trị cũ' }, { t: 'Giá trị mới' }],
    rows: [...raw.audit_log].sort((a, b) => b.id - a.id).map((l) => ({ d: dayjs(l.at).format('YYYY-MM-DD'), g: AUDIT_TABLES[l.table_name] ?? l.table_name, c: [l.at, user(l.user_id), AUDIT_TABLES[l.table_name] ?? l.table_name, auditAction(l.action)], lines: auditDiff(l).map((x) => [x.k, x.o, x.n]) })),
  })
  return { app: 'v' + __APP_VERSION__, project: { code: project.code, name: project.name }, at: at.format('DD/MM/YYYY HH:mm'), by: o.by, full: o.full, missing: o.missing.map(fileName), summary, sections }
}

// ---------- Excel ----------
const serial = (iso: string) => Math.round(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 864e5) + 25569
function cell(v: any, k?: Col['k']): any {
  if (v === null || v === undefined || v === '') return null
  if (k === 'date') return { t: 'n', v: serial(v), z: 'dd/mm/yyyy' }
  if (k === 'dt') return { t: 's', v: fmtDateTime(v) }
  if (k === 'money') return { t: 'n', v: Number(v), z: '#,##0' }
  if (k === 'qty' || k === 'pct') return { t: 'n', v: Number(v), z: Number.isInteger(Number(v)) ? '#,##0' : '#,##0.00' }
  return { t: 's', v: String(v).slice(0, 32000) }   // Excel giới hạn 32.767 ký tự mỗi ô
}
export function archiveWorkbook(a: Archive, XLSX: typeof Xlsx): Xlsx.WorkBook {
  const wb = XLSX.utils.book_new()
  const add = (title: string, cols: Col[], rows: any[][]) => {
    const ws = XLSX.utils.aoa_to_sheet([cols.map((c) => c.t), ...rows.map((r) => cols.map((c, i) => cell(r[i], c.k)))])
    ws['!cols'] = cols.map((c) => ({ wch: c.k ? 14 : 24 }))
    if (rows.length) ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: rows.length, c: cols.length - 1 } }) }
    XLSX.utils.book_append_sheet(wb, ws, title.slice(0, 31))
  }
  add('Tổng hợp', [{ t: 'Mục' }, { t: 'Giá trị' }], [['Dự án', `${a.project.code} – ${a.project.name}`], ['Sao lưu lúc', a.at], ['Người sao lưu', a.by], ['Phạm vi', a.full ? 'Đủ mọi phân hệ' : 'Một phần (theo quyền người sao lưu)'], ...a.summary])
  for (const s of a.sections) {
    add(s.title, s.cols, s.rows.map((r) => r.c))
    if (s.lineCols && !s.noExcelLines) add(s.title + ' - chi tiết', [s.cols[0], s.cols[1], ...s.lineCols], s.rows.flatMap((r) => (r.lines || []).map((l) => [r.c[0], r.c[1], ...l])))
  }
  return wb
}
