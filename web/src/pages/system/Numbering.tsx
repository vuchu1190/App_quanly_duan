// Hệ thống › Đánh số phiếu: quy tắc số phiếu kho (Tháng + Ký hiệu + Số thứ tự) và đánh lại số sau khi xóa phiếu.
// Quy tắc thật nằm ở DB (fmt_stock_no, stock_no, renumber_stock – migration 011); màn hình này chỉ sửa cấu hình và xem trước.
import { useEffect, useState } from 'react'
import { App as AntApp, Alert, Button, DatePicker, Input, Select, Table, Tag, Typography } from 'antd'
import dayjs from 'dayjs'
import { useApp } from '../../context'
import { NoProject, PageHeader, StatusTag } from '../../components'
import { HotkeyBar } from '../../hotkeys'
import { STOCK_TYPES } from '../../lib/constants'
import { fmtDate } from '../../lib/format'
import { rpc, sb, q } from '../../lib/supabase'

type Settings = { month_fmt: string; sep: string; digits: number; codes: Record<string, string> }
const MONTH_FMT: Record<string, (d: dayjs.Dayjs) => string> = { 'MM.YY': (d) => d.format('MM.YY'), MMYY: (d) => d.format('MMYY'), YYMM: (d) => d.format('YYMM') }
// Giống hệt fmt_stock_no ở DB – chỉ để xem ví dụ
const fmtNo = (s: Settings, type: string, d: dayjs.Dayjs, n: number) => MONTH_FMT[s.month_fmt](d) + s.sep + (s.codes[type] || type) + s.sep + String(n).padStart(s.digits, '0')
const CODE_OK = /^[A-Za-z0-9]{1,6}$/

export default function Numbering() {
  const { projectId, project, perm } = useApp()
  const { message, modal } = AntApp.useApp()
  const canEdit = perm('system', 'edit')
  const [s, setS] = useState<Settings | null>(null)
  const [saved, setSaved] = useState<Settings | null>(null)
  const [month, setMonth] = useState(dayjs().startOf('month'))
  const [type, setType] = useState('NK')
  const [preview, setPreview] = useState<any[] | null>(null)
  const [busy, setBusy] = useState(false)

  const load = () => q(sb.from('numbering_settings').select('*').eq('id', 1).single()).then((x) => { setS(x); setSaved(x) }).catch((e) => message.error(e.message))
  useEffect(() => { load() }, [])
  useEffect(() => { setPreview(null) }, [month, type, projectId])

  const dirty = JSON.stringify(s) !== JSON.stringify(saved)
  const bad = s ? Object.values(s.codes).some((c) => !CODE_OK.test(c)) : false
  const saveRule = async () => {
    if (!s || !dirty) return
    if (bad) { message.error('Ký hiệu chỉ gồm chữ và số, 1–6 ký tự'); return }
    try { await q(sb.from('numbering_settings').update({ month_fmt: s.month_fmt, sep: s.sep, digits: s.digits, codes: s.codes }).eq('id', 1)); message.success('Đã ghi quy tắc. Phiếu ghi sổ từ nay dùng mẫu mới'); load() }
    catch (e: any) { message.error(e.message) }
  }
  const run = async (apply: boolean) => {
    setBusy(true)
    try { setPreview(await rpc('renumber_stock', { p_project: projectId, p_month: month.format('YYYY-MM-DD'), p_type: type, p_apply: apply })); if (apply) message.success('Đã đánh lại số') }
    catch (e: any) { message.error(e.message) } finally { setBusy(false) }
  }
  const changes = (preview || []).filter((r) => r.old_no !== r.new_no)
  const askApply = () => modal.confirm({
    title: `Đánh lại số ${changes.length} phiếu ${STOCK_TYPES[type].short} tháng ${month.format('MM/YYYY')}?`, okText: 'Đánh lại số', cancelText: 'Thôi', width: 520,
    content: <>Số cũ được lưu trong lịch sử phiếu và Nhật ký. Phiếu giấy đã in mang số cũ sẽ khác số trên app.</>,
    onOk: () => run(true),
  })

  if (!perm('system', 'view')) return null
  if (!s) return null
  return (
    <div className="panel">
      <PageHeader title="Đánh số phiếu" sub="Hệ thống · Áp dụng cho phiếu kho. PO, phiếu CCDC, phiếu thu chi giữ cách đánh số cũ." />
      <HotkeyBar actions={[
        { k: 'F3', show: true, run: canEdit && dirty && saveRule, primary: true, label: 'Ghi quy tắc', hint: canEdit ? '' : 'Cần quyền Sửa ở Hệ thống' },
        { k: 'F5', run: projectId && (() => run(false)), label: 'Xem trước đánh lại số' },
      ]} />

      <Typography.Title level={5} style={{ marginTop: 4 }}>1. Quy tắc: Tháng + Ký hiệu + Số thứ tự</Typography.Title>
      <div className="filters">
        <label>Kiểu tháng <Select disabled={!canEdit} value={s.month_fmt} style={{ width: 150 }} onChange={(v) => setS({ ...s, month_fmt: v })}
          options={Object.keys(MONTH_FMT).map((k) => ({ value: k, label: `${k} (${MONTH_FMT[k](dayjs())})` }))} /></label>
        <label>Dấu nối <Select disabled={!canEdit} value={s.sep} style={{ width: 150 }} onChange={(v) => setS({ ...s, sep: v })}
          options={[{ value: '-', label: 'Gạch ngang -' }, { value: '/', label: 'Gạch chéo /' }, { value: '.', label: 'Dấu chấm .' }]} /></label>
        <label>Số chữ số <Select disabled={!canEdit} value={s.digits} style={{ width: 110 }} onChange={(v) => setS({ ...s, digits: v })}
          options={[{ value: 3, label: '3 (001)' }, { value: 4, label: '4 (0001)' }]} /></label>
        <Typography.Text type="secondary">Số thứ tự đếm lại từ đầu mỗi tháng, mỗi dự án, mỗi loại phiếu.</Typography.Text>
      </div>
      <Table rowKey="k" size="small" pagination={false} style={{ maxWidth: 760 }} dataSource={Object.keys(STOCK_TYPES).map((k) => ({ k }))} columns={[
        { title: 'Loại phiếu', render: (_, r) => STOCK_TYPES[r.k].label },
        { title: 'Ký hiệu (sửa được)', width: 170, render: (_, r) => <Input disabled={!canEdit} value={s.codes[r.k] ?? r.k} maxLength={6} style={{ width: 110, fontWeight: 600 }}
          status={CODE_OK.test(s.codes[r.k] ?? r.k) ? undefined : 'error'} onChange={(e) => setS({ ...s, codes: { ...s.codes, [r.k]: e.target.value.toUpperCase().replace(/\s/g, '') } })} /> },
        { title: 'Ví dụ', width: 180, render: (_, r) => <b style={{ color: '#2a6d38' }}>{fmtNo(s, r.k, dayjs(), 1)}</b> },
      ]} />
      {dirty && <Alert style={{ margin: '8px 0', maxWidth: 760 }} type="warning" showIcon message="Có thay đổi chưa ghi – bấm F3. Phiếu đã có số giữ nguyên, trừ khi bấm Đánh lại số." />}

      <Typography.Title level={5} style={{ marginTop: 20 }}>2. Đánh lại số (sau khi xóa phiếu)</Typography.Title>
      {!projectId ? <NoProject /> : <>
        <div className="filters" style={{ alignItems: 'center' }}>
          <span>Dự án <b>{project?.code}</b></span>
          <DatePicker picker="month" format="MM/YYYY" value={month} allowClear={false} onChange={(v) => v && setMonth(v.startOf('month'))} />
          <Select value={type} style={{ width: 200 }} onChange={setType} options={Object.entries(STOCK_TYPES).map(([value, t]) => ({ value, label: t.label }))} />
          <Button loading={busy} onClick={() => run(false)}>Xem trước</Button>
          <Button type="primary" danger disabled={!canEdit || !changes.length} loading={busy} onClick={askApply}>Đánh lại số ({changes.length})</Button>
        </div>
        <Alert style={{ marginBottom: 8, maxWidth: 760 }} type="info" showIcon message="Chỉ đánh lại được tháng chưa khóa sổ. Xếp theo ngày chứng từ, rồi đến lúc ghi sổ. Phiếu Nháp chưa có số nên không tính." />
        {preview && <Table rowKey="id" size="small" pagination={false} style={{ maxWidth: 760 }} dataSource={preview} locale={{ emptyText: 'Tháng này chưa có phiếu loại này' }} columns={[
          { title: 'Ngày CT', dataIndex: 'date', render: fmtDate },
          { title: 'Trạng thái', dataIndex: 'status', render: (v) => <StatusTag status={v} /> },
          { title: 'Số hiện tại', dataIndex: 'old_no' },
          { title: 'Số mới', dataIndex: 'new_no', render: (v) => <b>{v}</b> },
          { title: '', render: (_, r) => r.old_no === r.new_no ? <Tag>Giữ nguyên</Tag> : <Tag color="gold">Đổi số</Tag> },
        ]} />}
      </>}
    </div>
  )
}
