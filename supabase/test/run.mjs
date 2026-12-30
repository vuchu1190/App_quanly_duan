// Chạy thử toàn bộ quy tắc ghi sổ trên Postgres nhúng (PGlite), không cần Supabase.
// Lệnh: cd supabase/test && npm install && npm test
import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'

const db = new PGlite()
const prelude = `
create schema auth;
create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}');
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create role authenticated nologin; create role anon nologin;
grant usage on schema public, auth to authenticated;
alter default privileges in schema public grant all on tables to authenticated;
alter default privileges in schema public grant all on sequences to authenticated;
alter default privileges in schema public grant execute on functions to authenticated;
`
await db.exec(prelude)
await db.exec(readFileSync(new URL('../migrations/001_schema.sql', import.meta.url), 'utf8'))
await db.exec(readFileSync(new URL('../migrations/004_progress.sql', import.meta.url), 'utf8'))
await db.exec(readFileSync(new URL('../migrations/005_admin_users.sql', import.meta.url), 'utf8'))
await db.exec(readFileSync(new URL('../migrations/006_voucher_delete.sql', import.meta.url), 'utf8'))
await db.exec(readFileSync(new URL('../migrations/007_zone_tree.sql', import.meta.url), 'utf8'))
await db.exec(readFileSync(new URL('../migrations/008_drop_drawings.sql', import.meta.url), 'utf8'))
await db.exec(readFileSync(new URL('../migrations/009_voucher_rules.sql', import.meta.url), 'utf8'))

const U = {
  admin: '00000000-0000-0000-0000-000000000001', qs: '00000000-0000-0000-0000-000000000002',
  cbkt: '00000000-0000-0000-0000-000000000003', cht: '00000000-0000-0000-0000-000000000004',
  tq: '00000000-0000-0000-0000-000000000005', kt: '00000000-0000-0000-0000-000000000006',
  out: '00000000-0000-0000-0000-000000000007', cbkt2: '00000000-0000-0000-0000-000000000008',
}
for (const [k, id] of Object.entries(U)) await db.query(`insert into auth.users(id,email) values ($1,$2)`, [id, k + '@x.vn'])

let pass = 0, fail = 0
async function as(user, sql, params = []) {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${U[user]}', false); set role authenticated;`)
  try { return (await db.query(sql, params)).rows } finally { await db.exec('reset role') }
}
async function ok(name, fn) {
  try { await fn(); pass++; console.log('  ✓', name) } catch (e) { fail++; console.log('  ✗', name, '→', e.message) }
}
async function throws(name, fn, re) {
  try { await fn(); fail++; console.log('  ✗', name, '→ không báo lỗi') }
  catch (e) { if (re && !re.test(e.message)) { fail++; console.log('  ✗', name, '→ lỗi khác:', e.message) } else { pass++; console.log('  ✓', name, '(' + e.message + ')') } }
}
const eq = (a, b, m) => { if (String(a) !== String(b)) throw new Error(`${m}: ${a} ≠ ${b}`) }
const one = async (u, sql, p) => (await as(u, sql, p))[0]

console.log('Thiết lập')
let P, P2, VT, CC, Z, W, PO, POL, CREW, REASON, CAT
await ok('Người đầu tiên là Quản trị', async () => eq((await one('admin', 'select is_admin from profiles where id=auth.uid()')).is_admin, true, 'admin'))
await ok('Quản trị tạo dự án, tự có kho dự án', async () => {
  P = (await one('admin', `insert into projects(code,name) values('DA01','Dự án 1') returning id`)).id
  P2 = (await one('admin', `insert into projects(code,name) values('DA02','Dự án 2') returning id`)).id
  eq((await one('admin', 'select count(*) c from warehouses where project_id=$1', [P])).c, 1, 'kho')
})
await ok('Gán vai trò', async () => {
  for (const [u, r] of [['qs','QS'],['cbkt','CBKT'],['cht','CHT'],['tq','THU_QUY'],['kt','KE_TOAN']])
    await as('admin', 'insert into project_roles values ($1,$2,$3)', [U[u], P, r])
  await as('admin', 'insert into project_roles values ($1,$2,$3)', [U.cbkt2, P2, 'CBKT'])
})
// 010 + 011 chạy SAU khi đã có vai trò cũ → kiểm tra luôn việc chuyển vai trò sang dấu tích
await db.exec(readFileSync(new URL('../migrations/010_permissions.sql', import.meta.url), 'utf8'))
await db.exec(readFileSync(new URL('../migrations/011_numbering.sql', import.meta.url), 'utf8'))
await db.exec(readFileSync(new URL('../migrations/012_no_approval.sql', import.meta.url), 'utf8'))
const perm = async (u, m) => (await one('admin', 'select * from user_perms where user_id=$1 and module=$2', [U[u], m])) || {}
await ok('010: vai trò cũ đã đổi sang dấu tích + dự án được làm việc', async () => {
  const s = await perm('cbkt', 'stock'); eq(`${s.can_view}${s.can_edit}${s.can_delete}${s.can_approve}`, 'truetruetruefalse', 'CBKT phiếu kho')
  const c = await perm('cht', 'stock'); eq(`${c.can_edit}${c.can_approve}`, 'truetrue', 'CHT phiếu kho (012 thêm Sửa)')
  eq((await perm('qs', 'zone')).can_edit, true, 'QS vị trí'); eq((await perm('cbkt', 'zone')).can_edit, false, 'CBKT vị trí')
  eq((await perm('tq', 'cash')).can_edit, true, 'Thủ quỹ'); eq((await perm('kt', 'asset')).can_approve, true, 'Kế toán CCDC')
  eq((await one('admin', 'select count(*) c from user_projects where user_id=$1', [U.cbkt2])).c, 1, 'CBKT2 một dự án')
  eq((await one('admin', `select count(*) c from pg_proc where pronamespace='public'::regnamespace and prosrc ~ 'has_(any_)?role\\(' and proname not in ('has_role','has_any_role','in_project')`)).c, 0, 'không còn hàm dùng vai trò cũ')
})
await ok('CBKT tạo nhanh vật tư và CCDC', async () => {
  const m2 = (await one('cbkt', `select id from units where code='m2'`)).id
  const cai = (await one('cbkt', `select id from units where code='cai'`)).id
  VT = (await one('cbkt', `insert into items(kind,code,name,unit_id,category) values('VT','DA-GRA-20','Granite 20mm',$1,'CHINH') returning id`, [m2])).id
  CC = (await one('cbkt', `insert into items(kind,code,name,unit_id) values('CCDC','MAY-CAT','Máy cắt đá',$1) returning id`, [cai])).id
})
await throws('Vật tư phải có phân loại', () => as('cbkt', `insert into items(kind,code,name,unit_id) values('VT','X1','X',(select id from units limit 1))`), /category/)
await ok('QS tạo phân khu và hạng mục', async () => {
  Z = (await one('qs', `insert into zones(project_id,code,name) values($1,'PK-01','Quảng trường trung tâm') returning id`, [P])).id
  W = (await one('qs', `insert into work_items(zone_id,code,name,design_qty) values($1,'SAN','Sàn',100) returning id`, [Z])).id
  CREW = (await one('cbkt', `insert into crews(code,name) values('TD1','Tổ đội 1') returning id`)).id
  REASON = (await one('cbkt', `select id from cancel_reasons where code='VO-CAT'`)).id
  CAT = (await one('tq', `select id from expense_categories where code='CPC-VPP'`)).id
})

console.log('PO')
await ok('QS lập PO, số tự động, gửi Tổng kho', async () => {
  const r = await one('qs', `insert into pos(project_id,basis) values($1,'Bóc KL rev01') returning id,no,source_wh_id`, [P])
  PO = r.id; eq(r.no, 'PO-DA01-2026-0001', 'số PO'); if (!r.source_wh_id) throw new Error('chưa có kho cấp')
  POL = (await one('qs', `insert into po_lines(po_id,zone_id,work_item_id,item_id,qty) values($1,$2,$3,$4,100) returning id`, [PO, Z, W, VT])).id
  eq((await one('qs', `select po_action($1,'send') s`, [PO])).s, 'sent', 'trạng thái')
})
await throws('PO không chọn được CCDC', () => as('qs', `insert into po_lines(po_id,zone_id,work_item_id,item_id,qty) values($1,$2,$3,$4,1)`, [PO, Z, W, CC]), /chỉ chọn được vật tư/)
await throws('CBKT không lập được PO', () => as('cbkt', `insert into pos(project_id,basis) values($1,'x')`, [P]), /row-level security/)

console.log('Phiếu kho – 5 luồng')
const WH = async () => (await one('admin', 'select warehouse_id w from projects where id=$1', [P])).w
const bal = async () => Number((await one('cbkt', 'select coalesce(sum(qty),0) q from stock_balance where warehouse_id=$1 and item_id=$2', [await WH(), VT])).q)
async function voucher(user, type, extra = {}, lines = [{ qty: 10 }]) {
  const cols = ['project_id', 'type', 'warehouse_id', ...Object.keys(extra)]
  const vals = [P, type, await WH(), ...Object.values(extra)]
  const v = await one(user, `insert into stock_vouchers(${cols}) values(${cols.map((_, i) => '$' + (i + 1))}) returning id,no`, vals)
  for (const l of lines) {
    const lc = ['voucher_id', 'item_id', ...Object.keys(l)]
    await as(user, `insert into stock_lines(${lc}) values(${lc.map((_, i) => '$' + (i + 1))})`, [v.id, VT, ...Object.values(l)])
  }
  return v
}
const act = async (u, fn, id, a, r = null) => (await one(u, `select ${fn}($1,$2,$3) s`, [id, a, r])).s
let NK
await ok('Luồng 1 – Nhập kho theo PO: ghi sổ ngay, PO chuyển Đang cấp', async () => {
  NK = await voucher('cbkt', 'NK', { po_id: PO }, [{ qty: 100, po_line_id: POL }])
  eq(NK.no, null, '011: phiếu Nháp chưa có số')
  eq(await act('cbkt', 'stock_action', NK.id, 'submit'), 'posted', 'trạng thái')
  eq((await one('cbkt', 'select no from stock_vouchers where id=$1', [NK.id])).no, (await one('admin', `select to_char(current_date,'MM.YY') || '-NK-001' x`)).x, '011: số cấp khi ghi sổ')
  eq(await bal(), 100, 'tồn'); eq((await one('qs', 'select status from pos where id=$1', [PO])).status, 'done', 'PO đủ 100%')
})
await ok('009: Nhập kho không PO ghi sổ được; xóa phiếu đã ghi sổ thì tồn trả lại, có nhật ký', async () => {
  const v = await voucher('cbkt', 'NK', {}, [{ qty: 7 }])
  eq(await act('cbkt', 'stock_action', v.id, 'submit'), 'posted', 'ghi sổ'); eq(await bal(), 107, 'tồn sau nhập')
  eq((await as('cbkt', 'delete from stock_vouchers where id=$1 returning id', [v.id])).length, 1, 'xóa phiếu ghi sổ')
  eq(await bal(), 100, 'tồn sau xóa')
  eq((await one('admin', `select count(*) c from audit_log where table_name='stock_vouchers' and action='delete' and record_id=$1`, [v.id])).c, 1, 'nhật ký xóa')
})
await throws('009: Nhập kho không chọn PO thì tự bỏ gắn dòng PO', async () => {
  const v = await voucher('cbkt', 'NK', {}, [{ qty: 1, po_line_id: POL }]); await act('cbkt', 'stock_action', v.id, 'submit')
  if ((await one('cbkt', 'select po_line_id from stock_lines where voucher_id=$1', [v.id])).po_line_id === null) {
    await as('cbkt', 'delete from stock_vouchers where id=$1', [v.id]); throw new Error('không chọn PO thì bỏ gắn dòng PO')
  }
}, /bỏ gắn dòng PO/)
await throws('Không sửa được phiếu đã ghi sổ', () => as('cbkt', `update stock_vouchers set description='x' where id=$1`, [NK.id]), /Chỉ sửa được phiếu Nháp/)
await throws('Không sửa dòng phiếu đã ghi sổ', () => as('cbkt', `update stock_lines set qty=1 where voucher_id=$1`, [NK.id]), /không sửa được dòng/)
await throws('Không tự đổi trạng thái bằng tay', async () => { const v = await voucher('cbkt', 'XK', { crew_id: CREW }); try { await as('cbkt', `update stock_vouchers set status='posted' where id=$1`, [v.id]) } finally { await as('cbkt', 'delete from stock_vouchers where id=$1', [v.id]) } }, /Nháp/)
await ok('009: Xuất thi công quá tồn vẫn ghi sổ (tồn âm, web cảnh báo)', async () => {
  const v = await voucher('cbkt', 'XK', { crew_id: CREW }, [{ qty: 150, zone_id: Z, work_item_id: W }])
  eq(await act('cbkt', 'stock_action', v.id, 'submit'), 'posted', 'ghi sổ'); eq(await bal(), -50, 'tồn âm')
  await as('cbkt', 'delete from stock_vouchers where id=$1', [v.id]); eq(await bal(), 100, 'xóa phiếu, tồn trở lại')
})
await throws('Luồng 2 – Xuất thi công thiếu phân khu/hạng mục bị chặn', async () => {
  const v = await voucher('cbkt', 'XK', { crew_id: CREW }, [{ qty: 1 }]); await act('cbkt', 'stock_action', v.id, 'submit')
}, /phân khu và hạng mục/)
await ok('Luồng 2 – Xuất thi công 60', async () => {
  const v = await voucher('cbkt', 'XK', { crew_id: CREW }, [{ qty: 60, zone_id: Z, work_item_id: W }])
  eq(await act('cbkt', 'stock_action', v.id, 'submit'), 'posted', 'tt'); eq(await bal(), 40, 'tồn')
})
await ok('Luồng 3 – Trả lại kho dự án 10 (hàng lỗi)', async () => {
  const v = await voucher('cbkt', 'TL', { crew_id: CREW }, [{ qty: 10, zone_id: Z, work_item_id: W }])
  eq(await act('cbkt', 'stock_action', v.id, 'submit'), 'posted', 'tt'); eq(await bal(), 50, 'tồn')
})
let XH
await ok('Luồng 5 – Xuất hủy ghi sổ ngay (012 bỏ duyệt), bỏ phân khu khỏi dòng', async () => {
  XH = await voucher('cbkt', 'XH', { cancel_reason_id: REASON, images: ['a.jpg'] }, [{ qty: 5, zone_id: Z, work_item_id: W }])
  eq(await act('cbkt', 'stock_action', XH.id, 'submit'), 'posted', 'ghi sổ ngay'); eq(await bal(), 45, 'tồn')
  eq((await one('cbkt', 'select count(*) c from stock_lines where voucher_id=$1 and zone_id is null', [XH.id])).c, 1, 'dòng hủy không gắn phân khu')
})
await ok('Xuất hủy không ảnh vẫn ghi sổ được, đính ảnh sau', async () => {
  const v = await voucher('cbkt', 'XH', { cancel_reason_id: REASON }, [{ qty: 0.01 }])
  eq(await act('cbkt', 'stock_action', v.id, 'submit'), 'posted', 'ghi sổ')
  await as('cbkt', `select add_images('stock_vouchers', $1, array['sau.jpg'])`, [v.id])
  eq((await one('cbkt', 'select array_length(images,1) n from stock_vouchers where id=$1', [v.id])).n, 1, 'số ảnh')
  await throws('  Người ngoài dự án không đính ảnh được', () => as('out', `select add_images('stock_vouchers', $1, array['x.jpg'])`, [v.id]), /dự án/)
  eq(await act('cbkt', 'stock_action', v.id, 'cancel'), 'cancelled', 'hủy phiếu'); eq(await bal(), 45, 'hủy thì tồn trả lại')
})
await ok('Luồng 4 – Trả kho tổng 5: ghi sổ ngay, trừ % cấp', async () => {
  const v = await voucher('cbkt', 'TT', { reason: 'Dư' }, [{ qty: 5, po_line_id: POL }])
  eq(await act('cbkt', 'stock_action', v.id, 'submit'), 'posted', 'ghi sổ'); eq(await bal(), 40, 'tồn')
  const p = await one('qs', 'select supplied from po_line_progress where id=$1', [POL]); eq(Number(p.supplied), 95, 'đã cấp')
  eq((await one('qs', 'select status from pos where id=$1', [PO])).status, 'supplying', 'PO quay về Đang cấp')
})
await ok('009: Bỏ ghi phiếu nhập làm tồn âm vẫn được, ghi lại thì PO tính lại', async () => {
  eq(await act('cht', 'stock_action', NK.id, 'unpost'), 'draft', 'bỏ ghi'); eq(await bal(), -60, 'tồn âm')
  eq((await one('qs', 'select status from pos where id=$1', [PO])).status, 'sent', 'PO về Đã gửi')
  eq(await act('cbkt', 'stock_action', NK.id, 'submit'), 'posted', 'ghi lại'); eq(await bal(), 40, 'tồn')
  eq((await one('qs', 'select status from pos where id=$1', [PO])).status, 'supplying', 'PO Đang cấp')
})
await ok('009: Trả kho tổng không gắn PO vẫn ghi sổ được', async () => {
  const v = await voucher('cbkt', 'TT', { reason: 'Dư lẻ' }, [{ qty: 1 }])
  eq(await act('cbkt', 'stock_action', v.id, 'submit'), 'posted', 'ghi sổ')
  await as('cbkt', 'delete from stock_vouchers where id=$1', [v.id]); eq(await bal(), 40, 'xóa xong tồn trả lại')
})
await throws('012: Không còn thao tác Duyệt', () => act('cht', 'stock_action', NK.id, 'approve'), /Chờ duyệt/)
await ok('Người lập bỏ ghi phiếu xuất hủy (quyền Sửa)', async () => {
  eq(await act('cbkt', 'stock_action', XH.id, 'unpost'), 'draft', 'bỏ ghi'); eq(await bal(), 45, 'tồn')
})
await throws('Người ngoài dự án không thấy phiếu', async () => { const r = await as('out', 'select * from stock_vouchers'); if (r.length === 0) throw new Error('không thấy (đúng)') }, /không thấy/)
await throws('Tồn đầu kỳ chỉ Quản trị', () => voucher('cbkt', 'DK'), /Quản trị/)

console.log('Quỹ tiền mặt')
async function cash(type, amount, extra = {}) {
  const cols = ['project_id', 'type', 'person', 'reason', 'amount', ...Object.keys(extra)]
  return (await one('tq', `insert into cash_vouchers(${cols}) values(${cols.map((_, i) => '$' + (i + 1))}) returning id,no`, [P, type, 'Anh A', 'Lý do', amount, ...Object.values(extra)]))
}
await ok('Phiếu thu 10tr ghi sổ ngay', async () => { const v = await cash('PT', 10e6, { source: 'Tạm ứng từ công ty' }); eq(v.no, 'PT-DA01-2026-0001', 'số'); eq(await act('tq', 'cash_action', v.id, 'submit'), 'posted', 'tt') })
await ok('Phiếu chi không ảnh vẫn ghi sổ, đính ảnh sau khi đã ghi sổ', async () => {
  const v = await cash('PC', 1e6, { expense_category_id: CAT })
  eq(await act('tq', 'cash_action', v.id, 'submit'), 'posted', 'ghi sổ')
  await as('tq', `select add_images('cash_vouchers', $1, array['hd-sau.jpg'])`, [v.id])
  eq((await one('tq', 'select array_length(images,1) n from cash_vouchers where id=$1', [v.id])).n, 1, 'số ảnh')
  eq(await act('tq', 'cash_action', v.id, 'unpost'), 'draft', 'bỏ ghi để giữ số dư các bước sau')
})
await ok('Phiếu chi 6tr vượt hạn mức 5tr vẫn ghi sổ ngay (012 bỏ duyệt)', async () => {
  const v = await cash('PC', 6e6, { expense_category_id: CAT, images: ['hd.jpg'] })
  eq(await act('tq', 'cash_action', v.id, 'submit'), 'posted', 'ghi sổ')
})
await throws('Phiếu chi làm quỹ âm bị chặn', async () => { const v = await cash('PC', 4.5e6, { expense_category_id: CAT, images: ['x'] }); await act('tq', 'cash_action', v.id, 'submit') }, /âm/)
await ok('Tồn quỹ 4tr', async () => eq(Number((await one('cht', 'select balance from cash_balance where project_id=$1', [P])).balance), 4e6, 'tồn quỹ'))
await ok('CBKT không thấy quỹ', async () => eq((await as('cbkt', 'select * from cash_vouchers')).length, 0, 'số phiếu'))

console.log('CCDC & tài sản')
async function av(user, type, extra, lines, proj = P) {
  const cols = ['project_id', 'type', ...Object.keys(extra)]
  const v = await one(user, `insert into asset_vouchers(${cols}) values(${cols.map((_, i) => '$' + (i + 1))}) returning id`, [proj, type, ...Object.values(extra)])
  for (const l of lines) { const lc = ['voucher_id', ...Object.keys(l)]; await as(user, `insert into asset_voucher_lines(${lc}) values(${lc.map((_, i) => '$' + (i + 1))})`, [v.id, ...Object.values(l)]) }
  return v.id
}
let A
const card = async () => one('admin', 'select * from assets where id=$1', [A])
await ok('Nhận về: tạo thẻ mới', async () => {
  const id = await av('cbkt', 'NHAN', { source: 'Mua mới' }, [{ new_item_id: CC, new_value: 12e6 }])
  eq(await act('cbkt', 'asset_action', id, 'submit'), 'posted', 'tt')
  A = (await one('cbkt', 'select id from assets limit 1')).id; const c = await card(); eq(c.status, 'TRONG_KHO', 'tt'); eq(c.code, 'CC-DA01-2026-0001', 'mã')
})
let THU
await ok('Giao → Thu hồi hỏng → bỏ ghi thu hồi khôi phục', async () => {
  await act('cbkt', 'asset_action', await av('cbkt', 'GIAO', { holder: 'Tổ đội 1' }, [{ asset_id: A }]), 'submit')
  eq((await card()).status, 'DANG_DUNG', 'đang dùng')
  THU = await av('cbkt', 'THU_HOI', {}, [{ asset_id: A, condition: 'HONG' }]); await act('cbkt', 'asset_action', THU, 'submit')
  eq((await card()).status, 'HONG', 'hỏng')
  await act('cbkt', 'asset_action', THU, 'unpost'); const c = await card(); eq(c.status, 'DANG_DUNG', 'khôi phục'); eq(c.holder, 'Tổ đội 1', 'người giữ')
  await act('cbkt', 'asset_action', THU, 'submit')
})
await throws('CBKT không tự sửa tình trạng thẻ', () => as('cbkt', `update assets set status='TRONG_KHO' where id=$1`, [A]), /chỉ đổi qua phiếu/)
await ok('Điều chuyển sang DA02: ghi sổ ngay → Trên đường → DA02 nhận về', async () => {
  const id = await av('cbkt', 'DIEU_CHUYEN', { to_project_id: P2 }, [{ asset_id: A }])
  eq(await act('cbkt', 'asset_action', id, 'submit'), 'posted', 'ghi sổ')
  eq((await card()).status, 'TREN_DUONG', 'trên đường')
  eq((await as('cbkt2', 'select id from assets')).length, 1, 'DA02 thấy thẻ đang đến')
  const n = await av('cbkt2', 'NHAN', { source: 'Dự án khác' }, [{ asset_id: A }], P2)
  eq(await act('cbkt2', 'asset_action', n, 'submit'), 'posted', 'nhận'); const c = await card(); eq(c.project_id, P2, 'dự án'); eq(c.status, 'TRONG_KHO', 'tt')
  await throws('  Bỏ ghi phiếu cũ khi đã có phiếu sau bị chặn', () => act('cht', 'asset_action', THU, 'unpost'), /phiếu sau/)
})
await ok('Kế toán cập nhật giá trị còn lại (lưu lịch sử)', async () => {
  await as('admin', 'select update_residual($1, 9000000, $2)', [A, 'Q4'])
  eq(Number((await card()).residual_value), 9e6, 'gtcl')
})

console.log('Khóa sổ')
await throws('Không khóa khi còn phiếu nháp', () => as('admin', `select lock_period($1, current_date, true)`, [P]), /Nháp/)
await ok('Khóa tháng dự án 2 rồi chặn tạo phiếu', async () => {
  await as('admin', `select lock_period($1, current_date, true)`, [P2])
  await throws('  tạo phiếu trong kỳ khóa', () => av('cbkt2', 'GIAO', { holder: 'x' }, [], P2), /khóa sổ/)
  await throws('  mở khóa phải ghi lý do', () => as('admin', `select lock_period($1, current_date, false)`, [P2]), /lý do/)
  await as('admin', `select lock_period($1, current_date, false, 'Sửa sai')`, [P2])
})
await ok('Nhật ký có ghi thay đổi trạng thái', async () => {
  const c = (await one('admin', `select count(*) c from audit_log where action like 'status:%'`)).c; if (Number(c) < 5) throw new Error('ít nhật ký: ' + c)
})

console.log('Tiến độ thi công')
let W2, UPD
await ok('CBKT nhập KL lũy kế, app tự tính %', async () => {
  const r = await one('cbkt', `insert into progress_updates(project_id,zone_id,work_item_id,date,qty_done) values($1,$2,$3,current_date-1,40) returning id,pct`, [P, Z, W])
  UPD = r.id; eq(Number(r.pct), 40, '%')
  await as('cbkt', `insert into progress_updates(project_id,zone_id,work_item_id,qty_done) values($1,$2,$3,65)`, [P, Z, W])
  eq(Number((await one('cbkt', 'select pct from work_item_progress where work_item_id=$1', [W])).pct), 65, '% mới nhất')
})
await throws('Hạng mục có KL thiết kế thì phải nhập KL', () => as('cbkt', `insert into progress_updates(project_id,zone_id,work_item_id,pct) values($1,$2,$3,50)`, [P, Z, W]), /khối lượng/)
await ok('Hạng mục chưa có KL thiết kế: nhập % tay', async () => {
  W2 = (await one('qs', `insert into work_items(zone_id,code,name) values($1,'BO','Bó vỉa') returning id`, [Z])).id
  eq(Number((await one('cbkt', `insert into progress_updates(project_id,zone_id,work_item_id,pct) values($1,$2,$3,30) returning pct`, [P, Z, W2])).pct), 30, '%')
})
await throws('Hạng mục sai phân khu bị chặn', async () => {
  const z2 = (await one('qs', `insert into zones(project_id,code,name) values($1,'PK-02','PK2') returning id`, [P])).id
  await as('cbkt', `insert into progress_updates(project_id,zone_id,work_item_id,qty_done) values($1,$2,$3,1)`, [P, z2, W])
}, /không thuộc phân khu/)
await throws('Ngày tương lai bị chặn', () => as('cbkt', `insert into progress_updates(project_id,zone_id,work_item_id,date,qty_done) values($1,$2,$3,current_date+5,1)`, [P, Z, W]), /tương lai/)
await throws('Người ngoài dự án không nhập được', () => as('cbkt2', `insert into progress_updates(project_id,zone_id,work_item_id,qty_done) values($1,$2,$3,1)`, [P, Z, W]), /row-level security/)
await ok('CBKT không sửa, CHT sửa được; người nhập đính ảnh sau', async () => {
  eq((await as('cbkt', `update progress_updates set qty_done=10 where id=$1 returning id`, [UPD])).length, 0, 'CBKT sửa')
  eq(Number((await one('cht', `update progress_updates set qty_done=45 where id=$1 returning pct`, [UPD])).pct), 45, 'CHT sửa')
  await as('cbkt', `select add_images('progress_updates', $1, array['tt.jpg'])`, [UPD])
  eq((await one('cbkt', 'select images from progress_updates where id=$1', [UPD])).images.length, 1, 'ảnh')
  await throws('  người ngoài không đính ảnh', () => as('out', `select add_images('progress_updates', $1, array['x.jpg'])`, [UPD]), /người nhập/)
})
await ok('Đã bỏ bảng bản vẽ (migration 008)', async () => {
  eq((await one('admin', `select count(*) c from information_schema.tables where table_schema='public' and table_name in ('drawings','drawing_shapes')`)).c, 0, 'bảng bản vẽ còn lại')
})

console.log('Xóa phiếu')
await ok('Người lập xóa được phiếu Nháp có dòng (dòng xóa theo)', async () => {
  const v = await voucher('cbkt', 'XK', { crew_id: CREW }, [{ qty: 1, zone_id: Z, work_item_id: W }, { qty: 2, zone_id: Z, work_item_id: W }])
  eq((await as('cbkt', 'delete from stock_vouchers where id=$1 returning id', [v.id])).length, 1, 'xóa phiếu')
  eq((await one('admin', 'select count(*) c from stock_lines where voucher_id=$1', [v.id])).c, 0, 'dòng còn lại')
})
await ok('Vẫn không xóa lẻ dòng của phiếu đã ghi sổ', async () => {
  const l = await one('admin', `select l.id from stock_lines l join stock_vouchers v on v.id=l.voucher_id where v.status='posted' limit 1`)
  await throws('  xóa dòng phiếu đã ghi sổ', () => as('cbkt', 'delete from stock_lines where id=$1', [l.id]), /không ở trạng thái Nháp/)
})
await ok('Phiếu Đã hủy: người lập hoặc Quản trị xóa được, tồn kho không đổi', async () => {
  const v = await voucher('cbkt', 'XK', { crew_id: CREW }, [{ qty: 1, zone_id: Z, work_item_id: W }])
  eq(await act('cbkt', 'stock_action', v.id, 'cancel'), 'cancelled', 'hủy')
  const before = await bal()
  await throws('  người khác (không phải người lập) không xóa được', async () => { if (!(await as('cht', 'delete from stock_vouchers where id=$1 returning id', [v.id])).length) throw new Error('không xóa được (đúng)') }, /đúng/)
  eq((await as('cbkt', 'delete from stock_vouchers where id=$1 returning id', [v.id])).length, 1, '009: người lập xóa phiếu đã hủy')
  eq(await bal(), before, 'tồn kho')
})
await ok('009: Tháng đã khóa sổ thì không xóa được phiếu, kể cả Quản trị', async () => {
  const wh2 = (await one('admin', 'select warehouse_id w from projects where id=$1', [P2])).w
  const v = await one('cbkt2', `insert into stock_vouchers(project_id,type,warehouse_id) values($1,'NK',$2) returning id`, [P2, wh2])
  await as('cbkt2', 'insert into stock_lines(voucher_id,item_id,qty) values($1,$2,3)', [v.id, VT])
  eq(await act('cbkt2', 'stock_action', v.id, 'submit'), 'posted', 'ghi sổ')
  await as('admin', `select lock_period($1, current_date, true)`, [P2])
  await throws('  Quản trị xóa phiếu tháng đã khóa', () => as('admin', 'delete from stock_vouchers where id=$1', [v.id]), /khóa sổ/)
  await throws('  bỏ ghi sổ tháng đã khóa', () => act('admin', 'stock_action', v.id, 'unpost'), /khóa sổ/)
  await as('admin', `select lock_period($1, current_date, false, 'Thử xong')`, [P2])
  eq((await as('cbkt2', 'delete from stock_vouchers where id=$1 returning id', [v.id])).length, 1, 'mở khóa rồi xóa được')
})

console.log('Phân quyền dạng tích (010)')
await throws('QS (Phiếu kho chỉ Xem) không lập được phiếu kho', () => voucher('qs', 'XK', { crew_id: CREW }), /row-level security/)
await ok('Bỏ dấu Sửa thì không bỏ ghi sổ phiếu người khác được; tích lại thì được', async () => {
  const v = await voucher('cbkt', 'XH', { cancel_reason_id: REASON }, [{ qty: 1 }])
  eq(await act('cbkt', 'stock_action', v.id, 'submit'), 'posted', 'ghi sổ')
  eq((await perm('cht', 'stock')).can_edit, true, '012: người có Duyệt được tích thêm Sửa')
  await as('admin', `update user_perms set can_edit=false where user_id=$1 and module='stock'`, [U.cht])
  await throws('  CHT bỏ ghi khi không còn dấu Sửa', () => act('cht', 'stock_action', v.id, 'unpost'), /bỏ ghi sổ/)
  await as('admin', `update user_perms set can_edit=true where user_id=$1 and module='stock'`, [U.cht])
  eq(await act('cht', 'stock_action', v.id, 'unpost'), 'draft', 'bỏ ghi'); await as('cbkt', 'delete from stock_vouchers where id=$1', [v.id])
})
await ok('Bỏ dự án khỏi danh sách thì không thấy phiếu của dự án đó', async () => {
  await as('admin', 'delete from user_projects where user_id=$1 and project_id=$2', [U.kt, P])
  eq((await as('kt', 'select id from stock_vouchers where project_id=$1', [P])).length, 0, 'không thấy')
  await as('admin', 'insert into user_projects values ($1,$2)', [U.kt, P])
  if (!(await as('kt', 'select id from stock_vouchers where project_id=$1', [P])).length) throw new Error('thêm lại vẫn không thấy')
})
await throws('Người dùng thường không tự tích quyền cho mình', () => as('cbkt', `update user_perms set can_approve=true where user_id=auth.uid() and module='stock' returning 1`).then((r) => { if (!r.length) throw new Error('row-level security: không sửa được') }), /row-level security/)
await ok('Người có quyền Sửa ở Khóa sổ khóa được (trước đây chỉ Quản trị)', async () => {
  await throws('  CHT chưa có quyền Khóa sổ', () => as('cht', `select lock_period($1, current_date - 400, true)`, [P2]), /Khóa sổ/)
})

console.log('Đánh số phiếu (011)')
const curNo = async (id) => (await one('admin', 'select no from stock_vouchers where id=$1', [id])).no
const mmyy = (await one('admin', `select to_char(current_date,'MM.YY') x`)).x
await ok('Số liên tục theo tháng; xóa phiếu tạo lỗ; Đánh lại số lấp lỗ, lưu số cũ', async () => {
  const mk = async () => { const v = await voucher('cbkt', 'TL', { crew_id: CREW }, [{ qty: 1, zone_id: Z, work_item_id: W }]); await act('cbkt', 'stock_action', v.id, 'submit'); return v.id }
  const a = await mk(), b = await mk(), c = await mk()
  const nb = await curNo(b); await as('cbkt', 'delete from stock_vouchers where id=$1', [b])
  const prev = await as('admin', `select * from renumber_stock($1, current_date, 'TL')`, [P])
  eq(prev.length, (await one('admin', `select count(*) c from stock_vouchers where project_id=$1 and type='TL' and no is not null and date_trunc('month',date)=date_trunc('month',current_date)`, [P])).c, 'xem trước đủ phiếu')
  const oldC = await curNo(c); eq(await curNo(a) < oldC, true, 'thứ tự')
  await throws('  CBKT (không có quyền Hệ thống) không đánh lại số', () => as('cbkt', `select * from renumber_stock($1, current_date, 'TL', true)`, [P]), /Hệ thống/)
  await as('admin', `select * from renumber_stock($1, current_date, 'TL', true)`, [P])
  eq(await curNo(c), nb, 'phiếu sau lấp vào số đã xóa')
  eq((await one('admin', 'select no_history from stock_vouchers where id=$1', [c])).no_history[0], oldC, 'lưu số cũ')
  const d = await mk(); eq(await curNo(d), mmyy + '-TL-' + String(prev.length + 1).padStart(3, '0'), 'số tiếp theo sau khi đánh lại')
})
await ok('Đổi ký hiệu / mẫu số: phiếu ghi sổ sau đó dùng mẫu mới', async () => {
  await throws('  Kế toán (Hệ thống chỉ Xem) không đổi được', async () => { if (!(await as('kt', `update numbering_settings set sep='/' returning id`)).length) throw new Error('row-level security') }, /row-level/)
  await throws('  Ký hiệu có dấu cách bị chặn', () => as('admin', `update numbering_settings set codes = codes || '{"XK":"X K"}'`), /không hợp lệ/)
  await as('admin', `update numbering_settings set sep='/', codes = codes || '{"XK":"xtc"}'`)
  const v = await voucher('cbkt', 'XK', { crew_id: CREW }, [{ qty: 1, zone_id: Z, work_item_id: W }]); await act('cbkt', 'stock_action', v.id, 'submit')
  eq((await curNo(v.id)).startsWith(mmyy + '/XTC/'), true, 'mẫu mới ' + (await curNo(v.id)))
  await as('admin', `update numbering_settings set sep='-', codes = codes || '{"XK":"XK"}'`)
})
await throws('Không tự sửa số phiếu nháp', async () => { const v = await voucher('cbkt', 'XK', { crew_id: CREW }); try { await as('cbkt', `update stock_vouchers set no='X' where id=$1`, [v.id]) } finally { await as('cbkt', 'delete from stock_vouchers where id=$1', [v.id]) } }, /số phiếu/)
await ok('Hai dự án cùng tháng được trùng số 001', async () => {
  const wh2 = (await one('admin', 'select warehouse_id w from projects where id=$1', [P2])).w
  const v = await one('cbkt2', `insert into stock_vouchers(project_id,type,warehouse_id) values($1,'NK',$2) returning id`, [P2, wh2])
  await as('cbkt2', 'insert into stock_lines(voucher_id,item_id,qty) values($1,$2,1)', [v.id, VT])
  await act('cbkt2', 'stock_action', v.id, 'submit')
  await as('admin', `select * from renumber_stock($1, current_date, 'NK', true)`, [P2])
  eq(await curNo(v.id), mmyy + '-NK-001', 'dự án 2'); eq(await curNo(NK.id), mmyy + '-NK-001', 'dự án 1 cũng 001')
  await as('cbkt2', 'delete from stock_vouchers where id=$1', [v.id])
})

console.log('Tài khoản – bắt buộc đổi mật khẩu')
await ok('Tài khoản mới mặc định không bị bắt đổi mật khẩu', async () => eq((await one('cbkt', 'select must_change_password m from profiles where id=auth.uid()')).m, false, 'cờ'))
await ok('Quản trị bật cờ; người dùng đổi xong tự tắt được', async () => {
  await as('admin', 'update profiles set must_change_password=true where id in ($1,$2)', [U.cbkt, U.qs])
  await as('cbkt', 'select password_changed()')
  eq((await one('admin', 'select must_change_password m from profiles where id=$1', [U.cbkt])).m, false, 'cờ CBKT')
  eq((await one('admin', 'select must_change_password m from profiles where id=$1', [U.qs])).m, true, 'cờ QS không đổi')
})
await ok('Người dùng thường không tự sửa hồ sơ (kể cả cờ, quyền Quản trị)', async () => {
  eq((await as('qs', 'update profiles set must_change_password=false, is_admin=true where id=auth.uid() returning id')).length, 0, 'số dòng sửa')
  eq((await one('admin', 'select is_admin from profiles where id=$1', [U.qs])).is_admin, false, 'is_admin')
})

console.log('Cây vị trí nhiều cấp (007)')
let T1, T05, CH01, WC1, SWC
await ok('QS tạo Tháp › Tầng › Căn › Phòng, hạng mục gắn ở nhiều cấp', async () => {
  T1 = (await one('qs', `insert into zones(project_id,code,name) values($1,'T1','Tháp 1') returning id`, [P])).id
  T05 = (await one('qs', `insert into zones(project_id,parent_id,code,name) values($1,$2,'T05','Tầng 05') returning id`, [P, T1])).id
  CH01 = (await one('qs', `insert into zones(project_id,parent_id,code,name) values($1,$2,'CH01','Căn 05-01') returning id`, [P, T05])).id
  WC1 = (await one('qs', `insert into zones(project_id,parent_id,code,name) values($1,$2,'WC1','Nhà WC 1') returning id`, [P, CH01])).id
  await as('qs', `insert into work_items(zone_id,code,name,design_qty) values($1,'SS','Sàn sảnh',320)`, [T1])
  await as('qs', `insert into work_items(zone_id,code,name,design_qty) values($1,'SB','Sàn bếp',12.6)`, [CH01])
  SWC = (await one('qs', `insert into work_items(zone_id,code,name,design_qty) values($1,'SWC','Sàn WC',4.8) returning id`, [WC1])).id
})
await ok('Cùng mã T05 ở Tháp khác được phép', async () => {
  const t2 = (await one('qs', `insert into zones(project_id,code,name) values($1,'T2','Tháp 2') returning id`, [P])).id
  await as('qs', `insert into zones(project_id,parent_id,code,name) values($1,$2,'T05','Tầng 05') returning id`, [P, t2])
})
await throws('Trùng mã trong cùng vị trí cha bị chặn', () => as('qs', `insert into zones(project_id,parent_id,code,name) values($1,$2,'T05','X')`, [P, T1]), /duplicate key/)
await throws('Trùng mã vị trí cấp 1 vẫn bị chặn', () => as('qs', `insert into zones(project_id,code,name) values($1,'T1','X')`, [P]), /duplicate key/)
await throws('Không tạo vòng lặp cha – con', () => as('qs', `update zones set parent_id=$1 where id=$2`, [WC1, T1]), /nhánh con/)
await throws('Vị trí cha phải cùng dự án', () => as('admin', `insert into zones(project_id,parent_id,code,name) values($1,$2,'X','X')`, [P2, T1]), /cùng dự án/)
await throws('CBKT không thêm được vị trí', () => as('cbkt', `insert into zones(project_id,parent_id,code,name) values($1,$2,'X','X')`, [P, T1]), /row-level security/)
await ok('PO và tiến độ dùng hạng mục ở cấp sâu như cũ', async () => {
  const po = (await one('qs', `insert into pos(project_id,basis) values($1,'Bóc KL WC') returning id`, [P])).id
  await as('qs', `insert into po_lines(po_id,zone_id,work_item_id,item_id,qty) values($1,$2,$3,$4,5.04)`, [po, WC1, SWC, VT])
  eq((await one('cbkt', `insert into progress_updates(project_id,zone_id,work_item_id,qty_done) values($1,$2,$3,2.4) returning pct`, [P, WC1, SWC])).pct, '50.00', '% hạng mục')
})
await throws('Tiến độ: hạng mục phải thuộc đúng vị trí', () => as('cbkt', `insert into progress_updates(project_id,zone_id,work_item_id,qty_done) values($1,$2,$3,1)`, [P, CH01, SWC]), /không thuộc/)
await throws('Không xóa được vị trí còn vị trí con', () => as('qs', `delete from zones where id=$1`, [CH01]), /foreign key/)
await ok('Nhân bản Tầng 05 → 06, 07: chép cây con, hạng mục, đổi tên căn', async () => {
  const r = (await one('qs', `select zone_clone($1, $2::jsonb, true, '05') r`, [T05, JSON.stringify([{ code: 'T06', name: 'Tầng 06', repl: '06' }, { code: 'T07', name: 'Tầng 07', repl: '07' }])])).r
  eq(r.zones, 6, 'số vị trí'); eq(r.work_items, 4, 'số hạng mục')
  const c = await one('qs', `select c.name, w.design_qty from zones t join zones c on c.parent_id=t.id join work_items w on w.zone_id=c.id where t.parent_id=$1 and t.code='T06'`, [T1])
  eq(c.name, 'Căn 06-01', 'tên căn'); eq(c.design_qty, '12.60', 'KL thiết kế')
})
await ok('Nhân bản lại lần nữa không tạo trùng', async () => {
  const r = (await one('qs', `select zone_clone($1, $2::jsonb, true, '05') r`, [T05, JSON.stringify([{ code: 'T06', name: 'Tầng 06', repl: '06' }])])).r
  eq(r.zones, 0, 'vị trí'); eq(r.work_items, 0, 'hạng mục')
})
await throws('CBKT không nhân bản được', () => as('cbkt', `select zone_clone($1, '[{"code":"T08","name":"Tầng 08"}]'::jsonb)`, [T05]), /không có quyền/)
await ok('QS đặt tên các cấp; CBKT không được', async () => {
  await as('qs', `select set_level_names($1, array['Tháp','Tầng','Khu / Căn','Phòng'])`, [P])
  eq((await one('cbkt', `select level_names[2] n from projects where id=$1`, [P])).n, 'Tầng', 'tên cấp 2')
  await throws('  CBKT đặt tên cấp', () => as('cbkt', `select set_level_names($1, array['X'])`, [P]), /không có quyền/)
})


console.log('013 · Sổ tài sản & CCDC, phiếu bàn giao')
let MC01
await ok('Trước 013: danh mục có CCDC MC01 chưa có thẻ', async () => {
  const cai = (await one('admin', `select id from units where code='cai'`)).id
  MC01 = (await one('admin', `insert into items(kind,code,name,unit_id) values('CCDC','MC01','Máy cắt đá cầm tay MAKITA',$1) returning id`, [cai])).id
})
await db.exec(readFileSync(new URL('../migrations/013_asset_register.sql', import.meta.url), 'utf8'))
const UNIT = (await one('admin', `select id from units where code='cai'`)).id
const save = (u, id, p) => one(u, 'select asset_save($1, $2::jsonb) id', [id, JSON.stringify(p)]).then((r) => r.id)
const cardOf = (id) => one('admin', 'select * from assets where id=$1', [id])
await ok('013: thẻ cũ có tên, loại, ĐVT chép từ danh mục', async () => {
  const c = await card(); eq(c.name, 'Máy cắt đá', 'tên'); eq(c.kind, 'CCDC', 'loại'); eq(!!c.unit_id, true, 'ĐVT')
})
await ok('013: MC01 thành thẻ ở Tổng kho, SL 0, giữ mã; danh mục CCDC ngừng dùng', async () => {
  const c = await one('admin', `select * from assets where item_id=$1`, [MC01])
  eq(c.code, 'MC01', 'mã'); eq(c.qty, '0.00', 'SL'); eq(c.project_id, null, 'Tổng kho')
  eq((await one('admin', `select count(*) c from items where kind<>'VT' and active`)).c, 0, 'danh mục CCDC/TS')
})
await ok('CBKT thấy thẻ ở Tổng kho; QS (không có quyền CCDC) không thấy', async () => {
  eq((await as('cbkt', `select id from assets where code='MC01'`)).length, 1, 'CBKT')
  eq((await as('qs', `select id from assets where code='MC01'`)).length, 0, 'QS')
})
let G
await ok('Tạo thẻ ở Sổ: mã tự sinh CC-0001, TS-0001', async () => {
  G = await save('cbkt', null, { kind: 'CCDC', name: 'Máy cắt MAKITA 4100NH3', unit_id: UNIT, qty: 3, unit_price: 3333333.33, original_value: 10000000, project_id: P, received_date: '2026-12-05' })
  eq((await cardOf(G)).code, 'CC-0001', 'mã CCDC'); eq((await cardOf(G)).residual_value, '10000000.00', 'GTCL ban đầu = nguyên giá')
  const t = await save('admin', null, { kind: 'TS', name: 'Xe nâng 3 tấn', unit_id: UNIT, qty: 1, original_value: 420000000, project_id: null, useful_months: 60 })
  eq((await cardOf(t)).code, 'TS-0001', 'mã TS')
})
await throws('QS không tạo được thẻ', () => save('qs', null, { kind: 'CCDC', name: 'X', unit_id: UNIT, qty: 1, project_id: P }), /quyền/)
await throws('Số lượng âm bị chặn', () => save('cbkt', null, { kind: 'CCDC', name: 'X', unit_id: UNIT, qty: -1, project_id: P }), /âm/)
await throws('Thiếu tên bị chặn', () => save('cbkt', null, { kind: 'CCDC', name: ' ', unit_id: UNIT, qty: 1, project_id: P }), /Tên/)
await throws('Không tự đặt Đang dùng ở Sổ', () => save('cbkt', null, { kind: 'CCDC', name: 'X', unit_id: UNIT, qty: 1, project_id: P, status: 'DANG_DUNG' }), /bàn giao/)
await throws('CBKT2 không sửa thẻ dự án khác', async () => save('cbkt2', G, { kind: 'CCDC', name: 'X', unit_id: UNIT, qty: 1, project_id: P2 }), /quyền/)
let BG
await throws('Phiếu bàn giao thiếu ngày giờ bị chặn', async () => {
  BG = await av('cbkt', 'GIAO', { holder: 'Lê Hoàng Nam' }, [{ asset_id: G, qty: 1 }])
  await act('cbkt', 'asset_action', BG, 'submit')
}, /Ngày giờ/)
await ok('Giao 1/3 máy: tách thẻ CC-0001.1, chia nguyên giá làm tròn đồng; ngày phiếu theo ngày giờ giao', async () => {
  await as('cbkt', `update asset_vouchers set handed_at='2026-12-14 08:30+07' where id=$1`, [BG])
  eq(await act('cbkt', 'asset_action', BG, 'submit'), 'posted', 'ghi sổ')
  const ch = await one('admin', `select * from assets where parent_id=$1`, [G]); const g = await cardOf(G)
  eq(ch.code, 'CC-0001.1', 'mã con'); eq(ch.qty, '1.00', 'SL con'); eq(ch.original_value, '3333333.00', 'NG con'); eq(ch.holder, 'Lê Hoàng Nam', 'người giữ'); eq(ch.status, 'DANG_DUNG', 'tt')
  eq(g.qty, '2.00', 'SL gốc'); eq(g.original_value, '6666667.00', 'NG gốc'); eq(g.status, 'TRONG_KHO', 'gốc vẫn trong kho')
  eq((await one('admin', 'select date from asset_vouchers where id=$1', [BG])).date.toISOString?.().slice(0, 10) ?? '', '2026-12-14', 'ngày phiếu')
})
await ok('Bỏ ghi phiếu bàn giao: gộp lại như cũ', async () => {
  await act('cbkt', 'asset_action', BG, 'unpost'); const g = await cardOf(G)
  eq(g.qty, '3.00', 'SL'); eq(g.original_value, '10000000.00', 'NG'); eq((await one('admin', `select count(*) c from assets where parent_id=$1`, [G])).c, 0, 'thẻ con')
})
await throws('Giao quá số lượng bị chặn', async () => {
  const id = await av('cbkt', 'GIAO', { holder: 'X', handed_at: '2026-12-14 09:00+07' }, [{ asset_id: G, qty: 5 }]); await act('cbkt', 'asset_action', id, 'submit')
}, /chỉ còn/)
await ok('Giao cả thẻ: Đang dùng, có người giữ', async () => {
  await act('cbkt', 'asset_action', BG, 'cancel')
  const id = await av('cbkt', 'GIAO', { holder: 'Trần Minh Đức', handed_at: '2026-12-14 10:00+07' }, [{ asset_id: G }])
  await act('cbkt', 'asset_action', id, 'submit'); const g = await cardOf(G); eq(g.status, 'DANG_DUNG', 'tt'); eq(g.holder, 'Trần Minh Đức', 'giữ')
  BG = id
})
await ok('Sửa ở Sổ: chuyển Đang sửa chữa (ghi nhật ký) → phiếu trước không bỏ ghi được', async () => {
  const g = await cardOf(G)
  await save('cbkt', G, { ...g, status: 'SUA_CHUA', images: g.images })
  eq((await cardOf(G)).status, 'SUA_CHUA', 'tt'); eq((await cardOf(G)).holder, 'Trần Minh Đức', 'vẫn giữ người giữ')
  eq((await one('admin', `select count(*) c from audit_log where table_name='assets' and record_id=$1`, [G])).c > 0, true, 'nhật ký')
  await throws('  Bỏ ghi phiếu giao sau khi sửa ở Sổ', () => act('cbkt', 'asset_action', BG, 'unpost'), /sau phiếu này/)
})
await throws('Thẻ đã có phiếu không xóa được', () => as('cbkt', 'select asset_delete($1)', [G]), /Thanh lý/)
await ok('Thẻ chưa có phiếu xóa được', async () => {
  const id = await save('cbkt', null, { kind: 'CCDC', name: 'Nhập nhầm', unit_id: UNIT, qty: 1, project_id: P })
  await as('cbkt', 'select asset_delete($1)', [id]); eq(await cardOf(id), undefined, 'đã xóa')
})

console.log('014 – Xóa danh mục, dự án, vị trí, hạng mục, PO')
await as('admin', `update crews set active=false where id=$1`, [CREW])
await db.exec(readFileSync(new URL('../migrations/014_catalog_delete.sql', import.meta.url), 'utf8'))
await ok('014: tổ đội đang tắt được bật lại; CCDC cũ trong danh mục (chưa phát sinh) vẫn Ngừng', async () => {
  eq((await one('admin', 'select active from crews where id=$1', [CREW])).active, true, 'tổ đội')
  eq((await one('admin', 'select active from items where id=$1', [MC01])).active, false, 'MC01')
})
const rows = async (u, sql, p) => (await as(u, sql, p)).length
await ok('014: ai có Sửa ở Danh mục / Vị trí được tự tích Xóa', async () => {
  eq((await perm('qs', 'zone')).can_delete, true, 'QS vị trí'); eq((await perm('cbkt', 'catalog')).can_delete, true, 'CBKT danh mục')
  eq((await perm('cbkt', 'zone')).can_delete, false, 'CBKT vị trí (chỉ Xem)'); eq((await perm('tq', 'catalog')).can_delete, false, 'Thủ quỹ danh mục')
})
await throws('Vật tư đã có phiếu không xóa được', () => as('qs', 'delete from items where id=$1', [VT]), /foreign key/)
await ok('Vật tư chưa dùng: người tạo tự xóa được; người không có quyền thì không xóa được', async () => {
  const m2 = (await one('admin', `select id from units where code='m2'`)).id
  const a = (await one('cbkt', `insert into items(kind,code,name,unit_id,category) values('VT','NHAM-01','Nhập nhầm',$1,'CHINH') returning id`, [m2])).id
  eq(await rows('tq', 'delete from items where id=$1 returning id', [a]), 0, 'Thủ quỹ')
  eq(await rows('cbkt', 'delete from items where id=$1 returning id', [a]), 1, 'người tạo')
})
await throws('ĐVT đã dùng không xóa được', () => as('qs', `delete from units where code='m2'`), /foreign key/)
await throws('Tổ đội đã có phiếu không xóa được', () => as('qs', 'delete from crews where id=$1', [CREW]), /foreign key/)
await ok('Tổ đội chưa dùng xóa được (cần tích Xóa ở Danh mục)', async () => {
  const c = (await one('qs', `insert into crews(code,name) values('TD-NHAM','Nhầm') returning id`)).id
  eq(await rows('tq', 'delete from crews where id=$1 returning id', [c]), 0, 'Thủ quỹ')
  eq(await rows('qs', 'delete from crews where id=$1 returning id', [c]), 1, 'QS')
})
await throws('PO đã có phiếu kho không xóa được', () => as('qs', 'delete from pos where id=$1', [PO]), /đã có phiếu kho/)
await ok('PO đã gửi / đã đóng nhưng chưa có phiếu: xóa được, dòng PO xóa theo', async () => {
  for (const close of [false, true]) {
    const id = (await one('qs', `insert into pos(project_id,basis) values($1,'xóa thử') returning id`, [P])).id
    await as('qs', `insert into po_lines(po_id,zone_id,work_item_id,item_id,qty) values($1,$2,$3,$4,5)`, [id, Z, W, VT])
    await as('qs', `select po_action($1,'send')`, [id]); if (close) await as('qs', `select po_action($1,'close')`, [id])
    eq(await rows('qs', 'delete from pos where id=$1 returning id', [id]), 1, close ? 'PO đóng' : 'PO đã gửi')
    eq((await one('admin', 'select count(*) c from po_lines where po_id=$1', [id])).c, 0, 'dòng PO')
  }
})
await throws('Hạng mục đã có phiếu không xóa được', () => as('qs', 'delete from work_items where id=$1', [W]), /foreign key/)
await ok('Vị trí, hạng mục chưa dùng: cần tích Xóa (không còn dùng tích Sửa)', async () => {
  const z = (await one('qs', `insert into zones(project_id,code,name) values($1,'PK-NHAM','Nhầm') returning id`, [P])).id
  await as('admin', `update user_perms set can_delete=false where user_id=$1 and module='zone'`, [U.qs])
  eq(await rows('qs', 'delete from zones where id=$1 returning id', [z]), 0, 'chỉ có Sửa')
  await as('admin', `update user_perms set can_delete=true where user_id=$1 and module='zone'`, [U.qs])
  eq(await rows('qs', 'delete from zones where id=$1 returning id', [z]), 1, 'có Xóa')
})
await throws('Dự án đã phát sinh không xóa được', () => as('admin', 'select project_delete($1)', [P]), /đã phát sinh PO, phiếu kho/)
await ok('Dự án chưa phát sinh: người có tích Xóa (không phải Quản trị) xóa được, kèm vị trí, hạng mục, kho dự án', async () => {
  const p = (await one('admin', `insert into projects(code,name) values('DA-NHAM','Nhầm') returning id, warehouse_id`)).id
  await as('admin', 'insert into user_projects values ($1,$2),($3,$2)', [U.qs, p, U.cbkt])
  const t = (await one('qs', `insert into zones(project_id,code,name) values($1,'T1','Tháp 1') returning id`, [p])).id
  const f = (await one('qs', `insert into zones(project_id,parent_id,code,name) values($1,$2,'T05','Tầng 5') returning id`, [p, t])).id
  await as('qs', `insert into work_items(zone_id,code,name,design_qty) values($1,'SAN','Sàn',10)`, [f])
  const wh = (await one('admin', 'select warehouse_id w from projects where id=$1', [p])).w
  await throws('  CBKT (không có tích Xóa) không xóa được dự án', () => as('cbkt', 'select project_delete($1)', [p]), /quyền/)
  await as('qs', 'select project_delete($1)', [p])
  eq((await one('admin', 'select count(*) c from projects where id=$1', [p])).c, 0, 'dự án')
  eq((await one('admin', 'select count(*) c from zones where project_id=$1', [p])).c, 0, 'vị trí')
  eq((await one('admin', 'select count(*) c from warehouses where id=$1', [wh])).c, 0, 'kho dự án')
  eq((await one('admin', `select count(*) c from audit_log where table_name='projects' and action='delete' and record_id=$1`, [p])).c, 1, 'nhật ký')
})

console.log('015 – Sửa thẳng phiếu đã ghi sổ')
await db.exec(readFileSync(new URL('../migrations/015_edit_posted.sql', import.meta.url), 'utf8'))
const vs = async (u, kind, id, h, ls, post) => (await one(u, 'select voucher_save($1,$2,$3::jsonb,$4::jsonb,$5) r', [kind, id, JSON.stringify(h), JSON.stringify(ls), post])).r
const stockLines = async (id) => (await as('admin', 'select qty from stock_lines where voucher_id=$1 order by sort', [id])).map((r) => Number(r.qty))
let E
await ok('Phiếu mới lưu + ghi sổ một lần, có số', async () => {
  const b = await bal()
  const r = await vs('cbkt', 'stock', null, { type: 'NK', project_id: P, warehouse_id: await WH(), date: '2026-12-20' }, [{ item_id: VT, qty: 275, sort: 0 }], true)
  E = r.id; eq(r.status, 'posted', 'tt'); eq(await bal(), b + 275, 'tồn')
  eq(!!(await one('admin', 'select no from stock_vouchers where id=$1', [E])).no, true, 'có số')
})
await ok('Sửa phiếu đã ghi sổ 275 → 270: vẫn Đã ghi sổ, giữ số, tồn giảm 5', async () => {
  const b = await bal(); const no = (await one('admin', 'select no from stock_vouchers where id=$1', [E])).no
  const r = await vs('cbkt', 'stock', E, { date: '2026-12-20', description: 'sửa SL' }, [{ item_id: VT, qty: 270, sort: 0 }], true)
  eq(r.status, 'posted', 'tt'); eq(await bal(), b - 5, 'tồn'); eq((await one('admin', 'select no from stock_vouchers where id=$1', [E])).no, no, 'số')
  eq((await stockLines(E))[0], 270, 'SL')
})
await ok('Sửa lỗi giữa chừng: phiếu giữ nguyên Đã ghi sổ và nội dung cũ', async () => {
  const b = await bal()
  await throws('  Ghi sổ phiếu không còn dòng', () => vs('cbkt', 'stock', E, { date: '2026-12-20', description: 'xóa dòng' }, [], true), /chưa có dòng/)
  eq((await one('admin', 'select status, description d from stock_vouchers where id=$1', [E])).status, 'posted', 'tt')
  eq((await one('admin', 'select description d from stock_vouchers where id=$1', [E])).d, 'sửa SL', 'diễn giải cũ')
  eq((await stockLines(E))[0], 270, 'SL cũ'); eq(await bal(), b, 'tồn')
})
await throws('Không đổi ngày phiếu sang năm khác', () => vs('cbkt', 'stock', E, { date: '2027-01-02' }, [{ item_id: VT, qty: 270, sort: 0 }], true), /năm khác/)
await throws('QS (chỉ Xem phiếu kho) không sửa được phiếu đã ghi sổ', () => vs('qs', 'stock', E, { date: '2026-12-20' }, [{ item_id: VT, qty: 1, sort: 0 }], true), /quyền/)
await ok('Chọn Nháp + Ghi: phiếu về Nháp, không tính vào tồn', async () => {
  const b = await bal()
  eq((await vs('cbkt', 'stock', E, { date: '2026-12-20' }, [{ item_id: VT, qty: 270, sort: 0 }], false)).status, 'draft', 'tt'); eq(await bal(), b - 270, 'tồn')
})
await ok('Quỹ được phép âm: phiếu chi lớn hơn tồn quỹ vẫn ghi sổ', async () => {
  const r = await vs('tq', 'cash', null, { project_id: P, type: 'PC', date: '2026-12-20', person: 'Anh B', reason: 'Chi lớn', amount: 999e6, expense_category_id: CAT }, null, true)
  eq(r.status, 'posted', 'tt')
  eq(Number((await one('tq', 'select balance b from cash_balance where project_id=$1', [P])).b) < 0, true, 'quỹ âm')
  eq((await vs('tq', 'cash', r.id, { date: '2026-12-20', amount: 500e6 }, null, true)).status, 'posted', 'sửa số tiền phiếu đã ghi sổ')
  eq(Number((await one('admin', 'select amount a from cash_vouchers where id=$1', [r.id])).a), 500e6, 'số tiền mới')
})
await ok('Phiếu bàn giao đã ghi sổ: sửa SL giao 1 → 2, thẻ con tách lại đúng', async () => {
  const c = await save('cbkt', null, { kind: 'CCDC', name: 'Máy mài', unit_id: UNIT, qty: 4, original_value: 4000000, project_id: P })
  const h = { project_id: P, type: 'GIAO', date: '2026-12-20', holder: 'Tổ anh Nam', handed_at: '2026-12-20 08:00+07' }
  const r = await vs('cbkt', 'asset', null, h, [{ asset_id: c, qty: 1, sort: 0 }], true); eq(r.status, 'posted', 'ghi sổ')
  eq((await cardOf(c)).qty, '3.00', 'gốc còn 3')
  eq((await vs('cbkt', 'asset', r.id, h, [{ asset_id: c, qty: 2, sort: 0 }], true)).status, 'posted', 'sửa')
  eq((await cardOf(c)).qty, '2.00', 'gốc còn 2'); eq((await one('admin', 'select sum(qty) q, count(*) n from assets where parent_id=$1', [c])).q, '2.00', 'thẻ con 2')
  eq((await one('admin', 'select count(*) n from assets where parent_id=$1', [c])).n, 1, 'một thẻ con')
})
await throws('Phiếu đã hủy không sửa được', async () => {
  const r = await vs('cbkt', 'stock', null, { type: 'NK', project_id: P, warehouse_id: await WH(), date: '2026-12-21' }, [{ item_id: VT, qty: 1, sort: 0 }], true)
  await act('cbkt', 'stock_action', r.id, 'cancel')
  await vs('cbkt', 'stock', r.id, { date: '2026-12-21' }, [{ item_id: VT, qty: 2, sort: 0 }], true)
}, /đã hủy/)

console.log('016 – Năm tài chính, số dư đầu kỳ')
const WHID = await WH()
await db.exec(readFileSync(new URL('../migrations/016_fiscal_year.sql', import.meta.url), 'utf8'))
const years = async () => (await as('cbkt', 'select year from fiscal_years order by year')).map((r) => r.year)
await ok('Năm có sẵn: năm đang có dữ liệu + năm hiện tại', async () => eq((await years()).includes(2026), true, '2026'))
await throws('Người thường không tạo được năm', () => as('cbkt', 'select fiscal_year_create(2027)'), /Quản trị/)
await ok('Quản trị tạo năm tiếp theo và năm cũ', async () => {
  const ys = await years(); const hi = ys[ys.length - 1], lo = ys[0]
  await as('admin', 'select fiscal_year_create($1)', [hi + 1]); await as('admin', 'select fiscal_year_create($1)', [lo - 1])
  eq((await years()).length, ys.length + 2, 'số năm')
})
await throws('Không tạo năm cách quãng', async () => { const ys = await years(); await as('admin', 'select fiscal_year_create($1)', [ys[ys.length - 1] + 2]) }, /Chỉ tạo được/)
await throws('Phiếu ngày thuộc năm chưa tạo bị chặn', async () => {
  const ys = await years()
  await vs('cbkt', 'stock', null, { type: 'NK', project_id: P, warehouse_id: await WH(), date: `${ys[ys.length - 1] + 1}-03-01` }, [{ item_id: VT, qty: 1, sort: 0 }], false)
}, /chưa được tạo/)
await throws('Năm đã có phiếu không xóa được', () => as('admin', 'select fiscal_year_delete(2026)'), /Chỉ xóa được|không xóa được/)
await ok('Xóa năm đầu chưa có dữ liệu', async () => { const ys = await years(); await as('admin', 'select fiscal_year_delete($1)', [ys[0]]); eq((await years()).length, ys.length - 1, 'số năm') })
await throws('Chuyển năm còn phiếu Nháp bị chặn', () => as('admin', 'select fiscal_year_carry(2026)'), /phiếu Nháp/)
await ok('Chuyển năm cuối (không còn Nháp): tạo năm sau, khóa sổ 12 tháng', async () => {
  const ys = await years(); const hi = ys[ys.length - 1]
  const r = (await one('admin', 'select fiscal_year_carry($1) r', [hi])).r
  eq(r.year, hi + 1, 'năm mới'); eq((await years()).includes(hi + 1), true, 'đã tạo')
  eq((await one('admin', `select count(*) c from period_locks where project_id=$1 and locked and extract(year from month)=$2`, [P, hi])).c, 12, '12 tháng khóa')
  await throws('  Phiếu trong năm đã chuyển bị chặn (khóa sổ)', () => vs('cbkt', 'stock', null, { type: 'NK', project_id: P, warehouse_id: WHID, date: `${hi}-05-01` }, [{ item_id: VT, qty: 1, sort: 0 }], false), /khóa sổ/)
})
await ok('Số dư quỹ đầu kỳ (loại DK): người có Sửa ở Hệ thống nhập được, số âm được, cộng vào quỹ', async () => {
  await as('admin', `insert into user_perms(user_id,module,can_view,can_edit,can_delete) values($1,'system',true,true,false) on conflict (user_id,module) do update set can_view=true, can_edit=true`, [U.qs])
  const before = Number((await one('admin', 'select balance b from cash_balance where project_id=$1', [P])).b)
  const r = await vs('qs', 'cash', null, { project_id: P, type: 'DK', date: '2026-12-01', person: 'Số dư đầu kỳ', reason: 'Số dư đầu kỳ quỹ', amount: -2e6 }, null, true)
  eq(r.status, 'posted', 'tt')
  eq(Number((await one('admin', 'select balance b from cash_balance where project_id=$1', [P])).b), before - 2e6, 'quỹ')
})
await throws('Không có Sửa ở Hệ thống thì không nhập số dư đầu kỳ', () => vs('cbkt', 'stock', null, { type: 'DK', project_id: P, warehouse_id: WHID, date: '2026-12-01' }, [{ item_id: VT, qty: 5, sort: 0 }], true), /Hệ thống|row-level|quyền/)
await ok('Tồn kho đầu kỳ: người có Sửa ở Hệ thống (không cần Quản trị)', async () => {
  const b = await bal()
  eq((await vs('qs', 'stock', null, { type: 'DK', project_id: P, warehouse_id: WHID, date: '2026-12-01' }, [{ item_id: VT, qty: 5, sort: 0 }], true)).status, 'posted', 'tt')
  eq(await bal(), b + 5, 'tồn')
})

console.log('017 – Xóa phiếu thu chi, phiếu bàn giao Đã ghi sổ')
await db.exec(readFileSync(new URL('../migrations/017_delete_posted.sql', import.meta.url), 'utf8'))
const fund = async () => Number((await one('admin', 'select balance b from cash_balance where project_id=$1', [P])).b)
const setCashDel = (u, on) => as('admin', `insert into user_perms(user_id,module,can_view,can_edit,can_delete) values($1,'cash',true,true,$2) on conflict (user_id,module) do update set can_view=true, can_edit=true, can_delete=$2`, [U[u], on])
await ok('Người lập không có tích Xóa: không xóa được phiếu thu đã ghi sổ, quỹ giữ nguyên', async () => {
  await setCashDel('tq', false)
  const r = await vs('tq', 'cash', null, { project_id: P, type: 'PT', date: '2026-12-15', person: 'Anh A', reason: 'Tạm ứng', amount: 10e6, source: 'Tạm ứng từ công ty' }, null, true)
  const b = await fund()
  eq((await as('tq', 'delete from cash_vouchers where id=$1 returning id', [r.id])).length, 0, 'số phiếu xóa')
  eq(await fund(), b, 'quỹ')
  await setCashDel('tq', true)
  eq((await as('tq', 'delete from cash_vouchers where id=$1 returning id', [r.id])).length, 1, 'có tích Xóa thì xóa được')
  eq(await fund(), b - 10e6, 'quỹ giảm 10tr')
})
await ok('Xóa phiếu chi đã ghi sổ: quỹ tăng lại, Nhật ký giữ nội dung', async () => {
  const r = await vs('tq', 'cash', null, { project_id: P, type: 'PC', date: '2026-12-15', person: 'Anh A', reason: 'Điện nước', amount: 2e6, expense_category_id: CAT }, null, true)
  const b = await fund()
  eq((await as('tq', 'delete from cash_vouchers where id=$1 returning id', [r.id])).length, 1, 'xóa')
  eq(await fund(), b + 2e6, 'quỹ tăng 2tr')
  eq((await one('admin', `select count(*) c from audit_log where record_id=$1::text and action='delete'`, [r.id])).c, 1, 'nhật ký')
})
await ok('Tháng đã khóa sổ: không xóa được phiếu thu chi đã ghi sổ', async () => {
  const r = await vs('admin', 'cash', null, { project_id: P2, type: 'PT', date: '2026-12-15', person: 'Anh A', reason: 'Thu', amount: 1e6, source: 'Tạm ứng từ công ty' }, null, true)
  await as('admin', `select lock_period($1, '2026-12-15'::date, true)`, [P2])
  await throws('  Quản trị xóa khi đã khóa sổ', () => as('admin', 'delete from cash_vouchers where id=$1', [r.id]), /khóa sổ/)
  await as('admin', `select lock_period($1, '2026-12-15'::date, false, 'Thử xong')`, [P2])
  eq((await as('admin', 'delete from cash_vouchers where id=$1 returning id', [r.id])).length, 1, 'mở khóa rồi xóa được')
})
const setAssetDel = (u, on) => as('admin', `insert into user_perms(user_id,module,can_view,can_edit,can_delete) values($1,'asset',true,true,$2) on conflict (user_id,module) do update set can_view=true, can_edit=true, can_delete=$2`, [U[u], on])
const giao = (u, c, qty, holder = 'Tổ anh Nam', at = '2026-12-15 08:00+07') => vs(u, 'asset', null, { project_id: P, type: 'GIAO', date: at.slice(0, 10), holder, handed_at: at }, [{ asset_id: c, qty, sort: 0 }], true)
await ok('Xóa phiếu bàn giao đã ghi sổ (giao 2/4 máy): thẻ con bị gộp lại, thẻ gốc đủ 4 máy, về Trong kho', async () => {
  const c = await save('cbkt', null, { kind: 'CCDC', name: 'Máy cắt rung', unit_id: UNIT, qty: 4, original_value: 9400000, project_id: P })
  const r = await giao('cbkt', c, 2); eq(r.status, 'posted', 'ghi sổ')
  eq((await one('admin', 'select count(*) n from assets where parent_id=$1', [c])).n, 1, 'có thẻ con')
  await setAssetDel('cbkt', false)
  eq((await as('cbkt', 'delete from asset_vouchers where id=$1 returning id', [r.id])).length, 0, 'không tích Xóa thì không xóa được')
  await setAssetDel('cbkt', true)
  eq((await as('cbkt', 'delete from asset_vouchers where id=$1 returning id', [r.id])).length, 1, 'xóa')
  const a = await cardOf(c); eq(a.qty, '4.00', 'SL gốc'); eq(Number(a.original_value), 9400000, 'nguyên giá'); eq(a.status, 'TRONG_KHO', 'tình trạng')
  eq((await one('admin', 'select count(*) n from assets where parent_id=$1', [c])).n, 0, 'thẻ con đã gộp')
})
await ok('Xóa phiếu giao cả thẻ: thẻ về Trong kho, bỏ người giữ', async () => {
  const c = await save('cbkt', null, { kind: 'TS', name: 'Máy mài cầm tay', unit_id: UNIT, qty: 1, original_value: 2500000, project_id: P })
  const r = await giao('cbkt', c, null)
  eq((await cardOf(c)).status, 'DANG_DUNG', 'đang dùng')
  eq((await as('cbkt', 'delete from asset_vouchers where id=$1 returning id', [r.id])).length, 1, 'xóa')
  const a = await cardOf(c); eq(a.status, 'TRONG_KHO', 'tình trạng'); eq(a.holder, null, 'người giữ')
})
await throws('Thẻ đã có phiếu bàn giao sau: không xóa được phiếu trước, thẻ giữ nguyên', async () => {
  const c = await save('cbkt', null, { kind: 'TS', name: 'Máy khoan', unit_id: UNIT, qty: 1, original_value: 1e6, project_id: P })
  const r1 = await giao('cbkt', c, null, 'Tổ anh Nam', '2026-12-15 08:00+07')
  await giao('cbkt', c, null, 'Tổ anh Bình', '2026-12-16 08:00+07')
  try { await as('cbkt', 'delete from asset_vouchers where id=$1', [r1.id]) }
  finally { eq((await cardOf(c)).holder, 'Tổ anh Bình', 'người giữ không đổi'); eq((await one('admin', 'select count(*) n from asset_vouchers where id=$1', [r1.id])).n, 1, 'phiếu còn') }
}, /phiếu sau/)
await ok('Sửa nhiều phiếu bàn giao (v3.1): đổi Người nhận phiếu đã ghi sổ (gửi lại dòng cũ) → thẻ con đổi người giữ, vẫn 2 máy', async () => {
  const c = await save('cbkt', null, { kind: 'CCDC', name: 'Máy cắt nước', unit_id: UNIT, qty: 4, original_value: 4e6, project_id: P })
  const r = await giao('cbkt', c, 2)
  const ls = (await as('admin', 'select sort, asset_id, condition, note, qty from asset_voucher_lines where voucher_id=$1 order by sort', [r.id]))
  eq((await vs('cbkt', 'asset', r.id, { holder: 'Tổ anh Hùng' }, ls, true)).status, 'posted', 'tt')
  const kid = await one('admin', 'select qty, holder from assets where parent_id=$1', [c])
  eq(kid.holder, 'Tổ anh Hùng', 'người giữ'); eq(kid.qty, '2.00', 'SL thẻ con'); eq((await cardOf(c)).qty, '2.00', 'gốc còn 2')
  eq((await one('admin', 'select count(*) n from assets where parent_id=$1', [c])).n, 1, 'một thẻ con')
})

await ok('Sửa nhiều phiếu (v3.1): gửi riêng Lý do + Danh mục, phiếu vẫn Đã ghi sổ, số tiền và số phiếu giữ nguyên', async () => {
  const r = await vs('tq', 'cash', null, { project_id: P, type: 'PC', date: '2026-12-14', person: 'Chu Văn Vũ', reason: 'tétt', amount: 2e6, expense_category_id: CAT }, null, true)
  const b = await fund(); const no = (await one('admin', 'select no from cash_vouchers where id=$1', [r.id])).no
  eq((await vs('tq', 'cash', r.id, { reason: 'Tiền điện tháng 12', date: '2026-12-16' }, null, true)).status, 'posted', 'tt')
  const x = await one('admin', 'select reason, amount, no, date::text d, person from cash_vouchers where id=$1', [r.id])
  eq(x.reason, 'Tiền điện tháng 12', 'lý do'); eq(Number(x.amount), 2e6, 'số tiền'); eq(x.no, no, 'số'); eq(x.d, '2026-12-16', 'ngày'); eq(x.person, 'Chu Văn Vũ', 'người nhận giữ nguyên')
  eq(await fund(), b, 'quỹ không đổi')
})
console.log('Sao lưu về PC (v3.2, migration 018)')
const oldLog = (await db.query(`select count(*) n from audit_log where table_name in ('stock_vouchers','cash_vouchers','pos')`)).rows[0].n
await db.exec(readFileSync(new URL('../migrations/018_backup.sql', import.meta.url), 'utf8'))
await ok('Nhật ký cũ được điền dự án: phiếu kho, PO, quỹ và dòng phiếu', async () => {
  if (!Number(oldLog)) throw new Error('không có Nhật ký cũ để thử')
  eq((await db.query(`select count(*) n from audit_log where table_name in ('stock_vouchers','cash_vouchers','pos','stock_lines','po_lines','zones','work_items') and project_id is null`)).rows[0].n, 0, 'dòng thiếu dự án')
})
await ok('Xóa phiếu kho: Nhật ký của phiếu và của dòng đều ghi đúng dự án', async () => {
  const r = await vs('admin', 'stock', null, { project_id: P, type: 'DK', date: '2026-12-10', warehouse_id: await WH() }, [{ item_id: VT, qty: 3 }], false)
  await as('admin', 'delete from stock_vouchers where id=$1', [r.id])
  const x = (await db.query(`select table_name t, project_id p from audit_log where action='delete' and (record_id=$1 or old_data->>'voucher_id'=$1)`, [r.id])).rows
  eq(x.length, 2, 'phiếu + dòng'); x.forEach((y) => eq(y.p, P, y.t))
})
const cnt = async (u, p = P) => (await one(u, 'select project_counts($1) c', [p])).c
const rec = (u, c, p = P) => one(u, 'select * from backup_record($1,$2,5,0)', [p, JSON.stringify(c)])
await ok('Số đếm khớp với dữ liệu người sao lưu đọc được', async () => {
  const c = await cnt('admin')
  eq(c.stock_vouchers, (await one('admin', 'select count(*) n from stock_vouchers where project_id=$1', [P])).n, 'phiếu kho')
  eq(c.stock_lines, (await one('admin', 'select count(*) n from stock_lines l join stock_vouchers v on v.id=l.voucher_id where v.project_id=$1', [P])).n, 'dòng phiếu')
  eq(c.audit_log, (await one('admin', 'select count(*) n from audit_log where project_id=$1', [P])).n, 'nhật ký')
})
await ok('Quản trị sao lưu: bản đủ, có trong Nhật ký', async () => {
  const b = await rec('admin', await cnt('admin')); eq(b.is_full, true, 'đủ'); eq(b.created_by, U.admin, 'người sao lưu')
  eq((await one('admin', `select count(*) n from audit_log where table_name='backup_log' and record_id=$1`, [String(b.id)])).n, 1, 'nhật ký')
})
await ok('CBKT không có Xem Quỹ: sao lưu được, bản một phần, không lộ số phiếu quỹ', async () => {
  await db.query(`delete from user_perms where user_id=$1 and module='cash'`, [U.cbkt])
  const c = await cnt('cbkt'); eq('cash_vouchers' in c, false, 'không có quỹ')
  eq((await rec('cbkt', c)).is_full, false, 'một phần')
})
await throws('Bản trên PC thiếu phiếu: không ghi nhận', async () => { const c = await cnt('admin'); await rec('admin', { ...c, stock_vouchers: c.stock_vouchers - 1 }) }, /chưa khớp/)
await throws('Bản trên PC thiếu hẳn một phần: không ghi nhận', async () => { const c = await cnt('admin'); delete c.zones; await rec('admin', c) }, /chưa khớp/)
await throws('Người ngoài dự án: không sao lưu được', () => cnt('out'), /không làm việc/)
await throws('Không ghi thẳng vào lịch sử sao lưu', () => as('admin', `insert into backup_log(project_id,is_full,counts,files) values ($1,true,'{}',0)`, [P]), /row-level security/)
await ok('Người ngoài dự án không thấy lịch sử sao lưu', async () => eq((await one('out', 'select count(*) n from backup_log')).n, 0, 'số dòng'))
console.log('Xóa dữ liệu dự án, xóa tài khoản (v3.3, migration 019)')
await db.exec(readFileSync(new URL('../migrations/019_purge.sql', import.meta.url), 'utf8'))
console.log('Sửa lỗi sau đợt test (v3.4, migration 020)')
{
  const wx = (await one('admin', `insert into work_items(zone_id,code,name,design_qty) values($1,'T20','Thử 020',1000) returning id`, [Z])).id
  await as('admin', `insert into progress_updates(project_id,zone_id,work_item_id,date,qty_done,pct) values($1,$2,$3,'2026-12-10',500,0)`, [P, Z, wx])
  const po = (await one('admin', `insert into pos(project_id,basis,date) values($1,'Thử 020','2026-12-01') returning id`, [P])).id
  const pl = (await one('admin', `insert into po_lines(po_id,zone_id,work_item_id,item_id,qty) values($1,$2,$3,$4,20) returning id`, [po, Z, wx, VT])).id
  await one('admin', `select po_action($1,'send')`, [po])
  const nk = await vs('admin', 'stock', null, { project_id: P, type: 'NK', date: '2026-12-10', warehouse_id: await WH(), po_id: po }, [{ item_id: VT, qty: 20, po_line_id: pl }], true)
  await as('admin', 'update po_lines set qty=100 where id=$1', [pl])   // lỗi cũ: vẫn 'done'
  const pst = async () => (await one('admin', 'select status from pos where id=$1', [po])).status
  eq(await pst(), 'done', 'trước 020')
  await db.exec(readFileSync(new URL('../migrations/020_checks.sql', import.meta.url), 'utf8'))
  await ok('Chạy 020: PO cũ sai trạng thái được tính lại', async () => eq(await pst(), 'supplying', 'PO'))
  await ok('Giảm KL PO về 20 → Đã cấp đủ; thêm dòng mới → Đang cấp; xóa dòng → Đã cấp đủ', async () => {
    await as('admin', 'update po_lines set qty=20 where id=$1', [pl]); eq(await pst(), 'done', 'giảm')
    const l2 = (await one('admin', `insert into po_lines(po_id,zone_id,work_item_id,item_id,qty) values($1,$2,$3,$4,5) returning id`, [po, Z, wx, VT])).id; eq(await pst(), 'supplying', 'thêm')
    await as('admin', 'delete from po_lines where id=$1', [l2]); eq(await pst(), 'done', 'xóa')
  })
  await throws('Sau khi trạng thái PO tự đổi, vẫn không sửa thẳng được trạng thái', () => as('admin', `update pos set status='sent' where id=$1`, [po]), /đổi qua nút/)
  const pct = async () => Number((await one('admin', 'select pct from work_item_progress where work_item_id=$1', [wx])).pct)
  await ok('Đổi KL thiết kế 1.000 → 500 m²: 50% thành 100%', async () => { eq(await pct(), 50, 'trước'); await as('admin', 'update work_items set design_qty=500 where id=$1', [wx]); eq(await pct(), 100, 'sau') })
  const Z2 = (await one('admin', `insert into zones(project_id,code,name) values($1,'Z020','Khu dự án 2') returning id`, [P2])).id
  const W2 = (await one('admin', `insert into work_items(zone_id,code,name) values($1,'S','Sàn') returning id`, [Z2])).id
  const wh2 = (await one('admin', 'select warehouse_id w from projects where id=$1', [P2])).w
  await throws('Xuất thi công vào hạng mục của dự án khác', async () => vs('admin', 'stock', null, { project_id: P, type: 'XK', date: '2026-12-10', warehouse_id: await WH(), crew_id: CREW }, [{ item_id: VT, qty: 1, zone_id: Z2, work_item_id: W2 }], true), /không thuộc dự án/)
  await throws('Phiếu dự án 1 trỏ kho dự án 2', () => vs('admin', 'stock', null, { project_id: P, type: 'NK', date: '2026-12-10', warehouse_id: wh2 }, [{ item_id: VT, qty: 1 }], true), /Kho không thuộc/)
  await throws('PO dùng hạng mục của dự án khác', () => as('admin', `insert into po_lines(po_id,zone_id,work_item_id,item_id,qty) values($1,$2,$3,$4,1)`, [po, Z2, W2, VT]), /không thuộc dự án/)
  await throws('Phiếu chi gắn hạng mục của dự án khác', () => vs('admin', 'cash', null, { project_id: P, type: 'PC', date: '2026-12-10', person: 'a', reason: 'b', amount: 1, expense_category_id: CAT, zone_id: Z2, work_item_id: W2 }, null, true), /không thuộc dự án/)
  const upd = async () => (await db.query('select to_jsonb(updated_at) u from stock_vouchers where id=$1', [nk.id])).rows[0].u
  await ok('Hai người cùng sửa: người ghi sau bị báo, nội dung người trước giữ nguyên', async () => {
    const u0 = await upd()
    await vs('admin', 'stock', nk.id, { description: 'người 1', updated_at: u0 }, [{ item_id: VT, qty: 20, po_line_id: pl }], true)
    await throws('  người 2 ghi đè', () => vs('admin', 'stock', nk.id, { description: 'người 2', updated_at: u0 }, [{ item_id: VT, qty: 1, po_line_id: pl }], true), /người khác sửa/)
    const x = await one('admin', 'select description, status from stock_vouchers where id=$1', [nk.id]); eq(x.description, 'người 1', 'nội dung'); eq(x.status, 'posted', 'trạng thái')
    await vs('admin', 'stock', nk.id, { description: 'người 2', updated_at: await upd() }, [{ item_id: VT, qty: 20, po_line_id: pl }], true)
  })
  await db.query(`insert into period_locks(project_id,month,locked) values ($1,'2026-12-01',true) on conflict (project_id,month) do update set locked=true`, [P])
  await throws('Tháng khóa sổ: không thêm tiến độ', () => as('admin', `insert into progress_updates(project_id,zone_id,work_item_id,date,qty_done,pct) values($1,$2,$3,'2026-12-11',1,0)`, [P, Z, wx]), /đã khóa sổ/)
  await throws('Tháng khóa sổ: không sửa tiến độ', () => as('admin', 'update progress_updates set qty_done=1 where work_item_id=$1', [wx]), /đã khóa sổ/)
  await throws('Tháng khóa sổ: không xóa tiến độ', () => as('admin', 'delete from progress_updates where work_item_id=$1', [wx]), /đã khóa sổ/)
  await ok('Tháng khóa sổ: vẫn đính thêm ảnh, vẫn tính lại % khi đổi KL thiết kế, vẫn tăng KL PO', async () => {
    await as('admin', `select add_images('progress_updates', (select id from progress_updates where work_item_id=$1), array['a.jpg'])`, [wx])
    await as('admin', 'update work_items set design_qty=1000 where id=$1', [wx]); eq(await pct(), 50, '%')
    await as('admin', 'update po_lines set qty=30 where id=$1', [pl]); eq(await pst(), 'supplying', 'PO')
  })
  await db.query(`update period_locks set locked=false where project_id=$1`, [P])
  await db.query('delete from work_items where id=$1', [W2]); await db.query('delete from zones where id=$1', [Z2])
}
console.log('Ghi PO trọn gói (v3.6, migration 021)')
{
  await db.exec(readFileSync(new URL('../migrations/021_po_save.sql', import.meta.url), 'utf8'))
  const id = '00000000-0000-0000-0000-0000000021a0', H = { project_id: P, date: '2026-12-20', po_type: 'GOC', basis: 'Thử 021', attachments: [] }
  const L = (qty, x = {}) => ({ zone_id: Z, work_item_id: W, item_id: VT, qty, need_date: null, note: null, ...x })
  const sv = (who, pid, h, l) => one(who, 'select po_save($1,$2,$3) r', [pid, JSON.stringify(h), l === null ? null : JSON.stringify(l.map((x, i) => ({ ...x, sort: i })))])
  const lines = async (pid) => as('admin', 'select id, qty::float8 qty, sort from po_lines where po_id=$1 order by sort', [pid])
  const nPo = async () => Number((await one('admin', `select count(*) n from pos where basis like 'Thử 021%'`)).n)
  const ver = async () => one('qs', 'select updated_at::text u, status from pos where id=$1', [id])
  await throws('Dòng 2 lỗi (KL trống): không ghi gì cả', async () => { try { await sv('qs', id, H, [L(10), L(null), L(12)]) } finally { eq(await nPo(), 0, 'PO') } }, /null value|qty/)
  await ok('PO mới 3 dòng, có số PO; ghi lại lần nữa (mất mạng lúc trả lời) vẫn 1 PO 3 dòng', async () => {
    const r = (await sv('qs', id, H, [L(10), L(11), L(12.5)])).r; if (!/^PO-/.test(r.no)) throw new Error('số PO ' + r.no)
    await sv('qs', id, H, [L(10), L(11), L(12.5)]); eq(await nPo(), 1, 'PO'); eq((await lines(id)).map((x) => x.qty).join(), '10,11,12.5', 'dòng')
  })
  await throws('Người khác không ghi đè PO bằng cách gửi trùng mã', () => sv('admin', id, H, [L(1)]), /người khác sửa/)
  await ok('Sửa: đổi KL dòng 1, bỏ dòng 2, thêm dòng mới; giữ nguyên mã dòng cũ', async () => {
    const a = await lines(id), u = (await ver()).u
    await sv('qs', id, { ...H, basis: 'Thử 021 sửa', updated_at: u }, [L(20, { id: a[0].id }), L(12.5, { id: a[2].id }), L(7)])
    const b = await lines(id); eq(b.map((x) => x.qty).join(), '20,12.5,7', 'KL'); eq(b[0].id, a[0].id, 'dòng 1'); eq(b[1].id, a[2].id, 'dòng 3'); eq((await one('qs', 'select basis from pos where id=$1', [id])).basis, 'Thử 021 sửa', 'căn cứ')
    await throws('  Mở từ trước khi sửa thì không ghi đè', () => sv('qs', id, { ...H, updated_at: u }, []), /người khác sửa/)
  })
  await throws('CBKT (không có Sửa ở PO) không tạo được', () => sv('cbkt', '00000000-0000-0000-0000-0000000021a1', H, [L(1)]), /row-level security/)
  await throws('CBKT không sửa được PO của QS', () => sv('cbkt', id, H, [L(1)]), /row-level security|duplicate key/)
  await throws('Thiếu danh sách dòng: báo lỗi, không xóa sạch dòng', async () => { try { await sv('qs', id, H, null) } finally { eq((await lines(id)).length, 3, 'dòng') } }, /chưa có thông tin/)
  await ok('PO đã gửi, nhập đủ dòng 1: không bỏ được dòng đã có phiếu; bỏ các dòng còn lại → Đã cấp đủ', async () => {
    await one('qs', `select po_action($1,'send')`, [id]); const a = await lines(id)
    await vs('admin', 'stock', null, { project_id: P, type: 'NK', date: '2026-12-20', warehouse_id: await WH(), po_id: id }, [{ item_id: VT, qty: 20, po_line_id: a[0].id }], true)
    await throws('  Bỏ dòng đã nhập', async () => sv('qs', id, { ...H, updated_at: (await ver()).u }, [L(12.5, { id: a[1].id })]), /foreign key|đã có phiếu/)
    eq((await lines(id)).length, 3, 'còn đủ dòng'); await sv('qs', id, { ...H, updated_at: (await ver()).u }, [L(20, { id: a[0].id })]); eq((await ver()).status, 'done', 'còn 1 dòng đã đủ')
  })
}
const purge = (u, p, mode, code) => one(u, 'select project_purge($1,$2,$3) c', [p, mode, code])
const n = async (sql, p) => Number((await db.query(sql, p)).rows[0].n)
const CODE = (await db.query('select code from projects where id=$1', [P])).rows[0].code
await throws('Không phải Quản trị: không xóa được dữ liệu dự án', () => purge('cbkt', P, 'data', CODE), /Chỉ Quản trị/)
await throws('Gõ sai mã dự án: không xóa', () => purge('admin', P, 'data', CODE + 'x'), /không đúng/)
await throws('Mức xóa lạ: không xóa', () => purge('admin', P, 'het', CODE), /không hợp lệ/)
// Dữ liệu dự án 2 phải còn nguyên; một thẻ sinh ở dự án 1 đã sang dự án 2, một phiếu dự án 2 nhắc thẻ đang ở dự án 1
const moved = await save('admin', null, { kind: 'CCDC', name: 'Máy cắt chuyển đi', unit_id: UNIT, qty: 1, original_value: 1e6, project_id: P })
await giao('cbkt', moved, null, 'Tổ anh Nam', '2026-12-12 08:00+07')
await db.exec(`select set_config('app.rpc','on',false)`); await db.query('update assets set project_id=$1 where id=$2', [P2, moved])
const inP = await save('admin', null, { kind: 'CCDC', name: 'Máy mài về dự án 1', unit_id: UNIT, qty: 1, original_value: 1e6, project_id: P })
const av2 = (await db.query(`insert into asset_vouchers(project_id,type,no,date,status) values ($1,'GIAO','GS-DA02-X','2026-12-01','posted') returning id`, [P2])).rows[0].id
await db.query('insert into asset_voucher_lines(voucher_id,asset_id) values ($1,$2)', [av2, inP]); await db.exec(`select set_config('app.rpc','',false)`)
await as('admin', `insert into period_locks(project_id,month,locked) values ($1,'2026-12-01',true) on conflict (project_id,month) do update set locked=true`, [P]).catch(() => db.query(`insert into period_locks(project_id,month,locked) values ($1,'2026-12-01',true) on conflict (project_id,month) do update set locked=true`, [P]))
const keep = async () => JSON.stringify((await db.query(`select (select count(*) from stock_vouchers where project_id<>$1) a,(select count(*) from stock_lines l join stock_vouchers v on v.id=l.voucher_id where v.project_id<>$1) b,
  (select count(*) from cash_vouchers where project_id<>$1) c,(select count(*) from pos where project_id<>$1) d,(select count(*) from zones where project_id<>$1) e,(select count(*) from audit_log where project_id is distinct from $1) f,(select count(*) from items) g,(select count(*) from crews) h`, [P])).rows[0])
await ok('Mức 1, tháng 12 đang khóa sổ: xóa hết phiếu, PO, quỹ, thẻ, tiến độ, Nhật ký; giữ dự án, vị trí, hạng mục, người làm việc', async () => {
  const before = await keep(), z = await n('select count(*) n from zones where project_id=$1', [P]), w = await n('select count(*) n from work_items w join zones z on z.id=w.zone_id where z.project_id=$1', [P]), up = await n('select count(*) n from user_projects where project_id=$1', [P])
  const c = (await purge('admin', P, 'data', CODE)).c
  if (!(c.stock_vouchers > 0 && c.pos > 0 && c.cash_vouchers > 0)) throw new Error('dữ liệu thử rỗng')
  for (const t of ['stock_vouchers', 'pos', 'cash_vouchers', 'asset_vouchers', 'assets', 'progress_updates', 'period_locks']) eq(await n(`select count(*) n from ${t} where project_id=$1`, [P]), 0, t)
  eq(await n('select count(*) n from zones where project_id=$1', [P]), z, 'vị trí'); eq(await n('select count(*) n from work_items w join zones z on z.id=w.zone_id where z.project_id=$1', [P]), w, 'hạng mục'); eq(await n('select count(*) n from user_projects where project_id=$1', [P]), up, 'người làm việc')
  const l = (await db.query('select action, user_id, old_data from audit_log where project_id=$1', [P])).rows
  eq(l.length, 1, 'Nhật ký còn 1 dòng'); eq(l[0].action, 'purge', 'thao tác'); eq(l[0].user_id, U.admin, 'người xóa'); eq(l[0].old_data.so_luong.stock_vouchers, c.stock_vouchers, 'số phiếu')
  eq(await keep(), before, 'dữ liệu dự án khác, danh mục chung')
})
await ok('Thẻ đã sang dự án khác được giữ; phiếu dự án khác vẫn đọc được mã thẻ đã xóa', async () => {
  eq(await n('select count(*) n from assets where id=$1 and project_id=$2', [moved, P2]), 1, 'thẻ')
  const l = (await db.query('select asset_id, new_code, note from asset_voucher_lines where voucher_id=$1', [av2])).rows[0]
  eq(l.asset_id, null, 'liên kết'); if (!/^CC-/.test(l.new_code) || !/Máy mài/.test(l.note)) throw new Error(JSON.stringify(l))
})
await ok('Sau mức 1 nhập lại được ngay, số phiếu đánh lại từ 001', async () => {
  const r = await vs('admin', 'stock', null, { project_id: P, type: 'NK', date: '2026-12-10', warehouse_id: await WH() }, [{ item_id: VT, qty: 3 }], true)
  eq((await one('admin', 'select no from stock_vouchers where id=$1', [r.id])).no, '12.26-NK-001', 'số phiếu')
})
await ok('Mức 2: xóa cả dự án, vị trí, kho dự án; dự án khác nguyên vẹn', async () => {
  const before = await keep(), wh = await WH()
  await purge('admin', P, 'all', CODE)
  eq(await n('select count(*) n from projects where id=$1', [P]), 0, 'dự án'); eq(await n('select count(*) n from zones where project_id=$1', [P]), 0, 'vị trí'); eq(await n('select count(*) n from warehouses where id=$1', [wh]), 0, 'kho')
  eq(await n('select count(*) n from audit_log where project_id=$1', [P]), 1, 'Nhật ký còn 1 dòng'); eq(await keep(), before, 'dự án khác')
})
await ok('Sau khi xóa, Nhật ký ghi lại bình thường', async () => {
  const a = await n('select count(*) n from audit_log'); await as('admin', `insert into crews(code,name) values('TD-X','Tổ X')`); eq(await n('select count(*) n from audit_log'), a + 1, 'dòng mới')
})
await ok('Xóa dự án trống có 2 tháp trùng mã tầng; người có tích Xóa nhưng không phải Quản trị thì không xóa được', async () => {
  const p = (await one('admin', `insert into projects(code,name) values('DA-2T','Hai tháp') returning id`)).id
  for (const c of ['T1', 'T2']) { const t = (await one('admin', `insert into zones(project_id,code,name) values($1,$2,$2) returning id`, [p, c])).id; await as('admin', `insert into zones(project_id,parent_id,code,name) values($1,$2,'T05','Tầng 5')`, [p, t]) }
  await as('admin', 'insert into user_projects values ($1,$2)', [U.qs, p])
  await throws('  QS xóa dự án', () => as('qs', 'select project_delete($1)', [p]), /Chỉ Quản trị/)
  await as('admin', 'select project_delete($1)', [p]); eq(await n('select count(*) n from projects where id=$1', [p]), 0, 'dự án')
})
await throws('Người thường không xóa được tài khoản', () => as('qs', 'select user_delete($1)', [U.cbkt]), /Chỉ Quản trị/)
await throws('Quản trị không tự xóa mình', () => as('admin', 'select user_delete($1)', [U.admin]), /tự xóa/)
await ok('Xóa tài khoản: mất đăng nhập và quyền, còn tên trên phiếu cũ, có Nhật ký, tạo lại cùng email được', async () => {
  const p = (await db.query('select email from profiles where id=$1', [U.cbkt])).rows[0]
  await as('admin', 'select user_delete($1)', [U.cbkt])
  eq(await n('select count(*) n from auth.users where id=$1', [U.cbkt]), 0, 'đăng nhập'); eq(await n('select count(*) n from user_perms where user_id=$1', [U.cbkt]), 0, 'quyền')
  const u = (await db.query('select * from profiles where id=$1', [U.cbkt])).rows[0]; eq(u.active, false, 'khóa'); if (!u.deleted_at || !u.full_name) throw new Error('mất tên')
  eq(await n(`select count(*) n from audit_log where action='delete_user' and record_id=$1`, [U.cbkt]), 1, 'nhật ký')
  const nid = '00000000-0000-0000-0000-0000000000aa'; await db.query('insert into auth.users(id,email) values ($1,$2)', [nid, p.email]); eq(await n('select count(*) n from profiles where id=$1 and active', [nid]), 1, 'tạo lại')
})
await throws('Tài khoản đã xóa không xóa lần nữa', () => as('admin', 'select user_delete($1)', [U.cbkt]), /Không tìm thấy/)
await throws('Tài khoản đã xóa (phiên còn mở) không đọc được dữ liệu dự án', () => as('cbkt', 'select project_counts($1)', [P2]), /không làm việc/)
console.log(`\n${pass} đạt, ${fail} lỗi`)
process.exit(fail ? 1 : 0)
