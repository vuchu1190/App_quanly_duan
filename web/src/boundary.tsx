// Chặn trang trắng (v3.6): màn hình lỗi thì hiện thông báo + nút Tải lại, menu vẫn dùng được.
import { Component } from 'react'
import type { ReactNode } from 'react'
import { Button, Result } from 'antd'

const KEY = 'chunk-reload'
// Tải mã của màn hình thất bại: mất mạng, hoặc app vừa có bản mới (file cũ không còn trên web)
const chunkError = (e: any) => /dynamically imported module|importing a module script|MIME type|Unable to preload/i.test(String(e?.message))

export class ErrorBoundary extends Component<{ path?: string; children: ReactNode }, { err: any }> {
  state = { err: null as any }
  static getDerivedStateFromError(err: any) { return { err } }
  componentDidCatch(err: any) {
    // App vừa có bản mới: tự tải lại một lần (không lặp trong 1 phút)
    if (!chunkError(err) || !navigator.onLine) return
    try { if (Date.now() - Number(sessionStorage.getItem(KEY) || 0) < 60_000) return; sessionStorage.setItem(KEY, String(Date.now())) } catch { return }
    window.location.reload()
  }
  componentDidUpdate(prev: { path?: string }) { if (this.state.err && prev.path !== this.props.path && !chunkError(this.state.err)) this.setState({ err: null }) }
  render() {
    const { err } = this.state
    if (!err) return this.props.children
    return <Result status="warning" title={chunkError(err) ? 'Chưa tải được màn hình' : 'Màn hình gặp lỗi'}
      subTitle={chunkError(err) ? 'Mất mạng, hoặc app vừa có bản mới. Kiểm tra mạng rồi bấm Tải lại.' : `Chụp màn hình này gửi Quản trị: ${err.message}`}
      extra={<Button type="primary" onClick={() => window.location.reload()}>Tải lại</Button>} />
  }
}
