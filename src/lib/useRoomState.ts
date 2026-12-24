import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from './supabase'
import { errMsg, isRoomNotFound, rpc } from './api'

/**
 * ซิงก์สถานะห้องแบบ Real-time
 *  1) Supabase Realtime: ฟังตาราง room_signals → มีอะไรเปลี่ยนก็ดึงสถานะใหม่ทันที
 *  2) ดึงซ้ำเป็นระยะ (สำรอง) → ถ้า Realtime หลุดหรือเน็ตสะดุด ทุกเครื่องก็ยังตามทันเอง
 *  3) นัดดึงใหม่ตรงเวลาเฉลย/หมดเวลา → ทุกเครื่องเปลี่ยนพร้อมกัน
 * สถานะทั้งหมดมาจากฟังก์ชัน get_state ที่ฝั่งเซิร์ฟเวอร์คัดข้อมูลลับออกให้แล้ว
 */
export function useRoomState(code: string | undefined, opts: { host?: boolean; enabled?: boolean } = {}) {
  const { host = false, enabled = true } = opts
  const [state, setState] = useState<any>(null)
  const [notFound, setNotFound] = useState(false)
  const [online, setOnline] = useState(true)
  const [lastError, setLastError] = useState<string | null>(null)
  const offset = useRef(0)
  const fails = useRef(0)
  const inflight = useRef(false)
  const again = useRef(false)
  const realtimeOk = useRef(false)

  const refresh = useCallback(async () => {
    if (!code || !enabled) return
    if (inflight.current) { again.current = true; return }
    inflight.current = true
    try {
      const t0 = Date.now()
      const s = await rpc('get_state', { p_code: code })
      const t1 = Date.now()
      offset.current = Date.parse(s.server_now) - (t0 + t1) / 2
      fails.current = 0
      setOnline(true)
      setNotFound(false)
      setLastError(null)
      setState(s)
    } catch (e) {
      if (isRoomNotFound(e)) setNotFound(true)
      fails.current++
      setLastError(errMsg(e))
      if (fails.current >= 2) setOnline(false)
    } finally {
      inflight.current = false
      if (again.current) { again.current = false; void refresh() }
    }
  }, [code, enabled])

  // ดึงซ้ำเป็นระยะ + เมื่อกลับมาที่แท็บ/เน็ตกลับมา
  useEffect(() => {
    if (!code || !enabled) return
    let alive = true
    let timer: ReturnType<typeof setTimeout>
    const loop = () => {
      const ms = host ? (realtimeOk.current ? 2000 : 1500) : (realtimeOk.current ? 5000 : 2500)
      timer = setTimeout(async () => { if (!alive) return; await refresh(); if (alive) loop() }, ms)
    }
    void refresh()
    loop()
    const wake = () => { if (document.visibilityState === 'visible') void refresh() }
    document.addEventListener('visibilitychange', wake)
    window.addEventListener('online', wake)
    window.addEventListener('focus', wake)
    return () => {
      alive = false
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', wake)
      window.removeEventListener('online', wake)
      window.removeEventListener('focus', wake)
    }
  }, [code, enabled, host, refresh])

  // Realtime
  const roomId: string | undefined = state?.room?.id
  useEffect(() => {
    if (!roomId) return
    const ch = supabase
      .channel(`room-${roomId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'room_signals', filter: `room_id=eq.${roomId}` }, () => {
        // ผู้เล่นหน่วงสุ่มเล็กน้อย กันทุกเครื่องยิงพร้อมกันเป๊ะ
        setTimeout(() => void refresh(), host ? 0 : Math.random() * 350)
      })
      .subscribe((status) => { realtimeOk.current = status === 'SUBSCRIBED' })
    return () => { realtimeOk.current = false; void supabase.removeChannel(ch) }
  }, [roomId, host, refresh])

  // นัดดึงใหม่ตรงเวลาสำคัญ (นับถอยหลังจบ / หมดเวลาโหวต)
  useEffect(() => {
    if (!state) return
    const times: number[] = []
    const r = state.round
    if (r && state.room.phase === 'voting') times.push(Date.parse(r.deadline))
    const rv = r?.reveal
    if (rv?.kind === 'most') rv.tiers.forEach((t: any) => { if (t.status === 'countdown' && t.show_at) times.push(Date.parse(t.show_at)) })
    if (rv?.kind === 'shadow' && rv.status === 'countdown' && rv.show_at) times.push(Date.parse(rv.show_at))
    if (state.draw?.last && !state.draw.last.revealed) times.push(Date.parse(state.draw.last.show_at))   // สุ่มรางวัล: วงล้อหยุด
    const now = Date.now() + offset.current
    const ids = times.filter((t) => t > now - 500).map((t) => setTimeout(() => void refresh(), Math.max(0, t - now) + 150))
    return () => ids.forEach(clearTimeout)
  }, [state, refresh])

  const now = useCallback(() => Date.now() + offset.current, [])
  return { state, notFound, online, lastError, refresh, now }
}

/** re-render ทุก ms มิลลิวินาที (ใช้กับนาฬิกานับถอยหลัง) */
export function useTicker(ms = 200) {
  const [, set] = useState(0)
  useEffect(() => {
    const id = setInterval(() => set((x) => x + 1), ms)
    return () => clearInterval(id)
  }, [ms])
}
