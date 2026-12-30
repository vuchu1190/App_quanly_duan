import { useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Button, Card, Typography } from 'antd'
import dayjs from 'dayjs'
import { useApp, useLookups } from '../context'
import { LoadError, NoProject, PageHeader, Stats } from '../components'
import { useBackupDue } from './system/Backup'
import { STOCK_TYPES, ASSET_TYPES, CASH_TYPES } from '../lib/constants'
import { fmtDate, fmtMoney, fmtPct, fmtQty } from '../lib/format'
import { fetchAll, sb, q } from '../lib/supabase'
import { useLoad } from '../lib/load'
import { sumSupply } from '../lib/po'
import { projectBuildPct, useProgress } from '../lib/progress'

const staleN = (data: any) => !data ? 0 : Object.values(data).filter((z: any) => z.direct > 0 && (!z.lastDate || dayjs().diff(dayjs(z.lastDate), 'day') > 7)).length

// "Dự án hôm nay ổn không?" trả lời trong 10 giây
export default function Dashboard() {
  const { projectId, project, perm, isAdmin } = useApp()
  const { itemById, units, wiById, workItems, tree, userName } = useLookups()
  const prog = useProgress()
  const nav = useNavigate()
  const due = useBackupDue()
  const [raw, setRaw] = useState<any[] | null>(null)
  const seeCash = perm('cash', 'view')

  const m0 = dayjs().startOf('month').format('YYYY-MM-DD'), pm0 = dayjs().subtract(1, 'month').startOf('month').format('YYYY-MM-DD')
  const load = useLoad(projectId && (() => Promise.all([
    fetchAll(() => sb.from('stock_moves').select('line_id, type, qty, item_id, date').eq('project_id', projectId).in('type', ['NK', 'XH']).gte('date', pm0).order('line_id')),
    q(sb.from('stock_vouchers').select('id, no, type, status, created_by, date').eq('project_id', projectId).eq('status', 'draft')),
    q(sb.from('asset_vouchers').select('id, no, type, status, created_by, date').eq('project_id', projectId).eq('status', 'draft')),
    seeCash ? q(sb.from('cash_vouchers').select('id, no, type, status, created_by, date').eq('project_id', projectId).eq('status', 'draft')) : Promise.resolve([]),
    q(sb.from('assets').select('status, original_value').eq('project_id', projectId).neq('status', 'THANH_LY')),
    seeCash ? q(sb.from('cash_balance').select('balance').eq('project_id', projectId)) : Promise.resolve([]),
    perm('po', 'view') ? q(sb.from('pos').select('id, no, created_by, date').eq('project_id', projectId).eq('status', 'draft')) : Promise.resolve([]),
  ])), [projectId], setRaw)
  const d = useMemo(() => {
    if (!raw || !prog.lines || !units.length) return null
    const [mv, sv, av, cv, assets, bal, dpo] = raw, pl = prog.lines
    const m2 = units.find((u) => u.code === 'm2')?.id
    const main = pl.filter((l: any) => { const it = itemById(l.item_id); return it?.category === 'CHINH' && it?.unit_id === m2 })
    const rate = (from: string, to?: string) => { const r = mv.filter((x: any) => x.date >= from && (!to || x.date < to)); const nk = r.filter((x: any) => x.type === 'NK').reduce((s: number, x: any) => s + Number(x.qty), 0); const xh = r.filter((x: any) => x.type === 'XH').reduce((s: number, x: any) => s + Number(x.qty), 0); return nk ? (xh / nk) * 100 : null }
    const today = dayjs().format('YYYY-MM-DD')
    const slow = pl.filter((l: any) => l.need_date && l.need_date < today && Number(l.supplied) < Number(l.qty))
      .map((l: any) => ({ ...l, pct: Number(l.qty) ? (Number(l.supplied) / Number(l.qty)) * 100 : 0 })).sort((a: any, b: any) => a.pct - b.pct).slice(0, 5)
    const tag = (kind: string) => (x: any) => ({ ...x, kind })
    const all = [...sv.map(tag('stock')), ...av.map(tag('asset')), ...cv.map(tag('cash'))]
    return {
      supply: sumSupply(main), rateNow: rate(m0), ratePrev: rate(pm0, m0),
      nDraft: all.length, drafts: [...all, ...dpo.map(tag('po'))].sort((a: any, b: any) => a.date.localeCompare(b.date)),
      assetsN: assets.length, assetsVal: assets.reduce((s: number, a: any) => s + Number(a.original_value), 0), broken: assets.filter((a: any) => ['HONG', 'MAT'].includes(a.status)).length,
      balance: Number(bal[0]?.balance || 0), slow,
    }
  }, [raw, prog.lines, units, itemById])

  if (!projectId) return isAdmin ? <Typography.Paragraph style={{ padding: 24 }}>Chưa có dự án. Vào <a onClick={() => nav('/catalog/projects')}>Danh mục → Dự án</a> để tạo dự án đầu tiên.</Typography.Paragraph> : <NoProject />
  const failed = load.err ? load : prog.load.err ? prog.load : null
  if (failed) return <Card><LoadError load={failed} /></Card>
  if (!d) return <Card loading />
  const link = (x: any) => (x.kind === 'po' ? '/po/' : x.kind === 'stock' ? '/stock/' : x.kind === 'asset' ? '/assets/vouchers/' : '/cash/') + x.id
  const label = (x: any) => (x.kind === 'po' ? 'PO nháp' : x.kind === 'stock' ? STOCK_TYPES[x.type].label : x.kind === 'asset' ? 'Phiếu ' + ASSET_TYPES[x.type].label.toLowerCase() : CASH_TYPES[x.type]?.label ?? 'Phiếu quỹ')
  const build = projectBuildPct(workItems, prog.data), stale = staleN(prog.data)
  // Việc cần xử lý: xếp theo độ gấp. Mỗi việc một dòng, một nút.
  const todo: { key: string; title: ReactNode; note: ReactNode; to?: string; act?: string }[] = [
    ...d.slow.map((l: any) => ({ key: l.id, title: `${itemById(l.item_id)?.name}, ${wiById(l.work_item_id)?.name} ${tree.path(l.zone_id)}`, note: <>Trễ hẹn {fmtDate(l.need_date)}, mới cấp {fmtQty(l.supplied)}/{fmtQty(l.qty)}</>, to: '/po/' + l.po_id, act: 'Mở PO' })),
    ...d.drafts.slice(0, 8).map((x: any) => ({ key: x.id, title: x.kind === 'po' ? `PO nháp ${x.no}` : `${label(x)} chưa ghi sổ`, note: `${fmtDate(x.date)}, ${userName(x.created_by)}`, to: link(x), act: x.kind === 'po' ? 'Mở PO' : 'Mở phiếu' })),
    ...(stale > 0 ? [{ key: 'stale', title: 'Cập nhật tiến độ thi công', note: `${fmtQty(stale)} vị trí quá 7 ngày chưa cập nhật`, to: perm('progress', 'view') ? '/progress/update' : undefined, act: 'Cập nhật' }] : []),
    ...(due ? [{ key: 'backup', title: 'Lưu dữ liệu về máy tính', note: `${due.n} dự án, ${due.when}`, to: due.canSave ? '/system/data' : undefined, act: 'Lưu về PC' }] : []),
  ]
  const more = d.drafts.length - 8
  return (
    <div className="panel dash-page">
      <PageHeader title="Tổng quan dự án" sub={`${project.name}. Số liệu đến ${fmtDate(dayjs())}`} extra={perm('stock', 'edit') && <>
        <Button className="d-only" onClick={() => nav('/stock/new?type=NK')}>Nhập kho</Button><Button className="d-only" type="primary" onClick={() => nav('/stock/new?type=XK')}>Xuất thi công</Button></>} />
      <div className="dash">
        <div className="dash-main">
          <section className="card"><h2>Cấp vật tư chính</h2>
            <div style={{ marginTop: 14 }}><span className="big">{fmtPct(d.supply.pct)}</span><span className="sub">{fmtQty(d.supply.ok)} / {fmtQty(d.supply.qty)} m² theo PO</span></div>
            <div className="bar"><i style={{ width: Math.min(100, d.supply.pct ?? 0) + '%' }} /></div>
            <div className="between"><span>Còn thiếu <b>{fmtQty(d.supply.remain)} m²</b></span>{perm('report', 'view') && <Link to="/reports/supply">Xem tiến độ cấp hàng</Link>}</div>
          </section>
          <section className="card"><h2>Thi công cả dự án</h2>
            <div style={{ marginTop: 14 }}><span className="big">{fmtPct(build)}</span><span className="sub">theo khối lượng thiết kế</span></div>
            <div className="bar"><i style={{ width: Math.min(100, build ?? 0) + '%', minWidth: build ? 4 : 0 }} /></div>
            <div className="between">{stale > 0 ? <span className="warn-text"><b>{fmtQty(stale)} vị trí</b> quá 7 ngày chưa cập nhật</span> : <span>Các vị trí đều cập nhật trong 7 ngày</span>}{perm('report', 'view') && <Link to="/reports/progress">Xem tiến độ thi công</Link>}</div>
          </section>
        </div>
        <Stats items={[
          seeCash && { label: 'Tồn quỹ tiền mặt', value: `${fmtMoney(d.balance)} đ`, bad: d.balance < 0, to: '/cash' },
          { label: 'Tỷ lệ hủy tháng này', value: fmtPct(d.rateNow), note: `Tháng trước ${fmtPct(d.ratePrev)}`, to: perm('report', 'view') ? '/reports/return-cancel' : undefined },
          { label: 'Phiếu nháp chưa ghi sổ', value: d.nDraft, note: 'Chưa tính vào báo cáo' },
          { label: 'Tài sản, CCDC ở dự án', value: `${d.assetsN} thẻ`, note: `${fmtMoney(d.assetsVal)} đ, ${d.broken} hỏng hoặc mất`, to: perm('asset', 'view') ? '/assets' : undefined },
        ]} />
        <section className="card"><h2 style={{ marginBottom: 4 }}>Việc cần xử lý</h2>
          {todo.length ? <ul className="todo">{todo.map((t) => <li key={t.key}><div><div style={{ fontWeight: 500 }}>{t.title}</div><div className="sub">{t.note}</div></div>{t.to && <Link to={t.to}>{t.act}</Link>}</li>)}
            {more > 0 && <li><div className="sub">Còn {more} phiếu nháp khác, xem ở danh sách phiếu</div></li>}</ul>
            : <p className="sub" style={{ margin: '8px 0 0' }}>Không có việc nào đang chờ.</p>}
        </section>
      </div>
    </div>
  )
}
