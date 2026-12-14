import { useEffect, useState } from 'react'
import { App as AntApp, DatePicker, Select, Table } from 'antd'
import dayjs from 'dayjs'
import { useLookups } from '../../context'
import { PageHeader } from '../../components'
import { ReportKeys } from '../../hotkeys'
import { STATUS } from '../../lib/constants'
import { fmtDateTime } from '../../lib/format'
import { sb, q } from '../../lib/supabase'

const TABLES: Record<string, string> = {
  stock_vouchers: 'Phiếu kho', stock_lines: 'Dòng phiếu kho', pos: 'PO', po_lines: 'Dòng PO', cash_vouchers: 'Phiếu thu / chi',
  asset_vouchers: 'Phiếu CCDC', asset_voucher_lines: 'Dòng phiếu CCDC', assets: 'Thẻ CCDC / tài sản', items: 'Danh mục vật tư',
  projects: 'Dự án', zones: 'Vị trí', work_items: 'Hạng mục', project_roles: 'Vai trò (cũ)', user_perms: 'Phân quyền', user_projects: 'Dự án được làm việc', numbering_settings: 'Quy tắc số phiếu', profiles: 'Người dùng', period_locks: 'Khóa sổ', auth_users: 'Tài khoản',
  units: 'Đơn vị tính', crews: 'Tổ đội', cancel_reasons: 'Lý do hủy', expense_categories: 'Danh mục chi phí', warehouses: 'Kho',
}
const ACTION = (a: string) => {
  if (a === 'insert') return 'Tạo'
  if (a === 'update') return 'Sửa'
  if (a === 'delete') return 'Xóa'
  if (a === 'create_user') return 'Tạo tài khoản'
  if (a === 'reset_password') return 'Đặt lại mật khẩu'
  if (a === 'renumber') return 'Đánh lại số phiếu'
  const [, from, to] = a.match(/status:(\w*)>(\w*)/) || []
  if (to === 'posted') return 'Ghi sổ'
  if (to === 'pending') return 'Gửi duyệt'
  if (to === 'cancelled') return 'Hủy'
  if (from === 'posted' && to === 'draft') return 'Bỏ ghi sổ'
  if (from === 'pending' && to === 'draft') return 'Trả lại / rút lại'
  return `${STATUS[from]?.text ?? from} → ${STATUS[to]?.text ?? to}`
}

// Nhật ký: không ai sửa hay xóa được
export default function AuditLog() {
  const [showFilter, setShowFilter] = useState(true)   // F5 hiện / ẩn bộ lọc (v3.0)
  const { userName, profiles } = useLookups()
  const { message } = AntApp.useApp()
  const [rows, setRows] = useState<any[]>([])
  const [table, setTable] = useState<string>()
  const [user, setUser] = useState<string>()
  const [range, setRange] = useState<any>([dayjs().subtract(7, 'day'), dayjs()])

  useEffect(() => {
    let x = sb.from('audit_log').select('*').order('at', { ascending: false }).limit(500)
    if (table) x = x.eq('table_name', table)
    if (user) x = x.eq('user_id', user)
    if (range?.[0]) x = x.gte('at', range[0].startOf('day').toISOString()).lte('at', range[1].endOf('day').toISOString())
    q(x).then(setRows).catch((e) => message.error(e.message))
  }, [table, user, range])

  const diff = (r: any) => {
    const o = r.old_data || {}, n = r.new_data || {}
    const keys = [...new Set([...Object.keys(o), ...Object.keys(n)])].filter((k) => !['updated_at', 'updated_by'].includes(k) && JSON.stringify(o[k]) !== JSON.stringify(n[k]))
    return <Table size="small" rowKey="k" pagination={false} dataSource={keys.map((k) => ({ k, o: JSON.stringify(o[k] ?? ''), n: JSON.stringify(n[k] ?? '') }))}
      columns={[{ title: 'Trường', dataIndex: 'k' }, { title: 'Giá trị cũ', dataIndex: 'o' }, { title: 'Giá trị mới', dataIndex: 'n' }]} />
  }
  return (
    <div className="panel">
      <PageHeader title="Nhật ký thao tác" sub="500 dòng mới nhất theo bộ lọc. Bấm dấu + để xem giá trị cũ và mới." />
      <ReportKeys showFilter={showFilter} setShowFilter={setShowFilter} />
      {showFilter && <div className="filters">
        <DatePicker.RangePicker format="DD/MM/YYYY" value={range} onChange={setRange} />
        <Select allowClear placeholder="Loại bản ghi" style={{ width: 180 }} value={table} onChange={setTable} options={Object.entries(TABLES).map(([value, label]) => ({ value, label }))} />
        <Select allowClear showSearch optionFilterProp="label" placeholder="Người" style={{ width: 180 }} value={user} onChange={setUser} options={profiles.map((p) => ({ value: p.id, label: p.full_name || p.email }))} />
      </div>}
      <Table rowKey="id" size="small" dataSource={rows} pagination={{ pageSize: 50 }} scroll={{ x: true }} expandable={{ expandedRowRender: diff }} columns={[
        { title: 'Lúc', dataIndex: 'at', render: fmtDateTime },
        { title: 'Người', dataIndex: 'user_id', render: userName },
        { title: 'Loại bản ghi', dataIndex: 'table_name', render: (v) => TABLES[v] || v },
        { title: 'Số phiếu / mã', render: (_, r) => (r.new_data || r.old_data)?.no || (r.new_data || r.old_data)?.code || '' },
        { title: 'Hành động', dataIndex: 'action', render: ACTION },
      ]} />
    </div>
  )
}
