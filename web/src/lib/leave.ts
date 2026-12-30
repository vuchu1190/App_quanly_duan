// Rời màn hình khi còn thay đổi chưa ghi (v3.6): bấm menu, nút Back, đổi dự án, đóng tab. Một nơi cho mọi form.
//  kept: phiếu mới có bản nhập dở (lib/draft.ts) → rời đi không mất gì nên không hỏi, trừ khi đổi dự án.
import { useEffect } from 'react'
import { useBlocker } from 'react-router-dom'
import { App as AntApp } from 'antd'

export const LEAVE = { title: 'Thoát mà không ghi?', content: 'Các thay đổi chưa ghi (F3) sẽ mất.', okText: 'Thoát', okButtonProps: { danger: true }, cancelText: 'Ở lại sửa' }

type Pending = { kept: boolean } | null
let pending: Pending = null
/** Form đang mở có thay đổi chưa ghi không (ô chọn dự án hỏi trước khi đổi) */
export const pendingEdit = () => pending
let bypass = false
/** Gọi ngay trước nav() khi người dùng đã đồng ý thoát, hoặc vừa ghi xong */
export const passLeave = () => { bypass = true; setTimeout(() => { bypass = false }) }

export function useLeaveGuard(dirty: boolean, kept = false) {
  const { modal } = AntApp.useApp()
  const block = dirty && !kept
  const b = useBlocker(({ currentLocation: c, nextLocation: n }) => block && !bypass && c.pathname !== n.pathname)
  useEffect(() => {
    if (b.state !== 'blocked') return
    const dlg = modal.confirm({ ...LEAVE, onOk: () => b.proceed(), onCancel: () => b.reset() })
    return () => dlg.destroy()
  }, [b.state])
  useEffect(() => {
    if (!dirty) return
    const me = pending = { kept }
    return () => { if (pending === me) pending = null }
  }, [dirty, kept])
  useEffect(() => {
    if (!block) return
    const stop = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', stop)
    return () => window.removeEventListener('beforeunload', stop)
  }, [block])
}
