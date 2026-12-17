import { supabase } from './supabase'

const MESSAGES: Record<string, string> = {
  room_not_found: 'ไม่พบห้องนี้ ตรวจรหัสห้องอีกครั้ง',
  room_full: 'ห้องเต็มแล้ว',
  person_taken: 'ชื่อนี้มีคนเลือกไปแล้ว',
  name_required: 'ใส่ชื่อก่อนนะ',
  name_in_roster: 'ชื่อนี้อยู่ในรายชื่อแล้ว เลือกจากรายชื่อด้านบนได้เลย',
  name_taken: 'ชื่อนี้มีคนใช้แล้ว',
  person_not_found: 'ไม่พบชื่อนี้',
  not_joined: 'ยังไม่ได้เข้าห้อง',
  voting_closed: 'ปิดโหวตแล้ว',
  time_up: 'หมดเวลาแล้ว',
  invalid_target: 'ตัวเลือกไม่ถูกต้อง',
  no_self_vote: 'โหวตตัวเองไม่ได้นะ',
  already_voted: 'นายโหวตไปแล้ว',
  not_admin: 'ต้องเป็นแอดมินเท่านั้น',
  not_ready: 'ต้องปิดโหวตก่อนถึงจะเฉลยได้',
  shadow_image_missing: 'บุคคลนี้ยังไม่มีรูปเงา อัปโหลดในหลังบ้านก่อน',
  question_not_found: 'ไม่พบคำถามนี้',
  shadow_not_found: 'ไม่พบโจทย์เงานี้',
  not_signed_in: 'ยังไม่ได้เข้าสู่ระบบ',
  invalid_max: 'จำนวนผู้เล่นต้องอยู่ระหว่าง 1–200',
  invalid_phase: 'คำสั่งไม่ถูกต้อง',
}

export function errMsg(e: unknown): string {
  const m = (e as { message?: string })?.message || String(e)
  for (const k in MESSAGES) if (m.includes(k)) return MESSAGES[k]
  if (/Failed to fetch|NetworkError|network|Load failed/i.test(m)) return 'เชื่อมต่ออินเทอร์เน็ตไม่ได้ ลองใหม่อีกครั้ง'
  if (/anonymous/i.test(m) && /disabled|not enabled/i.test(m)) return 'ระบบยังไม่ได้เปิด Anonymous Sign-ins ใน Supabase (ดู README)'
  if (/rate limit|too many/i.test(m)) return 'มีคนเข้าพร้อมกันเยอะเกินลิมิต รอสักครู่แล้วลองใหม่ (แอดมิน: เพิ่ม rate limit ใน Supabase ตาม README)'
  if (/Invalid login credentials/i.test(m)) return 'อีเมลหรือรหัสผ่านไม่ถูกต้อง'
  return m
}

export function isRoomNotFound(e: unknown) {
  return String((e as { message?: string })?.message || e).includes('room_not_found')
}

export async function rpc<T = any>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) throw new Error(error.message)
  return data as T
}
