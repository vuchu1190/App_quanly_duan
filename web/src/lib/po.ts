// Tính % cấp hàng, một nơi cho mọi màn hình (Tổng quan, PO, Tiến độ cấp hàng, Tiến độ thi công) – v3.4
// Phần cấp thừa ở dòng này KHÔNG bù cho dòng khác đang thiếu.
// Ví dụ: hành lang cần 275 m² đã cấp 0, WC cần 20 m² đã cấp 200 → còn thiếu 275 m², % cấp = 20 / 295 = 6,8% (không phải 67,8%).

/** Một dòng PO: ok = phần đã cấp trong KL yêu cầu, remain = còn thiếu */
export const lineSupply = (l: { qty: any; supplied: any }) => {
  const qty = Number(l.qty) || 0, supplied = Number(l.supplied) || 0
  return { ok: Math.max(0, Math.min(qty, supplied)), remain: Math.max(0, qty - supplied) }
}
/** % của một nhóm dòng. Hết thiếu mà cấp vượt thì hiện số thật (ví dụ 110%) để cảnh báo. */
export const supplyPct = (g: { qty: number; supplied: number; ok: number; remain: number }): number | null =>
  g.qty > 0 ? ((g.remain > 0 ? g.ok : Math.max(g.ok, g.supplied)) / g.qty) * 100 : null
/** Cộng nhiều dòng PO */
export function sumSupply(lines: any[]) {
  const g = { qty: 0, supplied: 0, ok: 0, remain: 0 }
  for (const l of lines) { const x = lineSupply(l); g.qty += Number(l.qty) || 0; g.supplied += Number(l.supplied) || 0; g.ok += x.ok; g.remain += x.remain }
  return { ...g, pct: supplyPct(g) }
}
