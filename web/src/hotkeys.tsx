// Phím tắt dùng chung cho mọi màn hình nhập liệu (Danh mục, PO, Phiếu kho, Khóa sổ).
//  F1 Xem · F2 Sửa · F3 Ghi / lưu · F4 Tạo mới · F5 Lọc · F8 Xóa · F10 Khóa / mở sổ · Esc thoát (v2.6)
//  Bảng: ↑ ↓ chọn dòng · Space tích chọn · Enter mở
//  Form: Enter sang ô tiếp theo và bôi chọn sẵn nội dung để gõ đè
import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'
import { App as AntApp, Button, Radio, Tooltip } from 'antd'
import { LEAVE, passLeave, useLeaveGuard } from './lib/leave'

export type HotKey = 'F1' | 'F2' | 'F3' | 'F4' | 'F5' | 'F8' | 'F10'
const LABEL: Record<HotKey, string> = { F1: 'Xem', F2: 'Sửa', F3: 'Ghi', F4: 'Tạo mới', F5: 'Lọc', F8: 'Xóa', F10: 'Khóa / mở sổ' }

// Màu dòng đang chọn trong bảng (một nơi, mọi bảng dùng chung)
export const ROW_SELECTED_BG = '#dcefe1'

// Đang có hộp thoại / ngăn kéo mở → phím tắt của trang không chạy (để hộp thoại tự xử lý Enter / Esc)
export const overlayOpen = () => !!document.querySelector('.ant-modal-wrap:not([style*="display: none"]), .ant-drawer-open, .ant-picker-dropdown:not(.ant-picker-dropdown-hidden)')
// Con trỏ đang ở ô nhập → mũi tên / Space / Enter là của ô nhập
const typing = (el: EventTarget | null) => {
  const t = el as HTMLElement | null
  if (!t) return false
  return ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName) || t.isContentEditable || t.getAttribute('role') === 'combobox'
}

/** Gắn phím F trên cả trang. Hàm luôn đọc bản mới nhất nên không phải khai báo phụ thuộc. */
export function useHotkeys(map: Partial<Record<HotKey, (() => void) | null | undefined | false>>) {
  const ref = useRef(map)
  useEffect(() => { ref.current = map })
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (!(e.key in LABEL) || e.ctrlKey || e.altKey || e.metaKey) return
      if (overlayOpen()) return
      e.preventDefault()          // chặn F1 trợ giúp, F3 tìm, F5 tải lại trang, F10 menu của trình duyệt
      const fn = ref.current[e.key as HotKey]
      if (fn) fn()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}

export type KeyAction = { k: HotKey; run?: (() => void) | null | false; label?: ReactNode; disabled?: boolean; hint?: string; primary?: boolean; danger?: boolean; loading?: boolean }

/**
 * v3.4 Chống bấm trùng: đang chạy thì các lần bấm sau bị bỏ qua (F3 hai lần liền chỉ ra 1 phiếu).
 * Nhả khóa trễ 0,5 giây để màn hình kịp chuyển sang phiếu vừa ghi.
 */
export function useSingleFlight() {
  const running = useRef(false)
  return async (fn: () => any) => {
    if (running.current) return
    running.current = true
    try { await fn() } finally { setTimeout(() => { running.current = false }, 500) }
  }
}

/** Thanh nút có ghi phím tắt, đồng thời gắn luôn phím. Nút nào không dùng thì disabled (vẫn hiện để người dùng nhớ phím). */
export function HotkeyBar({ actions, extra }: { actions: (KeyAction | false | null | undefined)[]; extra?: ReactNode }) {
  const once = useSingleFlight()
  // F3 Ghi: khóa trong lúc đang ghi (phím và nút dùng chung một khóa)
  const list = (actions.filter(Boolean) as KeyAction[]).map((a) => (a.k === 'F3' && a.run ? { ...a, run: () => { const fn = a.run as () => any; if (!a.loading) once(fn) } } : a))
  useHotkeys(Object.fromEntries(list.map((a) => [a.k, !a.disabled && a.run ? a.run : null])))
  return (
    <div className="hotkey-bar no-print">
      {list.map((a) => {
        const b = (
          <Button key={a.k} type={a.primary ? 'primary' : 'default'} danger={a.danger} disabled={a.disabled || !a.run} loading={a.loading} onClick={() => a.run && a.run()}>
            {a.label ?? LABEL[a.k]} <span className="kbd">{a.k}</span>
          </Button>
        )
        return a.hint ? <Tooltip key={a.k} title={a.hint}>{b}</Tooltip> : b
      })}
      {extra}
    </div>
  )
}

/** ↑ ↓ chọn dòng, Space tích chọn, Enter mở – cho mọi bảng danh sách. */
export function useRowKeys<T extends { id: any }>(rows: T[], selectedId: any, opts: { select: (r: T) => void; open?: (r: T) => void; toggle?: (r: T) => void }) {
  const ref = useRef({ rows, selectedId, opts })
  useEffect(() => { ref.current = { rows, selectedId, opts } })
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (!['ArrowUp', 'ArrowDown', ' ', 'Enter'].includes(e.key) || e.ctrlKey || e.altKey || e.metaKey) return
      if (overlayOpen() || typing(e.target)) return
      if ((e.target as HTMLElement)?.tagName === 'BUTTON' && e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
      const { rows, selectedId, opts } = ref.current
      if (!rows.length) return
      const i = rows.findIndex((r) => r.id === selectedId)
      const cur = i >= 0 ? rows[i] : null
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const n = rows[Math.min(rows.length - 1, Math.max(0, i < 0 ? 0 : i + (e.key === 'ArrowDown' ? 1 : -1)))]
        opts.select(n)
        setTimeout(() => document.querySelector(`[data-row-key="${n.id}"]`)?.scrollIntoView({ block: 'nearest' }))
      } else if (e.key === ' ' && cur && opts.toggle) { e.preventDefault(); opts.toggle(cur) }
      else if (e.key === 'Enter' && cur && opts.open) { e.preventDefault(); opts.open(cur) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}

/** Dòng nhắc phím dưới bảng danh sách */
export function RowKeyHint({ children }: { children?: ReactNode }) {
  return (
    <div className="key-hint no-print">
      <span><span className="kbd">↑</span> <span className="kbd">↓</span> chọn dòng</span>
      <span><span className="kbd">Space</span> tích chọn</span>
      <span><span className="kbd">Enter</span> mở</span>
      {children}
    </div>
  )
}

/**
 * Enter trong form: sang ô nhập tiếp theo và bôi chọn sẵn nội dung (gõ là thay thế).
 * Gắn vào onKeyDownCapture của khung bao form. Ô chọn (Select) đang mở danh sách thì Enter vẫn để chọn mục.
 * onLast: Enter ở ô cuối cùng (ví dụ: thêm dòng vật tư mới).
 */
export function enterToNext(onLast?: (box: HTMLElement) => void) {
  return (e: KeyboardEvent<HTMLElement>) => {
    if (e.key !== 'Enter' || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return
    const t = e.target as HTMLInputElement
    if (!e.currentTarget.contains(t)) return          // Enter trong hộp thoại mở từ form: để hộp tự xử lý
    if (t.tagName !== 'INPUT' || t.getAttribute('aria-expanded') === 'true') return
    if (t.type === 'checkbox' || t.type === 'radio') return
    e.preventDefault(); e.stopPropagation()
    const box = e.currentTarget
    const all = fields(box)
    const n = all[all.indexOf(t) + 1]
    if (n) focusField(n)
    else if (onLast) onLast(box)
  }
}
const fields = (box: HTMLElement) => Array.from(box.querySelectorAll<HTMLInputElement>('input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([disabled])'))
  .filter((el) => el.offsetParent !== null && (!el.readOnly || el.getAttribute('role') === 'combobox'))
export const focusField = (el: HTMLInputElement) => { el.focus(); if (!el.readOnly) el.select() }
/** Sau khi thêm dòng: đưa con trỏ vào ô đầu của dòng cuối bảng nằm trong box */
export const focusLastRow = (box: HTMLElement, tableSelector = '.lines-table') => setTimeout(() => {
  const rows = box.querySelectorAll(`${tableSelector} tbody tr.ant-table-row, ${tableSelector} .line-card`)
  const last = rows[rows.length - 1] as HTMLElement | undefined
  const f = last && fields(last)[0]
  if (f) focusField(f)
}, 60)

/** Esc trên cả trang (bỏ qua khi đang mở hộp thoại, lịch, hoặc danh sách của ô chọn – để chúng tự đóng trước). */
export function useEscape(fn: (() => void) | null | false | undefined) {
  const ref = useRef(fn)
  useEffect(() => { ref.current = fn })
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape' || overlayOpen()) return
      if ((e.target as HTMLElement)?.getAttribute?.('aria-expanded') === 'true') return
      if (document.querySelector('.ant-select-dropdown:not(.ant-select-dropdown-hidden)')) return
      if (ref.current) { e.preventDefault(); ref.current() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}

/** Hỏi trước khi bỏ thay đổi chưa ghi. Chưa đổi gì thì làm luôn. */
export function useConfirmLeave() {
  const { modal } = AntApp.useApp()
  return (dirty: boolean, go: () => void) => dirty ? modal.confirm({ ...LEAVE, onOk: () => { passLeave(); go() } }) : go()
}

/**
 * Chế độ Xem / Sửa (v2.6) – dùng chung cho mọi form phiếu, thẻ, PO, danh mục.
 *  Xem: ô nhập khóa; F2 → Sửa (kể cả phiếu đã ghi sổ); Esc → về danh sách.
 *  Sửa: F3 ghi rồi về Xem; Esc → hỏi nếu có thay đổi chưa ghi, rồi về danh sách.
 *  Phiếu / thẻ mới mở thẳng ở chế độ Sửa.
 *  Bấm menu, Back, đóng tab khi đang sửa dở cũng hỏi (v3.6). draft: phiếu mới có bản nhập dở nên không cần hỏi.
 */
export function useEditMode({ isNew, onExit, draft = true }: { isNew: boolean; onExit: () => void; draft?: boolean }) {
  const [editing, setEditing] = useState(isNew)
  // F2 ở danh sách mở form kèm ?edit=1 → vào thẳng chế độ Sửa sau khi nạp phiếu (chỉ một lần, F3 xong về Xem)
  const autoEdit = useRef(new URLSearchParams(window.location.search).get('edit') === '1')
  const [dirty, setDirty] = useState(false)
  const leave = useConfirmLeave()
  useLeaveGuard(editing && dirty, isNew && draft)
  useEscape(() => editing ? leave(dirty, onExit) : onExit())
  return {
    editing, dirty, setDirty: () => { if (editing) setDirty(true) },
    startEdit: () => { setEditing(true); setDirty(false); focusFirst() },
    stopEdit: () => { setEditing(false); setDirty(false) },
    /** Gọi sau khi nạp phiếu: true một lần nếu mở bằng F2 từ danh sách */
    takeAutoEdit: () => { const v = autoEdit.current; autoEdit.current = false; return v },
  }
}
/** Đường dẫn mở form ở chế độ Sửa (F2 ở danh sách) */
export const editUrl = (path: string) => path + (path.includes('?') ? '&' : '?') + 'edit=1'
/** Đưa con trỏ vào ô nhập đầu tiên của form đang sửa */
export const focusFirst = (sel = '.voucher-form') => setTimeout(() => {
  const f = document.querySelector<HTMLInputElement>(`${sel} input:not([disabled])`)
  if (f) focusField(f)
}, 80)

/**
 * Thanh phím của form phiếu (kho, CCDC, quỹ – dùng chung):
 * Xem: F2 sang Sửa (kể cả phiếu đã ghi sổ) · F4 phiếu mới · F8 xóa · Esc về danh sách.
 * Sửa: F3 Ghi theo nút chọn Ghi sổ / Nháp rồi về Xem · Esc thoát (hỏi nếu có thay đổi).
 */
export function VoucherFormKeys({ editing, canEdit, editHint, onEdit, postMode, setPostMode, postLabel = 'Ghi sổ', onSave, busy, onNew, onDelete, deleteHint, extraActions }: {
  editing: boolean; canEdit: boolean; editHint?: string; onEdit: () => void
  postMode: boolean; setPostMode: (v: boolean) => void; postLabel?: string; onSave: () => void; busy?: boolean
  onNew?: (() => void) | false; onDelete?: (() => void) | false; deleteHint?: string; extraActions?: KeyAction[]
}) {
  return (
    <HotkeyBar actions={[
      { k: 'F1', disabled: true, hint: editing ? 'Đang sửa' : 'Đang xem phiếu này' },
      { k: 'F2', run: !editing && canEdit && onEdit, hint: editing ? 'Đang sửa' : canEdit ? 'Sửa phiếu này' : editHint },
      { k: 'F3', run: editing && onSave, primary: editing, loading: busy, label: 'Ghi', hint: editing ? `Ghi lại phiếu (${postMode ? postLabel : 'Nháp'}) rồi về chế độ Xem` : 'Bấm F2 để sửa trước' },
      { k: 'F4', run: !editing && onNew },
      { k: 'F5', disabled: true, hint: 'Dùng ở danh sách phiếu' },
      { k: 'F8', run: !editing && onDelete, danger: true, hint: deleteHint },
      ...(extraActions || []),
    ]} extra={<>
      {editing && <span className="ghi-mode">
        <Radio.Group optionType="button" buttonStyle="solid" value={postMode ? 'post' : 'draft'} onChange={(e) => setPostMode(e.target.value === 'post')}
          options={[{ value: 'post', label: postLabel }, { value: 'draft', label: 'Nháp' }]} />
        <span style={{ fontSize: 12, color: '#5b665e' }}>Nháp = chưa tính vào sổ, báo cáo</span>
      </span>}
      <EscHint editing={editing} />
    </>} />
  )
}
/** Nhắc phím Esc cạnh thanh nút */
export const EscHint = ({ editing }: { editing: boolean }) =>
  <span style={{ fontSize: 12, color: '#5b665e' }}><span className="kbd">Esc</span> {editing ? 'thoát (hỏi nếu chưa ghi)' : 'về danh sách'}</span>

/**
 * Thanh phím của màn chỉ xem (báo cáo, nhật ký) – v3.0, cùng bố cục F1…F8 với màn nhập liệu.
 * F1 xem chi tiết dòng đang chọn (nếu có) · F5 hiện / ẩn bộ lọc · F2 F3 F4 F8 không dùng (báo cáo không sửa được).
 */
export function ReportKeys({ onView, viewHint, showFilter, setShowFilter, extra }: {
  onView?: (() => void) | null | false; viewHint?: string; showFilter: boolean; setShowFilter: (v: boolean) => void; extra?: ReactNode
}) {
  const ro = 'Báo cáo chỉ xem – sửa ở phiếu gốc'
  return <HotkeyBar actions={[
    { k: 'F1', run: onView, hint: viewHint ?? 'Chọn một dòng để xem chi tiết' },
    { k: 'F2', disabled: true, hint: ro }, { k: 'F3', disabled: true, hint: ro }, { k: 'F4', disabled: true, hint: ro },
    { k: 'F5', run: () => setShowFilter(!showFilter), label: showFilter ? 'Ẩn lọc' : 'Lọc' },
    { k: 'F8', disabled: true, hint: ro },
  ]} extra={extra} />
}
