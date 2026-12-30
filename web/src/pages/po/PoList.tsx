import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { DatePicker, Select, Tag } from 'antd'
import dayjs from 'dayjs'
import { useApp, useLookups, useYearRange } from '../../context'
import { ExcelButton, NoProject, PageHeader, StatusTag, DataTable, ZoneSelect, FilterBar, PctBar } from '../../components'
import { BulkSubmit, ImportButton, useBulkDelete } from '../../importui'
import { HotkeyBar, ROW_SELECTED_BG, RowKeyHint, editUrl, useRowKeys, useShowFilter } from '../../hotkeys'
import { useImports } from '../../imports'
import { PO_STATUS, PO_TYPES } from '../../lib/constants'
import { fmtDate, fmtPct, fmtQty, toISO } from '../../lib/format'
import { sb, fetchAll } from '../../lib/supabase'
import { lineSupply, sumSupply } from '../../lib/po'
import { useLoad } from '../../lib/load'
import { hit } from '../../lib/text'

// Xóa PO (v2.5): mọi trạng thái, trừ PO đã có phiếu nhập (rec > 0). DB kiểm lại cả phiếu Nháp gắn PO.
export const poDeleteOptions = (everyone: boolean) => ({
  statuses: (r: any) => !(r.rec > 0), everyone, noun: 'PO', name: (r: any) => r.no,
  note: 'Dòng PO xóa theo. Nội dung PO vẫn lưu trong Nhật ký.',
})

export default function PoList() {
  const { projectId, project, year, perm } = useApp()
  const { itemById, wiById, unitName, tree } = useLookups()
  const nav = useNavigate()
  const [pos, setPos] = useState<any[]>([])
  const [lines, setLines] = useState<any[]>([])
  const [status, setStatus] = useState<string>()
  const [type, setType] = useState<string>()
  const [zone, setZone] = useState<string>()
  const [text, setText] = useState('')
  // v3.0: lọc trong năm tài chính đang chọn (năm khác: cả năm)
  const [range, setRange, outYear] = useYearRange(() => null)
  const [selected, setSelected] = useState<string>()
  const [tick, setTick] = useState(0)
  const [showFilter, setShowFilter] = useShowFilter()
  const imp = useImports()

  const load = useLoad(projectId && (() => Promise.all([
      fetchAll(() => sb.from('pos').select('*').eq('project_id', projectId).order('date', { ascending: false }).order('no', { ascending: false }).order('id')),
      fetchAll(() => sb.from('po_line_progress').select('*').eq('project_id', projectId).order('id')),
    ])), [projectId, tick], ([p, l]) => { setPos(p); setLines(l) })

  const inZone = useMemo(() => (zone ? tree.subtree(zone) : null), [zone, tree])
  const rows = useMemo(() => pos.filter((p) => (!status || p.status === status) && (!type || p.po_type === type)
    && hit(text, p.no, p.basis)
    && (!range?.[0] || (p.date >= toISO(range[0]) && p.date <= toISO(range[1])))
    && (!inZone || lines.some((l) => l.po_id === p.id && inZone.has(l.zone_id)))).map((p) => {
    const ls = lines.filter((l) => l.po_id === p.id)
    const need = ls.map((l) => l.need_date).filter(Boolean).sort()[0]
    const rec = ls.reduce((s, l) => s + Number(l.received || 0), 0)
    return { ...p, n: ls.length, pct: sumSupply(ls).pct, need, rec }
  }), [pos, lines, status, type, inZone, text, range])

  // Số PO viết gọn (v4.0): bỏ phần đầu giống nhau của dự án, năm. PO-CT-04-2026-0014 → 0014
  const shortNo = (no: string) => { const pre = `PO-${project?.code}-${year}-`; return no?.startsWith(pre) ? no.slice(pre.length) : no }
  // Nhãn: cấp vượt, trễ hẹn thì nói thẳng, còn lại là trạng thái PO
  const today = toISO(dayjs())!
  const poTag = (r: any) => r.pct > 100 ? <Tag color="gold">Cấp vượt PO</Tag>
    : ['sent', 'supplying'].includes(r.status) && r.need && r.need < today && (r.pct ?? 0) < 100 ? <Tag color="red">Trễ {dayjs(today).diff(dayjs(r.need), 'day')} ngày</Tag>
    : <StatusTag status={r.status} map={PO_STATUS} />

  const selLines = lines.filter((l) => l.po_id === selected).sort((a, b) => a.sort - b.sort)
  const cur = rows.find((r) => r.id === selected)
  const open = (r: any) => nav('/po/' + r.id)
  // F8 (v2.5): xóa PO đã tích (hoặc PO đang chọn) ở mọi trạng thái, miễn chưa có phiếu kho (DB kiểm). Cần tích Xóa ở PO.
  const bulk = useBulkDelete('pos', rows, () => { setSelected(undefined); setTick((x) => x + 1) }, poDeleteOptions(perm('po', 'delete')))
  useRowKeys(rows, selected, { select: (r) => setSelected(r.id), open, toggle: bulk.toggle })
  if (!projectId) return <NoProject />
  return (
    <div className="panel">
      <PageHeader title="Cấp vật tư (PO)" sub="Đặt đá từ Tổng kho, mỗi lần nhập về trừ dần vào PO" extra={<>
        {perm('po', 'edit') && <ImportButton def={imp.pos} onDone={() => setTick((x) => x + 1)} />}
        {perm('po', 'edit') && <BulkSubmit rows={rows} rpcName="po_action" action="send" label="Gửi các PO nháp" onDone={() => setTick((x) => x + 1)} />}
        <ExcelButton name="danh-sach-po" rows={rows} cols={[{ title: 'Số PO', key: 'no' }, { title: 'Ngày', value: (r) => fmtDate(r.date) }, { title: 'Căn cứ', key: 'basis' },
          { title: 'Loại', value: (r) => PO_TYPES[r.po_type] }, { title: 'Số dòng', key: 'n' }, { title: '% đã cấp', value: (r) => r.pct?.toFixed(1) },
          { title: 'Ngày cần hàng sớm nhất', value: (r) => fmtDate(r.need) }, { title: 'Trạng thái', value: (r) => PO_STATUS[r.status].text }]} />
      </>} />
      <HotkeyBar list actions={[
        { k: 'F1', run: cur && (() => open(cur)), hint: 'Mở PO đang chọn' },
        { k: 'F2', run: cur && (() => nav(editUrl('/po/' + cur.id))), hint: 'Mở thẳng PO đang chọn ở chế độ Sửa' },
        { k: 'F4', run: perm('po', 'edit') && (() => nav('/po/new')), primary: true, label: 'Tạo PO mới' },
        { k: 'F5', run: () => setShowFilter((x) => !x), label: showFilter ? 'Ẩn lọc' : 'Lọc' },
        { k: 'F8', run: perm('po', 'delete') && (bulk.keys.length || (cur && !cur.rec)) && (() => bulk.ask(bulk.keys.length ? undefined : [cur])), danger: true,
          label: bulk.keys.length ? `Xóa (${bulk.keys.length})` : undefined, hint: 'Xóa PO chưa có phiếu kho. Đã có phiếu nhập thì Đóng PO' },
      ]} />
      <FilterBar open={showFilter} search={{ value: text, onChange: setText, placeholder: 'Tìm số PO, căn cứ' }}
        note={<>Kỳ {range?.[0] ? `${fmtDate(range[0])} – ${fmtDate(range[1])}` : 'tất cả'}{status ? ` · ${PO_STATUS[status].text}` : ''}{type ? ` · ${PO_TYPES[type]}` : ''}{zone ? ` · ${tree.path(zone)}` : ''}</>}>
        <Select allowClear placeholder="Mọi trạng thái" style={{ width: 160 }} value={status} onChange={setStatus} options={Object.entries(PO_STATUS).map(([value, s]) => ({ value, label: s.text }))} />
        <Select allowClear placeholder="Mọi loại PO" style={{ width: 130 }} value={type} onChange={setType} options={Object.entries(PO_TYPES).map(([value, label]) => ({ value, label }))} />
        <ZoneSelect value={zone} onChange={setZone} style={{ width: 160 }} placeholder="Mọi vị trí" />
        <DatePicker.RangePicker format="DD/MM/YYYY" value={range} onChange={setRange} disabledDate={outYear} allowClear={false} style={{ width: 240 }} />
      </FilterBar>
      <DataTable id="po-list-2" card={(r) => ({ title: shortNo(r.no), right: fmtPct(r.pct), line: r.basis, foot: fmtDate(r.date), tag: poTag(r) })} load={load} rowKey="id" size="small" dataSource={rows} pagination={{ pageSize: 50 }} rowSelection={bulk.rowSelection}
        onRow={(r) => ({ onClick: () => setSelected(r.id), onDoubleClick: () => nav('/po/' + r.id), style: { cursor: 'pointer', background: r.id === selected ? ROW_SELECTED_BG : undefined } })}
        columns={[
          { title: 'Số PO', dataIndex: 'no', width: 130, render: (v, r) => <a title={v} onClick={() => nav('/po/' + r.id)}>{shortNo(v)}</a> },
          { title: 'Ngày', dataIndex: 'date', width: 120, render: fmtDate },
          { title: 'Căn cứ', dataIndex: 'basis', width: 320 },
          { title: 'Cần hàng', dataIndex: 'need', width: 130, render: fmtDate },
          { title: 'Đã cấp', dataIndex: 'pct', width: 190, render: (v) => <PctBar v={v} /> },
          { title: 'Trạng thái', dataIndex: 'status', width: 170, render: (_, r) => poTag(r) },
        ]} />
      <RowKeyHint />
      {selected && <>
        <h2 className="block-title d-only">Dòng của PO {shortNo(cur?.no ?? '')}</h2>
        <DataTable id="po-list-lines" load={load} rowKey="id" size="small" dataSource={selLines} pagination={false} columns={[
          { title: 'Vị trí', key: 'zone', width: 240, sortValue: (l: any) => tree.path(l.zone_id), render: (_: any, l: any) => tree.path(l.zone_id) },
          { title: 'Hạng mục', key: 'wi', sortValue: (l: any) => wiById(l.work_item_id)?.name, render: (_: any, l: any) => wiById(l.work_item_id)?.name },
          { title: 'Vật tư', key: 'item', width: 240, sortValue: (l: any) => itemById(l.item_id)?.code, render: (_: any, l: any) => { const i = itemById(l.item_id); return i && `${i.code} – ${i.name}` } },
          { title: 'ĐVT', key: 'unit', width: 70, sortValue: (l: any) => unitName(itemById(l.item_id)?.unit_id), render: (_: any, l: any) => unitName(itemById(l.item_id)?.unit_id) },
          { title: 'KL yêu cầu', dataIndex: 'qty', align: 'right', sortValue: (l: any) => Number(l.qty), render: fmtQty },
          { title: 'Đã cấp', dataIndex: 'supplied', align: 'right', sortValue: (l: any) => Number(l.supplied), render: fmtQty },
          { title: 'Còn thiếu', key: 'remain', align: 'right', sortValue: (l: any) => lineSupply(l).remain, render: (_: any, l: any) => fmtQty(lineSupply(l).remain) },
          { title: '%', key: 'pct', align: 'right', width: 80, sortValue: (l: any) => sumSupply([l]).pct, render: (_: any, l: any) => { const p = sumSupply([l]).pct; return <span style={{ color: (p ?? 0) > 100 ? '#7a4300' : undefined }}>{fmtPct(p)}</span> } },
          { title: 'Cần hàng', dataIndex: 'need_date', render: fmtDate },
        ]} />
      </>}
    </div>
  )
}
