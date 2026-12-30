import { sb, viError } from './supabase'

// Nén ảnh còn khoảng 1.600 px cạnh dài trước khi tải lên (ảnh điện thoại thường 4-8 MB → vài trăm KB)
export async function compressImage(file: File, maxSide = 1600): Promise<Blob> {
  if (!file.type.startsWith('image/')) return file
  const bmp = await createImageBitmap(file)
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bmp.width * scale)
  canvas.height = Math.round(bmp.height * scale)
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height)
  return new Promise((res) => canvas.toBlob((b) => res(b || file), 'image/jpeg', 0.82))
}

export async function uploadFile(folder: string, file: File): Promise<string> {
  const isImg = file.type.startsWith('image/')
  const body = isImg ? await compressImage(file) : file
  const ext = isImg ? 'jpg' : (file.name.split('.').pop() || 'bin')
  const path = `${folder}/${crypto.randomUUID()}.${ext}`
  const { error } = await sb.storage.from('files').upload(path, body, { contentType: isImg ? 'image/jpeg' : file.type })
  if (error) throw new Error('Tải file lỗi: ' + viError(error.message))
  return path
}

const cache = new Map<string, { url: string; exp: number }>()
export async function signedUrls(paths: string[]): Promise<Record<string, string>> {
  const now = Date.now()
  const need = paths.filter((p) => !(cache.get(p)?.exp! > now))
  if (need.length) {
    const { data } = await sb.storage.from('files').createSignedUrls(need, 3600)
    data?.forEach((d: any) => d.signedUrl && cache.set(d.path, { url: d.signedUrl, exp: now + 3500_000 }))
  }
  const out: Record<string, string> = {}
  paths.forEach((p) => { const c = cache.get(p); if (c) out[p] = c.url })
  return out
}
