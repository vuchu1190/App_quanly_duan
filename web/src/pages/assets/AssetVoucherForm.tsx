import { useEffect, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Alert, App as AntApp, AutoComplete, Button, Col, DatePicker, Form, Input, Row, Segmented, Select, Space, Typography } from 'antd'
import { DeleteOutlined, PlusOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { outsideYear, useApp, useLookups, yearDefaultDate } from '../../context'
import { AuditFooter, ImageField, ItemSelect, LinesFoot, LinesTable, NumInput, PageHeader, StatusTag, VoucherActions, useMonthLocked } from '../../components'
import { ASSET_STATUS, ASSET_TYPES } from '../../lib/constants'
import { fmtMoney, fmtQty, toISO } from '../../lib/format'
import { rpc, sb, q, fetchAll } from '../../lib/supabase'
import { VoucherFormKeys, enterToNext, focusLastRow, useEditMode, useSingleFlight } from '../../hotkeys'
import { useBulkDelete } from '../../importui'
import { clearDraft, draftKey, useDraft } from '../../lib/draft'
import { PopupFoot } from '../../quickadd'
import { assetDeleteOptions, holderOptions } from '../../lib/asset'
import { optFilter } from '../../lib/text'

let tmp = 0
const blank = (isNew = false) => ({ key: 'n' + ++tmp, asset_id: undefined as string | undefined, qty: undefined as number | undefined, mode: isNew ? 'new' : 'card', new_item_id: undefined, new_code: '', new_serial: '', new_qty: 1, new_value: undefined, condition: undefined, note: '' })
// Tình trạng thẻ hợp lệ cho từng loại phiếu
const VALID: Record<string, string[]> = { GIAO: ['TRONG_KHO', 'DANG_DUNG'], THU_HOI: ['DANG_DUNG'], DIEU_CHUYEN: ['TRONG_KHO', 'DANG_DUNG', 'HONG'], HONG_MAT: ['TRONG_KHO', 'DANG_DUNG', 'HONG'] }

export default function AssetVoucherForm() {
  const { id } = useParams()
  const [sp] = useSearchParams()
  const isNew = id === 'new'
  const { projectId, perm, allProjects, session, year } = useApp()
  const { crews, profiles, unitName } = useLookups()
  const { message } = AntApp.useApp()
  const nav = useNavigate()
  const [form] = Form.useForm()
  const [v, setV] = useState<any>(null)
  const [type, setType] = useState(sp.get('type') || 'GIAO')
  const [postMode, setPostMode] = useState(id === 'new' && sp.get('st') !== 'draft')
  const [lines, setLines] = useState<any[]>([blank(type === 'NHAN')])
  const [assets, setAssets] = useState<any[]>([])
  const t = ASSET_TYPES[type]
  const [busy, setBusy] = useState(false)
  const dkey = draftKey(session?.user.id, projectId, 'asset:' + type)      // phiếu mới đang nhập dở (v3.5)
  const em = useEditMode({ isNew, onExit: () => { if (isNew) clearDraft(dkey); nav('/assets/vouchers') } })
  const restored = useDraft({ keyName: dkey, isNew, dirty: em.dirty, form, lines, setLines, dates: ['date', 'handed_at'], onRestore: () => em.setDirty() })

  const load = async () => {
    if (!projectId) return
    const cards = await fetchAll(() => sb.from('assets').select('*').or(`project_id.eq.${projectId},transit_to_project_id.eq.${projectId}`).order('code').order('id'))
    setAssets(cards)
    if (isNew) {
      if (restored.current) return
      form.setFieldsValue({ date: yearDefaultDate(year), handed_at: yearDefaultDate(year), images: [] })
      // Lập từ Sổ: các thẻ đã tích sẵn thành dòng, SL giao = cả thẻ
      const pre = (sp.get('cards') || '').split(',').filter(Boolean)
      if (pre.length) setLines(pre.map((cid) => ({ ...blank(), asset_id: cid, qty: Number(cards.find((a: any) => a.id === cid)?.qty) || undefined })))
      return
    }
    const x = await q(sb.from('asset_vouchers').select('*').eq('id', id).single())
    const ls = await q(sb.from('asset_voucher_lines').select('*').eq('voucher_id', id).order('sort'))
    setV(x); setType(x.type); form.setFieldsValue({ ...x, date: dayjs(x.date), handed_at: x.handed_at ? dayjs(x.handed_at) : null, to_project_id: x.to_project_id ?? (x.type === 'DIEU_CHUYEN' ? 'central' : undefined) })
    setLines(ls.map((l: any) => ({ ...l, qty: l.qty != null ? Number(l.qty) : undefined, key: l.id, mode: !l.asset_id && l.new_item_id ? 'new' : 'card' })))
    if (em.takeAutoEdit() && x.status !== 'cancelled' && perm('asset', 'edit')) { setPostMode(x.status === 'posted'); em.startEdit() }
    return x
  }
  useEffect(() => { load().catch((e) => message.error(e.message)) }, [id, projectId])

  const canEditPerm = perm('asset', 'edit')
  const locked = useMonthLocked(projectId, v?.date)
  // v2.6: phiếu Nháp và Đã ghi sổ đều sửa được bằng F2 (phiếu Đã hủy thì không)
  const canEdit = !!v && v.status !== 'cancelled' && canEditPerm && !locked
  const editHint = !canEditPerm ? 'Cần quyền Sửa ở CCDC & Tài sản' : v?.status === 'cancelled' ? 'Phiếu đã hủy không sửa được' : locked ? 'Tháng của phiếu đã khóa sổ' : ''
  const editable = em.editing && canEditPerm
  const once = useSingleFlight()
  // Nạp lại trước khi sửa: thấy đúng nội dung mới nhất nếu người khác vừa sửa (v3.4)
  const startEdit = () => once(async () => { try { const x = await load(); if (!x || x.status === 'cancelled') return; setPostMode(x.status === 'posted'); em.startEdit() } catch (e: any) { message.error(e.message) } })
  const dis = !editable
  const setLine = (key: string, patch: any) => { em.setDirty(); setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l))) }
  const cardOptions = (cur?: string) => assets.filter((a) => a.id === cur || (type === 'NHAN'
    ? a.status === 'TREN_DUONG' && a.transit_to_project_id === projectId
    : a.project_id === projectId && a.status !== 'TREN_DUONG' && VALID[type]?.includes(a.status) && (type !== 'GIAO' || Number(a.qty) > 0)))
    .map((a) => ({ value: a.id, label: `${a.code} – ${a.name ?? ''} · ${fmtQty(a.qty)} ${unitName(a.unit_id)} (${ASSET_STATUS[a.status]?.text ?? a.status}${a.holder ? ', ' + a.holder : ''})` }))
  const cardOf = (cid?: string) => assets.find((a) => a.id === cid)

  // v2.6: lưu + ghi sổ / để Nháp trong một lần (voucher_save). Phiếu đã ghi sổ: DB tự bỏ ghi (gộp thẻ con) → lưu → ghi lại; lỗi thì giữ nguyên.
  const onSave = async () => {
    let h: any
    try { h = await form.validateFields() } catch { return }
    const valid = lines.filter((l) => l.asset_id || l.new_item_id)
    const giao = type === 'GIAO'
    const header = { ...h, date: giao ? toISO(h.handed_at) : toISO(h.date), handed_at: giao && h.handed_at ? dayjs(h.handed_at).toISOString() : v?.handed_at ?? null, type, project_id: v?.project_id ?? projectId, updated_at: v?.updated_at, to_project_id: h.to_project_id === 'central' ? null : h.to_project_id ?? null }
    const rows = valid.map((l, i) => l.mode === 'new'
      ? { sort: i, new_item_id: l.new_item_id, new_code: l.new_code || null, new_serial: l.new_serial || null, new_qty: l.new_qty || 1, new_value: l.new_value || 0, note: l.note || null }
      : { sort: i, asset_id: l.asset_id, condition: l.condition || null, note: l.note || null,
          // Bàn giao một phần lô CCDC: ghi SL giao (DB tách thẻ khi SL giao < SL thẻ); giao cả thẻ thì để trống
          qty: type === 'GIAO' ? l.qty ?? null : null })
    setBusy(true)
    try {
      const r = await rpc('voucher_save', { p_kind: 'asset', p_id: v?.id ?? null, p_header: header, p_lines: rows, p_post: postMode })
      message.success(r.status === 'posted' ? 'Đã ghi sổ' : 'Đã lưu nháp')
      if (isNew) clearDraft(dkey)
      if (isNew) nav('/assets/vouchers/' + r.id, { replace: true })
      else { em.stopEdit(); await load() }
    } catch (e: any) { message.error(e.message) } finally { setBusy(false) }
  }
  const posted = v?.status === 'posted'
  // F8 xóa (v3.1 giống phiếu kho): có quyền Xóa → phiếu Nháp, Đã ghi sổ (thẻ trả về như trước phiếu), Đã hủy; người lập → phiếu Nháp của mình
  const delOne = useBulkDelete('asset_vouchers', v ? [v] : [], () => nav('/assets/vouchers'), assetDeleteOptions)
  const canDelete = !!v?.id && (perm('asset', 'delete') || (v.status === 'draft' && v.created_by === session?.user.id))
  const createNext = () => nav(`/assets/vouchers/new?type=${type}&st=${(v ? v.status === 'draft' : !postMode) ? 'draft' : 'post'}`)
  const addLine = () => { em.setDirty(); setLines((ls) => [...ls, blank(type === 'NHAN')]) }

  const cols: any[] = [
    { title: '#', key: 'no', width: 40, render: (_: any, __: any, i: number) => i + 1 },
    type === 'NHAN' && { title: 'Kiểu', width: 170, render: (_: any, l: any) => <Segmented size="small" disabled={dis} value={l.mode} onChange={(m) => setLine(l.key, { mode: m })}
      options={[{ value: 'new', label: 'Thẻ mới' }, { value: 'card', label: 'Thẻ đang đến' }]} /> },
    { title: 'Thẻ / danh mục', mOrder: 1, width: 320, render: (_: any, l: any) => l.mode === 'new'
      ? (posted && l.asset_id ? assets.find((a) => a.id === l.asset_id)?.code : <ItemSelect kinds={['CCDC', 'TS']} value={l.new_item_id} disabled={dis} style={{ width: 300 }} onChange={(val) => setLine(l.key, { new_item_id: val })} />)
      : <Select showSearch filterOption={optFilter} value={l.asset_id} disabled={dis} style={{ width: 320 }} placeholder="Chọn thẻ"
          popupRender={(menu) => <PopupFoot menu={menu} can={isNew && type === 'GIAO' && canEditPerm} label="Tạo thẻ mới (phiếu này được giữ lại)" onAdd={() => nav('/assets/card/new?back=' + encodeURIComponent('/assets/vouchers/new?type=GIAO'))} />}
          options={cardOptions(l.asset_id)} onChange={(val) => setLine(l.key, { asset_id: val })} /> },
    type === 'NHAN' && { title: 'Mã thẻ (để trống: tự sinh)', render: (_: any, l: any) => l.mode === 'new' && <Input value={l.new_code} disabled={dis} onChange={(e) => setLine(l.key, { new_code: e.target.value })} style={{ width: 150 }} /> },
    type === 'NHAN' && { title: 'Serial', render: (_: any, l: any) => l.mode === 'new' && <Input value={l.new_serial} disabled={dis} onChange={(e) => setLine(l.key, { new_serial: e.target.value })} style={{ width: 120 }} /> },
    type === 'NHAN' && { title: 'SL', render: (_: any, l: any) => l.mode === 'new' && <NumInput value={l.new_qty} min={1} disabled={dis} onChange={(val) => setLine(l.key, { new_qty: val })} style={{ width: 70 }} /> },
    type === 'NHAN' && { title: 'Nguyên giá', render: (_: any, l: any) => l.mode === 'new' && <NumInput money value={l.new_value} min={0} disabled={dis} onChange={(val) => setLine(l.key, { new_value: val })} style={{ width: 130 }} /> },
    type === 'GIAO' && { title: 'ĐVT', mOrder: 3, mHalf: true, width: 70, render: (_: any, l: any) => unitName(cardOf(l.asset_id)?.unit_id) },
    type === 'GIAO' && { title: 'SL giao', mOrder: 2, mHalf: true, width: 110, render: (_: any, l: any) => {
      const c = cardOf(l.asset_id); const max = Number(c?.qty) || undefined
      return <NumInput value={l.qty ?? max} min={0.01} max={posted ? undefined : max} disabled={dis || !c} style={{ width: 100 }} onChange={(q) => setLine(l.key, { qty: q ?? undefined })} />
    } },
    type === 'THU_HOI' && { title: 'Tình trạng khi thu', render: (_: any, l: any) => <Select value={l.condition ?? 'TOT'} disabled={dis} style={{ width: 110 }} onChange={(c) => setLine(l.key, { condition: c })} options={[{ value: 'TOT', label: 'Tốt' }, { value: 'HONG', label: 'Hỏng' }]} /> },
    type === 'HONG_MAT' && { title: 'Hỏng / mất *', render: (_: any, l: any) => <Select value={l.condition} disabled={dis} style={{ width: 110 }} onChange={(c) => setLine(l.key, { condition: c })} options={[{ value: 'HONG', label: 'Hỏng' }, { value: 'MAT', label: 'Mất' }]} /> },
    type !== 'NHAN' && type !== 'GIAO' && { title: 'Nguyên giá', align: 'right', render: (_: any, l: any) => fmtMoney(cardOf(l.asset_id)?.original_value) },
    { title: 'Ghi chú', render: (_: any, l: any) => <Input value={l.note} disabled={dis} onChange={(e) => setLine(l.key, { note: e.target.value })} style={{ minWidth: 120 }} /> },
    { title: '', key: 'del', render: (_: any, l: any) => !dis && <Button size="small" type="text" danger icon={<DeleteOutlined />} onClick={() => { em.setDirty(); setLines((ls) => ls.filter((x) => x.key !== l.key)) }} /> },
  ].filter(Boolean)

  if (!t) return <Alert type="error" message="Loại phiếu không hợp lệ" />
  return (
    <div className="panel">
      <PageHeader title={type === 'GIAO' ? (v?.no ? `Phiếu bàn giao ${v.no}` : 'Phiếu bàn giao tài sản, CCDC mới') : v?.no ? `${t.label} ${v.no}` : `Phiếu ${t.label.toLowerCase()} mới`} sub={t.approval ? 'Cần Chỉ huy trưởng duyệt' : undefined} extra={<>
        {v && <StatusTag status={v.status} />}
        {v && <VoucherActions rpcName="asset_action" record={v} module="asset" editing={em.editing} onDone={load} />}
      </>} />
      <VoucherFormKeys editing={editable} canEdit={canEdit} editHint={editHint} onEdit={startEdit} postMode={postMode} setPostMode={setPostMode}
        onSave={() => once(onSave)} busy={busy} onNew={canEditPerm && createNext}
        onDelete={canDelete && (() => delOne.ask([v]))} deleteHint={canDelete ? 'Xóa phiếu này' : 'Cần quyền Xóa ở CCDC & Tài sản (người lập chỉ xóa được phiếu Nháp của mình)'} />
      {type === 'DIEU_CHUYEN' && <Alert type="info" showIcon style={{ marginBottom: 12 }} message="Chuyển sang dự án khác: thẻ ở trạng thái Trên đường cho đến khi dự án nhận lập phiếu Nhận về." />}
      <div className="voucher-form" onKeyDownCapture={enterToNext((box) => { if (!dis) { addLine(); focusLastRow(box) } })}>
      <Form form={form} layout="vertical" disabled={dis} onValuesChange={em.setDirty}>
        <Row gutter={12}>
          {type !== 'GIAO' && <Col xs={12} md={4}><Form.Item name="date" label="Ngày" rules={[{ required: true }]}><DatePicker format="DD/MM/YYYY" style={{ width: '100%' }} disabledDate={outsideYear(v ? dayjs(v.date).year() : year)} /></Form.Item></Col>}
          {type === 'NHAN' && <Col xs={12} md={6}><Form.Item name="source" label="Nơi đến từ"><AutoComplete options={['Tổng kho', 'Dự án khác', 'Mua mới'].map((value) => ({ value }))} /></Form.Item></Col>}
          {type === 'GIAO' && <Col xs={24} md={8}><Form.Item name="holder" label="Người nhận" rules={[{ required: true, whitespace: true, message: 'Chọn hoặc gõ tên người nhận' }]}
            extra="Chọn nhân sự trong danh sách, hoặc gõ tên + SĐT người ngoài (tổ đội thuê ngoài)">
            <AutoComplete filterOption={optFilter} placeholder="Gõ tên để tìm"
              options={holderOptions(profiles, crews)} /></Form.Item></Col>}
          {type === 'GIAO' && <Col xs={24} md={6}><Form.Item name="handed_at" label="Ngày giờ bàn giao" rules={[{ required: true, message: 'Chọn ngày giờ bàn giao' }]}>
            <DatePicker showTime={{ format: 'HH:mm' }} format="DD/MM/YYYY HH:mm" style={{ width: '100%' }} disabledDate={outsideYear(v ? dayjs(v.date).year() : year)} /></Form.Item></Col>}
          {type === 'DIEU_CHUYEN' && <Col xs={24} md={8}><Form.Item name="to_project_id" label="Nơi đến *" rules={[{ required: true }]}>
            <Select options={[{ value: 'central', label: 'Tổng kho' }, ...allProjects.filter((p) => p.id !== projectId && p.active).map((p) => ({ value: p.id, label: `${p.code} – ${p.name}` }))]} /></Form.Item></Col>}
          {type === 'DIEU_CHUYEN' && <Col xs={12} md={6}><Form.Item name="carrier" label="Người vận chuyển"><Input /></Form.Item></Col>}
          {type === 'HONG_MAT' && <Col xs={12} md={6}><Form.Item name="responsible" label="Người chịu trách nhiệm"><Input /></Form.Item></Col>}
          <Col xs={24} md={10}><Form.Item name="description" label={type === 'HONG_MAT' ? 'Mô tả' : 'Diễn giải'}><Input /></Form.Item></Col>
          <Col xs={24} md={12}><Form.Item name="images" label={type === 'HONG_MAT' ? 'Ảnh hư hỏng (đính sau cũng được)' : type === 'GIAO' ? 'Chữ ký / ảnh biên bản' : 'Ảnh biên bản'}><ImageField folder={projectId!} disabled={dis} appendTo={v && v.status !== 'cancelled' ? { table: 'asset_vouchers', id: v.id } : undefined} /></Form.Item></Col>
        </Row>
      </Form>
      <Space wrap style={{ marginBottom: 8 }}>
        <Typography.Text strong>Danh sách thẻ</Typography.Text>
        {!dis && <Button size="small" icon={<PlusOutlined />} onClick={addLine}>Thêm dòng</Button>}
      </Space>
      <LinesTable rows={lines} cols={cols} mFoot={editable && <LinesFoot onAdd={addLine} onSave={() => once(onSave)} busy={busy} saveLabel={postMode ? 'Ghi sổ' : 'Ghi nháp'} />} />
      </div>
      <AuditFooter r={v} />
    </div>
  )
}
