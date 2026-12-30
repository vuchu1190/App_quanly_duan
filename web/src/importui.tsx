import { cloneElement, isValidElement, useState } from 'react'
import type { ReactNode } from 'react'
import { Alert, App as AntApp, Button, Checkbox, Form, Modal, Space, Table, Tag, Upload } from 'antd'
import { CloudUploadOutlined, DeleteOutlined, DownloadOutlined, SendOutlined } from '@ant-design/icons'
import { downloadTemplate, readRows } from './lib/importer'
import type { Checked, ImportDef } from './lib/importer'
import { q, rpc, sb, viError } from './lib/supabase'
import { useApp } from './context'
import { fmtDate } from './lib/format'

// Tên phiếu trong thông báo: số phiếu, hoặc "Phiếu nháp dd/mm/yyyy" (phiếu kho Nháp chưa có số – v2.3)
const vname = (r: any) => r.no || `Phiếu nháp ${fmtDate(r.date)}`

// Nút "Nhập từ Excel": tải file mẫu → chọn file → xem trước, dòng lỗi tô đỏ → nhập các dòng hợp lệ (phiếu lưu Nháp)
export function ImportButton({ def, onDone }: { def: ImportDef; onDone?: () => void }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button className="d-only" icon={<CloudUploadOutlined />} onClick={() => setOpen(true)}>Nhập từ Excel</Button>
      {open && <ImportModal def={def} onClose={(done) => { setOpen(false); if (done) onDone?.() }} />}
    </>
  )
}

function ImportModal({ def, onClose }: { def: ImportDef; onClose: (done?: boolean) => void }) {
  const { message, modal } = AntApp.useApp()
  const [res, setRes] = useState<Checked[] | null>(null)
  const [fileName, setFileName] = useState('')
  const [busy, setBusy] = useState(false)

  const load = async (file: File) => {
    setBusy(true); setFileName(file.name)
    try {
      const rows = await readRows(file)
      if (!rows.length) { message.warning('File không có dòng dữ liệu nào'); setRes(null); return }
      const r = await def.check(rows)
      // Một dòng của phiếu lỗi thì bỏ cả phiếu
      const badGroups = new Set(r.filter((x) => x.group && (x.err || x.skip)).map((x) => x.group))
      setRes(r.map((x) => (x.group && badGroups.has(x.group) && !x.err && !x.skip ? { ...x, err: 'Phiếu này có dòng lỗi, bỏ cả phiếu' } : x)))
    } catch (e: any) { message.error('Không đọc được file: ' + viError(e.message)) } finally { setBusy(false) }
  }
  const good = (res || []).filter((x) => !x.err && !x.skip)
  const bad = (res || []).filter((x) => x.err).length
  const skipped = (res || []).filter((x) => x.skip).length

  const commit = async () => {
    setBusy(true)
    try {
      const msg = await def.commit(good)
      modal.success({ title: 'Đã nhập xong', content: msg })
      onClose(true)
    } catch (e: any) { message.error(e.message) } finally { setBusy(false) }
  }

  return (
    <Modal open width={980} title={def.title} onCancel={() => onClose()} maskClosable={false}
      footer={<Space>
        <Button onClick={() => onClose()}>Đóng</Button>
        <Button type="primary" disabled={!good.length} loading={busy} onClick={commit}>Nhập {good.length} dòng hợp lệ</Button>
      </Space>}>
      <Space wrap style={{ marginBottom: 12 }}>
        <Button icon={<DownloadOutlined />} onClick={() => downloadTemplate(def).catch((e) => message.error(viError(e.message)))}>Tải file mẫu</Button>
        <Upload accept=".xlsx,.xls,.csv" showUploadList={false} beforeUpload={(f) => { load(f); return false }}>
          <Button type="primary" ghost loading={busy}>Chọn file Excel</Button>
        </Upload>
        {fileName && <span>{fileName}</span>}
      </Space>
      {!res && <Alert type="info" message="Điền dữ liệu theo file mẫu (cột có dấu * là bắt buộc), rồi chọn file. App kiểm tra từng dòng trước, chưa ghi gì cho tới khi anh/chị bấm Nhập." />}
      {res && <>
        <Alert style={{ marginBottom: 8 }} type={bad ? 'warning' : 'success'}
          message={`${good.length} dòng hợp lệ · ${bad} dòng lỗi · ${skipped} dòng bỏ qua (đã có). Chỉ các dòng hợp lệ được nhập${def.title.includes('phiếu') || def.title.includes('PO') ? ', lưu ở trạng thái Nháp để kiểm tra trước khi ghi sổ' : ''}.`} />
        <Table size="small" rowKey="n" dataSource={res} pagination={{ pageSize: 100, hideOnSinglePage: true }} scroll={{ y: 420 }}
          rowClassName={(r) => (r.err ? 'row-error' : '')}
          columns={[
            { title: 'Dòng', dataIndex: 'n', width: 60 },
            { title: 'Phiếu / nhóm', dataIndex: 'group', width: 110 },
            { title: 'Nội dung', dataIndex: 'label' },
            { title: 'Kết quả', width: 320, render: (_, r) => r.err ? <Tag color="red" style={{ whiteSpace: 'normal' }}>{r.err}</Tag>
              : r.skip ? <Tag color="orange" style={{ whiteSpace: 'normal' }}>{r.skip}</Tag> : <Tag color="green">Hợp lệ</Tag> },
          ]} />
      </>}
    </Modal>
  )
}

// Gửi / ghi sổ hàng loạt các phiếu Nháp đang hiện trên danh sách (v2.3 bỏ bước duyệt: ghi sổ ngay).
// Tích chọn nhiều phiếu để xóa (Space / ô tích, rồi F8 hoặc nút Xóa). DB chặn lại lần nữa (guard_voucher + RLS).
//  Mặc định: Quản trị xóa phiếu Nháp / Đã hủy.
//  Phiếu kho (v2.3): mọi người tích được, xóa được cả phiếu Đã ghi sổ (người lập hoặc Quản trị, tháng chưa khóa sổ);
//  warn() trả về các cảnh báo (ví dụ tồn kho sẽ âm) để hiện trong hộp xác nhận.
const DELETABLE = ['draft', 'cancelled']
export function useBulkDelete(table: string, rows: any[], onDone: () => void,
  opt: { statuses?: string[] | 'all' | ((r: any) => boolean); everyone?: boolean; warn?: (picked: any[]) => Promise<string[]>
    noun?: string; name?: (r: any) => string; note?: string; warnTitle?: string; postedNote?: string } = {}) {
  const { isAdmin } = useApp()
  const { modal } = AntApp.useApp()
  const [keys, setKeys] = useState<any[]>([])
  const [busy, setBusy] = useState(false)
  // v2.5: dùng chung cho danh mục, dự án, PO (statuses: 'all' = mọi dòng; DB tự chặn mục đã phát sinh)
  const statuses = opt.statuses ?? DELETABLE
  const can = (r: any) => typeof statuses === 'function' ? statuses(r) : statuses === 'all' || statuses.includes(r.status)
  const noun = opt.noun ?? 'phiếu', name = opt.name ?? vname
  const enabled = isAdmin || !!opt.everyone
  const picked = rows.filter((r) => keys.includes(r.id) && can(r))
  const run = async (list: any[]) => {
    setBusy(true)
    const fails: string[] = []
    let ok = 0
    for (const r of list) {
      try {
        const del = await q<any[]>(sb.from(table).delete().eq('id', r.id).select('id'))
        if (del.length) ok++; else fails.push(`${name(r)}: ${noun === 'phiếu' ? 'Bạn không có quyền xóa phiếu này (cần quyền Xóa, hoặc là người lập phiếu Nháp)' : 'Bạn không có quyền xóa (cần tích Xóa)'}`)
      } catch (e: any) { fails.push(`${name(r)}: ${e.message}`) }
    }
    setBusy(false); setKeys([]); onDone()
    modal[fails.length ? 'warning' : 'success']({
      title: `Đã xóa ${ok}/${list.length} ${noun}`, width: 640,
      content: fails.length ? <><p>Các {noun} chưa xóa được:</p><ul>{fails.map((f) => <li key={f}>{f}</li>)}</ul></> : undefined,
    })
  }
  // Hỏi xác nhận rồi xóa. list: phiếu cần xóa (mặc định các phiếu đã tích)
  const ask = async (list: any[] = picked) => {
    list = list.filter(can)
    if (!list.length || busy) return
    const warns = opt.warn ? await opt.warn(list).catch(() => []) : []
    const posted = list.filter((r) => r.status === 'posted').length
    modal.confirm({
      title: `Xóa ${list.length} ${noun}?`, width: 560, okText: 'Xóa', okButtonProps: { danger: true }, cancelText: 'Thôi',
      content: <>
        <p style={{ margin: '4px 0' }}>{list.map(name).join(', ')}</p>
        {posted > 0 && <p style={{ margin: '4px 0' }}>Có {posted} phiếu Đã ghi sổ: {opt.postedNote ?? 'tồn kho được tính lại ngay'}.</p>}
        {warns.length > 0 && <Alert type="warning" showIcon style={{ margin: '8px 0' }} message={opt.warnTitle ?? 'Sau khi xóa, tồn kho bị âm:'} description={<ul style={{ margin: 0, paddingLeft: 18 }}>{warns.map((w) => <li key={w}>{w}</li>)}</ul>} />}
        <b>Xóa xong không khôi phục được.</b> {opt.note ?? `Nội dung ${noun} vẫn lưu trong Nhật ký.`}
      </>,
      onOk: () => run(list),
    })
  }
  if (!enabled) return { rowSelection: undefined, button: null, ask: () => {}, keys: [] as any[], toggle: () => {}, clear: () => {} }
  const toggle = (r: any) => { if (can(r)) setKeys((k) => (k.includes(r.id) ? k.filter((x) => x !== r.id) : [...k, r.id])) }
  return {
    rowSelection: {
      selectedRowKeys: keys, onChange: setKeys, columnWidth: 36,
      getCheckboxProps: (r: any) => ({ disabled: !can(r), title: can(r) ? '' : `${noun[0].toUpperCase() + noun.slice(1)} này không xóa được` }),
    },
    button: picked.length > 0 && <Button danger icon={<DeleteOutlined />} loading={busy} onClick={() => ask()}>Xóa đã chọn ({picked.length})</Button>,
    ask, keys, toggle, clear: () => setKeys([]),
  }
}

export function BulkSubmit({ rows, rpcName, action = 'submit', label = 'Ghi sổ các phiếu nháp', onDone, warn }:
  { rows: any[]; rpcName: string; action?: string; label?: string; onDone?: () => void; warn?: (drafts: any[]) => Promise<string[]> }) {
  const { modal } = AntApp.useApp()
  const [busy, setBusy] = useState(false)
  const drafts = rows.filter((r) => r.status === 'draft')
  if (!drafts.length) return null
  const run = async () => {
    setBusy(true)
    const fails: string[] = []
    let ok = 0
    for (const r of [...drafts].sort((a, b) => `${a.date}${a.no ?? ''}`.localeCompare(`${b.date}${b.no ?? ''}`))) {
      try {
        await rpc(rpcName, rpcName === 'po_action' ? { p_id: r.id, p_action: action } : { p_id: r.id, p_action: action, p_reason: null })
        ok++
      } catch (e: any) { fails.push(`${vname(r)}: ${e.message}`) }
    }
    setBusy(false); onDone?.()
    modal[fails.length ? 'warning' : 'success']({
      title: `Đã xử lý ${ok}/${drafts.length} phiếu`, width: 640,
      content: fails.length ? <><p>Các phiếu chưa xử lý được (vẫn ở Nháp):</p><ul>{fails.map((f) => <li key={f}>{f}</li>)}</ul></> : rpcName === 'po_action' ? 'Các PO đã gửi đi.' : 'Các phiếu đã ghi sổ.',
    })
  }
  const ask = async () => {
    const warns = warn ? await warn(drafts).catch(() => []) : []
    modal.confirm({
      title: `${label} (${drafts.length} phiếu)?`, width: 560, onOk: run,
      content: <>Làm lần lượt theo ngày, ghi sổ ngay. Phiếu lỗi (ví dụ tháng đã khóa sổ, thiếu thông tin) giữ nguyên ở Nháp và được liệt kê lại.
        {warns.length > 0 && <Alert type="warning" showIcon style={{ marginTop: 8 }} message="Sau khi ghi sổ, tồn kho bị âm:" description={<ul style={{ margin: 0, paddingLeft: 18 }}>{warns.map((w) => <li key={w}>{w}</li>)}</ul>} />}</>,
    })
  }
  return (
    <Button icon={<SendOutlined />} loading={busy} onClick={ask}>{label} ({drafts.length})</Button>
  )
}

// v3.1: Sửa nhiều phiếu một lần (Quỹ tiền mặt, Phiếu bàn giao TS, CCDC) – tích ô cần đổi, áp cho mọi phiếu đã chọn.
// Mỗi phiếu lưu qua voucher_save (như F2 → F3): phiếu Đã ghi sổ được ghi sổ lại, Nháp vẫn Nháp, giữ số phiếu.
// Phiếu có dòng chi tiết PHẢI truyền linesOf (gửi lại dòng cũ), vì voucher_save thay toàn bộ dòng.
// toHeader: một ô có thể ghi nhiều cột (ví dụ Ngày giờ bàn giao → handed_at + date).
export type BulkField = { key: string; label: string; input: ReactNode; applies?: (r: any) => boolean; toHeader?: (v: any) => Record<string, any> }
export function BulkEditModal({ kind, rows, fields, linesOf, onClose }: {
  kind: 'cash' | 'asset'; rows: any[]; fields: BulkField[]; linesOf?: (r: any) => Promise<any[]>; onClose: (done?: boolean) => void }) {
  const { modal } = AntApp.useApp()
  const [form] = Form.useForm()
  const [pick, setPick] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const run = async () => {
    let vals: any
    try { vals = await form.validateFields(pick) } catch { return }
    setBusy(true)
    const fails: string[] = []
    let ok = 0
    for (const r of [...rows].sort((a, b) => `${a.date}${a.no ?? ''}`.localeCompare(`${b.date}${b.no ?? ''}`))) {
      const h: any = {}
      for (const f of fields) if (pick.includes(f.key) && (!f.applies || f.applies(r))) Object.assign(h, f.toHeader ? f.toHeader(vals[f.key]) : { [f.key]: vals[f.key] })
      if (!Object.keys(h).length) { fails.push(`${vname(r)}: không có ô nào áp dụng cho phiếu này`); continue }
      try {
        const lines = linesOf ? await linesOf(r) : null
        await rpc('voucher_save', { p_kind: kind, p_id: r.id, p_header: h, p_lines: lines, p_post: r.status === 'posted' }); ok++
      }
      catch (e: any) { fails.push(`${vname(r)}: ${e.message}`) }
    }
    setBusy(false); onClose(true)
    modal[fails.length ? 'warning' : 'success']({
      title: `Đã sửa ${ok}/${rows.length} phiếu`, width: 640,
      content: fails.length ? <><p>Các phiếu chưa sửa được (giữ nguyên nội dung cũ):</p><ul>{fails.map((f) => <li key={f}>{f}</li>)}</ul></> : undefined,
    })
  }
  return (
    <Modal open title={`Sửa ${rows.length} phiếu đã chọn`} okText={`Sửa ${rows.length} phiếu`} cancelText="Thôi" onOk={run} onCancel={() => onClose()}
      okButtonProps={{ disabled: !pick.length, loading: busy }} width={560} destroyOnHidden>
      <Form form={form} layout="vertical">
        {fields.map((f) => {
          const on = pick.includes(f.key)
          return (
            <Form.Item key={f.key} style={{ marginBottom: 12 }} label={<Checkbox checked={on} onChange={(e) => setPick((p) => e.target.checked ? [...p, f.key] : p.filter((k) => k !== f.key))}>{f.label}</Checkbox>}>
              <Form.Item name={f.key} noStyle rules={on ? [{ required: true, message: 'Nhập ' + f.label.toLowerCase() }] : []}>
                {isValidElement(f.input) ? cloneElement(f.input as any, { disabled: !on }) : f.input}
              </Form.Item>
            </Form.Item>
          )
        })}
      </Form>
      <p style={{ margin: 0, color: '#888', fontSize: 13 }}>Ô không tích giữ nguyên. Phiếu Đã ghi sổ được ghi sổ lại ngay, phiếu Nháp vẫn là Nháp, giữ nguyên số phiếu.</p>
    </Modal>
  )
}
