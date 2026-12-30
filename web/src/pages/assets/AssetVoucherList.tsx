import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { App as AntApp, AutoComplete, Button, DatePicker, Input, Select, Typography } from 'antd'
import { PlusOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { outsideYear, useApp, useLookups, useYearRange } from '../../context'
import { ExcelButton, NoProject, PageHeader, StatusTag, DataTable } from '../../components'
import { BulkEditModal, BulkSubmit, useBulkDelete } from '../../importui'
import { HotkeyBar, ROW_SELECTED_BG, RowKeyHint, editUrl, useRowKeys } from '../../hotkeys'
import { ASSET_TYPES, STATUS } from '../../lib/constants'
import { fmtDate, fmtDateTime, toISO } from '../../lib/format'
import { sb, fetchAll } from '../../lib/supabase'
import { assetDeleteOptions, assetLinesForSave, holderOptions } from '../../lib/asset'
import { useLoad } from '../../lib/load'
import { optFilter } from '../../lib/text'

export default function AssetVoucherList() {
  const { projectId, perm, allProjects, year } = useApp()
  const { userName, profiles, crews } = useLookups()
  const { message } = AntApp.useApp()
  const nav = useNavigate()
  const [rows, setRows] = useState<any[]>([])
  const [type, setType] = useState<string>()
  const [status, setStatus] = useState<string>()
  // v3.0: lọc trong năm tài chính đang chọn (năm khác: cả năm)
  const [range, setRange, outYear] = useYearRange(() => [dayjs().subtract(3, 'month').startOf('month'), dayjs().endOf('month')])
  const [tick, setTick] = useState(0)
  const [sel, setSel] = useState<any>(null)
  const [showFilter, setShowFilter] = useState(false)
  const [editRows, setEditRows] = useState<any[] | null>(null)

  const load = useLoad(projectId && (() => fetchAll(() => {
      let qq = sb.from('asset_vouchers').select('*, asset_voucher_lines(id)').eq('project_id', projectId).order('date', { ascending: false }).order('no', { ascending: false }).order('id')
      if (range?.[0]) qq = qq.gte('date', toISO(range[0])).lte('date', toISO(range[1]))
      return qq
    })), [projectId, range, tick], setRows)

  const pname = (id: string) => allProjects.find((p) => p.id === id)?.name
  const data = useMemo(() => rows.filter((r) => (!type || r.type === type) && (!status || r.status === status)).map((r) => ({
    ...r, n: r.asset_voucher_lines.length,
    when: r.handed_at || r.date,
    ref: r.type === 'NHAN' ? r.source : r.type === 'GIAO' ? r.holder : r.type === 'DIEU_CHUYEN' ? (r.to_project_id ? pname(r.to_project_id) : 'Tổng kho') : r.responsible,
  })), [rows, type, status])

  // v3.1: tích chọn được mọi phiếu (Nháp, Đã ghi sổ, Đã hủy) – F2 sửa nhiều, F8 xóa nhiều
  const bulk = useBulkDelete('asset_vouchers', data, () => { setSel(null); setTick((x) => x + 1) }, assetDeleteOptions)
  const ticked = data.filter((r) => bulk.keys.includes(r.id))
  // Sửa nhiều: chỉ phiếu bàn giao (GIAO) chưa hủy; phiếu loại cũ mở từng phiếu
  const openBulkEdit = () => {
    const ok = ticked.filter((r) => r.status !== 'cancelled' && r.type === 'GIAO')
    if (ok.length < ticked.length) message.info(`Bỏ qua ${ticked.length - ok.length} phiếu Đã hủy / phiếu loại cũ (không sửa hàng loạt được)`)
    if (ok.length) setEditRows(ok)
  }
  const open = (r: any) => nav('/assets/vouchers/' + r.id)
  useRowKeys(data, sel?.id, { select: setSel, open, toggle: bulk.toggle })
  if (!projectId) return <NoProject />
  return (
    <div className="panel">
      <PageHeader title="Phiếu bàn giao tài sản, CCDC" sub="Giao tài sản / CCDC cho người chịu trách nhiệm giữ. Phiếu loại cũ (nhận về, thu hồi, điều chuyển, báo hỏng) vẫn xem được" extra={<>
        {perm('asset', 'edit') && <Button icon={<PlusOutlined />} type="primary" onClick={() => nav('/assets/vouchers/new?type=GIAO')}>Tạo phiếu bàn giao</Button>}
        {perm('asset', 'edit') && <BulkSubmit rows={data} rpcName="asset_action" onDone={() => setTick((x) => x + 1)} />}
        <ExcelButton name="phieu-ccdc" rows={data} cols={[{ title: 'Số phiếu', key: 'no' }, { title: 'Ngày giờ', value: (r) => (r.handed_at ? fmtDateTime(r.handed_at) : fmtDate(r.date)) }, { title: 'Loại', value: (r) => ASSET_TYPES[r.type].label },
          { title: 'Người nhận / nơi', key: 'ref' }, { title: 'Diễn giải', key: 'description' }, { title: 'Số thẻ', key: 'n' }, { title: 'Trạng thái', value: (r) => STATUS[r.status].text }, { title: 'Người lập', value: (r) => userName(r.created_by) }]} />
      </>} />
      <HotkeyBar actions={[
        { k: 'F1', run: sel && (() => open(sel)) },
        ticked.length ? { k: 'F2', run: perm('asset', 'edit') && openBulkEdit, label: `Sửa (${ticked.length})`, hint: 'Sửa hàng loạt các phiếu đã tích: Người nhận, Ngày giờ bàn giao, Diễn giải' }
          : { k: 'F2', run: sel && (() => nav(editUrl('/assets/vouchers/' + sel.id))), hint: 'Mở thẳng phiếu đang chọn ở chế độ Sửa (tích nhiều phiếu: sửa hàng loạt)' },
        { k: 'F3', disabled: true, hint: 'Dùng trong form phiếu' },
        { k: 'F4', run: perm('asset', 'edit') && (() => nav(`/assets/vouchers/new?type=GIAO&st=${sel?.status === 'draft' ? 'draft' : 'post'}`)), primary: true, hint: 'Phiếu bàn giao mới' },
        { k: 'F5', run: () => setShowFilter((x) => !x) },
        { k: 'F8', run: (bulk.keys.length || sel) && (() => bulk.ask(bulk.keys.length ? undefined : [sel])), danger: true, label: bulk.keys.length ? `Xóa (${bulk.keys.length})` : undefined, hint: 'Xóa các phiếu đã tích (chưa tích: phiếu đang chọn). Phiếu Đã ghi sổ cần quyền Xóa ở CCDC & Tài sản, thẻ trả về như trước phiếu' },
      ]} />
      {showFilter ? <div className="filters">
        <DatePicker.RangePicker format="DD/MM/YYYY" value={range} onChange={setRange} disabledDate={outYear} allowClear={false} />
        <Select allowClear placeholder="Loại phiếu" style={{ width: 170 }} value={type} onChange={setType} options={Object.entries(ASSET_TYPES).map(([value, t]) => ({ value, label: t.label }))} />
        <Select allowClear placeholder="Trạng thái" style={{ width: 140 }} value={status} onChange={setStatus} options={Object.entries(STATUS).map(([value, s]) => ({ value, label: s.text }))} />
      </div> : <Typography.Text type="secondary" style={{ display: 'block', marginBottom: 8, fontSize: 13 }}>Kỳ {range?.[0] ? `${fmtDate(range[0])} – ${fmtDate(range[1])}` : 'tất cả'} · bấm F5 để lọc</Typography.Text>}
      <DataTable id="asset-vouchers-1" load={load} rowKey="id" size="small" dataSource={data} pagination={{ pageSize: 50 }} rowSelection={bulk.rowSelection}
        onRow={(r) => ({ onClick: () => setSel(r), onDoubleClick: () => open(r), style: { cursor: 'pointer', background: r.id === sel?.id ? ROW_SELECTED_BG : undefined } })}
        columns={[
          { title: 'Số phiếu', dataIndex: 'no', render: (v, r) => <a onClick={() => nav('/assets/vouchers/' + r.id)}>{v}</a> },
          { title: 'Ngày giờ', dataIndex: 'when', render: (v, r) => (r.handed_at ? fmtDateTime(v) : fmtDate(v)) },
          { title: 'Loại', dataIndex: 'type', render: (v) => ASSET_TYPES[v].label },
          { title: 'Người nhận / nơi', dataIndex: 'ref' },
          { title: 'Diễn giải', dataIndex: 'description', width: 220 },
          { title: 'Ảnh', dataIndex: 'images', width: 60, align: 'right', render: (v) => v?.length || '' },
          { title: 'Số thẻ', dataIndex: 'n', align: 'right' },
          { title: 'Trạng thái', dataIndex: 'status', render: (v) => <StatusTag status={v} /> },
          { title: 'Người lập', dataIndex: 'created_by', sortValue: (r: any) => userName(r.created_by), render: userName },
        ]} />
      <RowKeyHint />
      {editRows && <BulkEditModal kind="asset" rows={editRows} linesOf={assetLinesForSave} onClose={(done) => { setEditRows(null); if (done) { bulk.clear(); setTick((x) => x + 1) } }} fields={[
        { key: 'holder', label: 'Người nhận', input: <AutoComplete filterOption={optFilter} placeholder="Gõ tên để tìm" options={holderOptions(profiles, crews)} /> },
        { key: 'handed_at', label: 'Ngày giờ bàn giao', toHeader: (v) => ({ handed_at: dayjs(v).toISOString(), date: toISO(v) }),
          input: <DatePicker showTime={{ format: 'HH:mm' }} format="DD/MM/YYYY HH:mm" style={{ width: '100%' }} disabledDate={outsideYear(year)} /> },
        { key: 'description', label: 'Diễn giải', input: <Input /> },
      ]} />}
    </div>
  )
}
