// Tự giữ phiếu MỚI đang nhập dở trên trình duyệt này (v3.5): mất mạng, lỡ đóng tab, hết phiên đăng nhập… mở lại vẫn còn.
// Riêng từng người + dự án + loại phiếu, giữ 7 ngày. Xóa khi đã Ghi, hoặc khi bấm Esc → Thoát.
// Không áp dụng khi sửa phiếu đang có (nội dung cũ vẫn nằm trên web).
import { useEffect, useRef } from 'react'
import { App as AntApp, Form } from 'antd'
import type { FormInstance } from 'antd'
import dayjs from 'dayjs'
import { fmtDateTime } from './format'

const DAYS = 7
export const draftKey = (uid: string | undefined, projectId: string | null, form: string) => (uid && projectId ? `draft:${uid}:${projectId}:${form}` : null)
export const clearDraft = (key: string | null) => { if (key) try { localStorage.removeItem(key) } catch { /* bỏ qua */ } }
const readDraft = (key: string) => {
  try {
    const d = JSON.parse(localStorage.getItem(key) || 'null')
    if (d && dayjs().diff(dayjs(d.at), 'day') < DAYS) return d as { at: string; values: any; lines: any[] | null }
  } catch { /* hỏng thì bỏ */ }
  clearDraft(key)
  return null
}

/**
 * dates / lineDates: ô ngày ở đầu phiếu / ở dòng (lưu dạng chữ, đọc lại thành ngày).
 * Trả về restored: đã nhập tiếp bản dở → hàm nạp phiếu mới không được ghi đè.
 */
export function useDraft({ keyName, isNew, dirty, form, lines, setLines, dates = ['date'], lineDates = [], onRestore }: {
  keyName: string | null; isNew: boolean; dirty: boolean; form: FormInstance; lines?: any[]; setLines?: (l: any[]) => void
  dates?: string[]; lineDates?: string[]; onRestore: () => void
}) {
  const { modal } = AntApp.useApp()
  const restored = useRef(false), asked = useRef(false)
  const values = Form.useWatch([], form)

  useEffect(() => {
    if (!isNew || !keyName || asked.current) return
    asked.current = true
    const d = readDraft(keyName)
    if (!d) return
    const n = (d.lines || []).filter((l) => l.item_id || l.asset_id || l.qty).length
    const dlg = modal.confirm({
      title: 'Có phiếu đang nhập dở', okText: 'Nhập tiếp', cancelText: 'Bỏ, nhập phiếu mới', closable: false, keyboard: false, mask: { closable: false },
      content: `Lúc ${fmtDateTime(d.at)}${n ? `, ${n} dòng` : ''}. Phiếu này chưa được ghi.`,
      onCancel: () => clearDraft(keyName),
      onOk: () => {
        restored.current = true
        const v = { ...d.values }
        for (const k of dates) if (v[k]) v[k] = dayjs(v[k])
        form.setFieldsValue(v)
        if (d.lines && setLines) setLines(d.lines.map((l, i) => ({ ...l, key: 'd' + i, ...Object.fromEntries(lineDates.map((k) => [k, l[k] ? dayjs(l[k]) : null])) })))
        onRestore()
      },
    })
    return () => dlg.destroy()
  }, [keyName])

  useEffect(() => {
    if (!isNew || !keyName || !dirty) return
    try { localStorage.setItem(keyName, JSON.stringify({ at: new Date().toISOString(), values: form.getFieldsValue(true), lines: lines ?? null })) } catch { /* đầy bộ nhớ: bỏ qua */ }
  }, [values, lines, dirty])

  return restored
}
