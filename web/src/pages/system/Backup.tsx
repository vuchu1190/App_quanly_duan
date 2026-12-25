// Sao lưu về PC (v3.2): mọi tài khoản, trong phạm vi dự án được làm việc và phân hệ được Xem.
// Thanh nhắc hằng ngày ở Tổng quan: chỉ Quản trị (BackupReminder).
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Alert, App as AntApp, Button, Table, Tag, Typography } from 'antd'
import dayjs from 'dayjs'
import { useApp, useLookups } from '../../context'
import { NoProject, PageHeader } from '../../components'
import { MODULES } from '../../lib/constants'
import { fmtDateTime, fmtQty } from '../../lib/format'
import { FULL_MODULES, allowFolder, backupProject, canWriteFolder, lastBackups, pickFolder, savedFolder } from '../../lib/backup'
import { HotkeyBar } from '../../hotkeys'

export default function Backup() {
  const { isAdmin, projects, allProjects, profile, session, perm } = useApp()
  const { userName } = useLookups()
  const { message } = AntApp.useApp()
  const list = isAdmin ? allProjects : projects          // Quản trị sao lưu được cả dự án đã xong
  const [last, setLast] = useState<Record<string, any>>({})
  const [keys, setKeys] = useState<any[]>(() => projects.map((p) => p.id))
  const [dir, setDir] = useState<any>()
  const [step, setStep] = useState<Record<string, { text: string; tag?: [color: string, label: string] }>>({})
  const [busy, setBusy] = useState(false)
  const ok = canWriteFolder()
  const noView = FULL_MODULES.filter((m) => !perm(m, 'view'))
  const load = () => lastBackups().then(setLast).catch((e) => message.error(e.message))
  useEffect(() => { load(); if (ok) savedFolder().then(setDir) }, [])
  // Đang sao lưu mà đóng tab: trình duyệt hỏi lại
  useEffect(() => {
    if (!busy) return
    const stop = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', stop)
    return () => window.removeEventListener('beforeunload', stop)
  }, [busy])

  const choose = async () => { try { const d = await pickFolder(); if (d) setDir(d); return d } catch (e: any) { message.error(e.message) } }
  const run = async () => {
    const root = dir ?? await choose()
    if (!root) return
    try { if (!await allowFolder(root)) { message.warning('Trình duyệt chưa được phép ghi vào thư mục này'); return } }
    catch { message.error('Không mở được thư mục đã chọn, hãy chọn lại (F5)'); return }
    setBusy(true); setStep({})
    let bad = 0
    for (const p of list.filter((x) => keys.includes(x.id))) {
      const say = (text: string, tag?: [string, string]) => setStep((s) => ({ ...s, [p.id]: { text, tag } }))
      try {
        const r = await backupProject({ root, project: p, user: { name: profile?.full_name, email: session!.user.email! }, perm, onStep: say })
        if (r.missing) bad++
        say(`Số liệu khớp với web · ${fmtQty(r.files)} ảnh (${fmtQty(r.newFiles)} mới) · thư mục ${r.folder}${r.missing ? '. Thử sao lưu lại; vẫn thiếu thì ảnh đã mất trên web' : ''}`, r.missing ? ['orange', `Thiếu ${r.missing} ảnh`] : ['green', 'Xong'])
      } catch (e: any) { bad++; say((e?.name === 'NotFoundError' ? 'thư mục đã bị xóa hoặc đổi chỗ, hãy chọn lại (F5)' : e.message), ['red', 'Lỗi']) }
    }
    setBusy(false); load()
    if (bad) message.warning(`${bad} dự án chưa sao lưu trọn vẹn, xem cột Kết quả`); else message.success('Đã sao lưu xong')
  }
  if (!list.length) return <NoProject />
  return (
    <div className="panel">
      <PageHeader title="Sao lưu về PC" sub="Chép số liệu và ảnh của dự án vào một thư mục trên máy tính. Mở lại bằng file Mo_ho_so.html, không cần mạng. Ảnh đã có không tải lại." />
      {!ok && <Alert type="warning" showIcon style={{ marginBottom: 12 }} message="Mở app bằng Chrome hoặc Edge trên máy tính để sao lưu. Điện thoại và trình duyệt này không ghi được vào thư mục." />}
      {noView.length > 0 && <Alert type="info" showIcon style={{ marginBottom: 12 }} message={`Bản sao của bạn là bản một phần, không có: ${noView.map((m) => MODULES.find((x) => x.key === m)?.label).join(', ')}.`} />}
      <HotkeyBar actions={[
        { k: 'F10', run: ok && !busy && keys.length > 0 && run, loading: busy, primary: true, label: `Sao lưu (${keys.length})`, hint: 'Sao lưu các dự án đã tích' },
        { k: 'F5', run: ok && !busy && choose, label: 'Chọn thư mục', hint: 'Nên chọn thư mục ở ổ khác ổ Windows' },
      ]} extra={<Typography.Text type="secondary" style={{ alignSelf: 'center' }}>Thư mục: <b>{dir?.name ?? 'chưa chọn'}</b></Typography.Text>} />
      <Table className="soft-select" rowKey="id" size="small" dataSource={list} pagination={false} scroll={{ x: 800 }}
        rowSelection={{ selectedRowKeys: keys, onChange: setKeys, getCheckboxProps: () => ({ disabled: busy }) }}
        columns={[
          { title: 'Mã dự án', dataIndex: 'code', render: (v, r: any) => <>{v}{!r.active && <Tag style={{ marginLeft: 6 }}>Đã xong</Tag>}</> },
          { title: 'Tên', dataIndex: 'name' },
          { title: 'Lần gần nhất', render: (_, r: any) => { const b = last[r.id]; return b ? <>{fmtDateTime(b.created_at)}<br /><Typography.Text type="secondary">{userName(b.created_by)}</Typography.Text></> : 'Chưa sao lưu' } },
          { title: 'Phạm vi', render: (_, r: any) => { const b = last[r.id]; return b && (b.is_full ? <Tag color="green">Đủ</Tag> : <Tag color="orange">Một phần</Tag>) } },
          { title: 'Kết quả', render: (_, r: any) => step[r.id] && <>{step[r.id].tag && <Tag color={step[r.id].tag![0]}>{step[r.id].tag![1]}</Tag>}{step[r.id].text}</> },
        ]} />
      <Typography.Paragraph type="secondary" style={{ margin: '8px 0 0', fontSize: 13 }}>Nên chép thêm thư mục này sang một ổ khác. Hồ sơ có thể có số liệu quỹ, chỉ để ở máy có mật khẩu.</Typography.Paragraph>
    </div>
  )
}

/** Thanh nhắc ở Tổng quan: hôm nay còn dự án đang chạy nào chưa có bản sao lưu đủ */
export function BackupReminder() {
  const { isAdmin, projects } = useApp()
  const nav = useNavigate()
  const [last, setLast] = useState<Record<string, any>>()
  useEffect(() => { if (isAdmin) lastBackups(true).then(setLast).catch(() => undefined) }, [isAdmin])
  if (!isAdmin || !last) return null
  const due = projects.filter((p) => !last[p.id] || !dayjs(last[p.id].created_at).isSame(dayjs(), 'day'))
  if (!due.length) return null
  const times = due.map((p) => last[p.id]?.created_at).filter(Boolean).sort()
  const when = times.length < due.length ? 'có dự án chưa sao lưu lần nào' : `cũ nhất ${fmtDateTime(times[0])}`
  return <Alert type="warning" showIcon style={{ marginBottom: 12 }} message={`Hôm nay chưa sao lưu ${due.length} dự án (${when})`}
    action={canWriteFolder() ? <Button size="small" onClick={() => nav('/system/backup')}>Sao lưu về PC</Button> : <span>Mở trên máy tính để sao lưu</span>} />
}
