// Sao lưu dự án về một thư mục trên PC (v3.2). Cần Chrome / Edge trên máy tính (trình duyệt cho phép ghi thư mục).
//  <thư mục đã chọn>/<mã dự án>/  Mo_ho_so.html · du_lieu.js · So_lieu.xlsx · Anh/ · Ban_cu/<ngày>.json (dữ liệu gốc, giữ 30 ngày gần nhất)
//  Ảnh đã có trên PC không tải lại, không bao giờ xóa. Xong thì đối chiếu số dòng với web rồi mới ghi nhận.
import dayjs from 'dayjs'
import { fetchAll, q, rpc, sb } from './supabase'
import { archiveWorkbook, buildArchive, fileName, filePaths, type Raw } from './archive'
import viewerHtml from './archive-viewer.html?raw'
import type { Act } from './constants'

export const FULL_MODULES = ['po', 'stock', 'asset', 'cash', 'progress', 'system']   // khớp backup_is_full() ở migration 018
const KEEP_OLD = 30
export const canWriteFolder = () => typeof (window as any).showDirectoryPicker === 'function'

// ---------- Nhớ thư mục đã chọn (theo trình duyệt trên máy này) ----------
type Dir = FileSystemDirectoryHandle
function store<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((ok, fail) => {
    const o = indexedDB.open('btc-sao-luu', 1)
    o.onupgradeneeded = () => o.result.createObjectStore('kv')
    o.onerror = () => fail(o.error)
    o.onsuccess = () => { const r = run(o.result.transaction('kv', mode).objectStore('kv')); r.onsuccess = () => { ok(r.result); o.result.close() }; r.onerror = () => { fail(r.error); o.result.close() } }
  })
}
export const savedFolder = (): Promise<Dir | undefined> => store<any>('readonly', (s) => s.get('dir')).catch(() => undefined)
/** Mở hộp chọn thư mục. Trả về undefined nếu người dùng bấm Hủy. */
export async function pickFolder(): Promise<Dir | undefined> {
  try {
    const d: Dir = await (window as any).showDirectoryPicker({ id: 'btc-sao-luu', mode: 'readwrite', startIn: 'documents' })
    await store('readwrite', (s) => s.put(d, 'dir')).catch(() => undefined)
    return d
  } catch (e: any) { if (e?.name === 'AbortError') return undefined; throw e }
}
/** Đã được phép ghi sẵn (không cần hỏi lại) → tự lưu được theo giờ */
export const folderReady = async (d: any): Promise<boolean> => { try { return (await d.queryPermission({ mode: 'readwrite' })) === 'granted' } catch { return false } }
export async function allowFolder(d: any): Promise<boolean> {
  return await folderReady(d) || (await d.requestPermission({ mode: 'readwrite' })) === 'granted'
}
async function write(dir: Dir, name: string, data: Blob | string | ArrayBuffer) {
  const w = await (await dir.getFileHandle(name, { create: true })).createWritable()   // ghi file tạm, đóng xong mới thay file cũ
  try { await w.write(data); await w.close() } catch (e) { await w.abort().catch(() => undefined); throw e }
}
async function names(dir: Dir): Promise<string[]> { const out: string[] = []; for await (const [n, h] of (dir as any).entries()) if (h.kind === 'file') out.push(n); return out }

// ---------- Đọc dữ liệu ----------
const byIds = async (table: string, col: string, ids: string[]) => {
  const out: any[] = []
  for (let i = 0; i < ids.length; i += 100) out.push(...await fetchAll(() => sb.from(table).select('*').in(col, ids.slice(i, i + 100)).order('id')))
  return out
}
const drop = (rows: any[], key: string) => rows.map((r) => { const x = { ...r }; delete x[key]; return x })

/** Toàn bộ dữ liệu dự án trong phạm vi người dùng được Xem (cùng phạm vi với project_counts ở DB) */
async function fetchProject(p: string, can: (m: string) => boolean): Promise<Raw> {
  const own = (t: string, by = 'id') => fetchAll(() => sb.from(t).select('*').eq('project_id', p).order(by))
  const child = async (t: string, parent: string) => drop(await fetchAll(() => sb.from(t).select(`*, ${parent}!inner(project_id)`).eq(`${parent}.project_id`, p).order('id')), parent)
  const all = (t: string, cols = '*') => fetchAll(() => sb.from(t).select(cols).order('id'))
  const raw: Raw = {}
  const put = async (k: string, x: Promise<any[]>) => { raw[k] = await x }
  await Promise.all([
    put('units', all('units')), put('crews', all('crews')), put('cancel_reasons', all('cancel_reasons')), put('expense_categories', all('expense_categories')),
    put('warehouses', all('warehouses')), put('items', all('items')), put('profiles', all('profiles', 'id, full_name, email')),
    put('zones', own('zones')), put('work_items', child('work_items', 'zones')), put('period_locks', own('period_locks', 'month')),
    can('po') && put('pos', own('pos')), can('po') && put('po_lines', child('po_lines', 'pos')),
    can('stock') && put('stock_vouchers', own('stock_vouchers')), can('stock') && put('stock_lines', child('stock_lines', 'stock_vouchers')),
    can('cash') && put('cash_vouchers', own('cash_vouchers')), can('progress') && put('progress_updates', own('progress_updates')),
    can('system') && put('audit_log', own('audit_log')),
  ])
  if (can('asset')) {
    raw.assets = await fetchAll(() => sb.from('assets').select('*').or(`project_id.eq.${p},transit_to_project_id.eq.${p}`).order('id'))
    raw.asset_vouchers = await fetchAll(() => sb.from('asset_vouchers').select('*').or(`project_id.eq.${p},to_project_id.eq.${p}`).order('id'))
    raw.asset_voucher_lines = await byIds('asset_voucher_lines', 'voucher_id', raw.asset_vouchers.map((v) => v.id))
    raw.asset_value_history = await byIds('asset_value_history', 'asset_id', raw.assets.map((a) => a.id))
    // Thẻ có trong phiếu nhưng nay ở nơi khác: lấy thêm để đọc được tên (nếu còn quyền xem)
    const have = new Set(raw.assets.map((a) => a.id))
    raw.assets_moved = await byIds('assets', 'id', [...new Set(raw.asset_voucher_lines.map((l) => l.asset_id).filter((x) => x && !have.has(x)))])
  }
  return raw
}
const countsOf = (raw: Raw, keys: string[]) => Object.fromEntries(keys.map((k) => [k, raw[k]?.length ?? 0]))

// ---------- Chạy sao lưu một dự án ----------
export type BackupResult = { files: number; newFiles: number; missing: number; full: boolean; folder: string }
export async function backupProject(o: { root: Dir; project: any; user: { name: string; email: string }; perm: (m: string, a: Act) => boolean; onStep: (s: string) => void }): Promise<BackupResult> {
  const { project, onStep } = o, can = (m: string) => o.perm(m, 'view'), full = FULL_MODULES.every(can)
  // 1. Số liệu. Có người nhập đúng lúc đang tải thì tải lại.
  let raw: Raw = {}, server: Record<string, number> = {}
  for (let i = 1; ; i++) {
    onStep(i === 1 ? 'Đang tải số liệu…' : 'Có người vừa nhập liệu, tải lại…')
    raw = await fetchProject(project.id, can)
    server = await rpc('project_counts', { p: project.id })
    const mine = countsOf(raw, Object.keys(server)), diff = Object.keys(server).filter((k) => mine[k] !== Number(server[k]))
    if (!diff.length) break
    if (i === 3) throw new Error('Số liệu tải về chưa khớp với web (' + diff.map((k) => `${k}: ${mine[k]}/${server[k]}`).join(', ') + '). Thử lại sau ít phút')
  }
  // 2. Thư mục. Bản một phần để riêng, không ghi đè bản đủ.
  const folder = (project.code + (full ? '' : '_' + o.user.email.split('@')[0])).replace(/[^\p{L}\p{N}._-]/gu, '_')
  const dir = await o.root.getDirectoryHandle(folder, { create: true })
  const imgDir = await dir.getDirectoryHandle('Anh', { create: true }), oldDir = await dir.getDirectoryHandle('Ban_cu', { create: true })
  await write(oldDir, dayjs().format('YYYY-MM-DD') + '.json', JSON.stringify({ project, at: new Date().toISOString(), by: o.user.email, full, counts: server, data: raw }))
  // 3. Ảnh: chỉ tải ảnh chưa có
  const have = new Set(await names(imgDir)), paths = filePaths(raw), todo = paths.filter((p) => !have.has(fileName(p))), missing: string[] = []
  let done = 0
  const worker = async (list: string[]) => {
    for (let p = list.shift(); p; p = list.shift()) {
      const { data } = await sb.storage.from('files').download(p).catch(() => ({ data: null }))
      if (data) await write(imgDir, fileName(p), data); else missing.push(p)
      onStep(`Đang tải ảnh ${++done}/${todo.length}…`)
    }
  }
  const queue = [...todo]
  await Promise.all(Array.from({ length: 5 }, () => worker(queue)))
  // 4. Bản đọc + Excel
  onStep('Đang ghi hồ sơ…')
  const a = buildArchive({ project, raw, by: o.user.name || o.user.email, full, missing })
  const XLSX = await import('xlsx')
  await write(dir, 'So_lieu.xlsx', XLSX.write(archiveWorkbook(a, XLSX), { type: 'array', bookType: 'xlsx', compression: true }))
  await write(dir, 'du_lieu.js', 'window.HO_SO = ' + JSON.stringify(a))
  await write(dir, 'Mo_ho_so.html', viewerHtml)
  // 5. DB đối chiếu lần nữa rồi mới ghi nhận
  onStep('Đang đối chiếu…')
  await q(sb.rpc('backup_record', { p_project: project.id, p_counts: countsOf(raw, Object.keys(server)), p_files: paths.length - missing.length, p_missing: missing.length }))
  for (const n of (await names(oldDir)).filter((x) => /^\d{4}-\d\d-\d\d\.json$/.test(x)).sort().slice(0, -KEEP_OLD)) await oldDir.removeEntry(n)
  return { files: paths.length - missing.length, newFiles: todo.length - missing.length, missing: missing.length, full, folder }
}

/** Lần sao lưu gần nhất của từng dự án. fullOnly: chỉ tính bản đủ (thanh nhắc). */
export async function lastBackups(fullOnly = false): Promise<Record<string, any>> {
  let x = sb.from('backup_log').select('*').order('created_at', { ascending: false }).limit(500)
  if (fullOnly) x = x.eq('is_full', true)
  const out: Record<string, any> = {}
  for (const r of await q<any[]>(x)) out[r.project_id] ??= r
  return out
}
