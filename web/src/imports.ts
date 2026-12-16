// Định nghĩa nhập Excel cho từng phân hệ: cột mẫu, kiểm tra từng dòng, ghi vào cơ sở dữ liệu.
// Danh mục: mã đã có thì báo và bỏ qua. Phiếu / PO: luôn lưu Nháp, kiểm tra xong mới ghi sổ.
import { useApp, useLookups } from './context'
import { sb, q, fetchAll } from './lib/supabase'
import { fmtDate, toISO } from './lib/format'
import { cmp } from './lib/tree'
import { CASH_SOURCES, STOCK_TYPES } from './lib/constants'
import { date, errs, findBy, norm, num, txt } from './lib/importer'
import type { Checked, ImportDef, Row } from './lib/importer'

const pick = (map: Record<string, string>, v: any) => map[norm(v)]
const dupCheck = () => { const seen = new Set<string>(); return (k: string) => { if (seen.has(k)) return true; seen.add(k); return false } }

export function useImports() {
  const { projectId, project, isAdmin } = useApp()
  const lk = useLookups()
  const { units, crews, reasons, expenseCats, warehouses, items, workItems } = lk

  const zoneOf = (v: any) => lk.tree.find(txt(v))
  const wiOf = (z: any, v: any) => z && findBy(workItems.filter((w) => w.zone_id === z.id), v)
  const vtOf = (v: any) => findBy(items.filter((i) => i.kind === 'VT'), v)

  // Cột vị trí ở mẫu PO, phiếu kho, phiếu thu chi: "Mã vị trí" (file cũ ghi "Mã phân khu" vẫn nhận)
  const zCode = (r: Row) => txt(r['Mã vị trí'] ?? r['Mã phân khu']).replace(/\s*\.\s*/g, '.')
  const ZONE_NOTE = 'Mã vị trí: ghi mã đầy đủ từ cấp 1, nối bằng dấu chấm, tối đa 8 cấp (T1 · T1.T05.KC · T1.T05.CH01.WC1). Mã chỉ có ở một chỗ thì ghi mã đơn cũng được. Mã hạng mục là mã gắn ở đúng vị trí đó. Tra và copy mã ở sheet "Mã vị trí – hạng mục".'
  // Sheet tra mã: mọi hạng mục của dự án đang chọn, kèm mã vị trí đầy đủ (chỉ tạo khi bấm Tải file mẫu)
  const zoneSheet = () => ({ name: 'Mã vị trí – hạng mục', rows: [['Mã vị trí', 'Đường dẫn', 'Số cấp', 'Mã hạng mục', 'Tên hạng mục', 'ĐVT'],
    ...workItems.map((w) => ({ w, p: lk.tree.codePath(w.zone_id) })).filter((x) => x.p).sort((a, b) => cmp(a.p, b.p) || cmp(a.w.code, b.w.code))
      .map(({ w, p }) => [p, lk.tree.path(w.zone_id), lk.tree.depth(w.zone_id) + 1, w.code, w.name, w.unit])] })

  // ---------- Vật tư, CCDC, tài sản ----------
  const items_: ImportDef = {
    title: 'Nhập danh mục vật tư từ Excel', file: 'mau-nhap-vat-tu.xlsx',
    headers: ['Mã*', 'Tên*', 'Loại*', 'Phân loại', 'ĐVT*', 'Quy cách', 'Ghi chú'],
    sample: [['DA-GRA-30', 'Đá granite đỏ Ruby 30mm', 'Vật tư', 'VT chính', 'm²', '600x600', ''], ['KEO-OP', 'Keo dán đá', 'Vật tư', 'VT phụ', 'kg', '', '']],
    notes: ['Loại: Vật tư. Phân loại: VT chính / VT phụ. CCDC, tài sản nhập ở Tài sản & CCDC → Sổ (nút Nhập từ Excel).', 'ĐVT ghi mã hoặc tên đơn vị đã có ở Danh mục khác → Đơn vị tính (m², md, tấm, kg, bao, cái...).', 'Mã đã có trong danh mục sẽ được báo lại và bỏ qua, không ghi đè.'],
    check: async (rows) => {
      const dup = dupCheck()
      return rows.map((r) => {
        const code = txt(r['Mã']), kind = pick({ 'vat tu': 'VT', vt: 'VT', ccdc: 'CCDC', 'tai san': 'TS', ts: 'TS' }, r['Loại'])
        const cat = pick({ 'vt chinh': 'CHINH', chinh: 'CHINH', 'vt phu': 'PHU', phu: 'PHU' }, r['Phân loại'])
        const u = findBy(units, r['ĐVT'])
        const label = `${code} – ${txt(r['Tên'])} (${txt(r['Loại'])}, ${txt(r['ĐVT'])})`
        if (code && items.some((i) => norm(i.code) === norm(code))) return { n: r.__n, label, skip: 'Mã đã có trong danh mục, bỏ qua' }
        const err = errs(!code && 'Thiếu mã', code && dup(norm(code)) && 'Mã trùng trong file', !txt(r['Tên']) && 'Thiếu tên', !kind && 'Loại phải là Vật tư', kind && kind !== 'VT' && 'CCDC, tài sản nhập ở Sổ tài sản & CCDC',
          kind === 'VT' && !cat && 'Vật tư phải ghi Phân loại: VT chính / VT phụ', !u && `Chưa có đơn vị "${txt(r['ĐVT'])}"`)
        return { n: r.__n, label, err, data: { code, name: txt(r['Tên']), kind, category: kind === 'VT' ? cat : null, unit_id: u?.id, spec: txt(r['Quy cách']) || null, note: txt(r['Ghi chú']) || null } }
      })
    },
    commit: async (ok) => { await q(sb.from('items').insert(ok.map((x) => x.data))); await lk.reload(); return `Đã thêm ${ok.length} mã vào danh mục.` },
  }

  // ---------- Tổ đội ----------
  const crews_: ImportDef = {
    title: 'Nhập tổ đội thi công từ Excel', file: 'mau-nhap-to-doi.xlsx',
    headers: ['Mã*', 'Tên*', 'Tổ trưởng', 'Điện thoại'],
    sample: [['TD-HUNG', 'Tổ đội anh Hùng', 'Nguyễn Văn Hùng', '0900000000']],
    notes: ['Mã đã có sẽ được báo lại và bỏ qua.'],
    check: async (rows) => {
      const dup = dupCheck()
      return rows.map((r) => {
        const code = txt(r['Mã']), label = `${code} – ${txt(r['Tên'])}`
        if (code && crews.some((c) => norm(c.code) === norm(code))) return { n: r.__n, label, skip: 'Mã đã có, bỏ qua' }
        return { n: r.__n, label, err: errs(!code && 'Thiếu mã', code && dup(norm(code)) && 'Mã trùng trong file', !txt(r['Tên']) && 'Thiếu tên'),
          data: { code, name: txt(r['Tên']), leader: txt(r['Tổ trưởng']) || null, phone: txt(r['Điện thoại']) || null } }
      })
    },
    commit: async (ok) => { await q(sb.from('crews').insert(ok.map((x) => x.data))); await lk.reload(); return `Đã thêm ${ok.length} tổ đội.` },
  }

  // ---------- Vị trí (nhiều cấp), hạng mục ----------
  // Mã vị trí ghi đầy đủ theo cây, nối bằng dấu chấm: T1.T05.CH01.WC1. Dự án một cấp: PK1.
  const zones_: ImportDef = {
    title: `Nhập vị trí, hạng mục cho dự án ${project?.code ?? ''}`, file: 'mau-nhap-vi-tri-hang-muc.xlsx',
    headers: ['Mã vị trí*', 'Tên vị trí', 'Mã hạng mục', 'Tên hạng mục', 'Đơn vị', 'KL thiết kế'],
    sample: [['T1', 'Tháp 1', '', '', '', ''], ['T1', '', 'SS', 'Sàn sảnh tầng 1', 'm²', 320], ['T1.T05', 'Tầng 05', '', '', '', ''],
      ['T1.T05.KC', 'Khu chung', 'SHL', 'Sàn hành lang', 'm²', 182.4], ['T1.T05.CH01', 'Căn 05-01', 'SB', 'Sàn bếp', 'm²', 12.6],
      ['T1.T05.CH01.WC1', 'Nhà WC 1', 'SWC', 'Sàn WC', 'm²', 4.8], ['T1.T05.CH01.WC1', '', 'TWC', 'Tường WC', 'm²', 18.5]],
    notes: ['Mã vị trí ghi đầy đủ từ cấp 1, nối bằng dấu chấm (T1.T05.CH01). Dự án chỉ có phân khu thì ghi mã phân khu như cũ (PK1).',
      'Vị trí chưa có sẽ được tạo: cần Tên vị trí ở ít nhất một dòng của vị trí đó. Dòng chỉ có mã + tên vị trí (bỏ trống hạng mục) dùng để tạo vị trí trung gian.',
      'Vị trí, hạng mục đã có thì bỏ qua. Đơn vị để trống = m². Nhiều tầng giống nhau: nhập một tầng rồi dùng nút "Nhân bản" trên cây.'],
    check: async (rows) => {
      const dup = dupCheck()
      const zc = zCode
      const zn = (r: Row) => txt(r['Tên vị trí'] ?? r['Tên phân khu'])
      const newName = new Map<string, string>()
      rows.forEach((r) => { const k = norm(zc(r)); if (k && zn(r) && !newName.has(k)) newName.set(k, zn(r)) })
      return rows.map((r) => {
        const path = zc(r), wc = txt(r['Mã hạng mục']), segs = path.split('.').filter(Boolean)
        const prefixes = segs.map((_, i) => segs.slice(0, i + 1).join('.'))
        const missing = prefixes.filter((p) => !lk.tree.byPath(p))
        const noName = missing.filter((p) => !newName.has(norm(p)))
        const z = lk.tree.byPath(path)
        const label = wc ? `${path} · ${wc} – ${txt(r['Tên hạng mục'])} (${txt(r['Đơn vị']) || 'm²'}, KL ${txt(r['KL thiết kế']) || 0})` : `${path} – ${zn(r)} (vị trí)`
        if (!wc && z) return { n: r.__n, label, skip: 'Vị trí đã có, bỏ qua' }
        if (wc && z && workItems.some((w) => w.zone_id === z.id && norm(w.code) === norm(wc))) return { n: r.__n, label, skip: 'Hạng mục đã có, bỏ qua' }
        const kl = txt(r['KL thiết kế']) ? num(r['KL thiết kế']) : 0
        return { n: r.__n, label, err: errs(!segs.length && 'Thiếu mã vị trí', segs.length > 8 && 'Tối đa 8 cấp', !wc && !zn(r) && 'Dòng vị trí cần Tên vị trí',
          wc && !txt(r['Tên hạng mục']) && 'Thiếu tên hạng mục', wc && dup(norm(path) + '|' + norm(wc)) && 'Trùng trong file', kl === null && 'KL thiết kế không phải số',
          noName.length > 0 && `Vị trí mới chưa có tên: ${noName.join(', ')}`),
          data: { segs, names: missing.map((p) => [norm(p), newName.get(norm(p))]), code: wc, name: txt(r['Tên hạng mục']), unit: txt(r['Đơn vị']) || 'm²', design_qty: kl || 0 } }
      })
    },
    commit: async (ok) => {
      const ids = new Map<string, string>(lk.zones.map((z) => [norm(lk.tree.codePath(z.id)), z.id])); let nz = 0, nw = 0
      const names = new Map<string, string>(ok.flatMap((x) => x.data.names))
      for (const { data: d } of ok) {
        for (let i = 0; i < d.segs.length; i++) {
          const p = norm(d.segs.slice(0, i + 1).join('.'))
          if (ids.has(p)) continue
          const parent = i ? ids.get(norm(d.segs.slice(0, i).join('.'))) : null
          const z = await q(sb.from('zones').insert({ project_id: projectId, parent_id: parent, code: d.segs[i], name: names.get(p) || d.segs[i], sort: ids.size + 1 }).select().single())
          ids.set(p, z.id); nz++
        }
      }
      const wis = ok.filter((x) => x.data.code)
      if (wis.length) await q(sb.from('work_items').insert(wis.map(({ data: d }, i) => ({ zone_id: ids.get(norm(d.segs.join('.'))), code: d.code, name: d.name, unit: d.unit, design_qty: d.design_qty, sort: i }))))
      nw = wis.length
      await lk.reload(); return `Đã tạo ${nz} vị trí, ${nw} hạng mục.`
    },
  }

  // ---------- PO ----------
  // Dòng ví dụ lấy mã thật của dự án đang chọn (hạng mục ở cấp nông nhất, giữa, sâu nhất) để tải mẫu về là nhập thử được ngay
  const poSample = (): any[][] => {
    const vt = items.filter((i) => i.kind === 'VT')
    if (!workItems.length || !vt.length) return [['1', 'Gốc', '01/12/2026', 'Bóc KL bản vẽ rev 02', 'T1', 'SS', 'DA-GRA-30', 320, '05/12/2026', ''],
      ['1', '', '', '', 'T1.T05.KC', 'SHL', 'DA-GRA-30', 182.4, '05/12/2026', ''], ['2', 'Bổ sung', '08/12/2026', 'Bổ sung', 'T1.T05.CH01.WC1', 'SWC', 'DA-MAR-18', 4.8, '15/12/2026', '']]
    const ws = [...workItems].filter((w) => lk.tree.codePath(w.zone_id)).sort((a, b) => lk.tree.depth(a.zone_id) - lk.tree.depth(b.zone_id))
    const picks = [...new Set([ws[0], ws[Math.floor(ws.length / 2)], ws[ws.length - 1]])].filter(Boolean)
    const today = fmtDate(new Date()), need = fmtDate(new Date(Date.now() + 7 * 864e5))
    return picks.map((w, i) => ['1', i ? '' : 'Gốc', i ? '' : today, i ? '' : 'Thử nhập PO từ Excel', lk.tree.codePath(w.zone_id), w.code, vt[i % vt.length].code, 10, need,
      `Ví dụ ${lk.tree.depth(w.zone_id) + 1} cấp`])
  }
  const poTypes: Record<string, string> = { goc: 'GOC', 'bo sung': 'BO_SUNG', 'phat sinh': 'PHAT_SINH' }
  const pos_: ImportDef = {
    title: `Nhập PO từ Excel – dự án ${project?.code ?? ''}`, file: 'mau-nhap-po.xlsx',
    headers: ['Số PO tạm*', 'Loại PO', 'Ngày', 'Căn cứ*', 'Mã vị trí*', 'Mã hạng mục*', 'Mã vật tư*', 'Khối lượng*', 'Ngày cần', 'Ghi chú'],
    sample: poSample(), sheets: () => [zoneSheet()],
    notes: ['Các dòng cùng "Số PO tạm" gộp thành một PO. Loại PO, Ngày, Căn cứ lấy ở dòng đầu của PO đó.', 'Loại PO: Gốc / Bổ sung / Phát sinh (trống = Gốc). Ngày dạng dd/mm/yyyy (trống = hôm nay).', 'PO được lưu Nháp. QS mở ra kiểm tra rồi bấm Gửi (hoặc "Gửi các PO nháp" trên danh sách).', ZONE_NOTE,
      'Dòng ví dụ lấy mã thật của dự án đang chọn: giữ nguyên rồi Nhập là tạo thử được một PO nháp (xóa đi nếu không cần).'],
    check: async (rows) => {
      const head = new Map<string, Row>(); rows.forEach((r) => { const k = txt(r['Số PO tạm']); if (k && !head.has(k)) head.set(k, r) })
      return rows.map((r) => {
        const g = txt(r['Số PO tạm']), h = head.get(g) || r
        const z = zoneOf(zCode(r)), w = wiOf(z, r['Mã hạng mục']), it = vtOf(r['Mã vật tư']), kl = num(r['Khối lượng'])
        const t = txt(h['Loại PO']) ? pick(poTypes, h['Loại PO']) : 'GOC', d = txt(h['Ngày']) ? date(h['Ngày']) : null, nd = txt(r['Ngày cần']) ? date(r['Ngày cần']) : null
        const basis = rows.filter((x) => txt(x['Số PO tạm']) === g).map((x) => txt(x['Căn cứ'])).find(Boolean)
        return { n: r.__n, group: g ? 'PO ' + g : undefined, label: `${zCode(r)} · ${txt(r['Mã hạng mục'])} · ${txt(r['Mã vật tư'])} × ${txt(r['Khối lượng'])}`,
          err: errs(!g && 'Thiếu Số PO tạm', !t && 'Loại PO phải là Gốc / Bổ sung / Phát sinh', txt(h['Ngày']) && !d && 'Ngày sai (dd/mm/yyyy)', !basis && 'PO thiếu Căn cứ',
            !z && `Chưa có vị trí "${zCode(r)}" (ghi mã đầy đủ, ví dụ T1.T05.CH01)`, z && !w && `Chưa có hạng mục "${txt(r['Mã hạng mục'])}"`, !it && `Chưa có vật tư "${txt(r['Mã vật tư'])}"`,
            (kl === null || kl <= 0) && 'Khối lượng phải là số > 0', txt(r['Ngày cần']) && !nd && 'Ngày cần sai (dd/mm/yyyy)'),
          data: { g, po_type: t, date: d ? toISO(d) : toISO(new Date()), basis, line: { zone_id: z?.id, work_item_id: w?.id, item_id: it?.id, qty: kl, need_date: nd ? toISO(nd) : null, note: txt(r['Ghi chú']) || null } } }
      })
    },
    commit: async (ok) => {
      const central = warehouses.find((w) => w.kind === 'central')?.id
      const groups = [...new Set(ok.map((x) => x.data.g))]; const nos: string[] = []
      for (const g of groups) {
        const ls = ok.filter((x) => x.data.g === g), d = ls[0].data
        const po = await q(sb.from('pos').insert({ project_id: projectId, date: d.date, po_type: d.po_type, basis: d.basis, source_wh_id: central, attachments: [] }).select().single())
        await q(sb.from('po_lines').insert(ls.map((x, i) => ({ ...x.data.line, po_id: po.id, sort: i }))))
        nos.push(po.no)
      }
      return `Đã tạo ${groups.length} PO nháp: ${nos.join(', ')}. Mở từng PO kiểm tra rồi bấm Gửi.`
    },
  }

  // ---------- Phiếu kho ----------
  const stockTypeMap: Record<string, string> = {}
  Object.entries(STOCK_TYPES).forEach(([k, t]) => { stockTypeMap[norm(k)] = k; stockTypeMap[norm(t.label)] = k; stockTypeMap[norm(t.short)] = k })
  Object.assign(stockTypeMap, { 'nhap kho': 'NK', 'xuat thi cong': 'XK', 'tra lai': 'TL', 'tra lai kho du an': 'TL', 'tra kho tong': 'TT', 'xuat huy': 'XH', 'huy': 'XH', 'ton dau ky': 'DK' })
  const stock_: ImportDef = {
    title: `Nhập phiếu kho từ Excel – dự án ${project?.code ?? ''}`, file: 'mau-nhap-phieu-kho.xlsx', sheets: () => [zoneSheet()],
    headers: ['Số phiếu tạm*', 'Loại phiếu*', 'Ngày*', 'Số PO', 'Số phiếu kho tổng', 'Mã tổ đội', 'Mã lý do hủy', 'Lý do trả kho tổng', 'Người giao', 'Người nhận', 'Diễn giải', 'Mã vị trí', 'Mã hạng mục', 'Mã vật tư*', 'Số lượng*', 'Ghi chú'],
    sample: [
      ['1', 'NK', '02/12/2026', 'PO-CT4-2026-0001', 'PX-001', '', '', '', '', '', '', '', '', 'DA-GRA-30', 700, ''],
      ['2', 'XK', '03/12/2026', '', '', 'TD-HUNG', '', '', '', '', '', 'T1.T05.KC', 'SHL', 'DA-GRA-30', 400, ''],
      ['3', 'TL', '05/12/2026', '', '', 'TD-HUNG', '', '', '', '', 'Hàng lỗi', 'T1.T05.KC', 'SHL', 'DA-GRA-30', 15, '10 tấm nứt'],
      ['4', 'XH', '06/12/2026', '', '', '', 'VO-CAT', '', '', '', '', '', '', 'DA-GRA-30', 15, ''],
      ['5', 'TT', '08/12/2026', 'PO-CT4-2026-0001', '', '', '', 'Sai màu vân', '', '', '', 'T1.T05.CH01.WC1', 'SWC', 'DA-GRA-20', 30, ''],
    ],
    notes: ['Các dòng cùng "Số phiếu tạm" gộp thành một phiếu; thông tin chung (loại, ngày, PO, tổ đội, lý do...) lấy ở dòng đầu của phiếu.',
      'Loại phiếu: NK (nhập kho dự án), XK (xuất thi công), TL (thi công trả lại kho dự án), TT (trả kho tổng), XH (xuất hủy), DK (tồn đầu kỳ, chỉ Quản trị).',
      'NK, TT: Số PO không bắt buộc (để trống = hàng Ngoài PO). Có ghi PO thì PO phải đã gửi; PO có nhiều dòng cùng vật tư thì ghi thêm Mã vị trí + Mã hạng mục để biết trừ dòng nào.',
      'XK, TL: bắt buộc Mã tổ đội, Mã vị trí, Mã hạng mục. XH: bắt buộc Mã lý do hủy (VO-VC, VO-CAT, SAI-MAU, THIEU-KK, KHAC). TT: bắt buộc Lý do trả kho tổng.',
      'Mọi phiếu được lưu Nháp. Ảnh đính kèm sau. Kiểm tra xong bấm "Ghi sổ các phiếu nháp" trên danh sách; phiếu làm tồn kho âm vẫn ghi sổ được (xem cảnh báo trước khi ghi).'],
    check: async (rows) => {
      const pos = projectId ? await fetchAll(() => sb.from('pos').select('id, no, status, po_lines(id, item_id, zone_id, work_item_id)').eq('project_id', projectId)) : []
      const head = new Map<string, Row>(); rows.forEach((r) => { const k = txt(r['Số phiếu tạm']); if (k && !head.has(k)) head.set(k, r) })
      return rows.map((r) => {
        const g = txt(r['Số phiếu tạm']), h = head.get(g) || r
        const type = stockTypeMap[norm(h['Loại phiếu'])], d = date(h['Ngày'])
        const po = txt(h['Số PO']) ? pos.find((p: any) => norm(p.no) === norm(h['Số PO'])) : null
        const crew = findBy(crews, h['Mã tổ đội']), reason = findBy(reasons, h['Mã lý do hủy'])
        const it = vtOf(r['Mã vật tư']), qty = num(r['Số lượng'])
        const z = zCode(r) ? zoneOf(zCode(r)) : null, w = z ? wiOf(z, r['Mã hạng mục']) : null
        let pol: any = null, polErr: string | undefined
        if ((type === 'NK' || type === 'TT') && po && it) {
          const c = po.po_lines.filter((l: any) => l.item_id === it.id && (!z || l.zone_id === z.id) && (!w || l.work_item_id === w.id))
          if (c.length === 1) pol = c[0]
          else polErr = c.length ? 'PO có nhiều dòng vật tư này: ghi thêm Mã vị trí + Mã hạng mục' : 'Vật tư này không có trong PO'
        }
        const needZone = type === 'XK' || type === 'TL'
        return { n: r.__n, group: g ? 'Phiếu ' + g : undefined, label: `${type ?? txt(h['Loại phiếu'])} · ${txt(r['Mã vật tư'])} × ${txt(r['Số lượng'])}${z ? ' · ' + z.code + (w ? '/' + w.code : '') : ''}`,
          err: errs(!g && 'Thiếu Số phiếu tạm', !type && 'Loại phiếu phải là NK / XK / TL / TT / XH / DK', !d && 'Ngày sai hoặc trống (dd/mm/yyyy)',
            type === 'DK' && !isAdmin && 'Tồn đầu kỳ chỉ Quản trị nhập',
            txt(h['Số PO']) && !po && `Không thấy PO "${txt(h['Số PO'])}" trong dự án`,
            type === 'NK' && po && !['sent', 'supplying', 'done'].includes(po.status) && 'PO chưa gửi (đang Nháp) hoặc đã đóng',
            needZone && !crew && 'Phải ghi Mã tổ đội đúng', type === 'XH' && !reason && 'Phải ghi Mã lý do hủy đúng', type === 'TT' && !txt(h['Lý do trả kho tổng']) && 'Phải ghi Lý do trả kho tổng',
            !it && `Chưa có vật tư "${txt(r['Mã vật tư'])}"`, (qty === null || qty <= 0) && 'Số lượng phải là số > 0',
            zCode(r) && !z && `Chưa có vị trí "${zCode(r)}" (ghi mã đầy đủ, ví dụ T1.T05.CH01)`, z && txt(r['Mã hạng mục']) && !w && `Chưa có hạng mục "${txt(r['Mã hạng mục'])}"`,
            needZone && (!z || !w) && 'Xuất thi công / trả lại phải có phân khu + hạng mục', polErr),
          data: { g, head: { type, date: d ? toISO(d) : null, po_id: po?.id ?? null, central_no: txt(h['Số phiếu kho tổng']) || null, crew_id: needZone ? crew?.id : null,
            cancel_reason_id: type === 'XH' ? reason?.id : null, reason: type === 'TT' ? txt(h['Lý do trả kho tổng']) : null, deliverer: txt(h['Người giao']) || null,
            receiver: txt(h['Người nhận']) || null, description: txt(h['Diễn giải']) || null },
            line: { item_id: it?.id, qty, po_line_id: pol?.id ?? null, zone_id: needZone ? z?.id : null, work_item_id: needZone ? w?.id : null, note: txt(r['Ghi chú']) || null } } }
      })
    },
    commit: async (ok) => {
      const groups = [...new Set(ok.map((x) => x.data.g))]
      for (const g of groups) {
        const ls = ok.filter((x) => x.data.g === g)
        const v = await q(sb.from('stock_vouchers').insert({ ...ls[0].data.head, project_id: projectId, warehouse_id: project.warehouse_id, images: [] }).select().single())
        await q(sb.from('stock_lines').insert(ls.map((x, i) => ({ ...x.data.line, voucher_id: v.id, sort: i }))))
      }
      return `Đã tạo ${groups.length} phiếu Nháp (số phiếu được cấp khi Ghi sổ). Kiểm tra rồi bấm "Ghi sổ các phiếu nháp".`
    },
  }

  // ---------- Thẻ tài sản & CCDC (Sổ, v2.4) ----------
  const assets_: ImportDef = {
    title: `Nhập thẻ tài sản, CCDC vào Sổ từ Excel – dự án ${project?.code ?? ''}`, file: 'mau-nhap-tai-san-ccdc.xlsx',
    headers: ['Loại*', 'Tên gọi*', 'ĐVT*', 'Số lượng*', 'Nhóm', 'Nhãn hiệu / Model', 'Số serial', 'Đơn giá', 'Nguyên giá', 'Ngày ghi tăng', 'Chứng từ gốc',
      'Nhà cung cấp', 'Ngày bắt đầu sử dụng', 'Thời gian phân bổ (tháng)', 'Vị trí cụ thể', 'Ghi chú'],
    sample: [
      ['CCDC', 'Máy cắt đá cầm tay MAKITA', 'cái', 4, 'Dụng cụ cầm tay', 'Makita 4100NH3', '', 2350000, '', '05/12/2026', 'HĐ 0001234', 'Cty TB Á Châu', '05/12/2026', 12, 'Kho dự án', ''],
      ['TSCĐ', 'Xe nâng 3 tấn', 'chiếc', 1, 'Phương tiện vận tải', '', 'SK-778', '', 420000000, '02/06/2026', '', '', '02/06/2026', 60, '', ''],
    ],
    notes: ['Loại: TSCĐ (tài sản cố định) hoặc CCDC. Mỗi dòng là một thẻ, mã thẻ tự sinh (TS-0001, CC-0001).',
      'Nguyên giá để trống thì lấy Đơn giá × Số lượng (làm tròn đồng).',
      'Thời gian phân bổ để trống: giá trị còn lại do kế toán nhập tay; có số tháng: app tự tính đều theo tháng từ Ngày bắt đầu sử dụng.',
      'Thẻ được ghi vào dự án đang chọn, tình trạng Trong kho. Giao cho người giữ bằng Phiếu bàn giao.'],
    check: async (rows) => rows.map((r) => {
      const kind = pick({ tscd: 'TS', ts: 'TS', 'tai san': 'TS', 'tai san co dinh': 'TS', ccdc: 'CCDC', 'cong cu dung cu': 'CCDC' }, r['Loại'])
      const u = findBy(units, r['ĐVT']), qty = num(r['Số lượng']), price = txt(r['Đơn giá']) ? num(r['Đơn giá']) : null
      const ov = txt(r['Nguyên giá']) ? num(r['Nguyên giá']) : price !== null && qty !== null ? Math.round(price * qty) : 0
      const months = txt(r['Thời gian phân bổ (tháng)']) ? num(r['Thời gian phân bổ (tháng)']) : null
      const d1 = txt(r['Ngày ghi tăng']) ? date(r['Ngày ghi tăng']) : null, d2 = txt(r['Ngày bắt đầu sử dụng']) ? date(r['Ngày bắt đầu sử dụng']) : null
      return { n: r.__n, label: `${txt(r['Tên gọi'])} (${txt(r['Loại'])}, ${txt(r['Số lượng'])} ${txt(r['ĐVT'])})`,
        err: errs(!projectId && 'Chưa chọn dự án', !kind && 'Loại phải là TSCĐ hoặc CCDC', !txt(r['Tên gọi']) && 'Thiếu tên gọi', !u && `Chưa có đơn vị "${txt(r['ĐVT'])}"`,
          (qty === null || qty < 0) && 'Số lượng phải là số ≥ 0', price !== null && price < 0 && 'Đơn giá không được âm', (ov === null || ov < 0) && 'Nguyên giá phải là số ≥ 0',
          months !== null && (!Number.isInteger(months) || months <= 0) && 'Thời gian phân bổ phải là số tháng nguyên > 0',
          txt(r['Ngày ghi tăng']) && !d1 && 'Ngày ghi tăng sai (dd/mm/yyyy)', txt(r['Ngày bắt đầu sử dụng']) && !d2 && 'Ngày bắt đầu sử dụng sai (dd/mm/yyyy)'),
        data: { kind, name: txt(r['Tên gọi']), unit_id: u?.id, qty, group_name: txt(r['Nhóm']) || null, brand_model: txt(r['Nhãn hiệu / Model']) || null,
          serial: txt(r['Số serial']) || null, unit_price: price, original_value: ov, received_date: d1 ? toISO(d1) : null, voucher_ref: txt(r['Chứng từ gốc']) || null,
          supplier: txt(r['Nhà cung cấp']) || null, use_start_date: d2 ? toISO(d2) : d1 ? toISO(d1) : null, useful_months: months, location: txt(r['Vị trí cụ thể']) || null,
          note: txt(r['Ghi chú']) || null, project_id: projectId, status: 'TRONG_KHO', images: [] } }
    }),
    commit: async (ok) => {
      const codes: string[] = []
      for (const x of ok) {
        codes.push(await q(sb.rpc('asset_save', { p_id: null, p: x.data })))
      }
      return `Đã thêm ${codes.length} thẻ vào Sổ tài sản & CCDC.`
    },
  }

  // ---------- Quỹ ----------
  const cash_: ImportDef = {
    title: `Nhập phiếu thu, chi từ Excel – dự án ${project?.code ?? ''}`, file: 'mau-nhap-phieu-thu-chi.xlsx', sheets: () => [zoneSheet()],
    headers: ['Loại phiếu*', 'Ngày*', 'Người nộp / nhận*', 'Nguồn thu (phiếu thu)', 'Mã danh mục chi (phiếu chi)', 'Lý do*', 'Số tiền*', 'Mã vị trí', 'Mã hạng mục'],
    sample: [['Thu', '01/12/2026', 'BCH CT4', 'Tồn quỹ đầu kỳ', '', 'Tồn quỹ mang sang', 10000000, '', ''], ['Chi', '03/12/2026', 'Nhà sách', '', 'CPC-VPP', 'Mua sổ, bút', 850000, '', '']],
    notes: ['Mỗi dòng là một phiếu. Loại phiếu: Thu / Chi.', `Nguồn thu: ${CASH_SOURCES.join(' / ')}.`, `Mã danh mục chi: ${expenseCats.filter((c) => c.parent_id).map((c) => c.code + ' (' + c.name + ')').join(', ')}.`,
      'Phiếu được lưu Nháp, ảnh chứng từ đính sau. Kiểm tra rồi bấm "Ghi sổ các phiếu nháp"; phiếu chi vượt hạn mức chuyển sang chờ Chỉ huy trưởng duyệt.', ZONE_NOTE],
    check: async (rows) => rows.map((r) => {
      const type = pick({ thu: 'PT', pt: 'PT', 'phieu thu': 'PT', chi: 'PC', pc: 'PC', 'phieu chi': 'PC' }, r['Loại phiếu']), d = date(r['Ngày']), amt = num(r['Số tiền'])
      const src = CASH_SOURCES.find((s) => norm(s) === norm(r['Nguồn thu (phiếu thu)'])), cat = findBy(expenseCats, r['Mã danh mục chi (phiếu chi)'])
      const z = zCode(r) ? zoneOf(zCode(r)) : null, w = z && txt(r['Mã hạng mục']) ? wiOf(z, r['Mã hạng mục']) : null
      return { n: r.__n, label: `${type === 'PT' ? 'Thu' : type === 'PC' ? 'Chi' : txt(r['Loại phiếu'])} · ${txt(r['Lý do'])} · ${txt(r['Số tiền'])}`,
        err: errs(!type && 'Loại phiếu phải là Thu / Chi', !d && 'Ngày sai hoặc trống (dd/mm/yyyy)', !txt(r['Người nộp / nhận']) && 'Thiếu người nộp / nhận', !txt(r['Lý do']) && 'Thiếu lý do',
          (amt === null || amt <= 0) && 'Số tiền phải là số > 0', type === 'PT' && !src && 'Nguồn thu không đúng danh sách', type === 'PC' && !cat && 'Mã danh mục chi không đúng',
          zCode(r) && !z && `Chưa có vị trí "${zCode(r)}" (ghi mã đầy đủ, ví dụ T1.T05.CH01)`, z && txt(r['Mã hạng mục']) && !w && `Chưa có hạng mục "${txt(r['Mã hạng mục'])}"`),
        data: { type, date: d ? toISO(d) : null, person: txt(r['Người nộp / nhận']), source: type === 'PT' ? src : null, expense_category_id: type === 'PC' ? cat?.id : null,
          reason: txt(r['Lý do']), amount: amt, zone_id: z?.id ?? null, work_item_id: w?.id ?? null } }
    }),
    commit: async (ok) => {
      const nos: string[] = []
      for (const x of [...ok].sort((a, b) => a.data.date.localeCompare(b.data.date))) nos.push((await q(sb.from('cash_vouchers').insert({ ...x.data, project_id: projectId, images: [] }).select().single())).no)
      return `Đã tạo ${nos.length} phiếu Nháp: ${nos.join(', ')}. Kiểm tra rồi bấm "Ghi sổ các phiếu nháp".`
    },
  }

  return { items: items_, crews: crews_, zones: zones_, pos: pos_, stock: stock_, assets: assets_, cash: cash_ }
}

export type { Checked }
