// Xóa dữ liệu dự án (v3.3): DB xóa số liệu trọn gói trước (project_purge), sau đó dọn ảnh trên Storage.
import { q, rpc, sb } from './supabase'

const files = () => sb.storage.from('files')
/** Mọi file trong một thư mục trên Storage (mỗi lần trả tối đa 1.000) */
async function listFiles(folder: string): Promise<string[]> {
  const out: string[] = []
  for (let offset = 0; ; offset += 1000) {
    const rows = await q<any[]>(files().list(folder, { limit: 1000, offset, sortBy: { column: 'name', order: 'asc' } }))
    out.push(...rows.filter((r) => r.id).map((r) => `${folder}/${r.name}`))
    if (rows.length < 1000) return out
  }
}
/** Xóa ảnh trong thư mục dự án, trừ ảnh nơi khác còn dùng. Bấm lại được nếu đứt mạng giữa chừng. */
export async function cleanFiles(projectId: string, onStep: (s: string) => void): Promise<number> {
  onStep('Đang dọn ảnh…')
  const keep = new Set(await rpc<string[]>('files_in_use', { p_project: projectId }))
  const todo = (await listFiles(projectId)).filter((p) => !keep.has(p))
  for (let i = 0; i < todo.length; i += 100) {
    const part = todo.slice(i, i + 100), done = await q<any[]>(files().remove(part))
    if (done.length < part.length) throw new Error(`Còn ${todo.length - i - done.length} ảnh chưa xóa được, hãy bấm dọn lại`)
    onStep(`Đang dọn ảnh ${i + part.length}/${todo.length}…`)
  }
  return todo.length
}
/** Thư mục ảnh của dự án đã xóa mà chưa dọn hết */
export async function orphanFolders(projectIds: string[]): Promise<string[]> {
  const rows = await q<any[]>(files().list('', { limit: 1000 }))
  const left = rows.filter((r) => !r.id && /^[0-9a-f-]{36}$/.test(r.name) && !projectIds.includes(r.name)).map((r) => r.name as string)
  const out: string[] = []
  for (const f of left) { const keep = new Set(await rpc<string[]>('files_in_use', { p_project: f })); if ((await listFiles(f)).some((p) => !keep.has(p))) out.push(f) }
  return out
}
/** Số thay đổi của dự án sau thời điểm lưu về PC */
export async function changesSince(projectId: string, at: string): Promise<number> {
  const { count, error } = await sb.from('audit_log').select('id', { count: 'exact', head: true }).eq('project_id', projectId).gt('at', at).neq('table_name', 'backup_log')
  if (error) throw new Error(error.message)
  return count ?? 0
}
