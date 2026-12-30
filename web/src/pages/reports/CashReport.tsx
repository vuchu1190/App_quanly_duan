import { useEffect, useMemo, useState } from 'react'
import { App as AntApp, DatePicker, Table, Tabs } from 'antd'
import dayjs from 'dayjs'
import { cashSigned } from '../../lib/constants'
import { byCashOrder } from '../../lib/cash'
import { ReportKeys } from '../../hotkeys'
import { useApp, useLookups, useYearRange } from '../../context'
import { ExcelButton, NoProject, PageHeader, DataTable } from '../../components'
import { fmtDate, fmtMoney, toISO } from '../../lib/format'
import { fetchAll, sb } from '../../lib/supabase'

// Sổ quỹ tiền mặt (tồn đầu + thu − chi, lũy kế từng dòng) và chi phí theo danh mục
export default function CashReport() {
  const [showFilter, setShowFilter] = useState(true)   // F5 hiện / ẩn bộ lọc (v3.0)
  const { projectId, project } = useApp()
  const { expenseCats } = useLookups()
  const { message } = AntApp.useApp()
  // v3.0: lọc trong năm tài chính đang chọn (năm khác: cả năm)
  const [range, setRange, outYear] = useYearRange(() => [dayjs().startOf('month'), dayjs()])
  const [rows, setRows] = useState<any[]>([])
  const from = toISO(range?.[0]) || '1900-01-01', to = toISO(range?.[1]) || '2999-12-31'

  useEffect(() => {
    if (!projectId) return
    fetchAll(() => sb.from('cash_vouchers').select('*').eq('project_id', projectId).eq('status', 'posted').lte('date', to).order('date').order('no').order('id'))
      .then((r) => setRows(r.sort(byCashOrder))).catch((e) => message.error(e.message))
  }, [projectId, to])

  const book = useMemo(() => {
    let bal = rows.filter((r) => r.date < from).reduce((s, r) => s + cashSigned(r), 0)
    const out: any[] = [{ key: 'open', date: from, label: 'Tồn quỹ đầu kỳ', bal }]
    // Số dư đầu kỳ quỹ (DK) ghi ở cột thu (âm được)
    rows.filter((r) => r.date >= from).forEach((r) => { bal += cashSigned(r); out.push({ key: r.id, date: r.date, noThu: r.type !== 'PC' ? r.no : '', noChi: r.type === 'PC' ? r.no : '', label: r.type === 'DK' ? r.reason : `${r.reason} (${r.person})`, thu: r.type !== 'PC' ? Number(r.amount) : null, chi: r.type === 'PC' ? Number(r.amount) : null, bal }) })
    return out
  }, [rows, from])
  const tThu = book.reduce((s, r) => s + (r.thu || 0), 0), tChi = book.reduce((s, r) => s + (r.chi || 0), 0)

  const cost = useMemo(() => {
    const pc = rows.filter((r) => r.type === 'PC' && r.date >= from)
    const total = pc.reduce((s, r) => s + Number(r.amount), 0)
    const g = new Map<string, any>()
    pc.forEach((r) => { const c = expenseCats.find((x) => x.id === r.expense_category_id); const parent = c?.parent_id ? expenseCats.find((x) => x.id === c.parent_id) : c
      const k = c?.id || '-'; const x = g.get(k) || { key: k, group: parent?.name, name: c?.name, n: 0, amount: 0 }; x.n++; x.amount += Number(r.amount); g.set(k, x) })
    return [...g.values()].map((x) => ({ ...x, share: total ? (x.amount / total) * 100 : 0 })).sort((a, b) => b.amount - a.amount)
  }, [rows, from, expenseCats])

  if (!projectId) return <NoProject />
  return (
    <div className="panel">
      <PageHeader title="Sổ quỹ & chi phí theo danh mục" sub={project?.name} />
      <ReportKeys showFilter={showFilter} setShowFilter={setShowFilter} />
      {showFilter && <div className="filters"><DatePicker.RangePicker format="DD/MM/YYYY" value={range} onChange={setRange} disabledDate={outYear} allowClear={false} /></div>}
      <Tabs items={[
        { key: 'book', label: 'Sổ quỹ tiền mặt', children: <>
          <div style={{ marginBottom: 8 }}><ExcelButton name={`so-quy-${project?.code}-${from}-${to}`} rows={book} cols={[{ title: 'Ngày', value: (r) => fmtDate(r.date) },
            { title: 'Số phiếu thu', key: 'noThu' }, { title: 'Số phiếu chi', key: 'noChi' }, { title: 'Diễn giải', key: 'label' }, { title: 'Thu', key: 'thu' }, { title: 'Chi', key: 'chi' }, { title: 'Tồn', key: 'bal' }]} /></div>
          <DataTable id="cash-report-1" rowKey="key" size="small" dataSource={book} pagination={false} scroll={{ x: true }}
            summary={() => <Table.Summary.Row><Table.Summary.Cell index={0} colSpan={4}>Cộng phát sinh</Table.Summary.Cell><Table.Summary.Cell index={4} align="right">{fmtMoney(tThu)}</Table.Summary.Cell>
              <Table.Summary.Cell index={5} align="right">{fmtMoney(tChi)}</Table.Summary.Cell><Table.Summary.Cell index={6} align="right">{fmtMoney(book[book.length - 1]?.bal)}</Table.Summary.Cell></Table.Summary.Row>}
            columns={[{ title: 'Ngày', dataIndex: 'date', render: fmtDate }, { title: 'Số PT', dataIndex: 'noThu' }, { title: 'Số PC', dataIndex: 'noChi' }, { title: 'Diễn giải', dataIndex: 'label' },
              { title: 'Thu', dataIndex: 'thu', align: 'right', render: fmtMoney }, { title: 'Chi', dataIndex: 'chi', align: 'right', render: fmtMoney }, { title: 'Tồn', dataIndex: 'bal', align: 'right', render: (v) => <b>{fmtMoney(v)}</b> }]} />
        </> },
        { key: 'cost', label: 'Chi phí theo danh mục', children: <>
          <div style={{ marginBottom: 8 }}><ExcelButton name={`chi-phi-${project?.code}-${from}-${to}`} rows={cost} cols={[{ title: 'Nhóm', key: 'group' }, { title: 'Danh mục', key: 'name' }, { title: 'Số phiếu', key: 'n' }, { title: 'Số tiền', key: 'amount' }, { title: 'Tỷ trọng %', value: (r) => r.share.toFixed(1) }]} /></div>
          <DataTable id="cash-report-2" rowKey="key" size="small" dataSource={cost} pagination={false} columns={[{ title: 'Nhóm', dataIndex: 'group' }, { title: 'Danh mục', dataIndex: 'name' }, { title: 'Số phiếu', dataIndex: 'n', align: 'right' },
            { title: 'Số tiền', dataIndex: 'amount', align: 'right', render: fmtMoney }, { title: 'Tỷ trọng', dataIndex: 'share', align: 'right', render: (v) => v.toFixed(1) + '%' }]} />
        </> },
      ]} />
    </div>
  )
}
