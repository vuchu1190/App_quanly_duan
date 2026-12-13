import { useEffect, useMemo, useState } from 'react'
import { App as AntApp, Button, Card, DatePicker, Form, Input, InputNumber, Modal, Popconfirm, Progress, Space, Typography } from 'antd'
import dayjs from 'dayjs'
import { useApp, useLookups } from '../../context'
import { DataTable, ImageField, NoProject, PageHeader, Thumbs, WiPicker, ZoneSelect } from '../../components'
import { fmtDate, fmtDateTime, fmtPct, fmtQty, numFormatter, numParser, toISO } from '../../lib/format'
import { pctColor } from '../../lib/progress'
import { fetchAll, q, sb } from '../../lib/supabase'

// Cập nhật tiến độ thi công: chọn phân khu → hạng mục → nhập KL lũy kế (hoặc %) → ảnh → Gửi.
// Không cần duyệt. Chỉ huy trưởng sửa / xóa được, mọi thay đổi vào nhật ký.
export default function ProgressUpdate() {
  const { projectId, perm, session } = useApp()
  const { wiById, userName, tree } = useLookups()
  const { message } = AntApp.useApp()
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

  useEffect(() => {
    if (!projectId) return
    fetchAll(() => {
      let x = sb.from('progress_updates').select('*').eq('project_id', projectId).order('date', { ascending: false }).order('created_at', { ascending: false })
      return x
    }).then(setRows).catch((e) => message.error(e.message))
  }, [projectId, tick])
  // Lọc theo nhánh vị trí (gồm cả vị trí con)
  const shown = useMemo(() => { if (!filterZone) return rows; const s = tree.subtree(filterZone); return rows.filter((r) => s.has(r.zone_id)) }, [rows, filterZone, tree])

  const wi = wiId ? wiById(wiId) : null
  const hasDesign = Number(wi?.design_qty || 0) > 0
  const last = useMemo(() => rows.find((r) => r.work_item_id === wiId), [rows, wiId])
  const preview = hasDesign && qty !== undefined && qty !== null ? (Number(qty) / Number(wi.design_qty)) * 100 : null

  const submit = async () => {
    const v = await form.validateFields()
    setBusy(true)
    try {
      await q(sb.from('progress_updates').insert({
        project_id: projectId, zone_id: v.zone_id, work_item_id: v.work_item_id, date: toISO(v.date),
        qty_done: hasDesign ? v.qty_done : null, pct: hasDesign ? null : v.pct, note: v.note || null, images: v.images || [],
      }))
      message.success('Đã cập nhật tiến độ')
      form.setFieldsValue({ work_item_id: undefined, qty_done: undefined, pct: undefined, note: undefined, images: [] })
      setTick((t) => t + 1)
    } catch (e: any) { message.error(e.message) } finally { setBusy(false) }
  }

  const del = async (r: any) => {
    try { await q(sb.from('progress_updates').delete().eq('id', r.id)); message.success('Đã xóa'); setTick((t) => t + 1) } catch (e: any) { message.error(e.message) }
  }

  if (!projectId) return <NoProject />
  return (
    <div>
      {maker && (
        <Card size="small" title="Cập nhật tiến độ thi công" style={{ maxWidth: 560, marginBottom: 12 }}>
          <Form form={form} layout="vertical" initialValues={{ date: dayjs(), images: [] }} onFinish={submit}>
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
                  <InputNumber min={0} style={{ width: '100%' }} inputMode="decimal" formatter={numFormatter} parser={numParser} />
                </Form.Item>
              : <Form.Item name="pct" label="% hoàn thành lũy kế" rules={[{ required: true, message: 'Nhập %' }]}>
                  <InputNumber min={0} max={100} style={{ width: '100%' }} inputMode="decimal" addonAfter="%" />
                </Form.Item>)}
            <Form.Item name="date" label="Ngày" rules={[{ required: true }]}>
              <DatePicker format="DD/MM/YYYY" style={{ width: '100%' }} disabledDate={(d) => d.isAfter(dayjs().endOf('day'))} />
            </Form.Item>
            <Form.Item name="images" label="Ảnh hiện trường (không bắt buộc, đính sau được)">
              <ImageField folder={projectId} max={10} />
            </Form.Item>
            <Form.Item name="note" label="Ghi chú"><Input.TextArea rows={2} /></Form.Item>
            <Button type="primary" htmlType="submit" block size="large" loading={busy}>Gửi</Button>
          </Form>
        </Card>
      )}
      <div className="panel">
        <PageHeader title="Lịch sử cập nhật tiến độ" sub="Mới nhất trước. Chỉ huy trưởng sửa / xóa được." extra={<ZoneSelect value={filterZone} onChange={setFilterZone} />} />
        <DataTable id="progress-history" rowKey="id" size="small" dataSource={shown} scroll={{ x: true }} pagination={{ pageSize: 30, hideOnSinglePage: true }}
          columns={[
            { title: 'Ngày', dataIndex: 'date', render: fmtDate, width: 96 },
            { title: 'Vị trí', key: 'zone', width: 220, sortValue: (r: any) => tree.path(r.zone_id), render: (_: any, r: any) => tree.path(r.zone_id) },
            { title: 'Hạng mục', key: 'wi', sortValue: (r: any) => wiById(r.work_item_id)?.name, render: (_: any, r: any) => wiById(r.work_item_id)?.name },
            { title: 'KL lũy kế', key: 'qty', align: 'right', sortValue: (r: any) => r.qty_done === null ? null : Number(r.qty_done), render: (_: any, r: any) => r.qty_done === null ? '—' : `${fmtQty(r.qty_done)} ${wiById(r.work_item_id)?.unit || ''}` },
            { title: '%', width: 150, render: (_, r) => <Progress percent={Math.min(100, Number(r.pct))} size="small" strokeColor={pctColor(Number(r.pct))} format={() => fmtPct(r.pct)} /> },
            { title: 'Ảnh', render: (_, r) => <Thumbs paths={r.images} /> },
            { title: 'Ghi chú', dataIndex: 'note' },
            { title: 'Người nhập', render: (_, r) => <span title={fmtDateTime(r.created_at)}>{userName(r.created_by)}</span> },
            { title: '', width: 150, render: (_, r) => <Space size={4}>
              {(cht || r.created_by === uid) && <Button size="small" onClick={() => setEdit(r)}>{cht ? 'Sửa' : 'Thêm ảnh'}</Button>}
              {cht && <Popconfirm title="Xóa lần cập nhật này?" onConfirm={() => del(r)}><Button size="small" danger>Xóa</Button></Popconfirm>}
            </Space> },
          ]} />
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
          ? <Form.Item name="qty_done" label={`KL lũy kế (${wi?.unit})`} rules={[{ required: true }]}><InputNumber min={0} style={{ width: '100%' }} formatter={numFormatter} parser={numParser} /></Form.Item>
          : <Form.Item name="pct" label="% hoàn thành" rules={[{ required: true }]}><InputNumber min={0} max={100} style={{ width: '100%' }} addonAfter="%" /></Form.Item>}
        <Form.Item name="date" label="Ngày" rules={[{ required: true }]}><DatePicker format="DD/MM/YYYY" style={{ width: '100%' }} /></Form.Item>
        <Form.Item name="note" label="Ghi chú"><Input.TextArea rows={2} /></Form.Item>
      </Form>
      <Typography.Text>Ảnh</Typography.Text>
      <ImageField value={imgs} onChange={setImgs} folder={r.project_id} disabled={!full} appendTo={full ? undefined : { table: 'progress_updates', id: r.id }} />
    </Modal>
  )
}
