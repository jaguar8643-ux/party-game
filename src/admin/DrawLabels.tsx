import { useEffect, useState } from 'react'
import { Wand2, X } from 'lucide-react'
import { errMsg, rpc } from '../lib/api'
import { Spinner } from '../components/ui'

const THAI = 'กขฃคฅฆงจฉชซฌญฎฏฐฑฒณดตถทธนบปผฝพฟภมยรลวศษสหฬอฮ'.split('')

/**
 * ชื่อจับของขวัญ: ชื่อที่ขึ้นในวงล้อตอนสุ่มรางวัล (เช่น ก-ฮ หรือชื่อของขวัญ)
 * ตอนวงล้อหยุดจะเฉลยชื่อจริง + รูป · ใช้เฉพาะโหมดสุ่มรางวัล ไม่เกี่ยวกับเกมอื่น
 */
export default function DrawLabels({ notify, compact = false }: { notify: (m: string) => void; compact?: boolean }) {
  const [list, setList] = useState<any[] | null>(null)
  const [draft, setDraft] = useState<Record<string, string>>({})
  const load = async () => {
    try { const l = await rpc('admin_list_people'); setList(l); setDraft(Object.fromEntries(l.map((p: any) => [p.id, p.draw_label ?? '']))) } catch (e) { notify(errMsg(e)) }
  }
  useEffect(() => { void load() }, [])
  if (!list) return <Spinner />
  const active = list.filter((p) => p.active)

  const saveOne = async (id: string, v: string) => {
    const cur = list.find((p) => p.id === id)?.draw_label ?? ''
    if (v.trim() === cur) return
    try { await rpc('admin_set_draw_label', { p_id: id, p_label: v }); setList((l) => l!.map((p) => p.id === id ? { ...p, draw_label: v.trim() || null } : p)) } catch (e) { notify(errMsg(e)) }
  }
  const fillAll = async (fn: (i: number) => string, msg: string) => {
    if (!confirm(msg)) return
    try {
      for (const [i, p] of active.entries()) await rpc('admin_set_draw_label', { p_id: p.id, p_label: fn(i) })
      await load(); notify('บันทึกแล้ว')
    } catch (e) { notify(errMsg(e)) }
  }

  return (
    <div className="space-y-2">
      <div className="text-sm font-semibold opacity-75">
        ชื่อในช่องนี้จะขึ้นใน<b>วงล้อตอนสุ่มรางวัล</b> พอวงล้อหยุดจะเฉลย<b>ชื่อจริง + รูป</b> · ช่องว่าง = ใช้ชื่อจริง · พิมพ์แล้วคลิกที่อื่นจะบันทึกเอง · ใช้แค่โหมดสุ่มรางวัล ไม่เกี่ยวกับเกมอื่น
      </div>
      <div className="flex flex-wrap gap-2">
        <button onClick={() => fillAll((i) => THAI[i % THAI.length], `ใส่ ก-ฮ ให้ทุกคนตามลำดับ (${active.length} คน)? ของเดิมจะถูกแทนที่`)} className="btn btn-sun px-3 py-1.5 text-sm"><Wand2 size={15} /> ใส่ ก–ฮ ให้อัตโนมัติ</button>
        <button onClick={() => fillAll(() => '', 'ล้างชื่อจับของขวัญทั้งหมด? (กลับไปใช้ชื่อจริง)')} className="btn px-3 py-1.5 text-sm"><X size={15} /> ล้างทั้งหมด</button>
      </div>
      <div className={`grid gap-2 ${compact ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'}`}>
        {active.map((p) => (
          <label key={p.id} className="card-sm flex items-center gap-2 px-2 py-1.5" style={{ boxShadow: '2px 2px 0 #111' }}>
            <span className="text-sm font-bold truncate w-[45%]" title={p.name}>{p.name}</span>
            <input value={draft[p.id] ?? ''} maxLength={40} placeholder="(ชื่อจริง)"
              onChange={(e) => setDraft((d) => ({ ...d, [p.id]: e.target.value }))}
              onBlur={(e) => void saveOne(p.id, e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
              className="input flex-1 min-w-0 py-1 px-2 text-sm" />
          </label>
        ))}
      </div>
    </div>
  )
}
