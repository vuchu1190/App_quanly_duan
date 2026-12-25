import { useEffect, useState } from 'react'
import { App as AntApp, Alert, Button, Checkbox, Form, Input, Modal, Space, Switch, Table, Tag, Typography } from 'antd'
import { UserAddOutlined } from '@ant-design/icons'
import { useApp, useLookups } from '../../context'
import { PageHeader } from '../../components'
import { HotkeyBar, ROW_SELECTED_BG, RowKeyHint, useRowKeys } from '../../hotkeys'
import { ACTS, MODULES } from '../../lib/constants'
import type { Act } from '../../lib/constants'
import { fmtDate } from '../../lib/format'
import { rpc, sb, q } from '../../lib/supabase'

const MIN_PASSWORD = 8

// Mật khẩu tạm ngẫu nhiên, bỏ ký tự dễ nhầm (0/O, 1/l/I)
function randomPassword(len = 10) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'
  const buf = crypto.getRandomValues(new Uint32Array(len))
  return Array.from(buf, (n) => chars[n % chars.length]).join('')
}

// Gọi Edge Function admin-users (giữ khóa service_role trên máy chủ Supabase)
async function callAdmin(body: Record<string, any>) {
  const { data, error } = await sb.functions.invoke('admin-users', { body })
  if (error) {
    let msg = error.message
    try { msg = (await (error as any).context.json()).error || msg } catch { /* giữ thông báo gốc */ }
    if (/Failed to send a request/i.test(msg)) msg = 'Chưa kết nối được chức năng tài khoản (Edge Function admin-users chưa được triển khai?)'
    throw new Error(msg)
  }
  return data
}

export default function Users() {
  const { isAdmin, allProjects, session } = useApp()
  const { reload: reloadLk } = useLookups()
  const { message, modal } = AntApp.useApp()
  const [users, setUsers] = useState<any[]>([])
  const [perms, setPerms] = useState<any[]>([])
  const [ups, setUps] = useState<any[]>([])
  const [edit, setEdit] = useState<any>(null)
  const [creating, setCreating] = useState(false)
  const [resetting, setResetting] = useState<any>(null)
  const [sel, setSel] = useState<any>(null)
  const load = async () => {
    const [u, pm, up] = await Promise.all([q(sb.from('profiles').select('*').is('deleted_at', null).order('created_at')), q(sb.from('user_perms').select('*')), q(sb.from('user_projects').select('*'))])
    setUsers(u); setPerms(pm); setUps(up)
  }
  useEffect(() => { load().catch((e) => message.error(e.message)) }, [])
  const patch = async (id: string, p: any) => { try { await q(sb.from('profiles').update(p).eq('id', id)); await load(); reloadLk() } catch (e: any) { message.error(e.message) } }
  // v3.3: xóa tài khoản – mất đăng nhập và quyền; tên vẫn còn trên phiếu cũ, Nhật ký
  const isMe = (u: any) => u?.id === session?.user.id
  const askDel = (u: any) => modal.confirm({
    title: `Xóa tài khoản ${u.full_name || u.email}?`, okText: 'Xóa', okButtonProps: { danger: true }, cancelText: 'Thôi',
    content: `${u.email} không đăng nhập được nữa, mọi quyền bị gỡ. Tên vẫn còn trên phiếu cũ và Nhật ký. Muốn dùng lại thì tạo tài khoản mới. Chỉ tạm nghỉ thì tắt Hoạt động là đủ.`,
    onOk: async () => { try { await rpc('user_delete', { p_id: u.id }); setSel(null); await load(); reloadLk(); message.success('Đã xóa tài khoản') } catch (e: any) { message.error(e.message) } },
  })
  // v3.0 phím tắt: ↑ ↓ chọn · Enter / F2 phân quyền · F4 tạo tài khoản · F8 xóa (v3.3)
  useRowKeys(users, sel?.id, { select: setSel, open: setEdit })
  if (!isAdmin) return null
  return (
    <div className="panel">
      <PageHeader title="Người dùng & phân quyền" sub="Mỗi người: tích dự án được làm việc và quyền Xem / Sửa / Xóa theo từng phân hệ"
        extra={<Button type="primary" icon={<UserAddOutlined />} onClick={() => setCreating(true)}>Tạo tài khoản</Button>} />
      <HotkeyBar actions={[
        { k: 'F1', disabled: true, hint: 'Xem ngay trên bảng' },
        { k: 'F2', run: sel && (() => setEdit(sel)), label: 'Phân quyền', hint: 'Phân quyền người đang chọn' },
        { k: 'F3', disabled: true, hint: 'Dùng trong hộp phân quyền (nút Lưu)' },
        { k: 'F4', run: () => setCreating(true), primary: true, label: 'Tạo tài khoản' },
        { k: 'F5', disabled: true, hint: 'Danh sách ngắn, không cần lọc' },
        { k: 'F8', run: sel && !isMe(sel) && (() => askDel(sel)), danger: true, label: 'Xóa tài khoản', hint: sel ? (isMe(sel) ? 'Không tự xóa tài khoản của mình' : 'Xóa tài khoản đang chọn') : 'Chọn một người trước (bấm vào dòng hoặc ↑ ↓)' },
      ]} />
      <Alert type="info" showIcon style={{ marginBottom: 12 }} message="Quản trị tạo tài khoản và tích quyền ở đây, rồi gửi email + mật khẩu tạm cho người dùng. Người nghỉ việc: F8 xóa tài khoản (tên vẫn còn trên phiếu cũ). Chỉ tạm nghỉ: tắt Hoạt động." />
      <Table rowKey="id" size="small" dataSource={users} pagination={false} scroll={{ x: true }}
        onRow={(u: any) => ({ onClick: () => setSel(u), onDoubleClick: () => setEdit(u), style: { cursor: 'pointer', background: u.id === sel?.id ? ROW_SELECTED_BG : undefined } })} columns={[
        { title: 'Họ tên', dataIndex: 'full_name', render: (v, u) => <>{v}{u.must_change_password && <Tag color="orange" style={{ marginLeft: 6 }}>Chưa đổi mật khẩu tạm</Tag>}</> },
        { title: 'Email', dataIndex: 'email' },
        { title: 'Dự án', render: (_, u) => u.is_admin ? <Tag color="green">Tất cả</Tag> : ups.filter((r) => r.user_id === u.id).map((r) => <Tag key={r.project_id}>{allProjects.find((p) => p.id === r.project_id)?.code}</Tag>) },
        { title: 'Phân hệ được xem', render: (_, u) => u.is_admin ? <Tag color="green">Toàn quyền</Tag> : MODULES.filter((m) => perms.some((x) => x.user_id === u.id && x.module === m.key && x.can_view)).map((m) => m.label.split(' (')[0]).join(', ') },
        { title: 'Quản trị', dataIndex: 'is_admin', render: (v, u) => <Switch size="small" checked={v} disabled={u.id === session?.user.id} onChange={(c) => patch(u.id, { is_admin: c })} /> },
        { title: 'Hoạt động', dataIndex: 'active', render: (v, u) => <Switch size="small" checked={v} disabled={u.id === session?.user.id} onChange={(c) => patch(u.id, { active: c })} /> },
        { title: 'Ngày tạo', dataIndex: 'created_at', render: fmtDate },
        { title: '', render: (_, u) => <Space size={4}>
          <Button size="small" onClick={() => setEdit(u)}>Phân quyền</Button>
          {u.id !== session?.user.id && <Button size="small" onClick={() => setResetting(u)}>Đặt lại mật khẩu</Button>}
          {!isMe(u) && <Button size="small" danger onClick={() => askDel(u)}>Xóa</Button>}
        </Space> },
      ]} />
      <RowKeyHint />
      {edit && <PermModal user={edit} current={{ perms: perms.filter((r) => r.user_id === edit.id), projects: ups.filter((r) => r.user_id === edit.id).map((r) => r.project_id) }} onClose={() => { setEdit(null); load() }} />}
      {creating && <CreateModal onClose={() => { setCreating(false); load(); reloadLk() }} />}
      {resetting && <ResetModal user={resetting} onClose={() => { setResetting(null); load() }} />}
    </div>
  )
}

// Bảng tích quyền: dự án được làm việc + Xem / Sửa / Xóa theo phân hệ – dùng chung cho Phân quyền và Tạo tài khoản
type PermState = { projects: Set<string>; ticks: Record<string, Partial<Record<Act, boolean>>> }
const emptyPerm = (): PermState => ({ projects: new Set(), ticks: {} })
const fromRows = (c: { perms: any[]; projects: string[] }): PermState => ({
  projects: new Set(c.projects),
  ticks: Object.fromEntries(c.perms.map((x) => [x.module, { view: x.can_view, edit: x.can_edit, delete: x.can_delete }])),
})
function PermGrid({ value, onChange }: { value: PermState; onChange: (v: PermState) => void }) {
  const { allProjects } = useApp()
  const tick = (m: string, a: Act, on: boolean) => {
    const cur = { ...(value.ticks[m] || {}) }
    cur[a] = on
    if (on && a !== 'view') cur.view = true                                   // Sửa / Xóa thì phải Xem được
    if (!on && a === 'view') { cur.edit = false; cur.delete = false }   // bỏ Xem → bỏ hết
    onChange({ ...value, ticks: { ...value.ticks, [m]: cur } })
  }
  const toggleProject = (id: string) => { const s = new Set(value.projects); if (s.has(id)) s.delete(id); else s.add(id); onChange({ ...value, projects: s }) }
  return (
    <>
      <Typography.Text strong>Dự án được làm việc</Typography.Text>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 16px', margin: '6px 0 14px' }}>
        {allProjects.filter((p) => p.active).map((p) => <Checkbox key={p.id} checked={value.projects.has(p.id)} onChange={() => toggleProject(p.id)}>{p.code} – {p.name}</Checkbox>)}
        <a onClick={() => onChange({ ...value, projects: new Set(allProjects.filter((p) => p.active).map((p) => p.id)) })}>Chọn tất cả</a>
      </div>
      <Table rowKey="key" size="small" pagination={false} dataSource={MODULES} scroll={{ x: true }} columns={[
        { title: 'Phân hệ', render: (_, m) => <>{m.label}{m.note && <div style={{ fontSize: 12, color: '#5b665e' }}>{m.note}</div>}</> },
        ...(Object.keys(ACTS) as Act[]).map((a) => ({
          title: <span title={ACTS[a].hint}>{ACTS[a].label}</span>, align: 'center' as const, width: 70,
          render: (_: any, m: any) => m.acts.includes(a) ? <Checkbox checked={!!value.ticks[m.key]?.[a]} onChange={(e) => tick(m.key, a, e.target.checked)} /> : null,
        })),
      ]} />
    </>
  )
}
// Ghi bảng tích: xóa hết rồi ghi lại (mỗi người tối đa 10 dòng)
async function savePerms(userId: string, before: PermState, v: PermState) {
  const delP = [...before.projects].filter((p) => !v.projects.has(p)), addP = [...v.projects].filter((p) => !before.projects.has(p))
  if (delP.length) await q(sb.from('user_projects').delete().eq('user_id', userId).in('project_id', delP))
  if (addP.length) await q(sb.from('user_projects').insert(addP.map((project_id) => ({ user_id: userId, project_id }))))
  await q(sb.from('user_perms').delete().eq('user_id', userId))
  const rows = Object.entries(v.ticks).filter(([, t]) => t.view).map(([module, t]) => ({
    user_id: userId, module, can_view: !!t.view, can_edit: !!t.edit, can_delete: !!t.delete, can_approve: false }))
  if (rows.length) await q(sb.from('user_perms').insert(rows))
}

function PermModal({ user, current, onClose }: { user: any; current: { perms: any[]; projects: string[] }; onClose: () => void }) {
  const { message } = AntApp.useApp()
  const [before] = useState(() => fromRows(current))
  const [val, setVal] = useState(() => fromRows(current))
  const save = async () => {
    try { await savePerms(user.id, before, val); message.success('Đã lưu phân quyền'); onClose() } catch (e: any) { message.error(e.message) }
  }
  return (
    <Modal open width={820} title={`Phân quyền: ${user.full_name || user.email}`} onOk={save} onCancel={onClose} okText="Lưu">
      {user.is_admin && <Alert type="info" showIcon style={{ marginBottom: 8 }} message="Người này là Quản trị: luôn có toàn quyền, bảng tích dưới đây không có tác dụng." />}
      <PermGrid value={val} onChange={setVal} />
    </Modal>
  )
}

// Ô mật khẩu tạm + nút tạo ngẫu nhiên + tick bắt đổi lần đầu – dùng chung cho Tạo và Đặt lại
function PasswordFields({ form }: { form: any }) {
  return (
    <>
      <Form.Item name="password" label="Mật khẩu tạm" rules={[{ required: true, min: MIN_PASSWORD, message: `Ít nhất ${MIN_PASSWORD} ký tự` }]}
        extra={<a onClick={() => form.setFieldValue('password', randomPassword())}>Tạo mật khẩu ngẫu nhiên</a>}>
        <Input autoComplete="new-password" />
      </Form.Item>
      <Form.Item name="must_change" valuePropName="checked"><Checkbox>Bắt buộc đổi mật khẩu khi đăng nhập lần đầu</Checkbox></Form.Item>
    </>
  )
}

// Thông báo để Quản trị chép gửi cho người dùng
function showCredentials(modal: any, title: string, email: string, password: string) {
  modal.success({
    title, width: 460,
    content: <Typography.Paragraph copyable={{ text: `Địa chỉ: ${window.location.origin}\nEmail: ${email}\nMật khẩu tạm: ${password}` }}>
      Gửi cho người dùng:<br />Địa chỉ: {window.location.origin}<br />Email: <b>{email}</b><br />Mật khẩu tạm: <b>{password}</b>
    </Typography.Paragraph>,
  })
}

function CreateModal({ onClose }: { onClose: () => void }) {
  const { message, modal } = AntApp.useApp()
  const [form] = Form.useForm()
  const [perm, setPerm] = useState<PermState>(emptyPerm)
  const [busy, setBusy] = useState(false)
  const save = async () => {
    const v = await form.validateFields()
    setBusy(true)
    try {
      // Edge Function chỉ tạo tài khoản (không gửi vai trò cũ); quyền tích ghi ngay sau đó
      const r = await callAdmin({ action: 'create', full_name: v.full_name.trim(), email: v.email.trim().toLowerCase(), password: v.password, must_change: v.must_change, roles: [] })
      if (r?.id) await savePerms(r.id, emptyPerm(), perm)
      showCredentials(modal, 'Đã tạo tài khoản', v.email.trim().toLowerCase(), v.password)
      onClose()
    } catch (e: any) { message.error(e.message) } finally { setBusy(false) }
  }
  return (
    <Modal open width={820} title="Tạo tài khoản mới" onOk={save} onCancel={onClose} okText="Tạo tài khoản" confirmLoading={busy}>
      <Form form={form} layout="vertical" initialValues={{ password: randomPassword(), must_change: true }}>
        <Form.Item name="full_name" label="Họ tên" rules={[{ required: true, whitespace: true, message: 'Nhập họ tên' }]}><Input /></Form.Item>
        <Form.Item name="email" label="Email đăng nhập" rules={[{ required: true, type: 'email', message: 'Email không hợp lệ' }]}><Input autoComplete="off" placeholder="ten@thiensonstone.vn" /></Form.Item>
        <PasswordFields form={form} />
      </Form>
      <Typography.Paragraph type="secondary" style={{ marginBottom: 6 }}>Tích quyền ngay (có thể bỏ qua, tích sau)</Typography.Paragraph>
      <PermGrid value={perm} onChange={setPerm} />
    </Modal>
  )
}

function ResetModal({ user, onClose }: { user: any; onClose: () => void }) {
  const { message, modal } = AntApp.useApp()
  const [form] = Form.useForm()
  const [busy, setBusy] = useState(false)
  const save = async () => {
    const v = await form.validateFields()
    setBusy(true)
    try {
      await callAdmin({ action: 'reset_password', user_id: user.id, password: v.password, must_change: v.must_change })
      showCredentials(modal, 'Đã đặt lại mật khẩu', user.email, v.password)
      onClose()
    } catch (e: any) { message.error(e.message) } finally { setBusy(false) }
  }
  return (
    <Modal open title={`Đặt lại mật khẩu: ${user.full_name || user.email}`} onOk={save} onCancel={onClose} okText="Đặt lại" confirmLoading={busy}>
      <Form form={form} layout="vertical" initialValues={{ password: randomPassword(), must_change: true }}>
        <PasswordFields form={form} />
      </Form>
    </Modal>
  )
}
