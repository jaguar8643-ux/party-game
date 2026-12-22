import { useEffect, useRef, useState } from 'react'
import { errMsg, rpc } from '../lib/api'
import { mediaUrl, removeMedia, uploadMedia } from '../lib/media'
import { ImagePlus, Trash2, Upload, X } from 'lucide-react'
import { Avatar, Spinner } from '../components/ui'

type Person = { id?: string; name: string; photo_path?: string | null; shadow_path?: string | null; voice_path?: string | null; extra_photos?: string[]; active: boolean; sort: number }
type Slot = 'photo' | 'shadow' | 'voice'

export default function PeopleTab({ notify }: { notify: (m: string) => void }) {
  const [list, setList] = useState<Person[] | null>(null)
  const [bulk, setBulk] = useState('')
  const [busy, setBusy] = useState(false)
  const load = async () => { try { setList(await rpc('admin_list_people')) } catch (e) { notify(errMsg(e)) } }
  useEffect(() => { void load() }, [])

  const addMany = async () => {
    const names = bulk.split('\n').map((s) => s.trim()).filter(Boolean)
    if (!names.length) return
    setBusy(true)
    try {
      const base = (list?.length ?? 0) + 1
      for (const [i, name] of names.entries()) await rpc('admin_save_person', { p: { name, active: true, sort: base + i } })
      setBulk(''); notify(`เพิ่ม ${names.length} คนแล้ว`); await load()
    } catch (e) { notify(errMsg(e)) } finally { setBusy(false) }
  }

  if (!list) return <Spinner />
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex-1 min-w-[240px]">
          <div className="font-bold mb-1">เพิ่มรายชื่อ (บรรทัดละ 1 ชื่อ)</div>
          <textarea value={bulk} onChange={(e) => setBulk(e.target.value)} rows={3} placeholder={'บอส\nมิ้นท์\nฟ้า'}
            className="w-full input" />
        </div>
        <button disabled={busy || !bulk.trim()} onClick={addMany} className="btn btn-hot px-5 py-3 rounded-xl font-bold">＋ เพิ่ม</button>
      </div>
      <div className="card-sm px-3 py-2 text-sm font-bold" style={{ background: '#fff6c8' }}>แท็บนี้คือรูปคนสำหรับ <u>เกม 1</u> (ตอนเฉลยว่าใครได้โหวตมากสุด) · รูปของ <u>เกม 2</u> ให้ใส่ในแต่ละโจทย์ที่แท็บ "เกม 2: เงา"</div>
      <div className="text-sm opacity-70 font-semibold">ทั้งหมด {list.length} คน • ใช้งาน {list.filter((p) => p.active).length} คน • ผู้เล่นจะเลือกชื่อจากรายการนี้ และใช้เป็นตัวเลือกในการโหวต</div>
      <div className="grid gap-4">
        {list.map((p) => <PersonCard key={p.id} person={p} notify={notify} reload={load} />)}
      </div>
    </div>
  )
}

function PersonCard({ person, notify, reload }: { person: Person; notify: (m: string) => void; reload: () => Promise<void> }) {
  const [p, setP] = useState<Person>(person)
  const [files, setFiles] = useState<Partial<Record<Slot, File>>>({})
  const [previews, setPreviews] = useState<Partial<Record<Slot, string>>>({})
  const [busy, setBusy] = useState(false)
  const [extraFiles, setExtraFiles] = useState<{ file: File; url: string }[]>([])
  const extraRef = useRef<HTMLInputElement>(null)
  useEffect(() => setP(person), [person])
  useEffect(() => () => Object.values(previews).forEach((u) => u && URL.revokeObjectURL(u)), [previews])
  const dirty = JSON.stringify(p) !== JSON.stringify(person) || Object.keys(files).length > 0 || extraFiles.length > 0

  const pick = (slot: Slot, f: File | Blob | null, name = 'shadow.png') => {
    if (!f) return
    const file = f instanceof File ? f : new File([f], name, { type: f.type })
    setFiles((x) => ({ ...x, [slot]: file }))
    setPreviews((x) => ({ ...x, [slot]: URL.createObjectURL(file) }))
  }
  const clear = (slot: Slot) => {
    setFiles((x) => { const y = { ...x }; delete y[slot]; return y })
    setPreviews((x) => { const y = { ...x }; delete y[slot]; return y })
    setP((x) => ({ ...x, [`${slot}_path`]: null }))
  }
  const url = (slot: Slot) => previews[slot] ?? mediaUrl((p as any)[`${slot}_path`])

  const save = async () => {
    if (!p.name.trim()) { notify('ใส่ชื่อก่อน'); return }
    setBusy(true)
    try {
      const next = { ...p }
      for (const slot of Object.keys(files) as Slot[]) (next as any)[`${slot}_path`] = await uploadMedia(files[slot]!, 'people')
      const uploaded: string[] = []
      for (const x of extraFiles) uploaded.push(await uploadMedia(x.file, 'people'))
      next.extra_photos = [...(p.extra_photos ?? []), ...uploaded]
      await rpc('admin_save_person', { p: next })
      // ลบไฟล์เก่าที่ถูกแทนที่หรือถูกลบออก
      await removeMedia((['photo', 'shadow', 'voice'] as Slot[]).map((k) => (person as any)[`${k}_path`]).filter((old, i) => old && old !== (next as any)[`${(['photo', 'shadow', 'voice'] as Slot[])[i]}_path`]))
      await removeMedia((person.extra_photos ?? []).filter((x) => !(next.extra_photos ?? []).includes(x)))
      extraFiles.forEach((x) => URL.revokeObjectURL(x.url))
      setFiles({}); setPreviews({}); setExtraFiles([]); notify(`บันทึก ${p.name} แล้ว`); await reload()
    } catch (e) { notify(errMsg(e)) } finally { setBusy(false) }
  }
  const del = async () => {
    if (!confirm(`ลบ ${person.name}? (โจทย์เงาของคนนี้จะถูกลบด้วย)`)) return
    try {
      await rpc('admin_delete_person', { p_id: person.id })
      await removeMedia([person.photo_path, person.shadow_path, person.voice_path, ...(person.extra_photos ?? [])])
      await reload()
    } catch (e) { notify(errMsg(e)) }
  }
  const autoShadow = async () => {
    const src = url('photo')
    if (!src) { notify('อัปโหลดรูปก่อน'); return }
    try { pick('shadow', await makeSilhouette(src)) } catch (e) { notify(errMsg(e)) }
  }

  return (
    <div className={`p-4 ${dirty ? 'card ring-4 ring-[#ff4d4d]' : 'card'}`}>
      <div className="flex flex-wrap items-center gap-3 mb-3">
        <input value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} maxLength={40}
          className="flex-1 min-w-[140px] input text-lg font-bold" />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={p.active} onChange={(e) => setP({ ...p, active: e.target.checked })} /> ใช้งาน</label>
        <label className="flex items-center gap-1 text-sm">ลำดับ <input type="number" value={p.sort} onChange={(e) => setP({ ...p, sort: +e.target.value })} className="w-16 input py-1 px-2" /></label>
        <button disabled={!dirty || busy} onClick={save} className="btn btn-hot px-4 py-2 rounded-xl font-bold text-sm">{busy ? 'กำลังบันทึก…' : 'บันทึก'}</button>
        <button onClick={del} className="btn btn-hot px-3 py-2 text-sm"><Trash2 size={16} /> ลบคนนี้</button>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <MediaSlot title="รูปโปรไฟล์ (โชว์ตอนเฉลยเกม 1)" kind="image" url={url('photo')} onPick={(f) => pick('photo', f)} onClear={() => clear('photo')} name={p.name} />
        <MediaSlot title="รูปเงา (ใช้เฉพาะเกม 2 แบบทายเพื่อน)" kind="shadow" url={url('shadow')} onPick={(f) => pick('shadow', f)} onClear={() => clear('shadow')} name={p.name}
          extra={<button onClick={autoShadow} className="text-xs underline opacity-70 font-semibold" title="ใช้ได้ดีกับรูป PNG พื้นหลังใส">สร้างจากรูปโปรไฟล์</button>} />
        <MediaSlot title="เสียงประจำตัว (ตอนเฉลยเกม 1)" kind="audio" url={url('voice')} onPick={(f) => pick('voice', f)} onClear={() => clear('voice')} name={p.name} />
      </div>
      <div className="card-sm p-3 mt-3">
        <div className="flex flex-wrap items-center gap-2 mb-2">
          <div className="text-sm font-bold flex-1">รูปเพิ่มเติม <span className="opacity-60 font-semibold">(ตอนเฉลยเกม 1 จะสลับโชว์กับรูปโปรไฟล์ และแปะกระจายรอบจอ ใส่ได้สูงสุด 6 รูป)</span></div>
          <button disabled={(p.extra_photos?.length ?? 0) + extraFiles.length >= 6} onClick={() => extraRef.current?.click()} className="btn btn-sun px-3 py-1.5 text-sm"><ImagePlus size={15} /> เพิ่มรูป</button>
          <input ref={extraRef} type="file" hidden multiple accept="image/png,image/jpeg,image/webp,image/gif"
            onChange={(e) => {
              const room = 6 - (p.extra_photos?.length ?? 0) - extraFiles.length
              const add = Array.from(e.target.files ?? []).slice(0, room).map((file) => ({ file, url: URL.createObjectURL(file) }))
              setExtraFiles((x) => [...x, ...add]); e.target.value = ''
            }} />
        </div>
        <div className="flex flex-wrap gap-3">
          {!(p.extra_photos?.length) && !extraFiles.length && <div className="text-sm opacity-60 font-semibold">ยังไม่มี</div>}
          {(p.extra_photos ?? []).map((x) => (
            <div key={x} className="relative">
              <img src={mediaUrl(x)!} className="w-20 h-20 object-cover border-[3px] border-black rounded-xl bg-white" />
              <button title="ลบรูปนี้" onClick={() => setP({ ...p, extra_photos: (p.extra_photos ?? []).filter((y) => y !== x) })}
                className="btn btn-hot absolute -top-2 -right-2 p-0.5"><X size={14} strokeWidth={3} /></button>
            </div>
          ))}
          {extraFiles.map((x) => (
            <div key={x.url} className="relative">
              <img src={x.url} className="w-20 h-20 object-cover border-[3px] border-dashed border-black rounded-xl bg-white" />
              <span className="absolute bottom-1 left-1 tag text-[10px] px-1">ใหม่</span>
              <button title="เอาออก" onClick={() => { URL.revokeObjectURL(x.url); setExtraFiles((xs) => xs.filter((y) => y !== x)) }}
                className="btn btn-hot absolute -top-2 -right-2 p-0.5"><X size={14} strokeWidth={3} /></button>
            </div>
          ))}
        </div>
      </div>
      {dirty && <div className="text-xs text-[#d62828] font-bold mt-2">มีการแก้ไขที่ยังไม่บันทึก (ดูตัวอย่างได้ก่อนกดบันทึก)</div>}
    </div>
  )
}

export function MediaSlot({ title, kind, url, onPick, onClear, name, extra }: {
  title: string; kind: 'image' | 'shadow' | 'audio'; url: string | null; onPick: (f: File) => void; onClear: () => void; name: string; extra?: React.ReactNode
}) {
  const ref = useRef<HTMLInputElement>(null)
  return (
    <div className="card-sm p-3 flex flex-col gap-2 items-center">
      <div className="text-sm font-semibold self-start">{title}</div>
      {kind === 'audio'
        ? (url ? <audio controls src={url} className="w-full h-10" /> : <div className="h-10 opacity-50 text-sm grid place-items-center">ยังไม่มีเสียง</div>)
        : kind === 'shadow'
          ? <div className="w-28 h-28 bg-white rounded-xl grid place-items-center overflow-hidden">{url ? <img src={url} className="max-w-full max-h-full object-contain" /> : <span className="opacity-50 text-xs">ยังไม่มีรูปเงา</span>}</div>
          : <Avatar name={name || '?'} url={url} size={112} />}
      <div className="flex gap-2 flex-wrap justify-center">
        <button onClick={() => ref.current?.click()} className="btn px-3 py-1.5 text-sm"><Upload size={15} /> {url ? 'เปลี่ยน' : 'เลือกไฟล์'}</button>
        {url && <button onClick={() => { if (confirm(`ลบ${title}นี้? (กดบันทึกเพื่อยืนยัน)`)) onClear() }} className="btn btn-hot px-3 py-1.5 text-sm"><Trash2 size={15} /> ลบ</button>}
      </div>
      {extra}
      <input ref={ref} type="file" hidden accept={kind === 'audio' ? 'audio/mpeg,audio/wav,audio/*' : 'image/png,image/jpeg,image/webp,image/gif'}
        onChange={(e) => { const f = e.target.files?.[0]; if (f) onPick(f); e.target.value = '' }} />
    </div>
  )
}

/** ทำภาพเงาสีดำจากรูปที่พื้นหลังโปร่งใส */
export async function makeSilhouette(src: string): Promise<Blob> {
  const img = new Image(); img.crossOrigin = 'anonymous'; img.src = src
  await img.decode()
  const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight
  const ctx = c.getContext('2d')!; ctx.drawImage(img, 0, 0)
  const d = ctx.getImageData(0, 0, c.width, c.height)
  let clear = 0
  for (let i = 0; i < d.data.length; i += 4) {
    if (d.data[i + 3] < 40) { clear++; d.data[i + 3] = 0 } else { d.data[i] = d.data[i + 1] = d.data[i + 2] = 0; d.data[i + 3] = 255 }
  }
  if (clear / (d.data.length / 4) < 0.05) throw new Error('รูปนี้ไม่มีพื้นหลังโปร่งใส สร้างเงาอัตโนมัติไม่ได้ — อัปโหลดรูปเงาที่เตรียมไว้แทน')
  ctx.putImageData(d, 0, 0)
  return await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('สร้างภาพไม่สำเร็จ'))), 'image/png'))
}
