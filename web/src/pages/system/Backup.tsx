// Lưu dữ liệu về PC (v3.2, hẹn giờ từ v3.3): mọi tài khoản, trong phạm vi dự án được làm việc và phân hệ được Xem.
// Phần chạy nằm ở backupctx.tsx. Thanh nhắc hằng ngày ở Tổng quan: chỉ Quản trị (BackupReminder).
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Alert, Button, Space, Switch, Table, Tag, TimePicker, Typography } from 'antd'
import dayjs from 'dayjs'
import { useApp, useLookups } from '../../context'
import { useBackup } from '../../backupctx'
import { NoProject } from '../../components'
import { MODULES } from '../../lib/constants'
import { fmtDateTime } from '../../lib/format'
import { FULL_MODULES, canWriteFolder, lastBackups } from '../../lib/backup'
import { HotkeyBar } from '../../hotkeys'

export default function Backup() {
  const { projects, perm } = useApp()
  const { userName } = useLookups()
  const { list, dir, step, busy, last, choose, run, auto, setAuto } = useBackup()
  const [keys, setKeys] = useState<any[]>(() => projects.map((p) => p.id))
  const ok = canWriteFolder()
  const noView = FULL_MODULES.filter((m) => !perm(m, 'view'))
  if (!list.length) return <NoProject />
  const picked = keys.filter((k) => list.some((p) => p.id === k))
  return (
    <>
      <Typography.Paragraph type="secondary">Chép số liệu và ảnh của dự án vào một thư mục trên máy tính. Mở lại bằng file Mo_ho_so.html, không cần mạng. Ảnh đã có không tải lại.</Typography.Paragraph>
      {!ok && <Alert type="warning" showIcon style={{ marginBottom: 12 }} message="Mở app bằng Chrome hoặc Edge trên máy tính để lưu. Điện thoại và trình duyệt này không ghi được vào thư mục." />}
      {noView.length > 0 && <Alert type="info" showIcon style={{ marginBottom: 12 }} message={`Bản lưu của bạn là bản một phần, không có: ${noView.map((m) => MODULES.find((x) => x.key === m)?.label).join(', ')}.`} />}
      <HotkeyBar actions={[
        { k: 'F10', run: ok && !busy && picked.length > 0 && (() => run(picked)), loading: busy, primary: true, label: `Lưu về PC (${picked.length})`, hint: 'Lưu các dự án đã tích' },
        { k: 'F5', run: ok && !busy && choose, label: 'Chọn thư mục', hint: 'Nên chọn thư mục ở ổ khác ổ Windows' },
      ]} extra={<Typography.Text type="secondary" style={{ alignSelf: 'center' }}>Thư mục: <b>{dir?.name ?? 'chưa chọn'}</b></Typography.Text>} />
      {ok && <Space wrap style={{ marginBottom: 12 }}>
        <Switch checked={auto.on} onChange={(on) => setAuto({ on, last: Date.now(), snooze: 0 })} aria-label="Tự lưu hằng ngày" />
        <span>Tự lưu hằng ngày lúc</span>
        <TimePicker format="HH:mm" allowClear={false} needConfirm={false} style={{ width: 90 }} value={dayjs(auto.time, 'HH:mm')} onChange={(t) => t && setAuto({ time: t.format('HH:mm'), last: Date.now(), snooze: 0 })} />
        <Typography.Text type="secondary">{auto.on ? 'Tới giờ, app đang mở trên máy này sẽ hiện hộp lưu dữ liệu. Máy tắt lúc đó thì lần mở app sau nhắc bù.' : 'Đang tắt'}</Typography.Text>
      </Space>}
      <Table className="soft-select" rowKey="id" size="small" dataSource={list} pagination={false} scroll={{ x: 800 }}
        rowSelection={{ selectedRowKeys: picked, onChange: setKeys, getCheckboxProps: () => ({ disabled: busy }) }}
        columns={[
          { title: 'Mã dự án', dataIndex: 'code', render: (v, r: any) => <>{v}{!r.active && <Tag style={{ marginLeft: 6 }}>Đã xong</Tag>}</> },
          { title: 'Tên', dataIndex: 'name' },
          { title: 'Lần gần nhất', render: (_, r: any) => { const b = last[r.id]; return b ? <>{fmtDateTime(b.created_at)}<br /><Typography.Text type="secondary">{userName(b.created_by)}</Typography.Text></> : 'Chưa lưu' } },
          { title: 'Phạm vi', render: (_, r: any) => { const b = last[r.id]; return b && (b.is_full ? <Tag color="green">Đủ</Tag> : <Tag color="orange">Một phần</Tag>) } },
          { title: 'Kết quả', render: (_, r: any) => step[r.id] && <>{step[r.id].tag && <Tag color={step[r.id].tag![0]}>{step[r.id].tag![1]}</Tag>}{step[r.id].text}</> },
        ]} />
      <Typography.Paragraph type="secondary" style={{ margin: '8px 0 0', fontSize: 13 }}>Nên chép thêm thư mục này sang một ổ khác. Hồ sơ có thể có số liệu quỹ, chỉ để ở máy có mật khẩu.</Typography.Paragraph>
    </>
  )
}

/** Thanh nhắc ở Tổng quan: hôm nay còn dự án đang chạy nào chưa có bản lưu đủ */
export function BackupReminder() {
  const { isAdmin, projects } = useApp()
  const { last: all } = useBackup()
  const nav = useNavigate()
  const [last, setLast] = useState<Record<string, any>>()
  useEffect(() => { if (isAdmin) lastBackups(true).then(setLast).catch(() => undefined) }, [isAdmin, all])
  if (!isAdmin || !last) return null
  const due = projects.filter((p) => !last[p.id] || !dayjs(last[p.id].created_at).isSame(dayjs(), 'day'))
  if (!due.length) return null
  const times = due.map((p) => last[p.id]?.created_at).filter(Boolean).sort()
  const when = times.length < due.length ? 'có dự án chưa lưu lần nào' : `cũ nhất ${fmtDateTime(times[0])}`
  return <Alert type="warning" showIcon style={{ marginBottom: 12 }} message={`Hôm nay chưa lưu dữ liệu ${due.length} dự án về PC (${when})`}
    action={canWriteFolder() ? <Button size="small" onClick={() => nav('/system/data')}>Lưu về PC</Button> : <span>Mở trên máy tính để lưu</span>} />
}
