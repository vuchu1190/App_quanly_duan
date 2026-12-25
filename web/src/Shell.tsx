import { useState } from 'react'
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { App as AntApp, Button, Card, Drawer, Form, Grid, Input, Layout, Menu, Modal, Select, Space, Spin, Tabs, Typography } from 'antd'
import {
  DashboardOutlined, AppstoreOutlined, ShoppingCartOutlined, InboxOutlined, ToolOutlined, AreaChartOutlined,
  WalletOutlined, BarChartOutlined, SettingOutlined, MenuOutlined, LogoutOutlined, ImportOutlined, ExportOutlined, KeyOutlined,
} from '@ant-design/icons'
import { configured, rpc, sb } from './lib/supabase'
import { useApp } from './context'
import { NoProject } from './components'
import Dashboard from './pages/Dashboard'
import Items from './pages/catalog/Items'
import ProjectTree from './pages/catalog/ProjectTree'
import SmallCatalogs from './pages/catalog/SmallCatalogs'
import PoList from './pages/po/PoList'
import PoForm from './pages/po/PoForm'
import StockList from './pages/stock/StockList'
import StockForm from './pages/stock/StockForm'
import AssetRegister from './pages/assets/AssetRegister'
import AssetCardForm from './pages/assets/AssetCardForm'
import AssetVoucherList from './pages/assets/AssetVoucherList'
import AssetVoucherForm from './pages/assets/AssetVoucherForm'
import CashList from './pages/cash/CashList'
import CashForm from './pages/cash/CashForm'
import StockReport from './pages/reports/StockReport'
import IssueReport from './pages/reports/IssueReport'
import ReturnCancelReport from './pages/reports/ReturnCancelReport'
import SupplyReport from './pages/reports/SupplyReport'
import CashReport from './pages/reports/CashReport'
import Users from './pages/system/Users'
import FiscalYears from './pages/system/FiscalYears'
import OpeningBalances from './pages/system/OpeningBalances'
import Numbering from './pages/system/Numbering'
import Locks from './pages/system/Locks'
import AuditLog from './pages/system/AuditLog'
import Data from './pages/system/Data'
import { BackupProvider } from './backupctx'
import PrintPage from './pages/print/PrintPage'
import ProgressUpdate from './pages/progress/ProgressUpdate'
import ProgressReport from './pages/reports/ProgressReport'

export default function Shell() {
  const { session, loading, profile, recovery } = useApp()
  const loc = useLocation()
  if (!configured) return <SetupHelp />
  if (loading) return <div style={{ padding: 80, textAlign: 'center' }}><Spin size="large" /></div>
  if (!session) return <Login />
  if (profile?.must_change_password || recovery) return <ChangePasswordPage />
  if (loc.pathname.startsWith('/print/')) return <Routes><Route path="/print/:kind/:id" element={<PrintPage />} /></Routes>
  return <BackupProvider><MainLayout /></BackupProvider>
}

function MainLayout() {
  const { perm, isAdmin, projects, projectId, setProjectId, profile, projectId: pid, years, year, setYear } = useApp()
  const nav = useNavigate()
  const loc = useLocation()
  const screens = Grid.useBreakpoint()
  const mobile = !screens.lg
  const [drawer, setDrawer] = useState(false)
  const [pwOpen, setPwOpen] = useState(false)

  const items: any[] = [
    { key: '/', icon: <DashboardOutlined />, label: 'Tổng quan' },
    (perm('catalog', 'view') || perm('zone', 'view')) && { key: 'cat', icon: <AppstoreOutlined />, label: 'Danh mục', children: [
      perm('catalog', 'view') && { key: '/catalog/items', label: 'Danh mục vật tư' },
      perm('zone', 'view') && { key: '/catalog/projects', label: 'Dự án, vị trí, hạng mục' },
      perm('catalog', 'view') && { key: '/catalog/small', label: 'Danh mục khác' },
    ].filter(Boolean) },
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
    perm('report', 'view') && { key: 'rep', icon: <BarChartOutlined />, label: 'Báo cáo', children: [
      { key: '/reports/stock', label: 'Tồn kho dự án & thẻ kho' },
      { key: '/reports/issue', label: 'Xuất thi công theo vị trí' },
      { key: '/reports/return-cancel', label: 'Tổng trả lại & hủy' },
      { key: '/reports/supply', label: 'Tiến độ cấp hàng' },
      { key: '/reports/progress', label: 'Tiến độ thi công' },
      perm('cash', 'view') && { key: '/reports/cash', label: 'Sổ quỹ & chi phí' },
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
  ].filter(Boolean)

  const selected = loc.pathname + (loc.pathname === '/stock' && loc.search ? loc.search : '')
  const menu = <Menu mode="inline" items={items} selectedKeys={[selected]} defaultOpenKeys={mobile ? [] : ['stock']}
    onClick={(e) => { nav(e.key); setDrawer(false) }} style={{ borderInlineEnd: 0 }} />

  return (
    <Layout style={{ minHeight: '100vh' }}>
      {!mobile && <Layout.Sider width={236} theme="light" style={{ borderRight: '1px solid #eee' }}>
        <div className="side"><Brand /><div className="side-menu">{menu}</div><AppVersion /></div>
      </Layout.Sider>}
      <Layout>
        <Layout.Header className="no-print" style={{ background: '#fff', padding: '0 12px', display: 'flex', alignItems: 'center', gap: 8, borderBottom: '1px solid #eee', height: 52 }}>
          {mobile && <Button icon={<MenuOutlined />} onClick={() => setDrawer(true)} />}
          <Select value={projectId ?? undefined} onChange={setProjectId} style={{ minWidth: mobile ? 150 : 260 }} placeholder="Chọn dự án"
            options={projects.map((p) => ({ value: p.id, label: `${p.code} – ${p.name}` }))} />
          <Select value={year} onChange={setYear} style={{ width: mobile ? 84 : 120 }} title="Năm tài chính"
            options={[...years].reverse().map((y) => ({ value: y, label: mobile ? String(y) : `Năm ${y}` }))} />
          <div style={{ flex: 1 }} />
          {!mobile && <Typography.Text>{profile?.full_name}</Typography.Text>}
          <Button icon={<KeyOutlined />} onClick={() => setPwOpen(true)} title="Đổi mật khẩu" />
          <Button icon={<LogoutOutlined />} onClick={() => sb.auth.signOut()} title="Đăng xuất" />
        </Layout.Header>
        <Layout.Content className="content">
          {!pid && !isAdmin && loc.pathname !== '/' ? <NoProject /> : (
            <Routes>
              <Route path="/" element={<Dashboard />} />
              <Route path="/catalog/items" element={<Items />} />
              <Route path="/catalog/projects" element={<ProjectTree />} />
              <Route path="/catalog/small" element={<SmallCatalogs />} />
              <Route path="/po" element={<PoList />} />
              <Route path="/po/:id" element={<PoForm key={loc.pathname} />} />
              <Route path="/stock" element={<StockList />} />
              <Route path="/stock/:id" element={<StockForm key={loc.pathname + loc.search} />} />
              <Route path="/assets" element={<AssetRegister />} />
              <Route path="/assets/card/:id" element={<AssetCardForm key={loc.pathname} />} />
              <Route path="/assets/vouchers" element={<AssetVoucherList />} />
              <Route path="/assets/vouchers/:id" element={<AssetVoucherForm key={loc.pathname + loc.search} />} />
              <Route path="/cash" element={<CashList />} />
              <Route path="/cash/:id" element={<CashForm key={loc.pathname + loc.search} />} />
              <Route path="/reports/stock" element={<StockReport />} />
              <Route path="/reports/issue" element={<IssueReport />} />
              <Route path="/reports/return-cancel" element={<ReturnCancelReport />} />
              <Route path="/reports/supply" element={<SupplyReport />} />
              <Route path="/reports/cash" element={<CashReport />} />
              <Route path="/progress/update" element={<ProgressUpdate />} />
              <Route path="/reports/progress" element={<ProgressReport />} />
              <Route path="/system/users" element={<Users />} />
              <Route path="/system/locks" element={<Locks />} />
              <Route path="/system/numbering" element={<Numbering />} />
              <Route path="/system/years" element={<FiscalYears />} />
              <Route path="/system/opening" element={<OpeningBalances />} />
              <Route path="/system/log" element={<AuditLog />} />
              <Route path="/system/data" element={<Data />} />
              <Route path="*" element={<Navigate to="/" />} />
            </Routes>
          )}
        </Layout.Content>
      </Layout>
      {pwOpen && <Modal open title="Đổi mật khẩu" footer={null} onCancel={() => setPwOpen(false)} width={380}>
        <PasswordForm onDone={() => setPwOpen(false)} />
      </Modal>}
      <Drawer open={drawer} onClose={() => setDrawer(false)} placement="left" size={270} title={<Brand />} styles={{ header: { padding: 0 }, body: { padding: 0, display: 'flex', flexDirection: 'column' } }}>
        <div className="side-menu">{menu}</div><AppVersion />
      </Drawer>
      {perm('stock', 'edit') && <nav className="bottom-nav no-print">
        <Link to="/stock/new?type=NK"><ImportOutlined />Nhập kho</Link>
        <Link to="/stock/new?type=XK"><ExportOutlined />Xuất thi công</Link>
        <Link to="/progress/update"><AreaChartOutlined />Tiến độ</Link>
        <Link to="/assets"><ToolOutlined />Tài sản</Link>
        <Link to="/reports/stock"><InboxOutlined />Tồn kho</Link>
      </nav>}
    </Layout>
  )
}

// Logo + tên công ty + tên app (menu trái, ngăn kéo điện thoại, màn đăng nhập)
const APP_NAME = 'Quản lý Dự án'
function Brand() {
  return (
    <div>
      <div className="brand-bar"><i /><i /></div>
      <div className="brand">
        <img src="/logo-mark.png" alt="Logo Thiên Sơn Stone Group" />
        <div><div className="brand-name"><span className="g">THIÊN SƠN</span> <span className="r">STONE GROUP</span></div><div className="brand-app">{APP_NAME}</div></div>
      </div>
    </div>
  )
}
// Số phiên bản ở góc dưới menu (lấy từ web/package.json, ngày = ngày build)
function AppVersion() {
  return <div className="app-version" title={`Bản build ngày ${__BUILD_DATE__}`}><span>Phiên bản <b>v{__APP_VERSION__}</b></span><span>{__BUILD_DATE__}</span></div>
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
    } catch (e: any) { message.error(/Invalid login/.test(e.message) ? 'Sai email hoặc mật khẩu' : e.message) } finally { setBusy(false) }
  }
  return (
    <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '100vh', padding: 16 }}>
      <Card style={{ width: 380 }} title={<Brand />} styles={{ header: { padding: 0 } }}>
        <Typography.Title level={4} style={{ marginTop: 0 }}>{APP_NAME}</Typography.Title>
        <Tabs activeKey={tab} onChange={setTab} items={[{ key: 'in', label: 'Đăng nhập' }, { key: 'reset', label: 'Quên mật khẩu' }]} />
        <Form layout="vertical" onFinish={submit}>
          <Form.Item name="email" label="Email" rules={[{ required: true, type: 'email' }]}><Input autoComplete="email" /></Form.Item>
          {tab !== 'reset' && <Form.Item name="password" label="Mật khẩu" rules={[{ required: true, min: 6 }]}><Input.Password /></Form.Item>}
          <Button type="primary" htmlType="submit" block loading={busy}>{tab === 'in' ? 'Đăng nhập' : 'Gửi email'}</Button>
        </Form>
        <Typography.Paragraph type="secondary" style={{ marginTop: 12, marginBottom: 0, fontSize: 13 }}>Chưa có tài khoản? Liên hệ Quản trị để được cấp.</Typography.Paragraph>
        <Typography.Paragraph type="secondary" style={{ marginTop: 4, marginBottom: 0, fontSize: 12, textAlign: 'center' }}>Phiên bản v{__APP_VERSION__} · {__BUILD_DATE__}</Typography.Paragraph>
      </Card>
    </div>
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
