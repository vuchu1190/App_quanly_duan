// Sổ tài sản & CCDC (v2.4): mỗi tài sản / lô CCDC là một thẻ. Tạo, sửa, đổi tình trạng ở đây;
// giao cho người giữ bằng Phiếu bàn giao. Thẻ ở Tổng kho (không thuộc dự án) hiện chung với thẻ của dự án đang chọn.
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { App as AntApp, Button, Descriptions, Drawer, Input, InputNumber, Modal, Segmented, Select, Space, Table, Tabs, Timeline, Typography } from 'antd'
import { useApp, useLookups } from '../../context'
import { ExcelButton, NoProject, PageHeader, StatusTag, Thumbs, DataTable } from '../../components'
import { ImportButton } from '../../importui'
import { HotkeyBar, ROW_SELECTED_BG, RowKeyHint, editUrl, useRowKeys } from '../../hotkeys'
import { useImports } from '../../imports'
import { ASSET_KINDS, ASSET_STATUS, ASSET_TYPES } from '../../lib/constants'
import { fmtDate, fmtDateTime, fmtMoney, fmtQty, numFormatter, numParser } from '../../lib/format'
import { assetValue } from '../../lib/asset'
import { rpc, sb, q } from '../../lib/supabase'

export default function AssetRegister() {
  const { projectId, project, perm } = useApp()
  const { unitName } = useLookups()
  const { message, modal } = AntApp.useApp()
  const nav = useNavigate()
  const imp = useImports()
  const [rows, setRows] = useState<any[]>([])
  const [tab, setTab] = useState('all')
  const [life, setLife] = useState('active')
  const [status, setStatus] = useState<string>()
  const [place, setPlace] = useState<string>()
  const [group, setGroup] = useState<string>()
  const [text, setText] = useState('')
  const [holder, setHolder] = useState('')
  const [showFilter, setShowFilter] = useState(false)
  const [sel, setSel] = useState<any>(null)
  const [keys, setKeys] = useState<any[]>([])
  const [card, setCard] = useState<any>(null)

  const load = () => projectId && q(sb.from('assets').select('*')
    .or(`project_id.eq.${projectId},transit_to_project_id.eq.${projectId},project_id.is.null`).order('code'))
    .then((r: any[]) => setRows(r.map((a) => ({ ...a, val: assetValue(a) })))).catch((e) => message.error(e.message))
  useEffect(() => { load() }, [projectId])

  const placeOf = (a: any) => (a.project_id ? project?.code ?? '' : a.transit_to_project_id ? 'Đang chuyển đến' : 'Tổng kho') + (a.location ? ' · ' + a.location : '')
  const groups = useMemo(() => [...new Set(rows.map((a) => a.group_name).filter(Boolean))].sort(), [rows])
  const base = useMemo(() => rows.filter((a) => (life === 'all' || (life === 'active' ? a.status !== 'THANH_LY' : a.status === 'THANH_LY'))
    && (!status || a.status === status) && (!group || a.group_name === group)
    && (!place || (place === 'project' ? a.project_id === projectId : !a.project_id))
    && (!holder || (a.holder || '').toLowerCase().includes(holder.toLowerCase()))
    && (!text || `${a.code} ${a.name} ${a.serial || ''} ${a.brand_model || ''}`.toLowerCase().includes(text.toLowerCase()))),
  [rows, life, status, group, place, holder, text, projectId])
  const data = useMemo(() => base.filter((a) => tab === 'all' || a.kind === tab), [base, tab])

  const canEdit = perm('asset', 'edit'), canDel = perm('asset', 'delete')
  const toggle = (r: any) => setKeys((k) => (k.includes(r.id) ? k.filter((x) => x !== r.id) : [...k, r.id]))
  useRowKeys(data, sel?.id, { select: setSel, open: (r) => setCard(r), toggle })

  const del = (list: any[]) => modal.confirm({
    title: `Xóa ${list.length} thẻ?`, okText: 'Xóa', okButtonProps: { danger: true },
    content: <>Chỉ xóa được thẻ nhập nhầm, chưa có phiếu nào. Thẻ đã có phiếu: sửa tình trạng sang <b>Thanh lý</b>.<ul>{list.map((r) => <li key={r.id}>{r.code} – {r.name}</li>)}</ul></>,
    onOk: async () => {
      const fails: string[] = []
      for (const r of list) { try { await rpc('asset_delete', { p_id: r.id }) } catch (e: any) { fails.push(e.message) } }
      setKeys([]); setSel(null); load()
      if (fails.length) modal.warning({ title: `Chưa xóa được ${fails.length} thẻ`, content: <ul>{fails.map((f) => <li key={f}>{f}</li>)}</ul> })
      else message.success('Đã xóa')
    },
  })
  const handover = () => {
    const ids = (keys.length ? data.filter((r) => keys.includes(r.id)) : sel ? [sel] : []).filter((r) => r.project_id === projectId && ['TRONG_KHO', 'DANG_DUNG'].includes(r.status) && Number(r.qty) > 0)
    if (!ids.length) { message.warning('Chọn thẻ của dự án này, tình trạng Trong kho / Đang dùng, số lượng > 0'); return }
    nav('/assets/vouchers/new?type=GIAO&cards=' + ids.map((r) => r.id).join(','))
  }

  if (!projectId) return <NoProject />
  const count = (k: string) => base.filter((a) => k === 'all' || a.kind === k).length
  return (
    <div className="panel">
      <PageHeader title="Sổ tài sản & CCDC" sub="Mỗi tài sản / lô CCDC là một thẻ. Thẻ đã có phiếu không xóa, chỉ chuyển sang Thanh lý" extra={<>
        {canEdit && <ImportButton def={imp.assets} onDone={load} />}
        <ExcelButton name="so-tai-san-ccdc" rows={data} cols={[{ title: 'Mã', key: 'code' }, { title: 'Tên gọi', key: 'name' }, { title: 'Loại', value: (r) => ASSET_KINDS[r.kind] },
          { title: 'Nhóm', key: 'group_name' }, { title: 'ĐVT', value: (r) => unitName(r.unit_id) }, { title: 'Số lượng', key: 'qty' }, { title: 'Nhãn hiệu / Model', key: 'brand_model' },
          { title: 'Serial', key: 'serial' }, { title: 'Nguyên giá', key: 'original_value' }, { title: 'Ngày ghi tăng', value: (r) => fmtDate(r.received_date) },
          { title: 'Chứng từ gốc', key: 'voucher_ref' }, { title: 'Nhà cung cấp', key: 'supplier' }, { title: 'Ngày bắt đầu sử dụng', value: (r) => fmtDate(r.use_start_date) },
          { title: 'Thời gian phân bổ (tháng)', key: 'useful_months' }, { title: 'Giá trị còn lại', value: (r) => r.val.residual },
          { title: 'Dự án / vị trí', value: placeOf }, { title: 'Người đang giữ', key: 'holder' }, { title: 'Tình trạng', value: (r) => ASSET_STATUS[r.status]?.text }, { title: 'Ghi chú', key: 'note' }]} />
      </>} />
      <Tabs activeKey={tab} onChange={setTab} items={[{ key: 'all', label: `Tất cả (${count('all')})` }, { key: 'TS', label: `Tài sản cố định (${count('TS')})` }, { key: 'CCDC', label: `CCDC (${count('CCDC')})` }]} />
      <HotkeyBar actions={[
        { k: 'F1', run: sel && (() => setCard(sel)), hint: 'Xem thẻ, lịch sử phiếu' },
        { k: 'F2', run: sel && canEdit && (() => nav(editUrl('/assets/card/' + sel.id))), hint: 'Mở thẳng thẻ đang chọn ở chế độ Sửa' },
        { k: 'F3', disabled: true, hint: 'Dùng trong form thẻ' },
        { k: 'F4', run: canEdit && (() => nav('/assets/card/new')), primary: true },
        { k: 'F5', run: () => setShowFilter((x) => !x) },
        { k: 'F8', run: canDel && (keys.length || sel) && (() => del(keys.length ? data.filter((r) => keys.includes(r.id)) : [sel])), danger: true,
          label: keys.length ? `Xóa (${keys.length})` : undefined, hint: 'Chỉ xóa thẻ chưa có phiếu' },
      ]} extra={canEdit && <Button onClick={handover}>Lập phiếu bàn giao{keys.length ? ` (${keys.length})` : ''}</Button>} />
      {showFilter ? <div className="filters">
        <Input.Search autoFocus allowClear placeholder="Mã, tên, serial, model" style={{ width: 220 }} onChange={(e) => setText(e.target.value)} />
        <Segmented value={life} onChange={(v) => setLife(v as string)} options={[{ value: 'active', label: 'Đang theo dõi' }, { value: 'done', label: 'Thanh lý' }, { value: 'all', label: 'Tất cả' }]} />
        <Select allowClear placeholder="Tình trạng" style={{ width: 160 }} value={status} onChange={setStatus} options={Object.entries(ASSET_STATUS).map(([value, s]) => ({ value, label: s.text }))} />
        <Select allowClear placeholder="Nhóm" style={{ width: 170 }} value={group} onChange={setGroup} options={groups.map((g) => ({ value: g, label: g }))} />
        <Select allowClear placeholder="Nơi quản lý" style={{ width: 150 }} value={place} onChange={setPlace} options={[{ value: 'project', label: 'Dự án này' }, { value: 'central', label: 'Tổng kho' }]} />
        <Input.Search allowClear placeholder="Người đang giữ" style={{ width: 180 }} onChange={(e) => setHolder(e.target.value)} />
      </div> : <Typography.Text type="secondary" style={{ display: 'block', marginBottom: 8, fontSize: 13 }}>
        {{ active: 'Đang theo dõi', done: 'Thanh lý', all: 'Tất cả' }[life]}{text ? ` · tìm "${text}"` : ''} · bấm F5 để lọc
      </Typography.Text>}
      <DataTable id="asset-register-2" rowKey="id" size="small" dataSource={data} pagination={{ pageSize: 50 }}
        rowSelection={{ selectedRowKeys: keys, onChange: setKeys }}
        onRow={(r) => ({ onClick: () => setSel(r), onDoubleClick: () => setCard(r), style: { cursor: 'pointer', background: r.id === sel?.id ? ROW_SELECTED_BG : undefined } })}
        summary={(d) => <Table.Summary.Row>
          <Table.Summary.Cell index={0} colSpan={7}>Cộng {d.length} thẻ</Table.Summary.Cell>
          <Table.Summary.Cell index={7} align="right">{fmtMoney(d.reduce((s, r: any) => s + Math.round(Number(r.original_value)), 0))}</Table.Summary.Cell>
          <Table.Summary.Cell index={8} />
          <Table.Summary.Cell index={9} align="right">{fmtMoney(d.reduce((s, r: any) => s + Math.round(r.val.residual), 0))}</Table.Summary.Cell>
          <Table.Summary.Cell index={10} colSpan={3} />
        </Table.Summary.Row>}
        columns={[
          { title: 'Ảnh', dataIndex: 'images', width: 56, noSort: true, render: (v) => <Thumbs paths={v?.slice(0, 1)} /> },
          { title: 'Mã', dataIndex: 'code', width: 110, render: (v, r) => <a onClick={(e) => { e.stopPropagation(); setCard(r) }}>{v}</a> },
          { title: 'Tên gọi', dataIndex: 'name', width: 220 },
          { title: 'Loại', dataIndex: 'kind', width: 70, render: (v) => (v === 'TS' ? 'TSCĐ' : 'CCDC') },
          { title: 'ĐVT', dataIndex: 'unit_id', width: 60, sortValue: (r: any) => unitName(r.unit_id), render: unitName },
          { title: 'SL', dataIndex: 'qty', width: 70, align: 'right', render: fmtQty },
          { title: 'Nguyên giá', dataIndex: 'original_value', width: 120, align: 'right', render: fmtMoney },
          { title: 'Ngày ghi tăng', dataIndex: 'received_date', width: 105, render: fmtDate },
          { title: 'Còn lại', key: 'residual', width: 120, align: 'right', sortValue: (r: any) => r.val.residual, render: (_, r) => fmtMoney(Math.round(r.val.residual)) },
          { title: 'Dự án / vị trí', key: 'place', width: 150, sortValue: placeOf, render: (_, r) => placeOf(r) },
          { title: 'Người đang giữ', dataIndex: 'holder', width: 150, render: (v, r) => v || (r.status === 'TRONG_KHO' ? <Typography.Text type="secondary">Chưa bàn giao</Typography.Text> : '') },
          { title: 'Tình trạng', dataIndex: 'status', width: 130, render: (v) => <StatusTag status={v} map={ASSET_STATUS} /> },
        ]} />
      <RowKeyHint>{canEdit && <span>Tích nhiều thẻ rồi bấm <b>Lập phiếu bàn giao</b></span>}</RowKeyHint>
      {card && <AssetCard asset={card} onClose={() => setCard(null)} onChanged={() => { load(); setCard(null) }} />}
    </div>
  )
}

function AssetCard({ asset, onClose, onChanged }: { asset: any; onClose: () => void; onChanged: () => void }) {
  const { userName, unitName } = useLookups()
  const { perm } = useApp()
  const nav = useNavigate()
  const [hist, setHist] = useState<any[]>([])
  const [vals, setVals] = useState<any[]>([])
  const [resOpen, setResOpen] = useState(false)
  const val = assetValue(asset)
  useEffect(() => {
    q(sb.from('asset_voucher_lines').select('*, asset_vouchers(*)').or(`asset_id.eq.${asset.id},split_asset_id.eq.${asset.id}`)).then((r) =>
      setHist(r.filter((x: any) => x.asset_vouchers.status === 'posted').sort((a: any, b: any) => (a.asset_vouchers.posted_at < b.asset_vouchers.posted_at ? 1 : -1))))
    q(sb.from('asset_value_history').select('*').eq('asset_id', asset.id).order('updated_at', { ascending: false })).then(setVals)
  }, [asset.id])
  return (
    <Drawer open size={560} onClose={onClose} title={`${asset.code} – ${asset.name}`} extra={<Space>
      {perm('asset', 'edit') && !val.auto && <Button onClick={() => setResOpen(true)}>Cập nhật giá trị còn lại</Button>}
      {perm('asset', 'edit') && <Button type="primary" onClick={() => nav(editUrl('/assets/card/' + asset.id))}>Sửa</Button>}
    </Space>}>
      <Descriptions column={1} size="small" bordered items={[
        { label: 'Loại / nhóm', children: `${ASSET_KINDS[asset.kind]}${asset.group_name ? ' · ' + asset.group_name : ''}` },
        { label: 'Số lượng', children: `${fmtQty(asset.qty)} ${unitName(asset.unit_id)}` },
        { label: 'Nhãn hiệu / Model · Serial', children: [asset.brand_model, asset.serial].filter(Boolean).join(' · ') },
        { label: 'Nguyên giá', children: fmtMoney(asset.original_value) },
        { label: 'Giá trị còn lại', children: val.auto
          ? <>{fmtMoney(val.residual)} <Typography.Text type="secondary">(tự tính: {fmtMoney(val.monthly)}/tháng × {val.months}/{asset.useful_months} tháng)</Typography.Text></>
          : <>{fmtMoney(asset.residual_value)} <Typography.Text type="secondary">(nhập tay {fmtDate(asset.residual_updated_at)})</Typography.Text></> },
        { label: 'Ngày ghi tăng · chứng từ', children: [fmtDate(asset.received_date), asset.voucher_ref, asset.supplier].filter(Boolean).join(' · ') },
        { label: 'Tình trạng', children: <StatusTag status={asset.status} map={ASSET_STATUS} /> },
        { label: 'Người đang giữ', children: asset.holder || 'Chưa bàn giao' },
        { label: 'Vị trí', children: asset.location },
        { label: 'Ghi chú', children: asset.note },
        { label: 'Ảnh', children: <Thumbs paths={asset.images} size={64} /> },
      ]} />
      <Typography.Title level={5} style={{ marginTop: 16 }}>Lịch sử bàn giao / phiếu</Typography.Title>
      {hist.length ? <Timeline items={hist.map((h) => ({ children: <>
        <b>{h.asset_vouchers.handed_at ? fmtDateTime(h.asset_vouchers.handed_at) : fmtDate(h.asset_vouchers.date)}</b> · {ASSET_TYPES[h.asset_vouchers.type].label} {h.asset_vouchers.no}
        {h.asset_vouchers.holder && <> → {h.asset_vouchers.holder}</>}{h.qty && <> · {fmtQty(h.qty)} {unitName(asset.unit_id)}</>}
        <div style={{ color: '#5b665e', fontSize: 12 }}>Người lập: {userName(h.asset_vouchers.created_by)}</div></> }))} />
        : <Typography.Text type="secondary">Chưa có phiếu.</Typography.Text>}
      {vals.length > 0 && <>
        <Typography.Title level={5}>Lịch sử giá trị còn lại (nhập tay)</Typography.Title>
        <Table size="small" rowKey="id" pagination={false} dataSource={vals} columns={[
          { title: 'Ngày', dataIndex: 'updated_at', render: fmtDateTime }, { title: 'Giá trị', dataIndex: 'value', align: 'right', render: fmtMoney },
          { title: 'Ghi chú', dataIndex: 'note' }, { title: 'Người cập nhật', dataIndex: 'updated_by', render: userName }]} />
      </>}
      {resOpen && <ResidualModal asset={asset} onClose={(ok) => { setResOpen(false); if (ok) onChanged() }} />}
    </Drawer>
  )
}

function ResidualModal({ asset, onClose }: { asset: any; onClose: (ok?: boolean) => void }) {
  const { message } = AntApp.useApp()
  const [val, setVal] = useState<number>(Number(asset.residual_value))
  const [note, setNote] = useState('')
  return (
    <Modal open title="Cập nhật giá trị còn lại" onCancel={() => onClose()} okText="Lưu" onOk={async () => {
      try { await rpc('update_residual', { p_asset: asset.id, p_value: val, p_note: note || null }); message.success('Đã cập nhật'); onClose(true) } catch (e: any) { message.error(e.message) }
    }}>
      <p>Thẻ này chưa có thời gian phân bổ nên app không tự tính; nhập số theo sổ kế toán.</p>
      <InputNumber style={{ width: '100%' }} value={val} onChange={(v) => setVal(Number(v))} formatter={numFormatter} parser={numParser} min={0} addonAfter="đ" />
      <Input style={{ marginTop: 8 }} placeholder="Ghi chú (ví dụ: theo sổ quý 4/2026)" value={note} onChange={(e) => setNote(e.target.value)} />
    </Modal>
  )
}
