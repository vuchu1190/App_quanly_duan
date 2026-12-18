import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { App as AntApp, DatePicker, Input, Progress, Select, Tag, Typography } from 'antd'
import { useApp, useLookups, useYearRange } from '../../context'
import { ExcelButton, NoProject, PageHeader, StatusTag, DataTable, ZoneSelect } from '../../components'
import { BulkSubmit, ImportButton, useBulkDelete } from '../../importui'
import { HotkeyBar, ROW_SELECTED_BG, RowKeyHint, editUrl, useRowKeys } from '../../hotkeys'
import { useImports } from '../../imports'
import { PO_STATUS, PO_TYPES } from '../../lib/constants'
import { fmtDate, fmtPct, fmtQty, toISO } from '../../lib/format'
import { sb, q } from '../../lib/supabase'

export const pct = (a: number, b: number) => (b > 0 ? (a / b) * 100 : null)

// Xóa PO (v2.5): mọi trạng thái, trừ PO đã có phiếu nhập (rec > 0). DB kiểm lại cả phiếu Nháp gắn PO.
export const poDeleteOptions = (everyone: boolean) => ({
  statuses: (r: any) => !(r.rec > 0), everyone, noun: 'PO', name: (r: any) => r.no,
  note: 'Dòng PO xóa theo. Nội dung PO vẫn lưu trong Nhật ký.',
})

export default function PoList() {
  const { projectId, perm } = useApp()
  const { userName, itemById, wiById, unitName, tree } = useLookups()
  const { message } = AntApp.useApp()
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
  const [showFilter, setShowFilter] = useState(false)
  const imp = useImports()

  useEffect(() => {
    if (!projectId) return
    Promise.all([
      q(sb.from('pos').select('*').eq('project_id', projectId).order('date', { ascending: false }).order('no', { ascending: false })),
      q(sb.from('po_line_progress').select('*').eq('project_id', projectId)),
    ]).then(([p, l]) => { setPos(p); setLines(l) }).catch((e) => message.error(e.message))
  }, [projectId, tick])

  const inZone = useMemo(() => (zone ? tree.subtree(zone) : null), [zone, tree])
  const kw = text.trim().toLowerCase()
  const rows = useMemo(() => pos.filter((p) => (!status || p.status === status) && (!type || p.po_type === type)
    && (!kw || `${p.no} ${p.basis ?? ''}`.toLowerCase().includes(kw))
    && (!range?.[0] || (p.date >= toISO(range[0]) && p.date <= toISO(range[1])))
    && (!inZone || lines.some((l) => l.po_id === p.id && inZone.has(l.zone_id)))).map((p) => {
    const ls = lines.filter((l) => l.po_id === p.id)
    const qty = ls.reduce((s, l) => s + Number(l.qty), 0), sup = ls.reduce((s, l) => s + Number(l.supplied), 0)
    const need = ls.map((l) => l.need_date).filter(Boolean).sort()[0]
    const rec = ls.reduce((s, l) => s + Number(l.received || 0), 0)
    return { ...p, n: ls.length, pct: pct(sup, qty), need, rec }
  }), [pos, lines, status, type, inZone, kw, range])

  const selLines = lines.filter((l) => l.po_id === selected).sort((a, b) => a.sort - b.sort)
  const cur = rows.find((r) => r.id === selected)
  const open = (r: any) => nav('/po/' + r.id)
  // F8 (v2.5): xóa PO đã tích (hoặc PO đang chọn) ở mọi trạng thái, miễn chưa có phiếu kho (DB kiểm). Cần tích Xóa ở PO.
  const bulk = useBulkDelete('pos', rows, () => { setSelected(undefined); setTick((x) => x + 1) }, poDeleteOptions(perm('po', 'delete')))
  useRowKeys(rows, selected, { select: (r) => setSelected(r.id), open, toggle: bulk.toggle })
  if (!projectId) return <NoProject />
  return (
    <div className="panel">
      <PageHeader title="Cấp vật tư (PO)" sub="PO là danh sách đi chợ: mỗi lần nhập về gạch bớt một phần" extra={<>
        {perm('po', 'edit') && <ImportButton def={imp.pos} onDone={() => setTick((x) => x + 1)} />}
        {perm('po', 'edit') && <BulkSubmit rows={rows} rpcName="po_action" action="send" label="Gửi các PO nháp" onDone={() => setTick((x) => x + 1)} />}
        <ExcelButton name="danh-sach-po" rows={rows} cols={[{ title: 'Số PO', key: 'no' }, { title: 'Ngày', value: (r) => fmtDate(r.date) }, { title: 'Căn cứ', key: 'basis' },
          { title: 'Loại', value: (r) => PO_TYPES[r.po_type] }, { title: 'Số dòng', key: 'n' }, { title: '% đã cấp', value: (r) => r.pct?.toFixed(1) },
          { title: 'Ngày cần hàng sớm nhất', value: (r) => fmtDate(r.need) }, { title: 'Trạng thái', value: (r) => PO_STATUS[r.status].text }]} />
      </>} />
      <HotkeyBar actions={[
        { k: 'F1', run: cur && (() => open(cur)), hint: 'Mở PO đang chọn' },
        { k: 'F2', run: cur && (() => nav(editUrl('/po/' + cur.id))), hint: 'Mở thẳng PO đang chọn ở chế độ Sửa' },
        { k: 'F3', disabled: true, hint: 'Dùng trong form PO' },
        { k: 'F4', run: perm('po', 'edit') && (() => nav('/po/new')), primary: true },
        { k: 'F5', run: () => setShowFilter((x) => !x) },
        { k: 'F8', run: perm('po', 'delete') && (bulk.keys.length || (cur && !cur.rec)) && (() => bulk.ask(bulk.keys.length ? undefined : [cur])), danger: true,
          label: bulk.keys.length ? `Xóa (${bulk.keys.length})` : undefined, hint: 'Xóa PO chưa có phiếu kho. Đã có phiếu nhập thì Đóng PO' },
      ]} />
      {showFilter ? <div className="filters">
        <Input.Search autoFocus placeholder="Tìm số PO / căn cứ" allowClear value={text} onChange={(e) => setText(e.target.value)} style={{ width: 220 }} />
        <DatePicker.RangePicker format="DD/MM/YYYY" value={range} onChange={setRange} disabledDate={outYear} allowClear={false} />
        <Select allowClear placeholder="Trạng thái" style={{ width: 160 }} value={status} onChange={setStatus} options={Object.entries(PO_STATUS).map(([value, s]) => ({ value, label: s.text }))} />
        <Select allowClear placeholder="Loại PO" style={{ width: 130 }} value={type} onChange={setType} options={Object.entries(PO_TYPES).map(([value, label]) => ({ value, label }))} />
        <ZoneSelect value={zone} onChange={setZone} style={{ width: 220 }} placeholder="Vị trí (gồm vị trí con)" />
      </div> : <Typography.Text type="secondary" style={{ display: 'block', marginBottom: 8, fontSize: 13 }}>
        Kỳ {range?.[0] ? `${fmtDate(range[0])} – ${fmtDate(range[1])}` : 'tất cả'}{status ? ` · ${PO_STATUS[status].text}` : ''}{type ? ` · ${PO_TYPES[type]}` : ''}{zone ? ` · ${tree.path(zone)}` : ''}{kw ? ` · tìm "${text.trim()}"` : ''} · bấm F5 để lọc
      </Typography.Text>}
      <DataTable id="po-list" rowKey="id" size="small" dataSource={rows} pagination={{ pageSize: 50 }} rowSelection={bulk.rowSelection}
        onRow={(r) => ({ onClick: () => setSelected(r.id), onDoubleClick: () => nav('/po/' + r.id), style: { cursor: 'pointer', background: r.id === selected ? ROW_SELECTED_BG : undefined } })}
        columns={[
          { title: 'Số PO', dataIndex: 'no', render: (v, r) => <a onClick={() => nav('/po/' + r.id)}>{v}</a> },
          { title: 'Ngày', dataIndex: 'date', render: fmtDate },
          { title: 'Căn cứ', dataIndex: 'basis' },
          { title: 'Loại', dataIndex: 'po_type', render: (v) => <Tag>{PO_TYPES[v]}</Tag> },
          { title: 'Số dòng', dataIndex: 'n', align: 'right' },
          { title: '% đã cấp', dataIndex: 'pct', width: 160, render: (v) => v === null ? '—' : <Progress percent={Math.round(v)} size="small" status={v > 100 ? 'exception' : 'normal'} format={() => fmtPct(v)} /> },
          { title: 'Cần hàng sớm nhất', dataIndex: 'need', render: fmtDate },
          { title: 'Trạng thái', dataIndex: 'status', render: (v) => <StatusTag status={v} map={PO_STATUS} /> },
          { title: 'Người lập', dataIndex: 'created_by', sortValue: (r: any) => userName(r.created_by), render: userName },
        ]} />
      <RowKeyHint />
      {selected && <>
        <Typography.Title level={5} style={{ marginTop: 12 }}>Dòng của PO đang chọn</Typography.Title>
        <DataTable id="po-list-lines" rowKey="id" size="small" dataSource={selLines} pagination={false} columns={[
          { title: 'Vị trí', key: 'zone', width: 240, sortValue: (l: any) => tree.path(l.zone_id), render: (_: any, l: any) => tree.path(l.zone_id) },
          { title: 'Hạng mục', key: 'wi', sortValue: (l: any) => wiById(l.work_item_id)?.name, render: (_: any, l: any) => wiById(l.work_item_id)?.name },
          { title: 'Vật tư', key: 'item', width: 240, sortValue: (l: any) => itemById(l.item_id)?.code, render: (_: any, l: any) => { const i = itemById(l.item_id); return i && `${i.code} – ${i.name}` } },
          { title: 'ĐVT', key: 'unit', width: 70, sortValue: (l: any) => unitName(itemById(l.item_id)?.unit_id), render: (_: any, l: any) => unitName(itemById(l.item_id)?.unit_id) },
          { title: 'KL yêu cầu', dataIndex: 'qty', align: 'right', sortValue: (l: any) => Number(l.qty), render: fmtQty },
          { title: 'Đã cấp', dataIndex: 'supplied', align: 'right', sortValue: (l: any) => Number(l.supplied), render: fmtQty },
          { title: 'Còn thiếu', key: 'remain', align: 'right', sortValue: (l: any) => Math.max(0, l.qty - l.supplied), render: (_: any, l: any) => fmtQty(Math.max(0, l.qty - l.supplied)) },
          { title: '%', key: 'pct', align: 'right', width: 80, sortValue: (l: any) => pct(l.supplied, l.qty), render: (_: any, l: any) => { const p = pct(l.supplied, l.qty); return <span style={{ color: p > 100 ? '#d46b08' : undefined }}>{fmtPct(p)}</span> } },
          { title: 'Cần hàng', dataIndex: 'need_date', render: fmtDate },
        ]} />
      </>}
    </div>
  )
}
