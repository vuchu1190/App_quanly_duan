import { useMemo, useState } from 'react'
import { App as AntApp, Button, Input, Modal, Segmented, Select, Space, Tag } from 'antd'
import { MergeCellsOutlined } from '@ant-design/icons'
import { useApp, useLookups } from '../../context'
import { ExcelButton, ItemModal, ItemSelect, PageHeader, Thumbs, DataTable } from '../../components'
import { ImportButton, useBulkDelete } from '../../importui'
import { HotkeyBar, ROW_SELECTED_BG, RowKeyHint, useRowKeys } from '../../hotkeys'
import { useImports } from '../../imports'
import { ITEM_CATS } from '../../lib/constants'
import { fmtDate } from '../../lib/format'
import { rpc } from '../../lib/supabase'

export default function Items() {
  const { items, unitName, userName, reload } = useLookups()
  const { perm, isAdmin, session } = useApp()
  const kind = 'VT'   // v2.4: danh mục chỉ còn vật tư; CCDC / tài sản quản lý ở Sổ tài sản & CCDC
  const [cat, setCat] = useState<string>()
  const [active, setActive] = useState('1')
  const [text, setText] = useState('')
  const imp = useImports()
  const [edit, setEdit] = useState<any>(null)
  const [view, setView] = useState<any>(null)
  const [merge, setMerge] = useState(false)
  const [selected, setSelected] = useState<any>(null)
  const [showFilter, setShowFilter] = useState(false)

  const rows = useMemo(() => items.filter((i) => i.kind === kind && (!cat || i.category === cat)
    && (active === 'all' || String(+i.active) === active)
    && (!text || `${i.code} ${i.name}`.toLowerCase().includes(text.toLowerCase()))), [items, kind, cat, active, text])

  const canEdit = (r: any) => perm('catalog', 'edit') || r.created_by === session?.user.id
  const canDel = (r: any) => perm('catalog', 'delete') || r.created_by === session?.user.id
  const canAdd = perm('catalog', 'edit')
  // v2.5: xóa mã chưa phát sinh (PO, phiếu, thẻ tài sản). Đã phát sinh → DB chặn, báo lỗi. Không còn công tắc Đang dùng.
  const bulk = useBulkDelete('items', rows, () => { setSelected(null); reload() }, {
    statuses: canDel, everyone: perm('catalog', 'delete') || canAdd, noun: 'mã vật tư', name: (r) => `${r.code} – ${r.name}`,
    note: 'Mã đã phát sinh ở PO, phiếu kho sẽ không xóa được.',
  })
  const openRow = (r: any) => (canEdit(r) ? setEdit(r) : setView(r))
  useRowKeys(rows, selected?.id, { select: setSelected, open: openRow, toggle: bulk.toggle })

  const cols: any[] = [
    { title: 'Ảnh', dataIndex: 'images', width: 60, render: (v: string[]) => <Thumbs paths={v?.slice(0, 1)} /> },
    { title: 'Mã', dataIndex: 'code', sorter: (a: any, b: any) => a.code.localeCompare(b.code) },
    { title: 'Tên', dataIndex: 'name', sorter: (a: any, b: any) => a.name.localeCompare(b.name) },
    { title: 'ĐVT', dataIndex: 'unit_id', render: unitName },
    kind === 'VT' && { title: 'Phân loại', dataIndex: 'category', render: (v: string) => ITEM_CATS[v] },
    { title: 'Quy cách', dataIndex: 'spec' },
    { title: 'Người cập nhật', dataIndex: 'updated_by', sortValue: (r: any) => userName(r.updated_by), render: userName },
    { title: 'Ngày sửa', dataIndex: 'updated_at', render: fmtDate },
    { title: '', render: (_: any, r: any) => <Space size={4}>{!r.active && <Tag title="Mã đã gộp vào mã khác">Ngừng</Tag>}
      {canEdit(r) ? <Button size="small" onClick={() => setEdit(r)}>Sửa</Button> : <Button size="small" onClick={() => setView(r)}>Xem</Button>}</Space> },
  ].filter(Boolean)

  return (
    <div className="panel">
      <PageHeader title="Danh mục vật tư" sub="Mã chưa phát sinh ở PO, phiếu thì xóa được (F8); đã phát sinh thì không xóa. CCDC, tài sản quản lý ở Tài sản & CCDC → Sổ" extra={<>
        {canAdd && <ImportButton def={imp.items} />}
        {isAdmin && <Button icon={<MergeCellsOutlined />} onClick={() => setMerge(true)}>Gộp mã trùng</Button>}
        <ExcelButton name={`danh-muc-${kind}`} rows={rows} cols={[
          { title: 'Mã', key: 'code' }, { title: 'Tên', key: 'name' }, { title: 'ĐVT', value: (r) => unitName(r.unit_id) },
          { title: 'Phân loại', value: (r) => ITEM_CATS[r.category] || '' }, { title: 'Quy cách', key: 'spec' },
        ]} />
      </>} />
      <HotkeyBar actions={[
        { k: 'F1', run: selected && (() => setView(selected)), hint: 'Xem mã đang chọn' },
        { k: 'F2', run: selected && canEdit(selected) && (() => setEdit(selected)), hint: 'Sửa mã đang chọn (Quản trị hoặc người tạo)' },
        { k: 'F3', disabled: true, hint: 'Dùng trong hộp sửa (Ghi)' },
        { k: 'F4', run: canAdd && (() => setEdit({})), primary: true },
        { k: 'F5', run: () => setShowFilter((x) => !x) },
        { k: 'F8', run: (bulk.keys.length || (selected && canDel(selected))) && (() => bulk.ask(bulk.keys.length ? undefined : [selected])), danger: true,
          label: bulk.keys.length ? `Xóa (${bulk.keys.length})` : undefined, hint: 'Xóa mã chưa phát sinh ở PO, phiếu (tích chọn nhiều mã rồi bấm F8)' },
      ]} />
      {showFilter ? <div className="filters">
        <Input.Search autoFocus placeholder="Tìm mã / tên" allowClear onChange={(e) => setText(e.target.value)} style={{ width: 220 }} />
        {kind === 'VT' && <Select allowClear placeholder="Phân loại" value={cat} onChange={setCat} style={{ width: 140 }} options={Object.entries(ITEM_CATS).map(([value, label]) => ({ value, label }))} />}
        <Segmented value={active} onChange={(v) => setActive(v as string)} options={[{ value: '1', label: 'Đang dùng' }, { value: '0', label: 'Đã gộp mã' }, { value: 'all', label: 'Tất cả' }]} />
      </div> : <div style={{ marginBottom: 8, fontSize: 13, color: '#5b665e' }}>
        {{ '1': 'Đang dùng', '0': 'Đã gộp mã', all: 'Tất cả' }[active]}{cat ? ' · ' + ITEM_CATS[cat] : ''}{text ? ` · tìm "${text}"` : ''} · bấm F5 để lọc
      </div>}
      <DataTable id="items-1" rowKey="id" size="small" dataSource={rows} columns={cols} pagination={{ pageSize: 50 }} rowSelection={bulk.rowSelection}
        onRow={(r) => ({ onClick: () => setSelected(r), onDoubleClick: () => openRow(r), style: { cursor: 'pointer', background: r.id === selected?.id ? ROW_SELECTED_BG : undefined } })} />
      <RowKeyHint />
      {view && <ItemModal record={view} readOnly canEdit={canEdit(view)} onClose={() => setView(null)} />}
      {edit && <ItemModal record={edit.id ? edit : undefined} kinds={edit.id ? undefined : [kind]} onClose={() => setEdit(null)} />}
      {merge && <MergeModal onClose={() => setMerge(false)} kind={kind} />}
    </div>
  )
}

function MergeModal({ onClose, kind }: { onClose: () => void; kind: string }) {
  const { reload } = useLookups()
  const { message } = AntApp.useApp()
  const [keep, setKeep] = useState<string>()
  const [drop, setDrop] = useState<string>()
  const ok = async () => {
    try { await rpc('merge_items', { p_keep: keep, p_drop: drop }); message.success('Đã gộp mã'); await reload(); onClose() }
    catch (e: any) { message.error(e.message) }
  }
  return (
    <Modal open title="Gộp mã trùng" onOk={ok} onCancel={onClose} okText="Gộp" okButtonProps={{ disabled: !keep || !drop || keep === drop, danger: true }}>
      <p>Mọi phiếu của mã bị gộp sẽ chuyển sang mã giữ lại; mã bị gộp chuyển sang Ngừng dùng. Có ghi nhật ký.</p>
      <Space direction="vertical" style={{ width: '100%' }}>
        <div>Mã giữ lại: <ItemSelect kinds={[kind]} value={keep} onChange={setKeep} style={{ width: '100%' }} /></div>
        <div>Mã bị gộp: <ItemSelect kinds={[kind]} value={drop} onChange={setDrop} style={{ width: '100%' }} /></div>
      </Space>
    </Modal>
  )
}
