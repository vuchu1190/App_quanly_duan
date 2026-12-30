import { useState } from 'react'
import { DatePicker, Select, Table } from 'antd'
import dayjs from 'dayjs'
import { useLookups } from '../../context'
import { PageHeader, loadProps } from '../../components'
import { ReportKeys } from '../../hotkeys'
import { AUDIT_TABLES as TABLES, auditAction as ACTION, auditDiff } from '../../lib/audit'
import { fmtDateTime } from '../../lib/format'
import { sb, q } from '../../lib/supabase'
import { useLoad } from '../../lib/load'
import { optFilter } from '../../lib/text'

// Nhật ký: không ai sửa hay xóa được
export default function AuditLog() {
  const [showFilter, setShowFilter] = useState(true)   // F5 hiện / ẩn bộ lọc (v3.0)
  const { userName, profiles } = useLookups()
  const [rows, setRows] = useState<any[]>([])
  const [table, setTable] = useState<string>()
  const [user, setUser] = useState<string>()
  const [range, setRange] = useState<any>([dayjs().subtract(7, 'day'), dayjs()])

  const load = useLoad(() => {
    let x = sb.from('audit_log').select('*').order('at', { ascending: false }).limit(500)
    if (table) x = x.eq('table_name', table)
    if (user) x = x.eq('user_id', user)
    if (range?.[0]) x = x.gte('at', range[0].startOf('day').toISOString()).lte('at', range[1].endOf('day').toISOString())
    return q(x)
  }, [table, user, range], setRows)

  const diff = (r: any) => {
    return <Table size="small" rowKey="k" pagination={false} dataSource={auditDiff(r)}
      columns={[{ title: 'Trường', dataIndex: 'k' }, { title: 'Giá trị cũ', dataIndex: 'o' }, { title: 'Giá trị mới', dataIndex: 'n' }]} />
  }
  return (
    <div className="panel">
      <PageHeader title="Nhật ký thao tác" sub="500 dòng mới nhất theo bộ lọc. Bấm dấu + để xem giá trị cũ và mới." />
      <ReportKeys showFilter={showFilter} setShowFilter={setShowFilter} />
      {showFilter && <div className="filters">
        <DatePicker.RangePicker format="DD/MM/YYYY" value={range} onChange={setRange} />
        <Select allowClear placeholder="Loại bản ghi" style={{ width: 180 }} value={table} onChange={setTable} options={Object.entries(TABLES).map(([value, label]) => ({ value, label }))} />
        <Select allowClear showSearch filterOption={optFilter} placeholder="Người" style={{ width: 180 }} value={user} onChange={setUser} options={profiles.map((p) => ({ value: p.id, label: p.full_name || p.email }))} />
      </div>}
      <Table {...loadProps(load)} rowKey="id" size="small" dataSource={rows} pagination={{ pageSize: 50 }} scroll={{ x: true }} expandable={{ expandedRowRender: diff }} columns={[
        { title: 'Lúc', dataIndex: 'at', render: fmtDateTime },
        { title: 'Người', dataIndex: 'user_id', render: userName },
        { title: 'Loại bản ghi', dataIndex: 'table_name', render: (v) => TABLES[v] || v },
        { title: 'Số phiếu / mã', render: (_, r) => (r.new_data || r.old_data)?.no || (r.new_data || r.old_data)?.code || '' },
        { title: 'Hành động', dataIndex: 'action', render: ACTION },
      ]} />
    </div>
  )
}
