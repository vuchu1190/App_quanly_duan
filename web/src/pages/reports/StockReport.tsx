import { useEffect, useMemo, useState } from 'react'
import { App as AntApp, DatePicker, Drawer, Input, Select, Typography } from 'antd'
import dayjs from 'dayjs'
import { ROW_SELECTED_BG, ReportKeys, useRowKeys } from '../../hotkeys'
import { useApp, useLookups, useYearRange } from '../../context'
import { ExcelButton, NoProject, PageHeader, DataTable } from '../../components'
import { ITEM_CATS, STOCK_TYPES } from '../../lib/constants'
import { fmtDate, fmtQty, toISO } from '../../lib/format'
import { fetchAll, sb } from '../../lib/supabase'

// Tồn kho dự án + nhập xuất tồn theo kỳ; bấm vật tư mở thẻ kho
export default function StockReport() {
  const [showFilter, setShowFilter] = useState(true)   // F5 hiện / ẩn bộ lọc (v3.0)
  const { projectId, project } = useApp()
  const { itemById, unitName, crews, zoneById } = useLookups()
  const { message } = AntApp.useApp()
  // v3.0: lọc trong năm tài chính đang chọn (năm khác: cả năm)
  const [range, setRange, outYear] = useYearRange(() => [dayjs().startOf('month'), dayjs()])
  const [cat, setCat] = useState<string>()
  const [text, setText] = useState('')
  const [moves, setMoves] = useState<any[]>([])
  const [card, setCard] = useState<string | null>(null)
  const [sel, setSel] = useState<string | null>(null)   // vật tư đang chọn: ↑ ↓ chọn, Enter / F1 mở thẻ kho
  const from = toISO(range?.[0]) || '1900-01-01', to = toISO(range?.[1]) || '2999-12-31'

  useEffect(() => {
    if (!project?.warehouse_id) return
    fetchAll(() => sb.from('stock_moves').select('*').eq('warehouse_id', project.warehouse_id).lte('date', to).order('date').order('no'))
      .then(setMoves).catch((e) => message.error(e.message))
  }, [project?.warehouse_id, to])

  const rows = useMemo(() => {
    const m = new Map<string, any>()
    for (const x of moves) {
      const r = m.get(x.item_id) || { item_id: x.item_id, open: 0, NK: 0, TL: 0, XK: 0, TT: 0, XH: 0, close: 0 }
      const q = Number(x.qty)
      if (x.date < from) r.open += Number(x.signed_qty)
      else r[x.type === 'DK' ? 'NK' : x.type] += q
      r.close += Number(x.signed_qty)
      m.set(x.item_id, r)
    }
    return [...m.values()].map((r) => ({ ...r, item: itemById(r.item_id) }))
      .filter((r) => r.item && (!cat || r.item.category === cat) && (!text || `${r.item.code} ${r.item.name}`.toLowerCase().includes(text.toLowerCase())))
      .sort((a, b) => a.item.code.localeCompare(b.item.code))
  }, [moves, from, cat, text, itemById])

  const n = (k: string) => ({ title: { NK: 'Nhập từ Kho tổng', TL: 'Thi công trả lại', XK: 'Xuất thi công', TT: 'Trả Kho tổng', XH: 'Xuất hủy', open: 'Tồn đầu', close: 'Tồn cuối' }[k], dataIndex: k, align: 'right' as const, render: fmtQty })
  const cardMoves = useMemo(() => {
    if (!card) return []
    let bal = moves.filter((x) => x.item_id === card && x.date < from).reduce((s, x) => s + Number(x.signed_qty), 0)
    const head = { key: 'open', date: from, no: '', label: 'Tồn đầu kỳ', in: null, out: null, bal }
    return [head, ...moves.filter((x) => x.item_id === card && x.date >= from).map((x) => {
      bal += Number(x.signed_qty)
      const who = ['XK', 'TL'].includes(x.type) ? [crews.find((c) => c.id === x.crew_id)?.name, zoneById(x.zone_id)?.name].filter(Boolean).join(' · ') : ''
      return { key: x.line_id, date: x.date, no: x.no, label: STOCK_TYPES[x.type].short + (who ? ' – ' + who : ''), in: x.signed_qty > 0 ? Number(x.qty) : null, out: x.signed_qty < 0 ? Number(x.qty) : null, bal, note: x.note }
    })]
  }, [card, moves, from, crews, zoneById])
  const ci = card ? itemById(card) : null

  useRowKeys(rows.map((r) => ({ ...r, id: r.item_id })), sel, { select: (r) => setSel(r.item_id), open: (r) => setCard(r.item_id) })
  if (!projectId) return <NoProject />
  return (
    <div className="panel">
      <PageHeader title="Tồn kho dự án & nhập xuất tồn" sub="Tồn luôn cộng từ phiếu đã ghi sổ. Bấm tên vật tư để xem thẻ kho." extra={
        <ExcelButton name={`ton-kho-${project?.code}-${from}-${to}`} rows={rows} cols={[{ title: 'Mã', value: (r) => r.item.code }, { title: 'Tên', value: (r) => r.item.name },
          { title: 'ĐVT', value: (r) => unitName(r.item.unit_id) }, { title: 'Phân loại', value: (r) => ITEM_CATS[r.item.category] },
          { title: 'Tồn đầu', key: 'open' }, { title: 'Nhập từ Kho tổng', key: 'NK' }, { title: 'Thi công trả lại', key: 'TL' }, { title: 'Xuất thi công', key: 'XK' },
          { title: 'Trả Kho tổng', key: 'TT' }, { title: 'Xuất hủy', key: 'XH' }, { title: 'Tồn cuối', key: 'close' }]} />} />
      <ReportKeys showFilter={showFilter} setShowFilter={setShowFilter} onView={sel && (() => setCard(sel))} viewHint="Xem thẻ kho của vật tư đang chọn" />
      {showFilter && <div className="filters">
        <DatePicker.RangePicker format="DD/MM/YYYY" value={range} onChange={setRange} disabledDate={outYear} allowClear={false} />
        <Select allowClear placeholder="Phân loại" style={{ width: 130 }} value={cat} onChange={setCat} options={Object.entries(ITEM_CATS).map(([value, label]) => ({ value, label }))} />
        <Input.Search allowClear placeholder="Tìm vật tư" style={{ width: 200 }} onChange={(e) => setText(e.target.value)} />
      </div>}
      <DataTable id="stock-report-1" rowKey="item_id" size="small" dataSource={rows} onRow={(r: any) => ({ onClick: () => setSel(r.item_id), style: { background: r.item_id === sel ? ROW_SELECTED_BG : undefined } })} pagination={{ pageSize: 50 }} scroll={{ x: true }}
        columns={[
          { title: 'Mã', key: 'code', sortValue: (r: any) => r.item.code, render: (_, r) => <a onClick={() => setCard(r.item_id)}>{r.item.code}</a> },
          { title: 'Tên vật tư', key: 'name', width: 240, sortValue: (r: any) => r.item.name, render: (_, r) => <a onClick={() => setCard(r.item_id)}>{r.item.name}</a> },
          { title: 'ĐVT', key: 'unit', width: 70, sortValue: (r: any) => unitName(r.item.unit_id), render: (_, r) => unitName(r.item.unit_id) },
          n('open'), n('NK'), n('TL'), n('XK'), n('TT'), n('XH'),
          { ...n('close'), render: (v) => <b>{fmtQty(v)}</b> },
        ]} />
      <Drawer open={!!card} size={760} onClose={() => setCard(null)} title={ci && `Thẻ kho: ${ci.code} – ${ci.name} (${unitName(ci.unit_id)})`}
        extra={<ExcelButton name={`the-kho-${ci?.code}`} rows={cardMoves} cols={[{ title: 'Ngày', value: (r) => fmtDate(r.date) }, { title: 'Số phiếu', key: 'no' },
          { title: 'Diễn giải', key: 'label' }, { title: 'Nhập', key: 'in' }, { title: 'Xuất', key: 'out' }, { title: 'Tồn', key: 'bal' }, { title: 'Ghi chú', key: 'note' }]} />}>
        <Typography.Paragraph type="secondary">Kỳ {fmtDate(from)} – {fmtDate(to)}</Typography.Paragraph>
        <DataTable id="stock-report-2" rowKey="key" size="small" dataSource={cardMoves} pagination={false} columns={[
          { title: 'Ngày', dataIndex: 'date', render: fmtDate }, { title: 'Số phiếu', dataIndex: 'no' }, { title: 'Diễn giải', dataIndex: 'label' },
          { title: 'Nhập', dataIndex: 'in', align: 'right', render: fmtQty }, { title: 'Xuất', dataIndex: 'out', align: 'right', render: fmtQty },
          { title: 'Tồn', dataIndex: 'bal', align: 'right', render: (v) => <b>{fmtQty(v)}</b> }, { title: 'Ghi chú', dataIndex: 'note' },
        ]} />
      </Drawer>
    </div>
  )
}
