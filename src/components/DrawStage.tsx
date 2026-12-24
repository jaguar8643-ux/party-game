/**
 * จอใหญ่: สุ่มจับรางวัล (ผูกกับรายชื่อแท็บบุคคล)
 *  - วงล้อหมุนตามเวลาเซิร์ฟเวอร์ (show_at) ทุกจอหยุดพร้อมกัน
 *  - วงล้อหยุด → เปิดรูปทุกรูปของคนนั้นเท่าที่มี + พลุ + เสียง
 *  - คนที่ได้ → เป็นคนกดสุ่มตาต่อไปบนมือถือตัวเอง
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { Gift, Smartphone } from 'lucide-react'
import { celebrate, tilt } from './ui'
import { mediaUrl } from '../lib/media'
import { ensureImage } from '../lib/preload'
import { sound } from '../lib/sound'

export const DRAW_SPIN_MS = 7000
const COLORS = ['#ffd23f', '#ff7ac6', '#4de1ff', '#2bd67b', '#ff9f1c', '#b69cff']

/** สุ่มแบบกำหนด seed (ทุกครั้งที่ render ได้ลำดับเดิม) */
function seeded(seed: string) {
  let h = 2166136261
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296 }
}
function click(pitch = 1) {
  const ctx = sound.ctx, out = sound.master
  if (!ctx || !out) return
  const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime
  o.type = 'square'; o.frequency.value = 900 * pitch
  g.gain.setValueAtTime(0.06, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.04)
  o.connect(g).connect(out); o.start(t); o.stop(t + 0.05)
}

export function DrawStage({ state, t }: { state: any; t: number }) {
  const d = state.draw
  const last = d.last
  const off = t - Date.now()                                   // ต่างจากเวลาเซิร์ฟเวอร์เท่าไร
  const showAt = last ? Date.parse(last.show_at) : 0
  const revealed = !!last && t >= showAt
  const photos: string[] = last?.name ? [last.photo_path, ...(last.extra_photos ?? [])].map((p: string) => mediaUrl(p)).filter(Boolean) as string[] : []

  // โหลดรูปผู้โชคดีไว้ระหว่างวงล้อหมุน → พอหยุดรูปขึ้นทันที
  useEffect(() => { photos.forEach((u) => ensureImage(u)) }, [last?.id, photos.length])

  // เสียง/พลุ ยิงครั้งเดียวต่อการสุ่มหนึ่งครั้ง
  const fired = useRef<Record<string, boolean>>({})
  const [flash, setFlash] = useState(0)
  useEffect(() => {
    if (!last) return
    const k = last.id
    if (!revealed && !fired.current['spin' + k]) { fired.current['spin' + k] = true; sound.stopAll(); sound.play('drum1', { loop: true }) }
    if (revealed && !fired.current['show' + k]) {
      fired.current['show' + k] = true
      sound.stop('drum1')
      if (t - showAt < 4000) { sound.play('reveal1'); setFlash((f) => f + 1); celebrate(1) }   // เปิดจอทีหลังไม่ต้องยิงย้อน
    }
  })
  useEffect(() => () => sound.stop('drum1'), [])

  return (
    <div className="h-full relative overflow-hidden">
      {flash > 0 && <div key={flash} className="flash" />}
      <div className={`sunburst ${last && !revealed ? 'fast' : ''}`} />
      <div className="absolute left-5 top-4 z-20 flex flex-col gap-2">
        <span className="tag text-xl" style={{ background: '#ffd23f', color: '#111' }}><Gift className="inline -mt-1" size={20} /> สุ่มจับรางวัล</span>
        <span className="chip text-base">ได้ไปแล้ว {d.winners.length} · เหลือลุ้น {d.left} คน</span>
      </div>
      {last && revealed
        ? <Winner state={state} photos={photos} />
        : <div className="h-full flex flex-col items-center justify-center gap-[2.5vh] relative z-10">
            <div className="tag text-3xl" style={{ background: '#ffd23f', color: '#111' }}>{last ? 'กำลังสุ่ม…' : 'ใครจะได้ของขวัญ?'}</div>
            <Reel names={d.names} winner={last ? (last.label ?? last.name) : undefined} lastId={last?.id} showAt={showAt} off={off} />
            {!last && <div className="chip text-2xl">{d.left ? 'Host กดสุ่มคนแรก [Space]' : 'ยังไม่มีรายชื่อ เพิ่มในแท็บบุคคลก่อน'}</div>}
            {last && <div className="chip text-xl">{last.by_host ? 'Host เป็นคนกดสุ่ม' : `${last.by_name} เป็นคนกดสุ่ม`}</div>}
          </div>}
    </div>
  )
}

function Winner({ state, photos }: { state: any; photos: string[] }) {
  const d = state.draw, last = d.last
  const color = COLORS[(last.name?.length ?? 0) % COLORS.length]
  return (
    <div className="h-full flex flex-col items-center justify-center gap-2 relative z-10 pt-12 pb-2 px-2 min-h-0">
      {/* ทุกรูปที่มีขึ้นพร้อมกัน เรียงเป็นแถวแบบโพลารอยด์ ไม่ซ้อนกัน · รูปใหญ่ ตัวหนังสือเล็ก */}
      {photos.length > 0 && <div className="flex-1 min-h-0 w-full relative z-10"><PolaroidRow urls={photos} seed={last.id} /></div>}
      <div className="flex items-center gap-3 shrink-0 relative z-10">
        <span className="tag text-lg" style={{ background: '#ffd23f', color: '#111' }}>ยินดีด้วย!</span>
        {last.label && last.label !== last.name && <span className="tag text-lg">{last.label} คือ</span>}
        <div className="card px-6 py-1.5 stamp" style={{ background: color, borderWidth: 4, boxShadow: '6px 6px 0 #111', ['--r' as any]: '-2deg', animationDelay: '.15s' }}>
          <div className="font-black italic text-center leading-tight" style={{ fontSize: photos.length ? 'min(3vw, 5.5vh)' : 'min(11vw, 18vh)', color: '#111' }}>{last.name}</div>
        </div>
      </div>
      <div className="chip text-base pop-in shrink-0 relative z-10" style={{ animationDelay: '.9s' }}>
        {d.left === 0 ? 'สุ่มครบทุกคนแล้ว!'
          : d.turn_online ? <><Smartphone size={18} /> ตาของ {d.turn_name} กดสุ่มต่อบนมือถือเลย!</>
          : <>{d.turn_name} ไม่ได้อยู่ในเกม · Host กด Space สุ่มแทนได้</>}
      </div>
    </div>
  )
}

/** วงล้อสล็อตรายชื่อ: หมุนตามเวลาเซิร์ฟเวอร์ แล้วหยุดที่ผู้ชนะ */
function Reel({ names, winner, lastId, showAt, off }: { names: string[]; winner?: string; lastId?: string; showAt: number; off: number }) {
  const calcRow = () => Math.round(Math.max(56, Math.min(104, (window.innerHeight * 0.48) / 5)))
  const [ROW, setRow] = useState(calcRow)
  useEffect(() => { const f = () => setRow(calcRow()); window.addEventListener('resize', f); return () => window.removeEventListener('resize', f) }, [])

  const N = 70
  const strip = useMemo(() => {
    if (!lastId || !winner) return names.length ? names : ['—']
    const pool = names.length ? names : [winner]
    const rnd = seeded(lastId)
    const out: string[] = []
    while (out.length < N) {
      const a = [...pool]
      for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] }
      out.push(...a)
    }
    return [...out.slice(0, N), winner, ...out.slice(N - 3, N)]
  }, [lastId, winner, names.join('|')])

  const spinning = !!lastId && !!winner
  const [offset, setOffset] = useState(0)
  const raf = useRef(0)
  useEffect(() => {
    if (!spinning) { setOffset(0); return }
    let lastIdx = -1
    const target = N * ROW
    const step = () => {
      const now = Date.now() + off
      const p = Math.min(1, Math.max(0, 1 - (showAt - now) / DRAW_SPIN_MS))
      const e = 1 - Math.pow(1 - p, 4)
      const wobble = p > 0.92 && p < 1 ? Math.sin((p - 0.92) * 80) * (1 - p) * 60 : 0
      const o = e * target + wobble
      setOffset(o)
      const idx = Math.floor((o + ROW / 2) / ROW)
      if (idx !== lastIdx && p < 1) { lastIdx = idx; click(1 + (1 - p) * 0.6) }
      if (p < 1) raf.current = requestAnimationFrame(step)
    }
    raf.current = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf.current)
  }, [spinning, lastId, showAt, off > 0 ? Math.round(off / 500) : Math.round(off / 500), ROW])

  const center = Math.floor((offset + ROW / 2) / ROW)
  return (
    <div className="relative">
      <div className="card overflow-hidden relative" style={{ width: 'min(62vw, 900px)', height: ROW * 5, borderWidth: 6, boxShadow: '12px 12px 0 #111' }}>
        <div className="absolute left-0 right-0" style={{ transform: `translateY(${-offset + ROW * 2}px)`, willChange: 'transform' }}>
          {strip.map((n, i) => (
            <div key={i} className="flex items-center justify-center font-black italic whitespace-nowrap px-6"
              style={{ height: ROW, fontSize: Math.round(ROW * (spinning && i === center ? 0.58 : 0.47) * (n.length <= 2 ? 1.45 : 1)), color: '#111', background: i % 2 ? '#fff' : '#fff7d6',
                opacity: !spinning && i > 4 ? 0 : 1 }}>
              <span className="truncate">{n}</span>
            </div>
          ))}
        </div>
        <div className="absolute left-0 right-0 pointer-events-none" style={{ top: ROW * 2, height: ROW, border: '6px solid #111', background: 'rgba(255,77,77,.14)' }} />
        <div className="absolute inset-x-0 top-0 h-20 pointer-events-none" style={{ background: 'linear-gradient(#fff, transparent)' }} />
        <div className="absolute inset-x-0 bottom-0 h-20 pointer-events-none" style={{ background: 'linear-gradient(transparent, #fff)' }} />
      </div>
      <div className="absolute -left-10 top-1/2 -translate-y-1/2 text-7xl font-black" style={{ color: '#ffd23f', WebkitTextStroke: '4px #111' }}>▶</div>
      <div className="absolute -right-10 top-1/2 -translate-y-1/2 text-7xl font-black" style={{ color: '#ffd23f', WebkitTextStroke: '4px #111' }}>◀</div>
    </div>
  )
}

/** รูปทั้งหมดขึ้นพร้อมกันเป็นแถวโพลารอยด์ (มีกี่รูปก็ขึ้นเท่านั้น) ไม่ซ้อนกัน */
function PolaroidRow({ urls, seed }: { urls: string[]; seed: string }) {
  const n = urls.length
  return (
    <div className="h-full w-full flex items-center justify-center px-[1.5vw]" style={{ gap: n > 4 ? '1.2vw' : '2vw' }}>
      {urls.map((u, i) => (
        <div key={u + i} className="h-full min-w-0 flex items-center justify-center" style={{ flex: '1 1 0', maxWidth: n === 1 ? '60vw' : n === 2 ? '46vw' : undefined }}>
          <img src={u} alt="" draggable={false} className="slap block bg-white"
            style={{ maxWidth: '100%', maxHeight: '97%', width: 'auto', height: 'auto', objectFit: 'contain', boxSizing: 'border-box',
              border: '10px solid #fff', borderBottomWidth: 34, outline: '3px solid #111', boxShadow: '10px 10px 0 #111',
              ['--r' as any]: tilt(seed + i, 3), transform: `rotate(${tilt(seed + i, 3)})`, animationDelay: `${0.15 + i * 0.18}s` }} />
        </div>
      ))}
    </div>
  )
}
