import { useEffect, useState, type ReactNode } from 'react'
import { supabase } from '../lib/supabase'
import { errMsg, rpc } from '../lib/api'
import { Lock, ShieldX } from 'lucide-react'
import { Screen, Spinner } from './ui'

/** หน้าที่ต้องเป็นแอดมิน (จอหลัก / หลังบ้าน) */
export function AdminGate({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<'loading' | 'login' | 'notadmin' | 'ok'>('loading')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [who, setWho] = useState('')

  const check = async () => {
    const { data } = await supabase.auth.getSession()
    const u = data.session?.user
    if (!u || u.is_anonymous) { setStatus('login'); return }
    setWho(u.email ?? '')
    try {
      const w = await rpc('whoami')
      setStatus(w.is_admin ? 'ok' : 'notadmin')
    } catch (e) { setErr(errMsg(e)); setStatus('login') }
  }
  useEffect(() => { void check() }, [])

  const login = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null)
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    setBusy(false)
    if (error) { setErr(errMsg(error)); return }
    await check()
  }
  const logout = async () => { await supabase.auth.signOut(); setStatus('login') }

  if (status === 'ok') return <>{children}</>
  return (
    <Screen bg="sky" className="grid place-items-center p-6 min-h-[100dvh]">
      {status === 'loading' && <Spinner />}
      {status === 'login' && (
        <form onSubmit={login} className="card p-7 w-full max-w-sm space-y-4 rise" style={{ ['--r' as any]: '-1.5deg' }}>
          <div className="text-center"><div className="inline-grid place-items-center w-16 h-16 card-sm" style={{ background: '#ffd23f' }}><Lock size={32} strokeWidth={2.5} /></div><h1 className="shout shout-sun text-4xl mt-3">แอดมิน</h1></div>
          <input type="email" required autoComplete="username" placeholder="อีเมล" value={email} onChange={(e) => setEmail(e.target.value)}
            className="input w-full" />
          <input type="password" required autoComplete="current-password" placeholder="รหัสผ่าน" value={password} onChange={(e) => setPassword(e.target.value)}
            className="input w-full" />
          {err && <div className="tag w-full text-center" style={{ background: '#ff4d4d' }}>{err}</div>}
          <button disabled={busy} className="btn btn-hot w-full py-3 text-lg">{busy ? 'กำลังเข้า…' : 'เข้าสู่ระบบ'}</button>
        </form>
      )}
      {status === 'notadmin' && (
        <div className="card p-8 max-w-lg space-y-4 text-center">
          <ShieldX size={56} className="mx-auto" />
          <h1 className="text-xl font-bold">บัญชี {who} ยังไม่ใช่แอดมิน</h1>
          <p className="text-sm font-semibold">ไปที่ Supabase → SQL Editor แล้วรันคำสั่งนี้ (เปลี่ยนอีเมลให้ตรง)</p>
          <pre className="bg-black text-[#ffd23f] rounded-xl p-3 text-left text-xs overflow-x-auto">{`insert into public.admins (user_id)
select id from auth.users where email = '${who}';`}</pre>
          <div className="flex gap-3 justify-center">
            <button onClick={check} className="btn btn-lime px-5 py-2">ตรวจอีกครั้ง</button>
            <button onClick={logout} className="btn px-5 py-2">ออกจากระบบ</button>
          </div>
        </div>
      )}
    </Screen>
  )
}
