// Bộ chạy "Lưu dữ liệu về PC" dùng chung cho màn Dữ liệu và hộp tự nhắc theo giờ (v3.3).
// Đặt ở khung app nên đang lưu mà chuyển màn hình vẫn chạy tiếp, và không chạy chồng hai lần.
import { createContext, useContext, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { App as AntApp, Button, List, Modal, Space, Tag, Typography } from 'antd'
import dayjs from 'dayjs'
import { useApp } from './context'
import { fmtQty } from './lib/format'
import { allowFolder, backupProject, canWriteFolder, folderReady, lastBackups, pickFolder, savedFolder } from './lib/backup'

export type Step = { text: string; tag?: [color: string, label: string] }
/** Hẹn giờ lưu: nhớ theo tài khoản trên trình duyệt của máy này. last: lần chạy / bỏ qua gần nhất; snooze: chưa nhắc trước giờ này */
export type AutoCfg = { on: boolean; time: string; last: number; snooze: number }
type Ctx = {
  list: any[]; dir: any; step: Record<string, Step>; busy: boolean; last: Record<string, any>; reloadLast: () => void
  choose: () => Promise<any>; run: (ids: any[]) => Promise<boolean>; auto: AutoCfg; setAuto: (c: Partial<AutoCfg>) => void
}
const BackupCtx = createContext<Ctx>(null as any)
export const useBackup = () => useContext(BackupCtx)

const MIN = 60_000
const OFF: AutoCfg = { on: false, time: '17:00', last: 0, snooze: 0 }
/** Đã qua giờ hẹn gần nhất mà chưa lưu. Máy tắt lúc tới giờ thì lần mở app sau nhắc bù. */
export function isDue(c: AutoCfg, now = dayjs()): boolean {
  if (!c.on || now.valueOf() < c.snooze) return false
  const [h, m] = c.time.split(':').map(Number)
  let t = now.hour(h).minute(m).second(0).millisecond(0)
  if (t.isAfter(now)) t = t.subtract(1, 'day')
  return c.last < t.valueOf()
}

export function BackupProvider({ children }: { children: ReactNode }) {
  const { isAdmin, projects, allProjects, profile, session, perm } = useApp()
  const { message } = AntApp.useApp()
  const list = isAdmin ? allProjects : projects          // Quản trị lưu được cả dự án đã xong
  const [last, setLast] = useState<Record<string, any>>({})
  const [dir, setDir] = useState<any>()
  const [step, setStep] = useState<Record<string, Step>>({})
  const [busy, setBusy] = useState(false)
  const [popup, setPopup] = useState(false)
  const key = 'btc-tu-sao-luu:' + session!.user.id
  const read = (): AutoCfg => { try { return { ...OFF, ...JSON.parse(localStorage.getItem(key) || '{}') } } catch { return OFF } }
  const [auto, setAutoState] = useState<AutoCfg>(read)
  const setAuto = (c: Partial<AutoCfg>) => { const v = { ...read(), ...c }; localStorage.setItem(key, JSON.stringify(v)); setAutoState(v) }

  const reloadLast = () => { lastBackups().then(setLast).catch((e) => message.error(e.message)) }
  useEffect(() => { reloadLast(); if (canWriteFolder()) savedFolder().then(setDir) }, [])
  // Đang lưu mà đóng tab: trình duyệt hỏi lại
  useEffect(() => {
    if (!busy) return
    const stop = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', stop)
    return () => window.removeEventListener('beforeunload', stop)
  }, [busy])

  const choose = async () => { try { const d = await pickFolder(); if (d) setDir(d); return d } catch (e: any) { message.error(e.message) } }
  const run = async (ids: any[]): Promise<boolean> => {
    if (busy) return false
    const root = dir ?? await choose()
    if (!root) return false
    try { if (!await allowFolder(root)) { message.warning('Trình duyệt chưa được phép ghi vào thư mục này'); return false } }
    catch { message.error('Không mở được thư mục đã chọn, hãy chọn lại (F5)'); return false }
    setBusy(true); setStep({}); setAuto({ snooze: Date.now() + 60 * MIN })     // tab khác không nhắc chồng khi đang chạy
    let bad = 0
    for (const p of list.filter((x) => ids.includes(x.id))) {
      const say = (text: string, tag?: [string, string]) => setStep((s) => ({ ...s, [p.id]: { text, tag } }))
      try {
        const r = await backupProject({ root, project: p, user: { name: profile?.full_name, email: session!.user.email! }, perm, onStep: say })
        if (r.missing) bad++
        say(`Số liệu khớp với web · ${fmtQty(r.files)} ảnh (${fmtQty(r.newFiles)} mới) · thư mục ${r.folder}${r.missing ? '. Thử lưu lại; vẫn thiếu thì ảnh đã mất trên web' : ''}`, r.missing ? ['orange', `Thiếu ${r.missing} ảnh`] : ['green', 'Xong'])
      } catch (e: any) { bad++; say((e?.name === 'NotFoundError' ? 'thư mục đã bị xóa hoặc đổi chỗ, hãy chọn lại (F5)' : e.message), ['red', 'Lỗi']) }
    }
    setBusy(false); setAuto({ last: Date.now(), snooze: 0 }); reloadLast()
    if (bad) message.warning(`${bad} dự án chưa lưu trọn vẹn, xem cột Kết quả`); else message.success('Đã lưu dữ liệu về PC')
    return true
  }

  // Tới giờ hẹn → mở hộp lưu. Đã được phép ghi thư mục thì chạy luôn, chưa thì chờ bấm một nút (trình duyệt bắt buộc).
  const ids = projects.map((p) => p.id)
  useEffect(() => {
    if (!auto.on || !canWriteFolder() || !ids.length || busy || popup) return
    const check = async () => {
      if (!isDue(read())) return
      setAuto({ snooze: Date.now() + 15 * MIN })
      setStep({}); setPopup(true)
      if (dir && await folderReady(dir)) run(ids)
    }
    const t = setInterval(check, 20_000), t0 = setTimeout(check, 1500)
    return () => { clearInterval(t); clearTimeout(t0) }
  }, [auto.on, auto.time, dir, busy, popup, ids.join()])
  const finished = !busy && Object.keys(step).length > 0

  return (
    <BackupCtx.Provider value={{ list, dir, step, busy, last, reloadLast, choose, run, auto, setAuto }}>
      {children}
      <Modal open={popup} title={`Tới giờ lưu dữ liệu về PC (${auto.time})`} width={640} maskClosable={false} onCancel={() => setPopup(false)}
        footer={<Space wrap>
          {!busy && !finished && <Button onClick={() => { setAuto({ last: Date.now(), snooze: 0 }); setPopup(false) }}>Bỏ qua hôm nay</Button>}
          {!busy && !finished && <Button onClick={() => setPopup(false)}>Để sau 15 phút</Button>}
          {!busy && !finished && <Button type="primary" autoFocus onClick={() => run(ids)}>Lưu ngay</Button>}
          {busy && <Button onClick={() => setPopup(false)}>Ẩn, vẫn lưu tiếp</Button>}
          {finished && <Button type="primary" onClick={() => setPopup(false)}>Đóng</Button>}
        </Space>}>
        <Typography.Paragraph type="secondary">Thư mục: <b>{dir?.name ?? 'chưa chọn (bấm Lưu ngay để chọn)'}</b>. Phiếu đang nhập dở phía sau không bị mất.</Typography.Paragraph>
        <List size="small" dataSource={projects} renderItem={(p: any) => <List.Item><div><b>{p.code}</b> – {p.name}
          <div>{step[p.id] ? <>{step[p.id].tag && <Tag color={step[p.id].tag![0]}>{step[p.id].tag![1]}</Tag>}{step[p.id].text}</> : <Typography.Text type="secondary">Chờ lưu</Typography.Text>}</div></div></List.Item>} />
      </Modal>
    </BackupCtx.Provider>
  )
}
