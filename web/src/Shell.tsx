import { Suspense, lazy, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { Alert, App as AntApp, Button, Card, Drawer, Dropdown, Form, Grid, Input, Layout, Menu, Modal, Select, Space, Spin, Typography } from 'antd'
import {
  DashboardOutlined, AppstoreOutlined, ShoppingCartOutlined, InboxOutlined, ToolOutlined, AreaChartOutlined,
  WalletOutlined, BarChartOutlined, SettingOutlined, MenuOutlined, LogoutOutlined, ImportOutlined, ExportOutlined, KeyOutlined, DownOutlined,
} from '@ant-design/icons'
import { configured, rpc, sb, viError } from './lib/supabase'
import { LEAVE, passLeave, pendingEdit } from './lib/leave'
import { useApp, useLookups } from './context'
import { NoPerm, NoProject } from './components'
import { ErrorBoundary } from './boundary'
import { BackupProvider } from './backupctx'

// Mỗi màn hình tải riêng nên mở app nhẹ; mở xong thì tải sẵn phần còn lại lúc rảnh, bấm menu vẫn nhanh (v3.6)
const loaders: (() => Promise<any>)[] = []
const page = (load: () => Promise<{ default: any }>) => { loaders.push(load); return lazy(load) }
const Dashboard = page(() => import('./pages/Dashboard'))
const Items = page(() => import('./pages/catalog/Items'))
const ProjectTree = page(() => import('./pages/catalog/ProjectTree'))
const SmallCatalogs = page(() => import('./pages/catalog/SmallCatalogs'))
const PoList = page(() => import('./pages/po/PoList'))
const PoForm = page(() => import('./pages/po/PoForm'))
const StockList = page(() => import('./pages/stock/StockList'))
const StockForm = page(() => import('./pages/stock/StockForm'))
const AssetRegister = page(() => import('./pages/assets/AssetRegister'))
const AssetCardForm = page(() => import('./pages/assets/AssetCardForm'))
const AssetVoucherList = page(() => import('./pages/assets/AssetVoucherList'))
const AssetVoucherForm = page(() => import('./pages/assets/AssetVoucherForm'))
const CashList = page(() => import('./pages/cash/CashList'))
const CashForm = page(() => import('./pages/cash/CashForm'))
const StockReport = page(() => import('./pages/reports/StockReport'))
const IssueReport = page(() => import('./pages/reports/IssueReport'))
const ReturnCancelReport = page(() => import('./pages/reports/ReturnCancelReport'))
const SupplyReport = page(() => import('./pages/reports/SupplyReport'))
const CashReport = page(() => import('./pages/reports/CashReport'))
const Users = page(() => import('./pages/system/Users'))
const FiscalYears = page(() => import('./pages/system/FiscalYears'))
const OpeningBalances = page(() => import('./pages/system/OpeningBalances'))
const Numbering = page(() => import('./pages/system/Numbering'))
const Locks = page(() => import('./pages/system/Locks'))
const AuditLog = page(() => import('./pages/system/AuditLog'))
const Data = page(() => import('./pages/system/Data'))
const PrintPage = page(() => import('./pages/print/PrintPage'))
const ProgressUpdate = page(() => import('./pages/progress/ProgressUpdate'))
const ProgressReport = page(() => import('./pages/reports/ProgressReport'))
const Waiting = <div style={{ padding: 48, textAlign: 'center' }}><Spin /></div>

export default function Shell() {
  const { session, loading, loadErr, profile, recovery, reload } = useApp()
  const loc = useLocation()
  if (!configured) return <SetupHelp />
  if (loading) return <div style={{ padding: 80, textAlign: 'center' }}><Spin size="large" /></div>
  if (!session) return <Login />
  if (loadErr && !profile) return <LoadFailed err={loadErr} onRetry={reload} />
  if (profile?.must_change_password || recovery) return <ChangePasswordPage />
  if (loc.pathname.startsWith('/print/')) return <Suspense fallback={Waiting}><Routes><Route path="/print/:kind/:id" element={<PrintPage />} /></Routes></Suspense>
  return <BackupProvider><MainLayout /></BackupProvider>
}

function LoadFailed({ err, onRetry }: { err: string; onRetry: () => Promise<void> }) {
  const [msg, setMsg] = useState(err), [busy, setBusy] = useState(false)
  const run = async () => { setBusy(true); try { await onRetry() } catch (e: any) { setMsg(e.message) } finally { setBusy(false) } }
  return <div style={{ maxWidth: 420, margin: '80px auto', padding: 16 }}><Alert type="warning" showIcon message="Chưa tải được dữ liệu" description={msg} action={<Button type="primary" loading={busy} onClick={run}>Thử lại</Button>} /></div>
}

// Đổi dự án khi đang mở một phiếu: về danh sách của phiếu đó; đang ở phiếu mới thì ở lại (bỏ các tham số của dự án cũ)
function pathAfterSwitch(path: string, search: string): string | null {
  const m = path.match(/^(\/(?:po|stock|cash|assets\/card|assets\/vouchers))\/([^/]+)$/)
  if (!m) return null
  if (m[2] !== 'new') return m[1] === '/assets/card' ? '/assets' : m[1]
  const type = new URLSearchParams(search).get('type')
  return path + (type ? '?type=' + type : '')
}

function MainLayout() {
  const { perm, isAdmin, projects, projectId, setProjectId, profile, projectId: pid, years, year, setYear } = useApp()
  const nav = useNavigate()
  const loc = useLocation()
  const { modal } = AntApp.useApp()
  const { catErr, reload: reloadLk } = useLookups()
  useEffect(() => { const t = setTimeout(() => loaders.forEach((l) => l().catch(() => {})), 3000); return () => clearTimeout(t) }, [])
  // Đang nhập / sửa dở thì hỏi trước; phiếu mới được giữ ở dự án cũ (v3.6)
  const switchProject = (id: string) => {
    const go = () => { passLeave(); const to = pathAfterSwitch(loc.pathname, loc.search); setProjectId(id); if (to) nav(to, { replace: true }) }
    const p = pendingEdit(), name = (x: string | null) => projects.find((y) => y.id === x)?.code
    if (!p) return go()
    modal.confirm(p.kept
      ? { title: `Đổi sang ${name(id)}?`, okText: 'Đổi dự án', cancelText: 'Ở lại nhập tiếp', onOk: go, content: `Phiếu đang nhập được giữ ở ${name(projectId)} trên máy này. Quay lại ${name(projectId)}, tạo phiếu cùng loại thì app hỏi Nhập tiếp.` }
      : { ...LEAVE, onOk: go })
  }
  const screens = Grid.useBreakpoint()
  const mobile = !screens.lg
  const [drawer, setDrawer] = useState(false)
  const [pwOpen, setPwOpen] = useState(false)

  // 3 nhóm (v4.0): việc hằng ngày trước, tra cứu, rồi thiết lập (ít dùng)
  const group = (key: string, label: string, children: any[]) => { const c = children.filter(Boolean); return c.length > 0 && { key, type: 'group', label, children: c } }
  const items: any[] = [
    group('g1', 'Công việc hằng ngày', [
      { key: '/', icon: <DashboardOutlined />, label: 'Tổng quan' },
      perm('po', 'view') && { key: '/po', icon: <ShoppingCartOutlined />, label: 'Cấp vật tư (PO)' },
      perm('stock', 'view') && { key: 'stock', icon: <InboxOutlined />, label: 'Kho dự án', children: [
        { key: '/stock?type=NK', label: '1. Nhập kho dự án' },
        { key: '/stock?type=XK', label: '2. Xuất thi công' },
        { key: '/stock?type=TL', label: '3. Trả lại kho dự án' },
        { key: '/stock?type=TT', label: '4. Trả kho tổng' },
        { key: '/stock?type=XH', label: '5. Xuất hủy' },
        { key: '/stock', label: 'Tất cả phiếu' },
      ] },
      perm('asset', 'view') && { key: 'assets', icon: <ToolOutlined />, label: 'Tài sản & CCDC', children: [
        { key: '/assets', label: 'Sổ tài sản & CCDC' },
        { key: '/assets/vouchers', label: 'Phiếu bàn giao TS, CCDC' },
      ] },
      perm('progress', 'view') && { key: 'progress', icon: <AreaChartOutlined />, label: 'Tiến độ thi công', children: [
        { key: '/progress/update', label: perm('progress', 'edit') ? 'Cập nhật tiến độ' : 'Lịch sử cập nhật' },
      ] },
      perm('cash', 'view') && { key: '/cash', icon: <WalletOutlined />, label: 'Quỹ tiền mặt' },
    ]),
    group('g2', 'Tra cứu', [
      perm('report', 'view') && { key: 'rep', icon: <BarChartOutlined />, label: 'Báo cáo', children: [
        { key: '/reports/stock', label: 'Tồn kho dự án & thẻ kho' },
        { key: '/reports/issue', label: 'Xuất thi công theo vị trí' },
        { key: '/reports/return-cancel', label: 'Tổng trả lại & hủy' },
        { key: '/reports/supply', label: 'Tiến độ cấp hàng' },
        { key: '/reports/progress', label: 'Tiến độ thi công' },
        perm('cash', 'view') && { key: '/reports/cash', label: 'Sổ quỹ & chi phí' },
      ].filter(Boolean) },
    ]),
    group('g3', 'Thiết lập', [
      (perm('catalog', 'view') || perm('zone', 'view')) && { key: 'cat', icon: <AppstoreOutlined />, label: 'Danh mục', children: [
        perm('catalog', 'view') && { key: '/catalog/items', label: 'Danh mục vật tư' },
        perm('zone', 'view') && { key: '/catalog/projects', label: 'Dự án, vị trí, hạng mục' },
        perm('catalog', 'view') && { key: '/catalog/small', label: 'Danh mục khác' },
      ].filter(Boolean) },
      { key: 'sys', icon: <SettingOutlined />, label: 'Hệ thống', children: [
        isAdmin && { key: '/system/users', label: 'Người dùng & phân quyền' },
        (isAdmin || perm('lock', 'view') || perm('system', 'view')) && { key: '/system/years', label: 'Năm tài chính' },
        (isAdmin || perm('system', 'view')) && { key: '/system/opening', label: 'Số dư đầu kỳ' },
        perm('system', 'view') && { key: '/system/numbering', label: 'Đánh số phiếu' },
        perm('lock', 'view') && { key: '/system/locks', label: 'Khóa sổ' },
        perm('system', 'view') && { key: '/system/log', label: 'Nhật ký' },
        { key: '/system/data', label: 'Dữ liệu' },
      ].filter(Boolean) },
    ]),
  ].filter(Boolean)

  // Màn hình chỉ mở khi có quyền Xem, đúng như menu (dữ liệu thật vẫn do cơ sở dữ liệu chặn)
  const see = (...mods: string[]) => (el: ReactNode) => (isAdmin || mods.some((m) => perm(m, 'view')) ? el : <NoPerm />)
  const selected = loc.pathname + (loc.pathname === '/stock' && loc.search ? loc.search : '')
  const openKeys = items.flatMap((g) => g.children).filter((x: any) => x.children?.some((c: any) => c.key === selected || c.key === loc.pathname)).map((x: any) => x.key)
  const menu = <Menu mode="inline" inlineIndent={16} items={items} selectedKeys={[selected]} defaultOpenKeys={openKeys}
    onClick={(e) => { nav(e.key); setDrawer(false) }} style={{ borderInlineEnd: 0 }} />

  return (
    <Layout style={{ minHeight: '100vh' }}>
      {!mobile && <Layout.Sider width={248} theme="light" style={{ borderRight: '1px solid #e1e5e1' }}>
        <div className="side"><Brand /><div className="side-menu">{menu}</div><AppVersion /></div>
      </Layout.Sider>}
      <Layout>
        <header className="top no-print">
          {mobile && <Button type="text" icon={<MenuOutlined />} onClick={() => setDrawer(true)} aria-label="Mở menu" />}
          <Select value={projectId ?? undefined} onChange={switchProject} variant={mobile ? 'borderless' : 'outlined'} popupMatchSelectWidth={false} style={{ flex: mobile ? 1 : undefined, minWidth: mobile ? 0 : 280, fontWeight: 500 }} placeholder="Chọn dự án"
            options={projects.map((p) => ({ value: p.id, label: `${p.code} – ${p.name}` }))} />
          <Select value={year} onChange={setYear} variant={mobile ? 'borderless' : 'outlined'} style={{ width: mobile ? 84 : 124 }} title="Năm tài chính"
            options={[...years].reverse().map((y) => ({ value: y, label: mobile ? String(y) : `Năm ${y}` }))} />
          {!mobile && <div style={{ flex: 1 }} />}
          <Dropdown trigger={['click']} menu={{ items: [{ key: 'pw', icon: <KeyOutlined />, label: 'Đổi mật khẩu' }, { key: 'out', icon: <LogoutOutlined />, label: 'Đăng xuất' }], onClick: (e) => (e.key === 'pw' ? setPwOpen(true) : sb.auth.signOut()) }}>
            <Button type="text" style={{ paddingInline: 8 }} aria-label={`Tài khoản ${profile?.full_name ?? ''}`}><span className="avatar">{(profile?.full_name || '?').trim().split(' ').pop()![0]?.toUpperCase()}</span>{!mobile && <>{profile?.full_name}<DownOutlined style={{ fontSize: 12, marginInlineStart: 8 }} /></>}</Button>
          </Dropdown>
        </header>
        <Layout.Content className="content">
          {!pid && !isAdmin && loc.pathname !== '/' ? <NoProject /> : catErr ? <LoadFailed err={catErr} onRetry={reloadLk} /> : (
            <ErrorBoundary path={loc.pathname}><Suspense fallback={Waiting}>
            {/* key = dự án: đổi dự án thì mở lại màn hình từ đầu, không dính số liệu của dự án cũ */}
            <Routes key={pid ?? '-'}>
              <Route path="/" element={<Dashboard />} />
              <Route path="/catalog/items" element={see('catalog')(<Items />)} />
              <Route path="/catalog/projects" element={see('zone')(<ProjectTree />)} />
              <Route path="/catalog/small" element={see('catalog')(<SmallCatalogs />)} />
              <Route path="/po" element={see('po')(<PoList />)} />
              <Route path="/po/:id" element={see('po')(<PoForm key={loc.pathname} />)} />
              <Route path="/stock" element={see('stock')(<StockList />)} />
              <Route path="/stock/:id" element={see('stock', 'system')(<StockForm key={loc.pathname + loc.search} />)} />
              <Route path="/assets" element={see('asset')(<AssetRegister />)} />
              <Route path="/assets/card/:id" element={see('asset', 'system')(<AssetCardForm key={loc.pathname} />)} />
              <Route path="/assets/vouchers" element={see('asset')(<AssetVoucherList />)} />
              <Route path="/assets/vouchers/:id" element={see('asset')(<AssetVoucherForm key={loc.pathname + loc.search} />)} />
              <Route path="/cash" element={see('cash')(<CashList />)} />
              <Route path="/cash/:id" element={see('cash', 'system')(<CashForm key={loc.pathname + loc.search} />)} />
              <Route path="/reports/stock" element={see('report')(<StockReport />)} />
              <Route path="/reports/issue" element={see('report')(<IssueReport />)} />
              <Route path="/reports/return-cancel" element={see('report')(<ReturnCancelReport />)} />
              <Route path="/reports/supply" element={see('report')(<SupplyReport />)} />
              <Route path="/reports/cash" element={see('cash')(<CashReport />)} />
              <Route path="/progress/update" element={see('progress')(<ProgressUpdate />)} />
              <Route path="/reports/progress" element={see('report')(<ProgressReport />)} />
              <Route path="/system/users" element={see()(<Users />)} />
              <Route path="/system/locks" element={see('lock')(<Locks />)} />
              <Route path="/system/numbering" element={see('system')(<Numbering />)} />
              <Route path="/system/years" element={see('lock', 'system')(<FiscalYears />)} />
              <Route path="/system/opening" element={see('system')(<OpeningBalances />)} />
              <Route path="/system/log" element={see('system')(<AuditLog />)} />
              <Route path="/system/data" element={<Data />} />
              <Route path="*" element={<Navigate to="/" />} />
            </Routes>
            </Suspense></ErrorBoundary>
          )}
        </Layout.Content>
      </Layout>
      {pwOpen && <Modal open title="Đổi mật khẩu" footer={null} onCancel={() => setPwOpen(false)} width={380}>
        <PasswordForm onDone={() => setPwOpen(false)} />
      </Modal>}
      <Drawer open={drawer} onClose={() => setDrawer(false)} placement="left" size={270} title={<Brand />} styles={{ header: { padding: 0 }, body: { padding: 0, display: 'flex', flexDirection: 'column' } }}>
        <div className="side-menu">{menu}</div><AppVersion />
      </Drawer>
      {perm('stock', 'view') && <nav className="bottom-nav no-print" aria-label="Truy cập nhanh">
        {([['/stock?type=NK', 'Nhập kho', <ImportOutlined />, 'stock'], ['/stock?type=XK', 'Xuất', <ExportOutlined />, 'stock'], ['/progress/update', 'Tiến độ', <AreaChartOutlined />, 'progress'],
          ['/assets', 'Tài sản', <ToolOutlined />, 'asset'], ['/reports/stock', 'Tồn kho', <InboxOutlined />, 'report']] as [string, string, ReactNode, string][])
          .filter(([, , , m]) => perm(m, 'view')).map(([to, label, icon]) => <Link key={to} to={to} className={selected === to ? 'on' : undefined}>{icon}{label}</Link>)}
      </nav>}
    </Layout>
  )
}

// Logo + tên công ty + tên app (menu trái, ngăn kéo điện thoại, màn đăng nhập)
const APP_NAME = 'Quản lý Dự án'
function Brand() {
  return (
    <div className="brand">
      <img src="/logo-mark.png" alt="Logo Thiên Sơn Stone" />
      <div><div className="brand-name">Thiên Sơn Stone</div><div className="brand-app">{APP_NAME}</div></div>
    </div>
  )
}
// Số phiên bản ở góc dưới menu (lấy từ web/package.json, ngày = ngày build)
function AppVersion() {
  return <div className="app-version" title={`Bản build ngày ${__BUILD_DATE__}`}>Phiên bản v{__APP_VERSION__} · {__BUILD_DATE__}</div>
}

function Login() {
  const { message } = AntApp.useApp()
  const [busy, setBusy] = useState(false)
  const [tab, setTab] = useState('in')
  const submit = async (v: any) => {
    setBusy(true)
    try {
      if (tab === 'in') {
        const { error } = await sb.auth.signInWithPassword({ email: v.email, password: v.password })
        if (error) throw error
      } else {
        const { error } = await sb.auth.resetPasswordForEmail(v.email, { redirectTo: window.location.origin })
        if (error) throw error
        message.success('Đã gửi email đặt lại mật khẩu')
      }
    } catch (e: any) { message.error(viError(e.message)) } finally { setBusy(false) }
  }
  return (
    <main className="login"><div>
      <img src="/logo-mark.png" alt="Logo Thiên Sơn Stone" />
      <h1>{APP_NAME}</h1>
      <p className="sub" style={{ margin: '4px 0 24px' }}>Ban Thi công, Thiên Sơn Stone</p>
      <Form layout="vertical" size="large" requiredMark={false} onFinish={submit}>
        <Form.Item name="email" label="Email" rules={[{ required: true, type: 'email', message: 'Nhập đúng email' }]}><Input autoComplete="email" /></Form.Item>
        {tab !== 'reset' && <Form.Item name="password" label="Mật khẩu" rules={[{ required: true, min: 6, message: 'Nhập mật khẩu, ít nhất 6 ký tự' }]}><Input.Password autoComplete="current-password" /></Form.Item>}
        <Button type="primary" htmlType="submit" block loading={busy}>{tab === 'in' ? 'Đăng nhập' : 'Gửi email đặt lại mật khẩu'}</Button>
      </Form>
      <Button type="link" style={{ padding: 0, marginTop: 12 }} onClick={() => setTab(tab === 'in' ? 'reset' : 'in')}>{tab === 'in' ? 'Quên mật khẩu' : 'Quay lại đăng nhập'}</Button>
      <p className="sub small">Chưa có tài khoản? Liên hệ Quản trị để được cấp.<br />Phiên bản v{__APP_VERSION__} · {__BUILD_DATE__}</p>
    </div></main>
  )
}

// Form đặt mật khẩu mới – dùng chung cho: đổi lần đầu, link quên mật khẩu, nút Đổi mật khẩu
function PasswordForm({ onDone }: { onDone: () => void | Promise<void> }) {
  const { message } = AntApp.useApp()
  const [busy, setBusy] = useState(false)
  const submit = async (v: any) => {
    setBusy(true)
    try {
      const { error } = await sb.auth.updateUser({ password: v.password })
      if (error) throw new Error(/different from the old/i.test(error.message) ? 'Mật khẩu mới phải khác mật khẩu cũ' : error.message)
      await rpc('password_changed', {})   // tắt cờ "chưa đổi mật khẩu tạm" (nếu có)
      message.success('Đã đổi mật khẩu')
      await onDone()
    } catch (e: any) { message.error(e.message) } finally { setBusy(false) }
  }
  return (
    <Form layout="vertical" onFinish={submit}>
      <Form.Item name="password" label="Mật khẩu mới" rules={[{ required: true, min: 8, message: 'Ít nhất 8 ký tự' }]}><Input.Password autoComplete="new-password" /></Form.Item>
      <Form.Item name="confirm" label="Nhập lại mật khẩu mới" dependencies={['password']} rules={[{ required: true, message: 'Nhập lại mật khẩu' },
        ({ getFieldValue }) => ({ validator: (_, val) => (!val || val === getFieldValue('password') ? Promise.resolve() : Promise.reject(new Error('Hai lần nhập không khớp'))) })]}>
        <Input.Password autoComplete="new-password" />
      </Form.Item>
      <Button type="primary" htmlType="submit" block loading={busy}>Lưu mật khẩu mới</Button>
    </Form>
  )
}

// Màn hình chặn: phải đặt mật khẩu mới trước khi vào app
function ChangePasswordPage() {
  const { reload, profile, recovery, endRecovery } = useApp()
  return (
    <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '100vh', padding: 16 }}>
      <Card style={{ width: 380 }} title={recovery ? 'Đặt mật khẩu mới' : 'Đổi mật khẩu lần đầu'}>
        <Typography.Paragraph type="secondary">
          {recovery ? 'Bạn vừa mở link quên mật khẩu, hãy đặt mật khẩu mới để tiếp tục.'
            : `Xin chào ${profile?.full_name ?? ''}. Bạn đang dùng mật khẩu tạm do Quản trị cấp, hãy đặt mật khẩu riêng để tiếp tục.`}
        </Typography.Paragraph>
        <PasswordForm onDone={async () => { endRecovery(); await reload() }} />
        <Button type="link" block onClick={() => { endRecovery(); sb.auth.signOut() }}>Đăng xuất</Button>
      </Card>
    </div>
  )
}

function SetupHelp() {
  return (
    <div style={{ maxWidth: 720, margin: '40px auto', padding: 16 }}>
      <Card title="Chưa kết nối cơ sở dữ liệu">
        <Space direction="vertical">
          <Typography.Paragraph>App cần một dự án Supabase. Làm theo file <b>HUONG_DAN.md</b> ở thư mục gốc, rồi tạo file <code>web/.env.local</code>:</Typography.Paragraph>
          <pre style={{ background: '#f5f5f5', padding: 12 }}>{`VITE_SUPABASE_URL=https://xxxx.supabase.co\nVITE_SUPABASE_ANON_KEY=eyJ...`}</pre>
          <Typography.Paragraph>Sau đó chạy lại <code>npm run dev</code>.</Typography.Paragraph>
        </Space>
      </Card>
    </div>
  )
}
