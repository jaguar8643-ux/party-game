import { useEffect, useState } from 'react'
import { errMsg, rpc } from '../lib/api'
import { useRoomState } from '../lib/useRoomState'
import { ControlPanel, useHostActions } from '../components/ControlPanel'
import { Spinner } from '../components/ui'

export default function RoomsTab({ notify }: { notify: (m: string) => void }) {
  const [rooms, setRooms] = useState<any[] | null>(null)
  const [sel, setSel] = useState<string | null>(null)
  const load = async () => { try { const r = await rpc('admin_list_rooms'); setRooms(r); setSel((cur) => cur ?? r.find((x: any) => x.phase !== 'ended')?.code ?? null) } catch (e) { notify(errMsg(e)) } }
  useEffect(() => { void load() }, [])
  const create = async () => {
    try { const r = await rpc('admin_create_room', { p_max: null }); notify(`สร้างห้อง ${r.code} แล้ว`); setSel(r.code); await load() } catch (e) { notify(errMsg(e)) }
  }
  if (!rooms) return <Spinner />
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2 items-center">
        <button onClick={create} className="btn btn-hot px-4 py-2 rounded-xl font-bold">＋ สร้างห้องใหม่</button>
        {rooms.filter((r, i, a) => a.findIndex((x) => x.code === r.code) === i).slice(0, 8).map((r) => (
          <button key={r.code} onClick={() => setSel(r.code)} className={`px-3 py-2 rounded-xl text-sm ${sel === r.code ? 'btn btn-ink' : 'btn'}`}>
            ห้อง {r.code} • {r.players} คน{r.phase === 'ended' ? ' (จบแล้ว)' : ''}
          </button>
        ))}
      </div>
      {sel ? <RoomControl key={sel} code={sel} notify={notify} onDeleted={() => { setSel(null); void load() }} /> : <div className="opacity-60 font-semibold">ยังไม่มีห้องที่เปิดอยู่ กด "สร้างห้องใหม่"</div>}
      <div className="text-xs opacity-50">แผงนี้ควบคุมเกมจากมือถือ/แท็บเล็ตได้ ส่วนจอโปรเจกเตอร์ให้เปิด "จอหลัก" บนคอมพิวเตอร์ที่ต่อจอ</div>
    </div>
  )
}

function RoomControl({ code, notify, onDeleted }: { code: string; notify: (m: string) => void; onDeleted: () => void }) {
  const { state, refresh } = useRoomState(code, { host: true })
  const actions = useHostActions(state, code, refresh, notify)
  if (!state) return <Spinner />
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2 items-center">
        <a href={`/host/${code}`} target="_blank" rel="noreferrer" className="btn px-3 py-2 rounded-xl text-sm">เปิดจอหลักห้องนี้</a>
        <a href={`/join/${code}`} target="_blank" rel="noreferrer" className="btn px-3 py-2 rounded-xl text-sm">ลิงก์ผู้เล่น</a>
        <span className="opacity-60 font-semibold text-sm">{location.origin}/join/{code}</span>
      </div>
      <ControlPanel state={state} code={code} actions={actions} showAnswers onDeleted={onDeleted} />
    </div>
  )
}
