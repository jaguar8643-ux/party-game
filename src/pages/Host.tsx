import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import QRCode from 'qrcode'
import { Check, LayoutDashboard, Maximize, Settings2, Trash2, Volume2, X } from 'lucide-react'
import { AdminGate } from '../components/AdminGate'
import { ControlPanel, useHostActions } from '../components/ControlPanel'
import { DrawStage } from '../components/DrawStage'
import {
  Avatar, ConnBanner, Marquee, PLACE_STYLE, PhotoCycle, PhotoScatter, PlaceBadge, Screen, Spinner, Sticker, StickerProvider, TimerRing, Toast, celebrate, tilt, type Bg,
} from '../components/ui'
import { errMsg, rpc } from '../lib/api'
import { mediaUrl } from '../lib/media'
import { ensureImage, imagesReady } from '../lib/preload'
import { currentTier, revealFinished, secsLeft, type Tier } from '../lib/reveal'
import { sound } from '../lib/sound'
import { useRoomState, useTicker } from '../lib/useRoomState'

export default function Host() {
  const { code } = useParams()
  return <AdminGate>{code ? <HostScreen code={code} /> : <RoomPicker />}</AdminGate>
}

/* ------------------------------------------------------------ เลือก/สร้างห้อง */
function RoomPicker() {
  const nav = useNavigate()
  const [rooms, setRooms] = useState<any[] | null>(null)
  const [max, setMax] = useState<number | ''>('')
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => { rpc('admin_list_rooms').then(setRooms).catch((e) => setErr(errMsg(e))) }, [])
  const create = async () => {
    try { const r = await rpc('admin_create_room', { p_max: max === '' ? null : max }); nav(`/host/${r.code}`) } catch (e) { setErr(errMsg(e)) }
  }
  return (
    <Screen bg="sun" className="min-h-[100dvh] flex flex-col">
      <Marquee text="จอหลัก  HOST  PARTY GAME" />
      <div className="flex-1 p-6 grid place-items-center">
        <div className="w-full max-w-xl space-y-6">
          <h1 className="shout text-6xl text-center stamp" style={{ ['--r' as any]: '-2deg' }}>จอหลัก</h1>
          <div className="text-center"><Link to="/admin" className="btn px-4 py-2"><LayoutDashboard size={18} /> กลับหน้าหลังบ้าน</Link></div>
          <div className="card p-5 space-y-3">
            <div className="font-extrabold text-lg">สร้างห้องใหม่</div>
            <div className="flex gap-2 items-center">
              <input type="number" min={1} max={200} placeholder="ผู้เล่นสูงสุด (เว้นว่าง = ค่าเริ่มต้น)" value={max}
                onChange={(e) => setMax(e.target.value === '' ? '' : +e.target.value)} className="input flex-1" />
              <button onClick={create} className="btn btn-hot px-5 py-3 text-lg">สร้างห้อง</button>
            </div>
          </div>
          {err && <div className="tag w-full text-center" style={{ background: '#ff4d4d' }}>{err}</div>}
          <div className="card p-5 space-y-2" style={{ transform: 'rotate(.8deg)' }}>
            <div className="font-extrabold text-lg">ห้องล่าสุด</div>
            {!rooms ? <Spinner /> : rooms.length === 0 ? <div className="font-semibold">ยังไม่มีห้อง</div> :
              rooms.map((r) => (
                <div key={r.code + r.created_at} className="card-sm flex items-center gap-3 px-3 py-2" style={{ boxShadow: '2px 2px 0 #111' }}>
                  <b className="text-2xl tracking-widest italic">{r.code}</b>
                  <span className="text-sm font-semibold flex-1">{r.phase === 'ended' ? 'จบแล้ว' : r.phase} · {r.players} คน</span>
                  <button title="ลบห้อง" onClick={async () => {
                    if (!confirm(`ลบห้อง ${r.code} ทิ้งถาวร? (ผู้เล่นและผลโหวตของห้องนี้จะหายไป)`)) return
                    try { await rpc('admin_delete_room', { p_code: r.code }); setRooms(await rpc('admin_list_rooms')) } catch (e) { setErr(errMsg(e)) }
                  }} className="btn px-2 py-1"><Trash2 size={15} /></button>
                  {r.phase !== 'ended'
                    ? <Link to={`/host/${r.code}`} className="btn btn-hot px-3 py-1 text-sm">เปิดจอ</Link>
                    : <button onClick={async () => { try { await rpc('admin_reopen_room', { p_code: r.code }); nav(`/host/${r.code}`) } catch (e) { setErr(errMsg(e)) } }}
                        className="btn px-3 py-1 text-sm">เปิดใหม่</button>}
                </div>
              ))}
          </div>
          <div className="text-center"><Link to="/admin" className="btn px-4 py-2">ไปหน้าหลังบ้าน</Link></div>
        </div>
      </div>
    </Screen>
  )
}

/* ------------------------------------------------------------ จอหลัก */
function HostScreen({ code }: { code: string }) {
  const nav = useNavigate()
  const { state, notFound, online, refresh, now } = useRoomState(code, { host: true })
  const [toast, setToast] = useState<string | null>(null)
  const [panel, setPanel] = useState(true)
  const [soundOn, setSoundOn] = useState(sound.unlocked)
  const onError = useCallback((m: string) => setToast(m), [])
  const actions = useHostActions(state, code, refresh, onError)
  useTicker(150)

  // โหลดเสียง รูป และเสียงประจำตัวทุกคนไว้ล่วงหน้า → ตอนเฉลยทุกอย่างขึ้นพร้อมกันทันที
  useEffect(() => { sound.setCustom(state?.admin?.sounds) }, [state?.admin?.sounds])
  const mediaKey = JSON.stringify(state?.admin?.media ?? [])
  useEffect(() => {
    const media: any[] = state?.admin?.media ?? []
    media.forEach((m) => { ensureImage(mediaUrl(m.photo_path)); (m.extra_photos ?? []).forEach((x: string) => ensureImage(mediaUrl(x))) })
    sound.preload(media.map((m) => mediaUrl(m.voice_path)))
  }, [mediaKey])
  useEffect(() => { Object.values(state?.stickers ?? {}).flat().forEach((p: any) => ensureImage(mediaUrl(p))) }, [state?.stickers])
  // โจทย์เงา: โหลดรูปเฉลย/เสียงเฉลยไว้ก่อนด้วย
  useEffect(() => {
    actions.content.shadows.forEach((x: any) => {
      ensureImage(mediaUrl(x.photo_path)); (x.extra_photos ?? []).forEach((e: string) => ensureImage(mediaUrl(e)))
    })
    sound.preload(actions.content.shadows.map((x: any) => mediaUrl(x.voice_path)))
  }, [actions.content.shadows])

  const fx = useHostEffects(state, now)

  // ปิดโหวตอัตโนมัติเมื่อหมดเวลา หรือทุกคนที่ออนไลน์โหวตครบ
  const closing = useRef<string>('')
  useEffect(() => {
    if (!state || state.room.phase !== 'voting' || !state.round) return
    const r = state.round
    const onlineN = state.players.filter((p: any) => p.online).length
    const timeUp = secsLeft(r.deadline, now()) <= 0
    const allIn = onlineN > 0 && r.votes_count >= onlineN
    if ((timeUp || allIn) && closing.current !== r.id) {
      closing.current = r.id
      setTimeout(() => { void actions.run('admin_close_round') }, allIn && !timeUp ? 1200 : 300)
    }
  })

  // ปิดโหวตเลือกโหมดอัตโนมัติเมื่อหมดเวลา หรือทุกคนที่ออนไลน์โหวตครบ
  const finishingMode = useRef<string>('')
  useEffect(() => {
    const mv = state?.mode_vote
    if (!mv || state.room.phase !== 'lobby') return
    const onlineN = state.players.filter((p: any) => p.online).length
    const timeUp = secsLeft(mv.until, now()) <= 0
    const allIn = onlineN > 0 && mv.normal + mv.elim >= onlineN
    if ((timeUp || allIn) && finishingMode.current !== mv.until) {
      finishingMode.current = mv.until
      setTimeout(() => { void actions.finishMode() }, allIn && !timeUp ? 1200 : 300)
    }
  })

  // คีย์ลัด: Space/→ = ปุ่มหลัก, H = ซ่อนแผง, F = เต็มจอ, M = เปิดเสียง
  const primaryRef = useRef(actions.primary)
  primaryRef.current = actions.primary
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return
      if (e.code === 'Space' || e.code === 'ArrowRight') { e.preventDefault(); sound.unlock(); setSoundOn(true); primaryRef.current?.act() }
      if (e.key === 'h' || e.key === 'H') setPanel((p) => !p)
      if (e.key === 'f' || e.key === 'F') void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen())
      if (e.key === 'm' || e.key === 'M') { sound.unlock(); setSoundOn(true) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  if (notFound) return <Screen bg="cream" className="grid place-items-center min-h-[100dvh]"><div className="card p-8 text-center space-y-3"><div className="shout shout-hot text-4xl">ไม่เจอห้อง {code}</div><Link to="/host" className="btn px-4 py-2">กลับ</Link></div></Screen>
  if (!state) return <Screen className="grid place-items-center min-h-[100dvh]"><Spinner label="กำลังโหลดห้อง…" /></Screen>

  const kick = (p: any) => { if (confirm(`เอา ${p.name} ออกจากห้อง?`)) void actions.run('admin_kick', { p_player: p.id }) }
  const { bg, node, marquee } = stage(state, code, now(), kick)
  return (
    <StickerProvider value={state.stickers ?? null}>
      <Screen bg={bg} className="h-[100dvh] flex flex-col overflow-hidden">
        <ConnBanner online={online} />
        {fx.flashKey && <div key={fx.flashKey} className="flash" />}
        {marquee && <Marquee text={marquee} className="text-xl shrink-0" />}
        <div className="absolute top-14 right-3 z-40 flex gap-2">
          {!soundOn && <button onClick={() => { sound.unlock(); setSoundOn(true) }} className="btn btn-hot px-4 py-2 jelly"><Volume2 size={18} /> แตะเพื่อเปิดเสียง</button>}
          <Link to="/admin" className="btn px-3 py-2 text-sm" title="กลับไปหน้าหลังบ้าน"><LayoutDashboard size={18} /> หลังบ้าน</Link>
          <button onClick={() => void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen())} className="btn px-2.5 py-2" title="เต็มจอ [F]"><Maximize size={18} /></button>
          <button onClick={() => setPanel((p) => !p)} className="btn px-3 py-2 text-sm"><Settings2 size={18} /> {panel ? 'ซ่อนแผง [H]' : 'แผงควบคุม'}</button>
        </div>
        <div key={fx.shakeKey} className={`flex-1 min-h-0 relative overflow-hidden ${fx.shakeKey ? 'screen-shake' : ''}`}
          onClick={() => { if (!soundOn) { sound.unlock(); setSoundOn(true) } }}>
          {node}
        </div>
        {panel && (
          <div className="relative z-30 m-3 mt-0 card px-4 py-3 max-h-[55vh] overflow-y-auto no-scrollbar">
            <ControlPanel state={state} code={code} actions={actions} showAnswers={false} collapsible onDeleted={() => nav('/host')} />
          </div>
        )}
        <Toast msg={toast} onDone={() => setToast(null)} />
      </Screen>
    </StickerProvider>
  )
}

/** รูปของคนในขั้นที่เปิดแล้วโหลดเสร็จหรือยัง (ถ้ายัง จะค้างหน้านับถอยหลังไว้ก่อน ไม่ให้เสียงมาก่อนรูป) */
const tierReady = (tier: Tier) => tier.status === 'shown' && imagesReady((tier.people ?? []).map((p) => mediaUrl(p.photo_path)))

/* ------------------------------------------------------------ เสียง & เอฟเฟกต์ */
function useHostEffects(state: any, now: () => number) {
  const seen = useRef<Set<string> | null>(null)
  const lastPlayers = useRef(0)
  const [flashKey, setFlashKey] = useState<string | null>(null)
  const [shakeKey, setShakeKey] = useState<string>('')

  useEffect(() => {
    if (!state) return
    const t = now()
    const ev: { key: string; fire: () => void }[] = []
    const r = state.round
    const phase = state.room.phase

    if (phase === 'lobby' && state.players.length > lastPlayers.current && seen.current) ev.push({ key: `join:${state.players.length}`, fire: () => sound.play('join') })
    lastPlayers.current = state.players.length

    if (r) {
      if (phase === 'voting') {
        ev.push({ key: `start:${r.id}`, fire: () => { sound.stopAll(); sound.play('start') } })
        const left = Math.ceil(secsLeft(r.deadline, t))
        if (left <= 5 && left >= 1) ev.push({ key: `tick:${r.id}:${left}`, fire: () => sound.play('tick') })
      }
      if (r.closed) ev.push({ key: `closed:${r.id}`, fire: () => { sound.stopAll(); sound.play('timeup') } })
      const rv = r.reveal
      if (rv?.kind === 'most') {
        rv.tiers.forEach((tier: Tier, i: number) => {
          const drum = `drum${tier.place}`
          if (tier.status !== 'hidden') ev.push({ key: `tease:${r.id}:${i}`, fire: () => sound.play(drum, { loop: true }) })
          if (tier.status === 'countdown') {
            const s = Math.ceil(secsLeft(tier.show_at, t))
            if (s >= 1 && s <= 3) ev.push({ key: `cd:${r.id}:${i}:${s}`, fire: () => sound.play('countdown') })
          }
          // เสียงเปิด + เสียงประจำตัว + พลุ + จอสั่น ยิงในเฟรมเดียวกับที่รูปโผล่ (รอจนรูปโหลดเสร็จก่อน)
          if (tierReady(tier)) ev.push({
            key: `shown:${r.id}:${i}`,
            fire: () => {
              const lvl = Math.min(3, tier.place) as 1 | 2 | 3
              sound.stop(drum)
              const voices = (tier.people ?? []).map((p) => mediaUrl(p.voice_path)).filter(Boolean)
              sound.play(`reveal${lvl}`, { gain: voices.length ? 0.6 : 1 })
              voices.forEach((v, k) => sound.playUrl(v, k * 1800))
              celebrate(lvl)
              setShakeKey(`${r.id}:${i}`)
              if (tier.place <= 2) setFlashKey(`${r.id}:${i}`)
            },
          })
        })
      }
      if (rv?.kind === 'shadow') {
        if (rv.status !== 'hidden') ev.push({ key: `sdrum:${r.id}`, fire: () => sound.play('shadow_drum', { loop: true }) })
        if (rv.status === 'countdown') {
          const s = Math.ceil(secsLeft(rv.show_at, t))
          if (s >= 1 && s <= 3) ev.push({ key: `scd:${r.id}:${s}`, fire: () => sound.play('countdown') })
        }
        if (rv.status === 'shown' && imagesReady([mediaUrl(rv.answer?.photo_path)])) ev.push({
          key: `sshown:${r.id}`,
          fire: () => {
            sound.stop('shadow_drum')
            const v = mediaUrl(rv.answer?.voice_path)
            sound.play('shadow_reveal', { gain: v ? 0.6 : 1 })
            sound.playUrl(v)
            celebrate(2); setFlashKey(`s:${r.id}`); setShakeKey(`s:${r.id}`)
          },
        })
      }
    }
    if (phase === 'lobby' || phase === 'leaderboard' || phase === 'ended') ev.push({ key: `stop:${phase}:${r?.id}`, fire: () => sound.stopAll() })

    if (!seen.current) { seen.current = new Set(ev.map((e) => e.key)); return }   // โหลดหน้าใหม่: ไม่เล่นเอฟเฟกต์ย้อนหลัง
    for (const e of ev) if (!seen.current.has(e.key)) { seen.current.add(e.key); e.fire() }
  })
  return { flashKey, shakeKey }
}

/* ------------------------------------------------------------ ฉากต่าง ๆ */
function stage(state: any, code: string, t: number, kick: (p: any) => void): { bg: Bg; node: React.ReactNode; marquee?: string } {
  const { room, round } = state
  if (room.phase === 'ended') return { bg: 'cream', node: <Leaderboard state={state} ended />, marquee: 'จบเกมแล้ว  ขอบคุณทุกคน' }
  if (room.phase === 'leaderboard') return { bg: 'lime', node: <Leaderboard state={state} />, marquee: 'ตารางคะแนน  LEADERBOARD' }
  if (room.phase === 'lobby' && state.draw) return { bg: 'hot', node: <DrawStage state={state} t={t} />, marquee: 'สุ่มจับรางวัล  LUCKY DRAW  ใครจะได้ของขวัญ' }
  if (room.phase === 'lobby' && state.mode_vote) return { bg: 'bubble', node: <ModeVote state={state} t={t} />, marquee: 'เกม 1 จะเล่นแบบไหน  โหวตบนมือถือเลย' }
  if (room.phase === 'lobby' || !round) return { bg: 'sun', node: <Lobby state={state} code={code} kick={kick} />, marquee: `สแกน QR เข้าเกม  รหัสห้อง ${code}  PARTY GAME` }
  if (room.phase === 'voting') return { bg: round.game === 'shadow' ? 'sky' : 'hot', node: <Voting state={state} t={t} />, marquee: round.game === 'shadow' ? 'WHO IS THIS SHADOW?  เงานี้คือใคร' : 'WHO IS THE MOST?  โหวตเลย' }
  if (round.game === 'shadow') {
    const rv = round.reveal
    const ready = rv?.status === 'shown' && imagesReady([mediaUrl(rv.answer?.photo_path)])
    return { bg: ready ? 'sun' : rv?.status === 'countdown' || rv?.status === 'shown' ? 'night' : 'cream', node: <ShadowReveal state={state} t={t} ready={ready} /> }
  }
  const rv = round.reveal
  if (rv && !rv.no_votes && revealFinished(rv)) return { bg: 'sun', node: <FinalPodium state={state} />, marquee: round.prompt }
  const cur = currentTier(rv)
  let bg: Bg = 'cream'
  if (cur) {
    const tr = cur.tier
    if (tr.status === 'tease') bg = 'bubble'
    else if (tr.status === 'countdown' || !tierReady(tr)) bg = 'night'
    else bg = tr.place === 1 ? 'sun' : tr.place === 2 ? 'sky' : 'bubble'
  }
  return { bg, node: <MostReveal state={state} t={t} /> }
}

function Lobby({ state, code, kick }: any) {
  const url = `${window.location.origin}/join/${code}`
  const [qr, setQr] = useState('')
  useEffect(() => { void QRCode.toDataURL(url, { width: 520, margin: 1, color: { dark: '#111111', light: '#ffffff' } }).then(setQr) }, [url])
  return (
    <div className="h-full grid grid-cols-[auto_1fr] gap-10 items-center px-10 py-6">
      <div className="flex flex-col items-center gap-5 relative">
        <div className="card p-4 rise" style={{ ['--r' as any]: '-3deg' }}>{qr ? <img src={qr} className="w-[34vh] h-[34vh]" /> : <div className="w-[34vh] h-[34vh]" />}</div>
        <div className="card-sm px-4 py-1 font-bold" style={{ transform: 'rotate(2deg)' }}>{window.location.host}</div>
        <div className="text-center">
          <div className="tag text-xl">รหัสห้อง</div>
          <div className="shout shout-sun text-[7rem] leading-none tracking-[.12em] mt-1">{code}</div>
        </div>
        <Sticker cat="wait" seed={code + 'a'} size={130} className="absolute bottom-24 -right-20 bob" anim="" />
      </div>
      <div className="h-full flex flex-col min-h-0 pt-4">
        <div className="flex items-end gap-4 mb-5">
          <h2 className="shout text-6xl">ใครมาแล้วบ้าง</h2>
          <div className="tag text-3xl">{state.players.length}/{state.room.max_players}</div>
        </div>
        <div className="flex flex-wrap gap-3 content-start overflow-y-auto no-scrollbar p-3 -m-3 pb-6">
          {state.players.length === 0 && <div className="card px-6 py-4 text-3xl font-black italic wobble">รอเพื่อน ๆ เข้ามา…</div>}
          {state.players.map((p: any) => (
            <div key={p.id} className={`group relative chip pop-in pl-1.5 pr-4 py-1.5 text-2xl ${p.online ? '' : 'opacity-40'}`} style={{ ['--r' as any]: tilt(p.id, 4) }}>
              <Avatar name={p.name} size={40} style={{ borderWidth: 3, borderRadius: 999, boxShadow: 'none' }} />{p.name}
              <button onClick={() => kick(p)} title="เอาออกจากห้อง"
                className="absolute -top-2 -right-2 hidden group-hover:grid place-items-center w-7 h-7 rounded-full border-[3px] border-black bg-[#ff4d4d] text-white"><X size={14} strokeWidth={4} /></button>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

function Voting({ state, t }: any) {
  const r = state.round
  const left = secsLeft(r.deadline, t)
  const voters = new Set<string>(state.admin?.voters ?? [])
  const onlineN = state.players.filter((p: any) => p.online).length
  return (
    <div className="h-full flex flex-col items-center px-10 py-5 gap-4 relative">
      <div className="absolute left-8 top-6"><TimerRing left={left} total={r.time_limit} size={140} /></div>
      <Sticker cat="hype" seed={r.id} size={150} className="absolute right-8 bottom-28 wobble" anim="" />
      {r.game === 'shadow' ? (
        <div className="flex-1 min-h-0 flex flex-col items-center gap-4">
          <div className="shout text-6xl">{r.prompt}</div>
          <div className="card p-4 bob" style={{ ['--r' as any]: '-2deg' }}>
            <img src={mediaUrl(r.shadow_path)!} className={`${r.choices ? 'h-[30vh]' : 'h-[44vh]'} max-w-[55vw] object-contain`} draggable={false} />
          </div>
          {r.choices && <ChoiceTiles choices={r.choices} />}
        </div>
      ) : (
        <div className="flex-1 grid place-items-center">
          {r.elim && (
            <div className="flex flex-wrap items-center justify-center gap-2 max-w-[80vw]">
              <span className="tag text-2xl" style={{ background: '#ff7ac6', color: '#111' }}>โหมดตัดคนชนะ</span>
              {(r.excluded ?? []).length > 0 && <span className="chip text-xl">ห้ามโหวต: {state.people.filter((p: any) => r.excluded.includes(p.id)).map((p: any) => p.name).join(', ')}</span>}
            </div>
          )}
          <div key={r.id} className="card px-12 py-10 max-w-[78vw] pop-in" style={{ ['--r' as any]: '-1.5deg' }}>
            <div className="text-[clamp(3rem,6vw,6.5rem)] font-black italic text-center leading-tight">{r.prompt}</div>
          </div>
        </div>
      )}
      <div className="tag text-3xl">ส่งแล้ว {r.votes_count} / {onlineN} คน</div>
      <div className="flex flex-wrap justify-center gap-2 max-w-[92vw]">
        {state.players.map((p: any) => (
          <span key={p.id} className="chip text-lg transition-all" style={voters.has(p.id) ? { background: '#2bd67b', transform: 'rotate(-3deg) scale(1.06)' } : { opacity: .55 }}>
            {voters.has(p.id) && <Check size={16} strokeWidth={4} />}{p.name}
          </span>
        ))}
      </div>
    </div>
  )
}

function ModeVote({ state, t }: any) {
  const mv = state.mode_vote
  const left = secsLeft(mv.until, t)
  const total = mv.normal + mv.elim
  const onlineN = state.players.filter((p: any) => p.online).length
  const tie = left <= 0 && mv.normal === mv.elim
  const opts = [
    { title: 'โหวตได้ทุกคน', sub: 'คนที่ชนะแล้ว ยังโดนโหวตได้อีก', n: mv.normal, color: '#ffd23f' },
    { title: 'ชนะแล้วหายไป', sub: 'ได้อันดับ 1 แล้ว โหวตซ้ำไม่ได้', n: mv.elim, color: '#ff7ac6' },
  ]
  return (
    <div className="h-full flex flex-col items-center justify-center px-10 py-6 gap-8 relative">
      <div className="absolute left-8 top-6"><TimerRing left={left} total={15} size={130} /></div>
      <div className="card px-10 py-6 pop-in" style={{ ['--r' as any]: '-1.5deg' }}>
        <div className="text-[clamp(2.5rem,5vw,5rem)] font-black italic text-center leading-tight">เกม 1 จะเล่นแบบไหน?</div>
      </div>
      <div className="grid grid-cols-2 gap-8 w-full max-w-[80vw]">
        {opts.map((o, i) => (
          <div key={i} className="card p-6 flex flex-col gap-3" style={{ background: o.color, ['--r' as any]: i ? '1.5deg' : '-1.5deg', transform: `rotate(${i ? 1.5 : -1.5}deg)` }}>
            <div className="text-5xl font-black">{o.title}</div>
            <div className="text-2xl font-bold opacity-80">{o.sub}</div>
            <div className="h-8 rounded-full border-4 border-black bg-white overflow-hidden">
              <div className="h-full bg-black transition-all duration-500" style={{ width: `${total ? (o.n / total) * 100 : 0}%` }} />
            </div>
            <div className="text-4xl font-black">{o.n} โหวต</div>
          </div>
        ))}
      </div>
      {tie
        ? <div className="tag text-4xl stamp" style={{ background: '#ff4d4d' }}>เสมอกัน! Host เลือกให้</div>
        : <div className="tag text-3xl">โหวตแล้ว {total} / {onlineN} คน</div>}
    </div>
  )
}

function QCard({ size, shaking }: { size: string; shaking?: string }) {
  return <div className={`card grid place-items-center ${shaking ?? ''}`} style={{ width: size, height: size }}><span className="qmark font-black italic" style={{ fontSize: `calc(${size} * 0.62)` }}>?</span></div>
}

function MostReveal({ state, t }: any) {
  const r = state.round
  const rv = r.reveal
  if (!rv) return null
  if (rv.no_votes) return <Center><Sticker cat="fail" seed={r.id} size={260} /><div className="shout shout-hot text-7xl">ไม่มีใครโหวตข้อนี้เลย!</div></Center>
  const cur = currentTier(rv)
  const done: Tier[] = rv.tiers.filter((x: Tier, i: number) => x.status === 'shown' && i !== cur?.index)
  return (
    <div className="h-full flex flex-col items-center px-10 py-5 relative">
      <div className="card-sm px-5 py-1.5 text-2xl font-extrabold text-center max-w-[80vw] relative z-10">{r.prompt}</div>
      <div className="flex-1 w-full grid place-items-center">
        {!cur ? (
          <div className="text-center space-y-6 rise">
            <Sticker cat="hype" seed={r.id + 'closed'} size={230} />
            <div className="shout shout-sun text-8xl">ปิดโหวตแล้ว!</div>
            <div className="tag text-3xl">รวม {rv.total_votes} โหวต · พร้อมเฉลย…</div>
          </div>
        ) : <TierStage key={cur.index} tier={cur.tier} t={t} seed={r.id + cur.index} elim={!!r.elim} />}
      </div>
      {done.length > 0 && (
        <div className="flex gap-3 relative z-10">
          {done.map((d) => (
            <div key={d.place} className="chip text-2xl pl-1"><PlaceBadge place={d.place} size={38} />{d.people?.map((p) => p.name).join(', ')} · {d.votes}</div>
          ))}
        </div>
      )}
    </div>
  )
}

function TierStage({ tier, t, seed, elim = false }: { tier: Tier; t: number; seed: string; elim?: boolean }) {
  const st = PLACE_STYLE[tier.place] ?? PLACE_STYLE[3]
  const n = Math.max(1, tier.size)
  const card = n === 1 ? 'min(340px, 36vh)' : n === 2 ? 'min(280px, 32vh)' : n <= 4 ? 'min(220px, 26vh)' : 'min(160px, 20vh)'
  const ready = tierReady(tier)
  if (!ready) {
    const s = Math.ceil(secsLeft(tier.show_at, t))
    const counting = tier.status !== 'tease'
    return (
      <div className="relative flex flex-col items-center gap-8">
        <div className="shout text-7xl rise">{st.label} คือ…</div>
        <div className="relative flex gap-6 flex-wrap justify-center">
          {Array.from({ length: n }).map((_, i) => <QCard key={i} size={card} shaking={counting ? 'shake-hard' : tier.place <= 2 ? 'shake' : 'wobble'} />)}
        </div>
        {n > 1 && <div className="tag text-4xl stamp" style={{ background: '#ff4d4d' }}>เสมอกัน {n} คน!</div>}
        {!counting && <>
          <Sticker cat="hype" seed={seed + 'l'} size={170} className="absolute -left-56 top-10" />
          <Sticker cat="hype" seed={seed + 'r'} size={170} className="absolute -right-56 bottom-0" />
        </>}
        {counting && <div className="absolute inset-0 grid place-items-center pointer-events-none">
          <div key={s} className="shout shout-sun text-[18rem] count-zoom">{s > 0 ? s : '!'}</div>
        </div>}
      </div>
    )
  }
  const big = tier.place === 1
  const extras = (tier.people ?? []).flatMap((p) => (p.extra_photos ?? []).map((x) => mediaUrl(x)))
  return (
    <>
      <div className={`sunburst ${big ? 'fast' : ''}`} style={{ ['--c1' as any]: st.burst[0], ['--c2' as any]: st.burst[1] }} />
      <PhotoScatter urls={extras} seed={seed} />
      <div className="relative flex flex-col items-center gap-5">
        <div className="flex items-center gap-3 stamp" style={{ ['--r' as any]: '-3deg' }}>
          <PlaceBadge place={tier.place} size={110} /><span className={`shout ${st.shout} text-8xl`}>{st.label}</span>
        </div>
        <div className="flex gap-10 flex-wrap justify-center">
          {tier.people?.map((p, i) => (
            <div key={p.id} className="flex flex-col items-center gap-4 slap" style={{ ['--r' as any]: tilt(p.id, 5), animationDelay: `${i * 0.12}s` }}>
              <PhotoCycle name={p.name} urls={[mediaUrl(p.photo_path), ...(p.extra_photos ?? []).map((x) => mediaUrl(x))]} size={card} style={{ borderWidth: 6, boxShadow: '10px 10px 0 #111', borderRadius: 26 }} />
              <div className="card-sm px-5 py-1 text-[min(3.6rem,7vh)] font-black italic leading-tight">{p.name}</div>
            </div>
          ))}
        </div>
        <div className="tag text-4xl stamp" style={{ animationDelay: '.35s' }}>{tier.votes} โหวต</div>
        {elim && tier.place === 1 && <div className="tag text-3xl stamp" style={{ background: '#ff4d4d', animationDelay: '1s' }}>ถูกตัด! โหวตไม่ได้แล้วในรอบหน้า</div>}
        {extras.length < 3 && <Sticker cat="win" seed={seed + 'w1'} size={200} className="absolute -left-64 top-6" />}
        {extras.length < 2 && <Sticker cat="win" seed={seed + 'w2'} size={180} className="absolute -right-60 bottom-10" style={{ animationDelay: '.2s' }} />}
      </div>
    </>
  )
}

function FinalPodium({ state }: any) {
  const tiers: Tier[] = state.round.reveal.tiers
  const by = (p: number) => tiers.find((x) => x.place === p)
  const h: Record<number, string> = { 1: 'h-[24vh]', 2: 'h-[17vh]', 3: 'h-[12vh]' }
  return (
    <div className="h-full flex items-end justify-center gap-6 px-10 pb-0 pt-6 relative">
      <Sticker cat="win" seed={state.round.id + 'pod'} size={190} className="absolute left-10 top-8" />
      {[2, 1, 3].map((place) => {
        const tier = by(place), st = PLACE_STYLE[place]
        return (
          <div key={place} className="flex-1 max-w-[26rem] flex flex-col items-center gap-3 rise" style={{ animationDelay: `${(3 - place) * 0.15}s` }}>
            {tier ? <>
              <div className="flex gap-2 flex-wrap justify-center">
                {tier.people?.map((p) => <Avatar key={p.id} name={p.name} url={mediaUrl(p.photo_path)} size={place === 1 ? 'min(150px,18vh)' : 'min(115px,14vh)'} style={{ transform: `rotate(${tilt(p.id, 5)})` }} />)}
              </div>
              <div className="card-sm px-4 py-1 text-3xl font-black italic text-center">{tier.people?.map((p) => p.name).join(' & ')}</div>
              <div className="tag text-xl">{tier.votes} โหวต</div>
            </> : <div className="font-black text-2xl">-</div>}
            <div className={`w-full ${h[place]} border-4 border-black border-b-0 rounded-t-2xl grid place-items-start justify-center pt-3`} style={{ background: st.color, boxShadow: '8px 0 0 #111' }}>
              <PlaceBadge place={place} size={90} />
            </div>
          </div>
        )
      })}
    </div>
  )
}

function ShadowReveal({ state, t, ready }: any) {
  const r = state.round
  const rv = r.reveal
  const status = rv?.status ?? 'hidden'
  if (ready && r.choices) {
    const a = rv.answer
    return (
      <div className="h-full flex items-center justify-center gap-12 px-10 relative">
        <div className="sunburst fast" />
        <PhotoScatter urls={(a.extra_photos ?? []).map((x: string) => mediaUrl(x))} seed={r.id} delay={1.1} />
        <div className="relative flex flex-col items-center gap-3 z-10 h-full w-[44vw] py-5 min-h-0">
          <div className="tag text-3xl shrink-0">เฉลย!</div>
          <div className="unshadow flex-1 min-h-0 w-full"><PhotoCycle name={a.name} urls={[mediaUrl(a.photo_path), ...(a.extra_photos ?? []).map((x: string) => mediaUrl(x))]} ms={1700} size="min(340px, 38vh)" fit={{ w: '100%', h: '100%' }} style={{ borderWidth: 6, boxShadow: '12px 12px 0 #111', borderRadius: 28 }} /></div>
          <div className="shrink-0 shout shout-sun text-[min(4.5rem,8vh)] stamp text-center max-w-[44vw] leading-tight" style={{ animationDelay: '.45s' }}>{a.name}</div>
        </div>
        <div className="relative z-10 w-[40vw] max-w-[44rem] space-y-3 pop-in" style={{ animationDelay: '.7s' }}>
          <ChoiceTiles choices={r.choices} counts={rv.choice_counts} correct={rv.correct_choice} />
          <div className="chip text-2xl"><Check strokeWidth={4} /> ตอบถูก {rv.correct_count} / {rv.total_votes} คน</div>
        </div>
      </div>
    )
  }
  if (ready) {
    const a = rv.answer
    return (
      <div className="h-full flex flex-col items-center justify-center gap-4 relative py-5 min-h-0">
        <div className="sunburst fast" />
        <div className="relative tag text-3xl shrink-0">เงานี้คือ…</div>
        <PhotoScatter urls={(a.extra_photos ?? []).map((x: string) => mediaUrl(x))} seed={r.id} delay={1.1} />
        <div className="relative unshadow flex-1 min-h-0 w-[70vw]"><PhotoCycle name={a.name} urls={[mediaUrl(a.photo_path), ...(a.extra_photos ?? []).map((x: string) => mediaUrl(x))]} ms={1700} size="min(380px, 40vh)" fit={{ w: '100%', h: '100%' }} style={{ borderWidth: 6, boxShadow: '12px 12px 0 #111', borderRadius: 28 }} /></div>
        <div className="relative shrink-0 shout shout-sun text-[min(6rem,10vh)] stamp" style={{ animationDelay: '.45s' }}>{a.name}</div>
        <div className="relative shrink-0 chip text-3xl pop-in" style={{ animationDelay: '.8s' }}><Check strokeWidth={4} /> ตอบถูก {rv.correct_count} / {rv.total_votes} คน</div>
        {!(a.extra_photos?.length) && <>
          <Sticker cat="win" seed={r.id + 's1'} size={210} className="absolute left-14 top-16" />
          <Sticker cat="win" seed={r.id + 's2'} size={190} className="absolute right-14 bottom-16" style={{ animationDelay: '.25s' }} />
        </>}
      </div>
    )
  }
  const s = Math.ceil(secsLeft(rv?.show_at, t))
  const counting = status !== 'hidden'
  return (
    <div className="h-full flex flex-col items-center justify-center gap-6 relative">
      <div className={`shout ${counting ? 'shout-sun' : 'shout-hot'} text-7xl`}>{counting ? 'เฉลย!' : r.choices ? 'หมดเวลา! อะไรกันนะ?' : 'หมดเวลา! ใครกันนะ?'}</div>
      <div className={`card p-4 ${counting ? 'shake-hard' : 'bob'}`} style={{ ['--r' as any]: '2deg' }}>
        <img src={mediaUrl(r.shadow_path)!} className={`${r.choices ? 'h-[36vh]' : 'h-[50vh]'} max-w-[60vw] object-contain`} draggable={false} />
      </div>
      <div className="tag text-2xl">ส่งคำตอบ {rv?.total_votes ?? r.votes_count} คน</div>
      {!counting && <Sticker cat="hype" seed={r.id + 'h'} size={200} className="absolute right-16 top-16" />}
      {counting && <div className="absolute inset-0 grid place-items-center pointer-events-none">
        <div key={s} className="shout shout-sun text-[18rem] count-zoom">{s > 0 ? s : '!'}</div>
      </div>}
    </div>
  )
}

function Leaderboard({ state, ended }: any) {
  const rows: any[] = state.leaderboard ?? []
  const max = Math.max(1, ...rows.map((r) => r.score))
  const colors = ['#ffd23f', '#4de1ff', '#ff7ac6', '#fff']
  return (
    <div className="h-full flex flex-col items-center px-10 py-5 gap-5 relative">
      <div className="shout shout-sun text-7xl stamp" style={{ ['--r' as any]: '-2deg' }}>{ended ? 'จบเกม! ขอบคุณทุกคน' : 'ตารางคะแนน'}</div>
      {ended && <Sticker cat="win" seed={state.room.id + 'end'} size={200} className="absolute right-14 top-6" />}
      <div className="w-full max-w-5xl space-y-[1.2vh]">
        {rows.length === 0 && <div className="card p-4 text-center text-2xl font-bold">ยังไม่มีคะแนน</div>}
        {rows.map((r, i) => (
          <div key={i} className="relative card-sm overflow-hidden rise" style={{ height: 'min(4rem, 6.3vh)', animationDelay: `${i * 0.08}s`, ['--r' as any]: i % 2 ? '.6deg' : '-.6deg' }}>
            <div className="absolute inset-y-0 left-0 bar-grow border-r-4 border-black" style={{ width: `${(r.score / max) * 100}%`, background: colors[Math.min(i, 3)], animationDelay: `${0.2 + i * 0.08}s` }} />
            <div className="relative h-full flex items-center justify-between px-4 text-[min(1.875rem,3.6vh)] font-black italic">
              <span className="flex items-center gap-3">{i < 3 ? <PlaceBadge place={i + 1} size={46} /> : <span className="w-[46px] text-center">{i + 1}</span>}{r.name}</span><span>{r.score}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function Center({ children }: { children: React.ReactNode }) {
  return <div className="h-full flex flex-col items-center justify-center gap-6 text-center">{children}</div>
}

const TILE_COLORS = ['#ff4d4d', '#3d7bff', '#ffd23f', '#2bd67b', '#ff7ac6', '#111111']
/** ตัวเลือกของโจทย์เงา (ตอนโหวต: แค่ตัวเลือก / ตอนเฉลย: จำนวนคนตอบ + ไฮไลต์ข้อถูก) */
function ChoiceTiles({ choices, counts, correct }: { choices: string[]; counts?: number[]; correct?: number }) {
  const max = Math.max(1, ...(counts ?? [0]))
  const reveal = counts != null
  return (
    <div className={`grid gap-3 ${reveal ? 'grid-cols-1' : choices.length > 3 ? 'grid-cols-2' : 'grid-cols-1 sm:grid-cols-3'} w-full max-w-5xl`}>
      {choices.map((c, i) => {
        const ok = reveal && i === correct
        const light = TILE_COLORS[i % TILE_COLORS.length] === '#ffd23f'
        return (
          <div key={i} className="card-sm relative overflow-hidden flex items-center gap-3 px-3 py-2"
            style={{ background: reveal ? '#fff' : TILE_COLORS[i % TILE_COLORS.length], color: reveal || light ? '#111' : '#fff', opacity: reveal && !ok ? .55 : 1,
              transform: ok ? 'scale(1.05) rotate(-1deg)' : undefined, boxShadow: ok ? '6px 6px 0 #111' : undefined }}>
            {reveal && <div className="absolute inset-y-0 left-0 bar-grow" style={{ width: `${((counts![i] ?? 0) / max) * 100}%`, background: ok ? '#2bd67b' : '#ddd', animationDelay: `${0.8 + i * 0.1}s` }} />}
            <span className="relative w-10 h-10 shrink-0 grid place-items-center rounded-lg border-[3px] border-black bg-white text-black font-black text-xl">{ok ? <Check strokeWidth={4} /> : 'ABCDEF'[i]}</span>
            <span className="relative flex-1 text-[min(2rem,3.6vh)] font-extrabold leading-tight">{c}</span>
            {reveal && <span className="relative text-[min(2rem,3.6vh)] font-black">{counts![i] ?? 0}</span>}
          </div>
        )
      })}
    </div>
  )
}
