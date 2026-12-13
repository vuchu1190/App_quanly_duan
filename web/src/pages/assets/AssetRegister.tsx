import { useEffect, useMemo, useState } from 'react'
import { App as AntApp, Button, Descriptions, Drawer, Form, Input, InputNumber, Modal, Select, Space, Table, Tag, Timeline, Typography } from 'antd'
import { useApp, useLookups } from '../../context'
import { ExcelButton, ImageField, NoProject, PageHeader, StatusTag, Thumbs, DataTable } from '../../components'
import { ASSET_STATUS, ASSET_TYPES, ITEM_KINDS } from '../../lib/constants'
import { fmtDate, fmtDateTime, fmtMoney, fmtQty, numFormatter, numParser } from '../../lib/format'
import { rpc, sb, q } from '../../lib/supabase'

export default function AssetRegister() {
  const { projectId } = useApp()
  const { itemById } = useLookups()
  const { message } = AntApp.useApp()
  const [rows, setRows] = useState<any[]>([])
  const [kind, setKind] = useState<string>()
  const [status, setStatus] = useState<string>()
  const [holder, setHolder] = useState('')
  const [showMoved, setShowMoved] = useState(false)
  const [card, setCard] = useState<any>(null)

  const load = () => projectId && q(sb.from('assets').select('*').or(`project_id.eq.${projectId},transit_to_project_id.eq.${projectId}`).order('code'))
    .then(setRows).catch((e) => message.error(e.message))
  useEffect(() => { load() }, [projectId])

  const data = useMemo(() => rows.filter((a) => (!kind || itemById(a.item_id)?.kind === kind) && (!status || a.status === status)
    && (showMoved || status === 'DA_DIEU_CHUYEN' || a.status !== 'DA_DIEU_CHUYEN')
    && (!holder || (a.holder || '').toLowerCase().includes(holder.toLowerCase()))), [rows, kind, status, holder, showMoved, itemById])

  if (!projectId) return <NoProject />
  return (
    <div className="panel">
      <PageHeader title="Sổ CCDC & tài sản" sub="Mỗi CCDC / tài sản là một thẻ; phiếu chỉ đổi vị trí, người giữ, tình trạng của thẻ" extra={
        <ExcelButton name="so-ccdc-tai-san" rows={data} cols={[{ title: 'Mã thẻ', key: 'code' }, { title: 'Tên', value: (r) => itemById(r.item_id)?.name },
          { title: 'Loại', value: (r) => ITEM_KINDS[itemById(r.item_id)?.kind] }, { title: 'Serial', key: 'serial' }, { title: 'Số lượng', key: 'qty' },
          { title: 'Nguyên giá', key: 'original_value' }, { title: 'Giá trị còn lại', key: 'residual_value' }, { title: 'Người giữ', key: 'holder' },
          { title: 'Tình trạng', value: (r) => ASSET_STATUS[r.status].text }, { title: 'Ngày nhận về', value: (r) => fmtDate(r.received_date) }]} />} />
      <div className="filters">
        <Select allowClear placeholder="Loại" style={{ width: 120 }} value={kind} onChange={setKind} options={[{ value: 'CCDC', label: 'CCDC' }, { value: 'TS', label: 'Tài sản' }]} />
        <Select allowClear placeholder="Tình trạng" style={{ width: 150 }} value={status} onChange={setStatus} options={Object.entries(ASSET_STATUS).map(([value, s]) => ({ value, label: s.text }))} />
        <Input.Search allowClear placeholder="Người / tổ đội giữ" style={{ width: 200 }} onChange={(e) => setHolder(e.target.value)} />
        <Button type={showMoved ? 'primary' : 'default'} onClick={() => setShowMoved(!showMoved)}>Hiện thẻ đã điều chuyển</Button>
      </div>
      <DataTable id="asset-register-1" rowKey="id" size="small" dataSource={data} pagination={{ pageSize: 50 }} onRow={(r) => ({ onClick: () => setCard(r), style: { cursor: 'pointer' } })}
        summary={(d) => <Table.Summary.Row><Table.Summary.Cell index={0} colSpan={4}>Tổng</Table.Summary.Cell>
          <Table.Summary.Cell index={4} align="right">{fmtMoney(d.reduce((s, r: any) => s + Number(r.original_value), 0))}</Table.Summary.Cell>
          <Table.Summary.Cell index={5} align="right">{fmtMoney(d.reduce((s, r: any) => s + Number(r.residual_value), 0))}</Table.Summary.Cell></Table.Summary.Row>}
        columns={[
          { title: 'Ảnh', dataIndex: 'images', render: (v, r) => <Thumbs paths={(v?.length ? v : itemById(r.item_id)?.images || []).slice(0, 1)} /> },
          { title: 'Mã thẻ', dataIndex: 'code' },
          { title: 'Tên', key: 'name', sortValue: (r: any) => itemById(r.item_id)?.name, render: (_, r) => itemById(r.item_id)?.name },
          { title: 'SL', dataIndex: 'qty', align: 'right', render: fmtQty },
          { title: 'Nguyên giá', dataIndex: 'original_value', align: 'right', render: fmtMoney },
          { title: 'Giá trị còn lại', dataIndex: 'residual_value', align: 'right', render: fmtMoney },
          { title: 'Người / tổ đội giữ', dataIndex: 'holder' },
          { title: 'Tình trạng', dataIndex: 'status', render: (v, r) => <>{<StatusTag status={v} map={ASSET_STATUS} />}{r.status === 'TREN_DUONG' && <Typography.Text type="warning">{r.transit_to_project_id === projectId ? 'đang đến' : 'đang đi'}</Typography.Text>}</> },
          { title: 'Ngày nhận về', dataIndex: 'received_date', render: fmtDate },
        ]} />
      {card && <AssetCard asset={card} onClose={() => setCard(null)} onChanged={() => { load(); setCard(null) }} />}
    </div>
  )
}

function AssetCard({ asset, onClose, onChanged }: { asset: any; onClose: () => void; onChanged: () => void }) {
  const { itemById, userName } = useLookups()
  const { perm } = useApp()
  const { message } = AntApp.useApp()
  const [hist, setHist] = useState<any[]>([])
  const [vals, setVals] = useState<any[]>([])
  const [resOpen, setResOpen] = useState(false)
  const [editOpen, setEditOpen] = useState(false)
  const item = itemById(asset.item_id)
  useEffect(() => {
    q(sb.from('asset_voucher_lines').select('*, asset_vouchers(*)').eq('asset_id', asset.id)).then((r) =>
      setHist(r.filter((x: any) => x.asset_vouchers.status === 'posted').sort((a: any, b: any) => (a.asset_vouchers.posted_at < b.asset_vouchers.posted_at ? 1 : -1))))
    q(sb.from('asset_value_history').select('*').eq('asset_id', asset.id).order('updated_at', { ascending: false })).then(setVals)
  }, [asset.id])
  return (
    <Drawer open size={560} onClose={onClose} title={`Thẻ ${asset.code} – ${item?.name}`} extra={<Space>
      {perm('asset', 'edit') && <Button onClick={() => setResOpen(true)}>Cập nhật giá trị còn lại</Button>}
      {perm('asset', 'edit') && <Button onClick={() => setEditOpen(true)}>Sửa thông tin</Button>}
    </Space>}>
      <Descriptions column={1} size="small" bordered items={[
        { label: 'Danh mục', children: `${item?.code} – ${item?.name} (${ITEM_KINDS[item?.kind]})` },
        { label: 'Số serial', children: asset.serial },
        { label: 'Số lượng', children: fmtQty(asset.qty) },
        { label: 'Nguyên giá', children: fmtMoney(asset.original_value) },
        { label: 'Giá trị còn lại', children: <>{fmtMoney(asset.residual_value)} <Typography.Text type="secondary">(cập nhật {fmtDate(asset.residual_updated_at)})</Typography.Text></> },
        { label: 'Tình trạng', children: <StatusTag status={asset.status} map={ASSET_STATUS} /> },
        { label: 'Người giữ', children: asset.holder },
        { label: 'Ghi chú', children: asset.note },
        { label: 'Ảnh', children: <Thumbs paths={asset.images} size={64} /> },
      ]} />
      <Typography.Title level={5} style={{ marginTop: 16 }}>Lịch sử phiếu</Typography.Title>
      <Timeline items={hist.map((h) => ({ children: <>
        <b>{fmtDate(h.asset_vouchers.date)}</b> · {ASSET_TYPES[h.asset_vouchers.type].label} {h.asset_vouchers.no}
        {h.asset_vouchers.holder && <> → {h.asset_vouchers.holder}</>}{h.condition && <Tag style={{ marginLeft: 6 }}>{h.condition}</Tag>}
        <div style={{ color: '#888', fontSize: 12 }}>Người lập: {userName(h.asset_vouchers.created_by)}</div></> }))} />
      {vals.length > 0 && <>
        <Typography.Title level={5}>Lịch sử giá trị còn lại</Typography.Title>
        <Table size="small" rowKey="id" pagination={false} dataSource={vals} columns={[
          { title: 'Ngày', dataIndex: 'updated_at', render: fmtDateTime }, { title: 'Giá trị', dataIndex: 'value', align: 'right', render: fmtMoney },
          { title: 'Ghi chú', dataIndex: 'note' }, { title: 'Người cập nhật', dataIndex: 'updated_by', render: userName }]} />
      </>}
      {resOpen && <ResidualModal asset={asset} onClose={(ok) => { setResOpen(false); if (ok) onChanged() }} />}
      {editOpen && <Modal open title="Sửa thông tin thẻ" onCancel={() => setEditOpen(false)} footer={null}>
        <Form layout="vertical" initialValues={asset} onFinish={async (v) => {
          try { await q(sb.from('assets').update({ serial: v.serial, note: v.note, images: v.images, original_value: v.original_value }).eq('id', asset.id)); message.success('Đã lưu'); onChanged() }
          catch (e: any) { message.error(e.message) }
        }}>
          <Form.Item name="serial" label="Số serial"><Input /></Form.Item>
          <Form.Item name="original_value" label="Nguyên giá"><InputNumber style={{ width: '100%' }} formatter={numFormatter} parser={numParser} min={0} /></Form.Item>
          <Form.Item name="note" label="Ghi chú"><Input.TextArea /></Form.Item>
          <Form.Item name="images" label="Ảnh"><ImageField folder={asset.project_id} max={5} /></Form.Item>
          <Button type="primary" htmlType="submit">Lưu</Button>
        </Form>
      </Modal>}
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
      <p>App không tự tính khấu hao; số này do kế toán nhập theo sổ MISA.</p>
      <InputNumber style={{ width: '100%' }} value={val} onChange={(v) => setVal(Number(v))} formatter={numFormatter} parser={numParser} min={0} addonAfter="đ" />
      <Input style={{ marginTop: 8 }} placeholder="Ghi chú (ví dụ: theo sổ quý 4/2026)" value={note} onChange={(e) => setNote(e.target.value)} />
    </Modal>
  )
}
