/**
 * เสียงประกอบเกม
 *  - ถ้าแอดมินอัปโหลดไฟล์เสียงไว้ (หน้า "เสียง") จะใช้ไฟล์นั้น
 *  - ถ้ายังไม่มี จะสังเคราะห์เสียงเริ่มต้นด้วย Web Audio (เล่นได้ทันทีไม่ต้องมีไฟล์)
 */
import { mediaUrl } from './media'

export const SOUND_KEYS: { key: string; label: string; loop?: boolean }[] = [
  { key: 'join', label: 'ผู้เล่นเข้าห้อง' },
  { key: 'start', label: 'เริ่มคำถามใหม่' },
  { key: 'tick', label: 'ติ๊ก 5 วินาทีสุดท้าย' },
  { key: 'timeup', label: 'หมดเวลา / ปิดโหวต' },
  { key: 'reveal', label: 'เสียงตอนเปิดรูป (ใช้ทุกจังหวะที่รูปขึ้น: เกม 1 ทุกอันดับ, เกมเงา, สุ่มรางวัล)' },
  { key: 'drum3', label: 'อันดับ 3 — เสียงลุ้นก่อนเปิด', loop: true },
  { key: 'drum2', label: 'อันดับ 2 — เสียงลุ้นก่อนเปิด', loop: true },
  { key: 'drum1', label: 'อันดับ 1 / สุ่มรางวัล — เสียงลุ้นก่อนเปิด', loop: true },
  { key: 'countdown', label: 'อันดับ 1 — นับถอยหลัง 3-2-1 (ต่อวินาที)' },
  { key: 'shadow_drum', label: 'เกมเงา — เสียงลุ้นก่อนเฉลย', loop: true },
]

/** จังหวะเปิดรูปทุกแบบ ใช้ไฟล์จากช่อง "reveal" ช่องเดียว (แบบเก่าที่แยกช่องก็ยังนับรวม) */
export const REVEAL_KEYS = ['reveal3', 'reveal2', 'reveal1', 'shadow_reveal']
/** รวมไฟล์เสียงเปิดรูปทุกช่อง (ช่องใหม่ + ช่องเก่า) เป็นรายการเดียว ไม่ซ้ำ */
export function revealPaths(map: Record<string, SoundValue> | null | undefined): string[] {
  const out: string[] = []
  for (const k of ['reveal', ...REVEAL_KEYS]) for (const p of soundPaths(map?.[k])) if (!out.includes(p)) out.push(p)
  return out
}

type Stopper = () => void

/** ค่าที่เก็บในฐานข้อมูล: แบบเก่าเป็น path เดียว แบบใหม่เป็นรายการ path */
export type SoundValue = string | string[] | null | undefined
export function soundPaths(v: SoundValue): string[] {
  if (!v) return []
  return (Array.isArray(v) ? v : [v]).filter((x) => typeof x === 'string' && x)
}

class SoundManager {
  ctx: AudioContext | null = null
  master: GainNode | null = null
  /** ไฟล์เสียงที่อัปโหลด: 1 key ใส่ได้หลายไฟล์ ตอนเล่นจะสุ่มมา 1 ไฟล์ */
  custom: Record<string, string[]> = {}
  private lastPick: Record<string, string> = {}
  active = new Map<string, Stopper>()
  buffers = new Map<string, AudioBuffer>()
  loading = new Set<string>()
  volume = 0.9

  private ensureCtx() {
    if (this.ctx) return this.ctx
    try {
      const AC = window.AudioContext || (window as any).webkitAudioContext
      this.ctx = new AC()
      this.master = this.ctx.createGain()
      this.master.gain.value = this.volume
      this.master.connect(this.ctx.destination)
    } catch { /* ไม่มี Web Audio */ }
    return this.ctx
  }

  unlock() {
    const ctx = this.ensureCtx()
    if (ctx?.state === 'suspended') void ctx.resume()
    return ctx?.state === 'running'
  }

  get unlocked() { return this.ctx?.state === 'running' }

  /** ถอดรหัสไฟล์เสียงเก็บไว้ในหน่วยความจำ → ตอนเล่นจะดังทันทีไม่มีดีเลย์ */
  preload(urls: (string | null | undefined)[]) {
    const ctx = this.ensureCtx()
    if (!ctx) return
    for (const u of urls) {
      if (!u || this.buffers.has(u) || this.loading.has(u)) continue
      this.loading.add(u)
      fetch(u).then((r) => r.arrayBuffer()).then((b) => ctx.decodeAudioData(b))
        .then((buf) => { this.buffers.set(u, buf) }).catch(() => {}).finally(() => this.loading.delete(u))
    }
  }

  private playBuffer(buf: AudioBuffer, loop = false, gain = 1): Stopper {
    const ctx = this.ctx!, src = ctx.createBufferSource(), g = ctx.createGain()
    src.buffer = buf; src.loop = loop; g.gain.value = gain
    src.connect(g).connect(this.master!); src.start()
    return () => { try { src.stop() } catch { /* */ } }
  }

  setCustom(map: Record<string, SoundValue> | null | undefined) {
    const next: Record<string, string[]> = {}
    for (const [k, v] of Object.entries(map || {})) {
      if (k === 'reveal' || REVEAL_KEYS.includes(k)) continue
      const urls = soundPaths(v).map((p) => mediaUrl(p)).filter(Boolean) as string[]
      if (urls.length) next[k] = urls
    }
    const rv = revealPaths(map).map((p) => mediaUrl(p)).filter(Boolean) as string[]
    if (rv.length) next.reveal = rv
    this.custom = next
    this.preload(Object.values(next).flat())
  }

  /** สุ่มไฟล์ของ key นี้ (ไม่ซ้ำกับครั้งก่อน ถ้ามีมากกว่า 1 ไฟล์) */
  private pick(key: string): string | undefined {
    if (REVEAL_KEYS.includes(key)) key = 'reveal'      // เปิดรูปทุกจังหวะสุ่มจากกองเดียวกัน
    const list = this.custom[key]
    if (!list?.length) return undefined
    const pool = list.length > 1 ? list.filter((u) => u !== this.lastPick[key]) : list
    const u = pool[Math.floor(Math.random() * pool.length)]
    this.lastPick[key] = u
    return u
  }

  /** เล่นเสียงตาม key; คืนฟังก์ชันหยุด */
  play(key: string, opts: { loop?: boolean; gain?: number } = {}): Stopper {
    this.stop(key)
    let stopper: Stopper = () => {}
    const url = this.pick(key)
    const buf = url ? this.buffers.get(url) : undefined
    if (buf && this.ctx && this.master) {
      this.unlock()
      stopper = this.playBuffer(buf, !!opts.loop, opts.gain ?? 1)
    } else if (url) {
      const a = new Audio(url)
      a.loop = !!opts.loop
      a.volume = this.volume * (opts.gain ?? 1)
      void a.play().catch(() => {})
      stopper = () => { a.pause(); a.currentTime = 0 }
    } else {
      this.unlock()
      if (this.ctx && this.master) stopper = synth(key, this.ctx, this.master, !!opts.loop)
    }
    this.active.set(key, stopper)
    return () => this.stop(key)
  }

  stop(key: string) { const s = this.active.get(key); if (s) { s(); this.active.delete(key) } }
  stopAll() { for (const k of [...this.active.keys()]) this.stop(k) }

  /** เล่นไฟล์เสียงจากลิงก์ (เช่น เสียงประจำตัวบุคคล) — ถ้าโหลดไว้แล้วจะดังทันที */
  playUrl(url: string | null | undefined, delayMs = 0) {
    if (!url) return
    const go = () => {
      const buf = this.buffers.get(url)
      if (buf && this.ctx && this.master) { this.unlock(); this.playBuffer(buf) }
      else { const a = new Audio(url); a.volume = this.volume; void a.play().catch(() => {}) }
    }
    if (delayMs > 0) setTimeout(go, delayMs); else go()
  }
}

export const sound = new SoundManager()

// ---------------------------------------------------------------- synth
function noiseBuffer(ctx: AudioContext, secs = 1) {
  const b = ctx.createBuffer(1, ctx.sampleRate * secs, ctx.sampleRate)
  const d = b.getChannelData(0)
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  return b
}

function tone(ctx: AudioContext, out: AudioNode, freq: number, start: number, dur: number,
              type: OscillatorType = 'sine', gain = 0.3, endFreq?: number) {
  const o = ctx.createOscillator(); const g = ctx.createGain()
  o.type = type; o.frequency.setValueAtTime(freq, start)
  if (endFreq) o.frequency.exponentialRampToValueAtTime(endFreq, start + dur)
  g.gain.setValueAtTime(0.0001, start)
  g.gain.exponentialRampToValueAtTime(gain, start + 0.012)
  g.gain.exponentialRampToValueAtTime(0.0001, start + dur)
  o.connect(g).connect(out); o.start(start); o.stop(start + dur + 0.05)
}

function hit(ctx: AudioContext, out: AudioNode, start: number, gain: number, freq = 1800, dur = 0.08) {
  const s = ctx.createBufferSource(); s.buffer = noiseBuffer(ctx, 0.3)
  const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 0.7
  const g = ctx.createGain()
  g.gain.setValueAtTime(gain, start); g.gain.exponentialRampToValueAtTime(0.0001, start + dur)
  s.connect(f).connect(g).connect(out); s.start(start); s.stop(start + dur + 0.02)
}

function crash(ctx: AudioContext, out: AudioNode, start: number, gain = 0.5, dur = 2.2) {
  const s = ctx.createBufferSource(); s.buffer = noiseBuffer(ctx, dur)
  const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 3500
  const g = ctx.createGain()
  g.gain.setValueAtTime(gain, start); g.gain.exponentialRampToValueAtTime(0.0001, start + dur)
  s.connect(f).connect(g).connect(out); s.start(start)
}

/** กลองรัวไล่ระดับ (loop จนกว่าจะสั่งหยุด สูงสุด 25 วิ) */
function drumroll(ctx: AudioContext, out: AudioNode, level: number, heartbeat = false): Stopper {
  const bus = ctx.createGain(); bus.connect(out)
  let stopped = false
  const t0 = ctx.currentTime
  let next = t0
  const interval = heartbeat ? 0.9 : Math.max(0.045, 0.075 - level * 0.01)
  const schedule = () => {
    if (stopped) return
    const horizon = ctx.currentTime + 0.6
    while (next < horizon && next < t0 + 25) {
      const p = Math.min(1, (next - t0) / 6)
      if (heartbeat) {
        tone(ctx, bus, 70, next, 0.18, 'sine', 0.55 + p * 0.3, 45)
        tone(ctx, bus, 70, next + 0.22, 0.16, 'sine', 0.4 + p * 0.3, 45)
      } else {
        hit(ctx, bus, next, 0.08 + p * (0.18 + level * 0.06) + Math.random() * 0.03, 1500 + Math.random() * 400)
      }
      next += heartbeat ? Math.max(0.5, interval - p * 0.35) : interval
    }
  }
  schedule()
  const id = setInterval(schedule, 200)
  return () => {
    stopped = true; clearInterval(id)
    bus.gain.setTargetAtTime(0, ctx.currentTime, 0.05)
    setTimeout(() => bus.disconnect(), 400)
  }
}

function fanfare(ctx: AudioContext, out: AudioNode, level: 1 | 2 | 3): Stopper {
  const t = ctx.currentTime + 0.02
  const bus = ctx.createGain(); bus.connect(out)
  const base = level === 1 ? 261.63 : level === 2 ? 293.66 : 329.63
  const arp = level === 1 ? [1, 1.25, 1.5, 2, 2.5, 3] : level === 2 ? [1, 1.25, 1.5, 2] : [1, 1.25, 1.5]
  arp.forEach((m, i) => tone(ctx, bus, base * m, t + i * 0.07, 0.35, 'triangle', 0.22))
  const hold = t + arp.length * 0.07
  const chord = level === 1 ? [1, 1.25, 1.5, 2, 3] : [1, 1.25, 1.5, 2]
  chord.forEach((m) => {
    tone(ctx, bus, base * m, hold, level === 1 ? 2.6 : 1.4, 'sawtooth', level === 1 ? 0.09 : 0.07)
    tone(ctx, bus, base * m * 1.005, hold, level === 1 ? 2.6 : 1.4, 'triangle', 0.08)
  })
  crash(ctx, bus, hold, level === 1 ? 0.55 : level === 2 ? 0.35 : 0.2, level === 1 ? 3 : 1.6)
  tone(ctx, bus, base / 2, hold, 0.5, 'sine', 0.5, base / 4)
  if (level === 1) [0.5, 0.9, 1.3].forEach((d, i) => tone(ctx, bus, base * 4 * (1 + i * 0.25), hold + d, 0.25, 'sine', 0.12))
  return () => bus.gain.setTargetAtTime(0, ctx.currentTime, 0.1)
}

function synth(key: string, ctx: AudioContext, out: AudioNode, _loop: boolean): Stopper {
  const t = ctx.currentTime + 0.01
  switch (key) {
    case 'join': tone(ctx, out, 520, t, 0.12, 'sine', 0.25, 880); tone(ctx, out, 1040, t + 0.08, 0.15, 'sine', 0.15); break
    case 'start': {
      const s = ctx.createBufferSource(); s.buffer = noiseBuffer(ctx, 0.7)
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 2
      f.frequency.setValueAtTime(300, t); f.frequency.exponentialRampToValueAtTime(5000, t + 0.6)
      const g = ctx.createGain(); g.gain.setValueAtTime(0.25, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.65)
      s.connect(f).connect(g).connect(out); s.start(t)
      ;[660, 880, 1320].forEach((fq, i) => tone(ctx, out, fq, t + 0.45 + i * 0.08, 0.3, 'triangle', 0.18))
      break
    }
    case 'tick': tone(ctx, out, 1500, t, 0.05, 'square', 0.08); break
    case 'timeup': tone(ctx, out, 440, t, 0.7, 'sawtooth', 0.18, 110); tone(ctx, out, 445, t, 0.7, 'square', 0.08, 112); break
    case 'countdown': tone(ctx, out, 880, t, 0.25, 'sine', 0.35); tone(ctx, out, 1760, t, 0.12, 'triangle', 0.1); break
    case 'drum3': return drumroll(ctx, out, 1)
    case 'drum2': return drumroll(ctx, out, 2)
    case 'drum1': return drumroll(ctx, out, 3)
    case 'shadow_drum': return drumroll(ctx, out, 2, true)
    case 'reveal3': return fanfare(ctx, out, 3)
    case 'reveal2': return fanfare(ctx, out, 2)
    case 'reveal':
    case 'reveal1': return fanfare(ctx, out, 1)
    case 'shadow_reveal': {
      ;[1, 1.5, 2, 2.5, 3, 4].forEach((m, i) => tone(ctx, out, 523 * m, t + i * 0.05, 0.6, 'sine', 0.12))
      return fanfare(ctx, out, 2)
    }
  }
  return () => {}
}
