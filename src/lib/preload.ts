/**
 * โหลดรูปไว้ล่วงหน้า เพื่อให้ตอนเฉลย "รูปโผล่ + เสียงดัง" ในเฟรมเดียวกัน
 * ถ้ารูปยังโหลดไม่เสร็จ ระบบจะรอได้สูงสุด 1.5 วินาที แล้วค่อยเปิด
 */
const loaded = new Set<string>()
const pending = new Map<string, number>()

export function ensureImage(url?: string | null) {
  if (!url || loaded.has(url) || pending.has(url)) return
  pending.set(url, Date.now())
  const img = new Image()
  const done = () => { loaded.add(url); pending.delete(url) }
  img.onload = () => { (img.decode ? img.decode() : Promise.resolve()).catch(() => {}).finally(done) }
  img.onerror = done
  img.src = url
}

export function imagesReady(urls: (string | null | undefined)[], timeoutMs = 1500): boolean {
  let ok = true
  for (const u of urls) {
    if (!u || loaded.has(u)) continue
    if (!pending.has(u)) { ensureImage(u); ok = false; continue }
    if (Date.now() - pending.get(u)! < timeoutMs) ok = false
  }
  return ok
}
