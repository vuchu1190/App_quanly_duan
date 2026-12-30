// Tạo nhanh danh mục ngay trong lúc nhập phiếu (v3.5): ô chọn nào cũng có "+ Thêm mới" và "Mở danh mục" ở cuối danh sách.
// Ghi xong thì mục mới được chọn luôn vào ô, phiếu đang nhập giữ nguyên. Quyền: như ở màn danh mục (cơ sở dữ liệu kiểm lại).
import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { App as AntApp, Alert, Button, Divider, Form, Input, Modal, Select, Space, TreeSelect } from 'antd'
import type { SelectProps } from 'antd'
import { ExportOutlined, PlusOutlined } from '@ant-design/icons'
import { useApp, useLookups } from './context'
import { NumInput, RecentMark, ZoneSelect } from './components'
import { enterToNext, useConfirmLeave, useSingleFlight } from './hotkeys'
import { SMALL_CATALOGS } from './lib/constants'
import { expenseTree } from './lib/cash'
import { norm } from './lib/importer'
import { useRecent } from './lib/recent'
import { sb, q } from './lib/supabase'

/** Mã gợi ý từ tên: "Tổ anh Hùng" → TAH; đã có thì TAH2. whole: lấy cả chữ (đơn vị tính "cuộn" → cuon) */
export function suggestCode(name: string, used: string[], prefix = '', whole = false) {
  const words = norm(name).split(/[^a-z0-9]+/).filter(Boolean)
  const base = whole ? words.join('') : prefix + (words.length > 1 ? words.map((w) => (/^\d+$/.test(w) ? w : w[0])).join('') : words[0] ?? '').toUpperCase()
  if (!words.length) return ''
  const has = new Set(used.map((x) => norm(x)))
  let code = base
  for (let i = 2; has.has(norm(code)); i++) code = base + i
  return code
}

/** Cuối danh sách của ô chọn: + Thêm mới · Mở danh mục (thẻ mới; quay lại thì danh sách tự nạp lại) */
export function PopupFoot({ menu, can, onAdd, label = 'Thêm mới', path }: { menu: ReactNode; can: boolean; onAdd: () => void; label?: string; path?: string }) {
  const { reload } = useLookups()
  return (
    <>
      {menu}
      {can && <><Divider style={{ margin: '4px 0' }} />
        <Space size={0} style={{ width: '100%', justifyContent: 'space-between' }}>
          <Button type="link" icon={<PlusOutlined />} onClick={onAdd}>{label}</Button>
          {path && <Button type="text" size="small" icon={<ExportOutlined />} onClick={() => { window.open(path, '_blank'); window.addEventListener('focus', () => reload(), { once: true }) }}>Mở danh mục</Button>}
        </Space></>}
    </>
  )
}

/** Khung hộp tạo nhanh: F3 ghi · Esc đóng (hỏi nếu đã gõ) · Enter sang ô tiếp, ở ô cuối thì ghi */
function QuickModal({ title, dirty, onSave, onClose, children }: { title: string; dirty: boolean; onSave: () => Promise<any>; onClose: () => void; children: ReactNode }) {
  const once = useSingleFlight()
  const leave = useConfirmLeave()
  const [busy, setBusy] = useState(false)
  const save = () => once(async () => { setBusy(true); try { await onSave() } finally { setBusy(false) } })
  const close = () => leave(dirty, onClose)
  const keys = useRef({ save, close })
  useEffect(() => { keys.current = { save, close } })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('.ant-modal-confirm')) return
      if (e.key === 'Escape') {
        if ((e.target as HTMLElement)?.getAttribute?.('aria-expanded') === 'true') return
        e.preventDefault(); e.stopPropagation(); keys.current.close()
      } else if (e.key === 'F3') { e.preventDefault(); e.stopPropagation(); keys.current.save() }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])
  return (
    <Modal open rootClassName="quick-add" keyboard={false} mask={{ closable: false }} title={title} onCancel={close} width={460} destroyOnHidden
      footer={<Space><span style={{ fontSize: 12, color: '#5b665e' }}><span className="kbd">Esc</span> đóng</span><Button type="primary" loading={busy} onClick={save}>Ghi và chọn <span className="kbd">F3</span></Button></Space>}>
      <div onKeyDownCapture={enterToNext(save)}>{children}</div>
    </Modal>
  )
}

/** Tạo nhanh: đơn vị tính, tổ đội, lý do hủy, danh mục chi phí, kho (cùng định nghĩa cột với màn Danh mục khác) */
export function QuickCatalogModal({ kind, name = '', onClose }: { kind: string; name?: string; onClose: (saved?: any) => void }) {
  const def = SMALL_CATALOGS.find((c) => c.key === kind)!
  const lk: any = useLookups()
  const { message } = AntApp.useApp()
  const [form] = Form.useForm()
  const [dirty, setDirty] = useState(!!name)
  const codeEdited = useRef(false)
  const all: any[] = lk[def.data]
  const parents = all.filter((r) => !r.parent_id)
  const code = (n: string, parent?: string) => suggestCode(n, all.map((r) => r.code), parent ? (parents.find((p) => p.id === parent)?.code ?? '') + '-' : '', def.key === 'units')
  const onSave = async () => {
    let v: any
    try { v = await form.validateFields() } catch { return }
    try {
      const saved = await q(sb.from(def.table).insert({ ...def.defaults, ...v }).select().single())
      lk.put(def.data, saved); message.success(`Đã thêm ${saved.name}`); onClose(saved)
    } catch (e: any) { message.error(e.message) }
  }
  return (
    <QuickModal title={`Thêm nhanh: ${def.label}`} dirty={dirty} onSave={onSave} onClose={() => onClose()}>
      <Form form={form} layout="vertical" disabled={false} initialValues={{ name, code: code(name) }} onValuesChange={(ch, v) => {
        setDirty(true)
        if ('code' in ch) codeEdited.current = !!ch.code
        else if (!codeEdited.current) form.setFieldValue('code', code(v.name ?? '', v.parent_id))
      }}>
        {def.fields.some((f) => f.type === 'parent') && <Form.Item name="parent_id" label="Nhóm" rules={[{ required: true, message: 'Chọn nhóm' }]}>
          <Select showSearch optionFilterProp="label" options={parents.map((p) => ({ value: p.id, label: p.name }))} /></Form.Item>}
        <Form.Item name="name" label="Tên" rules={[{ required: true, whitespace: true, message: 'Nhập tên' },
          { validator: (_, v) => { const d = v && all.find((r) => norm(r.name) === norm(v)); return d ? Promise.reject(new Error(`Đã có "${d.name}" (mã ${d.code}), chọn trong danh sách`)) : Promise.resolve() } }]}><Input autoFocus /></Form.Item>
        <Form.Item name="code" label="Mã" extra="App gợi ý theo tên, sửa được" rules={[{ required: true, whitespace: true, message: 'Nhập mã' }]}><Input /></Form.Item>
        {def.fields.filter((f) => !['code', 'name', 'parent_id'].includes(f.key)).map((f) => <Form.Item key={f.key} name={f.key} label={f.title}><Input /></Form.Item>)}
      </Form>
    </QuickModal>
  )
}

/** Tạo nhanh hạng mục cho dự án đang chọn; vị trí chưa có thì tạo luôn vị trí con */
export function QuickWiModal({ name = '', onClose }: { name?: string; onClose: (saved?: any) => void }) {
  const { tree, put } = useLookups()
  const { projectId, project } = useApp()
  const { message } = AntApp.useApp()
  const [form] = Form.useForm()
  const [dirty, setDirty] = useState(!!name)
  const edited = useRef({ code: false, zcode: false })
  const at = Form.useWatch('at', form), zname = Form.useWatch('zname', form)
  const sibZones = (parent?: string) => tree.children(parent ?? null)
  const onSave = async () => {
    let v: any
    try { v = await form.validateFields() } catch { return }
    try {
      let zone = v.at
      if (v.zname?.trim()) {
        const sib = sibZones(v.at)
        const z = await q(sb.from('zones').insert({ project_id: projectId, parent_id: v.at ?? null, code: v.zcode, name: v.zname.trim(), sort: sib.length + 1 }).select().single())
        zone = z.id
        // Vị trí đã tạo xong: hạng mục lỗi thì lần bấm sau không tạo vị trí lần nữa
        put('zones', z); form.setFieldsValue({ at: zone, zname: undefined, zcode: undefined })
      }
      const saved = await q(sb.from('work_items').insert({ zone_id: zone, code: v.code, name: v.name.trim(), unit: v.unit, design_qty: v.design_qty ?? 0, sort: tree.wiOf(zone).length + 1 }).select().single())
      put('workItems', saved); message.success(`Đã thêm ${saved.name}`); onClose(saved)
    } catch (e: any) { message.error(e.message) }
  }
  return (
    <QuickModal title={`Thêm nhanh hạng mục – ${project?.code ?? ''}`} dirty={dirty} onSave={onSave} onClose={() => onClose()}>
      <Form form={form} layout="vertical" disabled={false} initialValues={{ name, unit: 'm²', code: suggestCode(name, []) }} onValuesChange={(ch, v) => {
        setDirty(true)
        if ('code' in ch) edited.current.code = !!ch.code
        else if (!edited.current.code) form.setFieldValue('code', suggestCode(v.name ?? '', v.at && !v.zname ? tree.wiOf(v.at).map((w) => w.code) : []))
        if ('zcode' in ch) edited.current.zcode = !!ch.zcode
        else if (!edited.current.zcode) form.setFieldValue('zcode', suggestCode(v.zname ?? '', sibZones(v.at).map((z) => z.code)))
      }}>
        <Form.Item name="at" label="Vị trí" rules={[{ validator: (_, v) => (v || form.getFieldValue('zname')?.trim() ? Promise.resolve() : Promise.reject(new Error('Chọn vị trí, hoặc gõ tên vị trí mới ở dưới'))) }]}>
          <ZoneSelect style={{ width: '100%' }} placeholder="Tháp › Tầng › Căn…" /></Form.Item>
        <Space.Compact block>
          <Form.Item name="zname" label={at ? 'Vị trí con mới' : 'Vị trí cấp 1 mới'} style={{ flex: 1 }}><Input placeholder="Để trống nếu đã có vị trí" /></Form.Item>
          <Form.Item name="zcode" label="Mã vị trí" style={{ width: 120 }} rules={[{ required: !!zname?.trim(), message: 'Nhập mã' }]}><Input disabled={!zname?.trim()} /></Form.Item>
        </Space.Compact>
        <Space.Compact block>
          <Form.Item name="name" label="Tên hạng mục" style={{ flex: 1 }} rules={[{ required: true, whitespace: true, message: 'Nhập tên' }]}><Input autoFocus placeholder="Sàn WC" /></Form.Item>
          <Form.Item name="code" label="Mã" style={{ width: 120 }} rules={[{ required: true, whitespace: true, message: 'Nhập mã' }]}><Input /></Form.Item>
        </Space.Compact>
        <Space.Compact block>
          <Form.Item name="unit" label="Đơn vị" style={{ width: 120 }} rules={[{ required: true, message: 'Nhập đơn vị' }]}><Input /></Form.Item>
          <Form.Item name="design_qty" label="KL thiết kế" style={{ flex: 1 }}><NumInput min={0} placeholder="Chưa có thì để trống" style={{ width: '100%' }} /></Form.Item>
        </Space.Compact>
        {!tree.roots.length && <Alert type="info" showIcon message="Dự án chưa có vị trí nào: gõ tên vị trí cấp 1 mới." />}
      </Form>
    </QuickModal>
  )
}

const useCanAdd = (kind: string) => {
  const { isAdmin, perm } = useApp()
  return isAdmin || (!SMALL_CATALOGS.find((c) => c.key === kind)?.adminOnly && perm('catalog', 'edit'))
}

/** Ô chọn danh mục nhỏ (tổ đội, lý do hủy, đơn vị tính, kho) có "+ Thêm mới". filter: chỉ hiện một phần (ví dụ Kho tổng) */
export function CatalogSelect({ kind, value, onChange, filter, ...rest }: { kind: 'crews' | 'reasons' | 'units' | 'wh'; value?: string; onChange?: (v: string) => void; filter?: (r: any) => boolean } & Omit<SelectProps, 'options' | 'value' | 'onChange'>) {
  const def = SMALL_CATALOGS.find((c) => c.key === kind)!
  const lk: any = useLookups()
  const can = useCanAdd(kind)
  const recent = useRecent('crew')
  const text = useRef('')
  const [add, setAdd] = useState<string | null>(null)
  const [pop, setPop] = useState(false)          // đóng danh sách khi mở hộp tạo nhanh
  const opts = (lk[def.data] as any[]).filter((r) => (r.active || r.id === value) && (!filter || filter(r))).map((r) => ({ value: r.id, label: r.name, search: norm(`${r.code} ${r.name}`) }))
  return (
    <>
      <Select {...rest} open={pop} onOpenChange={setPop} showSearch value={value} onChange={(v) => onChange?.(v as string)} options={kind === 'crews' ? recent.first(opts) : opts}
        onSearch={(s) => { text.current = s }} filterOption={(s, o: any) => o.search.includes(norm(s))}
        optionRender={(o) => <>{kind === 'crews' && recent.isRecent(o.value) && <RecentMark />}{o.label}</>}
        popupRender={(menu) => <PopupFoot menu={menu} can={can} onAdd={() => { setPop(false); setAdd(text.current) }} path={'/catalog/small?tab=' + kind} />} />
      {add !== null && <QuickCatalogModal kind={kind} name={add} onClose={(x) => { setAdd(null); if (x) onChange?.(x.id) }} />}
    </>
  )
}

/** Ô chọn danh mục chi phí (nhóm → mục) có "+ Thêm mới" */
export function ExpenseSelect({ value, onChange, disabled }: { value?: string; onChange?: (v: string) => void; disabled?: boolean }) {
  const { expenseCats } = useLookups()
  const can = useCanAdd('exp')
  const text = useRef('')
  const [add, setAdd] = useState<string | null>(null)
  const [pop, setPop] = useState(false)          // đóng danh sách khi mở hộp tạo nhanh
  return (
    <>
      <TreeSelect id="expense_category_id" open={pop} onOpenChange={setPop} value={value} onChange={(v) => onChange?.(v)} disabled={disabled} treeData={expenseTree(expenseCats)} treeDefaultExpandAll showSearch treeNodeFilterProp="title" style={{ width: '100%' }}
        onSearch={(s) => { text.current = s }}
        popupRender={(menu) => <PopupFoot menu={menu} can={can} onAdd={() => { setPop(false); setAdd(text.current) }} path="/catalog/small?tab=exp" />} />
      {add !== null && <QuickCatalogModal kind="exp" name={add} onClose={(x) => { setAdd(null); if (x) onChange?.(x.id) }} />}
    </>
  )
}
