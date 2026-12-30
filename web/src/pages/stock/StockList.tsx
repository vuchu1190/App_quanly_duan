import { useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Button, DatePicker, Dropdown, Select, Table, Typography } from 'antd'
import { PlusOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { useApp, useLookups, useYearRange } from '../../context'
import { DataTable, ExcelButton, NoProject, PageHeader, StatusTag, loadProps, FilterBar } from '../../components'
import { BulkSubmit, ImportButton, useBulkDelete } from '../../importui'
import { HotkeyBar, ROW_SELECTED_BG, RowKeyHint, editUrl, useRowKeys, useShowFilter } from '../../hotkeys'
import { stockDeleteOptions, stockPostWarnings } from '../../lib/stock'
import { useImports } from '../../imports'
import { FLOW_TYPES, STATUS, STOCK_TYPES } from '../../lib/constants'
import { fmtDate, fmtQty, toISO } from '../../lib/format'
import { sb, q, fetchAll } from '../../lib/supabase'
import { useLoad } from '../../lib/load'
import { hit } from '../../lib/text'

export default function StockList() {
  const [sp] = useSearchParams()
  const type = sp.get('type') || ''
  const { projectId, perm, isAdmin } = useApp()
  const { userName, crews, reasons, itemById, unitName, wiById, tree, itemLabel } = useLookups()
  const nav = useNavigate()
  // v3.0: lọc trong năm tài chính đang chọn (năm khác: cả năm)
  const [range, setRange, outYear] = useYearRange(() => [dayjs().startOf('month').subtract(2, 'month'), dayjs().endOf('month')])
  const [status, setStatus] = useState<string>()
  const [rows, setRows] = useState<any[]>([])
  const [selected, setSelected] = useState<any>(null)
  const [selLines, setSelLines] = useState<any[]>([])
  const [tick, setTick] = useState(0)
  const [text, setText] = useState('')
  const [showFilter, setShowFilter] = useShowFilter()
  const imp = useImports()

  const load = useLoad(projectId && (() => fetchAll(() => {
      let qq = sb.from('stock_vouchers').select('*, pos(no), stock_lines(qty, item_id)').eq('project_id', projectId).order('date', { ascending: false }).order('no', { ascending: false }).order('id')
      if (type) qq = qq.eq('type', type)
      if (range?.[0]) qq = qq.gte('date', toISO(range[0])).lte('date', toISO(range[1]))
      return qq
    })), [projectId, type, range, tick], setRows)

  const loadLines = useLoad(selected && (() => q(sb.from('stock_lines').select('*').eq('voucher_id', selected.id).order('sort'))), [selected], setSelLines)

  const data = useMemo(() => rows.filter((r) => !status || r.status === status).map((r: any): any => ({
    ...r, n: r.stock_lines.length, items: [...new Set(r.stock_lines.map((l: any) => itemById(l.item_id)?.name).filter(Boolean))].join(', '), total: r.stock_lines.reduce((s: number, l: any) => s + Number(l.qty), 0),
    ref: r.type === 'NK' ? r.pos?.no : ['XK', 'TL'].includes(r.type) ? crews.find((c) => c.id === r.crew_id)?.name : r.type === 'XH' ? reasons.find((x) => x.id === r.cancel_reason_id)?.name : r.reason,
  })).filter((r) => hit(text, r.no, r.ref, r.items, r.description)), [rows, status, text, crews, reasons, itemById])

  // v2.3: ai cũng tích được; xóa được phiếu Nháp / Đã ghi sổ / Đã hủy (DB kiểm: người lập hoặc Quản trị, tháng chưa khóa)
  const bulk = useBulkDelete('stock_vouchers', data, () => { setSelected(null); setTick((x) => x + 1) }, stockDeleteOptions(itemLabel))
  const t = STOCK_TYPES[type]
  const addTypes = (isAdmin || perm('system', 'edit') ? [...FLOW_TYPES, 'DK'] : FLOW_TYPES)
  const open = (r: any) => nav('/stock/' + r.id)
  // F4: phiếu mới cùng loại
  const create = () => { const k = type || selected?.type || 'NK'; nav(`/stock/new?type=${k}`) }
  useRowKeys(data, selected?.id, { select: setSelected, open, toggle: bulk.toggle })
  if (!projectId) return <NoProject />
  return (
    <div className="panel">
      <PageHeader title={t ? t.label : 'Tất cả phiếu kho'} sub={t ? t.flow + ' · ghi sổ ngay' : 'Mọi luân chuyển đều qua Kho dự án, 5 luồng'} extra={<>
        {perm('stock', 'edit') && !t && <Dropdown trigger={['click']} menu={{ items: addTypes.map((k) => ({ key: k, label: STOCK_TYPES[k].label })), onClick: (e) => nav('/stock/new?type=' + e.key) }}>
            <Button icon={<PlusOutlined />}>Chọn loại phiếu</Button></Dropdown>}
        {perm('stock', 'edit') && <ImportButton def={imp.stock} onDone={() => setTick((x) => x + 1)} />}
        {perm('stock', 'edit') && <BulkSubmit rows={data} rpcName="stock_action" warn={(d) => stockPostWarnings(d, itemLabel)} onDone={() => setTick((x) => x + 1)} />}
        <ExcelButton name={`phieu-kho${type ? '-' + type : ''}`} rows={data} cols={[{ title: 'Số phiếu', key: 'no' }, { title: 'Ngày', value: (r) => fmtDate(r.date) },
          { title: 'Loại', value: (r) => STOCK_TYPES[r.type].short }, { title: 'PO / Tổ đội / Lý do', key: 'ref' }, { title: 'Vật tư', key: 'items' }, { title: 'Số dòng', key: 'n' },
          { title: 'Tổng số lượng', key: 'total' }, { title: 'Trạng thái', value: (r) => STATUS[r.status].text }, { title: 'Người lập', value: (r) => userName(r.created_by) }, { title: 'Diễn giải', key: 'description' }]} />
      </>} />
      <HotkeyBar list actions={[
        { k: 'F1', run: selected && (() => open(selected)), hint: 'Mở phiếu đang chọn' },
        { k: 'F2', run: selected && (() => nav(editUrl('/stock/' + selected.id))), hint: 'Mở thẳng phiếu đang chọn ở chế độ Sửa (cả phiếu đã ghi sổ)' },
        { k: 'F4', run: perm('stock', 'edit') && create, primary: true, label: 'Tạo phiếu' },
        { k: 'F5', run: () => setShowFilter((x) => !x), label: showFilter ? 'Ẩn lọc' : 'Lọc' },
        { k: 'F8', run: (bulk.keys.length || selected) && (() => bulk.ask(bulk.keys.length ? undefined : [selected])), danger: true,
          label: bulk.keys.length ? `Xóa (${bulk.keys.length})` : undefined, hint: 'Xóa các phiếu đã tích; chưa tích thì xóa phiếu đang chọn' },
      ]} />
      <FilterBar open={showFilter} search={{ value: text, onChange: setText, placeholder: 'Tìm số phiếu, tổ đội, vật tư' }}
        note={<>Kỳ {range?.[0] ? `${fmtDate(range[0])} – ${fmtDate(range[1])}` : 'tất cả'}{status ? ` · ${STATUS[status].text}` : ''}</>}>
        <Select allowClear placeholder="Mọi trạng thái" style={{ width: 170 }} value={status} onChange={setStatus} options={Object.entries(STATUS).map(([value, s]) => ({ value, label: s.text }))} />
        <DatePicker.RangePicker format="DD/MM/YYYY" value={range} onChange={setRange} disabledDate={outYear} allowClear={false} style={{ width: 260 }} />
      </FilterBar>
      <DataTable id="stock-list" card={(r) => ({ title: r.no || 'Chưa có số', right: fmtQty(r.total), line: r.items, foot: [fmtDate(r.date), !type && STOCK_TYPES[r.type].short, r.ref].filter(Boolean).join(', '), tag: <StatusTag status={r.status} /> })} load={load} rowKey="id" size="small" dataSource={data} pagination={{ pageSize: 50 }} rowSelection={bulk.rowSelection}
        onRow={(r) => ({ onClick: () => setSelected(r), onDoubleClick: () => nav('/stock/' + r.id), style: { cursor: 'pointer', background: r.id === selected?.id ? ROW_SELECTED_BG : undefined } })}
        summary={(d: readonly any[]) => <Table.Summary.Row><Table.Summary.Cell index={0} colSpan={(bulk.rowSelection ? 8 : 7) - (type ? 1 : 0)}>Tổng đã ghi sổ (không tính phiếu Nháp, Đã hủy)</Table.Summary.Cell>
          <Table.Summary.Cell index={(bulk.rowSelection ? 8 : 7) - (type ? 1 : 0)} align="right">{fmtQty(d.reduce((s, r: any) => s + (r.status === 'posted' ? r.total : 0), 0))}</Table.Summary.Cell></Table.Summary.Row>}
        columns={[
          { title: 'Số phiếu', dataIndex: 'no', width: 130, render: (v, r) => <a onClick={() => nav('/stock/' + r.id)}>{v || <i>Nháp – chưa có số</i>}</a> },
          { title: 'Ngày', dataIndex: 'date', width: 105, render: fmtDate },
          !type && { title: 'Loại', dataIndex: 'type', render: (v) => STOCK_TYPES[v].short },
          { title: 'PO / Tổ đội / Lý do', dataIndex: 'ref', width: 160 },
          { title: 'Vật tư', dataIndex: 'items', width: 150 },
          { title: 'Diễn giải', dataIndex: 'description', width: 115 },
          { title: 'Số dòng', dataIndex: 'n', width: 88, align: 'right' },
          { title: 'Tổng SL', dataIndex: 'total', width: 100, align: 'right', render: fmtQty },
          { title: 'Trạng thái', dataIndex: 'status', width: 115, render: (v, r) => <>{<StatusTag status={v} />}{r.reject_reason && v === 'draft' && <Typography.Text type="danger"> Bị trả lại</Typography.Text>}</> },
          { title: 'Người lập', dataIndex: 'created_by', width: 115, sortValue: (r: any) => userName(r.created_by), render: userName },
        ]} />
      <RowKeyHint><span><span className="kbd">F8</span> xóa phiếu đã tích</span></RowKeyHint>
      {selected && <>
        <h2 className="block-title d-only">Dòng của phiếu {selected.no || 'nháp'}</h2>
        <Table className="d-only" {...loadProps(loadLines)} rowKey="id" size="small" dataSource={selLines} pagination={false} scroll={{ x: true }} columns={[
          { title: 'Vật tư', render: (_, l) => { const i = itemById(l.item_id); return i && `${i.code} – ${i.name}` } },
          { title: 'ĐVT', render: (_, l) => unitName(itemById(l.item_id)?.unit_id) },
          { title: 'Số lượng', dataIndex: 'qty', align: 'right', render: fmtQty },
          { title: 'Vị trí', render: (_, l) => l.zone_id && tree.path(l.zone_id) },
          { title: 'Hạng mục', render: (_, l) => wiById(l.work_item_id)?.name },
          { title: 'Ghi chú', dataIndex: 'note' },
        ]} />
      </>}
    </div>
  )
}
