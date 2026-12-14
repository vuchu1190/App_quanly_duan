import { useEffect, useMemo, useState } from 'react'
import { App as AntApp, DatePicker, Select } from 'antd'
import dayjs from 'dayjs'
import { ReportKeys } from '../../hotkeys'
import { useApp, useLookups, useYearRange } from '../../context'
import { DataTable, ExcelButton, ItemSelect, LevelSelect, NoProject, PageHeader, WiNameSelect, ZoneSelect, useLevel, useLevelColumns } from '../../components'
import { fmtQty, toISO } from '../../lib/format'
import { rollup } from '../../lib/tree'
import { fetchAll, sb } from '../../lib/supabase'

// Xuất thi công theo vị trí nhiều cấp → hạng mục → vật tư (thực xuất = xuất − trả lại).
// Gộp từ cấp hạng mục trở lên: chỉ cộng vật tư chính m²; đang lọc một vật tư thì cộng vật tư đó.
export default function IssueReport() {
  const [showFilter, setShowFilter] = useState(true)   // F5 hiện / ẩn bộ lọc (v3.0)
  const { projectId, project } = useApp()
  const { itemById, unitName, wiById, crews, units, tree } = useLookups()
  const { message } = AntApp.useApp()
  // v3.0: lọc trong năm tài chính đang chọn (năm khác: cả năm)
  const [range, setRange, outYear] = useYearRange(() => [dayjs().startOf('month'), dayjs()])
  const [zone, setZone] = useState<string>()
  const [hm, setHm] = useState<string>()
  const [item, setItem] = useState<string>()
  const [crew, setCrew] = useState<string>()
  const [moves, setMoves] = useState<any[]>([])
  const [level, setLevel] = useLevel('issue', (D) => D)

  useEffect(() => {
    if (!projectId) return
    fetchAll(() => {
      let x = sb.from('stock_moves').select('*').eq('project_id', projectId).in('type', ['XK', 'TL'])
      if (range?.[0]) x = x.gte('date', toISO(range[0])).lte('date', toISO(range[1]))
      return x
    }).then(setMoves).catch((e) => message.error(e.message))
  }, [projectId, range])

  const m2 = units.find((u) => u.code === 'm2')?.id
  const { cols, xcols, D, unitOf } = useLevelColumns(level)
  const rows = useMemo(() => {
    const inZone = zone ? tree.subtree(zone) : null
    const detail = moves.filter((x) => x.zone_id && (!inZone || inZone.has(x.zone_id)) && (!item || x.item_id === item) && (!crew || x.crew_id === crew))
      .map((x) => ({ zone_id: x.zone_id, wi: wiById(x.work_item_id), item: itemById(x.item_id), XK: x.type === 'XK' ? Number(x.qty) : 0, TL: x.type === 'TL' ? Number(x.qty) : 0 }))
      .filter((x) => !hm || x.wi?.name === hm)
    const include = (r: any) => !!item || (r.item?.category === 'CHINH' && r.item?.unit_id === m2)
    return rollup(detail, tree, level, ['XK', 'TL'], include)
      .map((r) => ({ ...r, net: r.XK - r.TL, unit: level > D ? unitName(r.item?.unit_id) : item ? unitName(itemById(item)?.unit_id) : 'm² (VT chính)' }))
  }, [moves, zone, hm, item, crew, level, D, tree, wiById, itemById, unitName, m2])

  if (!projectId) return <NoProject />
  return (
    <div className="panel">
      <PageHeader title="Xuất thi công theo vị trí" sub="Thực xuất = Xuất thi công − Thi công trả lại. Xem ở cấp vị trí hoặc hạng mục: chỉ cộng vật tư chính m² (đang lọc một vật tư thì cộng vật tư đó)." extra={
        <ExcelButton name={`xuat-thi-cong-${project?.code}`} rows={rows} cols={[...xcols, { title: 'ĐVT', value: unitOf },
          { title: 'Xuất thi công', key: 'XK' }, { title: 'Trả lại', key: 'TL' }, { title: 'Thực xuất', key: 'net' }]} />} />
      <ReportKeys showFilter={showFilter} setShowFilter={setShowFilter} />
      {showFilter && <div className="filters">
        <DatePicker.RangePicker format="DD/MM/YYYY" value={range} onChange={setRange} disabledDate={outYear} allowClear={false} />
        <ZoneSelect value={zone} onChange={setZone} style={{ width: 220 }} placeholder="Vị trí (gồm vị trí con)" />
        <WiNameSelect value={hm} onChange={setHm} />
        <Select allowClear placeholder="Tổ đội" style={{ width: 160 }} value={crew} onChange={setCrew} options={crews.map((c) => ({ value: c.id, label: c.name }))} />
        <ItemSelect value={item} onChange={setItem} />
        {item && <a onClick={() => setItem(undefined)}>Bỏ lọc vật tư</a>}
        <LevelSelect id="issue" value={level} onChange={setLevel} />
      </div>}
      <DataTable id="issue" rowKey="key" size="small" dataSource={rows} pagination={{ pageSize: 100, hideOnSinglePage: true }}
        columns={[
          ...cols,
          { title: 'ĐVT', dataIndex: 'unit', width: level > D ? 70 : 120 },
          { title: 'Xuất thi công', dataIndex: 'XK', align: 'right', width: 120, render: fmtQty },
          { title: 'Trả lại', dataIndex: 'TL', align: 'right', width: 110, render: fmtQty },
          { title: 'Thực xuất', dataIndex: 'net', align: 'right', width: 120, render: (v: any) => <b>{fmtQty(v)}</b> },
        ]} />
    </div>
  )
}
