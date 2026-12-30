import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { App as AntApp, Button, DatePicker, Dropdown, Select, Table, Typography } from 'antd'
import { PlusOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { useApp, useLookups, useYearRange } from '../../context'
import { ExcelButton, NoProject, PageHeader, StatusTag, DataTable } from '../../components'
import { BulkSubmit, ImportButton, useBulkDelete } from '../../importui'
import { HotkeyBar, ROW_SELECTED_BG, RowKeyHint, editUrl, useRowKeys } from '../../hotkeys'
import { stockDeleteOptions, stockPostWarnings } from '../../lib/stock'
import { useImports } from '../../imports'
import { FLOW_TYPES, STATUS, STOCK_TYPES } from '../../lib/constants'
import { fmtDate, fmtQty, toISO } from '../../lib/format'
import { sb, q, fetchAll } from '../../lib/supabase'

export default function StockList() {
  const [sp] = useSearchParams()
  const type = sp.get('type') || ''
  const { projectId, perm, isAdmin } = useApp()
  const { userName, crews, reasons, itemById, unitName, wiById, tree, itemLabel } = useLookups()
  const { message } = AntApp.useApp()
  const nav = useNavigate()
  // v3.0: lọc trong năm tài chính đang chọn (năm khác: cả năm)
  const [range, setRange, outYear] = useYearRange(() => [dayjs().startOf('month').subtract(2, 'month'), dayjs().endOf('month')])
  const [status, setStatus] = useState<string>()
  const [rows, setRows] = useState<any[]>([])
  const [selected, setSelected] = useState<any>(null)
  const [selLines, setSelLines] = useState<any[]>([])
  const [tick, setTick] = useState(0)
  const [showFilter, setShowFilter] = useState(false)
  const imp = useImports()

  useEffect(() => {
    if (!projectId) return
    fetchAll(() => {
      let qq = sb.from('stock_vouchers').select('*, pos(no), stock_lines(qty, item_id)').eq('project_id', projectId).order('date', { ascending: false }).order('no', { ascending: false }).order('id')
      if (type) qq = qq.eq('type', type)
      if (range?.[0]) qq = qq.gte('date', toISO(range[0])).lte('date', toISO(range[1]))
      return qq
    }).then(setRows).catch((e) => message.error(e.message))
  }, [projectId, type, range, tick])

  useEffect(() => {
    if (!selected) return
    q(sb.from('stock_lines').select('*').eq('voucher_id', selected.id).order('sort')).then(setSelLines)
  }, [selected])

  const data = useMemo(() => rows.filter((r) => !status || r.status === status).map((r) => ({
    ...r, n: r.stock_lines.length, items: [...new Set(r.stock_lines.map((l: any) => itemById(l.item_id)?.name).filter(Boolean))].join(', '), total: r.stock_lines.reduce((s: number, l: any) => s + Number(l.qty), 0),
    ref: r.type === 'NK' ? r.pos?.no : ['XK', 'TL'].includes(r.type) ? crews.find((c) => c.id === r.crew_id)?.name : r.type === 'XH' ? reasons.find((x) => x.id === r.cancel_reason_id)?.name : r.reason,
  })), [rows, status, crews, reasons, itemById])

  // v2.3: ai cũng tích được; xóa được phiếu Nháp / Đã ghi sổ / Đã hủy (DB kiểm: người lập hoặc Quản trị, tháng chưa khóa)
  const bulk = useBulkDelete('stock_vouchers', data, () => { setSelected(null); setTick((x) => x + 1) }, stockDeleteOptions(itemLabel))
  const t = STOCK_TYPES[type]
  const addTypes = (isAdmin || perm('system', 'edit') ? [...FLOW_TYPES, 'DK'] : FLOW_TYPES)
  const open = (r: any) => nav('/stock/' + r.id)
  // F4: phiếu mới cùng loại; đang chọn phiếu Nháp → phiếu mới là Nháp, còn lại → Ghi sổ
  const create = () => { const k = type || selected?.type || 'NK'; nav(`/stock/new?type=${k}&st=${selected?.status === 'draft' ? 'draft' : 'post'}`) }
  useRowKeys(data, selected?.id, { select: setSelected, open, toggle: bulk.toggle })
  if (!projectId) return <NoProject />
  return (
    <div className="panel">
      <PageHeader title={t ? t.label : 'Tất cả phiếu kho'} sub={t ? t.flow + (t.approval ? ' · cần Chỉ huy trưởng duyệt' : ' · ghi sổ ngay') : 'Mọi luân chuyển đều qua Kho dự án, 5 luồng'} extra={<>
        {perm('stock', 'edit') && !t && <Dropdown menu={{ items: addTypes.map((k) => ({ key: k, label: STOCK_TYPES[k].label })), onClick: (e) => nav('/stock/new?type=' + e.key) }}>
            <Button icon={<PlusOutlined />}>Tạo phiếu loại…</Button></Dropdown>}
        {perm('stock', 'edit') && <ImportButton def={imp.stock} onDone={() => setTick((x) => x + 1)} />}
        {perm('stock', 'edit') && <BulkSubmit rows={data} rpcName="stock_action" warn={(d) => stockPostWarnings(d, itemLabel)} onDone={() => setTick((x) => x + 1)} />}
        <ExcelButton name={`phieu-kho${type ? '-' + type : ''}`} rows={data} cols={[{ title: 'Số phiếu', key: 'no' }, { title: 'Ngày', value: (r) => fmtDate(r.date) },
          { title: 'Loại', value: (r) => STOCK_TYPES[r.type].short }, { title: 'PO / Tổ đội / Lý do', key: 'ref' }, { title: 'Vật tư', key: 'items' }, { title: 'Số dòng', key: 'n' },
          { title: 'Tổng số lượng', key: 'total' }, { title: 'Trạng thái', value: (r) => STATUS[r.status].text }, { title: 'Người lập', value: (r) => userName(r.created_by) }, { title: 'Diễn giải', key: 'description' }]} />
      </>} />
      <HotkeyBar actions={[
        { k: 'F1', run: selected && (() => open(selected)), hint: 'Mở phiếu đang chọn' },
        { k: 'F2', run: selected && (() => nav(editUrl('/stock/' + selected.id))), hint: 'Mở thẳng phiếu đang chọn ở chế độ Sửa (cả phiếu đã ghi sổ)' },
        { k: 'F3', disabled: true, hint: 'Dùng trong form phiếu' },
        { k: 'F4', run: perm('stock', 'edit') && create, primary: true },
        { k: 'F5', run: () => setShowFilter((x) => !x) },
        { k: 'F8', run: (bulk.keys.length || selected) && (() => bulk.ask(bulk.keys.length ? undefined : [selected])), danger: true,
          label: bulk.keys.length ? `Xóa (${bulk.keys.length})` : undefined, hint: 'Xóa các phiếu đã tích; chưa tích thì xóa phiếu đang chọn' },
      ]} />
      {showFilter ? <div className="filters">
        <DatePicker.RangePicker format="DD/MM/YYYY" value={range} onChange={setRange} disabledDate={outYear} allowClear={false} />
        <Select allowClear placeholder="Trạng thái" style={{ width: 140 }} value={status} onChange={setStatus} options={Object.entries(STATUS).map(([value, s]) => ({ value, label: s.text }))} />
      </div> : <Typography.Text type="secondary" style={{ display: 'block', marginBottom: 8, fontSize: 13 }}>
        Kỳ {range?.[0] ? `${fmtDate(range[0])} – ${fmtDate(range[1])}` : 'tất cả'}{status ? ` · ${STATUS[status].text}` : ''} · bấm F5 để lọc
      </Typography.Text>}
      <DataTable id="stock-list" rowKey="id" size="small" dataSource={data} pagination={{ pageSize: 50 }} rowSelection={bulk.rowSelection}
        onRow={(r) => ({ onClick: () => setSelected(r), onDoubleClick: () => nav('/stock/' + r.id), style: { cursor: 'pointer', background: r.id === selected?.id ? ROW_SELECTED_BG : undefined } })}
        summary={(d: readonly any[]) => <Table.Summary.Row><Table.Summary.Cell index={0} colSpan={(bulk.rowSelection ? 8 : 7) - (type ? 1 : 0)}>Tổng đã ghi sổ (không tính phiếu Nháp, Đã hủy)</Table.Summary.Cell>
          <Table.Summary.Cell index={(bulk.rowSelection ? 8 : 7) - (type ? 1 : 0)} align="right">{fmtQty(d.reduce((s, r: any) => s + (r.status === 'posted' ? r.total : 0), 0))}</Table.Summary.Cell></Table.Summary.Row>}
        columns={[
          { title: 'Số phiếu', dataIndex: 'no', render: (v, r) => <a onClick={() => nav('/stock/' + r.id)}>{v || <i>Nháp – chưa có số</i>}</a> },
          { title: 'Ngày', dataIndex: 'date', render: fmtDate },
          !type && { title: 'Loại', dataIndex: 'type', render: (v) => STOCK_TYPES[v].short },
          { title: 'PO / Tổ đội / Lý do', dataIndex: 'ref' },
          { title: 'Vật tư', dataIndex: 'items', width: 200 },
          { title: 'Diễn giải', dataIndex: 'description', width: 180 },
          { title: 'Số dòng', dataIndex: 'n', width: 90, align: 'right' },
          { title: 'Tổng SL', dataIndex: 'total', align: 'right', render: fmtQty },
          { title: 'Trạng thái', dataIndex: 'status', render: (v, r) => <>{<StatusTag status={v} />}{r.reject_reason && v === 'draft' && <Typography.Text type="danger"> Bị trả lại</Typography.Text>}</> },
          { title: 'Người lập', dataIndex: 'created_by', sortValue: (r: any) => userName(r.created_by), render: userName },
        ]} />
      <RowKeyHint><span><span className="kbd">F8</span> xóa phiếu đã tích</span></RowKeyHint>
      {selected && <>
        <Typography.Title level={5} style={{ marginTop: 12 }}>Dòng của phiếu {selected.no || 'nháp'}</Typography.Title>
        <Table rowKey="id" size="small" dataSource={selLines} pagination={false} scroll={{ x: true }} columns={[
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
