/** ตัวช่วยอ่านสถานะการเฉลยจาก get_state */
export type Tier = {
  place: number; size: number; status: 'hidden' | 'tease' | 'countdown' | 'shown'
  tease_at?: string; show_at?: string; votes?: number
  people?: { id: string; name: string; photo_path?: string; voice_path?: string; extra_photos?: string[] }[]
}

/** ขั้นที่กำลังเฉลยอยู่ (อันล่าสุดที่ไม่ใช่ hidden) */
export function currentTier(rv: any): { tier: Tier; index: number } | null {
  if (!rv || rv.kind !== 'most') return null
  let idx = -1
  rv.tiers.forEach((t: Tier, i: number) => { if (t.status !== 'hidden') idx = i })
  return idx >= 0 ? { tier: rv.tiers[idx], index: idx } : null
}

export function revealFinished(rv: any): boolean {
  if (!rv) return false
  if (rv.kind === 'most') return !!rv.podium
  return rv.status === 'shown'
}

/** ข้อความปุ่ม "ขั้นถัดไป" สำหรับ Host */
export function nextRevealLabel(rv: any): string | null {
  if (!rv) return null
  if (rv.kind === 'shadow') return rv.step >= 1 ? null : 'เฉลยเงา!'
  if (rv.total_steps === 0 || rv.no_votes) return null   // ไม่มีใครโหวต → ไปข้อถัดไปได้เลย
  if (rv.step >= rv.total_steps) return null
  if (rv.step === rv.total_steps - 1) return 'สรุปอันดับ'
  const i = Math.floor(rv.step / 2)
  const place = rv.tiers[i].place
  if (rv.step % 2 === 0) return `ลุ้นอันดับ ${place}`
  return place === 1 ? 'นับถอยหลัง เปิดอันดับ 1!' : `เปิดเผยอันดับ ${place}`
}

export function secsLeft(iso: string | undefined | null, now: number) {
  if (!iso) return 0
  return Math.max(0, (Date.parse(iso) - now) / 1000)
}
