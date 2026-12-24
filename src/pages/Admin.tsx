import { useCallback, useState } from 'react'
import { Link } from 'react-router-dom'
import { Gamepad2, Ghost, ImageIcon, LogOut, MessageCircleQuestion, Monitor, Settings, Users, Volume2, Gift } from 'lucide-react'
import { AdminGate } from '../components/AdminGate'
import { Marquee, Screen, Toast } from '../components/ui'
import { supabase } from '../lib/supabase'
import PeopleTab from '../admin/People'
import QuestionsTab from '../admin/Questions'
import ShadowsTab from '../admin/Shadows'
import DrawLabels from '../admin/DrawLabels'
import SoundsTab from '../admin/Sounds'
import StickersTab from '../admin/Stickers'
import RoomsTab from '../admin/Rooms'
import SettingsTab from '../admin/Settings'

const TABS = [
  ['rooms', 'ห้อง & ควบคุมเกม', Gamepad2],
  ['people', 'บุคคล', Users],
  ['questions', 'เกม 1: คำถาม', MessageCircleQuestion],
  ['shadows', 'เกม 2: เงา', Ghost],
  ['draw', 'ชื่อจับของขวัญ', Gift],
  ['stickers', 'สติกเกอร์มีม', ImageIcon],
  ['sounds', 'เสียง', Volume2],
  ['settings', 'ตั้งค่า', Settings],
] as const

export default function Admin() {
  return <AdminGate><Dashboard /></AdminGate>
}

function Dashboard() {
  const [tab, setTab] = useState<(typeof TABS)[number][0]>('rooms')
  const [toast, setToast] = useState<string | null>(null)
  const notify = useCallback((m: string) => setToast(m), [])
  return (
    <Screen bg="cream" className="min-h-[100dvh]">
      <Marquee text="หลังบ้าน  PARTY GAME  ADMIN" />
      <div className="max-w-5xl mx-auto p-4 sm:p-6 space-y-5">
        <header className="flex flex-wrap items-center gap-3">
          <h1 className="shout shout-sun text-5xl flex-1" style={{ transform: 'rotate(-1.5deg)' }}>หลังบ้าน</h1>
          <Link to="/host" className="btn px-3 py-2 text-sm"><Monitor size={16} /> จอหลัก</Link>
          <button onClick={async () => { await supabase.auth.signOut(); location.reload() }} className="btn px-3 py-2 text-sm"><LogOut size={16} /> ออกจากระบบ</button>
        </header>
        <nav className="flex gap-2 overflow-x-auto no-scrollbar pb-2 pr-2">
          {TABS.map(([k, l, Icon]) => (
            <button key={k} onClick={() => setTab(k)} className={`btn whitespace-nowrap px-4 py-2 text-sm ${tab === k ? 'btn-hot' : ''}`}><Icon size={16} /> {l}</button>
          ))}
        </nav>
        <main className="card p-4 sm:p-6">
          {tab === 'rooms' && <RoomsTab notify={notify} />}
          {tab === 'people' && <PeopleTab notify={notify} />}
          {tab === 'questions' && <QuestionsTab notify={notify} />}
          {tab === 'shadows' && <ShadowsTab notify={notify} />}
          {tab === 'draw' && <DrawLabels notify={notify} />}
          {tab === 'stickers' && <StickersTab notify={notify} />}
          {tab === 'sounds' && <SoundsTab notify={notify} />}
          {tab === 'settings' && <SettingsTab notify={notify} />}
        </main>
      </div>
      <Toast msg={toast} onDone={() => setToast(null)} />
    </Screen>
  )
}
