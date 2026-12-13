import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Alert, App as AntApp, Button, Col, DatePicker, Form, Input, InputNumber, Row, Select, Space, Table, Tag, Typography } from 'antd'
import { DeleteOutlined, PlusOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { useApp, useLookups } from '../../context'
import { AuditFooter, ImageField, ItemSelect, PageHeader, StatusTag, VoucherActions, WiPicker } from '../../components'
import { STOCK_TYPES } from '../../lib/constants'
import { fmtQty, toISO } from '../../lib/format'
import { rpc, sb, q } from '../../lib/supabase'
import { VoucherFormKeys, enterToNext, focusLastRow } from '../../hotkeys'
import { useBulkDelete } from '../../importui'
import { stockDeleteOptions } from '../../lib/stock'

let tmp = 0
const blank = (prev?: any) => ({ key: 'n' + ++tmp, item_id: undefined, qty: undefined, po_line_id: undefined, zone_id: prev?.zone_id, work_item_id: prev?.work_item_id, note: '' })

export default function StockForm() {
  const { id } = useParams()
  const [sp] = useSearchParams()
  const isNew = id === 'new'
  const { projectId, project, perm, session, isAdmin } = useApp()
  const { crews, reasons, itemById, unitName, wiById, tree, itemLabel } = useLookups()
  const { message, modal } = AntApp.useApp()
  const nav = useNavigate()
  const [form] = Form.useForm()
  const [v, setV] = useState<any>(null)
  const [type, setType] = useState<string>(sp.get('type') || 'NK')
  const [lines, setLines] = useState<any[]>([blank()])
  const [poLines, setPoLines] = useState<any[]>([])
  const [pos, setPos] = useState<any[]>([])
  const [balance, setBalance] = useState<Record<string, number>>({})
  const [crewIssued, setCrewIssued] = useState<any[]>([])
  const [dirty, setDirty] = useState(false)
  // Ghi (F3) theo trạng thái chọn: Ghi sổ (mặc định với phiếu mới) hoặc Nháp. Phiếu mới bằng F4 kế thừa từ phiếu đang xem (?st=draft).
  const [postMode, setPostMode] = useState(isNew && sp.get('st') !== 'draft')
  const poId = Form.useWatch('po_id', form)
  const crewId = Form.useWatch('crew_id', form)
  const t = STOCK_TYPES[type]
  const wh = v?.warehouse_id || project?.warehouse_id

  const load = async () => {
    if (!projectId) return
    const [pl, ps] = await Promise.all([
      q(sb.from('po_line_progress').select('*').eq('project_id', projectId)),
      q(sb.from('pos').select('id, no, basis, status').eq('project_id', projectId).in('status', ['sent', 'supplying', 'done']).order('no', { ascending: false })),
    ])
    setPoLines(pl); setPos(ps)
    if (isNew) {
      const po = sp.get('po')
      form.setFieldsValue({ date: dayjs(), images: [], po_id: po || undefined })
      if (po) fillFromPo(po, pl)
      return
    }
    const x = await q(sb.from('stock_vouchers').select('*').eq('id', id).single())
    const ls = await q(sb.from('stock_lines').select('*').eq('voucher_id', id).order('sort'))
    setV(x); setType(x.type); form.setFieldsValue({ ...x, date: dayjs(x.date) })
    setLines(ls.length ? ls.map((l: any) => ({ ...l, key: l.id })) : [blank()]); setDirty(false)
  }
  useEffect(() => { load().catch((e) => message.error(e.message)) }, [id, projectId])

  useEffect(() => {
    if (!wh) return
    q(sb.from('stock_balance').select('item_id, qty').eq('warehouse_id', wh)).then((r) => setBalance(Object.fromEntries(r.map((x: any) => [x.item_id, Number(x.qty)]))))
  }, [wh, v?.status])
  useEffect(() => {
    if (type !== 'TL' || !crewId) return
    q(sb.from('stock_moves').select('item_id, work_item_id, type, qty').eq('project_id', projectId).eq('crew_id', crewId).in('type', ['XK', 'TL'])).then(setCrewIssued)
  }, [type, crewId, projectId])

  const remaining = (pl: any) => pl ? Number(pl.qty) - Number(pl.supplied) : 0
  const fillFromPo = (po: string, pl = poLines) => {
    const rows = pl.filter((l) => l.po_id === po && remaining(l) > 0).sort((a, b) => a.sort - b.sort)
      .map((l) => ({ ...blank(), item_id: l.item_id, po_line_id: l.id, zone_id: l.zone_id, work_item_id: l.work_item_id, qty: remaining(l) }))
    setLines(rows.length ? rows : [blank()]); setDirty(true)
    if (!rows.length) message.info('PO không còn dòng nào thiếu')
  }

  const editable = (isNew || v?.status === 'draft') && (type === 'DK' ? isAdmin : perm('stock', 'edit'))
  const setLine = (key: string, patch: any) => { setDirty(true); setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l))) }
  const plById = useMemo(() => new Map(poLines.map((l) => [l.id, l])), [poLines])
  const plLabel = (l: any) => `${tree.codePath(l.zone_id)} · ${wiById(l.work_item_id)?.code ?? ''} · ${itemById(l.item_id)?.code ?? ''} (PO ${l.po_no}, còn ${fmtQty(Math.max(0, remaining(l)))})`

  const warn = (l: any): string | null => {
    if (!l.qty) return null
    if (type === 'NK' && l.po_line_id) { const r = remaining(plById.get(l.po_line_id)); if (l.qty > r) return `Vượt số còn thiếu của PO (${fmtQty(r)})` }
    if (['XK', 'TT', 'XH'].includes(type) && v?.status !== 'posted') { const b = balance[l.item_id] ?? 0; if (l.qty > b) return `Vượt tồn (${fmtQty(b)})` }
    if (type === 'TL' && crewId && l.work_item_id) {
      const got = crewIssued.filter((m) => m.item_id === l.item_id && m.work_item_id === l.work_item_id).reduce((s, m) => s + (m.type === 'XK' ? 1 : -1) * Number(m.qty), 0)
      if (l.qty > got) return `Nhiều hơn số tổ đội đã nhận cho hạng mục này (${fmtQty(got)})`
    }
    return null
  }

  const save = async () => {
    const h = await form.validateFields()
    const valid = lines.filter((l) => l.item_id || l.qty)
    valid.forEach((l, i) => { if (!l.item_id || !(l.qty > 0)) throw new Error(`Dòng ${i + 1}: cần chọn vật tư và số lượng > 0`) })
    const header: any = { ...h, date: toISO(h.date), type, project_id: projectId, warehouse_id: wh }
    for (const k of ['po_id', 'central_no', 'crew_id', 'cancel_reason_id', 'reason']) if (header[k] === undefined) header[k] = null
    let vid = v?.id
    if (isNew) vid = (await q(sb.from('stock_vouchers').insert(header).select().single())).id
    else await q(sb.from('stock_vouchers').update(header).eq('id', vid))
    await q(sb.from('stock_lines').delete().eq('voucher_id', vid))
    if (valid.length) await q(sb.from('stock_lines').insert(valid.map((l, i) => ({
      voucher_id: vid, item_id: l.item_id, qty: l.qty, note: l.note || null, sort: i,
      po_line_id: ['NK', 'TT'].includes(type) ? l.po_line_id ?? null : null,
      zone_id: ['XK', 'TL', 'NK', 'TT'].includes(type) ? l.zone_id ?? null : null,
      work_item_id: ['XK', 'TL', 'NK', 'TT'].includes(type) ? l.work_item_id ?? null : null,
    }))))
    setDirty(false)
    return vid
  }
  const onSave = async () => {
    try { const vid = await save(); message.success('Đã lưu nháp'); if (isNew) nav('/stock/' + vid, { replace: true }); else await load() }
    catch (e: any) { if (!e?.errorFields) message.error(e.message) }
  }
  // Các dòng làm tồn âm (v2.3 vẫn cho ghi sổ, chỉ cảnh báo)
  const negLines = () => lines.filter((l) => (warn(l) || '').startsWith('Vượt tồn')).map((l) => `${itemLabel(l.item_id)}: xuất ${fmtQty(l.qty)}, tồn ${fmtQty(balance[l.item_id] ?? 0)}`)
  const submit = () => {
    const neg = negLines()
    if (!neg.length) return saveAndSubmit()
    modal.confirm({
      title: 'Ghi sổ sẽ làm tồn kho bị âm', width: 560, okText: 'Vẫn ghi sổ', cancelText: 'Xem lại',
      content: <ul style={{ paddingLeft: 18, margin: 0 }}>{neg.map((x) => <li key={x}>{x}</li>)}</ul>,
      onOk: saveAndSubmit,
    })
  }
  const saveAndSubmit = async () => {
    let vid: string
    try { vid = await save() } catch (e: any) { if (!e?.errorFields) message.error(e.message); return }
    try { const r = await rpc('stock_action', { p_id: vid, p_action: 'submit', p_reason: null }); message.success(r === 'pending' ? 'Đã gửi Chỉ huy trưởng duyệt' : 'Đã ghi sổ') }
    catch (e: any) { message.error(e.message + ' (phiếu đã lưu nháp)') }
    nav('/stock/' + vid, { replace: true })
  }
  // F8: xóa phiếu đang xem (Nháp / Đã ghi sổ / Đã hủy; người lập hoặc Quản trị; tháng chưa khóa sổ)
  const delOne = useBulkDelete('stock_vouchers', v ? [v] : [], () => nav('/stock?type=' + type), stockDeleteOptions(itemLabel))
  const canDelete = !!v?.id && ['draft', 'posted', 'cancelled'].includes(v.status) && (perm('stock', 'delete') || (v.status === 'draft' && v.created_by === session?.user.id))
  // F4: phiếu mới cùng loại, kế thừa trạng thái của phiếu đang xem (Nháp → Nháp, còn lại → Ghi sổ)
  const createNext = () => nav(`/stock/new?type=${type}&st=${(v ? v.status === 'draft' : !postMode) ? 'draft' : 'post'}`)
  const addLine = () => setLines((ls) => [...ls, type === 'NK' ? blank() : blank(ls[ls.length - 1])])

  const total = lines.reduce((s, l) => s + (Number(l.qty) || 0), 0)
  const dis = !editable
  const cols: any[] = [
    { title: '#', width: 40, render: (_: any, __: any, i: number) => i + 1 },
    type === 'NK' && { title: 'Dòng PO', width: 320, render: (_: any, l: any) => (
      <Select showSearch allowClear optionFilterProp="label" value={l.po_line_id} disabled={dis || !poId} style={{ width: 320 }} placeholder={poId ? 'Chọn dòng PO' : 'Không theo PO'}
        options={poLines.filter((p) => p.po_id === poId).map((p) => ({ value: p.id, label: plLabel(p) }))}
        onChange={(pid) => { const p = pid && plById.get(pid); setLine(l.key, p ? { po_line_id: pid, item_id: p.item_id, zone_id: p.zone_id, work_item_id: p.work_item_id } : { po_line_id: undefined, zone_id: undefined, work_item_id: undefined }) }} />) },
    { title: 'Vật tư', width: 260, render: (_: any, l: any) => <ItemSelect kinds={['VT']} value={l.item_id} disabled={dis || (type === 'NK' && !!l.po_line_id)} style={{ width: 260 }}
      onChange={(val) => setLine(l.key, { item_id: val, po_line_id: undefined })} /> },
    { title: 'ĐVT', render: (_: any, l: any) => unitName(itemById(l.item_id)?.unit_id) },
    { title: 'Tồn hiện tại', align: 'right', render: (_: any, l: any) => l.item_id ? fmtQty(balance[l.item_id] ?? 0) : '' },
    { title: 'Số lượng', width: 130, render: (_: any, l: any) => <InputNumber value={l.qty} min={0} disabled={dis} onChange={(val) => setLine(l.key, { qty: val })} style={{ width: 120 }} /> },
    type === 'TT' && { title: 'Dòng PO (trừ % cấp, không bắt buộc)', width: 300, render: (_: any, l: any) => (
      <Select showSearch allowClear optionFilterProp="label" value={l.po_line_id} disabled={dis || !l.item_id} style={{ width: 300 }} placeholder="Chọn dòng PO"
        options={poLines.filter((p) => p.item_id === l.item_id && Number(p.supplied) > 0).map((p) => ({ value: p.id, label: plLabel(p) }))}
        onChange={(pid) => setLine(l.key, { po_line_id: pid })} />) },
    ['XK', 'TL'].includes(type) && { title: 'Vị trí – Hạng mục *', width: 320, render: (_: any, l: any) => <WiPicker value={l.work_item_id} disabled={dis} style={{ width: 320 }} onChange={(w, x) => setLine(l.key, { work_item_id: w, zone_id: x?.zone_id })} /> },
    type === 'NK' && { title: 'Vị trí · Hạng mục', render: (_: any, l: any) => l.zone_id && `${tree.path(l.zone_id)} · ${wiById(l.work_item_id)?.name ?? ''}` },
    { title: 'Ghi chú (số tấm, lô / màu vân)', render: (_: any, l: any) => <Input value={l.note} disabled={dis} onChange={(e) => setLine(l.key, { note: e.target.value })} style={{ minWidth: 140 }} /> },
    { title: '', render: (_: any, l: any) => { const w = warn(l); return w && <Tag color="gold">{w}</Tag> } },
    { title: '', render: (_: any, l: any) => !dis && <Button size="small" type="text" danger icon={<DeleteOutlined />} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} /> },
  ].filter(Boolean)

  if (!t) return <Alert type="error" message="Loại phiếu không hợp lệ" />
  return (
    <div className="panel">
      <PageHeader title={v?.no ? `${t.label} ${v.no}` : v ? `${t.label} (Nháp – chưa có số)` : t.label + ' mới'} sub={`${t.flow}${t.approval ? ' · cần Chỉ huy trưởng duyệt' : ''}`} extra={<>
        {v && <StatusTag status={v.status} />}
        {v && <VoucherActions rpcName="stock_action" record={v} module={type === 'DK' ? '__admin' : 'stock'} needsApproval={t.approval} dirty={dirty}
          onSave={editable ? save : undefined} onDone={load} printUrl={`/print/stock/${v.id}`} />}
      </>} />
      <VoucherFormKeys editable={editable} postMode={postMode} setPostMode={setPostMode} postLabel={t.approval ? 'Ghi sổ (gửi duyệt)' : 'Ghi sổ'}
        onPost={submit} onDraft={onSave} onNew={(type === 'DK' ? isAdmin : perm('stock', 'edit')) && createNext}
        onDelete={canDelete && (() => delOne.ask([v]))} deleteHint={canDelete ? 'Xóa phiếu này' : 'Cần quyền Xóa (người lập luôn xóa được phiếu Nháp của mình); phiếu Chờ duyệt phải Rút lại trước'} />
      {v?.no_history?.length > 0 && <Typography.Text type="secondary" style={{ display: 'block', marginBottom: 8, fontSize: 12 }}>Số cũ (trước khi đánh lại số): {v.no_history.join(', ')}</Typography.Text>}
      {v?.reject_reason && v.status === 'draft' && <Alert type="warning" showIcon style={{ marginBottom: 12 }} message={`Bị trả lại: ${v.reject_reason}`} />}
      {type === 'XH' && editable && <Alert type="info" showIcon style={{ marginBottom: 12 }} message="Chỉ hủy hàng đang ở kho dự án. Hàng lỗi ở khu thi công: lập phiếu Trả lại kho dự án trước, rồi mới xuất hủy." />}
      <div className="voucher-form" onKeyDownCapture={enterToNext((box) => { if (!dis) { addLine(); focusLastRow(box) } })}>
      <Form form={form} layout="vertical" disabled={dis} onValuesChange={() => setDirty(true)}>
        <Row gutter={12}>
          <Col xs={12} md={4}><Form.Item name="date" label="Ngày" rules={[{ required: true }]}><DatePicker format="DD/MM/YYYY" style={{ width: '100%' }} /></Form.Item></Col>
          {type === 'NK' && <Col xs={24} md={8}><Form.Item name="po_id" label="PO (không bắt buộc)">
            <Select showSearch allowClear optionFilterProp="label" placeholder="Không theo PO" options={pos.map((p) => ({ value: p.id, label: `${p.no} – ${p.basis}` }))}
              onChange={(val) => { if (val && !lines.some((l) => l.item_id)) fillFromPo(val); else setLines((ls) => ls.map((l) => ({ ...l, po_line_id: undefined }))) }} />
          </Form.Item></Col>}
          {type === 'NK' && <Col xs={12} md={4}><Form.Item name="central_no" label="Số phiếu xuất Tổng kho"><Input /></Form.Item></Col>}
          {['XK', 'TL'].includes(type) && <Col xs={24} md={6}><Form.Item name="crew_id" label="Tổ đội *" rules={[{ required: true, message: 'Chọn tổ đội' }]}>
            <Select showSearch optionFilterProp="label" options={crews.filter((c) => c.active).map((c) => ({ value: c.id, label: c.name }))} /></Form.Item></Col>}
          {type === 'TT' && <Col xs={24} md={8}><Form.Item name="reason" label="Lý do trả *" rules={[{ required: true, message: 'Ghi lý do' }]}><Input /></Form.Item></Col>}
          {type === 'XH' && <Col xs={24} md={6}><Form.Item name="cancel_reason_id" label="Lý do hủy *" rules={[{ required: true, message: 'Chọn lý do' }]}>
            <Select options={reasons.filter((r) => r.active).map((r) => ({ value: r.id, label: r.name }))} /></Form.Item></Col>}
          <Col xs={12} md={4}><Form.Item name="deliverer" label="Người giao"><Input /></Form.Item></Col>
          <Col xs={12} md={4}><Form.Item name="receiver" label="Người nhận"><Input /></Form.Item></Col>
          <Col xs={24} md={12}><Form.Item name="description" label="Diễn giải"><Input /></Form.Item></Col>
          <Col xs={24} md={12}><Form.Item name="images" label={type === 'XH' ? 'Ảnh hàng hủy (đính sau cũng được)' : 'Ảnh đính kèm (biên bản, ảnh hàng)'}><ImageField folder={projectId!} disabled={dis} appendTo={v && v.status !== 'cancelled' ? { table: 'stock_vouchers', id: v.id } : undefined} /></Form.Item></Col>
        </Row>
      </Form>
      <Space style={{ marginBottom: 8 }}>
        <Typography.Text strong>Dòng vật tư</Typography.Text>
        {!dis && <Button size="small" icon={<PlusOutlined />} onClick={addLine}>Thêm dòng</Button>}
        {!dis && type === 'NK' && poId && <Button size="small" onClick={() => fillFromPo(poId)}>Điền các dòng còn thiếu</Button>}
      </Space>
      <Table className="lines-table" rowKey="key" size="small" dataSource={lines} pagination={false} scroll={{ x: true }} columns={cols}
        summary={() => <Table.Summary.Row><Table.Summary.Cell index={0} colSpan={type === 'NK' ? 5 : 4}>Tổng số lượng</Table.Summary.Cell>
          <Table.Summary.Cell index={1} align="left">{fmtQty(total)}</Table.Summary.Cell></Table.Summary.Row>} />
      </div>
      {!dis && <Typography.Text type="secondary" style={{ display: 'block', marginTop: 6, fontSize: 12 }}><span className="kbd">Enter</span> sang ô tiếp theo · ở ô cuối thì thêm dòng · <span className="kbd">F3</span> ghi</Typography.Text>}
      <AuditFooter r={v} />
    </div>
  )
}
