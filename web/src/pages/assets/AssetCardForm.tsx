// Thẻ tài sản / CCDC – Tạo mới, Sửa (v2.4). Ghi qua hàm asset_save (kiểm tra quyền, số âm ở DB).
// "Người đang giữ" chỉ đổi qua Phiếu bàn giao; tình trạng khác (Trong kho, Sửa chữa, Hỏng, Mất, Thanh lý) chọn ở đây, có ghi Nhật ký.
import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Alert, App as AntApp, AutoComplete, Card, Col, DatePicker, Form, Input, InputNumber, Radio, Row, Select, Typography } from 'antd'
import dayjs from 'dayjs'
import { useApp, useLookups } from '../../context'
import { AuditFooter, ImageField, NoProject, NumInput, PageHeader, StatusTag } from '../../components'
import { EscHint, HotkeyBar, enterToNext, useEditMode } from '../../hotkeys'
import { ASSET_GROUPS, ASSET_KINDS, ASSET_MANUAL_STATUS, ASSET_STATUS } from '../../lib/constants'
import { fmtMoney, toISO } from '../../lib/format'
import { assetValue } from '../../lib/asset'
import { CatalogSelect } from '../../quickadd'
import { rpc, sb, q } from '../../lib/supabase'
import { optFilter } from '../../lib/text'
import { passLeave } from '../../lib/leave'

const dateFields = ['received_date', 'use_start_date', 'warranty_until']

export default function AssetCardForm() {
  const { id } = useParams()
  const back = useSearchParams()[0].get('back')   // mở từ Số dư đầu kỳ: Esc quay lại đó
  const isNew = id === 'new'
  const { projectId, projects, perm } = useApp()
  const { units } = useLookups()
  const { message } = AntApp.useApp()
  const nav = useNavigate()
  const [form] = Form.useForm()
  const [rec, setRec] = useState<any>(null)
  const [groups, setGroups] = useState<string[]>(ASSET_GROUPS)
  const [busy, setBusy] = useState(false)
  const canEdit = perm('asset', 'edit')
  // v2.6: Xem → F2 Sửa → F3 Ghi rồi về Xem; Esc về Sổ (đang sửa có thay đổi thì hỏi)
  const em = useEditMode({ isNew, draft: false, onExit: () => nav(back || '/assets') })
  const w = Form.useWatch([], form) || {}

  useEffect(() => {
    q(sb.from('assets').select('group_name').not('group_name', 'is', null)).then((r: any[]) =>
      setGroups([...new Set([...ASSET_GROUPS, ...r.map((x) => x.group_name)])])).catch(() => {})
    if (isNew) {
      const cai = units.find((u) => u.code === 'cai')?.id
      form.setFieldsValue({ kind: 'CCDC', qty: 1, unit_id: cai, project_id: projectId, status: 'TRONG_KHO', images: [], received_date: dayjs(), use_start_date: dayjs() })
      return
    }
    q(sb.from('assets').select('*').eq('id', id).single()).then((a: any) => {
      setRec(a)
      if (em.takeAutoEdit() && canEdit) em.startEdit()
      form.setFieldsValue({ ...a, project_id: a.project_id ?? 'central', ...Object.fromEntries(dateFields.map((k) => [k, a[k] ? dayjs(a[k]) : null])) })
    }).catch((e) => message.error(e.message))
  }, [id])

  // Đổi đơn giá / số lượng → nguyên giá = đơn giá × SL (làm tròn đồng); vẫn sửa tay được
  const onValues = (ch: any, all: any) => {
    em.setDirty()
    if (('unit_price' in ch || 'qty' in ch) && all.unit_price != null && all.qty != null) form.setFieldValue('original_value', Math.round(Number(all.unit_price) * Number(all.qty)))
  }
  const val = assetValue({ original_value: w.original_value, useful_months: w.useful_months, use_start_date: w.use_start_date ? toISO(w.use_start_date) : null, residual_value: rec?.residual_value ?? w.original_value })

  const statusOptions = useMemo(() => {
    const keys = [...new Set([...(rec ? [rec.status] : []), ...ASSET_MANUAL_STATUS])]
    return keys.map((k) => ({ value: k, label: ASSET_STATUS[k].text, disabled: !ASSET_MANUAL_STATUS.includes(k) && k !== rec?.status }))
  }, [rec])

  const save = async (next?: 'new' | 'list') => {
    let v: any
    try { v = await form.validateFields() } catch { return }
    const p = { ...v, project_id: v.project_id === 'central' ? null : v.project_id, images: v.images || [],
      ...Object.fromEntries(dateFields.map((k) => [k, v[k] ? toISO(v[k]) : null])) }
    setBusy(true)
    try {
      const rid = await rpc('asset_save', { p_id: isNew ? null : id, p })
      message.success('Đã ghi thẻ'); passLeave()
      if (next === 'new') { nav('/assets/card/new', { replace: true }); form.resetFields(); setRec(null) }
      else if (isNew) nav('/assets/card/' + rid + (back ? '?back=' + encodeURIComponent(back) : ''), { replace: true })
      else { em.stopEdit(); setRec(await q(sb.from('assets').select('*').eq('id', id).single())) }
    } catch (e: any) { message.error(e.message) } finally { setBusy(false) }
  }

  if (!projectId) return <NoProject />
  const dis = !canEdit || !em.editing
  const placeOptions = [...projects.map((p: any) => ({ value: p.id, label: `${p.code} – ${p.name}` })), { value: 'central', label: 'Tổng kho' }]
  return (
    <div className="panel">
      <PageHeader title={isNew ? 'Thẻ tài sản / CCDC mới' : `Thẻ ${rec?.code ?? ''}`} sub={<a onClick={() => nav('/assets')}>← Sổ tài sản & CCDC</a>}
        extra={rec && <StatusTag status={rec.status} map={ASSET_STATUS} />} />
      <HotkeyBar actions={[
        { k: 'F1', disabled: true, hint: em.editing ? 'Đang sửa' : 'Đang xem thẻ này' },
        { k: 'F2', run: !em.editing && canEdit && em.startEdit, hint: canEdit ? 'Sửa thẻ này' : 'Cần quyền Sửa ở CCDC & Tài sản' },
        { k: 'F3', run: em.editing && canEdit && (() => save()), primary: em.editing, loading: busy, hint: 'Ghi thẻ rồi về chế độ Xem' },
        { k: 'F4', run: !em.editing && canEdit && (() => nav('/assets/card/new')), hint: 'Thẻ mới' },
        { k: 'F5', disabled: true, hint: 'Dùng ở Sổ' },
        { k: 'F8', disabled: true, hint: 'Xóa ở Sổ (chỉ thẻ chưa có phiếu)' },
      ]} extra={<EscHint editing={em.editing} />} />
      {rec?.note?.startsWith('Chuyển từ danh mục') && <Alert type="warning" showIcon style={{ marginBottom: 12 }} message="Thẻ chuyển tự động từ danh mục cũ: nhập lại Số lượng, Nguyên giá, Nơi quản lý cho đúng." />}
      <div className="voucher-form" onKeyDownCapture={enterToNext()}>
        <Form form={form} layout="vertical" disabled={dis} onValuesChange={onValues}>
          <Card size="small" title="A. Thông tin chung" style={{ marginBottom: 12 }}>
            <Row gutter={12}>
              <Col xs={24} md={8}><Form.Item name="kind" label="Loại" rules={[{ required: true }]}>
                <Radio.Group options={Object.entries(ASSET_KINDS).map(([value, label]) => ({ value, label }))} /></Form.Item></Col>
              <Col xs={24} md={16}><Typography.Text type="secondary" style={{ fontSize: 12, display: 'block', marginTop: 30 }}>Gợi ý: nguyên giá từ 30 triệu đồng và dùng trên 1 năm → Tài sản cố định; còn lại → CCDC.</Typography.Text></Col>
              <Col xs={12} md={6}><Form.Item label="Mã"><Input value={rec?.code ?? '(tự sinh khi Ghi)'} disabled /></Form.Item></Col>
              <Col xs={24} md={18}><Form.Item name="name" label="Tên gọi" rules={[{ required: true, whitespace: true, message: 'Nhập tên gọi' }]}><Input /></Form.Item></Col>
              <Col xs={24} md={8}><Form.Item name="group_name" label="Nhóm"><AutoComplete options={groups.map((value) => ({ value }))} filterOption={optFilter} /></Form.Item></Col>
              <Col xs={12} md={8}><Form.Item name="unit_id" label="Đơn vị tính" rules={[{ required: true }]}>
                <CatalogSelect kind="units" disabled={!em.editing} /></Form.Item></Col>
              <Col xs={12} md={8}><Form.Item name="qty" label="Số lượng" rules={[{ required: true }]}><NumInput min={0} style={{ width: '100%' }} /></Form.Item></Col>
              <Col xs={24} md={8}><Form.Item name="brand_model" label="Nhãn hiệu / Model"><Input /></Form.Item></Col>
              <Col xs={24} md={8}><Form.Item name="serial" label="Số serial / số khung"><Input placeholder="Nhiều số: cách nhau dấu phẩy" /></Form.Item></Col>
              <Col xs={24} md={8}><Form.Item name="origin" label="Nước SX / Năm SX"><Input placeholder="Nhật Bản / 2026" /></Form.Item></Col>
              <Col xs={24}><Form.Item name="spec" label="Thông số kỹ thuật / quy cách"><Input /></Form.Item></Col>
            </Row>
          </Card>
          <Card size="small" title="B. Nguồn gốc & giá trị" style={{ marginBottom: 12 }}>
            <Row gutter={12}>
              <Col xs={12} md={8}><Form.Item name="received_date" label="Ngày ghi tăng"><DatePicker format="DD/MM/YYYY" style={{ width: '100%' }} /></Form.Item></Col>
              <Col xs={12} md={8}><Form.Item name="voucher_ref" label="Chứng từ gốc (số HĐ / PO)"><Input /></Form.Item></Col>
              <Col xs={24} md={8}><Form.Item name="supplier" label="Nhà cung cấp"><Input /></Form.Item></Col>
              <Col xs={12} md={8}><Form.Item name="unit_price" label="Đơn giá"><NumInput money min={0} style={{ width: '100%' }} /></Form.Item></Col>
              <Col xs={12} md={8}><Form.Item name="original_value" label="Nguyên giá (= đơn giá × SL)" rules={[{ required: true, message: 'Nhập nguyên giá (0 nếu chưa có)' }]}>
                <NumInput money min={0} style={{ width: '100%' }} /></Form.Item></Col>
              <Col xs={12} md={8}><Form.Item name="warranty_until" label="Hạn bảo hành"><DatePicker format="DD/MM/YYYY" style={{ width: '100%' }} /></Form.Item></Col>
              <Col xs={12} md={8}><Form.Item name="use_start_date" label="Ngày bắt đầu sử dụng"><DatePicker format="DD/MM/YYYY" style={{ width: '100%' }} /></Form.Item></Col>
              <Col xs={12} md={8}><Form.Item name="useful_months" label="Thời gian phân bổ (tháng)" tooltip="Để trống: giá trị còn lại do kế toán nhập tay">
                <InputNumber min={1} precision={0} style={{ width: '100%' }} /></Form.Item></Col>
              <Col xs={24} md={8}><Form.Item label="Phương pháp"><Input value={val.auto ? 'Đường thẳng (đều theo tháng)' : 'Nhập tay'} disabled /></Form.Item></Col>
              <Col xs={8}><Form.Item label="Phân bổ / tháng"><Input value={val.auto ? fmtMoney(val.monthly) : '—'} disabled style={{ textAlign: 'right' }} /></Form.Item></Col>
              <Col xs={8}><Form.Item label="Đã phân bổ lũy kế"><Input value={val.auto ? fmtMoney(val.used) : '—'} disabled style={{ textAlign: 'right' }} /></Form.Item></Col>
              <Col xs={8}><Form.Item label="Giá trị còn lại"><Input value={fmtMoney(Math.round(val.residual))} disabled style={{ textAlign: 'right', fontWeight: 600 }} /></Form.Item></Col>
            </Row>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>Ô xám do app tự tính, chỉ để theo dõi nội bộ – không thay sổ kế toán.</Typography.Text>
          </Card>
          <Card size="small" title="C. Quản lý & sử dụng" style={{ marginBottom: 12 }}>
            <Row gutter={12}>
              <Col xs={24} md={8}><Form.Item name="project_id" label="Nơi quản lý (dự án / Tổng kho)" rules={[{ required: true }]}>
                <Select options={placeOptions} disabled={dis || rec?.status === 'TREN_DUONG'} /></Form.Item></Col>
              <Col xs={24} md={8}><Form.Item name="location" label="Vị trí cụ thể"><Input placeholder="Kho dự án tầng hầm…" /></Form.Item></Col>
              <Col xs={24} md={8}><Form.Item name="status" label="Tình trạng" tooltip={'"Đang dùng" chỉ có khi Ghi phiếu bàn giao'}>
                <Select options={statusOptions} disabled={dis || rec?.status === 'TREN_DUONG'} /></Form.Item></Col>
              <Col xs={24}><Form.Item label="Người đang giữ"><Input value={rec?.holder || 'Chưa bàn giao'} disabled /></Form.Item>
                <Typography.Text type="secondary" style={{ fontSize: 12, display: 'block', marginTop: -16, marginBottom: 12 }}>Tự cập nhật khi Ghi phiếu bàn giao, không sửa tay.</Typography.Text></Col>
              <Col xs={24}><Form.Item name="note" label="Ghi chú"><Input.TextArea rows={2} /></Form.Item></Col>
              <Col xs={24}><Form.Item name="images" label="Hình ảnh (tối đa 6, ảnh đầu là ảnh đại diện)"><ImageField folder={projectId} max={6} disabled={dis} /></Form.Item></Col>
            </Row>
          </Card>
        </Form>
      </div>
      <AuditFooter r={rec} />
    </div>
  )
}
