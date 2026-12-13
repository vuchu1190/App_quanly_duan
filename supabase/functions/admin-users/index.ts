// Edge Function: Quản trị tạo tài khoản / đặt lại mật khẩu.
// Chạy trên máy chủ Supabase, giữ khóa service_role (không bao giờ đưa khóa này vào web).
// Web gọi: sb.functions.invoke('admin-users', { body: { action, ... } })
//   action 'create'         : { full_name, email, password, must_change, roles: [{ project_id, role }] }
//   action 'reset_password' : { user_id, password, must_change }
import { createClient } from 'jsr:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const ROLES = ['QS', 'CBKT', 'CHT', 'THU_QUY', 'KE_TOAN']
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const MIN_PASSWORD = 8

// Khóa bí mật: dự án dùng khóa kiểu cũ (service_role) hoặc kiểu mới (sb_secret_...)
function serviceKey(): string {
  const legacy = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (legacy) return legacy
  try {
    const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}')
    const k = keys.default ?? Object.values(keys)[0]
    if (k) return String(k)
  } catch { /* bỏ qua */ }
  throw new Error('Edge Function chưa có khóa bí mật của Supabase')
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Chỉ nhận POST' }, 405)
  try {
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, serviceKey(), {
      auth: { persistSession: false, autoRefreshToken: false },
    })

    // 1. Xác minh người gọi là Quản trị đang hoạt động
    const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '')
    const { data: who, error: whoErr } = await admin.auth.getUser(token)
    if (whoErr || !who?.user) return json({ error: 'Phiên đăng nhập đã hết, hãy đăng nhập lại' }, 401)
    const actor = who.user.id
    const { data: me } = await admin.from('profiles').select('is_admin, active').eq('id', actor).maybeSingle()
    if (!me?.is_admin || !me.active) return json({ error: 'Chỉ Quản trị được thao tác tài khoản' }, 403)

    const b = await req.json().catch(() => ({}))
    const password = String(b.password ?? '')
    if (password.length < MIN_PASSWORD) return json({ error: `Mật khẩu tạm phải có ít nhất ${MIN_PASSWORD} ký tự` }, 400)
    const mustChange = b.must_change !== false

    // 2a. Tạo tài khoản
    if (b.action === 'create') {
      const fullName = String(b.full_name ?? '').trim()
      const email = String(b.email ?? '').trim().toLowerCase()
      const roles: { project_id: string; role: string }[] = Array.isArray(b.roles) ? b.roles : []
      if (!fullName) return json({ error: 'Thiếu họ tên' }, 400)
      if (!EMAIL.test(email)) return json({ error: 'Email không hợp lệ' }, 400)
      if (roles.some((r) => !r?.project_id || !ROLES.includes(r.role))) return json({ error: 'Vai trò không hợp lệ' }, 400)

      const { data: created, error } = await admin.auth.admin.createUser({
        email, password, email_confirm: true, user_metadata: { full_name: fullName },
      })
      if (error) {
        const msg = /already|registered|exists/i.test(error.message) ? 'Email này đã có tài khoản' : error.message
        return json({ error: msg }, 400)
      }
      const uid = created.user.id
      // Hồ sơ đã được trigger handle_new_user tạo; bổ sung cờ đổi mật khẩu và vai trò
      const { error: e1 } = await admin.from('profiles').update({ full_name: fullName, must_change_password: mustChange }).eq('id', uid)
      const { error: e2 } = roles.length
        ? await admin.from('project_roles').insert(roles.map((r) => ({ user_id: uid, project_id: r.project_id, role: r.role })))
        : { error: null }
      if (e1 || e2) {
        // Hoàn tác: xóa tài khoản vừa tạo dở để Quản trị tạo lại sạch sẽ
        await admin.auth.admin.deleteUser(uid)
        return json({ error: 'Không lưu được hồ sơ / vai trò: ' + (e1 || e2)!.message }, 400)
      }
      await admin.from('audit_log').insert({
        user_id: actor, table_name: 'auth_users', record_id: uid, action: 'create_user',
        new_data: { email, full_name: fullName, must_change_password: mustChange, roles },
      })
      return json({ id: uid, email })
    }

    // 2b. Đặt lại mật khẩu
    if (b.action === 'reset_password') {
      const uid = String(b.user_id ?? '')
      if (!uid) return json({ error: 'Thiếu người dùng' }, 400)
      const { error } = await admin.auth.admin.updateUserById(uid, { password })
      if (error) return json({ error: error.message }, 400)
      await admin.from('profiles').update({ must_change_password: mustChange }).eq('id', uid)
      await admin.from('audit_log').insert({
        user_id: actor, table_name: 'auth_users', record_id: uid, action: 'reset_password',
        new_data: { must_change_password: mustChange },
      })
      return json({ id: uid })
    }

    return json({ error: 'Thao tác không hợp lệ' }, 400)
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500)
  }
})
