/**
 * โหมดสุ่มชื่อ (ลุ้นจับของขวัญ)
 *  - รายชื่อแยกจากเกม ไม่ลิงก์กับแท็บบุคคล ไม่มีผลกับคะแนน
 *  - เก็บรายชื่อ/ผู้โชคดีไว้ในเบราว์เซอร์เครื่องนี้ (ปิดเปิดใหม่ยังอยู่)
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Check, Dices, Gift, LayoutDashboard, ListPlus, Maximize, Monitor, Pencil, RotateCcw, Settings2, Trash2, Undo2, X } from 'lucide-react'
import { AdminGate } from '../components/AdminGate'
import { Marquee, Screen, Toast, celebrate, hash } from '../components/ui'
import { rpc } from '../lib/api'
import { sound } from '../lib/sound'

type Winner = { name: string; at: number }
type Saved = { names: string[]; winners: Winner[]; noRepeat: boolean }

const KEY = 'partygame-draw'
const SPIN_MS = 7000       // เวลาหมุน
const COLORS = ['#ffd23f', '#ff7ac6', '#4de1ff', '#2bd67b', '#ff9f1c', '#b69cff']

function load(): Saved {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null')
    if (s && Array.isArray(s.names)) return { names: s.names, winners: s.winners ?? [], noRepeat: s.noRepeat ?? true }
  } catch { /* เปิดในโหมดที่ใช้ storage ไม่ได้ */ }
  return { names: [], winners: [], noRepeat: true }
}
function save(s: Saved) { try { localStorage.setItem(KEY, JSON.stringify(s)) } catch { /* */ } }

/** สุ่มแบบยุติธรรม (crypto) */
function randInt(n: number) {
  const a = new Uint32Array(1)
  crypto.getRandomValues(a)
  return a[0] % n
}
function shuffle<T>(arr: T[]) {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) { const j = randInt(i + 1); [a[i], a[j]] = [a[j], a[i]] }
  return a
}
/** เสียงแกร๊กสั้นๆ ตอนชื่อเลื่อนผ่าน */
function click(pitch = 1) {
  const ctx = sound.ctx, out = sound.master
  if (!ctx || !out) return
  const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime
  o.type = 'square'; o.frequency.value = 900 * pitch
  g.gain.setValueAtTime(0.06, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.04)
  o.connect(g).connect(out); o.start(t); o.stop(t + 0.05)
}

export default function Draw() {
  return <AdminGate><DrawScreen /></AdminGate>
}

function DrawScreen() {
  const [data, setData] = useState<Saved>(load)
  const update = useCallback((f: (d: Saved) => Saved) => setData((d) => { const n = f(d); save(n); return n }), [])
  const { names, winners, noRepeat } = data
  const won = new Set(winners.map((w) => w.name))
  const pool = noRepeat ? names.filter((n) => !won.has(n)) : names

  const [panel, setPanel] = useState(true)
  const [toast, setToast] = useState<string | null>(null)
  const [strip, setStrip] = useState<string[]>([])
  const [offset, setOffset] = useState(0)
  const [spinning, setSpinning] = useState(false)
  const [result, setResult] = useState<string | null>(null)
  const [flashKey, setFlashKey] = useState(0)
  const raf = useRef(0)
  // ความสูงต่อชื่อในวงล้อ ปรับตามขนาดจอ (โชว์ 5 ชื่อ ใช้ราวครึ่งจอ)
  const calcRow = () => Math.round(Math.max(56, Math.min(112, (window.innerHeight * 0.5) / 5)))
  const [ROW, setRow] = useState(calcRow)
  useEffect(() => { const f = () => setRow(calcRow()); window.addEventListener('resize', f); return () => window.removeEventListener('resize', f) }, [])

  // ใช้เสียงที่อัปโหลดไว้ในหลังบ้าน (ถ้ามี)
  useEffect(() => { rpc('admin_get_settings').then((s) => sound.setCustom(s?.sounds)).catch(() => {}) }, [])
  useEffect(() => () => { cancelAnimationFrame(raf.current); sound.stopAll() }, [])

  // วงล้อตอนว่าง: โชว์รายชื่อเรียงกัน
  const idle = strip.length === 0
  const shown = idle ? (pool.length ? pool : ['ใส่ชื่อก่อน']) : strip

  const spin = useCallback(() => {
    if (spinning) return
    sound.unlock()
    if (pool.length === 0) { setToast(names.length ? 'ทุกคนได้รางวัลแล้ว (กด "ล้างผู้โชคดี" หรือปิด "ไม่สุ่มซ้ำ")' : 'เพิ่มรายชื่อก่อนนะ'); return }
    const winner = pool[randInt(pool.length)]
    // แถบชื่อยาวๆ ให้หมุนผ่านหลายรอบ แล้วจบที่ผู้ชนะ
    const rounds: string[] = []
    while (rounds.length < 70) rounds.push(...shuffle(pool))
    const s = [...rounds.slice(0, 70), winner, ...shuffle(pool).slice(0, 3)]
    const target = 70 * ROW
    setResult(null); setStrip(s); setOffset(0); setSpinning(true)
    sound.play('drum1', { loop: true })
    const t0 = performance.now()
    let last = -1
    const tickFn = (now: number) => {
      const p = Math.min(1, (now - t0) / SPIN_MS)
      const e = 1 - Math.pow(1 - p, 4)                       // เร็วแล้วค่อยๆ ช้าลง
      // ช่วงท้ายส่ายนิดๆ เหมือนวงล้อจริงก่อนหยุด
      const wobble = p > 0.92 ? Math.sin((p - 0.92) * 80) * (1 - p) * 60 : 0
      const off = e * target + wobble
      setOffset(off)
      const idx = Math.floor((off + ROW / 2) / ROW)
      if (idx !== last) { last = idx; click(1 + (1 - p) * 0.6) }
      if (p < 1) raf.current = requestAnimationFrame(tickFn)
      else {
        setOffset(target); setSpinning(false); setResult(winner)
        sound.stop('drum1'); sound.play('reveal1')
        setFlashKey((k) => k + 1); celebrate(1)
        update((d) => ({ ...d, winners: [...d.winners, { name: winner, at: Date.now() }] }))
      }
    }
    raf.current = requestAnimationFrame(tickFn)
  }, [spinning, pool, names.length, update, ROW])

  // คีย์ลัด: Space = สุ่ม / ปิดหน้าผู้ชนะ, H = ซ่อนแผง, F = เต็มจอ
  const spinRef = useRef(spin); spinRef.current = spin
  const resultRef = useRef(result); resultRef.current = result
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) return
      if (e.code === 'Space' || e.key === 'Enter') { e.preventDefault(); if (resultRef.current) setResult(null); else spinRef.current() }
      else if (e.key === 'h' || e.key === 'H') setPanel((p) => !p)
      else if (e.key === 'f' || e.key === 'F') void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen())
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const centerIdx = Math.floor((offset + ROW / 2) / ROW)
  return (
    <Screen bg="hot" className="h-[100dvh] flex flex-col overflow-hidden">
      {flashKey > 0 && <div key={flashKey} className="flash" />}
      <Marquee text="สุ่มชื่อ  ลุ้นของขวัญ  LUCKY DRAW" className="text-xl shrink-0" />
      <div className="absolute top-14 right-3 z-40 flex gap-2">
        <Link to="/admin" className="btn px-3 py-2 text-sm"><LayoutDashboard size={18} /> หลังบ้าน</Link>
        <Link to="/host" className="btn px-3 py-2 text-sm"><Monitor size={18} /> จอเกม</Link>
        <button onClick={() => void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen())} className="btn px-2.5 py-2" title="เต็มจอ [F]"><Maximize size={18} /></button>
        <button onClick={() => setPanel((p) => !p)} className="btn px-3 py-2 text-sm"><Settings2 size={18} /> {panel ? 'ซ่อนแผง [H]' : 'แก้รายชื่อ'}</button>
      </div>

      <div className="flex-1 min-h-0 relative overflow-hidden flex items-center justify-center gap-10 px-8">
        <div className={`sunburst ${spinning ? 'fast' : ''}`} />
        {/* วงล้อ */}
        <div className="relative flex flex-col items-center gap-[2.2vh] z-10">
          <div className="tag text-3xl" style={{ background: '#ffd23f', color: '#111' }}><Gift className="inline -mt-1" size={26} /> ใครจะได้ของขวัญ?</div>
          <div className="relative">
            <div className="card overflow-hidden relative" style={{ width: 'min(62vw, 900px)', height: ROW * 5, borderWidth: 6, boxShadow: '12px 12px 0 #111' }}>
              <div className="absolute left-0 right-0" style={{ transform: `translateY(${(idle ? 0 : -offset) + ROW * 2}px)`, willChange: 'transform' }}>
                {shown.map((n, i) => {
                  const on = !idle && i === centerIdx
                  return (
                    <div key={i} className="flex items-center justify-center font-black italic whitespace-nowrap px-6"
                      style={{ height: ROW, fontSize: Math.round(ROW * (on ? 0.58 : 0.47)), color: '#111', background: i % 2 ? '#fff' : '#fff7d6', opacity: idle && i > 4 ? 0 : 1,
                        filter: spinning ? `blur(${Math.max(0, 2.2 - centerIdx / 40)}px)` : undefined }}>
                      <span className="truncate">{n}</span>
                    </div>
                  )
                })}
              </div>
              {/* แถบเลือกตรงกลาง */}
              <div className="absolute left-0 right-0 pointer-events-none" style={{ top: ROW * 2, height: ROW, border: '6px solid #111', background: 'rgba(255,77,77,.14)' }} />
              <div className="absolute inset-x-0 top-0 h-24 pointer-events-none" style={{ background: 'linear-gradient(#fff, transparent)' }} />
              <div className="absolute inset-x-0 bottom-0 h-24 pointer-events-none" style={{ background: 'linear-gradient(transparent, #fff)' }} />
            </div>
            <div className="absolute -left-10 top-1/2 -translate-y-1/2 text-7xl font-black" style={{ color: '#ffd23f', WebkitTextStroke: '4px #111' }}>▶</div>
            <div className="absolute -right-10 top-1/2 -translate-y-1/2 text-7xl font-black" style={{ color: '#ffd23f', WebkitTextStroke: '4px #111' }}>◀</div>
          </div>
          <button onClick={spin} disabled={spinning} className="btn btn-sun px-14 py-[1.6vh] text-4xl font-black jelly" style={{ borderWidth: 5, boxShadow: '8px 8px 0 #111' }}>
            <Dices size={40} /> {spinning ? 'กำลังสุ่ม…' : 'สุ่มเลย!'} <span className="text-base opacity-60">[Space]</span>
          </button>
          <div className="chip text-lg">เหลือลุ้น {pool.length} คน{noRepeat ? ' · ได้แล้วไม่สุ่มซ้ำ' : ''}</div>
        </div>

        {/* ผู้โชคดี */}
        <div className="relative z-10 card p-5 w-[min(24vw,340px)] max-h-[70vh] flex flex-col gap-2" style={{ transform: 'rotate(1.5deg)' }}>
          <div className="text-2xl font-black italic">ผู้โชคดี ({winners.length})</div>
          <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar space-y-2">
            {winners.length === 0 && <div className="opacity-60 font-semibold">ยังไม่มี</div>}
            {[...winners].reverse().map((w, i) => (
              <div key={w.at} className="card-sm px-3 py-1.5 flex items-center gap-2 font-bold" style={{ background: COLORS[hash(w.name) % COLORS.length] }}>
                <span className="tag text-sm">{winners.length - i}</span>
                <span className="flex-1 truncate text-lg">{w.name}</span>
                <button title="ยกเลิก (คืนชื่อกลับไปลุ้น)" disabled={spinning}
                  onClick={() => update((d) => ({ ...d, winners: d.winners.filter((x) => x.at !== w.at) }))}
                  className="opacity-60 hover:opacity-100"><Undo2 size={16} /></button>
              </div>
            ))}
          </div>
        </div>
      </div>

      {panel && (
        <div className="relative z-30 m-3 mt-0 card px-4 py-3 max-h-[42vh] overflow-y-auto no-scrollbar">
          <NameEditor data={data} update={update} disabled={spinning} notify={setToast} />
        </div>
      )}

      {result && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/55 cursor-pointer" onClick={() => setResult(null)}>
          <div className="sunburst fast" />
          <div className="relative flex flex-col items-center gap-6">
            <div className="tag text-5xl stamp" style={{ background: '#ffd23f', color: '#111' }}>ยินดีด้วย!</div>
            <div className="card px-16 py-10 stamp" style={{ background: COLORS[hash(result) % COLORS.length], borderWidth: 6, boxShadow: '14px 14px 0 #111', animationDelay: '.15s', ['--r' as any]: '-2deg' }}>
              <div className="font-black italic text-center leading-tight" style={{ fontSize: 'min(11vw, 9rem)', color: '#111' }}>{result}</div>
            </div>
            <div className="chip text-2xl pop-in" style={{ animationDelay: '.8s' }}><Gift size={24} /> ได้รับของขวัญ!</div>
            <div className="tag text-lg">กด Space หรือคลิกเพื่อสุ่มต่อ</div>
          </div>
        </div>
      )}
      <Toast msg={toast} onDone={() => setToast(null)} />
    </Screen>
  )
}

function NameEditor({ data, update, disabled, notify }: { data: Saved; update: (f: (d: Saved) => Saved) => void; disabled: boolean; notify: (m: string) => void }) {
  const [one, setOne] = useState('')
  const [bulk, setBulk] = useState('')
  const [showBulk, setShowBulk] = useState(false)
  const [editing, setEditing] = useState<number | null>(null)
  const [editText, setEditText] = useState('')
  const won = new Set(data.winners.map((w) => w.name))

  const add = (list: string[]) => {
    const clean = list.map((s) => s.trim()).filter(Boolean)
    if (!clean.length) return
    let added = 0, dup = 0
    update((d) => {
      const names = [...d.names]
      for (const n of clean) { if (names.includes(n)) dup++; else { names.push(n); added++ } }
      return { ...d, names }
    })
    notify(`เพิ่ม ${added} ชื่อ${dup ? ` (ซ้ำ ${dup} ชื่อ ข้ามไป)` : ''}`)
  }
  const saveEdit = (i: number) => {
    const n = editText.trim()
    setEditing(null)
    if (!n || n === data.names[i]) return
    if (data.names.includes(n)) { notify('มีชื่อนี้แล้ว'); return }
    const old = data.names[i]
    update((d) => ({
      ...d,
      names: d.names.map((x, k) => (k === i ? n : x)),
      winners: d.winners.map((w) => (w.name === old ? { ...w, name: n } : w)),
    }))
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="font-black text-lg mr-1">รายชื่อ ({data.names.length})</div>
        <form className="flex gap-2 flex-1 min-w-[260px]" onSubmit={(e) => { e.preventDefault(); add([one]); setOne('') }}>
          <input value={one} onChange={(e) => setOne(e.target.value)} placeholder="พิมพ์ชื่อแล้วกด Enter" className="input flex-1 py-2" disabled={disabled} />
          <button disabled={disabled || !one.trim()} className="btn btn-lime px-4 py-2"><Check size={16} /> เพิ่ม</button>
        </form>
        <button onClick={() => setShowBulk((v) => !v)} className="btn px-3 py-2 text-sm"><ListPlus size={16} /> วางหลายชื่อ</button>
        <label className="chip text-sm cursor-pointer select-none">
          <input type="checkbox" checked={data.noRepeat} onChange={(e) => update((d) => ({ ...d, noRepeat: e.target.checked }))} /> ได้แล้วไม่สุ่มซ้ำ
        </label>
        <button disabled={disabled || !data.winners.length} onClick={() => { if (confirm('ล้างรายชื่อผู้โชคดีทั้งหมด? ทุกคนจะกลับมาลุ้นได้')) update((d) => ({ ...d, winners: [] })) }} className="btn px-3 py-2 text-sm"><RotateCcw size={16} /> ล้างผู้โชคดี</button>
        <button disabled={disabled || !data.names.length} onClick={() => { if (confirm('ลบรายชื่อทั้งหมด?')) update((d) => ({ ...d, names: [], winners: [] })) }} className="btn btn-hot px-3 py-2 text-sm"><Trash2 size={16} /> ลบทั้งหมด</button>
      </div>
      {showBulk && (
        <div className="flex gap-2 items-start">
          <textarea value={bulk} onChange={(e) => setBulk(e.target.value)} rows={4} placeholder={'วางชื่อ บรรทัดละ 1 คน (หรือคั่นด้วย ,)\nเช่น\nบอส\nมายด์\nเจเจ'} className="input flex-1 py-2" />
          <button disabled={disabled || !bulk.trim()} onClick={() => { add(bulk.split(/[\n,]/)); setBulk(''); setShowBulk(false) }} className="btn btn-lime px-4 py-2"><Check size={16} /> เพิ่มทั้งหมด</button>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {data.names.length === 0 && <div className="opacity-60 font-semibold">ยังไม่มีชื่อ พิมพ์ชื่อด้านบน หรือกด "วางหลายชื่อ"</div>}
        {data.names.map((n, i) => editing === i ? (
          <form key={i} className="flex gap-1" onSubmit={(e) => { e.preventDefault(); saveEdit(i) }}>
            <input autoFocus value={editText} onChange={(e) => setEditText(e.target.value)} onBlur={() => saveEdit(i)} className="input py-1 px-2 w-40" />
          </form>
        ) : (
          <span key={i} className={`chip text-sm ${won.has(n) ? 'opacity-50 line-through' : ''}`}>
            {n}
            <button title="แก้ชื่อ" disabled={disabled} onClick={() => { setEditing(i); setEditText(n) }} className="opacity-60 hover:opacity-100"><Pencil size={13} /></button>
            <button title="ลบชื่อ" disabled={disabled} onClick={() => update((d) => ({ ...d, names: d.names.filter((_, k) => k !== i), winners: d.winners.filter((w) => w.name !== n) }))} className="opacity-60 hover:opacity-100"><X size={14} /></button>
          </span>
        ))}
      </div>
    </div>
  )
}
