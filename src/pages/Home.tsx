import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { Marquee, Screen, Sticker } from '../components/ui'

export default function Home() {
  const nav = useNavigate()
  const [code, setCode] = useState('')
  const go = () => { const c = code.replace(/\D/g, ''); if (c.length === 4) nav(`/join/${c}`) }
  return (
    <Screen bg="sun" className="min-h-[100dvh] flex flex-col">
      <Marquee text="PARTY GAME  ใส่รหัสห้องจากจอใหญ่" />
      <div className="flex-1 flex flex-col items-center justify-center p-6 gap-7">
        <div className="text-center relative">
          <Sticker cat="wait" seed="home" size={130} className="absolute -top-16 -right-10" />
          <h1 className="shout text-7xl sm:text-8xl stamp" style={{ ['--r' as any]: '-3deg' }}>PARTY<br /><span className="shout-hot">GAME</span></h1>
        </div>
        <div className="card p-5 w-full max-w-xs space-y-4 rise" style={{ ['--r' as any]: '1.5deg' }}>
          <div className="font-extrabold text-center">รหัสห้อง 4 หลัก</div>
          <input inputMode="numeric" autoFocus maxLength={4} value={code} placeholder="0000"
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} onKeyDown={(e) => e.key === 'Enter' && go()}
            className="input w-full text-center text-5xl font-black tracking-[.35em] py-3" />
          <button onClick={go} disabled={code.length !== 4} className="btn btn-hot w-full py-4 text-2xl">เข้าเกม <ArrowRight strokeWidth={3} /></button>
        </div>
        <div className="flex gap-3 text-sm font-bold">
          <Link to="/host" className="btn px-3 py-1.5">จอหลัก</Link>
          <Link to="/admin" className="btn px-3 py-1.5">หลังบ้าน</Link>
        </div>
      </div>
    </Screen>
  )
}
