import { useMemo, useState } from 'react'
import { App as AntApp, Button, DatePicker, Form, Input, Modal, Popconfirm, Space, Typography } from 'antd'
import dayjs from 'dayjs'
import { outsideYear, useApp, useLookups, yearDefaultDate } from '../../context'
import { HotkeyBar, ROW_SELECTED_BG, RowKeyHint, focusFirst, useRowKeys, useSingleFlight, useShowFilter } from '../../hotkeys'
import { DataTable, ImageField, NoProject, NumInput, PageHeader, Thumbs, WiPicker, ZoneSelect, PctBar } from '../../components'
import { fmtDate, fmtDateTime, fmtPct, fmtQty, toISO } from '../../lib/format'
import { pctColor } from '../../lib/progress'
import { fetchAll, q, sb } from '../../lib/supabase'
import { useRecent } from '../../lib/recent'
import { useLoad } from '../../lib/load'

// Cập nhật tiến độ thi công: chọn phân khu → hạng mục → nhập KL lũy kế (hoặc %) → ảnh → Gửi.
// Không cần duyệt. Chỉ huy trưởng sửa / xóa được, mọi thay đổi vào nhật ký.
export default function ProgressUpdate() {
  const { projectId, perm, session, year } = useApp()
  const { wiById, userName, tree } = useLookups()
  const { message, modal } = AntApp.useApp()
  const [sel, setSel] = useState<any>(null)
  const [showFilter, setShowFilter] = useShowFilter()
  const [form] = Form.useForm()
  const wiId = Form.useWatch('work_item_id', form)
  const qty = Form.useWatch('qty_done', form)
  const [rows, setRows] = useState<any[]>([])
  const [busy, setBusy] = useState(false)
  const [edit, setEdit] = useState<any>(null)
  const [tick, setTick] = useState(0)
  const [filterZone, setFilterZone] = useState<string>()
  const maker = perm('progress', 'edit')
  const cht = perm('progress', 'delete')     // sửa / xóa lần cập nhật đã nhập
  const uid = session?.user.id

  const load = useLoad(projectId && (() => fetchAll(() => sb.from('progress_updates').select('*').eq('project_id', projectId).order('date', { ascending: false }).order('created_at', { ascending: false }).order('id'))),
    [projectId, tick], setRows)
  // Lọc theo nhánh vị trí (gồm cả vị trí con)
  const shown = useMemo(() => { if (!filterZone) return rows; const s = tree.subtree(filterZone); return rows.filter((r) => s.has(r.zone_id)) }, [rows, filterZone, tree])

  // v3.0 phím tắt: ↑ ↓ chọn lần cập nhật · Enter / F2 sửa · F3 gửi · F4 lần cập nhật mới · F5 lọc · F8 xóa
  const canEditRow = (r: any) => !!r && (cht || r.created_by === uid)
  useRowKeys(shown, sel?.id, { select: setSel, open: (r) => canEditRow(r) && setEdit(r) })
  const newUpdate = () => { form.resetFields(); form.setFieldsValue({ date: yearDefaultDate(year), images: [] }); focusFirst('.progress-form') }
  const askDel = (r: any) => modal.confirm({ title: 'Xóa lần cập nhật này?', okText: 'Xóa', okButtonProps: { danger: true }, cancelText: 'Thôi', onOk: () => del(r) })
  const wi = wiId ? wiById(wiId) : null
  const hasDesign = Number(wi?.design_qty || 0) > 0
  const last = useMemo(() => rows.find((r) => r.work_item_id === wiId), [rows, wiId])
  const preview = hasDesign && qty !== undefined && qty !== null ? (Number(qty) / Number(wi.design_qty)) * 100 : null

  const once = useSingleFlight()
  const recWi = useRecent('wi')
  const submit = () => once(doSubmit)
  const doSubmit = async () => {
    let v: any
    try { v = await form.validateFields() } catch { return }
    setBusy(true)
    try {
      await q(sb.from('progress_updates').insert({
        project_id: projectId, zone_id: v.zone_id, work_item_id: v.work_item_id, date: toISO(v.date),
        qty_done: hasDesign ? v.qty_done : null, pct: hasDesign ? null : v.pct, note: v.note || null, images: v.images || [],
      }))
      message.success('Đã cập nhật tiến độ'); recWi.remember([v.work_item_id])
      form.setFieldsValue({ work_item_id: undefined, qty_done: undefined, pct: undefined, note: undefined, images: [] })
      setTick((t) => t + 1)
    } catch (e: any) { message.error(e.message) } finally { setBusy(false) }
  }

  const del = async (r: any) => {
    try { await q(sb.from('progress_updates').delete().eq('id', r.id)); message.success('Đã xóa'); setTick((t) => t + 1) } catch (e: any) { message.error(e.message) }
  }

  if (!projectId) return <NoProject />
  return (
    <div className="panel">
      <PageHeader title="Cập nhật tiến độ" sub="Nhập khối lượng lũy kế đã làm xong của từng hạng mục" />
      <HotkeyBar list actions={[
        { k: 'F2', run: canEditRow(sel) && (() => setEdit(sel)), hint: cht ? 'Sửa lần cập nhật đang chọn' : 'Thêm ảnh cho lần cập nhật của mình' },
        { k: 'F3', run: maker && submit, primary: true, desk: true, label: 'Gửi cập nhật', loading: busy },
        { k: 'F4', run: maker && newUpdate, hint: 'Xóa trắng ô nhập để cập nhật hạng mục khác' },
        { k: 'F5', run: () => setShowFilter((x) => !x), label: showFilter ? 'Ẩn lọc' : 'Lọc' },
        { k: 'F8', run: cht && sel && (() => askDel(sel)), danger: true, hint: 'Xóa lần cập nhật đang chọn (cần tích Xóa ở Tiến độ)' },
      ]} />
      <div className={maker ? 'two-col' : undefined}>
      {maker && (
        <section className="card"><h2 style={{ marginBottom: 16 }}>Lần cập nhật mới</h2>
          <Form form={form} layout="vertical" className="progress-form" initialValues={{ date: yearDefaultDate(year), images: [] }} onFinish={submit}>
            <Form.Item name="zone_id" hidden><Input /></Form.Item>
            <Form.Item name="work_item_id" label="Vị trí – Hạng mục" rules={[{ required: true, message: 'Chọn hạng mục' }]}>
              <WiPicker style={{ width: '100%' }} onChange={(w, x) => form.setFieldsValue({ work_item_id: w, zone_id: x?.zone_id })} />
            </Form.Item>
            {wi && <Typography.Paragraph type="secondary" style={{ marginTop: -8 }}>
              KL thiết kế: {hasDesign ? `${fmtQty(wi.design_qty)} ${wi.unit}` : 'chưa có (nhập % tay)'}
              {last && <> · Lần trước {fmtDate(last.date)}: {last.qty_done !== null ? `${fmtQty(last.qty_done)} ${wi.unit} = ` : ''}{fmtPct(last.pct)}</>}
            </Typography.Paragraph>}
            {wi && (hasDesign
              ? <Form.Item name="qty_done" label={`Khối lượng lũy kế đã làm xong (${wi.unit})`} rules={[{ required: true, message: 'Nhập khối lượng' },
                  { validator: (_, v) => (last?.qty_done !== null && last?.qty_done !== undefined && v < Number(last.qty_done) ? Promise.reject(new Error(`Nhỏ hơn lần trước (${fmtQty(last.qty_done)}). Đây là số lũy kế, không phải số làm thêm.`)) : Promise.resolve()), warningOnly: true }]}
                  extra={preview !== null ? <span style={{ color: pctColor(preview) }}>= {fmtPct(preview)}{preview > 100 ? ' (vượt KL thiết kế)' : ''}</span> : 'Số lũy kế từ đầu, không phải số làm thêm hôm nay'}>
                  <NumInput min={0} style={{ width: '100%' }} inputMode="decimal" />
                </Form.Item>
              : <Form.Item name="pct" label="% hoàn thành lũy kế" rules={[{ required: true, message: 'Nhập %' }]}>
                  <NumInput min={0} max={100} style={{ width: '100%' }} inputMode="decimal" addonAfter="%" />
                </Form.Item>)}
            <Form.Item name="date" label="Ngày" rules={[{ required: true }]}>
              <DatePicker format="DD/MM/YYYY" style={{ width: '100%' }} disabledDate={(d) => d.isAfter(dayjs().endOf('day')) || outsideYear(year)(d)} />
            </Form.Item>
            <Form.Item name="images" label="Ảnh hiện trường (không bắt buộc, đính sau được)">
              <ImageField folder={projectId} max={10} />
            </Form.Item>
            <Form.Item name="note" label="Ghi chú"><Input.TextArea rows={2} /></Form.Item>
            <Button className="m-only" type="primary" htmlType="submit" block size="large" loading={busy} style={{ justifyContent: 'center' }}>Gửi cập nhật</Button>
          </Form>
        </section>
      )}
      <div className="panel">
        <div className="between" style={{ alignItems: 'center' }}><h2 className="block-title">Lịch sử cập nhật</h2>{showFilter && <ZoneSelect value={filterZone} onChange={setFilterZone} placeholder="Mọi vị trí" />}</div>
        <DataTable id="progress-history" load={load} rowKey="id" size="small" dataSource={shown} onRow={(r: any) => ({ onClick: () => setSel(r), onDoubleClick: () => canEditRow(r) && setEdit(r), style: { cursor: 'pointer', background: r.id === sel?.id ? ROW_SELECTED_BG : undefined } })} scroll={{ x: true }} pagination={{ pageSize: 30, hideOnSinglePage: true }}
          columns={[
            { title: 'Ngày', dataIndex: 'date', render: fmtDate, width: 96 },
            { title: 'Vị trí', key: 'zone', width: 220, sortValue: (r: any) => tree.path(r.zone_id), render: (_: any, r: any) => tree.path(r.zone_id) },
            { title: 'Hạng mục', key: 'wi', sortValue: (r: any) => wiById(r.work_item_id)?.name, render: (_: any, r: any) => wiById(r.work_item_id)?.name },
            { title: 'KL lũy kế', key: 'qty', align: 'right', sortValue: (r: any) => r.qty_done === null ? null : Number(r.qty_done), render: (_: any, r: any) => r.qty_done === null ? '—' : `${fmtQty(r.qty_done)} ${wiById(r.work_item_id)?.unit || ''}` },
            { title: '%', width: 150, render: (_, r) => <PctBar v={Number(r.pct)} /> },
            { title: 'Ảnh', render: (_, r) => <Thumbs paths={r.images} /> },
            { title: 'Ghi chú', dataIndex: 'note' },
            { title: 'Người nhập', render: (_, r) => <span title={fmtDateTime(r.created_at)}>{userName(r.created_by)}</span> },
            { title: '', width: 150, render: (_, r) => <Space size={4}>
              {(cht || r.created_by === uid) && <Button size="small" onClick={() => setEdit(r)}>{cht ? 'Sửa' : 'Thêm ảnh'}</Button>}
              {cht && <Popconfirm title="Xóa lần cập nhật này?" onConfirm={() => del(r)}><Button size="small" danger>Xóa</Button></Popconfirm>}
            </Space> },
          ]} />
        <RowKeyHint />
      </div>
      </div>
      {edit && <EditModal r={edit} full={cht} onClose={(ok) => { setEdit(null); if (ok) setTick((t) => t + 1) }} />}
    </div>
  )
}

function EditModal({ r, full, onClose }: { r: any; full: boolean; onClose: (ok?: boolean) => void }) {
  const { wiById } = useLookups()
  const { message } = AntApp.useApp()
  const [form] = Form.useForm()
  const [busy, setBusy] = useState(false)
  const wi = wiById(r.work_item_id)
  const hasDesign = Number(wi?.design_qty || 0) > 0
  const [imgs, setImgs] = useState<string[]>(r.images || [])
  const save = async () => {
    if (!full) return onClose(true)
    const v = await form.validateFields()
    setBusy(true)
    try {
      await q(sb.from('progress_updates').update({ date: toISO(v.date), qty_done: hasDesign ? v.qty_done : null, pct: hasDesign ? null : v.pct, note: v.note || null, images: imgs }).eq('id', r.id))
      message.success('Đã lưu'); onClose(true)
    } catch (e: any) { message.error(e.message) } finally { setBusy(false) }
  }
  return (
    <Modal open title={`${full ? 'Sửa' : 'Thêm ảnh'}: ${wi?.name || ''} ngày ${fmtDate(r.date)}`} onCancel={() => onClose(!full)} onOk={save} confirmLoading={busy} okText={full ? 'Lưu' : 'Xong'} cancelButtonProps={{ style: full ? undefined : { display: 'none' } }}>
      <Form form={form} layout="vertical" disabled={!full} initialValues={{ date: dayjs(r.date), qty_done: r.qty_done === null ? undefined : Number(r.qty_done), pct: Number(r.pct), note: r.note }}>
        {hasDesign
          ? <Form.Item name="qty_done" label={`KL lũy kế (${wi?.unit})`} rules={[{ required: true }]}><NumInput min={0} style={{ width: '100%' }} /></Form.Item>
          : <Form.Item name="pct" label="% hoàn thành" rules={[{ required: true }]}><NumInput min={0} max={100} style={{ width: '100%' }} addonAfter="%" /></Form.Item>}
        <Form.Item name="date" label="Ngày" rules={[{ required: true }]}><DatePicker format="DD/MM/YYYY" style={{ width: '100%' }} /></Form.Item>
        <Form.Item name="note" label="Ghi chú"><Input.TextArea rows={2} /></Form.Item>
      </Form>
      <Typography.Text>Ảnh</Typography.Text>
      <ImageField value={imgs} onChange={setImgs} folder={r.project_id} disabled={!full} appendTo={full ? undefined : { table: 'progress_updates', id: r.id }} />
    </Modal>
  )
}
