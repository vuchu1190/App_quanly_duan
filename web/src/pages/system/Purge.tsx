// Xóa dữ liệu dự án (v3.3) – chỉ Quản trị. Khóa sổ, phiếu đã ghi sổ không chặn. Chốt an toàn: gõ đúng mã dự án.
import { useEffect, useState } from 'react'
import { Alert, App as AntApp, Button, Input, Radio, Select, Space, Typography } from 'antd'
import { useApp, useLookups } from '../../context'
import { useBackup } from '../../backupctx'
import { fmtDateTime, fmtQty } from '../../lib/format'
import { lastBackups } from '../../lib/backup'
import { changesSince, cleanFiles, orphanFolders } from '../../lib/purge'
import { rpc } from '../../lib/supabase'
import { HotkeyBar } from '../../hotkeys'
import { optFilter } from '../../lib/text'

type Mode = 'data' | 'all'
const COUNT_LABEL: [string, string][] = [['stock_vouchers', 'phiếu kho'], ['pos', 'PO'], ['cash_vouchers', 'phiếu quỹ'], ['asset_vouchers', 'phiếu bàn giao'], ['assets', 'thẻ TS, CCDC'], ['progress_updates', 'lần cập nhật tiến độ'], ['zones', 'vị trí'], ['work_items', 'hạng mục'], ['audit_log', 'dòng Nhật ký']]

export default function Purge() {
  const { allProjects, reload } = useApp()
  const { reload: reloadLk } = useLookups()
  const { busy: backing, reloadLast } = useBackup()
  const { message } = AntApp.useApp()
  const [id, setId] = useState<string>()
  const [mode, setMode] = useState<Mode>()
  const [code, setCode] = useState('')
  const [counts, setCounts] = useState<Record<string, number>>()
  const [saved, setSaved] = useState<{ at?: string; changes: number }>()
  const [step, setStep] = useState('')
  const [done, setDone] = useState('')
  const [orphans, setOrphans] = useState<string[]>([])
  const p = allProjects.find((x) => x.id === id)

  const loadInfo = async (pid: string) => {
    const [c, b] = await Promise.all([rpc('project_counts', { p: pid }), lastBackups(true)])
    const at = b[pid]?.created_at
    setCounts(c); setSaved({ at, changes: at ? await changesSince(pid, at) : 0 })
  }
  const pick = (pid?: string) => { setId(pid); setCode(''); setCounts(undefined); setSaved(undefined); setDone(''); if (pid) loadInfo(pid).catch((e) => message.error(e.message)) }
  const findOrphans = () => orphanFolders(allProjects.map((x) => x.id)).then(setOrphans).catch(() => undefined)
  useEffect(() => { findOrphans() }, [allProjects.length])

  const ready = !!p && !!mode && code.trim() === p.code && !step && !backing
  const run = async () => {
    const name = `${p!.code} – ${p!.name}`, pid = p!.id
    setDone(''); setStep('Đang xóa số liệu…')
    let ok = false
    try {
      const c = await rpc<Record<string, number>>('project_purge', { p_id: pid, p_mode: mode, p_code: code.trim() })
      ok = true
      const n = await cleanFiles(pid, setStep)
      setDone(`${mode === 'all' ? 'Đã xóa cả dự án' : 'Đã xóa số liệu của'} ${name}: ${fmtQty(c.stock_vouchers)} phiếu kho, ${fmtQty(c.pos)} PO, ${fmtQty(c.cash_vouchers)} phiếu quỹ, ${fmtQty(c.assets)} thẻ, ${fmtQty(n)} ảnh.`)
    } catch (e: any) { message.error(ok ? 'Số liệu đã xóa xong, nhưng dọn ảnh bị lỗi: ' + e.message + (mode === 'all' ? '' : '. Bấm xóa lại để dọn tiếp') : e.message, 8) }
    setStep(''); setCode('')
    if (ok) {
      if (mode === 'all') { setId(undefined); setCounts(undefined); setSaved(undefined) } else loadInfo(pid).catch(() => undefined)
      await reload(); await reloadLk(); reloadLast(); findOrphans()
    }
  }
  const cleanOrphans = async () => {
    try { let n = 0; for (const f of orphans) n += await cleanFiles(f, setStep); message.success(`Đã dọn ${fmtQty(n)} ảnh`) } catch (e: any) { message.error(e.message) }
    setStep(''); findOrphans()
  }
  return (
    <div style={{ maxWidth: 820 }}>
      <HotkeyBar actions={[{ k: 'F8', show: true, run: ready && run, danger: true, primary: ready, loading: !!step, label: mode === 'all' ? 'Xóa cả dự án' : 'Xóa dữ liệu', hint: 'Chọn dự án, mức xóa và gõ đúng mã dự án thì nút mới bấm được' }]}
        extra={step && <Typography.Text style={{ alignSelf: 'center' }}>{step}</Typography.Text>} />
      {done && <Alert type="success" showIcon style={{ marginBottom: 12 }} message={done} />}
      {orphans.length > 0 && !step && <Alert type="warning" showIcon style={{ marginBottom: 12 }} message={`Còn ảnh của ${orphans.length} dự án đã xóa chưa dọn`} action={<Button size="small" onClick={cleanOrphans}>Dọn ảnh</Button>} />}
      <Space direction="vertical" size={16} style={{ width: '100%' }}>
        <div>
          <Typography.Text strong>1. Dự án</Typography.Text><br />
          <Select showSearch filterOption={optFilter} placeholder="Chọn dự án cần xóa" style={{ width: '100%', maxWidth: 460, marginTop: 4 }} value={id} onChange={pick} disabled={!!step}
            options={allProjects.map((x) => ({ value: x.id, label: `${x.code} – ${x.name}` }))} />
          {counts && <div style={{ marginTop: 6 }}>Đang có: {COUNT_LABEL.filter(([k]) => counts[k]).map(([k, l]) => `${fmtQty(counts[k])} ${l}`).join(' · ') || 'chưa có dữ liệu'}</div>}
          {saved && (saved.at
            ? <Typography.Text type={saved.changes ? 'warning' : 'success'}>Bản lưu đủ gần nhất: {fmtDateTime(saved.at)}{saved.changes ? `, sau đó có thêm ${fmtQty(saved.changes)} thay đổi chưa lưu về PC` : ', chưa có thay đổi nào sau đó'}</Typography.Text>
            : <Typography.Text type="danger">Dự án này chưa có bản lưu đủ trên PC. Xóa là mất hẳn.</Typography.Text>)}
        </div>
        <div>
          <Typography.Text strong>2. Mức xóa</Typography.Text>
          <Radio.Group value={mode} onChange={(e) => setMode(e.target.value)} disabled={!!step} style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 6 }}>
            <Radio value="data"><b>Xóa số liệu, giữ khung.</b> Xóa phiếu kho, PO, quỹ, bàn giao, thẻ TS CCDC, tiến độ, khóa sổ, Nhật ký, ảnh. Giữ vị trí, hạng mục, người được làm việc.</Radio>
            <Radio value="all"><b>Xóa cả dự án.</b> Xóa mọi thứ ở trên, cộng thêm vị trí, hạng mục và chính dự án.</Radio>
          </Radio.Group>
        </div>
        <div>
          <Typography.Text strong>3. Gõ mã dự án để xác nhận</Typography.Text><br />
          <Input value={code} onChange={(e) => setCode(e.target.value)} disabled={!p || !!step} placeholder={p?.code ?? 'Chọn dự án trước'} aria-label="Gõ mã dự án để xác nhận" autoComplete="off" style={{ width: 220, marginTop: 4 }} />
          {p && code.trim() && code.trim() !== p.code && <Typography.Text type="danger" style={{ marginLeft: 8 }}>Chưa đúng mã {p.code}</Typography.Text>}
        </div>
        <Alert type="error" showIcon message="Xóa cả phiếu đã ghi sổ và tháng đã khóa sổ. Không khôi phục được trên web." description="Luôn giữ: danh mục dùng chung, tài khoản, thẻ đã chuyển sang dự án khác, một dòng Nhật ký ghi ai xóa và lúc nào." />
      </Space>
    </div>
  )
}
