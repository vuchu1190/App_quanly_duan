// Năm tài chính (v3.0) – chỉ Quản trị tạo / xóa / chuyển năm. Năm = năm dương lịch.
// Số dư tự chuyển: tồn kho, tồn quỹ cộng dồn từ phiếu đầu tiên nên đầu năm mới luôn = cuối năm cũ.
// "Chuyển năm" = tạo năm sau (nếu chưa có) + khóa sổ 12 tháng năm cũ của mọi dự án.
import { useEffect, useState } from 'react'
import { Alert, App as AntApp, Table, Tag } from 'antd'
import { useApp } from '../../context'
import { PageHeader } from '../../components'
import { fmtDateTime } from '../../lib/format'
import { rpc, sb, q } from '../../lib/supabase'
import { HotkeyBar, ROW_SELECTED_BG, RowKeyHint, useRowKeys } from '../../hotkeys'

export default function FiscalYears() {
  const { isAdmin, years, year, setYear, reload } = useApp()
  const { message, modal } = AntApp.useApp()
  const [rows, setRows] = useState<any[]>([])
  const [sel, setSel] = useState<number>(year)
  const load = async () => {
    const [fy, locks] = await Promise.all([q(sb.from('fiscal_years').select('*').order('year', { ascending: false })), q(sb.from('period_locks').select('month, locked'))])
    setRows(fy.map((r: any) => ({ ...r, id: r.year, locked: locks.filter((l: any) => l.locked && l.month.startsWith(String(r.year))).length })))
  }
  useEffect(() => { load().catch((e) => message.error(e.message)) }, [years.length])
  const done = async (msg: string) => { message.success(msg); await reload(); await load() }
  const run = (title: string, content: string, fn: () => Promise<any>, msg: string) => modal.confirm({
    title, content, okText: 'Đồng ý', cancelText: 'Thôi',
    onOk: async () => { try { await fn(); await done(msg) } catch (e: any) { message.error(e.message) } },
  })
  const lo = years[0], hi = years[years.length - 1]
  const create = (y: number) => run(`Tạo năm tài chính ${y}?`, `Sau khi tạo, phiếu ngày trong năm ${y} mới lập được.`, () => rpc('fiscal_year_create', { p_year: y }), `Đã tạo năm ${y}`)
  const del = (y: number) => run(`Xóa năm tài chính ${y}?`, 'Chỉ xóa được năm đầu / năm cuối chưa có phiếu, PO, tiến độ nào.', () => rpc('fiscal_year_delete', { p_year: y }), `Đã xóa năm ${y}`)
  const carry = (y: number) => run(`Chuyển năm ${y} → ${y + 1}?`,
    `Tạo năm ${y + 1} (nếu chưa có) và khóa sổ 12 tháng năm ${y} của mọi dự án. Tồn kho, tồn quỹ cuối năm ${y} tự thành số đầu năm ${y + 1}. Năm ${y} còn phiếu Nháp thì phải ghi sổ hoặc xóa trước. Cần sửa lại tháng nào thì mở khóa ở Khóa sổ (ghi lý do).`,
    () => rpc('fiscal_year_carry', { p_year: y }), `Đã chuyển sang năm ${y + 1}`)
  useRowKeys(rows, sel, { select: (r) => setSel(r.year), open: (r) => setYear(r.year) })
  const cur = rows.find((r) => r.year === sel)

  return (
    <div className="panel">
      <PageHeader title="Năm tài chính" sub="Năm tài chính = năm dương lịch (01/01 – 31/12). Phiếu, PO chỉ lập được trong năm đã tạo. Chọn năm làm việc ở ô năm trên cùng (hoặc Enter ở dòng năm)." />
      <HotkeyBar list actions={[
        { k: 'F1', run: cur && (() => setYear(cur.year)), label: 'Làm việc năm này', hint: 'Chọn năm làm việc' },
        { k: 'F4', run: isAdmin && hi && (() => create(hi + 1)), label: hi ? `Tạo năm ${hi + 1}` : 'Tạo năm', primary: true },
        { k: 'F5', run: isAdmin && lo && (() => create(lo - 1)), label: lo ? `Tạo năm cũ ${lo - 1}` : 'Tạo năm cũ' },
        { k: 'F8', run: isAdmin && cur && [lo, hi].includes(cur.year) && years.length > 1 && (() => del(cur.year)), danger: true, hint: 'Chỉ xóa được năm đầu / năm cuối chưa có dữ liệu' },
        { k: 'F10', run: isAdmin && cur && (() => carry(cur.year)), label: cur ? `Chuyển năm ${cur.year} → ${cur.year + 1}` : 'Chuyển năm', hint: 'Tạo năm sau + khóa sổ 12 tháng năm đang chọn' },
      ]} />
      {!isAdmin && <Alert type="info" showIcon style={{ marginBottom: 12 }} message="Chỉ Quản trị tạo, xóa, chuyển năm tài chính." />}
      <Table rowKey="id" size="small" dataSource={rows} pagination={false} style={{ maxWidth: 720 }}
        onRow={(r: any) => ({ onClick: () => setSel(r.year), onDoubleClick: () => setYear(r.year), style: { cursor: 'pointer', background: r.year === sel ? ROW_SELECTED_BG : undefined } })}
        columns={[
          { title: 'Năm', dataIndex: 'year', render: (v) => <b>{v}</b> },
          { title: 'Làm việc', render: (_, r: any) => r.year === year && <Tag color="green">Đang chọn</Tag> },
          { title: 'Tháng đã khóa sổ', dataIndex: 'locked', render: (v) => v ? `${v} lượt (theo dự án)` : '–' },
          { title: 'Tạo lúc', dataIndex: 'created_at', render: fmtDateTime },
        ]} />
      <RowKeyHint>Enter: làm việc năm này</RowKeyHint>
    </div>
  )
}
