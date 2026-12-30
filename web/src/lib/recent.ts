// Nhớ lựa chọn gần nhất (v3.5): tổ đội, vật tư, hạng mục vừa dùng nằm đầu danh sách chọn.
// Lưu trên trình duyệt này, riêng từng người + từng dự án. Chỉ ghi nhớ khi đã Ghi phiếu (chọn rồi bỏ thì không nhớ).
import { useState } from 'react'
import { useApp } from '../context'

export type RecentKind = 'crew' | 'item' | 'wi'
const MAX = 8
const read = (key: string): string[] => { try { const x = JSON.parse(localStorage.getItem(key) || '[]'); return Array.isArray(x) ? x : [] } catch { return [] } }

export function useRecent(kind: RecentKind) {
  const { session, projectId } = useApp()
  const key = `recent:${session?.user.id}:${projectId}:${kind}`
  const [, refresh] = useState(0)
  const ids = read(key)
  return {
    ids, isRecent: (id: any) => ids.includes(id),
    /** Đưa các mục vừa dùng lên đầu, phần còn lại giữ thứ tự cũ */
    first: <T extends { value: any }>(opts: T[]): T[] => {
      if (!ids.length) return opts
      const at = new Map(ids.map((x, i) => [x, i]))
      return [...opts.filter((o) => at.has(o.value)).sort((a, b) => at.get(a.value)! - at.get(b.value)!), ...opts.filter((o) => !at.has(o.value))]
    },
    remember: (used: (string | null | undefined)[]) => {
      const list = [...new Set([...used.filter(Boolean) as string[], ...read(key)])].slice(0, MAX)
      try { localStorage.setItem(key, JSON.stringify(list)) } catch { /* bỏ qua */ }
      refresh((n) => n + 1)
    },
  }
}
