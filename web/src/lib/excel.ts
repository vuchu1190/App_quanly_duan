export type XCol = { title: string; key?: string; value?: (r: any) => any }

// Xuất bảng ra file Excel (.xlsx). Chỉ ghi file, không đọc file từ ngoài.
export async function exportExcel(fileName: string, cols: XCol[], rows: any[], sheet = 'Dữ liệu') {
  const XLSX = await import('xlsx')      // chỉ tải bộ ghi Excel khi bấm nút (v3.6)
  const data = rows.map((r) => {
    const o: Record<string, any> = {}
    cols.forEach((c) => { o[c.title] = c.value ? c.value(r) : r[c.key!] })
    return o
  })
  const ws = XLSX.utils.json_to_sheet(data, { header: cols.map((c) => c.title) })
  ws['!cols'] = cols.map((c) => ({ wch: Math.max(10, c.title.length + 2) }))
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, sheet.slice(0, 31))
  XLSX.writeFile(wb, fileName.endsWith('.xlsx') ? fileName : fileName + '.xlsx')
}
