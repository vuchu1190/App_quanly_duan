// Phím tắt dùng chung cho mọi màn hình nhập liệu (Danh mục, PO, Phiếu kho, Khóa sổ).
//  F1 Xem · F2 Sửa · F3 Ghi / lưu · F4 Tạo mới · F5 Lọc · F8 Xóa · F10 Khóa / mở sổ · Esc thoát (v2.6)
//  Bảng: ↑ ↓ chọn dòng · Space tích chọn · Enter mở
//  Form: Enter sang ô tiếp theo và bôi chọn sẵn nội dung để gõ đè
import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'
import { App as AntApp, Button, Tooltip } from 'antd'
import { LEAVE, passLeave, useLeaveGuard } from './lib/leave'

export type HotKey = 'F1' | 'F2' | 'F3' | 'F4' | 'F5' | 'F8' | 'F10'
const LABEL: Record<HotKey, string> = { F1: 'Xem', F2: 'Sửa', F3: 'Ghi', F4: 'Tạo mới', F5: 'Lọc', F8: 'Xóa', F10: 'Khóa / mở sổ' }

// Màu dòng đang chọn trong bảng (một nơi, mọi bảng dùng chung)
export const ROW_SELECTED_BG = '#e6f0e8'

// Đang có hộp thoại / ngăn kéo mở → phím tắt của trang không chạy (để hộp thoại tự xử lý Enter / Esc)
const overlayOpen = () => !!document.querySelector('.ant-modal-wrap:not([style*="display: none"]), .ant-drawer-open, .ant-picker-dropdown:not(.ant-picker-dropdown-hidden)')
// Con trỏ đang ở ô nhập → mũi tên / Space / Enter là của ô nhập
const typing = (el: EventTarget | null) => {
  const t = el as HTMLElement | null
  if (!t) return false
  return ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName) || t.isContentEditable || t.getAttribute('role') === 'combobox'
}

/** Gắn phím F trên cả trang. Hàm luôn đọc bản mới nhất nên không phải khai báo phụ thuộc. */
function useHotkeys(map: Partial<Record<HotKey, (() => void) | null | undefined | false>>) {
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

export type KeyAction = { k: HotKey; run?: (() => void) | null | false; label?: ReactNode; disabled?: boolean; hint?: string; primary?: boolean; danger?: boolean; loading?: boolean; show?: boolean; desk?: boolean }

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

/** Bấm Esc bằng nút (Thoát, mũi tên quay lại): cùng một đường xử lý với phím Esc */
export const pressEsc = () => window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape' }))

/**
 * Nút thao tác của màn hình, đồng thời gắn phím F (v4.0). Nút chưa dùng được thì ẩn (show: vẫn hiện mờ; desk: chỉ máy tính); nút chính (primary) luôn ngoài cùng bên phải.
 *  list: màn danh sách → Xem F1, Sửa F2, Xóa F8 của dòng đang chọn nằm ở thanh cố định dưới đáy.
 *  save: form đang sửa → trên điện thoại các nút nằm ở đáy màn hình. sum: dòng tổng phía trên nút (điện thoại).
 */
export function HotkeyBar({ actions, extra, list: isList, save, sum, buttons }: { actions: (KeyAction | false | null | undefined)[]; extra?: ReactNode; list?: boolean; save?: boolean; sum?: ReactNode; buttons?: ReactNode }) {
  const once = useSingleFlight()
  // F3 Ghi: khóa trong lúc đang ghi (phím và nút dùng chung một khóa)
  const all = (actions.filter(Boolean) as KeyAction[]).map((a) => (a.k === 'F3' && a.run ? { ...a, run: () => { const fn = a.run as () => any; if (!a.loading) once(fn) } } : a))
  useHotkeys(Object.fromEntries(all.map((a) => [a.k, !a.disabled && a.run ? a.run : null])))
  const shown = all.filter((a) => a.show || a.loading || (!a.disabled && a.run))
  const isRow = (a: KeyAction) => !!isList && ['F1', 'F2', 'F8'].includes(a.k)
  const draw = (a: KeyAction) => {
    const b = (
      <Button key={a.k} className={a.desk ? 'd-only' : undefined} type={a.primary ? 'primary' : a.k === 'F5' || a.danger ? 'text' : 'default'} danger={a.danger} disabled={a.disabled || !a.run} loading={a.loading} onClick={() => a.run && a.run()}>
        {a.label ?? LABEL[a.k]} <span className="kbd">{a.k}</span>
      </Button>
    )
    return a.hint ? <Tooltip key={a.k} title={a.hint} mouseEnterDelay={0.6}>{b}</Tooltip> : b
  }
  const main = shown.filter((a) => !isRow(a)), row = shown.filter(isRow)
  return <>
    {(main.length > 0 || extra || buttons) && <div className={'hotkey-bar no-print' + (save ? ' save-bar' : '')}>
      {sum && <div className="save-sum m-only">{sum}</div>}
      {extra}{main.filter((a) => !a.primary).map(draw)}{buttons}{main.filter((a) => a.primary).map(draw)}
    </div>}
    {row.length > 0 && <div className="row-bar no-print"><span className="sub d-only">Dòng đang chọn</span>{row.map(draw)}</div>}
  </>
}

/** Bộ lọc mở sẵn trên máy tính, đóng sẵn trên điện thoại (F5 / nút Lọc để đổi) */
export const useShowFilter = () => useState(() => window.innerWidth >= 992)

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
const focusField = (el: HTMLInputElement) => { el.focus(); if (!el.readOnly) el.select() }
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
 * Nút của form phiếu (kho, CCDC, quỹ – dùng chung):
 * Xem: F2 sang Sửa (kể cả phiếu đã ghi sổ) · F4 phiếu mới · F8 xóa · Esc về danh sách.
 * Sửa (v4.0): hai nút Lưu nháp và Ghi sổ (F3), ghi xong về Xem · Esc thoát (hỏi nếu có thay đổi).
 */
export function VoucherFormKeys({ editing, canEdit, editHint, onEdit, posted, onSave, busy, onNew, onDelete, deleteHint, sum }: {
  editing: boolean; canEdit: boolean; editHint?: string; onEdit: () => void
  posted?: boolean; onSave: (post: boolean) => any; busy?: boolean      // posted: phiếu đang ở trạng thái Đã ghi sổ
  onNew?: (() => void) | false; onDelete?: (() => void) | false; deleteHint?: string; sum?: ReactNode
}) {
  const once = useSingleFlight()
  return (
    <HotkeyBar save={editing} sum={sum} actions={[
      { k: 'F2', run: !editing && canEdit && onEdit, hint: 'Sửa phiếu này' },
      { k: 'F3', run: editing && (() => once(() => onSave(true))), primary: true, loading: editing && busy, label: 'Ghi sổ' },
      { k: 'F4', run: !editing && onNew, hint: 'Phiếu mới cùng loại' },
      { k: 'F8', run: !editing && onDelete, danger: true, hint: deleteHint },
    ]} extra={<>{!editing && !canEdit && editHint && <span className="key-note">{editHint}</span>}<EscHint editing={editing} /></>}
      buttons={editing && <Button disabled={busy} onClick={() => once(() => onSave(false))} title="Nháp chưa tính vào sổ, báo cáo">{posted ? 'Chuyển về nháp' : 'Lưu nháp'}</Button>} />
  )
}
/** Nút Thoát (đang sửa) / Đóng (đang xem) – phím Esc, về danh sách. Điện thoại dùng mũi tên quay lại ở tên màn hình. */
export const EscHint = ({ editing }: { editing: boolean }) => <Button className="d-only" type="text" onClick={pressEsc}>{editing ? 'Thoát' : 'Đóng'} <span className="kbd">Esc</span></Button>

/** Nút của màn chỉ xem (báo cáo, nhật ký): F1 xem chi tiết dòng đang chọn (nếu có) · F5 hiện / ẩn bộ lọc. */
export function ReportKeys({ onView, viewHint, showFilter, setShowFilter, extra }: {
  onView?: (() => void) | null | false; viewHint?: string; showFilter: boolean; setShowFilter: (v: boolean) => void; extra?: ReactNode
}) {
  return <HotkeyBar list actions={[
    { k: 'F1', run: onView, hint: viewHint },
    { k: 'F5', run: () => setShowFilter(!showFilter), label: showFilter ? 'Ẩn lọc' : 'Lọc' },
  ]} extra={extra} />
}
