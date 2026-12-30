import { useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { App as AntApp, Button, Form, Grid, Image, Input, InputNumber, Modal, Popover, Select, Space, Table, Tag, TreeSelect, Typography, Upload } from 'antd'
import type { InputNumberProps, TableColumnType, TableProps } from 'antd'
import { Link } from 'react-router-dom'
import { ArrowLeftOutlined, ClockCircleOutlined, CopyOutlined, SearchOutlined, PlusOutlined, FileExcelOutlined, PrinterOutlined, UploadOutlined } from '@ant-design/icons'
import { useApp, useLookups } from './context'
import { sb, q, rpc, viError } from './lib/supabase'
import type { Load } from './lib/load'
import { STATUS, ITEM_KINDS, ITEM_CATS } from './lib/constants'
import { fmtDateTime, fmtMoney, fmtPct, fmtQty, parseNum } from './lib/format'
import { stockPostWarnings } from './lib/stock'
import { exportExcel } from './lib/excel'
import type { XCol } from './lib/excel'
import { signedUrls, uploadFile } from './lib/files'
import { norm, optFilter } from './lib/text'
import { cmp, levelName } from './lib/tree'
import { pressEsc, useConfirmLeave, useSingleFlight } from './hotkeys'
import { useRecent } from './lib/recent'
import { CatalogSelect, PopupFoot, QuickWiModal } from './quickadd'

export function StatusTag({ status, map = STATUS }: { status: string; map?: Record<string, { text: string; color: string }> }) {
  const s = map[status] || { text: status, color: 'default' }
  return <Tag color={s.color} style={status === 'cancelled' ? { textDecoration: 'line-through' } : undefined}>{s.text}</Tag>
}

/**
 * Ô nhập số kiểu Việt Nam (v3.4) – MỌI ô khối lượng, số lượng, số tiền dùng ô này, không dùng thẳng InputNumber.
 *  Khối lượng: gõ 12,5 hoặc 12.5 → 12,5 · gõ 1.200 → 1.200 (một nghìn hai trăm). Tối đa 2 số lẻ. Rời ô mới định dạng lại.
 *  money: tiền đồng, dấu chấm luôn là nghìn, tự chèn dấu chấm khi đang gõ, làm tròn đồng.
 */
export function NumInput({ money, ...rest }: InputNumberProps<number> & { money?: boolean }) {
  const fmt = money ? fmtMoney : fmtQty
  return <InputNumber<number> inputMode="decimal" {...rest} precision={money ? 0 : 2}
    formatter={(v, info) => {
      if (!info?.userTyping) return fmt(v)
      const s = info.input
      return money && /^-?[\d.]+$/.test(s) ? s.replace(/\./g, '').replace(/\B(?=(\d{3})+$)/g, '.') : s
    }}
    parser={(s) => (parseNum(money ? (s ?? '').replace(/\./g, '') : s) ?? '') as any} />
}

/**
 * Bảng dòng chi tiết của phiếu (v3.4). Máy tính: bảng như cũ. Điện thoại: mỗi dòng là một thẻ, không phải kéo ngang.
 * Cột khai thêm cho điện thoại: mOrder (thứ tự trên thẻ), mHalf (nửa hàng), mTitle (nhãn riêng), mHide (ẩn). note: cảnh báo hiện dưới bảng, trên điện thoại nằm ngay trên nút Ghi. Cột '#' và cột nút xóa (key 'del') lên đầu thẻ.
 */
export type LineCol = { title: ReactNode; key?: string; dataIndex?: string; render?: (v: any, r: any, i: number) => ReactNode; mOrder?: number; mHalf?: boolean; mHide?: boolean; mTitle?: ReactNode | ((r: any) => ReactNode); [k: string]: any }
export function LinesTable({ rows, cols, summary, note, mFoot }: { rows: any[]; cols: LineCol[]; summary?: () => ReactNode; note?: ReactNode; mFoot?: ReactNode }) {
  const mobile = !Grid.useBreakpoint().lg
  if (!mobile) return <><Table className="lines-table" rowKey="key" size="small" dataSource={rows} pagination={false} scroll={{ x: true }} summary={summary as any}
    columns={cols.map(({ mOrder: _o, mHalf: _h, mHide: _x, mTitle: _t, ...c }) => ({ ...c, onCell: () => ({ style: { minWidth: c.width } }) })) as any} />{note}</>
  const cell = (c: LineCol, r: any, i: number) => (c.render ? c.render(c.dataIndex ? r[c.dataIndex] : undefined, r, i) : c.dataIndex ? r[c.dataIndex] : null)
  const body = cols.filter((c) => c.title !== '#' && c.key !== 'del' && !c.mHide).sort((a, b) => (a.mOrder ?? 50) - (b.mOrder ?? 50))
  const del = cols.find((c) => c.key === 'del')
  return (
    <div className="lines-table">
      {rows.map((r, i) => (
        <div className="line-card" key={r.key}>
          <div className="line-card-head"><b>Dòng {i + 1}</b>{del && cell(del, r, i)}</div>
          <div className="line-card-body">
            {body.map((c, j) => {
              const x = cell(c, r, i)
              if (x === null || x === undefined || x === '' || x === false) return null
              const label = typeof c.mTitle === 'function' ? c.mTitle(r) : c.mTitle ?? c.title
              return <div key={c.key ?? j} className={c.mHalf ? 'half' : undefined}>{label && <div className="line-card-label">{label}</div>}{x}</div>
            })}
          </div>
        </div>
      ))}
      {note}
      {mFoot}
    </div>
  )
}
/** Nút dưới các thẻ dòng trên điện thoại (nút Ghi nằm cố định ở đáy màn hình – VoucherFormKeys) */
export const LinesFoot = ({ onAdd }: { onAdd: () => void }) => <div className="line-foot"><Button icon={<PlusOutlined />} onClick={onAdd}>Thêm dòng</Button></div>

/** Đầu màn hình (v4.0): tên + trạng thái, một dòng mô tả ngắn, nút phụ bên phải. Giải thích dài để vào help (bấm mới hiện).
 *  back: form phiếu – điện thoại có mũi tên quay lại (như bấm Esc). */
export function PageHeader({ title, sub, extra, tag, help, back }: { title: ReactNode; sub?: ReactNode; extra?: ReactNode; tag?: ReactNode; help?: ReactNode; back?: boolean }) {
  return (
    <div className="page-head">
      <div>
        <div className="page-title">{back && <Button className="m-only no-print" type="text" icon={<ArrowLeftOutlined />} onClick={pressEsc} aria-label="Quay lại" />}<h1>{title}</h1>{tag}</div>
        {(sub || help) && <div className="page-sub">{sub}{help && <> <Popover trigger="click" placement="bottomLeft" content={<div style={{ maxWidth: 420 }}>{help}</div>}><Button type="link" size="small" style={{ paddingInline: 4 }}>Giải thích</Button></Popover></>}</div>}
      </div>
      {extra && <div className="page-extra no-print">{extra}</div>}
    </div>
  )
}

/** Dãy số liệu (v4.0): nhãn nhỏ, số to, ghi chú. to: bấm mở màn chi tiết. */
export function Stats({ items }: { items: ({ label: ReactNode; value: ReactNode; note?: ReactNode; to?: string; bad?: boolean } | false | null | undefined)[] }) {
  return <div className="card stats">{items.map((x, i) => {
    if (!x) return null
    const body = <><div className="label">{x.label}</div><div className={x.bad ? 'value bad' : 'value'}>{x.value}</div>{x.note && <div className="note">{x.note}</div>}</>
    return x.to ? <Link key={i} to={x.to}>{body}</Link> : <div key={i}>{body}</div>
  })}</div>
}

/** Thanh tỷ lệ % – một kiểu cho mọi bảng. Vượt 100% thì màu cam. */
export function PctBar({ v }: { v: number | null | undefined }) {
  if (v === null || v === undefined) return <>—</>
  return <div className={v > 100 ? 'pct over' : 'pct'}><i><u style={{ width: Math.min(100, v) + '%' }} /></i><span>{fmtPct(v)}</span></div>
}

/** Bộ lọc của danh sách (v4.0): ô tìm luôn có; F5 hiện / ẩn các ô lọc, ẩn thì ghi một dòng tóm tắt đang lọc gì. */
export function FilterBar({ open, search, note, children }: { open: boolean; search?: { value: string; onChange: (v: string) => void; placeholder: string }; note?: ReactNode; children?: ReactNode }) {
  return <div className="filters no-print">
    {search && <Input allowClear prefix={<SearchOutlined style={{ color: '#5a645d' }} />} placeholder={search.placeholder} value={search.value} onChange={(e) => search.onChange(e.target.value)} style={{ width: 250 }} />}
    {open ? children : <span className="filter-note">{note}</span>}
  </div>
}

export function ExcelButton({ name, cols, rows }: { name: string; cols: XCol[]; rows: any[] }) {
  const { message } = AntApp.useApp()
  const [busy, setBusy] = useState(false)
  const run = async () => { setBusy(true); try { await exportExcel(name, cols, rows) } catch (e: any) { message.error(viError(e.message)) } finally { setBusy(false) } }
  return <Button className="d-only" icon={<FileExcelOutlined />} loading={busy} onClick={run}>Xuất Excel</Button>
}

/** Đánh dấu mục vừa dùng trong danh sách chọn (v3.5) */
export const RecentMark = () => <ClockCircleOutlined title="Vừa dùng gần đây" style={{ color: '#5a645d', marginInlineEnd: 6, fontSize: 12 }} />
/** Nút Nhân bản phiếu đang xem → phiếu mới giống hệt, ngày hôm nay (v3.5) */
export const CopyButton = ({ onClick }: { onClick: () => void }) => <Button icon={<CopyOutlined />} onClick={onClick} title="Tạo phiếu mới giống phiếu này, ngày hôm nay">Nhân bản</Button>

// ---------- Ô chọn danh mục: gõ mã hoặc tên, dòng cuối "+ Thêm mới" ----------
export function ItemSelect({ value, onChange, kinds = ['VT'], disabled, style, onlyIds }: {
  value?: string; onChange?: (v: string, item?: any) => void; kinds?: string[]; disabled?: boolean; style?: any; onlyIds?: string[]
}) {
  const { items, unitName } = useLookups()
  const { perm } = useApp()
  const [add, setAdd] = useState<string | null>(null)     // tên đang gõ khi bấm Thêm mới
  const [pop, setPop] = useState(false)
  const text = useRef('')
  const recent = useRecent('item')
  const opts = useMemo(() => items
    .filter((i) => kinds.includes(i.kind) && (i.active || i.id === value) && (!onlyIds || onlyIds.includes(i.id)))
    .map((i) => ({ value: i.id, label: `${i.code} – ${i.name}`, search: norm(`${i.code} ${i.name}`), unit: unitName(i.unit_id) })), [items, kinds, value, onlyIds, unitName])
  return (
    <>
      <Select
        open={pop} onOpenChange={setPop} showSearch value={value} disabled={disabled} style={{ minWidth: 220, ...style }} placeholder="Gõ mã hoặc tên"
        options={recent.first(opts)} onSearch={(s) => { text.current = s }}
        filterOption={optFilter}
        optionRender={(o: any) => <span>{recent.isRecent(o.value) && <RecentMark />}{o.label} <Typography.Text type="secondary">({o.data.unit})</Typography.Text></span>}
        onChange={(v) => onChange?.(v, items.find((i) => i.id === v))}
        popupRender={(menu) => <PopupFoot menu={menu} can={perm('catalog', 'edit') && !onlyIds} onAdd={() => { setPop(false); setAdd(text.current) }} path="/catalog/items" />}
      />
      {add !== null && <ItemModal kinds={kinds} name={add} onClose={(it) => { setAdd(null); if (it) onChange?.(it.id, it) }} quick />}
    </>
  )
}

// Form vật tư / CCDC / tài sản (popup tạo nhanh dùng chung)
export function ItemModal({ record, kinds, onClose, quick, readOnly, canEdit, name: initName }: { record?: any; name?: string; kinds?: string[]; onClose: (saved?: any) => void; quick?: boolean; readOnly?: boolean; canEdit?: boolean }) {
  const { units, items, put } = useLookups()
  const { message } = AntApp.useApp()
  const [form] = Form.useForm()
  const [saving, setSaving] = useState(false)
  // v2.6: Xem → F2 Sửa → F3 Ghi rồi về Xem; Esc đóng (đang sửa có thay đổi thì hỏi)
  const [rec, setRec] = useState<any>(record)
  const [editing, setEditing] = useState(!readOnly)
  const [dirty, setDirty] = useState(false)
  const leave = useConfirmLeave()
  const kind = Form.useWatch('kind', form)
  const name = Form.useWatch('name', form) || ''
  const similar = useMemo(() => {
    const words = norm(name).split(' ').filter((w: string) => w.length > 1)
    if (!words.length) return []
    return items.filter((i) => i.id !== rec?.id && words.every((w: string) => norm(i.name).includes(w))).slice(0, 5)
  }, [name, items, rec])
  const once = useSingleFlight()
  const save = () => once(doSave)
  const doSave = async () => {
    let v: any
    try { v = await form.validateFields() } catch { return }
    if (v.kind !== 'VT') v.category = null
    setSaving(true)
    try {
      const saved = rec?.id
        ? await q(sb.from('items').update(v).eq('id', rec.id).select().single())
        : await q(sb.from('items').insert(v).select().single())
      put('items', saved); message.success('Đã ghi')
      if (quick) onClose(saved)
      else { setRec(saved); form.setFieldsValue(saved); setEditing(false); setDirty(false) }
    } catch (e: any) { message.error(e.message) } finally { setSaving(false) }
  }
  const close = () => editing ? leave(dirty, () => onClose()) : onClose()
  const edit = () => { if (canEdit !== false) { setEditing(true); setDirty(false) } }
  // Phím trong hộp: F2 sửa · F3 ghi · Esc đóng (hộp xác nhận đang mở thì để hộp đó xử lý)
  const keys = useRef({ save, close, edit, editing })
  useEffect(() => { keys.current = { save, close, edit, editing } })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('.ant-modal-confirm, .quick-add')) return
      const k = keys.current
      if (e.key === 'Escape') {
        if ((e.target as HTMLElement)?.getAttribute?.('aria-expanded') === 'true') return
        e.preventDefault(); e.stopPropagation(); k.close()
      } else if (e.key === 'F2') { e.preventDefault(); e.stopPropagation(); if (!k.editing) k.edit() }
      else if (e.key === 'F3') { e.preventDefault(); e.stopPropagation(); if (k.editing) k.save() }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])
  const m2 = units.find((u) => u.code === 'm2')?.id
  return (
    <Modal open keyboard={false} maskClosable={false} title={!editing ? 'Xem danh mục' : rec?.id ? 'Sửa danh mục' : quick ? 'Thêm nhanh' : 'Thêm danh mục'} onCancel={close} destroyOnHidden
      footer={<Space>
        <span style={{ fontSize: 12, color: '#5a645d' }}><span className="kbd">Esc</span> đóng</span>
        {!editing && canEdit !== false && rec?.id && <Button onClick={edit}>Sửa <span className="kbd">F2</span></Button>}
        {editing && <Button type="primary" loading={saving} onClick={save}>Ghi <span className="kbd">F3</span></Button>}
      </Space>}>
      <Form form={form} layout="vertical" disabled={!editing} onValuesChange={() => setDirty(true)} initialValues={rec || { name: initName || undefined, kind: kinds?.[0] || 'VT', unit_id: m2, category: 'CHINH', images: [] }}>
        <Form.Item name="kind" label="Loại" rules={[{ required: true }]}>
          <Select disabled={!!rec?.id || (kinds && kinds.length === 1)} options={Object.entries(ITEM_KINDS).filter(([k]) => !kinds || kinds.includes(k)).map(([value, label]) => ({ value, label }))} />
        </Form.Item>
        <Form.Item name="code" label="Mã" rules={[{ required: true, message: 'Nhập mã' }]} extra="Ví dụ DA-GRA-20 cho đá granite dày 20 mm"><Input /></Form.Item>
        <Form.Item name="name" label="Tên" rules={[{ required: true, message: 'Nhập tên' }]}
          extra={similar.length > 0 && <span style={{ color: '#7a4300' }}>Có mã gần giống: {similar.map((s) => s.code + ' ' + s.name).join('; ')}</span>}><Input /></Form.Item>
        <Space style={{ display: 'flex' }} align="start">
          <Form.Item name="unit_id" label="Đơn vị tính" rules={[{ required: true }]} style={{ minWidth: 140 }}>
            <CatalogSelect kind="units" disabled={!editing} />
          </Form.Item>
          {kind === 'VT' && <Form.Item name="category" label="Phân loại" rules={[{ required: true }]} style={{ minWidth: 140 }}>
            <Select options={Object.entries(ITEM_CATS).map(([value, label]) => ({ value, label }))} />
          </Form.Item>}
        </Space>
        {!quick && <Form.Item name="spec" label="Quy cách" extra="Dày, kích thước, màu, xuất xứ"><Input /></Form.Item>}
        <Form.Item name="images" label="Hình ảnh (tối đa 5, ảnh đầu là ảnh đại diện)"><ImageField folder="catalog" max={5} /></Form.Item>
        {!quick && <Form.Item name="note" label="Ghi chú"><Input.TextArea rows={2} /></Form.Item>}
      </Form>
      {rec?.id && <AuditFooter r={rec} />}
    </Modal>
  )
}

// ---------- Ảnh đính kèm: chọn nhiều ảnh, nén rồi tải lên ----------
// appendTo: phiếu đã gửi / ghi sổ vẫn được đính thêm ảnh (không xóa được ảnh cũ)
export function ImageField({ value = [], onChange, folder, max = 10, disabled, appendTo }: { value?: string[]; onChange?: (v: string[]) => void; folder: string; max?: number; disabled?: boolean; appendTo?: { table: string; id: string } }) {
  const [urls, setUrls] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const { message } = AntApp.useApp()
  useEffect(() => { let live = true; if (value.length) signedUrls(value).then((x) => live && setUrls(x)); return () => { live = false } }, [value])
  return (
    <div>
      <Image.PreviewGroup>
        <Space wrap>
          {value.map((p) => (
            <div key={p} style={{ position: 'relative' }}>
              {/\.(jpg|jpeg|png|webp)$/i.test(p)
                ? <Image src={urls[p]} width={72} height={72} style={{ objectFit: 'cover', borderRadius: 4 }} />
                : <a href={urls[p]} target="_blank" rel="noreferrer">📎 File</a>}
              {!disabled && <Button size="small" danger type="text" style={{ position: 'absolute', top: -6, right: -6 }} onClick={() => onChange?.(value.filter((x) => x !== p))}>✕</Button>}
            </div>
          ))}
        </Space>
      </Image.PreviewGroup>
      {(!disabled || appendTo) && value.length < max && (
        <Upload multiple showUploadList={false} accept="image/*,.pdf,.xlsx,.xls" customRequest={async ({ file, onSuccess, onError }) => {
          setBusy(true)
          try {
            const p = await uploadFile(folder, file as File)
            if (disabled && appendTo) await rpc('add_images', { p_table: appendTo.table, p_id: appendTo.id, p_paths: [p] })
            value = [...value, p].slice(0, max); onChange?.(value); onSuccess?.(p)
          }
          catch (e: any) { message.error(e.message); onError?.(e) } finally { setBusy(false) }
        }}>
          <Button icon={<UploadOutlined />} loading={busy} style={{ marginTop: 8 }}>Thêm ảnh / file</Button>
        </Upload>
      )}
    </div>
  )
}

export function Thumbs({ paths = [], size = 40 }: { paths?: string[]; size?: number }) {
  const [urls, setUrls] = useState<Record<string, string>>({})
  useEffect(() => { let live = true; if (paths.length) signedUrls(paths).then((x) => live && setUrls(x)); return () => { live = false } }, [paths])
  if (!paths.length) return null
  return <Image.PreviewGroup><Space size={4}>{paths.slice(0, 3).map((p) => <Image key={p} src={urls[p]} width={size} height={size} style={{ objectFit: 'cover', borderRadius: 3 }} />)}</Space></Image.PreviewGroup>
}

export function AuditFooter({ r }: { r: any }) {
  const { userName } = useLookups()
  if (!r?.created_at) return null
  return (
    <Typography.Text type="secondary" style={{ fontSize: 12, display: 'block', marginTop: 12 }}>
      Tạo: {userName(r.created_by)} lúc {fmtDateTime(r.created_at)}
      {r.updated_at && <> · Sửa cuối: {userName(r.updated_by)} lúc {fmtDateTime(r.updated_at)}</>}
      {r.posted_at && <> · Ghi sổ: {userName(r.posted_by)} lúc {fmtDateTime(r.posted_at)}</>}
    </Typography.Text>
  )
}

// ---------- Nút thao tác theo trạng thái phiếu (dùng chung kho / CCDC / quỹ) ----------
export function VoucherActions({ rpcName, record, module, onDone, printUrl, editing }: {
  rpcName: 'stock_action' | 'asset_action' | 'cash_action'; record: any; module: 'stock' | 'asset' | 'cash' | 'system'
  onDone: () => void; printUrl?: string; editing?: boolean
}) {
  // v2.6: bỏ nút Bỏ ghi sổ / Hủy phiếu – sửa phiếu đã ghi sổ bằng F2, đưa về Nháp bằng nút chọn Nháp rồi F3.
  const { perm, isAdmin } = useApp()
  const { itemLabel } = useLookups()
  const { message, modal } = AntApp.useApp()
  const [busy, setBusy] = useState(false)
  const once = useSingleFlight()
  const st = record?.status || 'draft'
  const maker = isAdmin || perm(module, 'edit')   // 'system' = số dư đầu kỳ
  const post = async () => {
    setBusy(true)
    try { await rpc(rpcName, { p_id: record.id, p_action: 'submit', p_reason: null }); message.success('Đã ghi sổ'); onDone() }
    catch (e: any) { message.error(e.message) } finally { setBusy(false) }
  }
  // v3.4: ghi sổ phiếu kho Nháp cũng cảnh báo tồn âm như khi ghi trong form
  const askPost = async () => {
    const warns = rpcName === 'stock_action' ? await stockPostWarnings([record], itemLabel).catch(() => []) : []
    if (!warns.length) return post()
    modal.confirm({ title: 'Ghi sổ sẽ làm tồn kho bị âm', width: 560, okText: 'Vẫn ghi sổ', cancelText: 'Xem lại', onOk: post,
      content: <ul style={{ paddingLeft: 18, margin: 0 }}>{warns.map((x) => <li key={x}>{x}</li>)}</ul> })
  }
  if (!record?.id) return null
  return (
    <Space wrap>
      {st === 'draft' && maker && !editing && <Button type="primary" loading={busy} onClick={() => once(askPost)}>Ghi sổ</Button>}
      {printUrl && st !== 'cancelled' && !editing && <Button icon={<PrinterOutlined />} onClick={() => window.open(printUrl, '_blank')}>In</Button>}
    </Space>
  )
}

/** Tháng của ngày d đã khóa sổ ở dự án chưa (để làm mờ F2 và ghi lý do) */
export function useMonthLocked(projectId: string | null | undefined, d: string | null | undefined) {
  const [locked, setLocked] = useState(false)
  useEffect(() => {
    if (!projectId || !d) { setLocked(false); return }
    q(sb.from('period_locks').select('locked').eq('project_id', projectId).eq('month', d.slice(0, 7) + '-01').maybeSingle())
      .then((r: any) => setLocked(!!r?.locked)).catch(() => setLocked(false))
  }, [projectId, d])
  return locked
}

// ---------- Vị trí nhiều cấp, hạng mục ----------
// Ô chọn vị trí dạng cây (chọn được mọi cấp). Dùng để lọc: chọn một nhánh là lấy cả các vị trí con.
export function ZoneSelect({ value, onChange, disabled, style, placeholder = 'Vị trí', multiple }: any) {
  const { tree } = useLookups()
  const data = useMemo(() => {
    const keep = (z: any) => z.active || z.id === value || (Array.isArray(value) && value.includes(z.id))
    const mk = (z: any): any => ({ value: z.id, title: `${z.code} – ${z.name}`, full: tree.path(z.id), children: tree.children(z.id).filter(keep).map(mk) })
    return tree.roots.filter(keep).map(mk)
  }, [tree, value])
  return <TreeSelect showSearch allowClear value={value} onChange={onChange} disabled={disabled} style={{ minWidth: 180, ...style }} placeholder={placeholder}
    treeData={data} filterTreeNode={optFilter} treeNodeLabelProp="full" popupMatchSelectWidth={false}
    {...(multiple ? { multiple: true, treeCheckable: true, treeCheckStrictly: false, showCheckedStrategy: TreeSelect.SHOW_PARENT, maxTagCount: 'responsive' as const } : {})} />
}

// Chọn hạng mục bằng một ô: gõ "san wc t06" → Sàn WC · Tháp 1 › Tầng 06 › Căn 06-01 › Nhà WC 1.
// onChange trả về cả hạng mục để nơi gọi ghi zone_id = wi.zone_id.
// Bề rộng danh sách: điện thoại bằng ô chọn, máy tính 460. Không để false: khi đó antd vẽ hết mọi dòng (CT-04 có 2.937 hạng mục) mỗi lần mở.
export function WiPicker({ value, onChange, disabled, style, placeholder = 'Gõ tên hạng mục, mã tầng, căn…' }: {
  value?: string; onChange?: (wiId?: string, wi?: any) => void; disabled?: boolean; style?: any; placeholder?: string
}) {
  const { workItems, tree, wiById, projectReady, projectErr, reload } = useLookups()
  const { perm } = useApp()
  const recent = useRecent('wi')
  const text = useRef('')
  const [add, setAdd] = useState<string | null>(null)
  const [pop, setPop] = useState(false)
  const opts = useMemo(() => workItems.filter((w) => w.active || w.id === value).map((w) => {
    const path = tree.path(w.zone_id)
    return { value: w.id, label: `${w.name} · ${path}`, name: w.name, path, search: norm(`${w.code} ${w.name} ${path} ${tree.codePath(w.zone_id).replace(/\./g, ' ')}`) }
  }), [workItems, tree, value])
  return <><Select open={pop} onOpenChange={setPop} showSearch allowClear value={value} disabled={disabled} style={{ minWidth: 260, ...style }} placeholder={placeholder} options={recent.first(opts)} popupMatchSelectWidth={window.innerWidth < 992 || 460}
    filterOption={optFilter} notFoundContent={projectReady ? undefined : projectErr ? <a onClick={() => reload().catch(() => {})}>Chưa tải được hạng mục, bấm để tải lại</a> : 'Đang tải hạng mục…'}
    optionRender={(o: any) => <div>{recent.isRecent(o.value) && <RecentMark />}<b>{o.data.name}</b><div style={{ fontSize: 12, color: '#5a645d', whiteSpace: 'normal' }}>{o.data.path}</div></div>}
    onSearch={(s) => { text.current = s }} popupRender={(menu) => <PopupFoot menu={menu} can={perm('zone', 'edit')} onAdd={() => { setPop(false); setAdd(text.current) }} label="Thêm hạng mục, vị trí" path="/catalog/projects" />}
    onChange={(v) => onChange?.(v, v ? wiById(v) : undefined)} />
    {add !== null && <QuickWiModal name={add} onClose={(w) => { setAdd(null); if (w) onChange?.(w.id, w) }} />}</>
}

// Lọc hạng mục theo tên, xuyên mọi vị trí (ví dụ tất cả "Sàn WC" của cả tháp)
export function WiNameSelect({ value, onChange, style }: any) {
  const { workItems } = useLookups()
  const names = useMemo(() => [...new Set(workItems.map((w) => w.name))].sort((a, b) => cmp(a, b)), [workItems])
  return <Select showSearch allowClear value={value} onChange={onChange} style={{ minWidth: 170, ...style }} placeholder="Hạng mục (mọi vị trí)" popupMatchSelectWidth={false}
    options={names.map((n) => ({ value: n, label: n }))} />
}

// "Xem đến cấp": cấp vị trí 1..n, Hạng mục, (Chi tiết vật tư). Lựa chọn được nhớ theo từng màn hình.
export function LevelSelect({ id, value, onChange, detail = true }: { id: string; value: number; onChange: (v: number) => void; detail?: boolean }) {
  const { project } = useApp()
  const { tree } = useLookups()
  const D = Math.max(1, tree.maxDepth)
  const opts = [...Array.from({ length: D }, (_, i) => ({ value: i, label: levelName(project, i) })), { value: D, label: 'Hạng mục' }, ...(detail ? [{ value: D + 1, label: 'Chi tiết vật tư' }] : [])]
  return <Select value={Math.min(value, opts.length - 1)} style={{ width: 200 }} prefix="Xem đến:" options={opts}
    onChange={(v) => { try { localStorage.setItem('level:' + id, String(v)) } catch { /* bỏ qua */ } onChange(v) }} />
}
export function useLevel(id: string, def: (D: number) => number) {
  const { tree } = useLookups()
  const D = Math.max(1, tree.maxDepth)
  const [v, setV] = useState<number | null>(() => { const s = localStorage.getItem('level:' + id); return s === null ? null : Number(s) })
  return [v ?? def(D), setV] as const
}

// Cột vị trí theo cấp + Hạng mục + Vật tư cho bảng đã gộp bằng rollup()
export function useLevelColumns(level: number) {
  const { project } = useApp()
  const { tree, unitName } = useLookups()
  const D = Math.max(1, tree.maxDepth)
  const cols: any[] = Array.from({ length: Math.min(level + 1, D) }, (_, i) => ({ title: levelName(project, i), key: 'lv' + i, dataIndex: ['lv', i], width: 130 }))
  if (level >= D) cols.push({ title: 'Hạng mục', key: 'wi', width: 150, sortValue: (r: any) => r.wi?.name, render: (_: any, r: any) => r.wi?.name })
  if (level > D) cols.push({ title: 'Vật tư', key: 'item', width: 240, sortValue: (r: any) => r.item?.code, render: (_: any, r: any) => r.item && `${r.item.code} – ${r.item.name}` })
  const xcols: XCol[] = [...cols.filter((c) => c.key.startsWith('lv')).map((c, i) => ({ title: c.title, value: (r: any) => r.lv[i] })),
    ...(level >= D ? [{ title: 'Hạng mục', value: (r: any) => r.wi?.name }] : []),
    ...(level > D ? [{ title: 'Mã vật tư', value: (r: any) => r.item?.code }, { title: 'Tên vật tư', value: (r: any) => r.item?.name }] : [])]
  return { cols, xcols, D, unitOf: (r: any) => (level > D ? unitName(r.item?.unit_id) : r.unit) }
}

// ---------- Bảng dùng chung: bấm tiêu đề để sắp xếp A→Z / Z→A, kéo mép tiêu đề để đổi độ rộng ----------
// Cột có dataIndex tự sắp xếp được; cột chỉ có render thì khai báo sortValue(r). noSort: true để tắt.
// id: tên bảng, độ rộng cột đã kéo được nhớ trên trình duyệt này.
function ResizableTitle({ onResize, width: _w, ...rest }: any) {
  if (!onResize) return <th {...rest} />
  const down = (e: any) => {
    e.preventDefault(); e.stopPropagation()
    const x0 = e.clientX, w0 = ((e.currentTarget as HTMLElement).parentElement as HTMLElement).offsetWidth
    const move = (ev: PointerEvent) => onResize(Math.max(50, Math.round(w0 + ev.clientX - x0)))
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up)
  }
  return <th {...rest}>{rest.children}<span className="col-resizer" onPointerDown={down} onClick={(e) => e.stopPropagation()} title="Kéo để đổi độ rộng" /></th>
}
const getPath = (r: any, di: any) => (Array.isArray(di) ? di.reduce((o, k) => o?.[k], r) : r?.[di])
export type DCol = TableColumnType<any> & { sortValue?: (r: any) => any; noSort?: boolean }
// load: kết quả của useLoad → đang tải / không tải được thì nói rõ, không hiện "Trống" (v3.6).
export function DataTable({ id, columns, scroll, load, card, ...rest }: Omit<TableProps<any>, 'columns'> & { id: string; columns: (DCol | false | null | undefined | '')[]; load?: Load; card?: (r: any) => MCard }) {
  const mobile = !Grid.useBreakpoint().lg
  const [widths, setWidths] = useState<Record<string, number>>(() => { try { return JSON.parse(localStorage.getItem('colw:' + id) || '{}') } catch { return {} } })
  const setW = (k: string, w: number) => setWidths((o) => { const n = { ...o, [k]: w }; try { localStorage.setItem('colw:' + id, JSON.stringify(n)) } catch { /* bỏ qua */ } return n })
  const cols = (columns.filter(Boolean) as any[]).map((c: any, i: number) => {
    const key = String(c.key ?? (Array.isArray(c.dataIndex) ? c.dataIndex.join('.') : c.dataIndex) ?? (typeof c.title === 'string' ? c.title : 'c' + i))
    const get = c.sortValue || (c.dataIndex !== undefined ? (r: any) => getPath(r, c.dataIndex) : null)
    const width = widths[key] ?? c.width ?? 140
    const { sortValue: _s, noSort: _n, ...col } = c
    return { ...col, key, width, ellipsis: c.ellipsis ?? true,
      sorter: c.sorter ?? (get && !c.noSort ? (a: any, b: any) => cmp(get(a), get(b)) : undefined),
      sortDirections: ['ascend', 'descend', 'ascend'] as any,
      onHeaderCell: () => ({ width, onResize: (w: number) => setW(key, w) }) }
  })
  if (card && mobile) return <CardList rows={(rest.dataSource ?? []) as any[]} card={card} load={load} open={(r) => (rest.onRow?.(r) as any)?.onDoubleClick?.()} />
  return <Table {...(load && loadProps(load))} {...rest} pagination={rest.pagination && { hideOnSinglePage: true, showSizeChanger: false, ...rest.pagination }} columns={cols} components={{ header: { cell: ResizableTitle } }} tableLayout="fixed" scroll={{ x: 'max-content', ...scroll }} showSorterTooltip={false} />
}

// Danh sách trên điện thoại (v4.0): mỗi dòng một thẻ, chạm để mở. Khai card={(r) => …} ở DataTable.
type MCard = { title: ReactNode; right?: ReactNode; line?: ReactNode; foot?: ReactNode; tag?: ReactNode }
function CardList({ rows, card, open, load }: { rows: any[]; card: (r: any) => MCard; open: (r: any) => void; load?: Load }) {
  const [n, setN] = useState(30)
  if (!rows.length) return <div className="card" style={{ textAlign: 'center' }}>{load?.loading ? 'Đang tải…' : load?.err ? <LoadError load={load} /> : 'Không có dòng nào'}</div>
  return <div className="m-list">
    {rows.slice(0, n).map((r) => { const c = card(r); return <button type="button" key={r.id} className="m-item" onClick={() => open(r)}>
      <span className="top-line"><span>{c.title}</span><span>{c.right}</span></span>{c.line && <span>{c.line}</span>}<span className="foot"><span>{c.foot}</span>{c.tag}</span></button> })}
    {rows.length > n && <Button onClick={() => setN(n + 30)}>Xem thêm ({rows.length - n})</Button>}
  </div>
}

/** Thuộc tính loading + chữ khi bảng trống, theo useLoad */
export const loadProps = (l: Load) => ({
  loading: { spinning: l.loading, delay: 200 },
  locale: l.loading ? { emptyText: 'Đang tải…' } : l.err ? { emptyText: <LoadError load={l} /> } : undefined,
})
export function LoadError({ load }: { load: Load }) {
  return <div style={{ padding: 16, textAlign: 'center' }}><Typography.Text type="danger">Không tải được: {load.err}</Typography.Text> <Button size="small" onClick={load.retry}>Thử lại</Button></div>
}

/** Mở thẳng địa chỉ của màn hình không có quyền (v3.6) */
export function NoPerm() {
  return <Typography.Paragraph type="secondary" style={{ padding: 24 }}>Bạn không có quyền xem màn hình này. Cần thì nhờ Quản trị tích quyền ở Hệ thống → Người dùng & phân quyền.</Typography.Paragraph>
}

export function NoProject() {
  return <Typography.Paragraph type="secondary" style={{ padding: 24 }}>Bạn chưa được giao dự án nào. Nhờ Quản trị tích dự án và quyền ở mục Hệ thống → Người dùng & phân quyền.</Typography.Paragraph>
}
