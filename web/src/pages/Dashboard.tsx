import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Card, Col, List, Progress, Row, Statistic, Typography } from 'antd'
import dayjs from 'dayjs'
import { useApp, useLookups } from '../context'
import { NoProject, StatusTag } from '../components'
import { BackupReminder } from './system/Backup'
import { STOCK_TYPES, ASSET_TYPES, CASH_TYPES } from '../lib/constants'
import { fmtDate, fmtMoney, fmtPct, fmtQty } from '../lib/format'
import { fetchAll, sb, q } from '../lib/supabase'
import { pctColor, projectBuildPct, useProgress } from '../lib/progress'

const staleN = (data: any) => !data ? '…' : Object.values(data).filter((z: any) => z.direct > 0 && (!z.lastDate || dayjs().diff(dayjs(z.lastDate), 'day') > 7)).length

// "Dự án hôm nay ổn không?" trả lời trong 10 giây
export default function Dashboard() {
  const { projectId, project, perm, session, isAdmin } = useApp()
  const approver = perm('stock', 'edit') || perm('asset', 'edit') || perm('cash', 'edit')   // phiếu Chờ duyệt cũ (nếu còn)
  const { itemById, units, wiById, zones, workItems, items, tree } = useLookups()
  const prog = useProgress(projectId, zones, workItems, items, units)
  const nav = useNavigate()
  const [d, setD] = useState<any>(null)
  const seeCash = perm('cash', 'view')

  useEffect(() => {
    if (!projectId || !units.length) return
    const uid = session!.user.id
    const m0 = dayjs().startOf('month').format('YYYY-MM-DD'), pm0 = dayjs().subtract(1, 'month').startOf('month').format('YYYY-MM-DD')
    ;(async () => {
      const [pl, mv, sv, av, cv, assets, bal] = await Promise.all([
        fetchAll(() => sb.from('po_line_progress').select('*').eq('project_id', projectId).neq('po_status', 'draft')),
        fetchAll(() => sb.from('stock_moves').select('type, qty, item_id, date').eq('project_id', projectId).in('type', ['NK', 'XH']).gte('date', pm0)),
        q(sb.from('stock_vouchers').select('id, no, type, status, created_by, reject_reason, date').eq('project_id', projectId).or('status.eq.pending,and(status.eq.draft,reject_reason.not.is.null)')),
        q(sb.from('asset_vouchers').select('id, no, type, status, created_by, reject_reason, date').eq('project_id', projectId).or('status.eq.pending,and(status.eq.draft,reject_reason.not.is.null)')),
        seeCash ? q(sb.from('cash_vouchers').select('id, no, type, status, created_by, reject_reason, date, amount').eq('project_id', projectId).or('status.eq.pending,and(status.eq.draft,reject_reason.not.is.null)')) : Promise.resolve([]),
        q(sb.from('assets').select('status, original_value').eq('project_id', projectId).neq('status', 'THANH_LY')),
        seeCash ? q(sb.from('cash_balance').select('balance').eq('project_id', projectId)) : Promise.resolve([]),
      ])
      const m2 = units.find((u) => u.code === 'm2')?.id
      const main = pl.filter((l: any) => { const it = itemById(l.item_id); return it?.category === 'CHINH' && it?.unit_id === m2 })
      const poQty = main.reduce((s: number, l: any) => s + Number(l.qty), 0), sup = main.reduce((s: number, l: any) => s + Number(l.supplied), 0)
      const rate = (from: string, to?: string) => { const r = mv.filter((x: any) => x.date >= from && (!to || x.date < to)); const nk = r.filter((x: any) => x.type === 'NK').reduce((s: number, x: any) => s + Number(x.qty), 0); const xh = r.filter((x: any) => x.type === 'XH').reduce((s: number, x: any) => s + Number(x.qty), 0); return nk ? (xh / nk) * 100 : null }
      const today = dayjs().format('YYYY-MM-DD')
      const slow = pl.filter((l: any) => l.need_date && l.need_date < today && Number(l.supplied) < Number(l.qty))
        .map((l: any) => ({ ...l, pct: Number(l.qty) ? (Number(l.supplied) / Number(l.qty)) * 100 : 0 })).sort((a: any, b: any) => a.pct - b.pct).slice(0, 5)
      const tag = (kind: string) => (x: any) => ({ ...x, kind })
      const all = [...sv.map(tag('stock')), ...av.map(tag('asset')), ...cv.map(tag('cash'))]
      setD({
        supplyPct: poQty ? (sup / poQty) * 100 : null, rateNow: rate(m0), ratePrev: rate(pm0, m0),
        pending: all.filter((x) => x.status === 'pending'), rejected: all.filter((x) => x.status === 'draft' && x.created_by === uid),
        assetsN: assets.length, assetsVal: assets.reduce((s: number, a: any) => s + Number(a.original_value), 0), broken: assets.filter((a: any) => ['HONG', 'MAT'].includes(a.status)).length,
        balance: Number(bal[0]?.balance || 0), slow,
      })
    })()
  }, [projectId, units.length])

  if (!projectId) return isAdmin ? <Typography.Paragraph style={{ padding: 24 }}>Chưa có dự án. Vào <a onClick={() => nav('/catalog/projects')}>Danh mục → Dự án</a> để tạo dự án đầu tiên.</Typography.Paragraph> : <NoProject />
  if (!d) return <Card loading />
  const link = (x: any) => (x.kind === 'stock' ? '/stock/' : x.kind === 'asset' ? '/assets/vouchers/' : '/cash/') + x.id
  const label = (x: any) => (x.kind === 'stock' ? STOCK_TYPES[x.type].short : x.kind === 'asset' ? ASSET_TYPES[x.type].label : CASH_TYPES[x.type]?.label ?? 'Phiếu quỹ')
  const myPending = approver ? d.pending : d.pending.filter((x: any) => x.created_by === session!.user.id)
  return (
    <div>
      <BackupReminder />
      <Typography.Title level={4} style={{ marginTop: 0 }}>{project.name}</Typography.Title>
      <Row gutter={[12, 12]}>
        <Col xs={12} md={8} xl={4}><Card size="small" hoverable onClick={() => nav('/reports/supply')}><Statistic title="% cấp vật tư (VT chính, m²)" value={fmtPct(d.supplyPct)} /></Card></Col>
        <Col xs={12} md={8} xl={4}><Card size="small" hoverable onClick={() => nav('/reports/progress')}><Statistic title="% thi công (cả dự án)" value={fmtPct(projectBuildPct(workItems, prog.data))} styles={{ content: { color: pctColor(projectBuildPct(workItems, prog.data)) } }} />
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>{staleN(prog.data)} vị trí quá 7 ngày chưa cập nhật</Typography.Text></Card></Col>
        <Col xs={12} md={8} xl={4}><Card size="small" hoverable onClick={() => nav('/reports/return-cancel')}><Statistic title="Tỷ lệ hủy tháng này" value={fmtPct(d.rateNow)} />
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>Tháng trước: {fmtPct(d.ratePrev)}</Typography.Text></Card></Col>
        <Col xs={12} md={8} xl={4}><Card size="small"><Statistic title={approver ? 'Phiếu chờ xử lý' : 'Phiếu của tôi chờ xử lý'} value={myPending.length} /></Card></Col>
        {seeCash && <Col xs={12} md={8} xl={4}><Card size="small" hoverable onClick={() => nav('/reports/cash')}><Statistic title="Tồn quỹ hiện tại" value={fmtMoney(d.balance)} suffix="đ" /></Card></Col>}
        <Col xs={12} md={8} xl={4}><Card size="small" hoverable onClick={() => nav('/assets')}><Statistic title="CCDC / tài sản ở dự án" value={d.assetsN} suffix="thẻ" />
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>{fmtMoney(d.assetsVal)} đ · {d.broken} hỏng / mất</Typography.Text></Card></Col>
      </Row>
      <Row gutter={[12, 12]} style={{ marginTop: 12 }}>
        <Col xs={24} lg={12}>
          <Card size="small" title="5 vật tư cấp chậm nhất (đã quá ngày cần hàng)">
            <List size="small" dataSource={d.slow} locale={{ emptyText: 'Không có dòng PO nào trễ' }} renderItem={(l: any) => (
              <List.Item onClick={() => nav('/po/' + l.po_id)} style={{ cursor: 'pointer' }}>
                <div style={{ width: '100%' }}>
                  <div>{itemById(l.item_id)?.name} · {tree.path(l.zone_id)} · {wiById(l.work_item_id)?.name} <Typography.Text type="danger">(cần {fmtDate(l.need_date)})</Typography.Text></div>
                  <Progress percent={Math.round(l.pct)} size="small" format={() => `${fmtQty(l.supplied)}/${fmtQty(l.qty)}`} />
                </div>
              </List.Item>)} />
          </Card>
        </Col>
        <Col xs={24} lg={12}>
          <Card size="small" title="Việc cần làm">
            <List size="small" dataSource={[...(approver ? d.pending : []), ...d.rejected]} locale={{ emptyText: 'Không có việc tồn' }} renderItem={(x: any) => (
              <List.Item onClick={() => nav(link(x))} style={{ cursor: 'pointer' }}>
                <span>{label(x)} {x.no} · {fmtDate(x.date)}</span>
                {x.status === 'pending' ? <StatusTag status="pending" /> : <Typography.Text type="danger">Bị trả lại: {x.reject_reason}</Typography.Text>}
              </List.Item>)} />
          </Card>
        </Col>
      </Row>
    </div>
  )
}
