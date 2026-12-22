import { createContext, useContext, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import confetti from 'canvas-confetti'
import { WifiOff } from 'lucide-react'
import { mediaUrl } from '../lib/media'

export type Bg = 'sun' | 'hot' | 'sky' | 'lime' | 'bubble' | 'cream' | 'night'

export function Screen({ children, bg = 'sun', className = '' }: { children: ReactNode; bg?: Bg; className?: string }) {
  return <div className={`relative min-h-full bg-${bg} bg-dots transition-colors duration-500 ${className}`}>{children}</div>
}

/** ป้ายวิ่ง */
export function Marquee({ text, className = '' }: { text: string; className?: string }) {
  const chunk = Array.from({ length: 8 }, () => text).join('   ★   ')
  return <div className={`marquee ${className}`}><div>{chunk}   ★   {chunk}   ★   </div></div>
}

const AVATAR_COLORS = ['#ff4d4d', '#3d7bff', '#2bd67b', '#ff7ac6', '#8a5cff', '#4de1ff', '#ff9f1c']
export function hash(s: string) { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h) }
export const tilt = (seed: string, max = 3) => `${(hash(seed) % (max * 20)) / 10 - max}deg`

export function Avatar({ name, url, size = 96, className = '', style }: { name: string; url?: string | null; size?: number | string; className?: string; style?: CSSProperties }) {
  const [broken, setBroken] = useState(false)
  const fs = typeof size === 'number' ? size * 0.46 : `calc(${size} * 0.46)`
  const base: CSSProperties = { width: size, height: size, border: '4px solid #111', borderRadius: 18, boxShadow: '5px 5px 0 #111', ...style }
  if (url && !broken) return <img src={url} alt={name} onError={() => setBroken(true)} draggable={false} className={`object-cover bg-white ${className}`} style={base} />
  return (
    <div className={`grid place-items-center font-black italic text-white ${className}`}
      style={{ ...base, fontSize: fs, background: AVATAR_COLORS[hash(name) % AVATAR_COLORS.length], WebkitTextStroke: '3px #111', paintOrder: 'stroke fill' }}>
      {name.replace(/^[เแโใไ]/, '').slice(0, 1)}
    </div>
  )
}

export function Toast({ msg, onDone }: { msg: string | null; onDone: () => void }) {
  // เก็บ onDone ไว้ใน ref: หน้าจอ re-render ทุก 150ms ถ้าใส่ใน deps ตัวนับเวลาจะถูกรีเซ็ตตลอดจนข้อความไม่หาย
  const done = useRef(onDone)
  done.current = onDone
  useEffect(() => { if (!msg) return; const t = setTimeout(() => done.current(), 3200); return () => clearTimeout(t) }, [msg])
  if (!msg) return null
  return <div className="fixed left-1/2 bottom-6 -translate-x-1/2 z-[80] card-sm px-5 py-3 text-center max-w-[92vw] font-semibold pop-in" style={{ background: '#111', color: '#fff' }}>{msg}</div>
}

export function ConnBanner({ online }: { online: boolean }) {
  if (online) return null
  return (
    <div className="fixed top-0 inset-x-0 z-[70] text-center text-sm font-bold py-1.5 flex items-center justify-center gap-2"
      style={{ background: 'repeating-linear-gradient(45deg,#ffd23f 0 14px,#111 14px 28px)' }}>
      <span className="bg-white border-2 border-black rounded-lg px-3 flex items-center gap-1"><WifiOff size={15} /> เน็ตสะดุด กำลังต่อใหม่ให้อัตโนมัติ…</span>
    </div>
  )
}

export function Spinner({ label }: { label?: string }) {
  return (
    <div className="flex flex-col items-center gap-4">
      <div className="flex gap-2">
        {['#ff4d4d', '#3d7bff', '#2bd67b'].map((c, i) => (
          <div key={c} className="w-5 h-5 border-[3px] border-black rounded-md bob" style={{ background: c, animationDelay: `${i * 0.15}s`, animationDuration: '.8s' }} />
        ))}
      </div>
      {label && <div className="font-bold">{label}</div>}
    </div>
  )
}

export function TimerRing({ left, total, size = 120 }: { left: number; total: number; size?: number }) {
  const r = size / 2 - 10
  const c = 2 * Math.PI * r
  const frac = total > 0 ? Math.max(0, Math.min(1, left / total)) : 0
  const secs = Math.max(0, Math.ceil(left))
  const danger = secs <= 5
  return (
    <div className={`relative shrink-0 ${danger && secs > 0 ? 'shake' : ''}`} style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r + 4} fill={danger ? '#ff4d4d' : '#fff'} stroke="#111" strokeWidth="4" />
        <circle cx={size / 2} cy={size / 2} r={r - 4} fill="none" stroke="#111" strokeWidth={size * 0.12} strokeDasharray={c} strokeDashoffset={c * (1 - frac)}
          style={{ transition: 'stroke-dashoffset .25s linear', opacity: .18 }} />
      </svg>
      <div className={`absolute inset-0 grid place-items-center font-black italic ${danger ? 'text-white' : ''}`} style={{ fontSize: size * 0.4 }}>{secs}</div>
    </div>
  )
}

export const PLACE_STYLE: Record<number, { label: string; color: string; shout: string; burst: [string, string] }> = {
  1: { label: 'อันดับ 1', color: '#ffd23f', shout: 'shout-sun', burst: ['#ffd23f', '#ff9f1c'] },
  2: { label: 'อันดับ 2', color: '#4de1ff', shout: 'shout-aqua', burst: ['#4de1ff', '#3d7bff'] },
  3: { label: 'อันดับ 3', color: '#ff7ac6', shout: 'shout-bubble', burst: ['#ff7ac6', '#ff4d4d'] },
}

/** ป้ายเลขอันดับ (ใช้แทนเหรียญอิโมจิ) */
export function PlaceBadge({ place, size = 64 }: { place: number; size?: number }) {
  const st = PLACE_STYLE[place] ?? PLACE_STYLE[3]
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" className="shrink-0">
      <polygon points={starPoints(50, 50, 48, 36, 12)} fill={st.color} stroke="#111" strokeWidth="6" strokeLinejoin="round" />
      <text x="50" y="66" textAnchor="middle" fontSize="44" fontWeight="900" fontStyle="italic" fontFamily="Kanit" stroke="#111" strokeWidth="2">{place}</text>
    </svg>
  )
}

export function starPoints(cx: number, cy: number, outer: number, inner: number, n: number) {
  return Array.from({ length: n * 2 }, (_, i) => {
    const r = i % 2 ? inner : outer, a = (Math.PI * i) / n - Math.PI / 2
    return `${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`
  }).join(' ')
}

/** พลุกระดาษสีแบน ๆ ตามระดับความอลังการ */
export function celebrate(level: 1 | 2 | 3) {
  const colors = ['#ff4d4d', '#ffd23f', '#3d7bff', '#2bd67b', '#ff7ac6', '#111111']
  const base = { colors, shapes: ['square'] as confetti.Shape[], scalar: 1.3 }
  if (level === 3) { confetti({ ...base, particleCount: 100, spread: 90, origin: { y: 0.6 } }); return }
  if (level === 2) {
    confetti({ ...base, particleCount: 130, angle: 60, spread: 70, origin: { x: 0, y: 0.8 } })
    confetti({ ...base, particleCount: 130, angle: 120, spread: 70, origin: { x: 1, y: 0.8 } })
    setTimeout(() => confetti({ ...base, particleCount: 120, spread: 140, origin: { y: 0.4 } }), 300)
    return
  }
  const end = Date.now() + 4500
  confetti({ ...base, particleCount: 260, spread: 170, startVelocity: 60, origin: { y: 0.55 }, scalar: 1.6 })
  const frame = () => {
    confetti({ ...base, particleCount: 8, angle: 60, spread: 55, origin: { x: 0, y: 0.85 } })
    confetti({ ...base, particleCount: 8, angle: 120, spread: 55, origin: { x: 1, y: 0.85 } })
    if (Date.now() < end) requestAnimationFrame(frame)
  }
  frame()
}

/* =================================================================
   สติกเกอร์: ใช้รูปมีมที่แอดมินอัปโหลด ถ้ายังไม่มี ใช้สติกเกอร์ตัวหนังสือที่วาดไว้
   ================================================================= */
export type StickerCat = 'win' | 'hype' | 'wait' | 'fail'
export const STICKER_CATS: { key: StickerCat; label: string; hint: string }[] = [
  { key: 'win', label: 'ตอนเฉลย / ชนะ', hint: 'แปะข้างรูปคนที่ติดอันดับ และตอนตอบถูก' },
  { key: 'hype', label: 'ตอนลุ้น', hint: 'ตอนการ์ด ? และนับถอยหลัง' },
  { key: 'wait', label: 'ตอนรอ', hint: 'หน้ารอผู้เล่น และหลังโหวตแล้ว' },
  { key: 'fail', label: 'ตอนพลาด / หมดเวลา', hint: 'หมดเวลา ตอบผิด ไม่มีใครโหวต' },
]

const DEFAULTS: Record<StickerCat, { t: string; c: string; shape: 'burst' | 'bubble' | 'label' }[]> = {
  win: [{ t: 'ปังมาก!', c: '#ffd23f', shape: 'burst' }, { t: 'ตัวจริง!', c: '#2bd67b', shape: 'label' }, { t: 'WOW!!', c: '#ff7ac6', shape: 'burst' }, { t: 'จึ้งงง', c: '#4de1ff', shape: 'bubble' }],
  hype: [{ t: 'ลุ้นนน!', c: '#ff4d4d', shape: 'burst' }, { t: 'ใครอะ?!', c: '#ffd23f', shape: 'bubble' }, { t: 'OMG', c: '#8a5cff', shape: 'burst' }, { t: 'ใจสั่น', c: '#ff7ac6', shape: 'label' }],
  wait: [{ t: 'มาเร็ว!', c: '#4de1ff', shape: 'bubble' }, { t: 'รอแป๊บ', c: '#2bd67b', shape: 'label' }, { t: 'เข้ามาๆ', c: '#ffd23f', shape: 'burst' }],
  fail: [{ t: 'อ้าว!', c: '#ff4d4d', shape: 'burst' }, { t: '555+', c: '#ffd23f', shape: 'bubble' }, { t: 'เฟล!', c: '#8a5cff', shape: 'label' }, { t: 'ไม่ทัน!', c: '#4de1ff', shape: 'burst' }],
}

const StickerCtx = createContext<Record<string, string[]> | null>(null)
export const StickerProvider = StickerCtx.Provider
export function useStickerUrls(): Record<string, string[]> {
  const raw = useContext(StickerCtx) || {}
  const out: Record<string, string[]> = {}
  for (const [k, list] of Object.entries(raw)) out[k] = (list || []).map((p) => mediaUrl(p)!).filter(Boolean)
  return out
}

export function Sticker({ cat, seed, size = 150, className = '', style, anim = 'slap' }: {
  cat: StickerCat; seed: string; size?: number | string; className?: string; style?: CSSProperties; anim?: string
}) {
  const urls = useStickerUrls()[cat] ?? []
  const r = tilt(seed + cat, 12)
  const st: CSSProperties = { ['--r' as any]: r, transform: `rotate(${r})`, ...style }
  if (urls.length) {
    const u = urls[hash(seed) % urls.length]
    return <img src={u} alt="" draggable={false} className={`${anim} ${className}`}
      style={{ width: size, height: 'auto', maxHeight: size, objectFit: 'contain', background: '#fff', border: '6px solid #fff', outline: '3px solid #111', borderRadius: 12, boxShadow: '7px 7px 0 #111', ...st }} />
  }
  const d = DEFAULTS[cat][hash(seed) % DEFAULTS[cat].length]
  return (
    <svg viewBox="0 0 200 140" className={`${anim} ${className}`} style={{ width: size, height: 'auto', overflow: 'visible', ...st }}>
      {d.shape === 'burst' && <polygon points={starPoints(100, 70, 98, 64, 14).split(' ').map((p) => { const [x, y] = p.split(',').map(Number); return `${x},${70 + (y - 70) * 0.7}` }).join(' ')} fill={d.c} stroke="#111" strokeWidth="6" strokeLinejoin="round" />}
      {d.shape === 'bubble' && <path d="M24 14 h152 a18 18 0 0 1 18 18 v58 a18 18 0 0 1 -18 18 h-88 l-34 26 l8 -26 h-38 a18 18 0 0 1 -18 -18 v-58 a18 18 0 0 1 18 -18z" fill={d.c} stroke="#111" strokeWidth="6" strokeLinejoin="round" />}
      {d.shape === 'label' && <g><rect x="12" y="30" width="176" height="80" rx="10" fill={d.c} stroke="#111" strokeWidth="6" /><rect x="70" y="18" width="60" height="22" fill="#fff8" stroke="#1115" strokeWidth="2" transform="rotate(-6 100 29)" /></g>}
      <text x="100" y={d.shape === 'bubble' ? 76 : 84} textAnchor="middle" fontFamily="Kanit" fontWeight="900" fontStyle="italic" fontSize={d.t.length > 6 ? 34 : 42}
        fill="#fff" stroke="#111" strokeWidth="7" paintOrder="stroke" strokeLinejoin="round">{d.t}</text>
    </svg>
  )
}

/* =================================================================
   หลายรูปต่อคน: รูปหลักสลับไปเรื่อย ๆ + รูปเพิ่มเติมแปะกระจายแบบโพลารอยด์
   ================================================================= */
export function PhotoCycle({ name, urls, size, style, className = '', ms = 1500, fit }: {
  name: string; urls: (string | null | undefined)[]; size: number | string; style?: CSSProperties; className?: string; ms?: number
  /** โชว์รูปเต็มไม่ตัดขอบ ตามสัดส่วนจริงของรูป ภายในกรอบกว้าง w สูง h */
  fit?: { w: string; h: string }
}) {
  const list = urls.filter(Boolean) as string[]
  const [i, setI] = useState(0)
  useEffect(() => {
    if (list.length < 2) return
    const id = setInterval(() => setI((x) => (x + 1) % list.length), ms)
    return () => clearInterval(id)
  }, [list.length, ms])
  const url = list[i % Math.max(1, list.length)] ?? null
  if (fit && url) return (
    <div className="flex items-center justify-center min-h-0" style={{ width: fit.w, height: fit.h }}>
      <img key={i} src={url} alt={name} draggable={false}
        className={`block bg-white border-black ${list.length > 1 ? 'pop-in' : ''} ${className}`}
        style={{ maxWidth: '100%', maxHeight: '100%', width: 'auto', height: 'auto', minHeight: 0, objectFit: 'contain', boxSizing: 'border-box', borderStyle: 'solid', ...style }} />
    </div>
  )
  return <Avatar key={i} name={name} url={url} size={size} style={style} className={`${list.length > 1 ? 'pop-in' : ''} ${className}`} />
}

const SLOTS: CSSProperties[] = [
  { left: '3%', top: '6%' }, { right: '3%', top: '5%' }, { left: '4%', bottom: '6%' },
  { right: '4%', bottom: '8%' }, { left: '15%', top: '38%' }, { right: '15%', top: '40%' },
]
/** รูปเพิ่มเติมแปะรอบ ๆ จอ (ใส่ใน container ที่ position: relative) */
export function PhotoScatter({ urls, seed, size = 'min(210px, 23vh)', delay = 0.35 }: { urls: (string | null | undefined)[]; seed: string; size?: string; delay?: number }) {
  const list = (urls.filter(Boolean) as string[]).slice(0, SLOTS.length)
  if (!list.length) return null
  return (
    <div className="absolute inset-0 pointer-events-none z-[5]">
      {list.map((u, i) => (
        <img key={u} src={u} draggable={false} className="absolute slap object-cover bg-white"
          style={{ ...SLOTS[i], width: size, height: size, border: '8px solid #fff', borderBottomWidth: 26, outline: '3px solid #111',
            boxShadow: '8px 8px 0 #111', ['--r' as any]: tilt(seed + i, 10), animationDelay: `${delay + i * 0.22}s` }} />
      ))}
    </div>
  )
}
