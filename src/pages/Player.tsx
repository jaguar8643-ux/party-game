import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Check, Clock, Dices, LogOut, Search, X } from 'lucide-react'
import { ensurePlayerSession } from '../lib/supabase'
import { errMsg, rpc, setReauthHandler } from '../lib/api'
import { useRoomState, useTicker } from '../lib/useRoomState'
import { mediaUrl } from '../lib/media'
import { ensureImage, imagesReady } from '../lib/preload'
import { currentTier, revealFinished, secsLeft, type Tier } from '../lib/reveal'
import {
  Avatar, ConnBanner, Marquee, PLACE_STYLE, PhotoCycle, PlaceBadge, Screen, Spinner, Sticker, StickerProvider, TimerRing, Toast, tilt, type Bg,
} from '../components/ui'

const vibrate = (p: number | number[]) => { try { navigator.vibrate?.(p) } catch { /* */ } }
const BTN_COLORS = ['btn-hot', 'btn-sky', 'btn-lime', 'btn-bubble', 'btn-sun']
export const CHOICE_COLORS = ['btn-hot', 'btn-sky', 'btn-sun', 'btn-lime', 'btn-bubble', 'btn-ink']

export default function Player() {
  const { code = '' } = useParams()
  const [auth, setAuth] = useState<'loading' | 'ok' | string>('loading')
  const [toast, setToast] = useState<string | null>(null)
  const signIn = () => { setAuth('loading'); ensurePlayerSession().then(() => setAuth('ok')).catch((e) => setAuth(errMsg(e))) }
  useEffect(signIn, [])
  useEffect(() => { setReauthHandler(() => ensurePlayerSession(true)); return () => setReauthHandler(null) }, [])
  const { state, notFound, online, refresh, now } = useRoomState(code, { enabled: auth === 'ok' })
  useTicker(250)

  // โหลดสติกเกอร์ไว้ก่อน จะได้แปะทันที
  useEffect(() => { Object.values(state?.stickers ?? {}).flat().forEach((p: any) => ensureImage(mediaUrl(p))) }, [state?.stickers])

  let bg: Bg = 'sun'
  let body: React.ReactNode
  if (auth === 'loading') body = <Center><Spinner label="กำลังเชื่อมต่อ…" /></Center>
  else if (auth !== 'ok') body = (
    <Center><X size={64} strokeWidth={3} /><p className="text-lg font-bold">{auth}</p>
      <button onClick={signIn} className="btn btn-hot px-6 py-3 text-lg">ลองใหม่</button></Center>
  )
  else if (notFound) { bg = 'cream'; body = (
    <Center>
      <Sticker cat="fail" seed={code} size={180} />
      <h2 className="shout shout-hot text-4xl">ไม่เจอห้อง {code}</h2>
      <p className="font-semibold">ห้องอาจปิดไปแล้ว หรือรหัสผิด</p>
      <Link to="/" className="btn btn-sun px-6 py-3 text-lg">ใส่รหัสใหม่</Link>
    </Center>
  ) }
  else if (!state) body = <Center><Spinner label="กำลังเข้าห้อง…" /></Center>
  else if (state.room.phase === 'ended') { bg = 'cream'; body = <Ended state={state} /> }
  else if (!state.me) { bg = 'sun'; body = <JoinPicker state={state} code={code} refresh={refresh} onError={setToast} /> }
  else { const v = inGame(state, code, refresh, now(), setToast); bg = v.bg; body = v.node }

  return (
    <StickerProvider value={state?.stickers ?? null}>
      <Screen bg={bg} className="min-h-[100dvh] overflow-x-hidden">
        <ConnBanner online={online} />
        {body}
        <Toast msg={toast} onDone={() => setToast(null)} />
      </Screen>
    </StickerProvider>
  )
}

function Center({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <div className={`min-h-[100dvh] flex flex-col items-center justify-center gap-5 p-6 text-center ${className}`}>{children}</div>
}

/* ------------------------------------------------------------------ เลือกชื่อ */
function JoinPicker({ state, code, refresh, onError }: any) {
  const [pick, setPick] = useState<any>(null)
  const [custom, setCustom] = useState(false)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [q, setQ] = useState('')
  const people = state.people as any[]
  const list = q ? people.filter((p) => p.name.toLowerCase().includes(q.toLowerCase())) : people
  const full = state.players.length >= state.room.max_players

  const join = async (personId: string | null) => {
    setBusy(true)
    try { await rpc('join_room', { p_code: code, p_person_id: personId, p_name: personId ? null : name }); vibrate(60); await refresh() }
    catch (e) { onError(errMsg(e)); await refresh() } finally { setBusy(false); setPick(null) }
  }

  return (
    <div className="min-h-[100dvh] flex flex-col">
      <Marquee text={`ห้อง ${code}  เลือกชื่อตัวเอง`} />
      <div className="p-4 pb-24 max-w-xl mx-auto w-full">
        <div className="text-center py-5 rise">
          <h1 className="shout text-5xl" style={{ ['--r' as any]: '-2deg', transform: 'rotate(-2deg)' }}>นายคือใคร?</h1>
          <p className="font-semibold mt-3">แตะชื่อตัวเองเพื่อเข้าเกม</p>
        </div>
        {full && <div className="card-sm p-3 text-center font-bold mb-3" style={{ background: '#ff4d4d', color: '#fff' }}>ห้องเต็มแล้ว ({state.room.max_players} คน)</div>}
        {people.length > 12 && (
          <div className="relative mb-4"><Search className="absolute left-3 top-1/2 -translate-y-1/2" size={20} />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ค้นหาชื่อ" className="input w-full pl-10" /></div>
        )}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {list.map((p, i) => (
            <button key={p.id} disabled={p.taken || busy} onClick={() => setPick(p)}
              className={`btn ${p.taken ? '' : BTN_COLORS[i % BTN_COLORS.length]} py-4 px-2 text-lg rise ${p.taken ? 'line-through' : ''}`}
              style={{ animationDelay: `${Math.min(i, 20) * 25}ms`, ['--r' as any]: tilt(p.name, 2) }}>
              {p.name}
            </button>
          ))}
        </div>
        <div className="mt-8 text-center">
          {!custom ? <button onClick={() => setCustom(true)} className="font-bold underline underline-offset-4">ไม่มีชื่อในรายการ? พิมพ์ชื่อเอง</button> : (
            <div className="card p-4 space-y-3">
              <input autoFocus maxLength={24} value={name} onChange={(e) => setName(e.target.value)} placeholder="ชื่อเล่นของนาย" className="input w-full text-center text-xl" />
              <button disabled={!name.trim() || busy} onClick={() => join(null)} className="btn btn-hot w-full py-3 text-lg">เข้าเกม</button>
            </div>
          )}
        </div>
      </div>
      {pick && (
        <Sheet onClose={() => setPick(null)}>
          <div className="font-bold">ยืนยันว่านายคือ</div>
          <div className="shout shout-sun text-5xl py-2">{pick.name}</div>
          <div className="grid grid-cols-2 gap-3">
            <button onClick={() => setPick(null)} className="btn py-3">ไม่ใช่</button>
            <button disabled={busy} onClick={() => join(pick.id)} className="btn btn-lime py-3 text-lg">ใช่ เข้าเกม!</button>
          </div>
        </Sheet>
      )}
    </div>
  )
}

function Sheet({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 bg-black/50 grid place-items-end sm:place-items-center p-4" onClick={onClose}>
      <div className="card p-6 w-full max-w-sm text-center space-y-3 pop-in" onClick={(e) => e.stopPropagation()}>{children}</div>
    </div>
  )
}

/* ------------------------------------------------------------------ ในเกม */
function inGame(state: any, code: string, refresh: () => Promise<void>, t: number, onError: (m: string) => void): { bg: Bg; node: React.ReactNode } {
  const { room, round, me } = state
  if (room.phase === 'leaderboard') return { bg: 'cream', node: <Leader state={state} /> }
  if (room.phase === 'lobby' && state.draw) return { bg: 'hot', node: <DrawPhone state={state} code={code} t={t} refresh={refresh} onError={onError} /> }
  if (room.phase === 'lobby' && state.mode_vote) return { bg: 'bubble', node: <ModeVoteScreen state={state} code={code} t={t} refresh={refresh} onError={onError} /> }
  if (room.phase === 'lobby' || !round) return { bg: 'sky', node: <Lobby state={state} code={code} refresh={refresh} onError={onError} /> }

  if (room.phase === 'voting' && !round.closed) {
    const left = secsLeft(round.deadline, t)
    if (round.my_vote || round.my_choice != null) {
      const p = round.my_choice != null ? { name: round.choices?.[round.my_choice] } : state.people.find((x: any) => x.id === round.my_vote)
      return { bg: 'lime', node: (
        <Center>
          <TimerRing left={left} total={round.time_limit} size={100} />
          <Sticker cat="wait" seed={round.id + me.id} size={170} />
          <h2 className="shout text-5xl">{round.game === 'shadow' ? 'ตอบแล้ว!' : 'โหวตแล้ว!'}</h2>
          <div className="card-sm px-4 py-2 font-bold">นายเลือก <span className="tag ml-1">{p?.name ?? '-'}</span></div>
          <p className="font-semibold">ส่งแล้ว {round.votes_count} คน · ดูจอใหญ่ได้เลย</p>
        </Center>
      ) }
    }
    if (left <= 0) return { bg: 'cream', node: <Center><Sticker cat="fail" seed={round.id + 'late' + me.id} size={190} /><h2 className="shout shout-hot text-5xl">หมดเวลา!</h2><p className="font-bold">รอเฉลยบนจอใหญ่</p></Center> }
    return { bg: 'hot', node: <VoteScreen state={state} code={code} left={left} refresh={refresh} onError={onError} /> }
  }
  if (round.game === 'shadow') return shadowReveal(state, t)
  return mostReveal(state, t, me)
}

function ModeVoteScreen({ state, code, t, refresh, onError }: any) {
  const mv = state.mode_vote
  const [busy, setBusy] = useState(false)
  const left = secsLeft(mv.until, t)
  const send = async (elim: boolean) => {
    setBusy(true)
    try { await rpc('submit_mode_vote', { p_code: code, p_elim: elim }); vibrate([40, 40, 80]) } catch (e) { onError(errMsg(e)) }
    setBusy(false); await refresh()
  }
  if (mv.mine != null) return (
    <Center>
      <TimerRing left={left} total={15} size={100} />
      <h2 className="shout text-5xl">โหวตแล้ว!</h2>
      <div className="card-sm px-4 py-2 font-bold">นายเลือก <span className="tag ml-1">{mv.mine ? 'ชนะแล้วหายไป' : 'โหวตได้ทุกคน'}</span></div>
      <p className="font-semibold">รอเพื่อนโหวตแป๊บนึง · ดูจอใหญ่ได้เลย</p>
    </Center>
  )
  if (left <= 0) return <Center><h2 className="shout text-5xl">หมดเวลา!</h2><p className="font-bold">รอ Host เริ่มเกม</p></Center>
  return (
    <div className="min-h-[100dvh] flex flex-col gap-4 p-5 max-w-xl mx-auto justify-center">
      <div className="flex items-center gap-3">
        <TimerRing left={left} total={15} size={80} />
        <div className="card flex-1 px-4 py-3 text-2xl font-extrabold leading-snug">เกม 1 อยากเล่นแบบไหน?</div>
      </div>
      <button disabled={busy} onClick={() => send(false)} className="btn btn-sun p-6 flex-col items-start text-left gap-1">
        <span className="text-3xl font-black">โหวตได้ทุกคน</span>
        <span className="text-base font-semibold opacity-80">คนที่ชนะไปแล้ว ยังโดนโหวตได้อีกเรื่อยๆ</span>
      </button>
      <button disabled={busy} onClick={() => send(true)} className="btn btn-bubble p-6 flex-col items-start text-left gap-1">
        <span className="text-3xl font-black">ชนะแล้วหายไป</span>
        <span className="text-base font-semibold opacity-80">ได้อันดับ 1 แล้ว จะโหวตซ้ำไม่ได้ในข้อต่อๆ ไป</span>
      </button>
      <p className="text-center font-bold">โหวตได้ครั้งเดียว เสียงข้างมากชนะ</p>
    </div>
  )
}

function Lobby({ state, code, refresh, onError }: any) {
  const me = state.me
  const leave = async () => {
    if (!confirm('ออกจากห้องเพื่อเปลี่ยนชื่อ?')) return
    try { await rpc('leave_room', { p_code: code }); await refresh() } catch (e) { onError(errMsg(e)) }
  }
  return (
    <Center>
      <Sticker cat="wait" seed={me.id} size={150} className="-mb-6 z-10 relative" />
      <div className="bob" style={{ ['--r' as any]: '-4deg' }}><Avatar name={me.name} size={130} /></div>
      <div className="card px-6 py-4" style={{ transform: 'rotate(2deg)' }}>
        <div className="font-bold">สวัสดี</div>
        <div className="shout shout-sun text-5xl">{me.name}</div>
      </div>
      <div className="chip text-lg"><Check size={20} strokeWidth={3} /> เข้าห้องแล้ว รอเกมเริ่ม…</div>
      <div className="font-bold text-white" style={{ WebkitTextStroke: '0' }}>ในห้อง {state.players.length}/{state.room.max_players} คน{me.score ? ` · ${me.score} คะแนน` : ''}</div>
      <button onClick={leave} className="btn text-sm px-3 py-1.5 mt-4"><LogOut size={16} /> เปลี่ยนชื่อ</button>
    </Center>
  )
}

function VoteScreen({ state, code, left, refresh, onError }: any) {
  const { round, me } = state
  const [pick, setPick] = useState<any>(null)
  const [busy, setBusy] = useState(false)
  const [q, setQ] = useState('')
  const people = state.people as any[]
  const list = q ? people.filter((p) => p.name.toLowerCase().includes(q.toLowerCase())) : people
  const isShadow = round.game === 'shadow'

  const send = async () => {
    setBusy(true)
    try {
      await rpc('submit_vote', pick.choice != null
        ? { p_code: code, p_round_id: round.id, p_choice: pick.choice }
        : { p_code: code, p_round_id: round.id, p_target: pick.id })
      vibrate([40, 40, 80])
    } catch (e) { onError(errMsg(e)) }
    setPick(null); setBusy(false); await refresh()
  }

  return (
    <div className="min-h-[100dvh] flex flex-col max-w-xl mx-auto">
      <div className="sticky top-0 z-20 p-3 pb-3" style={{ background: 'linear-gradient(#ff4d4d 85%, transparent)' }}>
        <div className="card-sm p-3 flex items-center gap-3">
          <TimerRing left={left} total={round.time_limit} size={62} />
          <div className="flex-1 text-xl font-extrabold leading-snug">{round.elim && <span className="tag text-xs mr-1" style={{ background: '#ff7ac6', color: '#111' }}>โหมดตัดคนชนะ</span>}{round.prompt}</div>
        </div>
        {isShadow && round.shadow_path && (
          <div className="card mt-3 p-2 grid place-items-center" style={{ transform: 'rotate(-1.5deg)' }}>
            <img src={mediaUrl(round.shadow_path)!} alt="shadow" className="max-h-[30vh] object-contain" draggable={false} />
          </div>
        )}
        {!round.choices && people.length > 12 && (
          <div className="relative mt-3"><Search className="absolute left-3 top-1/2 -translate-y-1/2" size={20} />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ค้นหาชื่อ" className="input w-full pl-10" /></div>
        )}
      </div>
      {round.choices ? (
        <div className="grid gap-3 p-4 pt-1 pb-10">
          {(round.choices as string[]).map((c, i) => (
            <button key={i} disabled={busy} onClick={() => setPick({ choice: i, name: c })}
              className={`btn ${CHOICE_COLORS[i % CHOICE_COLORS.length]} py-5 px-4 text-xl justify-start text-left`} style={{ transform: `rotate(${i % 2 ? .8 : -.8}deg)` }}>
              <span className="w-10 h-10 shrink-0 grid place-items-center rounded-lg border-[3px] border-black bg-white text-black font-black">{'ABCDEF'[i]}</span>{c}
            </button>
          ))}
        </div>
      ) : (
      <div className="grid grid-cols-2 gap-3 p-4 pt-1 pb-10">
        {list.map((p, i) => {
          const self = !isShadow && p.id === me.person_id
          const out = !!round.excluded?.includes(p.id)
          return (
            <button key={p.id} disabled={self || out || busy} onClick={() => setPick(p)}
              className={`btn ${self || out ? '' : ['btn-sun', '', 'btn-sky', 'btn-lime', 'btn-bubble'][i % 5]} py-5 px-2 text-lg flex-col ${out ? 'line-through' : ''}`}
              style={{ transform: `rotate(${tilt(p.name, 1.5)})` }}>
              {p.name}{self && <span className="text-xs font-semibold">(ตัวเอง)</span>}{out && <span className="text-xs font-semibold no-underline">(ชนะไปแล้ว)</span>}
            </button>
          )
        })}
      </div>
      )}
      {pick && (
        <Sheet onClose={() => setPick(null)}>
          <div className="font-bold">{isShadow ? 'เงานี้คือ…' : 'โหวตให้'}</div>
          <div className="shout shout-sun text-5xl py-2">{pick.name}</div>
          <div className="text-sm font-semibold">ส่งแล้วเปลี่ยนไม่ได้นะ</div>
          <div className="grid grid-cols-2 gap-3">
            <button onClick={() => setPick(null)} className="btn py-3">ยกเลิก</button>
            <button disabled={busy} onClick={send} className="btn btn-hot py-3 text-lg">ยืนยัน!</button>
          </div>
        </Sheet>
      )}
    </div>
  )
}

function mostReveal(state: any, t: number, me: any): { bg: Bg; node: React.ReactNode } {
  const rv = state.round.reveal
  if (!rv) return { bg: 'cream', node: <Center><Sticker cat="hype" seed={state.round.id} size={170} /><h2 className="shout text-5xl">ปิดโหวตแล้ว!</h2><p className="font-bold">ลุ้นผลบนจอใหญ่</p></Center> }
  if (rv.no_votes) return { bg: 'cream', node: <Center><Sticker cat="fail" seed={state.round.id} size={180} /><h2 className="shout shout-hot text-4xl">ไม่มีใครโหวตเลย</h2></Center> }
  if (revealFinished(rv)) return { bg: 'cream', node: <Podium tiers={rv.tiers} prompt={state.round.prompt} myPerson={me.person_id} /> }
  const cur = currentTier(rv)
  if (!cur) return { bg: 'bubble', node: <Center><Sticker cat="hype" seed={state.round.id + 'x'} size={170} /><h2 className="shout text-5xl">ดูจอใหญ่!</h2><div className="card-sm px-4 py-2 font-bold">{state.round.prompt}</div></Center> }
  const tier = cur.tier
  const ready = tier.status === 'shown' && imagesReady((tier.people ?? []).map((p) => mediaUrl(p.photo_path)))
  const bg: Bg = tier.status === 'countdown' || (tier.status === 'shown' && !ready) ? 'night' : tier.status === 'tease' ? 'bubble' : tier.place === 1 ? 'sun' : tier.place === 2 ? 'sky' : 'bubble'
  return { bg, node: <TierView key={`${cur.index}`} roundId={state.round.id} tier={tier} t={t} ready={ready} myPerson={me.person_id} /> }
}

function TierView({ tier, t, ready, myPerson, roundId }: { tier: Tier; t: number; ready: boolean; myPerson: string; roundId: string }) {
  const st = PLACE_STYLE[tier.place] ?? PLACE_STYLE[3]
  const mine = tier.status === 'shown' && tier.people?.some((p) => p.id === myPerson)
  const buzzed = useRef(false)
  useEffect(() => { if (ready && !buzzed.current) { buzzed.current = true; vibrate(mine ? [200, 80, 200, 80, 400] : 90) } }, [ready, mine])

  if (tier.status === 'tease') return (
    <Center>
      <div className="shout text-4xl">{st.label} คือ…</div>
      <div className="card w-40 h-40 grid place-items-center shake"><span className="qmark text-8xl font-black italic">?</span></div>
      {tier.size > 1 && <div className="tag text-lg">เสมอกัน {tier.size} คน!</div>}
      <Sticker cat="hype" seed={roundId + tier.place} size={150} />
    </Center>
  )
  if (tier.status === 'countdown' || !ready) {
    const s = Math.ceil(secsLeft(tier.show_at, t))
    return <Center><div className="shout text-4xl">{st.label} คือ…</div><div key={s} className="shout shout-sun text-[9rem] count-zoom">{s > 0 ? s : '!'}</div></Center>
  }
  return (
    <Center className="relative overflow-hidden">
      <div className="sunburst" style={{ ['--c1' as any]: st.burst[0], ['--c2' as any]: st.burst[1], opacity: .55 }} />
      <div className="relative flex items-center gap-2 stamp"><PlaceBadge place={tier.place} size={70} /><span className={`shout ${st.shout} text-5xl`}>{st.label}</span></div>
      <div className="relative flex flex-wrap justify-center gap-4">
        {tier.people?.map((p, i) => (
          <div key={p.id} className="slap flex flex-col items-center gap-2" style={{ ['--r' as any]: tilt(p.id, 5), animationDelay: `${i * .12}s` }}>
            <PhotoCycle name={p.name} urls={[mediaUrl(p.photo_path), ...(p.extra_photos ?? []).map((x) => mediaUrl(x))]} size={tier.people!.length > 1 ? 120 : 170} />
            <div className="card-sm px-3 py-1 text-2xl font-black italic">{p.name}</div>
          </div>
        ))}
      </div>
      <div className="relative chip text-lg">{tier.votes} โหวต</div>
      <Sticker cat="win" seed={roundId + tier.place + 'w'} size={140} className="relative" />
      {mine && <div className="relative tag text-2xl stamp" style={{ background: '#ff4d4d' }}>นายติด{st.label}!!</div>}
    </Center>
  )
}

function Podium({ tiers, prompt, myPerson }: { tiers: Tier[]; prompt: string; myPerson: string }) {
  const sorted = useMemo(() => [...tiers].sort((a, b) => a.place - b.place), [tiers])
  return (
    <div className="min-h-[100dvh] p-5 flex flex-col gap-4 max-w-xl mx-auto justify-center">
      <h2 className="text-center text-xl font-extrabold">{prompt}</h2>
      {sorted.map((t, i) => (
        <div key={t.place} className="card p-4 flex items-center gap-4 rise" style={{ ['--r' as any]: i % 2 ? '1.5deg' : '-1.5deg', animationDelay: `${i * .1}s` }}>
          <PlaceBadge place={t.place} size={58} />
          <div className="flex-1">
            <div className="text-sm font-bold">{PLACE_STYLE[t.place]?.label} · {t.votes} โหวต</div>
            <div className="text-xl font-black">{t.people?.map((p) => p.id === myPerson ? `${p.name} (นาย!)` : p.name).join(', ')}</div>
          </div>
        </div>
      ))}
      <p className="text-center font-semibold">รอคำถามถัดไป…</p>
    </div>
  )
}

function shadowReveal(state: any, t: number): { bg: Bg; node: React.ReactNode } {
  const { round } = state
  const rv = round.reveal
  const shadowImg = (cls = '') => <div className={`card p-2 ${cls}`}><img src={mediaUrl(round.shadow_path)!} className="max-h-[36vh] object-contain" /></div>
  if (!rv || rv.status === 'hidden') return { bg: 'cream', node: <Center>{shadowImg('bob')}<h2 className="shout shout-hot text-5xl">หมดเวลา!</h2><p className="font-bold">รอเฉลย… ลุ้น!</p></Center> }
  const a = rv.answer
  const ready = rv.status === 'shown' && imagesReady([mediaUrl(a?.photo_path)])
  if (!ready) {
    const s = Math.ceil(secsLeft(rv.show_at, t))
    return { bg: 'night', node: <Center>{shadowImg('shake')}<div key={s} className="shout shout-sun text-8xl count-zoom">{s > 0 ? s : '!'}</div></Center> }
  }
  return { bg: rv.my_correct ? 'lime' : rv.my_correct === false ? 'hot' : 'cream', node: <ShadowResult state={state} /> }
}

/* ------------------------------------------------------------------ สุ่มจับรางวัล */
function DrawPhone({ state, code, t, refresh, onError }: any) {
  const d = state.draw, last = d.last
  const [busy, setBusy] = useState(false)
  const spinning = !!last && (t < Date.parse(last.show_at) || !last.revealed)
  const iWon = !!last?.revealed && last.person_id && last.person_id === state.me?.person_id
  const spin = async () => {
    setBusy(true)
    try { await rpc('draw_spin', { p_code: code }); vibrate([60, 40, 60, 40, 120]) } catch (e) { onError(errMsg(e)) }
    setBusy(false); await refresh()
  }
  if (spinning) return (
    <Center>
      <Dices size={84} className="jelly" />
      <h2 className="shout text-5xl">กำลังสุ่ม…</h2>
      <p className="font-bold text-lg">{last.by_host ? 'Host กดสุ่ม' : `${last.by_name} กดสุ่ม`} · ดูจอใหญ่เลย!</p>
    </Center>
  )
  const photo = last?.photo_path ? mediaUrl(last.photo_path) : null
  return (
    <Center className="gap-4">
      <span className="tag text-lg" style={{ background: '#ffd23f', color: '#111' }}>สุ่มจับรางวัล</span>
      {last && (
        <div className="card px-5 py-4 flex flex-col items-center gap-3 w-full max-w-sm">
          <div className="font-bold opacity-70">{iWon ? 'ยินดีด้วย! นายได้ของขวัญ' : 'ผู้โชคดีล่าสุด'}</div>
          {photo && <img src={photo} alt="" className="block max-h-[30vh] max-w-full object-contain border-4 border-black rounded-2xl bg-white" />}
          <div className="shout shout-sun text-4xl stamp">{last.name}</div>
        </div>
      )}
      {d.left === 0 ? <p className="font-bold text-lg">สุ่มครบทุกคนแล้ว!</p>
        : d.my_turn ? (
          <button disabled={busy} onClick={spin} className="btn btn-sun w-full max-w-sm py-8 flex-col gap-1 jelly" style={{ borderWidth: 5, boxShadow: '8px 8px 0 #111' }}>
            <span className="text-4xl font-black">ถึงตานายแล้ว!</span>
            <span className="text-2xl font-black">กดสุ่มคนต่อไป</span>
          </button>
        ) : <p className="font-bold text-lg">{last ? `รอ ${d.turn_name} กดสุ่มคนต่อไป…` : 'รอ Host สุ่มคนแรก…'}</p>}
      <p className="text-sm font-semibold opacity-70">ได้ไปแล้ว {d.winners.length} คน · เหลือลุ้น {d.left} คน</p>
    </Center>
  )
}

function ShadowResult({ state }: any) {
  const rv = state.round.reveal, a = rv.answer
  const buzzed = useRef(false)
  useEffect(() => { if (!buzzed.current) { buzzed.current = true; vibrate(rv.my_correct ? [120, 60, 300] : 150) } }, [rv.my_correct])
  return (
    <Center>
      <div className="font-bold text-lg">เงานี้คือ…</div>
      <div className="unshadow"><PhotoCycle name={a.name} urls={[mediaUrl(a.photo_path), ...(a.extra_photos ?? []).map((x: string) => mediaUrl(x))]} size={170} ms={1700} fit={{ w: '86vw', h: '42vh' }} style={{ borderWidth: 4, boxShadow: '6px 6px 0 #111', borderRadius: 18 }} /></div>
      <div className="shout shout-sun text-5xl stamp">{a.name}</div>
      {rv.my_correct === true && <div className="tag text-3xl stamp flex items-center gap-2" style={{ background: '#111' }}><Check strokeWidth={4} /> ถูกต้อง!</div>}
      {rv.my_correct === false && <div className="tag text-3xl stamp flex items-center gap-2"><X strokeWidth={4} /> ผิดจ้า</div>}
      {rv.my_correct == null && <div className="chip text-lg"><Clock size={18} /> นายไม่ได้ตอบ</div>}
      <Sticker cat={rv.my_correct ? 'win' : 'fail'} seed={state.round.id + state.me.id} size={150} />
      <div className="card-sm px-4 py-2 font-bold">ตอบถูก {rv.correct_count}/{rv.total_votes} คน · คะแนนนาย {state.me.score}</div>
    </Center>
  )
}

function Leader({ state, ended = false }: any) {
  const me = state.me
  return (
    <div className={`p-5 flex flex-col gap-3 max-w-xl mx-auto w-full ${ended ? '' : 'min-h-[100dvh] justify-center'}`}>
      {!ended && <h2 className="text-center shout shout-sun text-5xl mb-2">ตารางคะแนน</h2>}
      {me && <div className="card p-4 text-center font-bold text-lg" style={{ background: '#ffd23f' }}>นายอยู่อันดับ <span className="shout text-4xl mx-1">{me.rank}</span> · {me.score} คะแนน</div>}
      {(state.leaderboard || []).map((r: any, i: number) => (
        <div key={i} className="card-sm px-4 py-3 flex items-center gap-3 rise" style={{ animationDelay: `${i * 60}ms`, ['--r' as any]: i % 2 ? '.8deg' : '-.8deg' }}>
          {i < 3 ? <PlaceBadge place={i + 1} size={36} /> : <span className="w-9 text-center font-black">{i + 1}</span>}
          <span className="flex-1 font-bold">{r.name}</span><b className="text-xl">{r.score}</b>
        </div>
      ))}
      {!ended && <p className="text-center font-semibold mt-2">รอโฮสต์เริ่มรอบต่อไป…</p>}
    </div>
  )
}

function Ended({ state }: any) {
  return (
    <div className="min-h-[100dvh] flex flex-col">
      <Marquee text="จบเกมแล้ว  ขอบคุณที่มาเล่น" />
      <div className="flex flex-col items-center gap-4 pt-6 px-5">
        <Sticker cat="win" seed={state.room.id} size={150} />
        <h1 className="shout shout-sun text-5xl text-center">จบเกมแล้ว!</h1>
        <div className="card-sm px-4 py-3 text-center font-semibold max-w-sm">
          ถ้าโฮสต์กด <b>"เปิดห้องเล่นต่อ"</b> มือถือจะเด้งกลับเข้าเกมเอง ไม่ต้องทำอะไร
        </div>
      </div>
      <Leader state={state} ended />
      <div className="text-center pb-10">
        <Link to="/" className="btn px-5 py-3"><LogOut size={18} /> ออกไปหน้าแรก</Link>
      </div>
    </div>
  )
}
