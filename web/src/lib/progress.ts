import { useMemo, useState } from 'react'
import { useApp, useLookups } from '../context'
import { fetchAll, sb } from './supabase'
import { useLoad } from './load'
import { isM2 } from './tree'
import { lineSupply, supplyPct } from './po'

// Màu tiến độ: xanh = 100%, vàng = 1 đến 99%, đỏ = 0%, xám = chưa có số liệu.
// Ba màu này chỉ dùng cho trạng thái tiến độ.
export const PCOLOR = { done: '#52c41a', doing: '#faad14', none: '#ff4d4f', na: '#bfbfbf' }
export function pctColor(p: number | null | undefined) {
  if (p === null || p === undefined || isNaN(p)) return PCOLOR.na
  if (p >= 100) return PCOLOR.done
  if (p > 0) return PCOLOR.doing
  return PCOLOR.none
}

export type ZoneProg = {
  build: number | null          // % thi công của cả nhánh (gồm mọi vị trí con)
  supply: number | null         // % cấp hàng của cả nhánh (VT chính m², đã cấp ÷ KL PO)
  lastDate: string | null
  direct: number                // số hạng mục gắn trực tiếp ở vị trí này
  wi: Record<string, { build: number | null; qty: number | null; date: string | null; by: string | null; supply: number | null }>
}

// % thi công của một nhóm hạng mục: hạng mục chưa cập nhật tính 0%.
// Chỉ cộng hạng mục đơn vị m² (ngạch cửa tính md… không trộn vào); nhóm không có m² thì cộng tất cả.
// Trọng số theo KL thiết kế; không hạng mục nào có KL thiết kế thì lấy trung bình cộng.
export function zoneBuildPct(wis: any[], latest: Record<string, any>): number | null {
  if (!wis.length) return null
  const m2 = wis.filter((x) => isM2(x.unit))
  const use = m2.length ? m2 : wis
  const w = use.reduce((s, x) => s + Number(x.design_qty || 0), 0)
  if (w > 0) return use.reduce((s, x) => s + Number(x.design_qty || 0) * Math.min(100, Number(latest[x.id]?.pct ?? 0)), 0) / w
  return use.reduce((s, x) => s + Math.min(100, Number(latest[x.id]?.pct ?? 0)), 0) / use.length
}

// Nạp số liệu tiến độ của dự án đang chọn (Tổng quan và báo cáo dùng chung). Số của mỗi vị trí cộng dồn cả nhánh con:
// Nhà WC → Căn → Tầng → Tháp. Trả kèm lines = các dòng PO đã gửi để màn hình khỏi nạp lại (v3.6).
export function useProgress() {
  const { projectId } = useApp()
  const { zones, workItems, items, units, tree, projectReady } = useLookups()
  const [raw, setRaw] = useState<{ latest: any[]; lines: any[] } | null>(null)
  const load = useLoad(projectId && (async () => {
    const [latest, lines] = await Promise.all([
      fetchAll(() => sb.from('work_item_progress').select('*').eq('project_id', projectId).order('work_item_id')),
      fetchAll(() => sb.from('po_line_progress').select('id, po_id, zone_id, work_item_id, item_id, qty, supplied, need_date').eq('project_id', projectId).neq('po_status', 'draft').order('id')),
    ])
    return { latest, lines }
  }), [projectId], setRaw)
  const data = useMemo(() => {
    if (!raw || !projectReady || !units.length) return null
    const { latest, lines: pl } = raw
    const m2 = units.find((u) => u.code === 'm2')?.id
    const itemMap = new Map(items.map((i) => [i.id, i]))
    const L: Record<string, any> = {}; latest.forEach((x: any) => { L[x.work_item_id] = x })
    // Cấp hàng theo hạng mục (chỉ VT chính m²)
    type Sup = { qty: number; supplied: number; ok: number; remain: number }
    const zero = (): Sup => ({ qty: 0, supplied: 0, ok: 0, remain: 0 })
    const sup = new Map<string, Sup>()
    pl.forEach((l: any) => {
      const it = itemMap.get(l.item_id); if (!(it?.category === 'CHINH' && it?.unit_id === m2)) return
      const a = sup.get(l.work_item_id) || zero(), x = lineSupply(l); a.qty += Number(l.qty); a.supplied += Number(l.supplied); a.ok += x.ok; a.remain += x.remain; sup.set(l.work_item_id, a)
    })
    const pctOf = (a?: Sup) => (a ? supplyPct(a) : null)
    const wiRec: ZoneProg['wi'] = {}
    workItems.forEach((w) => { const x = L[w.id]; wiRec[w.id] = { build: x ? Number(x.pct) : null, qty: x?.qty_done ?? null, date: x?.date ?? null, by: x?.created_by ?? null, supply: pctOf(sup.get(w.id)) } })
    const out: Record<string, ZoneProg> = {}
    zones.forEach((z) => {
      const wis = tree.subtreeWis(z.id).filter((w) => w.active)
      const wi: ZoneProg['wi'] = {}; wis.forEach((w) => { wi[w.id] = wiRec[w.id] })
      const tot = wis.reduce((a, w) => { const x = sup.get(w.id); if (x) { a.qty += x.qty; a.supplied += x.supplied; a.ok += x.ok; a.remain += x.remain } return a }, zero())
      const dates = wis.map((w) => L[w.id]?.date).filter(Boolean).sort()
      out[z.id] = { build: wis.some((w) => L[w.id]) ? zoneBuildPct(wis, L) : (wis.length ? 0 : null), supply: pctOf(tot), lastDate: dates.pop() || null,
        direct: tree.wiOf(z.id).filter((w) => w.active).length, wi }
    })
    return out
  }, [raw, projectReady, zones, workItems, items, units, tree])
  return { data, lines: raw?.lines ?? null, load }
}

// % thi công cả dự án: cùng cách tính với vị trí (trọng số KL thiết kế, ưu tiên hạng mục m²)
export function projectBuildPct(workItems: any[], data: Record<string, ZoneProg> | null): number | null {
  if (!data) return null
  const wis = workItems.filter((w) => w.active)
  const latest: Record<string, any> = {}
  Object.values(data).forEach((z) => Object.entries(z.wi).forEach(([id, v]) => { latest[id] = { pct: v.build } }))
  return zoneBuildPct(wis, latest)
}
