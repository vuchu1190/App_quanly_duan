import { useEffect, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Alert, App as AntApp, AutoComplete, Col, DatePicker, Form, Input, InputNumber, Row, TreeSelect, Typography } from 'antd'
import dayjs from 'dayjs'
import { useApp, useLookups } from '../../context'
import { AuditFooter, ImageField, PageHeader, StatusTag, VoucherActions, WiPicker } from '../../components'
import { CASH_SOURCES } from '../../lib/constants'
import { fmtMoney, moneyToWords, numFormatter, numParser, toISO } from '../../lib/format'
import { rpc, sb, q } from '../../lib/supabase'
import { VoucherFormKeys, enterToNext } from '../../hotkeys'
import { useBulkDelete } from '../../importui'

export default function CashForm() {
  const { id } = useParams()
  const [sp] = useSearchParams()
  const isNew = id === 'new'
  const { projectId, project, perm, session, isAdmin } = useApp()
  const { expenseCats } = useLookups()
  const { message } = AntApp.useApp()
  const nav = useNavigate()
  const [form] = Form.useForm()
  const [v, setV] = useState<any>(null)
  const [type, setType] = useState(sp.get('type') || 'PT')
  const [postMode, setPostMode] = useState(id === 'new' && sp.get('st') !== 'draft')
  const [persons, setPersons] = useState<string[]>([])
  const amount = Form.useWatch('amount', form)

  const load = async () => {
    if (!projectId) return
    const ps = await q(sb.from('cash_vouchers').select('person').eq('project_id', projectId).limit(500))
    setPersons([...new Set(ps.map((p: any) => p.person))] as string[])
    if (isNew) { form.setFieldsValue({ date: dayjs(), images: [] }); return }
    const x = await q(sb.from('cash_vouchers').select('*').eq('id', id).single())
    setV(x); setType(x.type); form.setFieldsValue({ ...x, date: dayjs(x.date) })
  }
  useEffect(() => { load().catch((e) => message.error(e.message)) }, [id, projectId])

  const editable = (isNew || v?.status === 'draft') && perm('cash', 'edit')
  const overLimit = false   // v2.3 bỏ bước duyệt phiếu chi vượt hạn mức
  const save = async () => {
    const h = await form.validateFields()
    const row = { ...h, date: toISO(h.date), type, project_id: projectId, zone_id: h.zone_id ?? null, work_item_id: h.work_item_id ?? null,
      source: type === 'PT' ? h.source : null, expense_category_id: type === 'PC' ? h.expense_category_id : null }
    if (isNew) return (await q(sb.from('cash_vouchers').insert(row).select().single())).id
    await q(sb.from('cash_vouchers').update(row).eq('id', v.id)); return v.id
  }
  const onSave = async () => {
    try { const vid = await save(); message.success('Đã lưu nháp'); if (isNew) nav('/cash/' + vid, { replace: true }); else await load() }
    catch (e: any) { if (!e?.errorFields) message.error(e.message) }
  }
  const saveAndSubmit = async () => {
    let vid: string
    try { vid = await save() } catch (e: any) { if (!e?.errorFields) message.error(e.message); return }
    try { const r = await rpc('cash_action', { p_id: vid, p_action: 'submit', p_reason: null }); message.success(r === 'pending' ? 'Vượt hạn mức: đã gửi Chỉ huy trưởng duyệt' : 'Đã ghi sổ') }
    catch (e: any) { message.error(e.message + ' (phiếu đã lưu nháp)') }
    nav('/cash/' + vid, { replace: true })
  }

  // F8 xóa: phiếu Nháp (người lập hoặc có quyền Xóa); Quản trị xóa thêm phiếu Đã hủy
  const delOne = useBulkDelete('cash_vouchers', v ? [v] : [], () => nav('/cash'), { everyone: true })
  const canDelete = !!v?.id && (v.status === 'draft' ? (v.created_by === session?.user.id || perm('cash', 'delete')) : v.status === 'cancelled' && isAdmin)
  const createNext = () => nav(`/cash/new?type=${type}&st=${(v ? v.status === 'draft' : !postMode) ? 'draft' : 'post'}`)

  // Cây danh mục chi phí: nhóm → mục
  const tree = expenseCats.filter((c) => !c.parent_id && c.active).map((p) => ({
    value: p.id, title: p.name, children: expenseCats.filter((c) => c.parent_id === p.id && c.active).map((c) => ({ value: c.id, title: c.name })),
  }))
  const label = type === 'PT' ? 'Phiếu thu' : 'Phiếu chi'
  return (
    <div className="panel">
      <PageHeader title={v?.no ? `${label} ${v.no}` : `${label} mới`} sub={project?.name} extra={<>
        {v && <StatusTag status={v.status} />}
        {v && <VoucherActions rpcName="cash_action" record={v} module="cash" needsApproval={overLimit} onSave={editable ? save : undefined} onDone={load} printUrl={`/print/cash/${v.id}`} />}
      </>} />
      <VoucherFormKeys editable={editable} postMode={postMode} setPostMode={setPostMode} postLabel={overLimit ? 'Ghi sổ (gửi duyệt)' : 'Ghi sổ'}
        onPost={saveAndSubmit} onDraft={onSave} onNew={perm('cash', 'edit') && createNext}
        onDelete={canDelete && (() => delOne.ask([v]))} deleteHint={canDelete ? 'Xóa phiếu này' : 'Chỉ xóa được phiếu Nháp (người lập hoặc có quyền Xóa)'} />
      {v?.reject_reason && v.status === 'draft' && <Alert type="warning" showIcon style={{ marginBottom: 12 }} message={`Bị trả lại: ${v.reject_reason}`} />}
      {overLimit && editable && <Alert type="info" showIcon style={{ marginBottom: 12 }} message={`Số tiền vượt hạn mức ${fmtMoney(project?.cash_limit)} đ: phiếu sẽ chờ Chỉ huy trưởng duyệt.`} />}
      <div className="voucher-form" onKeyDownCapture={enterToNext()}>
      <Form form={form} layout="vertical" disabled={!editable} style={{ maxWidth: 900 }}>
        <Row gutter={12}>
          <Col xs={12} md={6}><Form.Item name="date" label="Ngày" rules={[{ required: true }]}><DatePicker format="DD/MM/YYYY" style={{ width: '100%' }} /></Form.Item></Col>
          <Col xs={24} md={10}><Form.Item name="person" label={type === 'PT' ? 'Người nộp' : 'Người nhận'} rules={[{ required: true }]}>
            <AutoComplete options={persons.map((value) => ({ value }))} filterOption={(i, o) => String(o?.value).toLowerCase().includes(i.toLowerCase())} /></Form.Item></Col>
          {type === 'PT'
            ? <Col xs={24} md={8}><Form.Item name="source" label="Nguồn thu" rules={[{ required: true }]}><AutoComplete options={CASH_SOURCES.map((value) => ({ value }))} /></Form.Item></Col>
            : <Col xs={24} md={8}><Form.Item name="expense_category_id" label="Danh mục chi phí" rules={[{ required: true }]}><TreeSelect treeData={tree} treeDefaultExpandAll showSearch treeNodeFilterProp="title" /></Form.Item></Col>}
          <Col xs={24}><Form.Item name="reason" label="Lý do" rules={[{ required: true }]}><Input /></Form.Item></Col>
          <Col xs={24} md={8}><Form.Item name="amount" label="Số tiền" rules={[{ required: true }]} extra={amount ? <Typography.Text italic>{moneyToWords(amount)}</Typography.Text> : null}>
            <InputNumber style={{ width: '100%' }} min={1} formatter={numFormatter} parser={numParser} addonAfter="đ" /></Form.Item></Col>
          <Form.Item name="zone_id" hidden><Input /></Form.Item>
          <Col xs={24} md={16}><Form.Item name="work_item_id" label="Vị trí – Hạng mục (không bắt buộc)"><WiPicker style={{ width: '100%' }} onChange={(w, wi) => form.setFieldsValue({ work_item_id: w, zone_id: wi?.zone_id })} /></Form.Item></Col>
          <Col xs={24}><Form.Item name="images" label={type === 'PC' ? 'Ảnh chứng từ (hóa đơn, biên nhận; đính sau cũng được)' : 'Ảnh chứng từ'}><ImageField folder={projectId!} disabled={!editable} appendTo={v && v.status !== 'cancelled' ? { table: 'cash_vouchers', id: v.id } : undefined} /></Form.Item></Col>
        </Row>
      </Form>
      </div>
      <AuditFooter r={v} />
    </div>
  )
}
