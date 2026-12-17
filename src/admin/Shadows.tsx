import { useEffect, useState } from 'react'
import { errMsg, rpc } from '../lib/api'
import { mediaUrl } from '../lib/media'
import { Avatar, Spinner } from '../components/ui'

const TIMES = [10, 15, 20, 30, 45, 60]

export default function ShadowsTab({ notify }: { notify: (m: string) => void }) {
  const [list, setList] = useState<any[] | null>(null)
  const [people, setPeople] = useState<any[]>([])
  const [pick, setPick] = useState('')
  const load = async () => {
    try { const [s, p] = await Promise.all([rpc('admin_list_shadows'), rpc('admin_list_people')]); setList(s); setPeople(p) } catch (e) { notify(errMsg(e)) }
  }
  useEffect(() => { void load() }, [])
  const save = async (x: any) => { try { await rpc('admin_save_shadow', { p: x }); await load() } catch (e) { notify(errMsg(e)) } }
  const used = new Set((list ?? []).map((s) => s.person_id))
  const addAll = async () => {
    const todo = people.filter((p) => p.shadow_path && !used.has(p.id))
    for (const p of todo) await rpc('admin_save_shadow', { p: { person_id: p.id, time_limit: 20, enabled: true } })
    notify(`เพิ่ม ${todo.length} โจทย์`); await load()
  }
  const move = async (i: number, d: -1 | 1) => {
    if (!list) return
    const a = list[i], b = list[i + d]; if (!b) return
    const sa = a.sort === b.sort ? i + 1 : a.sort
    const sb = a.sort === b.sort ? i + 1 + d : b.sort
    await rpc('admin_save_shadow', { p: { ...a, sort: sb } }); await save({ ...b, sort: sa })
  }

  if (!list) return <Spinner />
  return (
    <div className="space-y-4">
      <div className="opacity-70 font-semibold text-sm">เลือกบุคคลที่จะใช้เป็นโจทย์ "Who is this shadow?" • รูปเงา รูปจริง และเสียงเฉลย จัดการได้ที่แท็บ "บุคคล"</div>
      <div className="flex flex-wrap gap-2">
        <select value={pick} onChange={(e) => setPick(e.target.value)} className="flex-1 min-w-[200px] input py-3">
          <option value="">— เลือกบุคคล —</option>
          {people.map((p) => <option key={p.id} value={p.id}>{p.name}{p.shadow_path ? '' : ' (ยังไม่มีรูปเงา)'}{used.has(p.id) ? ' (มีโจทย์แล้ว)' : ''}</option>)}
        </select>
        <button disabled={!pick} onClick={async () => { await save({ person_id: pick, time_limit: 20, enabled: true }); setPick('') }} className="btn btn-hot px-5 rounded-xl font-bold">＋ เพิ่มโจทย์</button>
        <button onClick={addAll} className="btn px-4 rounded-xl text-sm">เพิ่มทุกคนที่มีรูปเงา</button>
      </div>
      <div className="space-y-2">
        {list.length === 0 && <div className="opacity-60 font-semibold">ยังไม่มีโจทย์</div>}
        {list.map((s, i) => (
          <div key={s.id} className={`flex flex-wrap items-center gap-3 rounded-xl p-2 ${s.enabled ? 'card-sm' : 'card-sm opacity-50'}`}>
            <div className="flex flex-col">
              <button disabled={i === 0} onClick={() => move(i, -1)} className="px-2 text-xs disabled:opacity-20">▲</button>
              <button disabled={i === list.length - 1} onClick={() => move(i, 1)} className="px-2 text-xs disabled:opacity-20">▼</button>
            </div>
            <div className="w-14 h-14 bg-white rounded-lg grid place-items-center overflow-hidden">
              {s.shadow_path ? <img src={mediaUrl(s.shadow_path)!} className="max-w-full max-h-full object-contain" /> : <span className="opacity-60 text-[10px] text-center">ไม่มีเงา</span>}
            </div>
            <Avatar name={s.person_name} url={mediaUrl(s.photo_path)} size={56} className="!rounded-lg" />
            <select value={s.person_id} onChange={(e) => save({ ...s, person_id: e.target.value })} className="input py-1.5 px-2">
              {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <div className="text-xs opacity-60 font-semibold flex-1">
              {!s.shadow_path && <span className="text-[#d62828] font-bold">ยังไม่มีรูปเงา · </span>}
              {!s.photo_path && <span className="text-[#d62828] font-bold">ยังไม่มีรูปจริง · </span>}
              {s.voice_path ? 'มีเสียงเฉลย' : 'ไม่มีเสียงเฉลย'}
            </div>
            <select value={s.time_limit} onChange={(e) => save({ ...s, time_limit: +e.target.value })} className="input py-1.5 px-2">
              {[...new Set([...TIMES, s.time_limit])].sort((a, b) => a - b).map((t) => <option key={t} value={t}>{t} วิ</option>)}
            </select>
            <label className="flex items-center gap-1 text-sm"><input type="checkbox" checked={s.enabled} onChange={(e) => save({ ...s, enabled: e.target.checked })} /> ใช้งาน</label>
            <button onClick={async () => { if (confirm('ลบโจทย์นี้?')) { try { await rpc('admin_delete_shadow', { p_id: s.id }); await load() } catch (e) { notify(errMsg(e)) } } }} className="px-3 py-2 text-sm text-[#d62828] font-bold">ลบ</button>
          </div>
        ))}
      </div>
    </div>
  )
}
