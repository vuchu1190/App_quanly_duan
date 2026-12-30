import dayjs from 'dayjs'

const qtyFmt = new Intl.NumberFormat('vi-VN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })
const moneyFmt = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 })

export const fmtQty = (n: any) => (n === null || n === undefined || n === '' ? '' : qtyFmt.format(Number(n)))
export const fmtMoney = (n: any) => (n === null || n === undefined || n === '' ? '' : moneyFmt.format(Number(n)))
export const fmtDate = (d: any) => (d ? dayjs(d).format('DD/MM/YYYY') : '')
export const fmtDateTime = (d: any) => (d ? dayjs(d).format('DD/MM/YYYY HH:mm') : '')
export const fmtPct = (n: any) => (n === null || n === undefined || isNaN(n) ? '—' : qtyFmt.format(Math.round(Number(n) * 10) / 10) + '%')
export const toISO = (d: any) => (d ? dayjs(d).format('YYYY-MM-DD') : null)

/**
 * Đọc số gõ tay / dán từ Excel theo kiểu Việt Nam (v3.4 – một nơi, ô nhập và nhập Excel dùng chung):
 *   12,5 → 12.5 · 12.5 → 12.5 · 1.200 → 1200 · 1.200,5 → 1200.5 · 1.250.000 → 1250000. Không phải số → null.
 */
export function parseNum(v: any): number | null {
  if (typeof v === 'number') return isFinite(v) ? v : null
  let s = v === null || v === undefined ? '' : String(v).replace(/\s/g, '')
  if (!s) return null
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.')            // có dấu phẩy: phẩy là thập phân, chấm là nghìn
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '')        // 1.250.000
  const n = Number(s)
  return isNaN(n) ? null : n
}

// Đọc số tiền bằng chữ (dùng cho phiếu thu / chi)
const DIGITS = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín']
function readTriple(n: number, full: boolean): string {
  const h = Math.floor(n / 100), t = Math.floor((n % 100) / 10), u = n % 10
  const out: string[] = []
  if (full || h > 0) out.push(DIGITS[h] + ' trăm')
  if (t > 1) out.push(DIGITS[t] + ' mươi')
  else if (t === 1) out.push('mười')
  else if ((full || h > 0) && u > 0) out.push('lẻ')
  if (u > 0) {
    if (u === 1 && t > 1) out.push('mốt')
    else if (u === 5 && t > 0) out.push('lăm')
    else if (u === 4 && t > 1) out.push('tư')
    else out.push(DIGITS[u])
  }
  return out.join(' ')
}
export function moneyToWords(amount: number): string {
  let n = Math.round(Math.abs(Number(amount) || 0))
  if (n === 0) return 'Không đồng'
  const units = ['', ' nghìn', ' triệu', ' tỷ']
  const groups: number[] = []
  while (n > 0) { groups.push(n % 1000); n = Math.floor(n / 1000) }
  const parts: string[] = []
  for (let i = groups.length - 1; i >= 0; i--) {
    const g = groups[i]
    if (g === 0) continue
    const unit = units[i % 4] + (i >= 4 ? ' tỷ'.repeat(Math.floor(i / 4)) : '')
    parts.push(readTriple(g, i < groups.length - 1) + unit)
  }
  const s = parts.join(' ').replace(/\s+/g, ' ').trim()
  return s.charAt(0).toUpperCase() + s.slice(1) + ' đồng'
}
