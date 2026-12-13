import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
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
  const [recovery, setRecovery] = useState(openedFromRecoveryLink)

  useEffect(() => {
    sb.auth.getSession().then(({ data }) => { setSession(data.session); if (!data.session) setLoading(false) })
    const { data } = sb.auth.onAuthStateChange((e, s) => { setSession(s); if (e === 'PASSWORD_RECOVERY') setRecovery(true) })
    return () => data.subscription.unsubscribe()
  }, [])

  const reload = useCallback(async () => {
    if (!session) return
    const uid = session.user.id
    const [p, up, pm, pr] = await Promise.all([
      q(sb.from('profiles').select('*').eq('id', uid).maybeSingle()),
      q(sb.from('user_projects').select('project_id').eq('user_id', uid)),
      q(sb.from('user_perms').select('*').eq('user_id', uid)),
      q(sb.from('projects').select('*').order('code')),
    ])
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

  return (
    <AppCtx.Provider value={{ session, profile, isAdmin, myProjects, perms, projects, allProjects, projectId: pid, project, setProjectId, perm, reload, loading, recovery, endRecovery: () => setRecovery(false) }}>
      {children}
    </AppCtx.Provider>
  )
}

// ---------- Danh mục tra cứu (nạp một lần, có nút tải lại) ----------
type Lookups = {
  units: any[]; crews: any[]; reasons: any[]; expenseCats: any[]; warehouses: any[]; items: any[]
  zones: any[]; workItems: any[]; profiles: any[]
  unitName: (id: string) => string; itemById: (id: string) => any; userName: (id: string) => string
  itemLabel: (id: string) => string        // 'MÃ – Tên (ĐVT)' dùng trong thông báo
  zoneById: (id: string) => any; wiById: (id: string) => any
  tree: ZoneTree                          // cây vị trí nhiều cấp của dự án đang chọn
  reload: () => Promise<void>; ready: boolean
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
      q(sb.from('items').select('*').order('code').limit(10000)),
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

  const byId = (arr: any[]) => { const m = new Map(arr.map((x) => [x.id, x])); return (id: string) => m.get(id) }
  const unitMap = byId(s.units), itemMap = byId(s.items), userMap = byId(s.profiles), zoneMap = byId(s.zones), wiMap = byId(s.workItems)
  const tree = useMemo(() => buildZoneTree(s.zones, s.workItems), [s.zones, s.workItems])
  const value: Lookups = {
    ...s, reload, tree,
    unitName: (id) => unitMap(id)?.name ?? '',
    itemById: itemMap,
    itemLabel: (id) => { const i = itemMap(id); return i ? `${i.code} – ${i.name} (${unitMap(i.unit_id)?.name ?? ''})` : '' },
    userName: (id) => { const u = userMap(id); return u ? u.full_name || u.email : '' },
    zoneById: zoneMap, wiById: wiMap,
  }
  return <LookCtx.Provider value={value}>{children}</LookCtx.Provider>
}
