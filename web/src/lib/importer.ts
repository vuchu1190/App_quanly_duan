import dayjs from 'dayjs'
import type { Dayjs } from 'dayjs'
import { parseNum } from './format'
import { norm } from './text'

// Một dòng đọc từ Excel: khóa là tiêu đề cột (đã bỏ dấu * và khoảng trắng thừa), n = số dòng trong file
export type Row = Record<string, any> & { __n: number }

// Kết quả kiểm tra một dòng. group: các dòng cùng nhóm (cùng phiếu) lỗi một dòng thì bỏ cả nhóm.
export type Checked = { n: number; label: string; group?: string; err?: string; skip?: string; data?: any }

export type ImportDef = {
  title: string
  file: string                 // tên file mẫu
  headers: string[]            // tiêu đề cột, cột bắt buộc có dấu *
  sample: any[][]              // dòng ví dụ trong file mẫu
  notes: string[]              // giải thích, in ở sheet "Hướng dẫn"
  sheets?: () => { name: string; rows: any[][] }[]   // sheet tra cứu thêm, tạo lúc tải mẫu (ví dụ mã vị trí – hạng mục của dự án)
  check: (rows: Row[]) => Promise<Checked[]>
  commit: (ok: Checked[]) => Promise<string>
}

const cleanKey = (h: string) => String(h).replace(/\*/g, '').replace(/\s+/g, ' ').trim()

export async function readRows(file: File): Promise<Row[]> {
  const XLSX = await import('xlsx')      // chỉ tải bộ đọc / ghi Excel khi cần (v3.6)
  const wb = XLSX.read(await file.arrayBuffer(), { cellDates: true })
  const ws = wb.Sheets[wb.SheetNames[0]]
  const raw = XLSX.utils.sheet_to_json<any[]>(ws, { header: 1, defval: '', raw: true, blankrows: true })
  const head = (raw[0] || []).map(cleanKey)
  const out: Row[] = []
  raw.slice(1).forEach((r, i) => {
    if (!r.some((c) => String(c ?? '').trim() !== '')) return
    const o: Row = { __n: i + 2 }
    head.forEach((h: string, j: number) => { if (h) o[h] = typeof r[j] === 'string' ? r[j].trim() : r[j] })
    out.push(o)
  })
  return out
}

export async function downloadTemplate(def: ImportDef) {
  const XLSX = await import('xlsx')
  const wb = XLSX.utils.book_new()
  const ws = XLSX.utils.aoa_to_sheet([def.headers, ...def.sample])
  ws['!cols'] = def.headers.map((h) => ({ wch: Math.max(12, h.length + 2) }))
  XLSX.utils.book_append_sheet(wb, ws, 'Nhập liệu')
  def.sheets?.().forEach((x) => {
    const s = XLSX.utils.aoa_to_sheet(x.rows)
    s['!cols'] = (x.rows[0] || []).map((_, j) => ({ wch: Math.min(60, Math.max(10, ...x.rows.map((r) => String(r[j] ?? '').length + 2))) }))
    XLSX.utils.book_append_sheet(wb, s, x.name)
  })
  const g = XLSX.utils.aoa_to_sheet([['Hướng dẫn'], ['Cột có dấu * là bắt buộc. Giữ nguyên dòng tiêu đề, xóa các dòng ví dụ rồi điền dữ liệu.'], ...def.notes.map((x) => [x])])
  g['!cols'] = [{ wch: 120 }]
  XLSX.utils.book_append_sheet(wb, g, 'Hướng dẫn')
  XLSX.writeFile(wb, def.file)
}

export const txt = (v: any) => (v === null || v === undefined ? '' : String(v).trim())

export const num = parseNum

export function date(v: any): Dayjs | null {
  if (v instanceof Date) return dayjs(new Date(v.getFullYear(), v.getMonth(), v.getDate(), 12))
  if (typeof v === 'number') { if (!(v > 60)) return null; const d = new Date((Math.floor(v) - 25569) * 864e5); return dayjs(new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 12)) }   // số ngày của Excel
  const s = txt(v)
  if (!s) return null
  const d = dayjs(s, ['DD/MM/YYYY', 'D/M/YYYY', 'DD-MM-YYYY', 'YYYY-MM-DD'], true)
  return d.isValid() ? d : null
}

// Tìm theo mã hoặc tên
export function findBy<T extends { code?: string; name?: string }>(list: T[], v: any): T | undefined {
  const k = norm(v)
  if (!k) return undefined
  return list.find((x) => norm(x.code) === k) || list.find((x) => norm(x.name) === k)
}

export const errs = (...xs: (string | false | null | undefined)[]) => xs.filter(Boolean).join('; ') || undefined
