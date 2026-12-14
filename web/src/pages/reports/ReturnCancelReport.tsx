import { useEffect, useMemo, useState } from 'react'
import { App as AntApp, Col, DatePicker, Row, Typography } from 'antd'
import dayjs from 'dayjs'
import { ReportKeys } from '../../hotkeys'
import { useApp, useLookups, useYearRange } from '../../context'
import { ExcelButton, NoProject, PageHeader, DataTable } from '../../components'
import { fmtPct, fmtQty, toISO } from '../../lib/format'
import { fetchAll, sb } from '../../lib/supabase'

// Tổng trả lại & hủy: theo vật tư, theo lý do hủy, theo tổ đội trả lại
export default function ReturnCancelReport() {
  const [showFilter, setShowFilter] = useState(true)   // F5 hiện / ẩn bộ lọc (v3.0)
  const { projectId, project } = useApp()
  const { itemById, unitName, reasons, crews } = useLookups()
  const { message } = AntApp.useApp()
  // v3.0: lọc trong năm tài chính đang chọn (năm khác: cả năm)
  const [range, setRange, outYear] = useYearRange(() => [dayjs().startOf('month'), dayjs()])
  const [moves, setMoves] = useState<any[]>([])

  useEffect(() => {
    if (!projectId) return
    fetchAll(() => { let x = sb.from('stock_moves').select('*').eq('project_id', projectId).in('type', ['NK', 'TL', 'TT', 'XH']); if (range?.[0]) x = x.gte('date', toISO(range[0])).lte('date', toISO(range[1])); return x })
      .then(setMoves).catch((e) => message.error(e.message))
  }, [projectId, range])

  const byItem = useMemo(() => {
    const m = new Map<string, any>()
    moves.forEach((x) => { const r = m.get(x.item_id) || { item: itemById(x.item_id), NK: 0, TL: 0, TT: 0, XH: 0, nXH: new Set() }; r[x.type] += Number(x.qty); if (x.type === 'XH') r.nXH.add(x.voucher_id); m.set(x.item_id, r) })
    return [...m.values()].filter((r) => r.TL || r.TT || r.XH).map((r) => ({ ...r, key: r.item?.id, rate: r.NK ? (r.XH / r.NK) * 100 : null, n: r.nXH.size }))
  }, [moves, itemById])
  const byReason = useMemo(() => {
    const m = new Map<string, any>()
    moves.filter((x) => x.type === 'XH').forEach((x) => { const k = `${x.cancel_reason_id}|${x.item_id}`; const r = m.get(k) || { key: k, reason: reasons.find((y) => y.id === x.cancel_reason_id)?.name, item: itemById(x.item_id), qty: 0 }; r.qty += Number(x.qty); m.set(k, r) })
    return [...m.values()].sort((a, b) => (a.reason || '').localeCompare(b.reason || ''))
  }, [moves, reasons, itemById])
  const byCrew = useMemo(() => {
    const m = new Map<string, any>()
    moves.filter((x) => x.type === 'TL').forEach((x) => { const k = `${x.crew_id}|${x.item_id}`; const r = m.get(k) || { key: k, crew: crews.find((c) => c.id === x.crew_id)?.name, item: itemById(x.item_id), qty: 0 }; r.qty += Number(x.qty); m.set(k, r) })
    return [...m.values()].sort((a, b) => (a.crew || '').localeCompare(b.crew || ''))
  }, [moves, crews, itemById])
  const it = (r: any) => `${r.item?.code} – ${r.item?.name}`

  if (!projectId) return <NoProject />
  return (
    <div className="panel">
      <PageHeader title="Tổng trả lại & hủy" sub="Tỷ lệ hủy = xuất hủy ÷ nhập từ Kho tổng trong kỳ" extra={
        <ExcelButton name={`tra-lai-huy-${project?.code}`} rows={byItem} cols={[{ title: 'Mã', value: (r) => r.item?.code }, { title: 'Tên', value: (r) => r.item?.name },
          { title: 'ĐVT', value: (r) => unitName(r.item?.unit_id) }, { title: 'Nhập từ Kho tổng', key: 'NK' }, { title: 'Thi công trả lại', key: 'TL' }, { title: 'Trả Kho tổng', key: 'TT' },
          { title: 'Xuất hủy', key: 'XH' }, { title: 'Tỷ lệ hủy %', value: (r) => r.rate?.toFixed(2) }, { title: 'Số phiếu hủy', key: 'n' }]} />} />
      <ReportKeys showFilter={showFilter} setShowFilter={setShowFilter} />
      {showFilter && <div className="filters"><DatePicker.RangePicker format="DD/MM/YYYY" value={range} onChange={setRange} disabledDate={outYear} allowClear={false} /></div>}
      <DataTable id="return-cancel-1" rowKey="key" size="small" dataSource={byItem} pagination={false} columns={[
        { title: 'Vật tư', key: 'item', sortValue: (r: any) => r.item?.code, render: (_, r) => it(r) }, { title: 'ĐVT', key: 'unit', width: 70, sortValue: (r: any) => unitName(r.item?.unit_id), render: (_, r) => unitName(r.item?.unit_id) },
        { title: 'Nhập từ Kho tổng', dataIndex: 'NK', align: 'right', render: fmtQty }, { title: 'Thi công trả lại', dataIndex: 'TL', align: 'right', render: fmtQty },
        { title: 'Trả Kho tổng', dataIndex: 'TT', align: 'right', render: fmtQty }, { title: 'Xuất hủy', dataIndex: 'XH', align: 'right', render: fmtQty },
        { title: 'Tỷ lệ hủy', dataIndex: 'rate', align: 'right', render: fmtPct }, { title: 'Số phiếu hủy', dataIndex: 'n', align: 'right' },
      ]} />
      <Row gutter={16} style={{ marginTop: 16 }}>
        <Col xs={24} md={12}>
          <Typography.Title level={5}>Hủy theo lý do</Typography.Title>
          <DataTable id="return-cancel-2" rowKey="key" size="small" dataSource={byReason} pagination={false} columns={[{ title: 'Lý do', dataIndex: 'reason' }, { title: 'Vật tư', key: 'item', sortValue: (r: any) => r.item?.code, render: (_, r) => it(r) },
            { title: 'SL hủy', dataIndex: 'qty', align: 'right', render: fmtQty }, { title: 'ĐVT', key: 'unit', width: 70, sortValue: (r: any) => unitName(r.item?.unit_id), render: (_, r) => unitName(r.item?.unit_id) }]} />
        </Col>
        <Col xs={24} md={12}>
          <Typography.Title level={5}>Trả lại theo tổ đội</Typography.Title>
          <DataTable id="return-cancel-3" rowKey="key" size="small" dataSource={byCrew} pagination={false} columns={[{ title: 'Tổ đội', dataIndex: 'crew' }, { title: 'Vật tư', key: 'item', sortValue: (r: any) => r.item?.code, render: (_, r) => it(r) },
            { title: 'SL trả lại', dataIndex: 'qty', align: 'right', render: fmtQty }, { title: 'ĐVT', key: 'unit', width: 70, sortValue: (r: any) => unitName(r.item?.unit_id), render: (_, r) => unitName(r.item?.unit_id) }]} />
        </Col>
      </Row>
    </div>
  )
}
