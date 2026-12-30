import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Alert, App as AntApp, Button, Col, DatePicker, Form, Input, Row, Select, Space, Table, Tag, Typography } from 'antd'
import { DeleteOutlined, PlusOutlined, RollbackOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { outsideYear, useApp, useLookups, yearDefaultDate } from '../../context'
import { AuditFooter, CopyButton, ImageField, ItemSelect, LinesFoot, LinesTable, NumInput, PageHeader, StatusTag, VoucherActions, WiPicker, useMonthLocked } from '../../components'
import { STOCK_TYPES } from '../../lib/constants'
import { fmtQty, toISO } from '../../lib/format'
import { rpc, sb, q, fetchAll } from '../../lib/supabase'
import { VoucherFormKeys, enterToNext, focusLastRow, useEditMode, useSingleFlight } from '../../hotkeys'
import { useBulkDelete } from '../../importui'
import { fetchBalance, negativeItems, sameCentralNo, sameContent, stockDelta, stockDeleteOptions } from '../../lib/stock'
import { lineSupply } from '../../lib/po'
import { useRecent } from '../../lib/recent'
import { CatalogSelect } from '../../quickadd'
import { clearDraft, draftKey, useDraft } from '../../lib/draft'
import { optFilter } from '../../lib/text'

let tmp = 0
const blank = (prev?: any) => ({ key: 'n' + ++tmp, item_id: undefined, qty: undefined, po_line_id: undefined, zone_id: prev?.zone_id, work_item_id: prev?.work_item_id, note: '' })

export default function StockForm() {
  const { id } = useParams()
  const [sp] = useSearchParams()
  const isNew = id === 'new'
  const { projectId, project, perm, session, isAdmin, year } = useApp()
  const back = sp.get('back')        // mở từ Số dư đầu kỳ: Esc / sau khi ghi quay lại đó
  const { itemById, unitName, wiById, tree, itemLabel, userName } = useLookups()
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
  const [orig, setOrig] = useState<any[]>([])          // dòng đang lưu của phiếu (để tính tồn khi sửa phiếu đã ghi sổ)
  const [busy, setBusy] = useState(false)
  const [more, setMore] = useState(false)      // điện thoại: mở các ô ít dùng
  const dkey = draftKey(session?.user.id, projectId, 'stock:' + type)      // phiếu mới đang nhập dở (v3.5)
  const em = useEditMode({ isNew, onExit: () => { if (isNew) clearDraft(dkey); nav(back || '/stock?type=' + type) } })
  const restored = useDraft({ keyName: dkey, isNew, dirty: em.dirty, form, lines, setLines, onRestore: () => em.setDirty() })
  const recCrew = useRecent('crew'), recItem = useRecent('item'), recWi = useRecent('wi')
  // Ghi (F3) theo trạng thái chọn: Ghi sổ (mặc định với phiếu mới) hoặc Nháp. Phiếu mới bằng F4 kế thừa từ phiếu đang xem (?st=draft).
  const poId = Form.useWatch('po_id', form)
  const crewId = Form.useWatch('crew_id', form)
  const t = STOCK_TYPES[type]
  const wh = v?.warehouse_id || project?.warehouse_id

  const once = useSingleFlight()

  const load = async () => {
    if (!projectId) return
    const [pl, ps] = await Promise.all([
      fetchAll(() => sb.from('po_line_progress').select('*').eq('project_id', projectId).order('id')),
      q(sb.from('pos').select('id, no, basis, status').eq('project_id', projectId).in('status', ['sent', 'supplying', 'done']).order('no', { ascending: false })),
    ])
    setPoLines(pl); setPos(ps)
    if (isNew) {
      if (restored.current) return
      const po = sp.get('po'), src = sp.get('copy') || sp.get('from')
      form.setFieldsValue({ date: yearDefaultDate(year), images: [], po_id: po || undefined })
      if (po) fillFromPo(po, pl)
      if (src) await fillFromVoucher(src, !!sp.get('from'), pl, ps)
      return
    }
    const x = await q(sb.from('stock_vouchers').select('*').eq('id', id).single())
    const ls = await q(sb.from('stock_lines').select('*').eq('voucher_id', id).order('sort'))
    setV(x); setType(x.type); form.setFieldsValue({ ...x, date: dayjs(x.date) })
    setLines(ls.length ? ls.map((l: any) => ({ ...l, qty: Number(l.qty), key: l.id })) : [blank()]); setOrig(ls)
    if (em.takeAutoEdit() && x.status !== 'cancelled' && (x.type === 'DK' ? isAdmin || perm('system', 'edit') : perm('stock', 'edit'))) { em.startEdit() }
    return x
  }
  useEffect(() => { load().catch((e) => message.error(e.message)) }, [id, projectId])

  useEffect(() => {
    if (!wh) return
    fetchBalance(wh).then(setBalance).catch((e) => message.error(e.message))
  }, [wh, v])
  useEffect(() => {
    if (type !== 'TL' || !crewId) return
    fetchAll(() => sb.from('stock_moves').select('line_id, voucher_id, item_id, work_item_id, type, qty').eq('project_id', projectId).eq('crew_id', crewId).in('type', ['XK', 'TL']).order('line_id')).then(setCrewIssued).catch((e) => message.error(e.message))
  }, [type, crewId, projectId])

  const remaining = (pl: any) => pl ? lineSupply(pl).remain : 0
  const fillFromPo = (po: string, pl = poLines) => {
    const rows = pl.filter((l) => l.po_id === po && remaining(l) > 0).sort((a, b) => a.sort - b.sort)
      .map((l) => ({ ...blank(), item_id: l.item_id, po_line_id: l.id, zone_id: l.zone_id, work_item_id: l.work_item_id, qty: remaining(l) }))
    setLines(rows.length ? rows : [blank()]); em.setDirty()
    if (!rows.length) message.info('PO không còn dòng nào thiếu')
  }

  /**
   * v3.5 Nhân bản (?copy=) : chép tổ đội, lý do, người giao / nhận, diễn giải, các dòng. Không chép số phiếu Tổng kho, ảnh; PO đã đóng thì bỏ.
   * Trả lại từ phiếu xuất (?from=): tổ đội + vật tư + hạng mục, số lượng để trống; dòng không gõ số thì bỏ qua khi ghi.
   */
  const fillFromVoucher = async (src: string, asReturn: boolean, pl: any[], ps: any[]) => {
    const x = await q(sb.from('stock_vouchers').select('*').eq('id', src).single())
    const ls = await q<any[]>(sb.from('stock_lines').select('*').eq('voucher_id', src).order('sort'))
    if (restored.current) return
    if (asReturn) {
      form.setFieldsValue({ crew_id: x.crew_id, description: `Trả lại từ phiếu xuất ${x.no ?? ''}`.trim() })
      const seen = new Set<string>()
      setLines(ls.filter((l) => { const k = l.item_id + '|' + l.work_item_id; return !seen.has(k) && !!seen.add(k) })
        .map((l) => ({ ...blank(), item_id: l.item_id, zone_id: l.zone_id, work_item_id: l.work_item_id, optional: true })))
      return
    }
    const po = ps.some((p) => p.id === x.po_id) ? x.po_id : undefined
    form.setFieldsValue({ po_id: po, crew_id: x.crew_id ?? undefined, cancel_reason_id: x.cancel_reason_id ?? undefined, reason: x.reason ?? undefined,
      deliverer: x.deliverer ?? undefined, receiver: x.receiver ?? undefined, description: x.description ?? undefined })
    setLines(ls.map((l) => {
      const keep = l.po_line_id && (x.type !== 'NK' || po) && pl.some((p) => p.id === l.po_line_id)
      const inPo = x.type !== 'NK' || keep            // hàng nhập: vị trí đi theo dòng PO
      return { ...blank(), item_id: l.item_id, qty: Number(l.qty), po_line_id: keep ? l.po_line_id : undefined, zone_id: inPo ? l.zone_id : undefined, work_item_id: inPo ? l.work_item_id : undefined, note: l.note ?? '' }
    }))
  }

  const canEditPerm = type === 'DK' ? isAdmin || perm('system', 'edit') : perm('stock', 'edit')
  const locked = useMonthLocked(projectId, v?.date)
  // v2.6: phiếu Nháp và Đã ghi sổ đều sửa được bằng F2 (phiếu Đã hủy thì không)
  const canEdit = !!v && v.status !== 'cancelled' && canEditPerm && !locked
  const editHint = !canEditPerm ? (type === 'DK' ? 'Tồn đầu kỳ cần quyền Sửa ở Hệ thống' : 'Cần quyền Sửa ở Phiếu kho') : v?.status === 'cancelled' ? 'Phiếu đã hủy không sửa được' : locked ? 'Tháng của phiếu đã khóa sổ' : ''
  const editable = em.editing && canEditPerm
  // Nạp lại trước khi sửa: thấy đúng nội dung mới nhất nếu người khác vừa sửa (v3.4)
  const startEdit = () => once(async () => { try { const x = await load(); if (!x || x.status === 'cancelled') return; em.startEdit() } catch (e: any) { message.error(e.message) } })
  const setLine = (key: string, patch: any) => { em.setDirty(); setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l))) }
  const plById = useMemo(() => new Map(poLines.map((l) => [l.id, l])), [poLines])
  const plLabel = (l: any) => `${tree.codePath(l.zone_id)} · ${wiById(l.work_item_id)?.code ?? ''} · ${itemById(l.item_id)?.code ?? ''} (PO ${l.po_no}, còn ${fmtQty(remaining(l))})`

  // v3.4: tồn sau khi ghi phiếu này = tồn hiện tại − nội dung cũ của phiếu (nếu đang Đã ghi sổ) + nội dung mới (nếu chọn Ghi sổ).
  // Cộng mọi dòng cùng vật tư; tính cho mọi loại phiếu (sửa giảm phiếu nhập cũng làm giảm tồn).
  const deltaNow = (post = true) => stockDelta(type, post ? lines : [], 1, v?.status === 'posted' ? stockDelta(type, orig, -1) : new Map())
  const delta = editable ? deltaNow() : new Map<string, number>()
  const negNow = negativeItems(balance, delta)
  const negText = (list: ReturnType<typeof negativeItems>) => list.map((x) => `${itemLabel(x.item_id)}: tồn ${fmtQty(x.before)} → còn ${fmtQty(x.after)}`)
  // Phiếu trả lại: tổ đội còn giữ bao nhiêu ở hạng mục này = đã nhận − đã trả ở các phiếu khác
  const received = (l: any) => crewIssued.filter((m) => m.item_id === l.item_id && m.work_item_id === l.work_item_id && m.voucher_id !== v?.id)
    .reduce((s, m) => s + (m.type === 'XK' ? 1 : -1) * Number(m.qty), 0)
  const warn = (l: any): string | null => {
    if (!l.qty) return null
    if (type === 'NK' && l.po_line_id) { const r = remaining(plById.get(l.po_line_id)); if (l.qty > r) return `Vượt số còn thiếu của PO (${fmtQty(r)})` }
    if (type === 'TL' && crewId && l.work_item_id) {
      const got = received(l)
      if (lines.filter((x) => x.item_id === l.item_id && x.work_item_id === l.work_item_id).reduce((s, x) => s + (Number(x.qty) || 0), 0) > got + 0.0001) return `Trả nhiều hơn số tổ đội đã nhận cho hạng mục này (${fmtQty(got)})`
    }
    return null
  }

  // Dòng có nội dung. Dòng điền sẵn từ phiếu xuất (optional) chưa gõ số lượng thì bỏ qua
  const filled = () => lines.filter((l) => (l.item_id || l.qty) && !(l.optional && !(l.qty > 0)))
  // v2.6: lưu + ghi sổ / để Nháp trong một lần (hàm voucher_save). Phiếu đã ghi sổ: DB tự bỏ ghi → lưu → ghi lại; lỗi thì giữ nguyên phiếu cũ.
  const doSave = async (post: boolean) => {
    let h: any
    try { h = await form.validateFields() } catch { return }
    const valid = filled()
    if (!valid.length && lines.some((l) => l.optional)) { message.error('Gõ số lượng trả ít nhất 1 dòng'); return }
    const bad = valid.findIndex((l) => !l.item_id || !(l.qty > 0))
    if (bad >= 0) { message.error(`Dòng ${bad + 1}: cần chọn vật tư và số lượng > 0`); return }
    const header: any = { ...h, date: toISO(h.date), type, project_id: v?.project_id ?? projectId, warehouse_id: wh, updated_at: v?.updated_at }
    for (const k of ['po_id', 'central_no', 'crew_id', 'cancel_reason_id', 'reason']) if (header[k] === undefined) header[k] = null
    const rows = valid.map((l, i) => ({
      item_id: l.item_id, qty: l.qty, note: l.note || null, sort: i,
      po_line_id: ['NK', 'TT'].includes(type) ? l.po_line_id ?? null : null,
      zone_id: ['XK', 'TL', 'NK', 'TT'].includes(type) ? l.zone_id ?? null : null,
      work_item_id: ['XK', 'TL', 'NK', 'TT'].includes(type) ? l.work_item_id ?? null : null,
    }))
    setBusy(true)
    try {
      const r = await rpc('voucher_save', { p_kind: 'stock', p_id: v?.id ?? null, p_header: header, p_lines: rows, p_post: post })
      message.success(r.status === 'posted' ? 'Đã ghi sổ' : 'Đã lưu nháp')
      if (isNew) clearDraft(dkey)
      recCrew.remember([header.crew_id]); recItem.remember(rows.map((l) => l.item_id)); if (['XK', 'TL'].includes(type)) recWi.remember(rows.map((l) => l.work_item_id))
      if (isNew) nav('/stock/' + r.id + (back ? '?back=' + encodeURIComponent(back) : ''), { replace: true })
      else { em.stopEdit(); await load() }
    } catch (e: any) { message.error(e.message) } finally { setBusy(false) }
  }
  // Những điều cần hỏi lại trước khi ghi (vẫn cho ghi): tồn âm, trả nhiều hơn đã nhận, trùng số phiếu xuất Tổng kho
  const onSave = async (post: boolean) => {
    let h: any
    try { h = await form.validateFields() } catch { return }
    const asks: string[] = []
    try {
      const bal = await fetchBalance(wh!)              // tồn mới nhất, phòng khi người khác vừa xuất
      setBalance(bal)
      asks.push(...negText(negativeItems(bal, deltaNow(post))))
      const cn = String(h.central_no ?? '').trim()
      if (type === 'NK' && cn) asks.push(...await sameCentralNo(projectId!, cn, v?.id))
      if (isNew && type !== 'DK') asks.push(...await sameContent(projectId!, type, toISO(h.date)!, h.crew_id, filled().filter((l) => l.item_id && l.qty > 0), userName))
    } catch (e: any) { message.error(e.message); return }
    if (type === 'TL') lines.forEach((l, i) => { const w = warn(l); if (w) asks.push(`Dòng ${i + 1}: ${w}`) })
    if (!asks.length) return doSave(post)
    modal.confirm({
      title: 'Kiểm tra lại trước khi ghi', width: 560, okText: 'Vẫn ghi', cancelText: 'Xem lại',
      content: <ul style={{ paddingLeft: 18, margin: 0 }}>{asks.map((x) => <li key={x}>{x}</li>)}</ul>,
      onOk: () => doSave(post),
    })
  }
  // F8: xóa phiếu đang xem (Nháp / Đã ghi sổ / Đã hủy; người lập hoặc Quản trị; tháng chưa khóa sổ)
  const delOne = useBulkDelete('stock_vouchers', v ? [v] : [], () => nav('/stock?type=' + type), stockDeleteOptions(itemLabel))
  const canDelete = !!v?.id && ['draft', 'posted', 'cancelled'].includes(v.status) && (perm('stock', 'delete') || (type === 'DK' && canEditPerm) || (v.status === 'draft' && v.created_by === session?.user.id))
  // F4: phiếu mới cùng loại
  const createNext = () => nav(`/stock/new?type=${type}`)
  const addLine = () => { em.setDirty(); setLines((ls) => [...ls, type === 'NK' ? blank() : blank(ls[ls.length - 1])]) }

  const total = lines.reduce((s, l) => s + (Number(l.qty) || 0), 0)
  const dis = !editable
  const cols: any[] = [
    { title: '#', key: 'no', width: 20, render: (_: any, __: any, i: number) => i + 1 },
    type === 'NK' && { title: 'Dòng PO', mOrder: 1, width: 320, render: (_: any, l: any) => (
      <Select showSearch allowClear filterOption={optFilter} value={l.po_line_id} disabled={dis || !poId} style={{ width: 320 }} placeholder={poId ? 'Chọn dòng PO' : 'Không theo PO'}
        options={poLines.filter((p) => p.po_id === poId).map((p) => ({ value: p.id, label: plLabel(p) }))}
        onChange={(pid) => { const p = pid && plById.get(pid); setLine(l.key, p ? { po_line_id: pid, item_id: p.item_id, zone_id: p.zone_id, work_item_id: p.work_item_id } : { po_line_id: undefined, zone_id: undefined, work_item_id: undefined }) }} />) },
    { title: 'Vật tư', mOrder: 2, width: 220, render: (_: any, l: any) => <ItemSelect kinds={['VT']} value={l.item_id} disabled={dis || (type === 'NK' && !!l.po_line_id)} style={{ width: 220 }}
      onChange={(val) => setLine(l.key, { item_id: val, po_line_id: undefined })} /> },
    { title: 'ĐVT', mHide: true, width: 45, render: (_: any, l: any) => unitName(itemById(l.item_id)?.unit_id) },
    { title: 'Tồn hiện tại', mOrder: 5, mHalf: true, width: 95, align: 'right', render: (_: any, l: any) => {
      if (!l.item_id) return ''
      const b = balance[l.item_id] ?? 0, after = b + (delta.get(l.item_id) ?? 0)
      return <>{fmtQty(b)}{after !== b && <Typography.Text type={after < -0.0001 ? 'danger' : 'secondary'} style={{ display: 'block', fontSize: 12 }}>sau phiếu {fmtQty(after)}</Typography.Text>}</>
    } },
    { title: 'Số lượng', mTitle: (l: any) => `Số lượng${l.item_id ? ` (${unitName(itemById(l.item_id)?.unit_id)})` : ''}`, mOrder: 4, mHalf: true, width: 130, render: (_: any, l: any) => <NumInput value={l.qty} min={0} disabled={dis} onChange={(val) => setLine(l.key, { qty: val })} style={{ width: 120 }} /> },
    type === 'TT' && { mOrder: 7, title: 'Dòng PO (trừ % cấp, không bắt buộc)', width: 300, render: (_: any, l: any) => (
      <Select showSearch allowClear filterOption={optFilter} value={l.po_line_id} disabled={dis || !l.item_id} style={{ width: 300 }} placeholder="Chọn dòng PO"
        options={poLines.filter((p) => p.item_id === l.item_id && Number(p.supplied) > 0).map((p) => ({ value: p.id, label: plLabel(p) }))}
        onChange={(pid) => setLine(l.key, { po_line_id: pid })} />) },
    type === 'TL' && { title: 'Tổ đội còn giữ', mOrder: 6, mHalf: true, align: 'right', render: (_: any, l: any) => (crewId && l.item_id && l.work_item_id ? fmtQty(received(l)) : '') },
    ['XK', 'TL'].includes(type) && { title: 'Vị trí, hạng mục', mOrder: 3, width: 270, render: (_: any, l: any) => <WiPicker value={l.work_item_id} disabled={dis} style={{ width: 270 }} onChange={(w, x) => setLine(l.key, { work_item_id: w, zone_id: x?.zone_id })} /> },
    type === 'NK' && { title: 'Vị trí, hạng mục', mOrder: 3, width: 200, render: (_: any, l: any) => l.zone_id && `${tree.path(l.zone_id)} · ${wiById(l.work_item_id)?.name ?? ''}` },
    { title: 'Ghi chú', render: (_: any, l: any) => <Input placeholder={dis ? undefined : 'Số tấm, lô, màu vân'} value={l.note} disabled={dis} onChange={(e) => setLine(l.key, { note: e.target.value })} style={{ minWidth: 140 }} /> },
    { title: '', key: 'warn', mOrder: 90, render: (_: any, l: any) => { const w = warn(l); return w && <Tag color="gold">{w}</Tag> } },
    { title: '', key: 'del', render: (_: any, l: any) => !dis && <Button size="small" type="text" danger icon={<DeleteOutlined />} onClick={() => { em.setDirty(); setLines((ls) => ls.filter((x) => x.key !== l.key)) }} /> },
  ].filter(Boolean)

  if (!t) return <Alert type="error" message="Loại phiếu không hợp lệ" />
  return (
    <div className="panel">
      <PageHeader back tag={v && <StatusTag status={v.status} />} title={v?.no ? `${t.label} ${v.no}` : v ? `${t.label} (Nháp – chưa có số)` : t.label + ' mới'} sub={t.flow} extra={<>
        {v && !em.editing && v.type === 'XK' && v.status === 'posted' && canEditPerm && <Button icon={<RollbackOutlined />} onClick={() => nav(`/stock/new?type=TL&from=${v.id}`)} title="Lập phiếu trả lại kho, điền sẵn tổ đội, vật tư, hạng mục">Trả lại</Button>}
        {v && !em.editing && v.type !== 'DK' && canEditPerm && <CopyButton onClick={() => nav(`/stock/new?type=${v.type}&copy=${v.id}`)} />}
        {v && <VoucherActions rpcName="stock_action" record={v} module={type === 'DK' ? 'system' : 'stock'} editing={em.editing} onDone={load} printUrl={`/print/stock/${v.id}`} />}
      </>} />
      <VoucherFormKeys editing={editable} canEdit={canEdit} editHint={editHint} onEdit={startEdit} posted={v?.status === 'posted'}
        onSave={onSave} sum={editable && <><span className="sub">Tổng {filled().length} dòng</span><b>{fmtQty(total)}</b></>} busy={busy} onNew={canEditPerm && createNext}
        onDelete={canDelete && (() => delOne.ask([v]))} deleteHint={canDelete ? 'Xóa phiếu này' : 'Cần quyền Xóa (người lập luôn xóa được phiếu Nháp của mình)'} />
      {v?.no_history?.length > 0 && <Typography.Text type="secondary" style={{ display: 'block', marginBottom: 8, fontSize: 12 }}>Số cũ (trước khi đánh lại số): {v.no_history.join(', ')}</Typography.Text>}
      {type === 'XH' && editable && <Alert type="info" showIcon style={{ marginBottom: 12 }} message="Chỉ hủy hàng đang ở kho dự án. Hàng lỗi ở khu thi công: lập phiếu Trả lại kho dự án trước, rồi mới xuất hủy." />}
      <div className={'voucher-form' + (more || !isNew ? ' show-more' : '')} onKeyDownCapture={enterToNext((box) => { if (!dis) { addLine(); focusLastRow(box) } })}>
      <Form className="card" form={form} layout="vertical" disabled={dis} onValuesChange={em.setDirty}>
        <Row gutter={20}>
          <Col xs={12} md={6} xl={4}><Form.Item name="date" label="Ngày" rules={[{ required: true }]}><DatePicker format="DD/MM/YYYY" style={{ width: '100%' }} disabledDate={outsideYear(v ? dayjs(v.date).year() : year)} /></Form.Item></Col>
          {type === 'NK' && <Col xs={24} md={8} xl={7}><Form.Item name="po_id" label="PO (không bắt buộc)">
            <Select showSearch allowClear filterOption={optFilter} placeholder="Không theo PO" options={pos.map((p) => ({ value: p.id, label: `${p.no} – ${p.basis}` }))}
              onChange={(val) => { if (val && !lines.some((l) => l.item_id)) fillFromPo(val); else setLines((ls) => ls.map((l) => ({ ...l, po_line_id: undefined }))) }} />
          </Form.Item></Col>}
          {type === 'NK' && <Col xs={12} md={6} xl={5}><Form.Item name="central_no" label="Số phiếu xuất Tổng kho"><Input /></Form.Item></Col>}
          {['XK', 'TL'].includes(type) && <Col xs={12} md={6}><Form.Item name="crew_id" label="Tổ đội" rules={[{ required: true, message: 'Chọn tổ đội' }]}>
            <CatalogSelect kind="crews" id="crew_id" disabled={dis} /></Form.Item></Col>}
          {type === 'TT' && <Col xs={24} md={8}><Form.Item name="reason" label="Lý do trả" rules={[{ required: true, message: 'Ghi lý do' }]}><Input /></Form.Item></Col>}
          {type === 'XH' && <Col xs={24} md={6}><Form.Item name="cancel_reason_id" label="Lý do hủy" rules={[{ required: true, message: 'Chọn lý do' }]}>
            <CatalogSelect kind="reasons" id="cancel_reason_id" disabled={dis} /></Form.Item></Col>}
          {!more && isNew && <Col xs={24} className="m-only"><Button type="link" style={{ paddingInline: 0, marginBottom: 8 }} onClick={() => setMore(true)}>Thêm người giao, nhận, diễn giải, ảnh</Button></Col>}
          <Col xs={12} md={6} xl={type === 'XK' || type === 'TL' ? 7 : 4} className="more-field"><Form.Item name="deliverer" label="Người giao"><Input /></Form.Item></Col>
          <Col xs={12} md={6} xl={type === 'XK' || type === 'TL' ? 7 : 4} className="more-field"><Form.Item name="receiver" label="Người nhận"><Input /></Form.Item></Col>
          <Col xs={24} md={12} className="more-field"><Form.Item name="description" label="Diễn giải"><Input /></Form.Item></Col>
          <Col xs={24} md={12} className="more-field"><Form.Item name="images" label={type === 'XH' ? 'Ảnh hàng hủy (đính sau cũng được)' : 'Ảnh đính kèm (biên bản, ảnh hàng)'}><ImageField folder={projectId!} disabled={dis} appendTo={v && v.status !== 'cancelled' ? { table: 'stock_vouchers', id: v.id } : undefined} /></Form.Item></Col>
        </Row>
      </Form>
      <section className="card lines-card">
      <div className="card-head"><h2>Vật tư</h2>
        <Space wrap>{!dis && type === 'NK' && poId && <Button onClick={() => fillFromPo(poId)}>Điền các dòng còn thiếu</Button>}
        {!dis && <Button className="d-only" icon={<PlusOutlined />} onClick={addLine}>Thêm dòng</Button>}</Space></div>
      <LinesTable rows={lines} cols={cols}
        note={negNow.length > 0 && <Alert type="warning" showIcon style={{ marginTop: 8 }} message="Ghi phiếu này sẽ làm tồn kho bị âm" description={negText(negNow).join(' · ')} />}
        mFoot={editable && <LinesFoot onAdd={addLine} />}
        summary={() => <Table.Summary.Row><Table.Summary.Cell index={0} colSpan={type === 'NK' ? 5 : 4}>Tổng số lượng</Table.Summary.Cell>
          <Table.Summary.Cell index={1} align="left">{fmtQty(total)}</Table.Summary.Cell><Table.Summary.Cell index={2} colSpan={cols.length - (type === 'NK' ? 6 : 5)} /></Table.Summary.Row>} />
      </section>
      </div>
      {!dis && <Typography.Text type="secondary" className="key-help" style={{ display: 'block', marginTop: 6, fontSize: 12 }}><span className="kbd">Enter</span> sang ô tiếp theo · ở ô cuối thì thêm dòng · <span className="kbd">F3</span> ghi · <span className="kbd">Esc</span> thoát</Typography.Text>}
      <AuditFooter r={v} />
    </div>
  )
}
