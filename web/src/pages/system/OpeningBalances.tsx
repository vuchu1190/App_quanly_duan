// Số dư đầu kỳ của một dự án (v3.0): một màn hình, 3 tab. Mỗi tab mở đúng form có sẵn (DRY):
//  Tồn kho → Phiếu tồn đầu kỳ (phiếu kho loại DK) · Quỹ → phiếu quỹ loại DK · Tài sản & CCDC → thẻ ở Sổ.
// Nhập / ghi sổ: Quản trị hoặc người có tích Sửa ở Hệ thống (DB kiểm). Esc ở form quay lại màn này.
import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Alert, App as AntApp, Tabs, Typography } from 'antd'
import { useApp, useLookups } from '../../context'
import { DataTable, NoProject, PageHeader, StatusTag } from '../../components'
import { ASSET_KINDS, ASSET_STATUS } from '../../lib/constants'
import { assetValue } from '../../lib/asset'
import { fmtDate, fmtMoney } from '../../lib/format'
import { sb, q } from '../../lib/supabase'
import { HotkeyBar, ROW_SELECTED_BG, RowKeyHint, editUrl, useRowKeys } from '../../hotkeys'

// Form mở từ đây: Esc quay lại màn Số dư đầu kỳ
const back = (path: string) => path + (path.includes('?') ? '&' : '?') + 'back=' + encodeURIComponent('/system/opening')
type Tab = 'stock' | 'cash' | 'asset'

export default function OpeningBalances() {
  const { projectId, project, perm, isAdmin } = useApp()
  const { userName } = useLookups()
  const { message } = AntApp.useApp()
  const nav = useNavigate()
  const [sp, setSp] = useSearchParams()
  const tab = (sp.get('tab') as Tab) || 'stock'
  const [rows, setRows] = useState<any[]>([])
  const [sel, setSel] = useState<any>(null)
  const canEdit = isAdmin || perm('system', 'edit')

  useEffect(() => {
    if (!projectId) return
    setSel(null)
    const p = tab === 'stock' ? q(sb.from('stock_vouchers').select('*, stock_lines(qty)').eq('project_id', projectId).eq('type', 'DK').order('date'))
      : tab === 'cash' ? q(sb.from('cash_vouchers').select('*').eq('project_id', projectId).eq('type', 'DK').order('date'))
        : q(sb.from('assets').select('*').eq('project_id', projectId).order('code'))
    p.then(setRows).catch((e) => message.error(e.message))
  }, [projectId, tab])

  const open = (r: any, ed = false) => nav((ed ? editUrl : (x: string) => x)(back(tab === 'stock' ? `/stock/${r.id}` : tab === 'cash' ? `/cash/${r.id}` : `/assets/card/${r.id}`)))
  const create = () => nav(back(tab === 'stock' ? '/stock/new?type=DK' : tab === 'cash' ? '/cash/new?type=DK' : '/assets/card/new'))
  useRowKeys(rows, sel?.id, { select: setSel, open })

  const cols: any[] = tab === 'asset' ? [
    { title: 'Mã', dataIndex: 'code' }, { title: 'Tên', dataIndex: 'name' }, { title: 'Loại', dataIndex: 'kind', render: (v: string) => ASSET_KINDS[v] },
    { title: 'Nguyên giá', dataIndex: 'original_value', align: 'right', render: fmtMoney },
    { title: 'Giá trị còn lại', align: 'right', render: (_: any, r: any) => fmtMoney(assetValue(r).residual) },
    { title: 'Tình trạng', dataIndex: 'status', render: (v: string) => <StatusTag status={v} map={ASSET_STATUS} /> },
  ] : [
    { title: 'Số phiếu', dataIndex: 'no', render: (v: string) => v || '(Nháp)' }, { title: 'Ngày', dataIndex: 'date', render: fmtDate },
    tab === 'stock'
      ? { title: 'Số dòng vật tư', render: (_: any, r: any) => r.stock_lines?.length ?? 0 }
      : { title: 'Số tiền', dataIndex: 'amount', align: 'right', render: fmtMoney },
    { title: 'Trạng thái', dataIndex: 'status', render: (v: string) => <StatusTag status={v} /> },
    { title: 'Người lập', dataIndex: 'created_by', render: userName },
  ]
  if (!projectId) return <NoProject />
  return (
    <div className="panel">
      <PageHeader title="Số dư đầu kỳ" sub={`${project?.code} – ${project?.name}. Nhập số liệu khi dự án bắt đầu dùng app. Các năm sau số dư tự chuyển, không phải nhập lại.`} />
      <HotkeyBar actions={[
        { k: 'F1', run: sel && (() => open(sel)), hint: 'Xem dòng đang chọn' },
        { k: 'F2', run: canEdit && sel && (() => open(sel, true)), hint: 'Mở thẳng ở chế độ Sửa' },
        { k: 'F4', run: canEdit && create, primary: true, label: tab === 'stock' ? 'Phiếu tồn đầu kỳ' : tab === 'cash' ? 'Số dư quỹ' : 'Thẻ tài sản / CCDC' },
      ]} />
      {!canEdit && <Alert type="info" showIcon style={{ marginBottom: 12 }} message="Cần quyền Sửa ở Hệ thống (hoặc Quản trị) để nhập số dư đầu kỳ." />}
      <Tabs activeKey={tab} onChange={(k) => setSp({ tab: k }, { replace: true })} items={[
        { key: 'stock', label: 'Tồn kho' }, { key: 'cash', label: 'Quỹ tiền mặt' }, { key: 'asset', label: 'Tài sản & CCDC' },
      ]} />
      <Typography.Text type="secondary" style={{ display: 'block', marginBottom: 8, fontSize: 13 }}>
        {tab === 'stock' && 'Mỗi phiếu tồn đầu kỳ gồm các mã vật tư + số lượng đang có ở kho dự án ngày bắt đầu. Ví dụ ngày 01/12/2026 kho có 120 m² Volakas.'}
        {tab === 'cash' && 'Số tiền quỹ BCH đang giữ ngày bắt đầu (âm được). Ví dụ 01/12/2026 quỹ còn 8.000.000 đ.'}
        {tab === 'asset' && 'Thẻ tài sản / CCDC đang ở dự án: nhập nguyên giá, ngày bắt đầu sử dụng, thời gian phân bổ (app tự tính giá trị còn lại) hoặc nhập tay giá trị còn lại.'}
      </Typography.Text>
      <DataTable id={'opening-' + tab} rowKey="id" size="small" dataSource={rows} columns={cols} pagination={{ pageSize: 50 }}
        onRow={(r) => ({ onClick: () => setSel(r), onDoubleClick: () => open(r), style: { cursor: 'pointer', background: r.id === sel?.id ? ROW_SELECTED_BG : undefined } })} />
      <RowKeyHint />
    </div>
  )
}
