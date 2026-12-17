import { createClient } from '@supabase/supabase-js'

const url = (import.meta.env.VITE_SUPABASE_URL as string | undefined) ?? ''
const key = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) ?? ''

/** false เมื่อยังไม่ได้ตั้งค่า .env / Environment Variables */
export const configured = /^https?:\/\//.test(url) && key.length > 20 && !url.includes('xxxxxxxx')

export const supabase = createClient(configured ? url : 'http://localhost:1', configured ? key : 'missing-key', {
  auth: { persistSession: true, autoRefreshToken: true, storageKey: 'partygame-auth' },
})

/** ผู้เล่นใช้ Anonymous sign-in: ไม่ต้องสมัคร แต่ได้ตัวตนถาวรในเครื่อง (หลุดแล้วกลับมาได้ตัวเดิม) */
export async function ensurePlayerSession() {
  const { data } = await supabase.auth.getSession()
  if (data.session) return data.session
  const { data: d2, error } = await supabase.auth.signInAnonymously()
  if (error) throw error
  return d2.session
}
