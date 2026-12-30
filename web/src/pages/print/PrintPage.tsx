import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { Button, Spin } from 'antd'
import dayjs from 'dayjs'
import { useApp, useLookups } from '../../context'
import { PO_TYPES, STOCK_TYPES } from '../../lib/constants'
import { fmtDate, fmtMoney, fmtQty, moneyToWords } from '../../lib/format'
import { sb, q } from '../../lib/supabase'

// Mẫu in theo Thông tư 99/2025/TT-BTC: 01-VT, 02-VT, 01-TT, 02-TT. Kế toán xác nhận mẫu trước khi dùng chính thức.
const COMPANY = (import.meta.env.VITE_COMPANY_NAME as string) || 'Công ty CP Đá Granite & Marble tự nhiên Thiên Sơn'
const css = `
.sheet { width: 190mm; margin: 0 auto; padding: 10mm 0; font-family: 'Times New Roman', serif; font-size: 13px; color: #000; background: #fff; }
.sheet table.lines { width: 100%; border-collapse: collapse; margin: 8px 0; }
.sheet table.lines th, .sheet table.lines td { border: 1px solid #000; padding: 3px 5px; }
.sheet .r { text-align: right; } .sheet .c { text-align: center; }
.sheet .top { display: flex; justify-content: space-between; }
.sheet h2 { text-align: center; margin: 12px 0 2px; font-size: 18px; }
.sheet .sign { display: flex; justify-content: space-between; text-align: center; margin-top: 16px; }
.sheet .sign div { flex: 1; } .sheet .sign i { font-size: 11px; }
.sheet p { margin: 3px 0; }
@media print { @page { size: A4; margin: 10mm; } .sheet { padding: 0; } }
`

export default function PrintPage() {
  const { kind, id } = useParams()
  const { allProjects } = useApp()
  const lk = useLookups()
  const [doc, setDoc] = useState<any>(null)

  useEffect(() => {
    (async () => {
      if (kind === 'stock') {
        const v = await q(sb.from('stock_vouchers').select('*, pos(no)').eq('id', id).single())
        const lines = await q(sb.from('stock_lines').select('*').eq('voucher_id', id).order('sort'))
        setDoc({ v, lines })
      } else if (kind === 'cash') {
        setDoc({ v: await q(sb.from('cash_vouchers').select('*').eq('id', id).single()) })
      } else if (kind === 'po') {
        const v = await q(sb.from('pos').select('*').eq('id', id).single())
        setDoc({ v, lines: await q(sb.from('po_lines').select('*').eq('po_id', id).order('sort')) })
      }
    })()
  }, [kind, id])

  if (!doc || !lk.ready) return <div style={{ padding: 40, textAlign: 'center' }}><Spin /></div>
  const p = allProjects.find((x) => x.id === doc.v.project_id)
  const d = dayjs(doc.v.date)
  const dateLine = `Ngày ${d.format('DD')} tháng ${d.format('MM')} năm ${d.format('YYYY')}`
  const head = (form: string) => (
    <div className="top">
      <div><p><b>Đơn vị:</b> {COMPANY}</p><p><b>Bộ phận:</b> Ban chỉ huy {p?.code} – {p?.name}</p></div>
      <div className="c"><p><b>Mẫu số {form}</b></p><p><i>(Ban hành theo Thông tư số 99/2025/TT-BTC<br />của Bộ trưởng Bộ Tài chính)</i></p></div>
    </div>
  )
  const signs = (titles: string[]) => (
    <><p className="r" style={{ marginTop: 12 }}><i>{dateLine}</i></p>
      <div className="sign">{titles.map((t) => <div key={t}><b>{t}</b><br /><i>(Ký, họ tên)</i><div style={{ height: 60 }} /></div>)}</div></>
  )
  let body: any = null

  if (kind === 'stock') {
    const v = doc.v, t = STOCK_TYPES[v.type], isIn = t.form === '01-VT'
    const crew = lk.crews.find((c) => c.id === v.crew_id)?.name
    const reason = v.type === 'XH' ? lk.reasons.find((r) => r.id === v.cancel_reason_id)?.name : v.reason
    const total = doc.lines.reduce((s: number, l: any) => s + Number(l.qty), 0)
    body = <>
      {head(t.form)}
      <h2>{isIn ? 'PHIẾU NHẬP KHO' : 'PHIẾU XUẤT KHO'}</h2>
      <p className="c"><i>{dateLine}</i> &nbsp; Số: <b>{v.no || '(chưa ghi sổ)'}</b></p>
      <p className="c">({t.label} – {t.flow})</p>
      {isIn ? <>
        <p>- Họ và tên người giao: {v.deliverer || (v.type === 'TL' ? crew : '')}</p>
        <p>- Theo {v.type === 'NK' ? [v.pos?.no ? `PO số ${v.pos.no}` : 'nhập ngoài PO', v.central_no && `phiếu xuất Tổng kho số ${v.central_no}`].filter(Boolean).join(', ') : v.type === 'TL' ? `tổ đội ${crew} trả lại` : 'tồn đầu kỳ'}</p>
        <p>- Nhập tại kho: {lk.warehouses.find((w) => w.id === v.warehouse_id)?.name}</p>
      </> : <>
        <p>- Họ và tên người nhận hàng: {v.receiver || crew || ''}</p>
        <p>- Lý do xuất kho: {v.type === 'XK' ? `Xuất thi công cho ${crew}` : v.type === 'TT' ? `Trả Kho tổng – ${reason ?? ''}` : `Xuất hủy – ${reason ?? ''}`}</p>
        <p>- Xuất tại kho: {lk.warehouses.find((w) => w.id === v.warehouse_id)?.name}</p>
      </>}
      {v.description && <p>- Diễn giải: {v.description}</p>}
      <table className="lines">
        <thead><tr><th rowSpan={2}>STT</th><th rowSpan={2}>Tên, nhãn hiệu, quy cách, phẩm chất vật tư</th><th rowSpan={2}>Mã số</th><th rowSpan={2}>ĐVT</th>
          <th colSpan={2}>Số lượng</th><th rowSpan={2}>Đơn giá</th><th rowSpan={2}>Thành tiền</th></tr>
          <tr><th>{isIn ? 'Theo chứng từ' : 'Yêu cầu'}</th><th>{isIn ? 'Thực nhập' : 'Thực xuất'}</th></tr></thead>
        <tbody>
          {doc.lines.map((l: any, i: number) => { const it = lk.itemById(l.item_id); const z = l.zone_id ? lk.tree.codePath(l.zone_id) : '', w = lk.wiById(l.work_item_id)
            return <tr key={l.id}><td className="c">{i + 1}</td><td>{it?.name}{it?.spec ? `, ${it.spec}` : ''}{z ? ` (${z}${w ? ' · ' + w.name : ''})` : ''}{l.note ? ` – ${l.note}` : ''}</td>
              <td>{it?.code}</td><td className="c">{lk.unitName(it?.unit_id)}</td><td className="r">{fmtQty(l.qty)}</td><td className="r">{fmtQty(l.qty)}</td><td></td><td></td></tr> })}
          <tr><td></td><td><b>Cộng</b></td><td></td><td></td><td className="r"><b>{fmtQty(total)}</b></td><td className="r"><b>{fmtQty(total)}</b></td><td></td><td></td></tr>
        </tbody>
      </table>
      <p>- Số chứng từ gốc kèm theo: {v.images?.length || 0}</p>
      {signs(isIn ? ['Người lập phiếu', 'Người giao hàng', 'Thủ kho', 'Kế toán trưởng'] : ['Người lập phiếu', 'Người nhận hàng', 'Thủ kho', 'Kế toán trưởng', 'Giám đốc'])}
    </>
  } else if (kind === 'cash') {
    const v = doc.v, thu = v.type !== 'PC'
    const cat = lk.expenseCats.find((c) => c.id === v.expense_category_id)?.name
    body = <>
      {head(thu ? '01-TT' : '02-TT')}
      <h2>{thu ? 'PHIẾU THU' : 'PHIẾU CHI'}</h2>
      <p className="c"><i>{dateLine}</i> &nbsp; Số: <b>{v.no || '(chưa ghi sổ)'}</b></p>
      <p style={{ marginTop: 10 }}>Họ và tên người {thu ? 'nộp' : 'nhận'} tiền: <b>{v.person}</b></p>
      <p>Lý do {thu ? 'nộp' : 'chi'}: {v.reason}{thu ? (v.source ? ` (${v.source})` : '') : (cat ? ` (${cat})` : '')}</p>
      <p>Số tiền: <b>{fmtMoney(v.amount)} đồng</b> &nbsp; (Viết bằng chữ): <i>{moneyToWords(v.amount)}</i></p>
      <p>Kèm theo: {v.images?.length || 0} chứng từ gốc.</p>
      {signs(thu ? ['Giám đốc', 'Kế toán trưởng', 'Người nộp tiền', 'Người lập phiếu', 'Thủ quỹ'] : ['Giám đốc', 'Kế toán trưởng', 'Thủ quỹ', 'Người lập phiếu', 'Người nhận tiền'])}
      <p style={{ marginTop: 8 }}>Đã {thu ? 'nhận' : 'nhận'} đủ số tiền (viết bằng chữ): ......................................................................</p>
    </>
  } else if (kind === 'po') {
    const v = doc.v
    body = <>
      <div className="top"><div><p><b>Đơn vị:</b> {COMPANY}</p><p><b>Dự án:</b> {p?.code} – {p?.name}</p></div><div className="c"><p><b>Gửi: {lk.warehouses.find((w) => w.id === v.source_wh_id)?.name}</b></p></div></div>
      <h2>ĐỀ NGHỊ CẤP VẬT TƯ (PO)</h2>
      <p className="c"><i>{dateLine}</i> &nbsp; Số: <b>{v.no}</b> &nbsp; Loại: {PO_TYPES[v.po_type]}</p>
      <p>Căn cứ: {v.basis}</p>{v.note && <p>Ghi chú: {v.note}</p>}
      <table className="lines">
        <thead><tr><th>STT</th><th>Vị trí</th><th>Hạng mục</th><th>Mã vật tư</th><th>Tên vật tư</th><th>ĐVT</th><th>Khối lượng</th><th>Ngày cần</th><th>Ghi chú</th></tr></thead>
        <tbody>{doc.lines.map((l: any, i: number) => { const it = lk.itemById(l.item_id); return <tr key={l.id}><td className="c">{i + 1}</td><td>{lk.tree.path(l.zone_id)}</td><td>{lk.wiById(l.work_item_id)?.name}</td>
          <td>{it?.code}</td><td>{it?.name}</td><td className="c">{lk.unitName(it?.unit_id)}</td><td className="r">{fmtQty(l.qty)}</td><td>{fmtDate(l.need_date)}</td><td>{l.note}</td></tr> })}</tbody>
      </table>
      {signs(['Người lập (QS)', 'Chỉ huy trưởng'])}
    </>
  }
  return (
    <div style={{ background: '#fff', minHeight: '100vh' }}>
      <style>{css}</style>
      <div className="no-print" style={{ padding: 8, textAlign: 'center', background: '#fafafa', borderBottom: '1px solid #eee' }}>
        <Button type="primary" onClick={() => window.print()}>In / Lưu PDF</Button> <span style={{ color: '#5a645d', marginLeft: 8 }}>Mẫu theo TT99, kế toán xác nhận trước khi dùng chính thức</span>
      </div>
      <div className="sheet">{body}</div>
    </div>
  )
}
