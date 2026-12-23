import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { configured } from './lib/supabase'
import Home from './pages/Home'
import Player from './pages/Player'
import { lazy, Suspense } from 'react'
import { Screen, Spinner } from './components/ui'

// โหลดหน้าจอหลัก/หลังบ้านเฉพาะตอนใช้ → มือถือผู้เล่นโหลดเร็วขึ้น
const Host = lazy(() => import('./pages/Host'))
const Admin = lazy(() => import('./pages/Admin'))
const Draw = lazy(() => import('./pages/Draw'))

function NotConfigured() {
  return (
    <Screen bg="cream" className="grid place-items-center p-6 min-h-[100dvh]">
      <div className="card p-8 max-w-lg text-center space-y-3">
        <h1 className="shout shout-hot text-4xl">ยังไม่ได้เชื่อมต่อ Supabase</h1>
        <p className="font-semibold">ตั้งค่า <code className="tag">VITE_SUPABASE_URL</code> และ <code className="tag">VITE_SUPABASE_ANON_KEY</code> ในไฟล์ .env (ตอนพัฒนา) หรือใน Cloudflare Pages → Settings → Environment variables แล้ว deploy ใหม่ ดูขั้นตอนใน README</p>
      </div>
    </Screen>
  )
}

export default function App() {
  if (!configured) return <NotConfigured />
  return (
    <BrowserRouter>
      <Suspense fallback={<Screen className="grid place-items-center min-h-[100dvh]"><Spinner /></Screen>}>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/join/:code" element={<Player />} />
        <Route path="/host" element={<Host />} />
        <Route path="/host/:code" element={<Host />} />
        <Route path="/admin" element={<Admin />} />
        <Route path="/draw" element={<Draw />} />
        <Route path="*" element={<Home />} />
      </Routes>
      </Suspense>
    </BrowserRouter>
  )
}
