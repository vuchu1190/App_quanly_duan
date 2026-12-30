import { useEffect, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { App as AntApp, AutoComplete, Col, DatePicker, Form, Input, Row, Typography } from 'antd'
import dayjs from 'dayjs'
import { outsideYear, useApp, useLookups, yearDefaultDate } from '../../context'
import { AuditFooter, CopyButton, ImageField, NumInput, PageHeader, StatusTag, VoucherActions, WiPicker, useMonthLocked } from '../../components'
import { CASH_SOURCES, CASH_TYPES, cashSigned } from '../../lib/constants'
import { fmtMoney, moneyToWords, toISO } from '../../lib/format'
import { rpc, sb, q } from '../../lib/supabase'
import { VoucherFormKeys, enterToNext, useEditMode } from '../../hotkeys'
import { useBulkDelete } from '../../importui'
import { cashDeleteOptions, sameCash } from '../../lib/cash'
import { ExpenseSelect } from '../../quickadd'
import { clearDraft, draftKey, useDraft } from '../../lib/draft'

export default function CashForm() {
  const { id } = useParams()
  const [sp] = useSearchParams()
  const isNew = id === 'new'
  const { projectId, project, perm, session, isAdmin, year } = useApp()
  const back = sp.get('back')        // mở từ Số dư đầu kỳ: Esc / sau khi ghi quay lại đó
  const { userName } = useLookups()
  const { message, modal } = AntApp.useApp()
  const nav = useNavigate()
  const [form] = Form.useForm()
  const [v, setV] = useState<any>(null)
  const [type, setType] = useState(sp.get('type') || 'PT')
  const [postMode, setPostMode] = useState(id === 'new' && sp.get('st') !== 'draft')
  const [persons, setPersons] = useState<string[]>([])
  const amount = Form.useWatch('amount', form)
  const [busy, setBusy] = useState(false)
  const dkey = draftKey(session?.user.id, projectId, 'cash:' + type)      // phiếu mới đang nhập dở (v3.5)
  const em = useEditMode({ isNew, onExit: () => { if (isNew) clearDraft(dkey); nav(back || '/cash') } })
  const restored = useDraft({ keyName: dkey, isNew, dirty: em.dirty, form, onRestore: () => em.setDirty() })

  const load = async () => {
    if (!projectId) return
    const ps = await q(sb.from('cash_vouchers').select('person').eq('project_id', projectId).limit(500))
    setPersons([...new Set(ps.map((p: any) => p.person))] as string[])
    if (isNew) {
      if (restored.current) return
      form.setFieldsValue({ date: yearDefaultDate(year), images: [], ...(type === 'DK' ? { person: 'Số dư đầu kỳ', reason: 'Số dư đầu kỳ quỹ' } : {}) })
      const src = sp.get('copy')      // v3.5 Nhân bản: chép mọi ô trừ ngày và ảnh
      if (src) {
        const c = await q(sb.from('cash_vouchers').select('person, source, expense_category_id, reason, amount, zone_id, work_item_id').eq('id', src).single())
        if (!restored.current) form.setFieldsValue(Object.fromEntries(['person', 'source', 'expense_category_id', 'reason', 'amount', 'zone_id', 'work_item_id'].map((k) => [k, c[k] ?? undefined])))
      }
      return
    }
    const x = await q(sb.from('cash_vouchers').select('*').eq('id', id).single())
    setV(x); setType(x.type); form.setFieldsValue({ ...x, date: dayjs(x.date) })
    if (em.takeAutoEdit() && x.status !== 'cancelled' && (x.type === 'DK' ? isAdmin || perm('system', 'edit') : perm('cash', 'edit'))) { setPostMode(x.status === 'posted'); em.startEdit() }
    return x
  }
  useEffect(() => { load().catch((e) => message.error(e.message)) }, [id, projectId])

  const isDK = type === 'DK'        // v3.0: số dư đầu kỳ quỹ (cộng vào quỹ, âm được) – quyền Sửa ở Hệ thống
  const canEditPerm = isDK ? isAdmin || perm('system', 'edit') : perm('cash', 'edit')
  const locked = useMonthLocked(projectId, v?.date)
  // v2.6: phiếu Nháp và Đã ghi sổ đều sửa được bằng F2 (phiếu Đã hủy thì không)
  const canEdit = !!v && v.status !== 'cancelled' && canEditPerm && !locked
  const editHint = !canEditPerm ? (isDK ? 'Số dư đầu kỳ cần quyền Sửa ở Hệ thống' : 'Cần quyền Sửa ở Quỹ tiền mặt') : v?.status === 'cancelled' ? 'Phiếu đã hủy không sửa được' : locked ? 'Tháng của phiếu đã khóa sổ' : ''
  const editable = em.editing && canEditPerm
  // Nạp lại trước khi sửa: thấy đúng nội dung mới nhất nếu người khác vừa sửa (v3.4)
  const startEdit = async () => { try { const x = await load(); if (!x || x.status === 'cancelled') return; setPostMode(x.status === 'posted'); em.startEdit() } catch (e: any) { message.error(e.message) } }

  // v2.6: lưu + ghi sổ / để Nháp trong một lần (voucher_save); phiếu đã ghi sổ sửa thẳng, lỗi thì giữ nguyên phiếu cũ
  const doSave = async (h: any) => {
    const row = { ...h, date: toISO(h.date), type, project_id: v?.project_id ?? projectId, updated_at: v?.updated_at, zone_id: h.zone_id ?? null, work_item_id: h.work_item_id ?? null,
      source: type === 'PT' ? h.source : null, expense_category_id: type === 'PC' ? h.expense_category_id : null }
    setBusy(true)
    try {
      const r = await rpc('voucher_save', { p_kind: 'cash', p_id: v?.id ?? null, p_header: row, p_lines: null, p_post: postMode })
      message.success(r.status === 'posted' ? 'Đã ghi sổ' : 'Đã lưu nháp')
      if (isNew) clearDraft(dkey)
      if (isNew) nav('/cash/' + r.id + (back ? '?back=' + encodeURIComponent(back) : ''), { replace: true })
      else { em.stopEdit(); await load() }
    } catch (e: any) { message.error(e.message) } finally { setBusy(false) }
  }
  // Những điều cần hỏi lại trước khi ghi (vẫn cho ghi): quỹ âm (v2.6), phiếu mới trùng người + số tiền (v3.5.1)
  const onSave = async () => {
    let h: any
    try { h = await form.validateFields() } catch { return }
    const asks: string[] = []
    try {
      if (postMode) {
        const cur = Number((await q(sb.from('cash_balance').select('balance').eq('project_id', projectId)))[0]?.balance ?? 0)
        const after = cur - (v?.status === 'posted' ? cashSigned(v) : 0) + cashSigned({ type, amount: h.amount })
        if (after < 0) asks.push(`Tồn quỹ sẽ bị âm: ${fmtMoney(cur)} đ → còn ${fmtMoney(after)} đ`)
      }
      if (isNew && !isDK) asks.push(...await sameCash(projectId!, { ...h, type, date: toISO(h.date)! }, userName))
    } catch (e: any) { message.error(e.message); return }
    if (!asks.length) return doSave(h)
    modal.confirm({
      title: 'Kiểm tra lại trước khi ghi', width: 560, okText: 'Vẫn ghi', cancelText: 'Xem lại', onOk: () => doSave(h),
      content: <ul style={{ paddingLeft: 18, margin: 0 }}>{asks.map((x) => <li key={x}>{x}</li>)}</ul>,
    })
  }

  // F8 xóa (v3.1 giống phiếu kho): có quyền Xóa ở Quỹ → phiếu Nháp, Đã ghi sổ, Đã hủy; người lập → phiếu Nháp của mình
  const delOne = useBulkDelete('cash_vouchers', v ? [v] : [], () => nav('/cash'), cashDeleteOptions)
  const canDelete = !!v?.id && (perm('cash', 'delete') || (isDK && canEditPerm) || (v.status === 'draft' && v.created_by === session?.user.id))
  const createNext = () => nav(`/cash/new?type=${type}&st=${(v ? v.status === 'draft' : !postMode) ? 'draft' : 'post'}`)

  const label = CASH_TYPES[type]?.label ?? 'Phiếu quỹ'
  return (
    <div className="panel">
      <PageHeader title={v?.no ? `${label} ${v.no}` : `${label} mới`} sub={project?.name} extra={<>
        {v && <StatusTag status={v.status} />}
        {v && !em.editing && !isDK && canEditPerm && <CopyButton onClick={() => nav(`/cash/new?type=${v.type}&copy=${v.id}`)} />}
        {v && <VoucherActions rpcName="cash_action" record={v} module={isDK ? 'system' : 'cash'} editing={em.editing} onDone={load} printUrl={`/print/cash/${v.id}`} />}
      </>} />
      <VoucherFormKeys editing={editable} canEdit={canEdit} editHint={editHint} onEdit={startEdit} postMode={postMode} setPostMode={setPostMode}
        onSave={onSave} busy={busy} onNew={canEditPerm && createNext}
        onDelete={canDelete && (() => delOne.ask([v]))} deleteHint={canDelete ? 'Xóa phiếu này' : 'Cần quyền Xóa ở Quỹ tiền mặt (người lập chỉ xóa được phiếu Nháp của mình)'} />
      <div className="voucher-form" onKeyDownCapture={enterToNext()}>
      <Form form={form} layout="vertical" disabled={!editable} style={{ maxWidth: 900 }} onValuesChange={em.setDirty}>
        <Row gutter={12}>
          <Col xs={12} md={6}><Form.Item name="date" label="Ngày" rules={[{ required: true }]}><DatePicker format="DD/MM/YYYY" style={{ width: '100%' }} disabledDate={outsideYear(v ? dayjs(v.date).year() : year)} /></Form.Item></Col>
          {isDK ? <Form.Item name="person" hidden><Input /></Form.Item> : <Col xs={24} md={10}><Form.Item name="person" label={type === 'PT' ? 'Người nộp' : 'Người nhận'} rules={[{ required: true }]}>
            <AutoComplete options={persons.map((value) => ({ value }))} filterOption={(i, o) => String(o?.value).toLowerCase().includes(i.toLowerCase())} /></Form.Item></Col>}
          {isDK ? null : type === 'PT'
            ? <Col xs={24} md={8}><Form.Item name="source" label="Nguồn thu" rules={[{ required: true }]}><AutoComplete options={CASH_SOURCES.map((value) => ({ value }))} /></Form.Item></Col>
            : <Col xs={24} md={8}><Form.Item name="expense_category_id" label="Danh mục chi phí" rules={[{ required: true }]}><ExpenseSelect disabled={!editable} /></Form.Item></Col>}
          <Col xs={24}><Form.Item name="reason" label="Lý do" rules={[{ required: true }]}><Input /></Form.Item></Col>
          <Col xs={24} md={8}><Form.Item name="amount" label={isDK ? 'Số dư (âm được)' : 'Số tiền'} rules={[{ required: true }]} extra={amount ? <Typography.Text italic>{(amount < 0 ? 'Âm ' : '') + moneyToWords(Math.abs(amount))}</Typography.Text> : null}>
            <NumInput money style={{ width: '100%' }} min={isDK ? undefined : 1} addonAfter="đ" /></Form.Item></Col>
          <Form.Item name="zone_id" hidden><Input /></Form.Item>
          {!isDK && <Col xs={24} md={16}><Form.Item name="work_item_id" label="Vị trí – Hạng mục (không bắt buộc)"><WiPicker style={{ width: '100%' }} onChange={(w, wi) => form.setFieldsValue({ work_item_id: w, zone_id: wi?.zone_id })} /></Form.Item></Col>}
          <Col xs={24}><Form.Item name="images" label={type === 'PC' ? 'Ảnh chứng từ (hóa đơn, biên nhận; đính sau cũng được)' : 'Ảnh chứng từ'}><ImageField folder={projectId!} disabled={!editable} appendTo={v && v.status !== 'cancelled' ? { table: 'cash_vouchers', id: v.id } : undefined} /></Form.Item></Col>
        </Row>
      </Form>
      </div>
      <AuditFooter r={v} />
    </div>
  )
}
