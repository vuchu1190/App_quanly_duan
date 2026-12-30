import { useState } from 'react'
import { App as AntApp, Button, Input, Table, Tag } from 'antd'
import dayjs from 'dayjs'
import { useApp, useLookups } from '../../context'
import { NoProject, PageHeader } from '../../components'
import { fmtDateTime } from '../../lib/format'
import { rpc, sb, q } from '../../lib/supabase'
import { HotkeyBar, ROW_SELECTED_BG, useRowKeys } from '../../hotkeys'
import { useLoad } from '../../lib/load'

export default function Locks() {
  const { projectId, project, perm, year } = useApp()
  const canLock = perm('lock', 'edit')
  const { userName } = useLookups()
  const { message, modal } = AntApp.useApp()
  const [locks, setLocks] = useState<any[]>([])
  const [sel, setSel] = useState<string>()
  const load = useLoad(projectId && (() => q(sb.from('period_locks').select('*').eq('project_id', projectId))), [projectId], setLocks)

  // v3.0: 12 tháng của năm tài chính đang chọn
  const months = new Set<string>()
  for (let i = 1; i <= 12; i++) months.add(`${year}-${String(i).padStart(2, '0')}-01`)
  const rows = [...months].sort().reverse().map((m) => ({ id: m, month: m, ...(locks.find((l) => l.month === m) || { locked: false }) }))

  const doLock = (m: string, lock: boolean) => {
    let note = ''
    modal.confirm({
      title: lock ? `Khóa sổ tháng ${dayjs(m).format('MM/YYYY')}?` : `Mở khóa tháng ${dayjs(m).format('MM/YYYY')}`,
      content: lock ? 'Sau khi khóa, không ai tạo hay sửa phiếu có ngày trong tháng này.' : <Input.TextArea placeholder="Lý do mở khóa (bắt buộc)" onChange={(e) => { note = e.target.value }} />,
      okText: 'Đồng ý', cancelText: 'Thôi',
      onOk: async () => { try { await rpc('lock_period', { p_project: projectId, p_month: m, p_lock: lock, p_note: note || null }); message.success('Xong'); load.retry() } catch (e: any) { message.error(e.message) } },
    })
  }
  const cur = rows.find((r) => r.month === sel)
  const flip = (r: any) => doLock(r.month, !r.locked)
  useRowKeys(rows, sel, { select: (r) => setSel(r.month), open: (r) => canLock && flip(r) })
  if (!perm('lock', 'view')) return null
  if (!projectId) return <NoProject />
  return (
    <div className="panel">
      <PageHeader title="Khóa sổ" sub={`${project?.name} · Khóa tháng: app kiểm tra còn phiếu Nháp trong tháng không`} />
      <HotkeyBar list actions={[{ k: 'F10', show: true, run: canLock && cur && (() => flip(cur)), primary: true, label: cur?.locked ? 'Mở khóa sổ' : 'Khóa sổ',
        hint: cur ? `Đổi trạng thái tháng ${dayjs(cur.month).format('MM/YYYY')}` : 'Chọn một tháng trước (bấm vào dòng hoặc ↑ ↓)' }]}
        extra={<span className="key-hint" style={{ marginTop: 0, alignSelf: 'center' }}><span><span className="kbd">↑</span> <span className="kbd">↓</span> chọn tháng</span><span><span className="kbd">F10</span> / <span className="kbd">Enter</span> khóa ↔ mở</span></span>} />
      <Table loading={{ spinning: load.loading, delay: 200 }} rowKey="month" size="small" dataSource={rows} pagination={false}
        onRow={(r: any) => ({ onClick: () => setSel(r.month), style: { cursor: 'pointer', background: r.month === sel ? ROW_SELECTED_BG : undefined } })} columns={[
        { title: 'Tháng', dataIndex: 'month', render: (v) => dayjs(v).format('MM/YYYY') },
        { title: 'Trạng thái', dataIndex: 'locked', render: (v) => v ? <Tag color="red">Đã khóa</Tag> : <Tag>Mở</Tag> },
        { title: 'Ghi chú', dataIndex: 'note' },
        { title: 'Người cập nhật', dataIndex: 'updated_by', render: userName },
        { title: 'Lúc', dataIndex: 'updated_at', render: fmtDateTime },
        { title: '', render: (_, r: any) => !canLock ? null : r.locked ? <Button size="small" onClick={() => doLock(r.month, false)}>Mở khóa</Button> : <Button size="small" danger onClick={() => doLock(r.month, true)}>Khóa sổ</Button> },
      ]} />
    </div>
  )
}
