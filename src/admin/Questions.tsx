import { useEffect, useState } from 'react'
import { errMsg, rpc } from '../lib/api'
import { Spinner } from '../components/ui'

const TIMES = [10, 15, 20, 30, 45, 60, 90]

export default function QuestionsTab({ notify }: { notify: (m: string) => void }) {
  const [list, setList] = useState<any[] | null>(null)
  const [text, setText] = useState('')
  const [time, setTime] = useState(20)
  const load = async () => { try { setList(await rpc('admin_list_questions')) } catch (e) { notify(errMsg(e)) } }
  useEffect(() => { void load() }, [])

  const save = async (q: any) => { try { await rpc('admin_save_question', { p: q }); await load() } catch (e) { notify(errMsg(e)) } }
  const add = async () => {
    if (!text.trim()) return
    await save({ text, time_limit: time, enabled: true }); setText(''); notify('เพิ่มคำถามแล้ว')
  }
  const move = async (i: number, d: -1 | 1) => {
    if (!list) return
    const a = list[i], b = list[i + d]; if (!b) return
    const sa = a.sort === b.sort ? i + 1 : a.sort
    const sb = a.sort === b.sort ? i + 1 + d : b.sort
    await rpc('admin_save_question', { p: { ...a, sort: sb } }); await save({ ...b, sort: sa })
  }

  if (!list) return <Spinner />
  return (
    <div className="space-y-4">
      <div className="opacity-70 font-semibold text-sm">คำถาม "Who is the most?" • เปิด/ปิดการใช้งานได้ • กดเลือกเล่นได้จากแผงควบคุมในจอหลัก</div>
      <div className="flex flex-wrap gap-2">
        <input value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} maxLength={200}
          placeholder="พิมพ์คำถามใหม่ เช่น ใครหลับในคาบเก่งที่สุด?" className="flex-1 min-w-[240px] input" />
        <select value={time} onChange={(e) => setTime(+e.target.value)} className="input">{TIMES.map((t) => <option key={t} value={t}>{t} วิ</option>)}</select>
        <button onClick={add} disabled={!text.trim()} className="btn btn-hot px-5 rounded-xl font-bold">＋ เพิ่ม</button>
      </div>
      <div className="space-y-2">
        {list.map((q, i) => <Row key={q.id} q={q} i={i} n={list.length} save={save} move={move} notify={notify} reload={load} />)}
      </div>
    </div>
  )
}

function Row({ q, i, n, save, move, notify, reload }: any) {
  const [d, setD] = useState(q)
  useEffect(() => setD(q), [q])
  const dirty = d.text !== q.text || d.time_limit !== q.time_limit
  const del = async () => {
    if (!confirm('ลบคำถามนี้?')) return
    try { await rpc('admin_delete_question', { p_id: q.id }); await reload() } catch (e) { notify(errMsg(e)) }
  }
  return (
    <div className={`flex flex-wrap items-center gap-2 rounded-xl p-2 ${q.enabled ? 'card-sm' : 'card-sm opacity-50'}`}>
      <div className="flex flex-col">
        <button disabled={i === 0} onClick={() => move(i, -1)} className="px-2 text-xs disabled:opacity-20">▲</button>
        <button disabled={i === n - 1} onClick={() => move(i, 1)} className="px-2 text-xs disabled:opacity-20">▼</button>
      </div>
      <input value={d.text} onChange={(e) => setD({ ...d, text: e.target.value })} maxLength={200} className="flex-1 min-w-[200px] input py-1.5" />
      <select value={d.time_limit} onChange={(e) => setD({ ...d, time_limit: +e.target.value })} className="input py-1.5 px-2">
        {[...new Set([...TIMES, d.time_limit])].sort((a, b) => a - b).map((t) => <option key={t} value={t}>{t} วิ</option>)}
      </select>
      <label className="flex items-center gap-1 text-sm px-2"><input type="checkbox" checked={q.enabled} onChange={(e) => save({ ...q, enabled: e.target.checked })} /> ใช้งาน</label>
      {dirty && <button onClick={() => save(d)} className="btn btn-hot px-3 py-2 rounded-lg text-sm font-bold">บันทึก</button>}
      <button onClick={del} className="px-3 py-2 rounded-lg text-sm text-[#d62828] font-bold">ลบ</button>
    </div>
  )
}
