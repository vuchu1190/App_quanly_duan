import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Alert, App as AntApp, Button, Col, DatePicker, Form, Input, Modal, Radio, Row, Select, Space, Table, Typography } from 'antd'
import { DeleteOutlined, PlusOutlined, PrinterOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { useApp, useLookups, outsideYear, yearDefaultDate } from '../../context'
import { AuditFooter, CopyButton, ImageField, ItemSelect, LinesFoot, LinesTable, NumInput, PageHeader, StatusTag, WiNameSelect, WiPicker, ZoneSelect } from '../../components'
import { PO_STATUS, PO_TYPES } from '../../lib/constants'
import { fmtPct, fmtQty, parseNum, toISO } from '../../lib/format'
import { rpc, sb, q } from '../../lib/supabase'
import { poDeleteOptions } from './PoList'
import { sumSupply } from '../../lib/po'
import { useRecent } from '../../lib/recent'
import { CatalogSelect } from '../../quickadd'
import { clearDraft, draftKey, useDraft } from '../../lib/draft'
import { EscHint, HotkeyBar, enterToNext, focusLastRow, useEditMode, useSingleFlight } from '../../hotkeys'
import { useBulkDelete } from '../../importui'

let tmp = 0
const newLine = (prev?: any) => ({ key: 'n' + ++tmp, zone_id: undefined, work_item_id: undefined, item_id: prev?.item_id, qty: undefined, need_date: prev?.need_date, note: '' })

export default function PoForm() {
  const { id } = useParams()
  const [sp] = useSearchParams()
  const isNew = id === 'new'
  const { projectId, project, perm, year, session } = useApp()
  const dkey = draftKey(session?.user.id, projectId, 'po')      // PO mới đang nhập dở (v3.5)
  const recItem = useRecent('item'), recWi = useRecent('wi')
  const { warehouses, itemById, unitName } = useLookups()
  const { message, modal } = AntApp.useApp()
  const nav = useNavigate()
  const [form] = Form.useForm()
  const [po, setPo] = useState<any>(null)
  const [lines, setLines] = useState<any[]>([newLine()])
  const [prog, setProg] = useState<Record<string, any>>({})
  const [busy, setBusy] = useState(false)
  const [paste, setPaste] = useState(false)
  const [bulk, setBulk] = useState(false)

  const copied = useRef(false)
  const load = async () => {
    if (isNew) {
      if (restored.current) return
      // Chạy lại khi nạp xong / vừa thêm kho: ô đã có nội dung thì giữ
      const had = form.getFieldsValue()
      form.setFieldsValue({ date: had.date ?? yearDefaultDate(year), po_type: had.po_type ?? 'GOC', attachments: had.attachments ?? [], source_wh_id: had.source_wh_id ?? warehouses.find((w) => w.kind === 'central')?.id })
      const src = sp.get('copy')      // v3.5 Nhân bản: chép loại, căn cứ, ghi chú, các dòng; không chép ngày cần hàng và file
      if (src && warehouses.length && !copied.current) {
        copied.current = true
        const c = await q(sb.from('pos').select('po_type, basis, note, source_wh_id').eq('id', src).single())
        const cl = await q<any[]>(sb.from('po_lines').select('*').eq('po_id', src).order('sort'))
        if (restored.current) return
        form.setFieldsValue({ po_type: c.po_type, basis: c.basis, source_wh_id: c.source_wh_id ?? form.getFieldValue('source_wh_id'), note: c.note ?? undefined }); setLines(cl.map((l) => ({ ...newLine(), zone_id: l.zone_id, work_item_id: l.work_item_id, item_id: l.item_id, qty: Number(l.qty), note: l.note ?? '' })))
      }
      return
    }
    const p = await q(sb.from('pos').select('*').eq('id', id).single())
    const ls = await q(sb.from('po_line_progress').select('*').eq('po_id', id).order('sort'))
    setPo(p); form.setFieldsValue({ ...p, date: dayjs(p.date) })
    setLines(ls.map((l: any) => ({ ...l, key: l.id, need_date: l.need_date ? dayjs(l.need_date) : null })))
    setProg(Object.fromEntries(ls.map((l: any) => [l.id, l])))
    if (em.takeAutoEdit() && perm('po', 'edit') && p.status !== 'closed') em.startEdit()
  }
  useEffect(() => { if (isNew || !em.editing) load().catch((e) => message.error(e.message)) }, [id, warehouses.length])

  // v2.6: Xem → F2 Sửa → F3 Ghi rồi về Xem; Esc về danh sách PO (đang sửa có thay đổi thì hỏi)
  const em = useEditMode({ isNew, onExit: () => { if (isNew) clearDraft(dkey); nav('/po') } })
  const restored = useDraft({ keyName: dkey, isNew, dirty: em.dirty, form, lines, setLines, lineDates: ['need_date'], onRestore: () => em.setDirty() })
  const once = useSingleFlight()
  // Nạp lại trước khi sửa: thấy đúng nội dung mới nhất nếu người khác vừa sửa (v3.4)
  const startEdit = () => once(async () => { try { await load(); em.startEdit() } catch (e: any) { message.error(e.message) } })
  const canEditPerm = perm('po', 'edit') && po?.status !== 'closed'
  const editable = em.editing && (canEditPerm || isNew)
  const setLine = (key: string, patch: any) => { em.setDirty(); setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l))) }

  const save = async () => {
    const h = await form.validateFields()
    const valid = lines.filter((l) => l.item_id || l.qty)
    for (const [i, l] of valid.entries()) {
      if (!l.zone_id || !l.work_item_id || !l.item_id || !(l.qty >= 0)) throw new Error(`Dòng ${i + 1}: cần đủ vị trí – hạng mục, vật tư, khối lượng`)
    }
    const header = { ...h, date: toISO(h.date), project_id: po?.project_id ?? projectId }
    // Đang có: chỉ ghi khi PO chưa bị người khác sửa từ lúc mở (v3.4)
    const saved = isNew ? await q(sb.from('pos').insert(header).select().single()) : await q(sb.from('pos').update(header).eq('id', id).eq('updated_at', po.updated_at).select().maybeSingle())
    if (!saved) throw new Error('PO vừa được người khác sửa. Bấm Esc rồi mở lại PO để xem nội dung mới')
    const pid = saved.id
    const keep = valid.filter((l) => l.id).map((l) => l.id)
    const removed = Object.keys(prog).filter((x) => !keep.includes(x))
    if (removed.length) await q(sb.from('po_lines').delete().in('id', removed))
    for (const [i, l] of valid.entries()) {
      const row = { po_id: pid, zone_id: l.zone_id, work_item_id: l.work_item_id, item_id: l.item_id, qty: l.qty, need_date: toISO(l.need_date), note: l.note || null, sort: i }
      if (l.id) await q(sb.from('po_lines').update(row).eq('id', l.id))
      else await q(sb.from('po_lines').insert(row))
    }
    return pid
  }
  const onSave = async () => {
    setBusy(true)
    try { const pid = await save(); message.success('Đã ghi'); if (isNew) clearDraft(dkey); recItem.remember(lines.map((l) => l.item_id)); recWi.remember(lines.map((l) => l.work_item_id)); if (isNew) nav('/po/' + pid, { replace: true }); else { em.stopEdit(); await load() } }
    catch (e: any) { if (e?.errorFields) return; message.error(e.message) } finally { setBusy(false) }
  }
  const action = async (a: string, label: string) => {
    modal.confirm({ title: label + '?', okText: 'Đồng ý', cancelText: 'Thôi', onOk: async () => {
      try { if (a === 'send') await save(); await rpc('po_action', { p_id: po.id, p_action: a }); message.success('Xong'); await load() }
      catch (e: any) { message.error(e.message) }
    } })
  }

  const totalQty = lines.reduce((s, l) => s + (Number(l.qty) || 0), 0)
  const canEdit = editable
  const addLine = () => { em.setDirty(); setLines((ls) => [...ls, newLine(ls[ls.length - 1])]) }
  // F8 (v2.5): xóa PO chưa có phiếu kho, mọi trạng thái (DB kiểm)
  const rec = Object.values(prog).reduce((s: number, x: any) => s + Number(x?.received || 0), 0)
  const delOne = useBulkDelete('pos', po ? [{ ...po, rec }] : [], () => nav('/po'), poDeleteOptions(true))
  return (
    <div className="panel">
      <PageHeader title={isNew ? 'PO mới' : `PO ${po?.no ?? ''}`} sub={project?.name} extra={<>
        {po && <StatusTag status={po.status} map={PO_STATUS} />}
        {po?.status === 'draft' && perm('po', 'edit') && <Button type="primary" onClick={() => action('send', 'Gửi PO cho Tổng kho')}>Gửi Tổng kho</Button>}
        {['sent', 'supplying', 'done'].includes(po?.status) && perm('po', 'edit') && <Button onClick={() => action('close', 'Đóng PO (không cấp nữa)')}>Đóng PO</Button>}
        {po?.status === 'closed' && perm('po', 'edit') && <Button onClick={() => action('reopen', 'Mở lại PO')}>Mở lại</Button>}
        {['sent', 'supplying'].includes(po?.status) && perm('stock', 'edit') && <Button type="primary" onClick={() => nav(`/stock/new?type=NK&po=${po.id}`)}>Tạo phiếu nhập</Button>}
        {po && !em.editing && perm('po', 'edit') && <CopyButton onClick={() => nav('/po/new?copy=' + po.id)} />}
        {po && <Button icon={<PrinterOutlined />} onClick={() => window.open('/print/po/' + po.id, '_blank')}>In</Button>}
      </>} />
      <HotkeyBar actions={[
        { k: 'F1', disabled: true, hint: em.editing ? 'Đang sửa' : 'Đang xem PO này' },
        { k: 'F2', run: !em.editing && canEditPerm && startEdit, hint: canEditPerm ? 'Sửa PO này' : po?.status === 'closed' ? 'PO đã đóng: bấm Mở lại trước' : 'Cần quyền Sửa ở PO' },
        { k: 'F3', run: editable && (() => once(onSave)), primary: em.editing, loading: busy, label: 'Ghi', hint: 'Ghi PO rồi về chế độ Xem' },
        { k: 'F4', run: !em.editing && perm('po', 'edit') && (() => nav('/po/new')) },
        { k: 'F5', disabled: true, hint: 'Dùng ở danh sách PO' },
        { k: 'F8', run: !em.editing && po && !rec && perm('po', 'delete') && (() => delOne.ask([{ ...po, rec }])), danger: true, hint: 'Xóa PO chưa có phiếu kho. Đã có phiếu nhập thì Đóng PO' },
      ]} extra={<EscHint editing={em.editing} />} />
      {po && po.status !== 'draft' && po.status !== 'closed' && <Alert style={{ marginBottom: 12 }} type="info" showIcon message="PO đã gửi: được tăng / giảm khối lượng và thêm dòng; không xóa được dòng đã có phiếu nhập. Phát sinh lớn nên lập PO loại Phát sinh." />}
      <div className="voucher-form" onKeyDownCapture={enterToNext((box) => { if (canEdit) { addLine(); focusLastRow(box) } })}>
      <Form form={form} layout="vertical" disabled={!editable} onValuesChange={em.setDirty}>
        <Row gutter={12}>
          <Col xs={12} md={4}><Form.Item name="date" label="Ngày PO" rules={[{ required: true }]}><DatePicker format="DD/MM/YYYY" style={{ width: '100%' }} disabledDate={outsideYear(po ? dayjs(po.date).year() : year)} /></Form.Item></Col>
          <Col xs={12} md={4}><Form.Item name="po_type" label="Loại PO" rules={[{ required: true }]}><Select options={Object.entries(PO_TYPES).map(([value, label]) => ({ value, label }))} /></Form.Item></Col>
          <Col xs={24} md={6}><Form.Item name="source_wh_id" label="Kho cấp" rules={[{ required: true }]}><CatalogSelect kind="wh" filter={(w) => w.kind === 'central'} disabled={!editable} /></Form.Item></Col>
          <Col xs={24} md={10}><Form.Item name="basis" label="Căn cứ" rules={[{ required: true, message: 'Ví dụ: Bóc KL bản vẽ sảnh tầng 1 rev 02' }]}><Input placeholder="Bóc KL bản vẽ ... rev ..." /></Form.Item></Col>
          <Col xs={24} md={14}><Form.Item name="note" label="Ghi chú"><Input /></Form.Item></Col>
          <Col xs={24} md={10}><Form.Item name="attachments" label="File bóc khối lượng (Excel / PDF)"><ImageField folder={projectId!} max={5} disabled={!editable} /></Form.Item></Col>
        </Row>
      </Form>
      <Space wrap style={{ marginBottom: 8 }}>
        <Typography.Text strong>Dòng PO</Typography.Text>
        {canEdit && <Button size="small" icon={<PlusOutlined />} onClick={addLine}>Thêm dòng</Button>}
        {editable && <Button size="small" icon={<PlusOutlined />} onClick={() => setBulk(true)}>Thêm hàng loạt theo hạng mục</Button>}
        {editable && <Button size="small" onClick={() => setPaste(true)}>Dán từ Excel</Button>}
      </Space>
      <LinesTable rows={lines} mFoot={editable && <LinesFoot onAdd={addLine} onSave={() => once(onSave)} busy={busy} saveLabel="Ghi" />}
        summary={() => <Table.Summary.Row><Table.Summary.Cell index={0} colSpan={3}>Tổng</Table.Summary.Cell><Table.Summary.Cell index={3} align="right">{fmtQty(totalQty)}</Table.Summary.Cell></Table.Summary.Row>}
        cols={[
          { title: 'Vị trí – Hạng mục', mOrder: 2, width: 330, render: (_, l) => <WiPicker value={l.work_item_id} disabled={!editable} style={{ width: 330 }}
            onChange={(v, w) => setLine(l.key, { work_item_id: v, zone_id: w?.zone_id })} /> },
          { title: 'Vật tư', mOrder: 1, width: 260, render: (_, l) => <ItemSelect kinds={['VT']} value={l.item_id} disabled={(!editable) || prog[l.id]?.received > 0} onChange={(v) => setLine(l.key, { item_id: v })} style={{ width: 260 }} /> },
          { title: 'ĐVT', mHide: true, render: (_, l) => unitName(itemById(l.item_id)?.unit_id) },
          { title: 'KL yêu cầu', mTitle: (l: any) => `KL yêu cầu${l.item_id ? ` (${unitName(itemById(l.item_id)?.unit_id)})` : ''}`, mOrder: 3, mHalf: true, width: 120, render: (_, l) => <NumInput value={l.qty} min={0} disabled={!editable} onChange={(v) => setLine(l.key, { qty: v })} style={{ width: 110 }} /> },
          { title: 'Ngày cần hàng', mOrder: 4, mHalf: true, width: 140, render: (_, l) => <DatePicker value={l.need_date} format="DD/MM/YYYY" disabled={!editable} onChange={(v) => setLine(l.key, { need_date: v })} /> },
          { title: 'Ghi chú', render: (_, l) => <Input value={l.note} disabled={!editable} onChange={(e) => setLine(l.key, { note: e.target.value })} style={{ minWidth: 120 }} /> },
          !isNew && { title: 'Đã cấp', mOrder: 6, mHalf: true, align: 'right', render: (_, l) => fmtQty(prog[l.id]?.supplied) },
          !isNew && { title: '%', mOrder: 7, mHalf: true, align: 'right', render: (_, l) => { const p = prog[l.id] ? sumSupply([prog[l.id]]).pct : null; return <span style={{ color: (p ?? 0) > 100 ? '#d46b08' : undefined }}>{fmtPct(p)}</span> } },
          { title: '', key: 'del', render: (_, l) => editable && <Button size="small" type="text" danger icon={<DeleteOutlined />} disabled={prog[l.id]?.received > 0} title={prog[l.id]?.received > 0 ? 'Dòng đã có phiếu nhập' : 'Xóa dòng'} onClick={() => { em.setDirty(); setLines((ls) => ls.filter((x) => x.key !== l.key)) }} /> },
        ].filter(Boolean) as any} />
      </div>
      <AuditFooter r={po} />
      {bulk && <BulkLines onClose={(rows) => { setBulk(false); if (rows?.length) { em.setDirty(); setLines((ls) => [...ls.filter((l) => l.item_id || l.qty || l.work_item_id), ...rows]) } }} />}
      {paste && <PasteLines onClose={(rows) => { setPaste(false); if (rows?.length) { em.setDirty(); setLines((ls) => [...ls.filter((l) => l.item_id || l.qty), ...rows]) } }} />}
    </div>
  )
}

// Dán bảng bóc khối lượng: Mã vị trí (đầy đủ T1.T05.CH01) | Mã hạng mục | Mã vật tư | Khối lượng | Ngày cần (dd/mm/yyyy)
function PasteLines({ onClose }: { onClose: (rows?: any[]) => void }) {
  const { workItems, items, tree } = useLookups()
  const [text, setText] = useState('')
  const parsed = text.split(/\r?\n/).map((l) => l.split('\t').map((s) => s.trim())).filter((r) => r[0]).map(([zc, wc, ic, kl, d], i) => {
    const z = tree.find(zc), w = z && workItems.find((x) => x.zone_id === z.id && x.code === wc), it = items.find((x) => x.code === ic && x.kind === 'VT')
    const err = [!z && `chưa có vị trí "${zc}" (ghi mã đầy đủ, ví dụ T1.T05.CH01)`, z && !w && `chưa có hạng mục "${wc}"`, !it && `chưa có vật tư "${ic}"`].filter(Boolean).join(', ')
    const qty = parseNum(kl)
    const nd = d ? dayjs(d, ['DD/MM/YYYY', 'D/M/YYYY', 'YYYY-MM-DD']) : null
    return { i: i + 1, err, row: { key: 'n' + ++tmp, zone_id: z?.id, work_item_id: w?.id, item_id: it?.id, qty: qty ?? undefined, need_date: nd?.isValid() ? nd : null, note: '' } }
  })
  const bad = parsed.filter((p) => p.err)
  return (
    <Modal open width={760} title="Dán bảng bóc khối lượng" onCancel={() => onClose()} okText={`Thêm ${parsed.length - bad.length} dòng hợp lệ`}
      onOk={() => onClose(parsed.filter((p) => !p.err).map((p) => p.row))} okButtonProps={{ disabled: parsed.length === bad.length }}>
      <p>Copy các cột: <b>Mã vị trí · Mã hạng mục · Mã vật tư · Khối lượng · Ngày cần (dd/mm/yyyy)</b> và dán vào đây. Mã vị trí ghi đầy đủ theo cây, ví dụ <code>T1.T05.CH01.WC1</code>.</p>
      <Input.TextArea rows={10} value={text} onChange={(e) => setText(e.target.value)} />
      {bad.length > 0 && <Alert type="error" style={{ marginTop: 8 }} message={<>Dòng có mã chưa tồn tại (tạo mã ở Danh mục rồi dán lại):<ul style={{ margin: 0 }}>{bad.map((b) => <li key={b.i}>Dòng {b.i}: {b.err}</li>)}</ul></>} />}
    </Modal>
  )
}

// Thêm hàng loạt: một hạng mục (theo tên) ở nhiều vị trí, ví dụ "Sàn WC" của Tầng 05–07 Tháp 1.
// KL yêu cầu = KL thiết kế × hệ số hao hụt (làm tròn 2 số lẻ), hoặc để trống nhập tay sau.
function BulkLines({ onClose }: { onClose: (rows?: any[]) => void }) {
  const { workItems, tree, itemById, unitName } = useLookups()
  const [zonesSel, setZonesSel] = useState<string[]>([])
  const [name, setName] = useState<string>()
  const [item, setItem] = useState<string>()
  const [mode, setMode] = useState<'design' | 'manual'>('design')
  const [factor, setFactor] = useState<number | null>(1)
  const [need, setNeed] = useState<any>(null)
  const matched = useMemo(() => {
    if (!name) return []
    const allow = zonesSel.length ? new Set(zonesSel.flatMap((z) => [...tree.subtree(z)])) : null
    return workItems.filter((w) => w.active && w.name === name && (!allow || allow.has(w.zone_id)))
      .sort((a, b) => tree.path(a.zone_id).localeCompare(tree.path(b.zone_id), 'vi', { numeric: true }))
  }, [name, zonesSel, workItems, tree])
  const qtyOf = (w: any) => mode === 'design' && Number(w.design_qty) > 0 ? Math.round(Number(w.design_qty) * (factor || 1) * 100) / 100 : undefined
  const noDesign = mode === 'design' ? matched.filter((w) => !(Number(w.design_qty) > 0)).length : 0
  const ok = () => onClose(matched.map((w) => ({ key: 'n' + ++tmp, zone_id: w.zone_id, work_item_id: w.id, item_id: item, qty: qtyOf(w), need_date: need, note: '' })))
  return (
    <Modal open width={720} title="Thêm hàng loạt theo hạng mục" onCancel={() => onClose()} okText={`Tạo ${matched.length} dòng`} onOk={ok} okButtonProps={{ disabled: !matched.length || !item }}>
      <Typography.Paragraph type="secondary">Ví dụ: chọn Tầng 05, 06, 07 của Tháp 1 + hạng mục "Sàn WC" + vật tư → mỗi Sàn WC trong các tầng đó thành một dòng PO.</Typography.Paragraph>
      <Row gutter={[12, 8]}>
        <Col xs={24} md={12}><div>Trong các vị trí (bỏ trống = cả dự án)</div><ZoneSelect multiple value={zonesSel} onChange={(v: string[]) => setZonesSel(v || [])} style={{ width: '100%' }} /></Col>
        <Col xs={24} md={12}><div>Hạng mục *</div><WiNameSelect value={name} onChange={setName} style={{ width: '100%' }} /></Col>
        <Col xs={24} md={12}><div>Vật tư *</div><ItemSelect kinds={['VT']} value={item} onChange={(v) => setItem(v)} style={{ width: '100%' }} /></Col>
        <Col xs={24} md={12}><div>Ngày cần hàng</div><DatePicker value={need} onChange={setNeed} format="DD/MM/YYYY" style={{ width: '100%' }} /></Col>
        <Col xs={24}><Radio.Group value={mode} onChange={(e) => setMode(e.target.value)}>
          <Radio value="design">KL yêu cầu = KL thiết kế × hệ số</Radio><Radio value="manual">Để trống, nhập tay sau</Radio></Radio.Group>
          {mode === 'design' && <NumInput value={factor} onChange={(v) => setFactor(v)} min={1} max={2} step={0.01} style={{ width: 110 }} prefix="×" />}</Col>
      </Row>
      {name && <Alert style={{ marginTop: 12 }} type={matched.length ? 'success' : 'warning'} showIcon message={matched.length
        ? <>Tìm thấy <b>{matched.length}</b> vị trí có "{name}"{item ? <> · vật tư {itemById(item)?.code} ({unitName(itemById(item)?.unit_id)})</> : ''}.{noDesign > 0 && <> {noDesign} vị trí chưa có KL thiết kế → để trống KL.</>}</>
        : 'Không có hạng mục này trong các vị trí đã chọn'} />}
      {matched.length > 0 && <div style={{ maxHeight: 220, overflow: 'auto', marginTop: 8, fontSize: 13 }}>
        {matched.map((w) => <div key={w.id}>{tree.path(w.zone_id)} — {fmtQty(qtyOf(w)) || '…'} </div>)}</div>}
    </Modal>
  )
}
