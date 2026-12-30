import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { App as AntApp } from 'antd'
import dayjs from 'dayjs'
import type { Dayjs } from 'dayjs'
import type { Session } from '@supabase/supabase-js'
import { sb, q, fetchAll, fetchBig } from './lib/supabase'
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
  loadErr?: string         // mở app mà không tải được (mất mạng): Shell hiện nút Thử lại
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
  const [loadErr, setLoadErr] = useState<string>()
  const [years, setYears] = useState<number[]>([])
  const [yearSel, setYearSel] = useState<number>(Number(localStorage.getItem('fiscalYear')) || dayjs().year())
  const [recovery, setRecovery] = useState(openedFromRecoveryLink)

  useEffect(() => {
    sb.auth.getSession().then(({ data }) => { setSession(data.session); if (!data.session) setLoading(false) })
    const { data } = sb.auth.onAuthStateChange((e, s) => { setSession(s); if (e === 'PASSWORD_RECOVERY') setRecovery(true) })
    return () => data.subscription.unsubscribe()
  }, [])

  // Theo người đăng nhập, không theo phiên: Supabase làm mới phiên mỗi lần quay lại tab, không phải nạp lại (v3.6)
  const uid = session?.user.id
  const reload = useCallback(async () => {
    if (!uid) return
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
    setLoadErr(undefined); setLoading(false)
  }, [uid])

  useEffect(() => { if (uid) setLoading(true); reload().catch((e) => { setLoadErr(e.message); setLoading(false) }) }, [reload])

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
    <AppCtx.Provider value={{ session, profile, isAdmin, myProjects, perms, projects, allProjects, projectId: pid, project, setProjectId, perm, reload, years, year, setYear, loading, loadErr, recovery, endRecovery: () => setRecovery(false) }}>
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
  catErr?: string         // danh mục chung tải lỗi: Shell hiện nút Thử lại
  projectReady: boolean; projectErr?: string      // vị trí, hạng mục của dự án đang chọn đã tải xong / lỗi
  put: (data: LookupList, row: any) => void      // đưa một dòng vừa ghi vào danh sách đang có, khỏi nạp lại hàng nghìn hạng mục (v3.5.1)
}
const LookCtx = createContext<Lookups>(null as any)
export const useLookups = () => useContext(LookCtx)

const NONE: any[] = []
const STALE = 10 * 60_000      // quay lại tab sau 10 phút thì nạp lại ngầm, thấy danh mục người khác vừa thêm

export function LookupProvider({ children }: { children: ReactNode }) {
  const { projectId, session, reload: reloadApp } = useApp()
  const uid = session?.user.id
  // Danh mục chung (nạp một lần) tách khỏi vị trí – hạng mục (nạp theo dự án): mở app không nạp 2 lần (v3.6)
  const [cat, setCat] = useState<any>({ units: NONE, crews: NONE, reasons: NONE, expenseCats: NONE, warehouses: NONE, items: NONE, profiles: NONE, ready: false })
  const [proj, setProj] = useState<{ pid: string | null; zones: any[]; workItems: any[]; err?: string }>({ pid: null, zones: NONE, workItems: NONE })
  const [catErr, setCatErr] = useState<string>()
  const seq = useRef(0), at = useRef(Date.now())
  const pidNow = useRef(projectId); pidNow.current = projectId      // reload() giữ từ trước lúc đổi dự án vẫn nạp đúng dự án đang chọn

  const loadCat = useCallback(async () => {
    if (!uid) return
    const [units, crews, reasons, expenseCats, warehouses, items, profiles] = await Promise.all([
      q(sb.from('units').select('*').order('code')),
      q(sb.from('crews').select('*').order('code')),
      q(sb.from('cancel_reasons').select('*').order('code')),
      q(sb.from('expense_categories').select('*').order('code')),
      q(sb.from('warehouses').select('*').order('code')),
      fetchAll(() => sb.from('items').select('*').order('code').order('id')),
      q(sb.from('profiles').select('id, full_name, email, active, is_admin')),
    ])
    setCat({ units, crews, reasons, expenseCats, warehouses, items, profiles, ready: true }); setCatErr(undefined)
  }, [uid])

  // Đổi dự án khi đang tải: chỉ nhận kết quả của lần gọi sau cùng, không để hạng mục CT-04 hiện ở HH01 (v3.6)
  const loadProj = useCallback(async () => {
    const my = ++seq.current, pid = pidNow.current
    if (!uid || !pid) return
    try {
      // Chung cư có thể vài nghìn hạng mục: lọc theo dự án qua bảng zones, tải các trang cùng lúc
      const [zones, wis] = await Promise.all([
        fetchAll(() => sb.from('zones').select('*').eq('project_id', pid).order('sort').order('code').order('id')),
        fetchBig((o) => sb.from('work_items').select('*, zones!inner(project_id)', o).eq('zones.project_id', pid).order('sort').order('code').order('id')),
      ])
      if (my === seq.current) setProj({ pid, zones, workItems: wis.map(({ zones: _z, ...w }: any) => w) })
    } catch (e: any) {
      if (my === seq.current) setProj((o) => (o.pid === pid ? o : { pid: null, zones: NONE, workItems: NONE, err: e.message }))
      throw e
    }
  }, [uid])

  const reload = useCallback(async () => { at.current = Date.now(); await Promise.all([loadCat(), loadProj()]) }, [loadCat, loadProj])

  const { message } = AntApp.useApp()
  useEffect(() => { loadCat().catch((e) => setCatErr(e.message)) }, [loadCat])
  useEffect(() => { loadProj().catch((e) => message.error(e.message)) }, [loadProj, projectId])
  useEffect(() => {
    const back = () => { if (document.visibilityState === 'visible' && Date.now() - at.current > STALE) { reload().catch(() => {}); reloadApp().catch(() => {}) } }
    document.addEventListener('visibilitychange', back)
    return () => document.removeEventListener('visibilitychange', back)
  }, [reload, reloadApp])

  // Cùng thứ tự với lúc nạp: sort (vị trí, hạng mục) rồi mã
  const put = useCallback((data: LookupList, row: any) => {
    const add = (o: any) => ({ ...o, [data]: [...o[data].filter((r: any) => r.id !== row.id), row].sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0) || String(a.code).localeCompare(String(b.code))) })
    if (data === 'zones' || data === 'workItems') setProj(add); else setCat(add)
  }, [])

  const projectReady = !!projectId && proj.pid === projectId
  const zones = projectReady ? proj.zones : NONE, workItems = projectReady ? proj.workItems : NONE
  const tree = useMemo(() => buildZoneTree(zones, workItems), [zones, workItems])
  const value: Lookups = useMemo(() => {
    const byId = (arr: any[]) => { const m = new Map(arr.map((x) => [x.id, x])); return (id: string) => m.get(id) }
    const unit = byId(cat.units), item = byId(cat.items), user = byId(cat.profiles)
    return {
      ...cat, ready: cat.ready && (projectReady || !projectId), catErr: cat.ready ? undefined : catErr, zones, workItems, projectReady, projectErr: projectReady ? undefined : proj.err, reload, put, tree,
      unitName: (id) => unit(id)?.name ?? '',
      itemById: item,
      itemLabel: (id) => { const i = item(id); return i ? `${i.code} – ${i.name} (${unit(i.unit_id)?.name ?? ''})` : '' },
      userName: (id) => { const u = user(id); return u ? u.full_name || u.email : '' },
      zoneById: byId(zones), wiById: byId(workItems),
    }
  }, [cat, zones, workItems, tree, projectReady, projectId, proj.err, catErr, reload, put])
  return <LookCtx.Provider value={value}>{children}</LookCtx.Provider>
}
