import { useEffect, useState } from 'react'
import { errMsg, rpc } from '../lib/api'
import { Spinner } from '../components/ui'

export default function SettingsTab({ notify }: { notify: (m: string) => void }) {
  const [s, setS] = useState<any>(null)
  useEffect(() => { rpc('admin_get_settings').then(setS).catch((e) => notify(errMsg(e))) }, [notify])
  if (!s) return <Spinner />
  const save = async () => {
    try { await rpc('admin_save_settings', { p: { default_max_players: s.default_max_players, shadow_points: s.shadow_points } }); notify('บันทึกแล้ว') } catch (e) { notify(errMsg(e)) }
  }
  return (
    <div className="space-y-4 max-w-md">
      <label className="block">
        <div className="font-semibold">จำนวนผู้เล่นสูงสุดเริ่มต้น (ต่อห้อง)</div>
        <div className="text-xs opacity-60 font-semibold mb-1">ใช้ตอนสร้างห้องใหม่ • ปรับรายห้องได้ในแผงควบคุม</div>
        <input type="number" min={1} max={200} value={s.default_max_players} onChange={(e) => setS({ ...s, default_max_players: +e.target.value })} className="input w-32" />
      </label>
      <label className="block">
        <div className="font-semibold">คะแนนเมื่อทายเงาถูก</div>
        <input type="number" min={0} max={10000} value={s.shadow_points} onChange={(e) => setS({ ...s, shadow_points: +e.target.value })} className="input w-32" />
      </label>
      <button onClick={save} className="btn btn-hot px-5 py-2 rounded-xl font-bold">บันทึก</button>
    </div>
  )
}
