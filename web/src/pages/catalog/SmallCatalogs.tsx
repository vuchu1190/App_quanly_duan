import { useState } from 'react'
import { App as AntApp, Input, Select, Table, Tabs, Typography } from 'antd'
import { useApp, useLookups } from '../../context'
import { PageHeader } from '../../components'
import { ImportButton, useBulkDelete } from '../../importui'
import { EscHint, HotkeyBar, ROW_SELECTED_BG, RowKeyHint, enterToNext, focusFirst, useConfirmLeave, useEscape, useRowKeys } from '../../hotkeys'
import { useImports } from '../../imports'
import { sb, q } from '../../lib/supabase'

type Field = { key: string; title: string; type?: 'parent' }
const TABLES: { key: string; table: string; label: string; data: string; fields: Field[]; adminOnly?: boolean }[] = [
  { key: 'units', table: 'units', label: 'Đơn vị tính', data: 'units', fields: [{ key: 'code', title: 'Mã' }, { key: 'name', title: 'Tên' }] },
  { key: 'crews', table: 'crews', label: 'Tổ đội thi công', data: 'crews', fields: [{ key: 'code', title: 'Mã' }, { key: 'name', title: 'Tên' }, { key: 'leader', title: 'Tổ trưởng' }, { key: 'phone', title: 'Điện thoại' }] },
  { key: 'reasons', table: 'cancel_reasons', label: 'Lý do hủy', data: 'reasons', fields: [{ key: 'code', title: 'Mã' }, { key: 'name', title: 'Tên' }] },
  { key: 'exp', table: 'expense_categories', label: 'Danh mục chi phí', data: 'expenseCats', fields: [{ key: 'parent_id', title: 'Nhóm', type: 'parent' }, { key: 'code', title: 'Mã' }, { key: 'name', title: 'Tên' }] },
  { key: 'wh', table: 'warehouses', label: 'Kho', data: 'warehouses', fields: [{ key: 'code', title: 'Mã' }, { key: 'name', title: 'Tên' }], adminOnly: true },
]

export default function SmallCatalogs() {
  const [tab, setTab] = useState('units')
  return (
    <div className="panel">
      <PageHeader title="Danh mục khác" sub="Chọn dòng → F2 sửa → F3 ghi · Esc thoát sửa. Mục chưa phát sinh ở phiếu thì xóa được (tích chọn rồi F8); đã phát sinh thì không xóa." />
      <Tabs activeKey={tab} onChange={setTab} destroyOnHidden items={TABLES.map((t) => ({ key: t.key, label: t.label, children: <EditTable def={t} /> }))} />
    </div>
  )
}

function EditTable({ def }: { def: typeof TABLES[number] }) {
  const lk: any = useLookups()
  const { isAdmin, perm } = useApp()
  const { message } = AntApp.useApp()
  const [selected, setSelected] = useState<any>(null)
  // v2.6: dòng đang sửa (editId = '__new' khi thêm mới) + nội dung đang gõ
  const [editId, setEditId] = useState<string | null>(null)
  const [draft, setDraft] = useState<any>({})
  const [dirty, setDirty] = useState(false)
  const [text, setText] = useState('')
  const [showFilter, setShowFilter] = useState(false)
  const leave = useConfirmLeave()
  const imp = useImports()
  const kw = text.trim().toLowerCase()
  const all: any[] = lk[def.data]
  const rows = kw ? all.filter((r) => def.fields.some((f) => String(r[f.key] ?? '').toLowerCase().includes(kw))) : all
  const canEditRows = isAdmin || (!def.adminOnly && perm('catalog', 'edit'))
  const canDel = isAdmin || (!def.adminOnly && perm('catalog', 'delete'))
  // v2.5: xóa mục chưa phát sinh (DB chặn mục đã có phiếu). Không còn công tắc Đang dùng.
  const bulk = useBulkDelete(def.table, rows, () => lk.reload(), {
    statuses: 'all', everyone: canDel, noun: 'mục', name: (r) => [r.code, r.name].filter(Boolean).join(' – '),
    note: 'Mục đã phát sinh ở phiếu kho, phiếu thu chi hoặc đang được danh mục khác dùng sẽ không xóa được.',
  })
  const startEdit = (r: any | null) => {
    setEditId(r ? r.id : '__new'); setDirty(false)
    setDraft(r ? Object.fromEntries(def.fields.map((f) => [f.key, r[f.key] ?? null])) : {})
    focusFirst('.cat-edit-row')
  }
  const stopEdit = () => { setEditId(null); setDirty(false) }
  const set = (k: string, v: any) => { setDraft((d: any) => ({ ...d, [k]: v })); setDirty(true) }
  const save = async () => {
    try {
      if (editId === '__new') await q(sb.from(def.table).insert(draft))
      else await q(sb.from(def.table).update(draft).eq('id', editId))
      message.success('Đã ghi'); stopEdit(); await lk.reload()
    } catch (e: any) { message.error(e.message) }
  }
  useEscape(editId && (() => leave(dirty, stopEdit)))
  useRowKeys(editId ? [] : rows, selected?.id, { select: setSelected, open: (r) => canEditRows && startEdit(r), toggle: bulk.toggle })
  const parents = all.filter((r) => !r.parent_id)
  const cols: any[] = def.fields.map((f) => ({
    title: f.title, dataIndex: f.key,
    render: (v: any, r: any) => {
      const ed = r.id === editId
      if (f.type === 'parent') {
        if (!ed) return parents.find((p) => p.id === v)?.name ?? ''
        return <Select allowClear value={draft[f.key] ?? undefined} style={{ width: 160 }} placeholder="(nhóm gốc)"
          options={parents.filter((p) => p.id !== r.id).map((p) => ({ value: p.id, label: p.name }))} onChange={(nv) => set(f.key, nv ?? null)} />
      }
      return ed ? <Input value={draft[f.key] ?? ''} onChange={(e) => set(f.key, e.target.value)} /> : v
    },
  }))
  const data = editId === '__new' ? [{ id: '__new' }, ...rows] : rows
  return (
    <>
      <HotkeyBar actions={[
        { k: 'F1', disabled: true, hint: 'Danh mục xem ngay trên bảng' },
        { k: 'F2', run: !editId && canEditRows && selected && (() => startEdit(selected)), hint: canEditRows ? 'Sửa dòng đang chọn' : 'Cần quyền Sửa ở Danh mục' },
        { k: 'F3', run: !!editId && save, primary: !!editId, hint: 'Ghi dòng đang sửa' },
        { k: 'F4', run: !editId && canEditRows && (() => startEdit(null)), primary: !editId },
        { k: 'F5', run: () => setShowFilter((x) => !x) },
        { k: 'F8', run: !editId && canDel && (bulk.keys.length > 0 || !!selected) && (() => bulk.ask(bulk.keys.length ? undefined : [selected])), danger: true,
          label: bulk.keys.length ? `Xóa (${bulk.keys.length})` : undefined, hint: 'Tích chọn mục chưa phát sinh (hoặc chọn một dòng) rồi bấm F8' },
      ]} extra={editId && <EscHint editing />} />
      {showFilter ? <div className="filters">
        <Input.Search autoFocus placeholder="Tìm mã / tên" allowClear value={text} onChange={(e) => setText(e.target.value)} style={{ width: 220 }} />
      </div> : <Typography.Text type="secondary" style={{ display: 'block', marginBottom: 8, fontSize: 13 }}>
        {all.length} mục{kw ? ` · tìm "${text.trim()}": ${rows.length} mục` : ''} · bấm F5 để lọc
      </Typography.Text>}
      {canEditRows && def.table === 'crews' && <span style={{ marginRight: 8 }}><ImportButton def={imp.crews} /></span>}
      {!canEditRows && <span style={{ marginLeft: 8, color: '#888' }}>Cần quyền Sửa ở Danh mục để thêm, sửa.</span>}
      <div onKeyDownCapture={enterToNext(() => editId && save())}>
      <Table rowKey="id" size="small" dataSource={data} columns={cols} pagination={{ pageSize: 50 }}
        rowClassName={(r: any) => (r.id === editId ? 'cat-edit-row' : '')}
        onRow={(r: any) => ({ onClick: () => !editId && setSelected(r), onDoubleClick: () => !editId && canEditRows && startEdit(r),
          style: { cursor: 'pointer', background: r.id === selected?.id && !editId ? ROW_SELECTED_BG : undefined } })}
        rowSelection={bulk.rowSelection && { ...bulk.rowSelection, getCheckboxProps: (r: any) => ({ disabled: r.id === '__new' }) }} />
      </div>
      <RowKeyHint />
    </>
  )
}
