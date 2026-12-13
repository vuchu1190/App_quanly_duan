import { useState } from 'react'
import { App as AntApp, Button, Input, Select, Switch, Table, Tabs } from 'antd'
import { useApp, useLookups } from '../../context'
import { PageHeader } from '../../components'
import { ImportButton } from '../../importui'
import { HotkeyBar } from '../../hotkeys'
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
      <PageHeader title="Danh mục khác" sub="Sửa trực tiếp trên bảng. Mục đã dùng thì tắt Đang dùng thay vì xóa." />
      <Tabs activeKey={tab} onChange={setTab} destroyOnHidden items={TABLES.map((t) => ({ key: t.key, label: t.label, children: <EditTable def={t} /> }))} />
    </div>
  )
}

function EditTable({ def }: { def: typeof TABLES[number] }) {
  const lk: any = useLookups()
  const { isAdmin, perm } = useApp()
  const { message } = AntApp.useApp()
  const [draft, setDraft] = useState<any>(null)
  const imp = useImports()
  const rows: any[] = lk[def.data]
  const canAdd = isAdmin || (!def.adminOnly && perm('catalog', 'edit'))
  const canEditRows = isAdmin || (!def.adminOnly && perm('catalog', 'edit'))
  const save = async (id: string | null, patch: any) => {
    try {
      if (id) await q(sb.from(def.table).update(patch).eq('id', id))
      else { await q(sb.from(def.table).insert(patch)); setDraft(null) }
      await lk.reload()
    } catch (e: any) { message.error(e.message) }
  }
  const parents = rows.filter((r) => !r.parent_id)
  const cols: any[] = def.fields.map((f) => ({
    title: f.title, dataIndex: f.key,
    render: (v: any, r: any) => {
      const isNew = r.id === '__new'
      const editable = canEditRows || isNew
      if (f.type === 'parent') {
        return <Select allowClear disabled={!editable} value={(isNew ? draft[f.key] : v) ?? undefined} style={{ width: 160 }} placeholder="(nhóm gốc)"
          options={parents.filter((p) => p.id !== r.id).map((p) => ({ value: p.id, label: p.name }))}
          onChange={(nv) => isNew ? setDraft({ ...draft, [f.key]: nv ?? null }) : save(r.id, { [f.key]: nv ?? null })} />
      }
      if (!editable) return v
      return isNew
        ? <Input value={draft[f.key]} onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })} />
        : <Input defaultValue={v} onBlur={(e) => e.target.value !== (v ?? '') && save(r.id, { [f.key]: e.target.value })} />
    },
  }))
  cols.push({
    title: 'Đang dùng', dataIndex: 'active', width: 100,
    render: (v: boolean, r: any) => r.id === '__new'
      ? <Button type="primary" size="small" onClick={() => save(null, draft)}>Lưu</Button>
      : <Switch size="small" checked={v} disabled={!canEditRows} onChange={(nv) => save(r.id, { active: nv })} />,
  })
  const data = draft ? [{ id: '__new', ...draft }, ...rows] : rows
  return (
    <>
      <HotkeyBar actions={[
        { k: 'F1', disabled: true, hint: 'Danh mục sửa trực tiếp trên bảng' },
        { k: 'F2', disabled: true, hint: 'Danh mục sửa trực tiếp trên bảng (Quản trị)' },
        { k: 'F3', run: draft && (() => save(null, draft)), hint: 'Lưu dòng đang thêm' },
        { k: 'F4', run: canAdd && !draft && (() => { setDraft({}); setTimeout(() => document.querySelector<HTMLInputElement>('.ant-table-tbody tr:first-child input')?.focus(), 60) }), primary: true },
        { k: 'F5', disabled: true, hint: 'Danh mục ngắn, không cần lọc' },
        { k: 'F8', disabled: true, hint: 'Mục đã dùng không xóa: tắt "Đang dùng"' },
      ]} />
      {canAdd && def.table === 'crews' && <span style={{ marginRight: 8 }}><ImportButton def={imp.crews} /></span>}
      {!canEditRows && <span style={{ marginLeft: 8, color: '#888' }}>Cần quyền Sửa ở Danh mục để sửa dòng đã có.</span>}
      <Table rowKey="id" size="small" dataSource={data} columns={cols} pagination={{ pageSize: 50 }} />
    </>
  )
}
