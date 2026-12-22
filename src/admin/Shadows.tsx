import { useEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, ImagePlus, ListChecks, Plus, Save, Trash2, Users, X } from 'lucide-react'
import { errMsg, rpc } from '../lib/api'
import { mediaUrl, removeMedia, uploadMedia } from '../lib/media'
import { Spinner } from '../components/ui'
import { MediaSlot, makeSilhouette } from './People'

const TIMES = [10, 15, 20, 30, 45, 60]
type Slot = 'shadow' | 'photo' | 'voice'

/**
 * เกม 2: โจทย์เงา
 *  - แบบ "ตัวเลือก": รูปอะไรก็ได้ + ตัวเลือกที่พิมพ์เอง (เช่น เงาดูเหมือนโน้ตบุ๊ก แต่จริง ๆ เป็นจอทีวี + คีย์บอร์ด)
 *  - แบบ "ทายเพื่อน": ตัวเลือกคือชื่อเพื่อนทุกคน (ใช้รูปของเพื่อนคนนั้นได้ ถ้าไม่ใส่รูปของโจทย์เอง)
 */
export default function ShadowsTab({ notify }: { notify: (m: string) => void }) {
  const [list, setList] = useState<any[] | null>(null)
  const [people, setPeople] = useState<any[]>([])
  const [draft, setDraft] = useState<any | null>(null)
  const load = async () => {
    try { const [s, p] = await Promise.all([rpc('admin_list_shadows'), rpc('admin_list_people')]); setList(s); setPeople(p) } catch (e) { notify(errMsg(e)) }
  }
  useEffect(() => { void load() }, [])

  const addAllPeople = async () => {
    const used = new Set((list ?? []).map((s) => s.person_id).filter(Boolean))
    const todo = people.filter((p) => p.shadow_path && !used.has(p.id))
    for (const p of todo) await rpc('admin_save_shadow', { p: { person_id: p.id, time_limit: 20, enabled: true, choices: [] } })
    notify(`เพิ่ม ${todo.length} โจทย์`); await load()
  }
  const move = async (i: number, d: -1 | 1) => {
    if (!list) return
    const a = list[i], b = list[i + d]; if (!b) return
    const sa = a.sort === b.sort ? i + 1 : a.sort, sb = a.sort === b.sort ? i + 1 + d : b.sort
    await rpc('admin_save_shadow', { p: { id: a.id, sort: sb } }); await rpc('admin_save_shadow', { p: { id: b.id, sort: sa } }); await load()
  }

  if (!list) return <Spinner />
  return (
    <div className="space-y-4">
      <p className="font-semibold">แต่ละโจทย์มี <b>รูปเงา</b> (ภาพสีดำที่โชว์ตอนทาย) <b>รูปเฉลย</b> และ <b>เสียงตอนเฉลย</b> ของตัวเอง แล้วเลือกได้ว่าจะให้ทายจาก
        <b> ตัวเลือกที่พิมพ์เอง</b> (เช่น เงาดูเหมือนโน้ตบุ๊ก แต่จริง ๆ เป็นจอทีวี + คีย์บอร์ด) หรือ <b>ทายว่าเป็นเพื่อนคนไหน</b></p>
      <div className="flex flex-wrap gap-2">
        <button disabled={!!draft} onClick={() => setDraft({ choices: ['', '', ''], correct: 0, time_limit: 20, enabled: true, extra_photos: [] })} className="btn btn-hot px-4 py-2"><Plus size={18} /> เพิ่มโจทย์ใหม่</button>
        <button onClick={addAllPeople} className="btn px-4 py-2 text-sm"><Users size={16} /> เพิ่มโจทย์ "ทายเพื่อน" ให้ทุกคนที่มีรูปเงา</button>
      </div>
      {draft && <Puzzle key="new" s={draft} index={-1} people={people} notify={notify} reload={async () => { setDraft(null); await load() }} onCancel={() => setDraft(null)} />}
      {list.length === 0 && !draft && <div className="font-semibold">ยังไม่มีโจทย์</div>}
      {list.map((s, i) => <Puzzle key={s.id} s={s} index={i} people={people} notify={notify} reload={load} move={move} last={i === list.length - 1} />)}
    </div>
  )
}

function Puzzle({ s, index, people, notify, reload, move, last, onCancel }: any) {
  const init = () => ({
    ...s,
    mode: (s.choices?.length ?? 0) >= 2 || !s.person_id ? 'choice' : 'person',
    choices: (s.choices?.length ?? 0) >= 2 ? [...s.choices] : ['', '', ''],
    correct: s.correct ?? 0,
    extra_photos: s.extra_photos ?? [],
  })
  const [d, setD] = useState<any>(init)
  const [files, setFiles] = useState<Partial<Record<Slot, File>>>({})
  const [previews, setPreviews] = useState<Partial<Record<Slot, string>>>({})
  const [extraFiles, setExtraFiles] = useState<{ file: File; url: string }[]>([])
  const [busy, setBusy] = useState(false)
  const extraRef = useRef<HTMLInputElement>(null)
  useEffect(() => { setD(init()) }, [s])
  const isNew = !s.id
  const person = people.find((p: any) => p.id === d.person_id)
  const dirty = isNew || JSON.stringify(d) !== JSON.stringify(init()) || Object.keys(files).length > 0 || extraFiles.length > 0

  const own = (k: Slot) => d[`own_${k}_path`] as string | null | undefined
  const fallback = (k: Slot) => (d.mode === 'person' && person ? person[`${k}_path`] : null)
  const url = (k: Slot) => previews[k] ?? mediaUrl(own(k) ?? fallback(k))
  const pick = (k: Slot, f: File | Blob, name = 'shadow.png') => {
    const file = f instanceof File ? f : new File([f], name, { type: f.type })
    setFiles((x) => ({ ...x, [k]: file })); setPreviews((x) => ({ ...x, [k]: URL.createObjectURL(file) }))
  }
  const clear = (k: Slot) => {
    setFiles((x) => { const y = { ...x }; delete y[k]; return y }); setPreviews((x) => { const y = { ...x }; delete y[k]; return y })
    setD((x: any) => ({ ...x, [`own_${k}_path`]: null }))
  }

  const save = async () => {
    const choices = (d.choices as string[]).map((c) => c.trim())
    if (!url('shadow')) { notify('ใส่รูปเงาก่อน'); return }
    if (d.mode === 'choice') {
      if (choices.filter(Boolean).length < 2) { notify('ใส่ตัวเลือกอย่างน้อย 2 ข้อ'); return }
      if (!choices[d.correct]) { notify('ติ๊กตัวเลือกที่ถูก (และต้องไม่ว่าง)'); return }
    } else if (!d.person_id) { notify('เลือกเพื่อนที่เป็นคำตอบ'); return }
    setBusy(true)
    try {
      const paths: Record<string, string | null | undefined> = { shadow: own('shadow'), photo: own('photo'), voice: own('voice') }
      for (const k of Object.keys(files) as Slot[]) paths[k] = await uploadMedia(files[k]!, k === 'voice' ? 'sounds' : 'shadows')
      const uploaded: string[] = []
      for (const x of extraFiles) uploaded.push(await uploadMedia(x.file, 'shadows'))
      // ตัดตัวเลือกที่ว่างออก แล้วขยับเลขข้อที่ถูกให้ตรง
      const kept = choices.map((c, i) => ({ c, i })).filter((x) => x.c)
      const payload: any = {
        id: s.id, prompt: d.prompt ?? '', time_limit: d.time_limit, enabled: d.enabled,
        own_shadow_path: paths.shadow ?? '', own_photo_path: paths.photo ?? '', own_voice_path: paths.voice ?? '',
        extra_photos: [...(d.extra_photos ?? []), ...uploaded], answer_text: d.answer_text ?? '',
        person_id: d.mode === 'person' ? d.person_id : '',
        choices: d.mode === 'choice' ? kept.map((x) => x.c) : [],
        correct: d.mode === 'choice' ? kept.findIndex((x) => x.i === d.correct) : 0,
      }
      await rpc('admin_save_shadow', { p: payload })
      const before = [s.own_shadow_path, s.own_photo_path, s.own_voice_path, ...(s.extra_photos ?? [])]
      const after = [payload.own_shadow_path, payload.own_photo_path, payload.own_voice_path, ...payload.extra_photos]
      await removeMedia(before.filter((x) => x && !after.includes(x)))
      setFiles({}); setPreviews({}); setExtraFiles([]); notify('บันทึกโจทย์แล้ว'); await reload()
    } catch (e) { notify(errMsg(e)) } finally { setBusy(false) }
  }
  const del = async () => {
    if (isNew) { onCancel?.(); return }
    if (!confirm('ลบโจทย์นี้?')) return
    try { await rpc('admin_delete_shadow', { p_id: s.id }); await removeMedia([s.own_shadow_path, s.own_photo_path, s.own_voice_path, ...(s.extra_photos ?? [])]); await reload() } catch (e) { notify(errMsg(e)) }
  }
  const autoShadow = async () => {
    const src = url('photo'); if (!src) { notify('ใส่รูปเฉลยก่อน'); return }
    try { pick('shadow', await makeSilhouette(src)) } catch (e) { notify(errMsg(e)) }
  }
  const setChoice = (i: number, v: string) => setD((x: any) => ({ ...x, choices: x.choices.map((c: string, j: number) => (j === i ? v : c)) }))
  const answerName = d.mode === 'choice' ? (d.answer_text || d.choices[d.correct] || 'เฉลย') : (person?.name ?? 'เฉลย')

  return (
    <div className={`card p-4 space-y-3 ${dirty ? 'ring-4 ring-[#ff4d4d]' : ''} ${d.enabled ? '' : 'opacity-60'}`}>
      <div className="flex flex-wrap items-center gap-2">
        {!isNew && <div className="flex flex-col"><button disabled={index === 0} onClick={() => move(index, -1)} className="disabled:opacity-20"><ArrowUp size={16} /></button><button disabled={last} onClick={() => move(index, 1)} className="disabled:opacity-20"><ArrowDown size={16} /></button></div>}
        <span className="tag">{isNew ? 'โจทย์ใหม่' : `โจทย์ #${index + 1}`}</span>
        <button onClick={() => setD({ ...d, mode: 'choice' })} className={`btn px-3 py-1.5 text-sm ${d.mode === 'choice' ? 'btn-ink' : ''}`}><ListChecks size={16} /> ตัวเลือกเอง</button>
        <button onClick={() => setD({ ...d, mode: 'person' })} className={`btn px-3 py-1.5 text-sm ${d.mode === 'person' ? 'btn-ink' : ''}`}><Users size={16} /> ทายเพื่อน</button>
        <select value={d.time_limit} onChange={(e) => setD({ ...d, time_limit: +e.target.value })} className="input py-1.5 px-2 ml-auto">
          {[...new Set([...TIMES, d.time_limit])].sort((a, b) => a - b).map((t) => <option key={t} value={t}>{t} วิ</option>)}
        </select>
        <label className="flex items-center gap-1 text-sm font-semibold"><input type="checkbox" checked={d.enabled} onChange={(e) => setD({ ...d, enabled: e.target.checked })} /> ใช้งาน</label>
        <button disabled={!dirty || busy} onClick={save} className="btn btn-hot px-3 py-1.5 text-sm"><Save size={16} /> {busy ? 'กำลังบันทึก…' : 'บันทึก'}</button>
        <button onClick={del} className="btn px-3 py-1.5 text-sm"><Trash2 size={16} /> {isNew ? 'ยกเลิก' : 'ลบ'}</button>
      </div>

      <input value={d.prompt ?? ''} onChange={(e) => setD({ ...d, prompt: e.target.value })} maxLength={120} className="input w-full"
        placeholder={`คำถามบนจอ (เว้นว่าง = "${d.mode === 'choice' ? 'เงานี้คืออะไร?' : 'เงานี้คือใคร?'}")`} />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <MediaSlot title="รูปเงา (โชว์ตอนทาย)" kind="shadow" url={url('shadow')} onPick={(f) => pick('shadow', f)} onClear={() => clear('shadow')} name={answerName}
          extra={<button onClick={autoShadow} className="text-xs underline font-semibold" title="ใช้ได้ดีกับรูป PNG พื้นหลังใส">สร้างจากรูปเฉลย</button>} />
        <MediaSlot title="รูปเฉลย" kind="image" url={url('photo')} onPick={(f) => pick('photo', f)} onClear={() => clear('photo')} name={answerName} />
        <MediaSlot title="เสียงตอนเฉลย" kind="audio" url={url('voice')} onPick={(f) => pick('voice', f)} onClear={() => clear('voice')} name={answerName} />
      </div>
      {d.mode === 'person' && <div className="text-xs font-semibold opacity-70">ช่องไหนไม่ใส่ จะใช้รูป/เสียงของเพื่อนคนนั้นจากแท็บ "บุคคล" แทน</div>}

      <div className="card-sm p-3">
        <div className="flex items-center gap-2 mb-2">
          <div className="text-sm font-bold flex-1">รูปเฉลยเพิ่มเติม <span className="opacity-60 font-semibold">(สลับโชว์และแปะรอบจอตอนเฉลย สูงสุด 6 รูป)</span></div>
          <button disabled={(d.extra_photos?.length ?? 0) + extraFiles.length >= 6} onClick={() => extraRef.current?.click()} className="btn btn-sun px-3 py-1 text-sm"><ImagePlus size={15} /> เพิ่มรูป</button>
          <input ref={extraRef} type="file" hidden multiple accept="image/png,image/jpeg,image/webp,image/gif" onChange={(e) => {
            const room = 6 - (d.extra_photos?.length ?? 0) - extraFiles.length
            setExtraFiles((x) => [...x, ...Array.from(e.target.files ?? []).slice(0, room).map((file) => ({ file, url: URL.createObjectURL(file) }))]); e.target.value = ''
          }} />
        </div>
        <div className="flex flex-wrap gap-3">
          {!(d.extra_photos?.length) && !extraFiles.length && <span className="text-sm opacity-60 font-semibold">ยังไม่มี</span>}
          {(d.extra_photos ?? []).map((x: string) => (
            <div key={x} className="relative"><img src={mediaUrl(x)!} className="w-16 h-16 object-cover border-[3px] border-black rounded-lg" />
              <button onClick={() => setD({ ...d, extra_photos: d.extra_photos.filter((y: string) => y !== x) })} className="btn btn-hot absolute -top-2 -right-2 p-0.5"><X size={12} strokeWidth={3} /></button></div>
          ))}
          {extraFiles.map((x) => (
            <div key={x.url} className="relative"><img src={x.url} className="w-16 h-16 object-cover border-[3px] border-dashed border-black rounded-lg" />
              <button onClick={() => setExtraFiles((xs) => xs.filter((y) => y !== x))} className="btn btn-hot absolute -top-2 -right-2 p-0.5"><X size={12} strokeWidth={3} /></button></div>
          ))}
        </div>
      </div>

      {d.mode === 'choice' ? (
        <div className="space-y-2">
          <div className="text-sm font-bold">ตัวเลือก <span className="opacity-60 font-semibold">(ติ๊กวงกลมหน้าข้อที่ถูก · 2–6 ข้อ · ใส่ตัวหลอกเยอะ ๆ ยิ่งสนุก)</span></div>
          {d.choices.map((c: string, i: number) => (
            <div key={i} className={`flex items-center gap-2 ${d.correct === i ? 'card-sm p-1 ring-4 ring-[#2bd67b]' : ''}`}>
              <input type="radio" checked={d.correct === i} onChange={() => setD({ ...d, correct: i })} className="w-5 h-5 accent-black" title="ข้อที่ถูก" />
              <span className="w-8 h-8 grid place-items-center rounded-lg border-[3px] border-black font-black">{'ABCDEF'[i]}</span>
              <input value={c} onChange={(e) => setChoice(i, e.target.value)} maxLength={60} className="input flex-1 py-1.5" placeholder={i === 0 ? 'เช่น โน้ตบุ๊ก' : i === 1 ? 'เช่น จอทีวี + คีย์บอร์ด' : 'ตัวเลือก'} />
              {d.choices.length > 2 && <button onClick={() => setD({ ...d, choices: d.choices.filter((_: string, j: number) => j !== i), correct: d.correct === i ? 0 : d.correct > i ? d.correct - 1 : d.correct })} className="btn px-2 py-1"><X size={14} /></button>}
            </div>
          ))}
          {d.choices.length < 6 && <button onClick={() => setD({ ...d, choices: [...d.choices, ''] })} className="btn px-3 py-1 text-sm"><Plus size={14} /> เพิ่มตัวเลือก</button>}
          <input value={d.answer_text ?? ''} onChange={(e) => setD({ ...d, answer_text: e.target.value })} maxLength={80} className="input w-full"
            placeholder="คำเฉลยตัวใหญ่ตอนเปิดรูป (เว้นว่าง = ใช้ข้อความของตัวเลือกที่ถูก)" />
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-bold">เพื่อนที่เป็นคำตอบ</span>
          <select value={d.person_id ?? ''} onChange={(e) => setD({ ...d, person_id: e.target.value || null })} className="input py-1.5">
            <option value="">— เลือก —</option>
            {people.map((p: any) => <option key={p.id} value={p.id}>{p.name}{p.shadow_path ? '' : ' (ไม่มีรูปเงา)'}</option>)}
          </select>
          <span className="text-xs opacity-70 font-semibold">ผู้เล่นจะเลือกจากชื่อเพื่อนทุกคน</span>
        </div>
      )}
    </div>
  )
}
