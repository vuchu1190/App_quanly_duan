import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import dayjs from 'dayjs'
import type { Dayjs } from 'dayjs'
import type { Session } from '@supabase/supabase-js'
import { sb, q, fetchAll } from './lib/supabase'
import { buildZoneTree } from './lib/tree'
import type { ZoneTree } from './lib/tree'
import type { Act } from './lib/constants'

type Ctx = {
  session: Session | null
  profile: any
  isAdmin: boolean
  myProjects: string[]     // dự án được làm việc
  perms: Record<string, Partial<Record<Act, boolean>>>   // dấu tích theo phân hệ
  projects: any[]          // dự án được phân quyền (Quản trị: tất cả)
  allProjects: any[]
  projectId: string | null
  project: any
  setProjectId: (id: string) => void
  perm: (module: string, act: Act) => boolean   // có dấu tích (Quản trị: luôn có). DB kiểm lại lần nữa.
  reload: () => Promise<void>
  loading: boolean
  years: number[]          // năm tài chính đã tạo (v3.0)
  year: number             // năm đang chọn: danh sách, báo cáo, phiếu mới chỉ trong năm này
  setYear: (y: number) => void
  recovery: boolean                       // vừa bấm link "Quên mật khẩu" trong email → phải đặt mật khẩu mới
  endRecovery: () => void
}
const AppCtx = createContext<Ctx>(null as any)
export const useApp = () => useContext(AppCtx)

// Đọc ngay khi tải trang, trước khi Supabase xử lý và xóa phần #... trên địa chỉ
const openedFromRecoveryLink = /type=recovery/.test(window.location.hash)

export function AppProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<any>(null)
  const [myProjects, setMyProjects] = useState<string[]>([])
  const [perms, setPerms] = useState<Record<string, any>>({})
  const [allProjects, setAllProjects] = useState<any[]>([])
  const [projectId, setPid] = useState<string | null>(localStorage.getItem('projectId'))
  const [loading, setLoading] = useState(true)
  const [years, setYears] = useState<number[]>([])
  const [yearSel, setYearSel] = useState<number>(Number(localStorage.getItem('fiscalYear')) || dayjs().year())
  const [recovery, setRecovery] = useState(openedFromRecoveryLink)

  useEffect(() => {
    sb.auth.getSession().then(({ data }) => { setSession(data.session); if (!data.session) setLoading(false) })
    const { data } = sb.auth.onAuthStateChange((e, s) => { setSession(s); if (e === 'PASSWORD_RECOVERY') setRecovery(true) })
    return () => data.subscription.unsubscribe()
  }, [])

  const reload = useCallback(async () => {
    if (!session) return
    const uid = session.user.id
    const [p, up, pm, pr, fy] = await Promise.all([
      q(sb.from('profiles').select('*').eq('id', uid).maybeSingle()),
      q(sb.from('user_projects').select('project_id').eq('user_id', uid)),
      q(sb.from('user_perms').select('*').eq('user_id', uid)),
      q(sb.from('projects').select('*').order('code')),
      q(sb.from('fiscal_years').select('year').order('year')).catch(() => []),
    ])
    setYears(fy.map((x: any) => x.year))
    setProfile(p); setMyProjects(up.map((x: any) => x.project_id)); setAllProjects(pr)
    setPerms(Object.fromEntries(pm.map((x: any) => [x.module, { view: x.can_view, edit: x.can_edit, delete: x.can_delete }])))
    setLoading(false)
  }, [session])

  useEffect(() => { reload().catch(() => setLoading(false)) }, [reload])

  const isAdmin = !!profile?.is_admin && profile?.active
  const projects = isAdmin ? allProjects.filter((p) => p.active) : allProjects.filter((p) => myProjects.includes(p.id))
  const pid = projects.some((p) => p.id === projectId) ? projectId : projects[0]?.id ?? null
  const project = projects.find((p) => p.id === pid) || null
  const perm = (module: string, act: Act) => isAdmin || !!perms[module]?.[act]
  const setProjectId = (id: string) => { localStorage.setItem('projectId', id); setPid(id) }
  // Năm đang chọn phải là năm đã tạo; chưa chọn thì lấy năm hiện tại (hoặc năm cuối)
  const year = years.includes(yearSel) ? yearSel : years.includes(dayjs().year()) ? dayjs().year() : years[years.length - 1] ?? dayjs().year()
  const setYear = (y: number) => { localStorage.setItem('fiscalYear', String(y)); setYearSel(y) }

  return (
    <AppCtx.Provider value={{ session, profile, isAdmin, myProjects, perms, projects, allProjects, projectId: pid, project, setProjectId, perm, reload, years, year, setYear, loading, recovery, endRecovery: () => setRecovery(false) }}>
      {children}
    </AppCtx.Provider>
  )
}

// ---------- Năm tài chính (v3.0) ----------
/** Ngày mặc định cho phiếu mới: hôm nay nếu thuộc năm đang chọn, không thì 01/01 của năm đó */
export const yearDefaultDate = (y: number) => (dayjs().year() === y ? dayjs() : dayjs(`${y}-01-01`))
/** Ô chọn ngày chỉ cho chọn trong năm y */
export const outsideYear = (y: number) => (d: Dayjs) => !!d && d.year() !== y
/**
 * Khoảng ngày lọc của danh sách / báo cáo, theo năm đang chọn.
 * Năm hiện tại: dùng khoảng mặc định của màn hình (cắt trong năm); năm khác: cả năm. Đổi năm thì đặt lại.
 * Trả về [khoảng, đặt khoảng, hàm chặn ngày ngoài năm cho RangePicker].
 */
export function useYearRange(def: () => [Dayjs, Dayjs] | null) {
  const { year } = useApp()
  const make = (): [Dayjs, Dayjs] => {
    const s = dayjs(`${year}-01-01`), e = dayjs(`${year}-12-31`)
    const d = dayjs().year() === year ? def() : null
    if (!d) return [s, e]
    return [d[0].isBefore(s) ? s : d[0], d[1].isAfter(e) ? e : d[1]]
  }
  const [range, setRange] = useState<any>(make)
  const [forYear, setForYear] = useState(year)
  if (forYear !== year) { setForYear(year); setRange(make()) }
  return [range, setRange, outsideYear(year)] as const
}

// ---------- Danh mục tra cứu (nạp một lần, có nút tải lại) ----------
export type LookupList = 'units' | 'crews' | 'reasons' | 'expenseCats' | 'warehouses' | 'items' | 'zones' | 'workItems'
type Lookups = {
  units: any[]; crews: any[]; reasons: any[]; expenseCats: any[]; warehouses: any[]; items: any[]
  zones: any[]; workItems: any[]; profiles: any[]
  unitName: (id: string) => string; itemById: (id: string) => any; userName: (id: string) => string
  itemLabel: (id: string) => string        // 'MÃ – Tên (ĐVT)' dùng trong thông báo
  zoneById: (id: string) => any; wiById: (id: string) => any
  tree: ZoneTree                          // cây vị trí nhiều cấp của dự án đang chọn
  reload: () => Promise<void>; ready: boolean
  put: (data: LookupList, row: any) => void      // đưa một dòng vừa ghi vào danh sách đang có, khỏi nạp lại hàng nghìn hạng mục (v3.5.1)
}
const LookCtx = createContext<Lookups>(null as any)
export const useLookups = () => useContext(LookCtx)

export function LookupProvider({ children }: { children: ReactNode }) {
  const { projectId, session } = useApp()
  const [s, setS] = useState<any>({ units: [], crews: [], reasons: [], expenseCats: [], warehouses: [], items: [], zones: [], workItems: [], profiles: [], ready: false })

  const reload = useCallback(async () => {
    if (!session) return
    const [units, crews, reasons, expenseCats, warehouses, items, profiles] = await Promise.all([
      q(sb.from('units').select('*').order('code')),
      q(sb.from('crews').select('*').order('code')),
      q(sb.from('cancel_reasons').select('*').order('code')),
      q(sb.from('expense_categories').select('*').order('code')),
      q(sb.from('warehouses').select('*').order('code')),
      fetchAll(() => sb.from('items').select('*').order('code').order('id')),
      q(sb.from('profiles').select('id, full_name, email, active, is_admin')),
    ])
    let zones: any[] = [], workItems: any[] = []
    if (projectId) {
      // Chung cư có thể vài nghìn hạng mục: lấy theo trang, lọc theo dự án qua bảng zones
      zones = await fetchAll(() => sb.from('zones').select('*').eq('project_id', projectId).order('sort').order('code').order('id'))
      if (zones.length) workItems = (await fetchAll(() => sb.from('work_items').select('*, zones!inner(project_id)').eq('zones.project_id', projectId).order('sort').order('code').order('id')))
        .map((w: any) => { delete w.zones; return w })
    }
    setS({ units, crews, reasons, expenseCats, warehouses, items, zones, workItems, profiles, ready: true })
  }, [projectId, session])

  useEffect(() => { reload() }, [reload])

  // Cùng thứ tự với lúc nạp: sort (vị trí, hạng mục) rồi mã
  const put = useCallback((data: LookupList, row: any) => setS((o: any) => ({
    ...o, [data]: [...o[data].filter((r: any) => r.id !== row.id), row]
      .sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0) || String(a.code).localeCompare(String(b.code))),
  })), [])

  const byId = (arr: any[]) => { const m = new Map(arr.map((x) => [x.id, x])); return (id: string) => m.get(id) }
  const unitMap = byId(s.units), itemMap = byId(s.items), userMap = byId(s.profiles), zoneMap = byId(s.zones), wiMap = byId(s.workItems)
  const tree = useMemo(() => buildZoneTree(s.zones, s.workItems), [s.zones, s.workItems])
  const value: Lookups = {
    ...s, reload, put, tree,
    unitName: (id) => unitMap(id)?.name ?? '',
    itemById: itemMap,
    itemLabel: (id) => { const i = itemMap(id); return i ? `${i.code} – ${i.name} (${unitMap(i.unit_id)?.name ?? ''})` : '' },
    userName: (id) => { const u = userMap(id); return u ? u.full_name || u.email : '' },
    zoneById: zoneMap, wiById: wiMap,
  }
  return <LookCtx.Provider value={value}>{children}</LookCtx.Provider>
}
