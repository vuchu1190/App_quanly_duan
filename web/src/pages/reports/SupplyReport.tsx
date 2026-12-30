import { useMemo, useState } from 'react'
import { Select, Table, Tag } from 'antd'
import dayjs from 'dayjs'
import { ReportKeys, useShowFilter } from '../../hotkeys'
import { useApp, useLookups } from '../../context'
import { DataTable, ExcelButton, LevelSelect, NoProject, PageHeader, WiNameSelect, ZoneSelect, useLevel, useLevelColumns, PctBar, Stats } from '../../components'
import { ITEM_CATS, PO_TYPES } from '../../lib/constants'
import { fmtDate, fmtPct, fmtQty, toISO } from '../../lib/format'
import { rollup } from '../../lib/tree'
import { lineSupply, supplyPct } from '../../lib/po'
import { fetchAll, sb } from '../../lib/supabase'
import { useLoad } from '../../lib/load'

// Tiến độ cấp hàng theo vị trí nhiều cấp → hạng mục → vật tư.
// Gộp từ cấp hạng mục trở lên chỉ cộng vật tư chính đơn vị m² (khác đơn vị không cộng thẳng).
export default function SupplyReport() {
  const [showFilter, setShowFilter] = useShowFilter()
  const { projectId, project } = useApp()
  const { itemById, unitName, wiById, units, tree } = useLookups()
  const [lines, setLines] = useState<any[]>([])
  const [outside, setOutside] = useState<any[]>([])          // v2.3: hàng nhập / trả Kho tổng không gắn PO
  const [cat, setCat] = useState<string>()
  const [type, setType] = useState<string>()
  const [zone, setZone] = useState<string>()
  const [hm, setHm] = useState<string>()
  const [level, setLevel] = useLevel('supply', (D) => D)

  const load = useLoad(projectId && (() => Promise.all([
    fetchAll(() => sb.from('po_line_progress').select('*').eq('project_id', projectId).neq('po_status', 'draft').order('id')),
    fetchAll(() => sb.from('stock_moves').select('item_id, type, qty').eq('project_id', projectId).in('type', ['NK', 'TT']).is('po_line_id', null).order('line_id')),
  ])), [projectId], ([l, o]) => { setLines(l); setOutside(o) })

  // Nhóm "Ngoài PO": cộng theo vật tư. Không tính vào % cấp của PO.
  const outRows = useMemo(() => {
    const m = new Map<string, any>()
    for (const x of outside) {
      if (cat && itemById(x.item_id)?.category !== cat) continue
      const r = m.get(x.item_id) ?? { key: x.item_id, item: itemById(x.item_id), received: 0, returned: 0 }
      if (x.type === 'NK') r.received += Number(x.qty); else r.returned += Number(x.qty)
      m.set(x.item_id, r)
    }
    return [...m.values()].map((r) => ({ ...r, supplied: r.received - r.returned }))
  }, [outside, cat, itemById])

  const m2 = units.find((u) => u.code === 'm2')?.id
  const isMain = (it: any) => it?.category === 'CHINH' && it?.unit_id === m2
  const { cols, xcols, D, unitOf } = useLevelColumns(level)

  const rows = useMemo(() => {
    const inZone = zone ? tree.subtree(zone) : null
    const detail = lines.map((l) => ({ ...l, ...lineSupply(l), item: itemById(l.item_id), wi: wiById(l.work_item_id) }))
      .filter((l) => (!cat || l.item?.category === cat) && (!type || l.po_type === type) && (!inZone || inZone.has(l.zone_id)) && (!hm || l.wi?.name === hm))
    return rollup(detail, tree, level, ['qty', 'received', 'returned', 'supplied', 'ok', 'remain'], (r) => isMain(r.item),
      (a, r) => { if (r.need_date && (!a.need || r.need_date < a.need)) a.need = r.need_date })
      .map((r) => ({ ...r, unit: level > D ? unitName(r.item?.unit_id) : 'm² (VT chính)', pct: supplyPct(r) }))
  }, [lines, cat, type, zone, hm, level, D, tree, itemById, wiById, unitName, m2])

  const sum = (k: string) => rows.reduce((s, r) => s + r[k], 0)
  const today = toISO(dayjs())!
  const late = (r: any) => !!r.need && r.need < today && r.pct < 100
  if (!projectId) return <NoProject />
  return (
    <div className="panel">
      <PageHeader title="Tiến độ cấp hàng" sub="Đã cấp = nhập từ Tổng kho trừ trả Tổng kho" help="Cấp thừa ở chỗ này không bù cho chỗ khác đang thiếu; hết thiếu mà vượt PO thì hiện số thật kèm cảnh báo. Xem ở cấp vị trí hoặc hạng mục: chỉ cộng vật tư chính (m²)." extra={
        <ExcelButton name={`tien-do-cap-hang-${project?.code}`} rows={rows} cols={[...xcols, ...(level > D ? [{ title: 'Phân loại', value: (r: any) => ITEM_CATS[r.item?.category] }] : []),
          { title: 'ĐVT', value: unitOf }, { title: 'KL PO', key: 'qty' }, { title: 'Đã nhập', key: 'received' }, { title: 'Đã trả Kho tổng', key: 'returned' },
          { title: 'Đã cấp', key: 'supplied' }, { title: 'Còn thiếu', key: 'remain' }, { title: '%', value: (r) => r.pct?.toFixed(1) }, { title: 'Ngày cần hàng', value: (r) => fmtDate(r.need) }]} />} />
      <ReportKeys showFilter={showFilter} setShowFilter={setShowFilter} />
      {level <= D && rows.length > 0 && <Stats items={[{ label: 'Khối lượng PO', value: fmtQty(sum('qty')) + ' m²' }, { label: 'Đã cấp đúng PO', value: fmtQty(sum('ok')) + ' m²' }, { label: 'Còn thiếu', value: fmtQty(sum('remain')) + ' m²' },
        { label: 'Dòng trễ hẹn', value: rows.filter(late).length, bad: rows.some(late) }]} />}
      {showFilter && <div className="filters">
        <ZoneSelect value={zone} onChange={setZone} style={{ width: 220 }} placeholder="Vị trí (gồm vị trí con)" />
        <WiNameSelect value={hm} onChange={setHm} />
        <Select allowClear placeholder="Phân loại" style={{ width: 130 }} value={cat} onChange={setCat} options={Object.entries(ITEM_CATS).map(([value, label]) => ({ value, label }))} />
        <Select allowClear placeholder="Loại PO" style={{ width: 130 }} value={type} onChange={setType} options={Object.entries(PO_TYPES).map(([value, label]) => ({ value, label }))} />
        <LevelSelect id="supply" value={level} onChange={setLevel} />
      </div>}
      <DataTable id="supply" load={load} rowKey="key" size="small" dataSource={rows} pagination={{ pageSize: 100, hideOnSinglePage: true }}
        summary={() => level <= D && rows.length > 0 ? <Table.Summary.Row>
          <Table.Summary.Cell index={0} colSpan={cols.length + 1}>Tổng (m², VT chính)</Table.Summary.Cell>
          {['qty', 'received', 'returned', 'supplied'].map((k, i) => <Table.Summary.Cell key={k} index={i + 1} align="right">{fmtQty(sum(k))}</Table.Summary.Cell>)}
          <Table.Summary.Cell index={5} align="right">{fmtQty(sum('remain'))}</Table.Summary.Cell>
          <Table.Summary.Cell index={6} align="right">{fmtPct(supplyPct({ qty: sum('qty'), supplied: sum('supplied'), ok: sum('ok'), remain: sum('remain') }))}</Table.Summary.Cell>
          <Table.Summary.Cell index={7} />
        </Table.Summary.Row> : null}
        columns={[
          ...cols,
          { title: 'ĐVT', dataIndex: 'unit', width: level > D ? 70 : 105 },
          { title: 'KL PO', dataIndex: 'qty', align: 'right', width: 98, render: fmtQty },
          { title: 'Đã nhập', dataIndex: 'received', align: 'right', width: 98, render: fmtQty },
          { title: 'Trả Kho tổng', dataIndex: 'returned', align: 'right', width: 98, render: fmtQty },
          { title: 'Đã cấp', dataIndex: 'supplied', align: 'right', width: 98, render: fmtQty },
          { title: 'Còn thiếu', dataIndex: 'remain', align: 'right', width: 98, render: fmtQty },
          { title: 'Tỷ lệ', dataIndex: 'pct', width: 170, render: (v: any) => <PctBar v={v} /> },
          { title: 'Cần hàng', dataIndex: 'need', width: 120, render: (v: any, r: any) => late(r) ? <Tag color="red">{fmtDate(v)}</Tag> : fmtDate(v) },
        ]} />
      {outRows.length > 0 && <>
        <h4 style={{ margin: '16px 0 8px' }}>Ngoài PO <Tag>không tính vào % cấp</Tag></h4>
        <DataTable id="supply-outside" load={load} rowKey="key" size="small" dataSource={outRows} pagination={false} columns={[
          { title: 'Vật tư', key: 'item', width: 280, sortValue: (r: any) => r.item?.code, render: (_: any, r: any) => r.item && `${r.item.code} – ${r.item.name}` },
          { title: 'ĐVT', key: 'unit', width: 70, render: (_: any, r: any) => unitName(r.item?.unit_id) },
          { title: 'Đã nhập', dataIndex: 'received', align: 'right', width: 98, render: fmtQty },
          { title: 'Trả Kho tổng', dataIndex: 'returned', align: 'right', width: 98, render: fmtQty },
          { title: 'Đã cấp', dataIndex: 'supplied', align: 'right', width: 98, render: fmtQty },
        ]} />
      </>}
    </div>
  )
}
