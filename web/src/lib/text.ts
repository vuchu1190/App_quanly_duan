// So khớp chữ dùng chung cho MỌI ô tìm kiếm, ô chọn (v3.6): không phân biệt hoa thường, dấu, thứ tự từ.
//   "da volakas" ra "Đá Volakas marble" · "12 hanh lang" ra "Đá lát sàn hành lang · Tầng 12"
export const norm = (s: any) => String(s ?? '').replace(/²/g, '2').replace(/³/g, '3').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[đĐ]/g, 'd').toLowerCase().replace(/\s+/g, ' ').trim()

/** text có đủ các từ trong query không (query trống = có). */
export const hit = (query: any, ...text: any[]) => { const t = norm(text.join(' ')); return norm(query).split(' ').every((w) => t.includes(w)) }

/** filterOption của Select / AutoComplete, filterTreeNode của TreeSelect. Mục có sẵn search (đã norm) thì dùng luôn cho nhanh. */
export const optFilter = (query: string, o: any) => {
  const t = o?.search ?? norm(o?.label ?? o?.title ?? o?.value)
  return norm(query).split(' ').every((w) => t.includes(w))
}
