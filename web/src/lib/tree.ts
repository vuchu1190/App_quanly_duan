import { norm } from './importer'

// Cây vị trí nhiều cấp (migration 007): Tháp → Tầng → Khu / Căn → Phòng …
// Mỗi nhánh sâu bao nhiêu tùy ý; hạng mục gắn ở vị trí bất kỳ.
export type ZoneTree = {
  roots: any[]
  children: (zoneId: string | null) => any[]          // vị trí con trực tiếp
  wiOf: (zoneId: string) => any[]                       // hạng mục gắn trực tiếp
  chain: (zoneId: string) => any[]                      // từ gốc tới chính nó
  depth: (zoneId: string) => number                     // 0 = cấp 1
  path: (zoneId: string, sep?: string) => string        // Tháp 1 › Tầng 05 › Căn 05-01
  codePath: (zoneId: string) => string                  // T1.T05.CH01
  subtree: (zoneId: string) => Set<string>              // chính nó + mọi vị trí con cháu
  subtreeWis: (zoneId: string) => any[]                 // mọi hạng mục trong nhánh
  wiPath: (wiId: string) => string                      // đường dẫn của hạng mục (không gồm tên hạng mục)
  find: (text: string) => any                           // theo mã đầy đủ T1.T05.CH01, hoặc mã đơn nếu chỉ có một
  byPath: (text: string) => any                         // đúng mã đầy đủ (không đoán)
  maxDepth: number                                      // số cấp sâu nhất đang có
}

export function buildZoneTree(zones: any[], workItems: any[]): ZoneTree {
  const byId = new Map(zones.map((z) => [z.id, z]))
  const kids = new Map<string | null, any[]>()
  zones.forEach((z) => { const p = z.parent_id && byId.has(z.parent_id) ? z.parent_id : null; kids.set(p, [...(kids.get(p) || []), z]) })
  const wis = new Map<string, any[]>()
  workItems.forEach((w) => wis.set(w.zone_id, [...(wis.get(w.zone_id) || []), w]))
  const chainCache = new Map<string, any[]>()
  const chain = (id: string): any[] => {
    if (chainCache.has(id)) return chainCache.get(id)!
    const out: any[] = []; let cur = byId.get(id); const seen = new Set<string>()
    while (cur && !seen.has(cur.id)) { seen.add(cur.id); out.unshift(cur); cur = cur.parent_id ? byId.get(cur.parent_id) : undefined }
    chainCache.set(id, out); return out
  }
  const subCache = new Map<string, Set<string>>()
  const subtree = (id: string): Set<string> => {
    if (subCache.has(id)) return subCache.get(id)!
    const s = new Set<string>([id]); (kids.get(id) || []).forEach((c) => subtree(c.id).forEach((x) => s.add(x)))
    subCache.set(id, s); return s
  }
  const codeMap = new Map<string, any>(), codeCount = new Map<string, number>()
  zones.forEach((z) => {
    codeMap.set(norm(chain(z.id).map((x) => x.code).join('.')), z)
    codeCount.set(norm(z.code), (codeCount.get(norm(z.code)) || 0) + 1)
  })
  const wiById = new Map(workItems.map((w) => [w.id, w]))
  const path = (id: string, sep = ' › ') => chain(id).map((x) => x.name).join(sep)
  return {
    roots: kids.get(null) || [],
    children: (id) => kids.get(id) || [],
    wiOf: (id) => wis.get(id) || [],
    chain, subtree, path,
    depth: (id) => Math.max(0, chain(id).length - 1),
    codePath: (id) => chain(id).map((x) => x.code).join('.'),
    subtreeWis: (id) => [...subtree(id)].flatMap((z) => wis.get(z) || []),
    wiPath: (wid) => { const w = wiById.get(wid); return w ? path(w.zone_id) : '' },
    find: (text) => {
      const k = norm(text); if (!k) return undefined
      if (codeMap.has(k)) return codeMap.get(k)
      return codeCount.get(k) === 1 ? zones.find((z) => norm(z.code) === k) : undefined
    },
    byPath: (text) => codeMap.get(norm(text)),
    maxDepth: zones.reduce((m, z) => Math.max(m, chain(z.id).length), 0),
  }
}

// Tên cấp thứ i (0 = cấp 1) theo cài đặt dự án
export const levelName = (project: any, i: number) => project?.level_names?.[i] || (i === 0 ? 'Phân khu' : `Cấp ${i + 1}`)

// Đơn vị m² (gõ "m2" hay "m²" đều được)
export const isM2 = (u: any) => norm(u) === 'm2'

// So sánh để sắp xếp: số theo giá trị, chữ theo tiếng Việt (T2 trước T10), ô trống xuống cuối
const coll = new Intl.Collator('vi', { numeric: true, sensitivity: 'base' })
export function cmp(a: any, b: any): number {
  const ea = a === null || a === undefined || a === '', eb = b === null || b === undefined || b === ''
  if (ea || eb) return ea === eb ? 0 : ea ? 1 : -1
  if (typeof a === 'number' && typeof b === 'number') return a - b
  return coll.compare(String(a), String(b))
}

// Gộp dòng chi tiết theo cấp xem. Mỗi dòng cần zone_id, wi (hạng mục), item (vật tư).
// level: 0..D-1 = cấp vị trí, D = hạng mục, D+1 = chi tiết vật tư (D = số cấp sâu nhất).
// include: dòng nào được cộng khi gộp từ cấp hạng mục trở lên (ví dụ chỉ VT chính m²).
// merge: cộng thêm trường riêng (ngày cần hàng sớm nhất…).
export function rollup(rows: any[], tree: ZoneTree, level: number, sumKeys: string[], include: (r: any) => boolean = () => true, merge?: (acc: any, r: any) => void) {
  const D = Math.max(1, tree.maxDepth)
  const g = new Map<string, any>()
  for (const r of rows) {
    if (level <= D && !include(r)) continue
    const ch = tree.chain(r.zone_id)
    const n = Math.min(level + 1, D)
    const parts = ch.slice(0, n).map((z) => z.id)
    if (level >= D) parts.push('w:' + (r.wi?.id ?? ''))
    if (level > D) parts.push('i:' + (r.item?.id ?? ''))
    const k = parts.join('|')
    let a = g.get(k)
    if (!a) {
      a = { key: k, lv: Array.from({ length: n }, (_, i) => ch[i]?.name ?? '—'), zone_id: ch[n - 1]?.id ?? r.zone_id, wi: level >= D ? r.wi : null, item: level > D ? r.item : null }
      sumKeys.forEach((s) => { a[s] = 0 })
      g.set(k, a)
    }
    sumKeys.forEach((s) => { a[s] += Number(r[s]) || 0 })
    merge?.(a, r)
  }
  return [...g.values()]
}
