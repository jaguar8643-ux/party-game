import { supabase } from './supabase'

export const BUCKET = 'media'

export function mediaUrl(path?: string | null): string | null {
  if (!path) return null
  return supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl
}

/** ย่อรูปให้ไม่เกิน 1200px เพื่อให้มือถือ 29 เครื่องโหลดเร็ว (PNG คงความโปร่งใส) */
async function shrinkImage(file: File): Promise<Blob> {
  if (!file.type.startsWith('image/') || file.type === 'image/gif') return file
  try {
    const bmp = await createImageBitmap(file)
    const max = 1200
    const scale = Math.min(1, max / Math.max(bmp.width, bmp.height))
    if (scale === 1 && file.size < 1_500_000) return file
    const c = document.createElement('canvas')
    c.width = Math.round(bmp.width * scale)
    c.height = Math.round(bmp.height * scale)
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height)
    const type = file.type === 'image/png' ? 'image/png' : 'image/jpeg'
    const blob = await new Promise<Blob | null>((res) => c.toBlob(res, type, 0.88))
    return blob ?? file
  } catch {
    return file
  }
}

const EXT: Record<string, string> = {
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif',
  'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/wave': 'wav',
  'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/aac': 'aac',
}

/** อัปโหลดด้วยชื่อไฟล์สุ่ม (เดาลิงก์ไม่ได้ จึงไม่มีใครแอบดูรูปเฉลยล่วงหน้า) */
export async function uploadMedia(file: File, folder: 'people' | 'sounds' | 'stickers' | 'shadows'): Promise<string> {
  const blob = folder === 'sounds' ? file : await shrinkImage(file)
  const type = blob.type || file.type
  const ext = EXT[type] || file.name.split('.').pop()?.toLowerCase() || 'bin'
  if (blob.size > 10 * 1024 * 1024) throw new Error('ไฟล์ใหญ่เกิน 10MB')
  const rnd = typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')
  const path = `${folder}/${rnd}.${ext}`
  const { error } = await supabase.storage.from(BUCKET).upload(path, blob, {
    contentType: type, upsert: false, cacheControl: '31536000',
  })
  if (error) throw new Error(error.message)
  return path
}

/** ลบไฟล์ออกจากที่เก็บจริง (ใช้ตอนเปลี่ยน/ลบรูปหรือเสียง) — ถ้าลบไม่ได้ก็ไม่เป็นไร ไม่กระทบเกม */
export async function removeMedia(paths: (string | null | undefined)[]) {
  const list = paths.filter((p): p is string => !!p)
  if (!list.length) return
  try { await supabase.storage.from(BUCKET).remove(list) } catch { /* ignore */ }
}
