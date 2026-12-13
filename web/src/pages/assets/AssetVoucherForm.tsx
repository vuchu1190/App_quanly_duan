import { useEffect, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Alert, App as AntApp, AutoComplete, Button, Col, DatePicker, Form, Input, InputNumber, Row, Segmented, Select, Space, Table, Typography } from 'antd'
import { DeleteOutlined, PlusOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { useApp, useLookups } from '../../context'
import { AuditFooter, ImageField, ItemSelect, PageHeader, StatusTag, VoucherActions } from '../../components'
import { ASSET_STATUS, ASSET_TYPES } from '../../lib/constants'
import { fmtMoney, numFormatter, numParser, toISO } from '../../lib/format'
import { rpc, sb, q } from '../../lib/supabase'
import { VoucherFormKeys, enterToNext, focusLastRow } from '../../hotkeys'
import { useBulkDelete } from '../../importui'

let tmp = 0
const blank = (isNew = false) => ({ key: 'n' + ++tmp, asset_id: undefined, mode: isNew ? 'new' : 'card', new_item_id: undefined, new_code: '', new_serial: '', new_qty: 1, new_value: undefined, condition: undefined, note: '' })
// Tình trạng thẻ hợp lệ cho từng loại phiếu
const VALID: Record<string, string[]> = { GIAO: ['TRONG_KHO', 'DANG_DUNG'], THU_HOI: ['DANG_DUNG'], DIEU_CHUYEN: ['TRONG_KHO', 'DANG_DUNG', 'HONG'], HONG_MAT: ['TRONG_KHO', 'DANG_DUNG', 'HONG'] }

export default function AssetVoucherForm() {
  const { id } = useParams()
  const [sp] = useSearchParams()
  const isNew = id === 'new'
  const { projectId, perm, allProjects, session, isAdmin } = useApp()
  const { itemById, crews } = useLookups()
  const { message } = AntApp.useApp()
  const nav = useNavigate()
  const [form] = Form.useForm()
  const [v, setV] = useState<any>(null)
  const [type, setType] = useState(sp.get('type') || 'NHAN')
  const [postMode, setPostMode] = useState(id === 'new' && sp.get('st') !== 'draft')
  const [lines, setLines] = useState<any[]>([blank(type === 'NHAN')])
  const [assets, setAssets] = useState<any[]>([])
  const t = ASSET_TYPES[type]

  const load = async () => {
    if (!projectId) return
    setAssets(await q(sb.from('assets').select('*').or(`project_id.eq.${projectId},transit_to_project_id.eq.${projectId}`).order('code')))
    if (isNew) { form.setFieldsValue({ date: dayjs(), images: [] }); return }
    const x = await q(sb.from('asset_vouchers').select('*').eq('id', id).single())
    const ls = await q(sb.from('asset_voucher_lines').select('*').eq('voucher_id', id).order('sort'))
    setV(x); setType(x.type); form.setFieldsValue({ ...x, date: dayjs(x.date), to_project_id: x.to_project_id ?? (x.type === 'DIEU_CHUYEN' ? 'central' : undefined) })
    setLines(ls.map((l: any) => ({ ...l, key: l.id, mode: !l.asset_id && l.new_item_id ? 'new' : 'card' })))
  }
  useEffect(() => { load().catch((e) => message.error(e.message)) }, [id, projectId])

  const editable = (isNew || v?.status === 'draft') && perm('asset', 'edit')
  const dis = !editable
  const setLine = (key: string, patch: any) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)))
  const cardOptions = (cur?: string) => assets.filter((a) => a.id === cur || (type === 'NHAN'
    ? a.status === 'TREN_DUONG' && a.transit_to_project_id === projectId
    : a.project_id === projectId && a.status !== 'TREN_DUONG' && VALID[type]?.includes(a.status)))
    .map((a) => ({ value: a.id, label: `${a.code} – ${itemById(a.item_id)?.name ?? ''} (${ASSET_STATUS[a.status].text}${a.holder ? ', ' + a.holder : ''})` }))

  const save = async () => {
    const h = await form.validateFields()
    const valid = lines.filter((l) => l.asset_id || l.new_item_id)
    const header = { ...h, date: toISO(h.date), type, project_id: projectId, to_project_id: h.to_project_id === 'central' ? null : h.to_project_id ?? null }
    let vid = v?.id
    if (isNew) vid = (await q(sb.from('asset_vouchers').insert(header).select().single())).id
    else await q(sb.from('asset_vouchers').update(header).eq('id', vid))
    await q(sb.from('asset_voucher_lines').delete().eq('voucher_id', vid))
    if (valid.length) await q(sb.from('asset_voucher_lines').insert(valid.map((l, i) => l.mode === 'new'
      ? { voucher_id: vid, sort: i, new_item_id: l.new_item_id, new_code: l.new_code || null, new_serial: l.new_serial || null, new_qty: l.new_qty || 1, new_value: l.new_value || 0, note: l.note || null }
      : { voucher_id: vid, sort: i, asset_id: l.asset_id, condition: l.condition || null, note: l.note || null })))
    return vid
  }
  const onSave = async () => {
    try { const vid = await save(); message.success('Đã lưu nháp'); if (isNew) nav('/assets/vouchers/' + vid, { replace: true }); else await load() }
    catch (e: any) { if (!e?.errorFields) message.error(e.message) }
  }
  const saveAndSubmit = async () => {
    let vid: string
    try { vid = await save() } catch (e: any) { if (!e?.errorFields) message.error(e.message); return }
    try { const r = await rpc('asset_action', { p_id: vid, p_action: 'submit', p_reason: null }); message.success(r === 'pending' ? 'Đã gửi Chỉ huy trưởng duyệt' : 'Đã ghi sổ') }
    catch (e: any) { message.error(e.message + ' (phiếu đã lưu nháp)') }
    nav('/assets/vouchers/' + vid, { replace: true })
  }
  const posted = v?.status === 'posted'
  const delOne = useBulkDelete('asset_vouchers', v ? [v] : [], () => nav('/assets/vouchers'), { everyone: true })
  const canDelete = !!v?.id && (v.status === 'draft' ? (v.created_by === session?.user.id || perm('asset', 'delete')) : v.status === 'cancelled' && isAdmin)
  const createNext = () => nav(`/assets/vouchers/new?type=${type}&st=${(v ? v.status === 'draft' : !postMode) ? 'draft' : 'post'}`)
  const addLine = () => setLines((ls) => [...ls, blank(type === 'NHAN')])

  const cols: any[] = [
    { title: '#', width: 40, render: (_: any, __: any, i: number) => i + 1 },
    type === 'NHAN' && { title: 'Kiểu', width: 170, render: (_: any, l: any) => <Segmented size="small" disabled={dis} value={l.mode} onChange={(m) => setLine(l.key, { mode: m })}
      options={[{ value: 'new', label: 'Thẻ mới' }, { value: 'card', label: 'Thẻ đang đến' }]} /> },
    { title: 'Thẻ / danh mục', width: 320, render: (_: any, l: any) => l.mode === 'new'
      ? (posted && l.asset_id ? assets.find((a) => a.id === l.asset_id)?.code : <ItemSelect kinds={['CCDC', 'TS']} value={l.new_item_id} disabled={dis} style={{ width: 300 }} onChange={(val) => setLine(l.key, { new_item_id: val })} />)
      : <Select showSearch optionFilterProp="label" value={l.asset_id} disabled={dis} style={{ width: 320 }} placeholder="Chọn thẻ" options={cardOptions(l.asset_id)} onChange={(val) => setLine(l.key, { asset_id: val })} /> },
    type === 'NHAN' && { title: 'Mã thẻ (để trống: tự sinh)', render: (_: any, l: any) => l.mode === 'new' && <Input value={l.new_code} disabled={dis} onChange={(e) => setLine(l.key, { new_code: e.target.value })} style={{ width: 150 }} /> },
    type === 'NHAN' && { title: 'Serial', render: (_: any, l: any) => l.mode === 'new' && <Input value={l.new_serial} disabled={dis} onChange={(e) => setLine(l.key, { new_serial: e.target.value })} style={{ width: 120 }} /> },
    type === 'NHAN' && { title: 'SL', render: (_: any, l: any) => l.mode === 'new' && <InputNumber value={l.new_qty} min={1} disabled={dis} onChange={(val) => setLine(l.key, { new_qty: val })} style={{ width: 70 }} /> },
    type === 'NHAN' && { title: 'Nguyên giá', render: (_: any, l: any) => l.mode === 'new' && <InputNumber value={l.new_value} min={0} disabled={dis} formatter={numFormatter} parser={numParser} onChange={(val) => setLine(l.key, { new_value: val })} style={{ width: 130 }} /> },
    type === 'THU_HOI' && { title: 'Tình trạng khi thu', render: (_: any, l: any) => <Select value={l.condition ?? 'TOT'} disabled={dis} style={{ width: 110 }} onChange={(c) => setLine(l.key, { condition: c })} options={[{ value: 'TOT', label: 'Tốt' }, { value: 'HONG', label: 'Hỏng' }]} /> },
    type === 'HONG_MAT' && { title: 'Hỏng / mất *', render: (_: any, l: any) => <Select value={l.condition} disabled={dis} style={{ width: 110 }} onChange={(c) => setLine(l.key, { condition: c })} options={[{ value: 'HONG', label: 'Hỏng' }, { value: 'MAT', label: 'Mất' }]} /> },
    type !== 'NHAN' && { title: 'Nguyên giá', align: 'right', render: (_: any, l: any) => fmtMoney(assets.find((a) => a.id === l.asset_id)?.original_value) },
    { title: 'Ghi chú', render: (_: any, l: any) => <Input value={l.note} disabled={dis} onChange={(e) => setLine(l.key, { note: e.target.value })} style={{ minWidth: 120 }} /> },
    { title: '', render: (_: any, l: any) => !dis && <Button size="small" type="text" danger icon={<DeleteOutlined />} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} /> },
  ].filter(Boolean)

  if (!t) return <Alert type="error" message="Loại phiếu không hợp lệ" />
  return (
    <div className="panel">
      <PageHeader title={v?.no ? `${t.label} ${v.no}` : `Phiếu ${t.label.toLowerCase()} mới`} sub={t.approval ? 'Cần Chỉ huy trưởng duyệt' : undefined} extra={<>
        {v && <StatusTag status={v.status} />}
        {v && <VoucherActions rpcName="asset_action" record={v} module="asset" needsApproval={t.approval} onSave={editable ? save : undefined} onDone={load} />}
      </>} />
      <VoucherFormKeys editable={editable} postMode={postMode} setPostMode={setPostMode} postLabel={t.approval ? 'Ghi sổ (gửi duyệt)' : 'Ghi sổ'}
        onPost={saveAndSubmit} onDraft={onSave} onNew={perm('asset', 'edit') && createNext}
        onDelete={canDelete && (() => delOne.ask([v]))} deleteHint={canDelete ? 'Xóa phiếu này' : 'Chỉ xóa được phiếu Nháp (người lập hoặc có quyền Xóa)'} />
      {v?.reject_reason && v.status === 'draft' && <Alert type="warning" showIcon style={{ marginBottom: 12 }} message={`Bị trả lại: ${v.reject_reason}`} />}
      {type === 'DIEU_CHUYEN' && <Alert type="info" showIcon style={{ marginBottom: 12 }} message="Chuyển sang dự án khác: thẻ ở trạng thái Trên đường cho đến khi dự án nhận lập phiếu Nhận về." />}
      <div className="voucher-form" onKeyDownCapture={enterToNext((box) => { if (!dis) { addLine(); focusLastRow(box) } })}>
      <Form form={form} layout="vertical" disabled={dis}>
        <Row gutter={12}>
          <Col xs={12} md={4}><Form.Item name="date" label="Ngày" rules={[{ required: true }]}><DatePicker format="DD/MM/YYYY" style={{ width: '100%' }} /></Form.Item></Col>
          {type === 'NHAN' && <Col xs={12} md={6}><Form.Item name="source" label="Nơi đến từ"><AutoComplete options={['Tổng kho', 'Dự án khác', 'Mua mới'].map((value) => ({ value }))} /></Form.Item></Col>}
          {type === 'GIAO' && <Col xs={24} md={8}><Form.Item name="holder" label="Người / tổ đội nhận *" rules={[{ required: true }]}>
            <AutoComplete options={crews.filter((c) => c.active).map((c) => ({ value: c.name }))} filterOption /></Form.Item></Col>}
          {type === 'DIEU_CHUYEN' && <Col xs={24} md={8}><Form.Item name="to_project_id" label="Nơi đến *" rules={[{ required: true }]}>
            <Select options={[{ value: 'central', label: 'Tổng kho' }, ...allProjects.filter((p) => p.id !== projectId && p.active).map((p) => ({ value: p.id, label: `${p.code} – ${p.name}` }))]} /></Form.Item></Col>}
          {type === 'DIEU_CHUYEN' && <Col xs={12} md={6}><Form.Item name="carrier" label="Người vận chuyển"><Input /></Form.Item></Col>}
          {type === 'HONG_MAT' && <Col xs={12} md={6}><Form.Item name="responsible" label="Người chịu trách nhiệm"><Input /></Form.Item></Col>}
          <Col xs={24} md={10}><Form.Item name="description" label={type === 'HONG_MAT' ? 'Mô tả' : 'Diễn giải'}><Input /></Form.Item></Col>
          <Col xs={24} md={12}><Form.Item name="images" label={type === 'HONG_MAT' ? 'Ảnh hư hỏng (đính sau cũng được)' : type === 'GIAO' ? 'Chữ ký / ảnh biên bản' : 'Ảnh biên bản'}><ImageField folder={projectId!} disabled={dis} appendTo={v && v.status !== 'cancelled' ? { table: 'asset_vouchers', id: v.id } : undefined} /></Form.Item></Col>
        </Row>
      </Form>
      <Space style={{ marginBottom: 8 }}>
        <Typography.Text strong>Danh sách thẻ</Typography.Text>
        {!dis && <Button size="small" icon={<PlusOutlined />} onClick={addLine}>Thêm dòng</Button>}
      </Space>
      <Table className="lines-table" rowKey="key" size="small" dataSource={lines} pagination={false} scroll={{ x: true }} columns={cols} />
      </div>
      <AuditFooter r={v} />
    </div>
  )
}
