import { useEffect, useRef, useState } from 'react'
import { errMsg, rpc } from '../lib/api'
import { mediaUrl, removeMedia, uploadMedia } from '../lib/media'
import { Trash2 } from 'lucide-react'
import { SOUND_KEYS, sound } from '../lib/sound'
import { Spinner } from '../components/ui'

export default function SoundsTab({ notify }: { notify: (m: string) => void }) {
  const [sounds, setSounds] = useState<Record<string, string | null> | null>(null)
  const load = async () => { try { const s = await rpc('admin_get_settings'); setSounds(s.sounds || {}) } catch (e) { notify(errMsg(e)) } }
  useEffect(() => { void load() }, [])
  const persist = async (next: Record<string, string | null>) => {
    await rpc('admin_save_settings', { p: { sounds: next } }); setSounds(next)
  }
  if (!sounds) return <Spinner />
  return (
    <div className="space-y-3">
      <div className="opacity-70 font-semibold text-sm">ทุกเสียงมี "เสียงเริ่มต้น" ที่สังเคราะห์ให้แล้ว ใช้ได้ทันที • อัปโหลด MP3/WAV เพื่อแทนที่ (ไม่เกิน 10MB) • ฟังตัวอย่างได้ก่อนบันทึก • เสียงประจำตัวแต่ละคนตั้งในแท็บ "บุคคล"</div>
      {SOUND_KEYS.map((k) => <SoundRow key={k.key} k={k} path={sounds[k.key] ?? null} notify={notify}
        onSave={async (p) => { await persist({ ...sounds, [k.key]: p }) }} />)}
    </div>
  )
}

function SoundRow({ k, path, onSave, notify }: { k: { key: string; label: string; loop?: boolean }; path: string | null; onSave: (p: string | null) => Promise<void>; notify: (m: string) => void }) {
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const ref = useRef<HTMLInputElement>(null)
  const audio = useRef<HTMLAudioElement | null>(null)

  const stopAll = () => { audio.current?.pause(); sound.stop(k.key) }
  const playDefault = () => {
    stopAll(); sound.unlock()
    const saved = sound.custom; sound.custom = {}
    sound.play(k.key, { loop: k.loop }); sound.custom = saved
    if (k.loop) setTimeout(() => sound.stop(k.key), 3500)
  }
  const playUrl = (u: string) => { stopAll(); audio.current = new Audio(u); void audio.current.play() }
  const save = async () => {
    if (!file) return
    setBusy(true)
    try { const p = await uploadMedia(file, 'sounds'); await onSave(p); await removeMedia([path]); setFile(null); setPreview(null); notify('บันทึกเสียงแล้ว') } catch (e) { notify(errMsg(e)) } finally { setBusy(false) }
  }
  const reset = async () => { if (!confirm('ลบไฟล์เสียงนี้ แล้วกลับไปใช้เสียงเริ่มต้น?')) return; setBusy(true); try { await onSave(null); await removeMedia([path]); notify('กลับไปใช้เสียงเริ่มต้นแล้ว') } catch (e) { notify(errMsg(e)) } finally { setBusy(false) } }

  return (
    <div className={`flex flex-wrap items-center gap-2 p-3 card-sm ${file ? 'ring-4 ring-[#ff4d4d]' : ''}`}>
      <div className="flex-1 min-w-[200px]">
        <div className="font-semibold">{k.label}</div>
        <div className="text-xs opacity-60 font-semibold">{file ? `ไฟล์ใหม่: ${file.name} (ยังไม่บันทึก)` : path ? 'ใช้ไฟล์ที่อัปโหลดไว้' : 'ใช้เสียงเริ่มต้น'}{k.loop ? ' • เล่นวนจนกว่าจะเปิดเผย' : ''}</div>
      </div>
      <button onClick={playDefault} className="btn px-3 py-1.5 rounded-lg text-sm">▶ เสียงเริ่มต้น</button>
      {path && !file && <button onClick={() => playUrl(mediaUrl(path)!)} className="btn px-3 py-1.5 rounded-lg text-sm">▶ ไฟล์ปัจจุบัน</button>}
      {preview && <button onClick={() => playUrl(preview)} className="btn px-3 py-1.5 rounded-lg text-sm">▶ ฟังไฟล์ใหม่</button>}
      <button onClick={stopAll} className="px-2 py-1.5 rounded-lg text-sm opacity-70 font-semibold">■</button>
      <button onClick={() => ref.current?.click()} className="btn px-3 py-1.5 rounded-lg text-sm">เลือกไฟล์</button>
      {file && <button disabled={busy} onClick={save} className="btn btn-hot px-3 py-1.5 rounded-lg text-sm font-bold">บันทึก</button>}
      {path && !file && <button disabled={busy} onClick={reset} className="btn btn-hot px-3 py-1.5 text-sm"><Trash2 size={14} /> ลบเสียงนี้</button>}
      <input ref={ref} type="file" hidden accept="audio/mpeg,audio/wav,audio/*"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) { setFile(f); setPreview(URL.createObjectURL(f)) } e.target.value = '' }} />
    </div>
  )
}
