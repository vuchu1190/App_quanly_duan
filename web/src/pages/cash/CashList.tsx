import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { App as AntApp, Button, DatePicker, Input, Select, TreeSelect } from 'antd'
import dayjs from 'dayjs'
import { outsideYear, useApp, useLookups, useYearRange } from '../../context'
import { ExcelButton, NoProject, PageHeader, StatusTag, DataTable, FilterBar, Stats } from '../../components'
import { BulkEditModal, BulkSubmit, ImportButton, useBulkDelete } from '../../importui'
import { HotkeyBar, ROW_SELECTED_BG, RowKeyHint, editUrl, useRowKeys, useShowFilter } from '../../hotkeys'
import { useImports } from '../../imports'
import { STATUS, CASH_TYPES, cashSigned } from '../../lib/constants'
import { fmtDate, fmtMoney, toISO } from '../../lib/format'
import { sb, fetchAll } from '../../lib/supabase'
import { cashDeleteOptions, expenseTree } from '../../lib/cash'
import { useLoad } from '../../lib/load'
import { optFilter } from '../../lib/text'

export default function CashList() {
  const { projectId, perm, year } = useApp()
  const { expenseCats, userName } = useLookups()
  const { message } = AntApp.useApp()
  const nav = useNavigate()
  const [rows, setRows] = useState<any[]>([])
  const [balance, setBalance] = useState(0)
  // v3.0: lọc trong năm tài chính đang chọn (năm khác: cả năm)
  const [range, setRange, outYear] = useYearRange(() => [dayjs().startOf('month'), dayjs().endOf('month')])
  const [type, setType] = useState<string>()
  const [cat, setCat] = useState<string>()
  const [status, setStatus] = useState<string>()
  const [tick, setTick] = useState(0)
  const [sel, setSel] = useState<any>(null)
  const [showFilter, setShowFilter] = useShowFilter()
  const [editRows, setEditRows] = useState<any[] | null>(null)
  const imp = useImports()

  const load = useLoad(projectId && (() => fetchAll(() => {
      let qq = sb.from('cash_vouchers').select('*').eq('project_id', projectId).order('date', { ascending: false }).order('no', { ascending: false }).order('id')
      if (range?.[0]) qq = qq.gte('date', toISO(range[0])).lte('date', toISO(range[1]))
      return qq
    })), [projectId, range, tick], setRows)
  // Tồn quỹ đến cuối năm đang chọn (năm hiện tại: đến hôm nay) – cộng dồn từ phiếu đầu tiên, gồm số dư đầu kỳ
  useLoad(projectId && (() => fetchAll(() => sb.from('cash_vouchers').select('id, type, amount').eq('project_id', projectId).eq('status', 'posted').lte('date', `${year}-12-31`).order('id'))), [projectId, tick, year],
    (r: any[]) => setBalance(r.reduce((s, x) => s + cashSigned(x), 0)))

  const catName = (id: string) => expenseCats.find((c) => c.id === id)?.name
  const data = useMemo(() => rows.filter((r) => (!type || r.type === type) && (!cat || r.expense_category_id === cat || expenseCats.find((c) => c.id === r.expense_category_id)?.parent_id === cat) && (!status || r.status === status)), [rows, type, cat, status, expenseCats])
  const posted = data.filter((r) => r.status === 'posted')
  const tThu = posted.filter((r) => r.type === 'PT').reduce((s, r) => s + Number(r.amount), 0)
  const tChi = posted.filter((r) => r.type === 'PC').reduce((s, r) => s + Number(r.amount), 0)

  // v3.1: tích chọn được mọi phiếu (Nháp, Đã ghi sổ, Đã hủy) – F2 sửa nhiều, F8 xóa nhiều
  const bulk = useBulkDelete('cash_vouchers', data, () => { setSel(null); setTick((x) => x + 1) }, cashDeleteOptions)
  const ticked = data.filter((r) => bulk.keys.includes(r.id))
  // Sửa nhiều: bỏ qua phiếu Đã hủy và Số dư đầu kỳ (sửa ở Hệ thống → Số dư đầu kỳ)
  const openBulkEdit = () => {
    const ok = ticked.filter((r) => r.status !== 'cancelled' && r.type !== 'DK')
    if (ok.length < ticked.length) message.info(`Bỏ qua ${ticked.length - ok.length} phiếu Đã hủy / Số dư đầu kỳ (không sửa hàng loạt được)`)
    if (ok.length) setEditRows(ok)
  }
  const open = (r: any) => nav('/cash/' + r.id)
  useRowKeys(data, sel?.id, { select: setSel, open, toggle: bulk.toggle })
  const newType = sel?.type === 'PT' ? 'PT' : 'PC', other = newType === 'PT' ? 'PC' : 'PT'
  const create = (k: string) => nav('/cash/new?type=' + k)
  if (!projectId) return <NoProject />
  return (
    <div className="panel">
      <PageHeader title="Quỹ tiền mặt" sub="Quỹ của Ban chỉ huy dự án" help="Mỗi dự án một quỹ. Quỹ được phép âm, app cảnh báo trước khi ghi sổ. Số dư đầu kỳ nhập ở Hệ thống → Số dư đầu kỳ." extra={<>
        {perm('cash', 'edit') && <><ImportButton def={imp.cash} onDone={() => setTick((x) => x + 1)} />
          <BulkSubmit rows={data} rpcName="cash_action" onDone={() => setTick((x) => x + 1)} /></>}
        <Button onClick={() => nav('/reports/cash')}>Sổ quỹ</Button>
        <ExcelButton name="phieu-thu-chi" rows={data} cols={[{ title: 'Số phiếu', key: 'no' }, { title: 'Ngày', value: (r) => fmtDate(r.date) }, { title: 'Loại', value: (r) => CASH_TYPES[r.type]?.short ?? r.type },
          { title: 'Người nộp / nhận', key: 'person' }, { title: 'Lý do', key: 'reason' }, { title: 'Danh mục chi phí', value: (r) => catName(r.expense_category_id) },
          { title: 'Số tiền', value: (r) => Number(r.amount) }, { title: 'Trạng thái', value: (r) => STATUS[r.status].text }]} />
      </>} />
      <HotkeyBar list actions={[
        { k: 'F1', run: sel && (() => open(sel)) },
        ticked.length ? { k: 'F2', run: perm('cash', 'edit') && openBulkEdit, label: `Sửa (${ticked.length})`, hint: 'Sửa hàng loạt các phiếu đã tích: Ngày, Người nộp / nhận, Lý do, Danh mục chi phí' }
          : { k: 'F2', run: sel && (() => nav(editUrl('/cash/' + sel.id))), hint: 'Mở thẳng phiếu đang chọn ở chế độ Sửa (tích nhiều phiếu: sửa hàng loạt)' },
        { k: 'F4', run: perm('cash', 'edit') && (() => create(newType)), primary: true, label: newType === 'PT' ? 'Tạo phiếu thu' : 'Tạo phiếu chi', hint: 'Cùng loại với phiếu đang chọn (mặc định phiếu chi)' },
        { k: 'F5', run: () => setShowFilter((x) => !x), label: showFilter ? 'Ẩn lọc' : 'Lọc' },
        { k: 'F8', run: (bulk.keys.length || sel) && (() => bulk.ask(bulk.keys.length ? undefined : [sel])), danger: true, label: bulk.keys.length ? `Xóa (${bulk.keys.length})` : undefined, hint: 'Xóa các phiếu đã tích (chưa tích: phiếu đang chọn). Phiếu Đã ghi sổ cần quyền Xóa ở Quỹ tiền mặt' },
      ]} buttons={perm('cash', 'edit') && <Button onClick={() => create(other)}>{other === 'PT' ? 'Tạo phiếu thu' : 'Tạo phiếu chi'}</Button>} />
      <Stats items={[{ label: 'Tồn quỹ hiện tại', value: fmtMoney(balance) + ' đ', bad: balance < 0 }, { label: 'Tổng thu trong kỳ', value: fmtMoney(tThu) + ' đ', note: 'Phiếu đã ghi sổ' }, { label: 'Tổng chi trong kỳ', value: fmtMoney(tChi) + ' đ', note: 'Phiếu đã ghi sổ' }]} />
      <FilterBar open={showFilter} note={<>Kỳ {range?.[0] ? `${fmtDate(range[0])} – ${fmtDate(range[1])}` : 'tất cả'}</>}>
        <Select allowClear placeholder="Thu và chi" style={{ width: 140 }} value={type} onChange={setType} options={Object.entries(CASH_TYPES).map(([value, t]) => ({ value, label: t.short }))} />
        <Select allowClear placeholder="Mọi danh mục chi phí" style={{ width: 220 }} value={cat} onChange={setCat} options={expenseCats.map((c) => ({ value: c.id, label: (c.parent_id ? '— ' : '') + c.name }))} />
        <Select allowClear placeholder="Mọi trạng thái" style={{ width: 170 }} value={status} onChange={setStatus} options={Object.entries(STATUS).map(([value, s]) => ({ value, label: s.text }))} />
        <DatePicker.RangePicker format="DD/MM/YYYY" value={range} onChange={setRange} disabledDate={outYear} allowClear={false} style={{ width: 260 }} />
      </FilterBar>
      <DataTable id="cash-list-1" card={(r) => ({ title: r.no || 'Chưa có số', right: (r.type === 'PC' ? '−' : '') + fmtMoney(r.amount) + ' đ', line: r.reason, foot: [fmtDate(r.date), r.person].filter(Boolean).join(', '), tag: <StatusTag status={r.status} /> })} load={load} rowKey="id" size="small" dataSource={data} pagination={{ pageSize: 50 }} rowSelection={bulk.rowSelection}
        onRow={(r) => ({ onClick: () => setSel(r), onDoubleClick: () => open(r), style: { cursor: 'pointer', background: r.id === sel?.id ? ROW_SELECTED_BG : undefined } })}
        columns={[
          { title: 'Số phiếu', dataIndex: 'no', render: (v, r) => <a onClick={() => nav('/cash/' + r.id)}>{v}</a> },
          { title: 'Ngày', dataIndex: 'date', render: fmtDate },
          { title: 'Loại', dataIndex: 'type', render: (v) => CASH_TYPES[v]?.short ?? v },
          { title: 'Người nộp / nhận', dataIndex: 'person' },
          { title: 'Lý do', dataIndex: 'reason' },
          { title: 'Danh mục chi phí', dataIndex: 'expense_category_id', render: catName },
          { title: 'Số tiền', dataIndex: 'amount', align: 'right', render: (v, r) => <span style={{ color: r.type === 'PC' ? '#a3221b' : undefined }}>{fmtMoney(v)}</span> },
          { title: 'Trạng thái', dataIndex: 'status', render: (v) => <StatusTag status={v} /> },
          { title: 'Người lập', dataIndex: 'created_by', sortValue: (r: any) => userName(r.created_by), render: userName },
        ]} />
      <RowKeyHint />
      {editRows && <BulkEditModal kind="cash" rows={editRows} onClose={(done) => { setEditRows(null); if (done) { bulk.clear(); setTick((x) => x + 1) } }} fields={[
        { key: 'date', label: 'Ngày', input: <DatePicker format="DD/MM/YYYY" style={{ width: '100%' }} disabledDate={outsideYear(year)} />, toHeader: (v) => ({ date: toISO(v) }) },
        { key: 'person', label: 'Người nộp / nhận', input: <Input /> },
        { key: 'reason', label: 'Lý do', input: <Input /> },
        { key: 'expense_category_id', label: 'Danh mục chi phí (chỉ áp cho phiếu chi)', applies: (r) => r.type === 'PC',
          input: <TreeSelect treeData={expenseTree(expenseCats)} treeDefaultExpandAll showSearch filterTreeNode={optFilter} style={{ width: '100%' }} /> },
      ]} />}
    </div>
  )
}
