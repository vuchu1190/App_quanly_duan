import { useMemo, useState } from 'react'
import type { Key } from 'react'
import { Alert, App as AntApp, Button, Checkbox, Col, DatePicker, Form, Input, InputNumber, Modal, Popconfirm, Row, Space, Switch, Tree, Typography } from 'antd'
import { CopyOutlined, DeleteOutlined, PlusOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { useApp, useLookups } from '../../context'
import { NoProject, PageHeader, ZoneSelect } from '../../components'
import { ImportButton } from '../../importui'
import { EscHint, HotkeyBar, enterToNext, focusFirst, useConfirmLeave, useEscape } from '../../hotkeys'
import { useImports } from '../../imports'
import { numFormatter, numParser, toISO, fmtQty } from '../../lib/format'
import { norm } from '../../lib/importer'
import type { Checked } from '../../lib/importer'
import { levelName } from '../../lib/tree'
import { sb, q, rpc } from '../../lib/supabase'

// Dự án → Vị trí nhiều cấp (Tháp → Tầng → Khu / Căn → Phòng …) → Hạng mục.
// Nhánh nào cần chia nhỏ thì thêm vị trí con; không cần thì gắn hạng mục luôn.
type Sel = { type: 'project' | 'zone' | 'wi'; id?: string; parent?: string | null } | null

export default function ProjectTree() {
  const { project, isAdmin, perm, reload: reloadApp, setProjectId } = useApp()
  const { zones, workItems, reload, tree } = useLookups()
  const { message, modal: modalApi } = AntApp.useApp()
  const [sel, setSel] = useState<Sel>(null)
  const [paste, setPaste] = useState(false)
  const [levels, setLevels] = useState(false)
  const [clone, setClone] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [expanded, setExpanded] = useState<Key[] | null>(null)
  const [form] = Form.useForm()
  // v2.6: khung bên phải có chế độ Xem / Sửa. Mục mới mở thẳng ở Sửa.
  const [editing, setEditing] = useState(false)
  const [dirty, setDirty] = useState(false)
  const leave = useConfirmLeave()
  const editable = perm('zone', 'edit')
  const deletable = perm('zone', 'delete')
  const imp = useImports()

  // Cây hiển thị; khi tìm kiếm chỉ giữ nút khớp và các nút cha của nó
  const { data, allKeys, defKeys } = useMemo(() => {
    if (!project) return { data: [], allKeys: [], defKeys: [] }
    const k = norm(search)
    const hit = (s: string) => !k || norm(s).includes(k)
    const allKeys: string[] = ['p:' + project.id], defKeys: string[] = ['p:' + project.id]
    const mk = (z: any): any => {
      const kids = [...tree.children(z.id).map(mk), ...tree.wiOf(z.id).filter((w) => hit(`${w.code} ${w.name}`) || hit(`${z.code} ${z.name}`)).map((w) => ({
        key: 'w:' + w.id, isLeaf: true,
        title: <span style={{ opacity: w.active ? 1 : 0.5 }}>◆ {w.code} – {w.name} <Typography.Text type="secondary">({fmtQty(w.design_qty)} {w.unit})</Typography.Text></span>,
      }))].filter(Boolean)
      if (k && !kids.length && !hit(`${z.code} ${z.name}`)) return null
      allKeys.push('z:' + z.id); if (tree.depth(z.id) < 1) defKeys.push('z:' + z.id)
      const nW = tree.subtreeWis(z.id).length
      return { key: 'z:' + z.id, children: kids,
        title: <span style={{ opacity: z.active ? 1 : 0.5 }}><b>{z.code}</b> – {z.name} <Typography.Text type="secondary" style={{ fontSize: 12 }}>· {levelName(project, tree.depth(z.id))}{nW ? ` · ${nW} hạng mục` : ''}</Typography.Text></span> }
    }
    return { data: [{ key: 'p:' + project.id, title: <b>{project.code} – {project.name}</b>, children: tree.roots.map(mk).filter(Boolean) }], allKeys, defKeys }
  }, [project, tree, search])

  // Đang sửa có thay đổi chưa ghi mà bấm sang mục khác → hỏi trước
  const open = (s: Sel) => leave(editing && dirty, () => openNow(s))
  const openNow = (s: Sel) => {
    setSel(s); form.resetFields(); setEditing(!!s && !s.id); setDirty(false)
    if (s && !s.id) focusFirst()
    if (!s) return
    if (s.type === 'project') {
      const p = s.id ? project : { cash_limit: 5000000 }
      form.setFieldsValue({ ...p, start_date: p?.start_date ? dayjs(p.start_date) : null, end_date: p?.end_date ? dayjs(p.end_date) : null })
    } else if (s.type === 'zone') form.setFieldsValue(s.id ? zones.find((z) => z.id === s.id) : { active: true, parent_id: s.parent ?? null, sort: tree.children(s.parent ?? null).length + 1 })
    else form.setFieldsValue(s.id ? workItems.find((w) => w.id === s.id) : { active: true, unit: 'm²', design_qty: 0, sort: tree.wiOf(s.parent!).length + 1 })
  }

  const save = async () => {
    const v = await form.validateFields()
    try {
      if (sel!.type === 'project') {
        const row = { ...v, start_date: toISO(v.start_date), end_date: toISO(v.end_date) }
        if (sel!.id) await q(sb.from('projects').update(row).eq('id', sel!.id))
        else { const p = await q(sb.from('projects').insert(row).select().single()); setProjectId(p.id) }
        await reloadApp()
      } else if (sel!.type === 'zone') {
        const row = { ...v, parent_id: v.parent_id ?? null }
        if (sel!.id) await q(sb.from('zones').update(row).eq('id', sel!.id))
        else await q(sb.from('zones').insert({ ...row, project_id: project.id }))
      } else {
        if (sel!.id) await q(sb.from('work_items').update(v).eq('id', sel!.id))
        else await q(sb.from('work_items').insert({ ...v, zone_id: sel!.parent }))
      }
      await reload(); message.success('Đã ghi'); setEditing(false); setDirty(false); if (!sel!.id) setSel(null)
    } catch (e: any) { message.error(e.message) }
  }

  // v2.5: xóa được khi chưa phát sinh ở PO / phiếu / tiến độ (DB chặn). Cần tích Xóa ở "Dự án, vị trí, hạng mục".
  const del = async () => {
    const { type, id } = sel!
    if (type === 'project') {
      try { await rpc('project_delete', { p_id: id }); setSel(null); await reloadApp(); message.success('Đã xóa dự án') }
      catch (e: any) { message.error(e.message) }
      return
    }
    if (type === 'zone') {
      const nz = tree.children(id!).length, nw = tree.wiOf(id!).length
      if (nz || nw) { message.warning(`Vị trí còn ${nz} vị trí con, ${nw} hạng mục. Hãy xóa chúng trước`); return }
    }
    try {
      await q(sb.from(type === 'zone' ? 'zones' : 'work_items').delete().eq('id', id!))
      await reload(); setSel(null); message.success('Đã xóa')
    } catch (e: any) {
      message.error(e.message)
    }
  }

  const selZone = sel?.type === 'zone' && sel.id ? sel.id : null
  const lvl = sel?.type === 'zone' ? (sel.id ? tree.depth(sel.id) : sel.parent ? tree.depth(sel.parent) + 1 : 0) : 0
  const canSave = !!sel && (sel.type === 'project' ? isAdmin : editable)
  const canDel = !!sel && !!sel.id && !editing && (sel.type === 'project' ? isAdmin : deletable)   // xóa dự án: chỉ Quản trị (v3.3)
  const startEdit = () => { setEditing(true); setDirty(false); focusFirst() }
  // Esc: đang sửa → hỏi nếu chưa ghi rồi đóng khung; đang xem → đóng khung
  useEscape(sel && (() => leave(editing && dirty, () => { setSel(null); setEditing(false) })))
  const delTitle = sel?.type === 'project' ? `Xóa dự án ${project?.code}? Vị trí, hạng mục và kho dự án (còn trống) bị xóa theo.`
    : sel?.type === 'zone' ? 'Xóa vị trí này?' : 'Xóa hạng mục này?'
  if (!project && !isAdmin) return <NoProject />
  return (
    <div className="panel">
      <PageHeader title="Dự án, vị trí, hạng mục"
        sub="Vị trí chia bao nhiêu cấp cũng được (Tháp → Tầng → Căn → Phòng). Hạng mục (◆) gắn ở vị trí nào cũng được, là nơi nhận PO, phiếu, tiến độ. Dự án, vị trí, hạng mục đã phát sinh PO, phiếu, tiến độ thì không xóa được." extra={<>
        {isAdmin && <Button icon={<PlusOutlined />} onClick={() => open({ type: 'project' })}>Thêm dự án</Button>}
        {project && editable && <Button icon={<PlusOutlined />} onClick={() => open({ type: 'zone', parent: null })}>Thêm vị trí cấp 1</Button>}
        {project && editable && <Button onClick={() => setLevels(true)}>Tên các cấp</Button>}
        {project && editable && <Button onClick={() => setPaste(true)}>Dán từ Excel</Button>}
        {project && editable && <ImportButton def={imp.zones} />}
      </>} />
      <HotkeyBar actions={[
        { k: 'F1', disabled: true, hint: 'Bấm vào cây bên trái để xem' },
        { k: 'F2', run: !editing && !!sel?.id && canSave && startEdit, hint: sel?.id ? (canSave ? 'Sửa mục đang chọn' : 'Cần quyền Sửa') : 'Bấm vào cây bên trái để chọn' },
        { k: 'F3', run: editing && canSave && save, primary: editing, label: 'Ghi', hint: 'Ghi rồi về chế độ Xem' },
        { k: 'F4', run: !editing && project && editable && (() => open({ type: 'zone', parent: selZone })), label: selZone ? 'Vị trí con' : 'Vị trí cấp 1', hint: 'Thêm vị trí (đang chọn vị trí thì thêm vị trí con)' },
        { k: 'F5', run: () => document.querySelector<HTMLInputElement>('.tree-search input')?.focus(), label: 'Tìm' },
        { k: 'F8', run: canDel && (() => modalApi.confirm({ title: delTitle, okText: 'Xóa', okButtonProps: { danger: true }, cancelText: 'Thôi', onOk: del })), danger: true,
          hint: 'Xóa vị trí / hạng mục chưa phát sinh (cần tích Xóa), dự án chưa phát sinh (Quản trị). Dự án đã có số liệu: Hệ thống → Dữ liệu' },
      ]} extra={sel && <EscHint editing={editing} />} />
      <Row gutter={16}>
        <Col xs={24} md={12}>
          {project ? <>
            <Space wrap style={{ marginBottom: 8 }}>
              <Input.Search className="tree-search" allowClear placeholder="Tìm: sàn wc, T05, căn 05-01…" style={{ width: 260 }} onChange={(e) => setSearch(e.target.value)} />
              <Button size="small" onClick={() => setExpanded(allKeys)}>Mở hết</Button>
              <Button size="small" onClick={() => setExpanded(defKeys)}>Thu gọn</Button>
            </Space>
            <Tree showLine treeData={data} expandedKeys={search ? allKeys : expanded ?? defKeys} onExpand={(k) => setExpanded(k)}
              selectedKeys={sel?.id ? [(sel.type === 'project' ? 'p:' : sel.type === 'zone' ? 'z:' : 'w:') + sel.id] : []}
              onSelect={(k) => { const key = String(k[0] || ''); const [t, id] = key.split(':'); if (t === 'p') open({ type: 'project', id }); if (t === 'z') open({ type: 'zone', id }); if (t === 'w') open({ type: 'wi', id }) }} />
          </> : <Typography.Text type="secondary">Chưa có dự án. Bấm Thêm dự án.</Typography.Text>}
        </Col>
        <Col xs={24} md={12}>
          {sel && (
            <div style={{ border: '1px solid #eee', borderRadius: 6, padding: 12 }}>
              <Typography.Title level={5} style={{ marginTop: 0 }}>
                {sel.type === 'project' ? 'Dự án' : sel.type === 'zone' ? `Vị trí (${levelName(project, lvl)})` : 'Hạng mục'}{sel.id ? '' : ' mới'}
              </Typography.Title>
              {sel.type === 'zone' && (sel.id || sel.parent) && <Typography.Paragraph type="secondary" style={{ marginTop: -6 }}>
                {sel.id ? `${tree.path(sel.id)} · Mã đầy đủ ${tree.codePath(sel.id)}` : `Thuộc: ${tree.path(sel.parent!)}`}</Typography.Paragraph>}
              {sel.type === 'wi' && <Typography.Paragraph type="secondary" style={{ marginTop: -6 }}>
                Thuộc: {tree.path((sel.id ? workItems.find((w) => w.id === sel.id)?.zone_id : sel.parent) ?? '')}</Typography.Paragraph>}
              <div className="voucher-form" onKeyDownCapture={enterToNext()}>
              <Form form={form} layout="vertical" disabled={!editing || !canSave} onValuesChange={() => setDirty(true)}>
                {sel.type === 'project' && <>
                  <Row gutter={8}><Col span={8}><Form.Item name="code" label="Mã dự án" rules={[{ required: true }]}><Input disabled={!!sel.id} /></Form.Item></Col>
                    <Col span={16}><Form.Item name="name" label="Tên" rules={[{ required: true }]}><Input /></Form.Item></Col></Row>
                  <Form.Item name="owner_name" label="Chủ đầu tư"><Input /></Form.Item>
                  <Row gutter={8}><Col span={12}><Form.Item name="start_date" label="Ngày bắt đầu"><DatePicker format="DD/MM/YYYY" style={{ width: '100%' }} /></Form.Item></Col>
                    <Col span={12}><Form.Item name="end_date" label="Ngày kết thúc"><DatePicker format="DD/MM/YYYY" style={{ width: '100%' }} /></Form.Item></Col></Row>
                  <Form.Item name="cash_limit" label="Hạn mức phiếu chi (vượt thì cần Chỉ huy trưởng duyệt)" rules={[{ required: true }]}>
                    <InputNumber style={{ width: '100%' }} formatter={numFormatter} parser={numParser} addonAfter="đ" min={0} /></Form.Item>
                  {sel.id && <Form.Item name="active" label="Đang dùng" valuePropName="checked"><Switch /></Form.Item>}
                </>}
                {sel.type === 'zone' && <>
                  <Row gutter={8}><Col span={10}><Form.Item name="code" label="Mã" rules={[{ required: true }]} extra="Chỉ cần không trùng trong cùng vị trí cha"><Input placeholder="T05" /></Form.Item></Col>
                    <Col span={14}><Form.Item name="name" label="Tên" rules={[{ required: true }]}><Input placeholder="Tầng 05" /></Form.Item></Col></Row>
                  <Row gutter={8}><Col span={16}><Form.Item name="parent_id" label="Vị trí cha (trống = cấp 1)"><ZoneSelect style={{ width: '100%' }} /></Form.Item></Col>
                    <Col span={8}><Form.Item name="sort" label="Thứ tự"><InputNumber style={{ width: '100%' }} /></Form.Item></Col></Row>
                </>}
                {sel.type === 'wi' && <>
                  <Row gutter={8}><Col span={8}><Form.Item name="code" label="Mã" rules={[{ required: true }]} extra="Đặt giống nhau ở mọi tầng để lọc xuyên tầng"><Input placeholder="SWC" /></Form.Item></Col>
                    <Col span={16}><Form.Item name="name" label="Tên" rules={[{ required: true }]}><Input placeholder="Sàn WC" /></Form.Item></Col></Row>
                  <Row gutter={8}><Col span={8}><Form.Item name="unit" label="Đơn vị"><Input /></Form.Item></Col>
                    <Col span={8}><Form.Item name="design_qty" label="KL thiết kế"><InputNumber style={{ width: '100%' }} min={0} /></Form.Item></Col>
                    <Col span={8}><Form.Item name="sort" label="Thứ tự"><InputNumber style={{ width: '100%' }} /></Form.Item></Col></Row>
                </>}
              </Form>
              </div>
              <Space wrap>
                {canSave && !editing && <Button onClick={startEdit}>Sửa <span className="kbd">F2</span></Button>}
                {canSave && editing && <Button type="primary" onClick={save}>Ghi <span className="kbd">F3</span></Button>}
                {selZone && editable && !editing && <Button icon={<PlusOutlined />} onClick={() => open({ type: 'zone', parent: selZone })}>Vị trí con</Button>}
                {selZone && editable && !editing && <Button icon={<PlusOutlined />} onClick={() => open({ type: 'wi', parent: selZone })}>Hạng mục</Button>}
                {selZone && editable && <Button icon={<CopyOutlined />} onClick={() => setClone(selZone)}>Nhân bản</Button>}
                {canDel && (
                  <Popconfirm title={delTitle} okText="Xóa" okButtonProps={{ danger: true }} cancelText="Thôi" onConfirm={del}>
                    <Button danger icon={<DeleteOutlined />}>Xóa</Button>
                  </Popconfirm>
                )}
              </Space>
            </div>
          )}
        </Col>
      </Row>
      {paste && <PasteModal onClose={() => setPaste(false)} />}
      {levels && <LevelsModal onClose={() => setLevels(false)} />}
      {clone && <CloneModal src={clone} onClose={() => setClone(null)} />}
    </div>
  )
}

// Dán bảng từ Excel: dùng chung kiểm tra / ghi với "Nhập từ Excel" (imports.ts)
function PasteModal({ onClose }: { onClose: () => void }) {
  const imp = useImports()
  const { message } = AntApp.useApp()
  const [text, setText] = useState('')
  const [res, setRes] = useState<Checked[] | null>(null)
  const [busy, setBusy] = useState(false)
  const cols = ['Mã vị trí', 'Tên vị trí', 'Mã hạng mục', 'Tên hạng mục', 'Đơn vị', 'KL thiết kế']
  const check = async () => {
    const rows = text.split(/\r?\n/).map((l) => l.split('\t').map((s) => s.trim())).filter((r) => r[0])
      .map((r, i) => Object.fromEntries([['__n', i + 1], ...cols.map((c, j) => [c, r[j] ?? ''])])) as any[]
    setRes(await imp.zones.check(rows))
  }
  const run = async () => {
    const ok = (res || []).filter((r) => !r.err && !r.skip)
    setBusy(true)
    try { message.success(await imp.zones.commit(ok)); onClose() } catch (e: any) { message.error(e.message) } finally { setBusy(false) }
  }
  const bad = (res || []).filter((r) => r.err), ok = (res || []).filter((r) => !r.err && !r.skip)
  return (
    <Modal open width={760} title="Dán từ Excel" onCancel={onClose} confirmLoading={busy}
      okText={res ? `Tạo ${ok.length} dòng hợp lệ` : 'Kiểm tra'} onOk={res ? run : check} okButtonProps={{ disabled: !!res && !ok.length }}>
      <p>Copy các cột theo thứ tự: <b>{cols.join(' · ')}</b>. Mã vị trí ghi đầy đủ, nối bằng dấu chấm (<code>T1.T05.CH01</code>); dự án một cấp ghi mã phân khu như cũ.
        Vị trí mới cần một dòng có Tên vị trí; dòng bỏ trống hạng mục chỉ để tạo vị trí.</p>
      <Input.TextArea rows={10} value={text} onChange={(e) => { setText(e.target.value); setRes(null) }}
        placeholder={'T1\tTháp 1\nT1.T05\tTầng 05\nT1.T05.CH01\tCăn 05-01\tSB\tSàn bếp\tm²\t12,6'} />
      {res && <Alert style={{ marginTop: 8 }} type={bad.length ? 'error' : 'success'} showIcon
        message={`${ok.length} dòng hợp lệ, ${res.filter((r) => r.skip).length} dòng đã có (bỏ qua), ${bad.length} dòng lỗi`}
        description={bad.length > 0 && <ul style={{ margin: 0 }}>{bad.slice(0, 20).map((b) => <li key={b.n}>Dòng {b.n}: {b.err}</li>)}</ul>} />}
    </Modal>
  )
}

// Tên gọi các cấp: chỉ là nhãn (tiêu đề cột báo cáo), không bắt buộc đủ
function LevelsModal({ onClose }: { onClose: () => void }) {
  const { project, projectId, reload } = useApp()
  const { tree } = useLookups()
  const { message } = AntApp.useApp()
  const n = Math.max(tree.maxDepth + 1, 2, project?.level_names?.length || 0)
  const [names, setNames] = useState<string[]>(() => Array.from({ length: n }, (_, i) => project?.level_names?.[i] || ''))
  const save = async () => {
    try {
      const last = names.map((x) => x.trim()).reduce((m, x, i) => (x ? i : m), -1)
      await rpc('set_level_names', { p_project: projectId, p_names: names.slice(0, last + 1).map((x, i) => x.trim() || levelName(null, i)) })
      await reload(); message.success('Đã lưu'); onClose()
    } catch (e: any) { message.error(e.message) }
  }
  return (
    <Modal open title="Tên các cấp vị trí" onCancel={onClose} onOk={save} okText="Lưu">
      <Typography.Paragraph type="secondary">Chỉ là tên gọi, dùng làm tiêu đề cột trong báo cáo. Ví dụ chung cư: Tháp · Tầng · Khu / Căn · Phòng. Hạ tầng: Phân khu.</Typography.Paragraph>
      {names.map((x, i) => <Input key={i} addonBefore={`Cấp ${i + 1}`} value={x} placeholder={levelName(null, i)} style={{ marginBottom: 8 }}
        onChange={(e) => setNames((a) => a.map((y, j) => (j === i ? e.target.value : y)))} />)}
      <Button size="small" onClick={() => setNames((a) => [...a, ''])}>+ Thêm cấp</Button>
    </Modal>
  )
}

// Nhân bản một vị trí (kèm cây con + hạng mục) thành nhiều vị trí anh em: Tầng 05 → Tầng 06…30
function CloneModal({ src, onClose }: { src: string; onClose: () => void }) {
  const { tree, zoneById, reload } = useLookups()
  const { message } = AntApp.useApp()
  const z = zoneById(src)
  const digits = (String(z?.code).match(/(\d+)(?!.*\d)/) || [])[1] || ''
  const w = Math.max(digits.length, 1)
  const start = digits ? Number(digits) + 1 : 1
  const [from, setFrom] = useState<number | null>(start)
  const [to, setTo] = useState<number | null>(start)
  const [codePat, setCodePat] = useState(digits ? String(z.code).replace(new RegExp(digits + '(?!.*\\d)'), '{nn}') : z?.code + '{nn}')
  const [namePat, setNamePat] = useState(digits && String(z?.name).includes(digits) ? String(z.name).replace(digits, '{nn}') : z?.name + ' {nn}')
  const [find, setFind] = useState(digits)
  const [qty, setQty] = useState(true)
  const [busy, setBusy] = useState(false)
  const targets = useMemo(() => {
    if (!from || !to || to < from || to - from > 199) return []
    return Array.from({ length: to - from + 1 }, (_, i) => { const nn = String(from + i).padStart(w, '0'); return { code: codePat.split('{nn}').join(nn), name: namePat.split('{nn}').join(nn), repl: nn } })
  }, [from, to, codePat, namePat, w])
  const sibs = new Set(tree.children(z?.parent_id ?? null).map((x) => x.code))
  const nZ = tree.subtree(src).size - 1, nW = tree.subtreeWis(src).length
  const fresh = targets.filter((t) => !sibs.has(t.code) && t.code !== z?.code).length
  const run = async () => {
    setBusy(true)
    try {
      const r = await rpc('zone_clone', { p_src: src, p_targets: targets, p_qty: qty, p_find: find || null })
      await reload(); message.success(`Đã tạo ${r.zones} vị trí, ${r.work_items} hạng mục`); onClose()
    } catch (e: any) { message.error(e.message) } finally { setBusy(false) }
  }
  const sample = targets[0]
  return (
    <Modal open width={640} title={`Nhân bản ${z?.code} – ${z?.name}`} onCancel={onClose} onOk={run} confirmLoading={busy} okText={`Nhân bản ${targets.length} vị trí`}
      okButtonProps={{ disabled: !targets.length || !codePat.includes('{nn}') }}>
      <Typography.Paragraph type="secondary">Chép nguyên {nZ} vị trí con và {nW} hạng mục của {tree.path(src)} sang các vị trí cùng cấp. Vị trí đã có (trùng mã) thì chỉ bổ sung phần còn thiếu.</Typography.Paragraph>
      <Row gutter={[12, 8]}>
        <Col span={12}><div>Từ số</div><InputNumber value={from} onChange={(v) => setFrom(v === null ? null : Number(v))} min={0} style={{ width: '100%' }} /></Col>
        <Col span={12}><div>Đến số</div><InputNumber value={to} onChange={(v) => setTo(v === null ? null : Number(v))} min={0} style={{ width: '100%' }} /></Col>
        <Col span={12}><div>Mẫu mã ({'{nn}'} = số)</div><Input value={codePat} onChange={(e) => setCodePat(e.target.value)} /></Col>
        <Col span={12}><div>Mẫu tên</div><Input value={namePat} onChange={(e) => setNamePat(e.target.value)} /></Col>
        <Col span={24}><div>Trong tên vị trí con, thay chữ này bằng số mới (để trống = giữ nguyên tên)</div>
          <Input value={find} onChange={(e) => setFind(e.target.value)} style={{ width: 160 }} placeholder="05" /></Col>
        <Col span={24}><Checkbox checked={qty} onChange={(e) => setQty(e.target.checked)}>Chép cả KL thiết kế</Checkbox></Col>
      </Row>
      {sample && <Alert style={{ marginTop: 12 }} type="info" showIcon message={<>
        Sẽ tạo <b>{fresh}</b> vị trí mới × ({nZ} vị trí con, {nW} hạng mục). Ví dụ: <b>{sample.code} – {sample.name}</b>
        {find && <>, “{(tree.children(src)[0]?.name || '').replace(find, sample.repl)}”</>}</>} />}
      {to !== null && from !== null && to - from > 199 && <Alert style={{ marginTop: 8 }} type="warning" message="Mỗi lần tối đa 200 vị trí" />}
    </Modal>
  )
}

