import { useEffect, useRef, useState } from 'react'
import { errMsg, rpc } from '../lib/api'
import { mediaUrl, removeMedia, uploadMedia } from '../lib/media'
import { Plus, Shuffle, Trash2, X } from 'lucide-react'
import { REVEAL_KEYS, SOUND_KEYS, revealPaths, sound, soundPaths, type SoundValue } from '../lib/sound'
import { Spinner } from '../components/ui'


export default function SoundsTab({ notify }: { notify: (m: string) => void }) {
  const [sounds, setSounds] = useState<Record<string, SoundValue> | null>(null)
  const load = async () => { try { const s = await rpc('admin_get_settings'); setSounds(s.sounds || {}) } catch (e) { notify(errMsg(e)) } }
  useEffect(() => { void load() }, [])
  if (!sounds) return <Spinner />
  // อ่านค่าล่าสุดจากฐานข้อมูลก่อนบันทึก กันเขียนทับการแก้ของอีกแถว
  const saveKey = async (key: string, paths: string[]) => {
    const cur = (await rpc('admin_get_settings')).sounds || {}
    const next: Record<string, SoundValue> = { ...cur, [key]: paths.length ? paths : null }
    // ช่องเปิดรูปรวมเป็นช่องเดียว → ล้างช่องเก่าที่แยกตามอันดับทิ้ง (ไฟล์ย้ายมาอยู่ในช่องรวมแล้ว)
    if (key === 'reveal') for (const k of REVEAL_KEYS) next[k] = null
    await rpc('admin_save_settings', { p: { sounds: next } })
    setSounds(next)
  }
  return (
    <div className="space-y-3">
      <div className="opacity-70 font-semibold text-sm">
        ทุกเสียงมี "เสียงเริ่มต้น" ที่สังเคราะห์ให้แล้ว ใช้ได้ทันที • อัปโหลด MP3/WAV เพื่อแทนที่ (ไม่เกิน 10MB ต่อไฟล์) •
        <b> ใส่ได้หลายไฟล์ต่อเสียง ระบบจะสุ่มเล่นทีละไฟล์ไม่ซ้ำกับครั้งก่อน</b> • เสียงประจำตัวแต่ละคนตั้งในแท็บ "บุคคล"
      </div>
      {SOUND_KEYS.map((k) => <SoundRow key={k.key} k={k} paths={k.key === 'reveal' ? revealPaths(sounds) : soundPaths(sounds[k.key])} notify={notify} onSave={(p) => saveKey(k.key, p)} />)}
    </div>
  )
}

function SoundRow({ k, paths, onSave, notify }: {
  k: { key: string; label: string; loop?: boolean }; paths: string[]; onSave: (p: string[]) => Promise<void>; notify: (m: string) => void
}) {
  const [files, setFiles] = useState<{ file: File; url: string }[]>([])
  const [busy, setBusy] = useState(false)
  const ref = useRef<HTMLInputElement>(null)
  const audio = useRef<HTMLAudioElement | null>(null)
  const reveal = k.key === 'reveal'

  const stopAll = () => { audio.current?.pause(); sound.stop(k.key) }
  const playDefault = () => {
    stopAll(); sound.unlock()
    const saved = sound.custom; sound.custom = {}
    sound.play(k.key, { loop: k.loop }); sound.custom = saved
    if (k.loop) setTimeout(() => sound.stop(k.key), 3500)
  }
  const playUrl = (u: string) => { stopAll(); audio.current = new Audio(u); void audio.current.play() }
  const playRandom = () => { const all = paths.map((p) => mediaUrl(p)!).filter(Boolean); if (all.length) playUrl(all[Math.floor(Math.random() * all.length)]) }

  const save = async () => {
    if (!files.length) return
    setBusy(true)
    try {
      const up: string[] = []
      for (const f of files) up.push(await uploadMedia(f.file, 'sounds'))
      await onSave([...paths, ...up]); setFiles([])
      notify(`บันทึกเสียงแล้ว (${paths.length + up.length} ไฟล์)`)
    } catch (e) { notify(errMsg(e)) } finally { setBusy(false) }
  }
  const removeOne = async (p: string, i: number) => {
    if (!confirm(`ลบไฟล์เสียงที่ ${i + 1}?${paths.length === 1 ? ' (จะกลับไปใช้เสียงเริ่มต้น)' : ''}`)) return
    setBusy(true)
    try { await onSave(paths.filter((x) => x !== p)); await removeMedia([p]); notify('ลบไฟล์เสียงแล้ว') } catch (e) { notify(errMsg(e)) } finally { setBusy(false) }
  }

  return (
    <div className={`p-3 card-sm space-y-2 ${files.length ? 'ring-4 ring-[#ff4d4d]' : ''}`} style={reveal ? { background: '#fff6c8' } : undefined}>
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex-1 min-w-[200px]">
          <div className="font-semibold">{k.label}{reveal && <span className="tag text-xs ml-2" style={{ background: '#ff7ac6', color: '#111' }}>ใส่หลายเสียงได้ สุ่มทุกครั้ง</span>}</div>
          <div className="text-xs opacity-60 font-semibold">
            {paths.length ? `ใช้ไฟล์ที่อัปโหลด ${paths.length} ไฟล์${paths.length > 1 ? ' (สุ่มเล่น)' : ''}` : 'ใช้เสียงเริ่มต้น'}{k.loop ? ' • เล่นวนจนกว่าจะเปิดเผย' : ''}
          </div>
        </div>
        <button onClick={playDefault} className="btn px-3 py-1.5 rounded-lg text-sm">▶ เสียงเริ่มต้น</button>
        {paths.length > 1 && <button onClick={playRandom} className="btn px-3 py-1.5 rounded-lg text-sm"><Shuffle size={14} /> สุ่มฟัง</button>}
        <button onClick={stopAll} className="px-2 py-1.5 rounded-lg text-sm opacity-70 font-semibold">■</button>
        <button disabled={busy} onClick={() => ref.current?.click()} className="btn px-3 py-1.5 rounded-lg text-sm"><Plus size={14} /> {paths.length ? 'เพิ่มไฟล์' : 'เลือกไฟล์'}</button>
        {files.length > 0 && <button disabled={busy} onClick={save} className="btn btn-hot px-3 py-1.5 rounded-lg text-sm font-bold">{busy ? 'กำลังอัปโหลด…' : `บันทึก ${files.length} ไฟล์`}</button>}
        <input ref={ref} type="file" hidden multiple accept="audio/mpeg,audio/wav,audio/*"
          onChange={(e) => { const fs = Array.from(e.target.files ?? []); if (fs.length) setFiles((cur) => [...cur, ...fs.map((f) => ({ file: f, url: URL.createObjectURL(f) }))]); e.target.value = '' }} />
      </div>
      {(paths.length > 0 || files.length > 0) && (
        <div className="flex flex-wrap gap-2">
          {paths.map((p, i) => (
            <span key={p} className="chip text-sm">
              <button onClick={() => playUrl(mediaUrl(p)!)} className="font-bold">▶ เสียง {i + 1}</button>
              <button disabled={busy} title="ลบไฟล์นี้" onClick={() => void removeOne(p, i)} className="opacity-60 hover:opacity-100"><Trash2 size={13} /></button>
            </span>
          ))}
          {files.map((f, i) => (
            <span key={f.url} className="chip text-sm" style={{ background: '#ffe0e0' }}>
              <button onClick={() => playUrl(f.url)} className="font-bold">▶ ใหม่: {f.file.name.length > 18 ? f.file.name.slice(0, 16) + '…' : f.file.name}</button>
              <button disabled={busy} title="เอาออก (ยังไม่บันทึก)" onClick={() => setFiles((cur) => cur.filter((_, k) => k !== i))} className="opacity-60 hover:opacity-100"><X size={14} /></button>
            </span>
          ))}
        </div>
      )}
    </div>
  )
}
