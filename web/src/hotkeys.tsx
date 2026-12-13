// Phím tắt dùng chung cho mọi màn hình nhập liệu (Danh mục, PO, Phiếu kho, Khóa sổ).
//  F1 Xem · F2 Sửa · F3 Ghi / lưu · F4 Tạo mới · F5 Lọc · F8 Xóa · F10 Khóa / mở sổ
//  Bảng: ↑ ↓ chọn dòng · Space tích chọn · Enter mở
//  Form: Enter sang ô tiếp theo và bôi chọn sẵn nội dung để gõ đè
import { useEffect, useRef } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'
import { Button, Radio, Tooltip } from 'antd'

export type HotKey = 'F1' | 'F2' | 'F3' | 'F4' | 'F5' | 'F8' | 'F10'
const LABEL: Record<HotKey, string> = { F1: 'Xem', F2: 'Sửa', F3: 'Ghi', F4: 'Tạo mới', F5: 'Lọc', F8: 'Xóa', F10: 'Khóa / mở sổ' }

// Màu dòng đang chọn trong bảng (một nơi, mọi bảng dùng chung)
export const ROW_SELECTED_BG = '#dcefe1'

// Đang có hộp thoại / ngăn kéo mở → phím tắt của trang không chạy (để hộp thoại tự xử lý Enter / Esc)
const overlayOpen = () => !!document.querySelector('.ant-modal-wrap:not([style*="display: none"]), .ant-drawer-open, .ant-picker-dropdown:not(.ant-picker-dropdown-hidden)')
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

/** Thanh nút có ghi phím tắt, đồng thời gắn luôn phím. Nút nào không dùng thì disabled (vẫn hiện để người dùng nhớ phím). */
export function HotkeyBar({ actions, extra }: { actions: (KeyAction | false | null | undefined)[]; extra?: ReactNode }) {
  const list = actions.filter(Boolean) as KeyAction[]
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
  const rows = box.querySelectorAll(`${tableSelector} tbody tr.ant-table-row`)
  const last = rows[rows.length - 1] as HTMLElement | undefined
  const f = last && fields(last)[0]
  if (f) focusField(f)
}, 60)

/**
 * Thanh phím của form phiếu (kho, CCDC, quỹ – dùng chung):
 * F2 vào ô đầu · F3 Ghi theo nút chọn Ghi sổ / Nháp · F4 phiếu mới (kế thừa trạng thái) · F8 xóa phiếu đang xem.
 */
export function VoucherFormKeys({ editable, postMode, setPostMode, postLabel, onPost, onDraft, onNew, onDelete, deleteHint, extraActions }: {
  editable: boolean; postMode: boolean; setPostMode: (v: boolean) => void; postLabel: string
  onPost: () => void; onDraft: () => void; onNew?: (() => void) | false; onDelete?: (() => void) | false; deleteHint?: string; extraActions?: KeyAction[]
}) {
  return (
    <HotkeyBar actions={[
      { k: 'F1', disabled: true, hint: 'Đang xem phiếu này' },
      { k: 'F2', run: editable && (() => { const f = document.querySelector<HTMLInputElement>('.voucher-form input:not([disabled])'); if (f) focusField(f) }),
        hint: editable ? 'Đưa con trỏ vào ô đầu tiên' : 'Phiếu không ở trạng thái Nháp: bấm Bỏ ghi sổ trước khi sửa' },
      { k: 'F3', run: editable && (postMode ? onPost : onDraft), primary: true, label: postMode ? postLabel : 'Lưu nháp' },
      { k: 'F4', run: onNew },
      { k: 'F5', disabled: true, hint: 'Dùng ở danh sách phiếu' },
      { k: 'F8', run: onDelete, danger: true, hint: deleteHint },
      ...(extraActions || []),
    ]} extra={editable && <span className="ghi-mode">
      <Radio.Group optionType="button" buttonStyle="solid" value={postMode ? 'post' : 'draft'} onChange={(e) => setPostMode(e.target.value === 'post')}
        options={[{ value: 'post', label: postLabel }, { value: 'draft', label: 'Nháp' }]} />
      <span style={{ fontSize: 12, color: '#5b665e' }}>Nháp = chưa tính vào sổ, báo cáo</span>
    </span>} />
  )
}
