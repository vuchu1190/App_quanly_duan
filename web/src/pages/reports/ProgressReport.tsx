import { useMemo, useState } from 'react'
import { Alert, Progress, Select, Typography } from 'antd'
import dayjs from 'dayjs'
import { ReportKeys } from '../../hotkeys'
import { useApp, useLookups } from '../../context'
import { DataTable, ExcelButton, NoProject, PageHeader, ZoneSelect } from '../../components'
import { fmtDate, fmtPct, fmtQty } from '../../lib/format'
import { levelName } from '../../lib/tree'
import { pctColor, projectBuildPct, useProgress } from '../../lib/progress'

// Tiến độ thi công dạng cây: vị trí (nhiều cấp) → hạng mục. % của vị trí cộng dồn cả nhánh con.
export default function ProgressReport() {
  const [showFilter, setShowFilter] = useState(true)   // F5 hiện / ẩn bộ lọc (v3.0)
  const { projectId, project } = useApp()
  const { zones, workItems, items, units, userName, tree, zoneById } = useLookups()
  const { data, err } = useProgress(projectId, zones, workItems, items, units)
  const [zone, setZone] = useState<string>()
  const [open, setOpen] = useState<number>(() => Number(localStorage.getItem('progress-open') ?? 1))
  const D = Math.max(1, tree.maxDepth)

  const wiRow = (w: any) => {
    const x = data?.[w.zone_id]?.wi[w.id] || ({} as any)
    return { key: 'w' + w.id, label: `◆ ${w.code} – ${w.name}`, wi: w, design: Number(w.design_qty) || null, unit: w.unit, build: x.build ?? 0, qty: x.qty ?? null, date: x.date ?? null, by: x.by ?? null, supply: x.supply ?? null }
  }
  const { rows, keys } = useMemo(() => {
    const keys: string[] = []
    if (!data) return { rows: [], keys }
    const mk = (z: any): any => {
      if (tree.depth(z.id) < open) keys.push('z' + z.id)
      const p = data[z.id]
      const children = [...tree.children(z.id).filter((c) => c.active).map(mk), ...tree.wiOf(z.id).filter((w) => w.active).map(wiRow)]
      return { key: 'z' + z.id, label: `${z.code} – ${z.name}`, isZone: true, build: p?.build ?? null, supply: p?.supply ?? null, date: p?.lastDate ?? null, children: children.length ? children : undefined }
    }
    const start = zone ? [zoneById(zone)] : tree.roots.filter((z) => z.active)
    return { rows: start.filter(Boolean).map(mk), keys }
  }, [data, tree, zone, open])

  // Excel: mỗi hạng mục một dòng, cột theo từng cấp vị trí
  const flat = useMemo(() => !data ? [] : workItems.filter((w) => w.active && (!zone || tree.subtree(zone).has(w.zone_id))).map((w) => ({ ...wiRow(w), lv: tree.chain(w.zone_id).map((z) => z.name) })), [data, workItems, tree, zone])

  if (!projectId) return <NoProject />
  const all = projectBuildPct(workItems, data)
  const stale = (d: string | null) => !d || dayjs().diff(dayjs(d), 'day') > 7
  const bar = (v: number | null) => v === null ? '—' : <Progress percent={Math.min(100, v)} size="small" strokeColor={pctColor(v)} format={() => fmtPct(v)} style={{ width: 140, margin: 0 }} />
  return (
    <div className="panel">
      <PageHeader title="Tiến độ thi công" sub={<>Cả dự án: <b>{fmtPct(all)}</b>. % của vị trí = trung bình có trọng số theo KL thiết kế của mọi hạng mục bên dưới, chỉ tính hạng mục đơn vị m²; hạng mục chưa cập nhật tính 0%. Ngày tô đỏ: quá 7 ngày chưa cập nhật.</>} extra={
        <ExcelButton name={`tien-do-thi-cong-${project?.code}`} rows={flat} cols={[
          ...Array.from({ length: D }, (_, i) => ({ title: levelName(project, i), value: (r: any) => r.lv[i] ?? '' })),
          { title: 'Mã hạng mục', value: (r) => r.wi.code }, { title: 'Hạng mục', value: (r) => r.wi.name }, { title: 'ĐVT', value: (r) => r.wi.unit },
          { title: 'KL thiết kế', value: (r) => r.design }, { title: 'KL lũy kế', value: (r) => r.qty === null ? null : Number(r.qty) },
          { title: '% thi công', value: (r) => Math.round(r.build * 10) / 10 }, { title: 'Ngày cập nhật', value: (r) => fmtDate(r.date) },
          { title: 'Người cập nhật', value: (r) => userName(r.by) }, { title: '% cấp hàng (VT chính)', value: (r) => r.supply === null ? null : Math.round(r.supply * 10) / 10 }]} />} />
      {err && <Alert type="error" message={err} />}
      <ReportKeys showFilter={showFilter} setShowFilter={setShowFilter} />
      {showFilter && <div className="filters">
        <ZoneSelect value={zone} onChange={setZone} style={{ width: 240 }} placeholder="Vị trí (gồm vị trí con)" />
        <Select value={Math.min(open, D)} style={{ width: 200 }} prefix="Mở đến:" onChange={(v) => { localStorage.setItem('progress-open', String(v)); setOpen(v) }}
          options={[...Array.from({ length: D }, (_, i) => ({ value: i, label: levelName(project, i) })), { value: D, label: 'Hạng mục' }]} />
      </div>}
      <DataTable id="progress" rowKey="key" size="small" loading={!data} dataSource={rows} pagination={false} key={open + ':' + (zone || '') + ':' + rows.length}
        expandable={{ defaultExpandedRowKeys: keys }}
        columns={[
          { title: 'Vị trí / hạng mục', dataIndex: 'label', width: 300, render: (v: any, r: any) => r.isZone ? <b>{v}</b> : v },
          { title: 'KL thiết kế', key: 'design', align: 'right', width: 120, sortValue: (r: any) => r.design, render: (_: any, r: any) => r.design ? `${fmtQty(r.design)} ${r.unit}` : '' },
          { title: 'KL lũy kế', key: 'qty', align: 'right', width: 110, sortValue: (r: any) => r.qty === null ? null : Number(r.qty), render: (_: any, r: any) => r.isZone || r.qty === null ? '' : fmtQty(r.qty) },
          { title: '% thi công', dataIndex: 'build', width: 170, render: (v: any) => bar(v) },
          { title: 'Cập nhật', dataIndex: 'date', width: 120, render: (v: any) => <Typography.Text type={stale(v) ? 'danger' : undefined}>{v ? fmtDate(v) : 'Chưa cập nhật'}</Typography.Text> },
          { title: 'Người cập nhật', key: 'by', width: 140, sortValue: (r: any) => userName(r.by), render: (_: any, r: any) => r.isZone ? '' : userName(r.by) },
          { title: '% cấp hàng', dataIndex: 'supply', width: 170, render: (v: any) => bar(v) },
        ]} />
    </div>
  )
}
