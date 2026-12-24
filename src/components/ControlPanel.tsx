import { useCallback, useEffect, useState } from 'react'
import DrawLabels from '../admin/DrawLabels'
import { ChevronDown, ChevronUp, Pause, Play, RefreshCw, RotateCcw, SkipForward, Square, Trash2, Trophy, UserX, Users, Vote, Gift, Undo2, X } from 'lucide-react'
import { errMsg, rpc } from '../lib/api'
import { nextRevealLabel, revealFinished } from '../lib/reveal'

const PHASE_TH: Record<string, string> = {
  lobby: 'รอผู้เล่น', voting: 'กำลังโหวต', closed: 'ปิดโหวตแล้ว', revealing: 'กำลังเฉลย', leaderboard: 'ตารางคะแนน', ended: 'จบเกม',
}

/** โหลดรายการคำถาม/โจทย์เงา สำหรับเลือกเล่น */
export function useContent() {
  const [questions, setQ] = useState<any[]>([])
  const [shadows, setS] = useState<any[]>([])
  const load = useCallback(async () => {
    const [q, s] = await Promise.all([rpc('admin_list_questions'), rpc('admin_list_shadows')])
    setQ(q); setS(s)
    return { questions: q as any[], shadows: s as any[] }
  }, [])
  useEffect(() => { void load().catch(() => {}) }, [load])
  return { questions, shadows, reload: load }
}

/** การกระทำหลักของ Host ตามสถานะ (ใช้กับปุ่มใหญ่และปุ่ม Space) */
export function useHostActions(state: any, code: string, refresh: () => Promise<void>, onError: (m: string) => void) {
  const content = useContent()
  const [busy, setBusy] = useState(false)
  const run = useCallback(async (fn: string, args: Record<string, unknown> = {}) => {
    setBusy(true)
    try { await rpc(fn, { p_code: code, ...args }); await refresh() } catch (e) { onError(errMsg(e)) } finally { setBusy(false) }
  }, [code, refresh, onError])

  const nextItem = useCallback((game: 'most' | 'shadow', fresh?: { questions: any[]; shadows: any[] }) => {
    const played: string[] = game === 'most' ? state?.admin?.played_questions ?? [] : state?.admin?.played_shadows ?? []
    const src = fresh ?? content
    const list = (game === 'most' ? src.questions : src.shadows).filter((x) => x.enabled && (game === 'most' || x.shadow_path))
    // สุ่มจากข้อที่ยังไม่เคยเล่นในห้องนี้ → ไม่ซ้ำ และเดาลำดับไม่ได้
    const left = list.filter((x) => !played.includes(x.id))
    return left.length ? left[Math.floor(Math.random() * left.length)] : null
  }, [state, content.questions, content.shadows])

  const startNext = useCallback(async (game: 'most' | 'shadow', elim = false) => {
    // ให้เซิร์ฟเวอร์สุ่มข้อที่ยังไม่เคยเล่นในห้องนี้ → ไม่ซ้ำแน่นอน แม้กดรัวหรือเปิดหลายจอ
    setBusy(true)
    try {
      await rpc('admin_start_round', { p_code: code, p_game: game, p_elim: game === 'most' && elim })
      await refresh()
    } catch (e) {
      if (String((e as any)?.message ?? '').includes('no_more_items')) {
        // โจทย์เงาหมดแล้ว → ไปหน้าสรุปคะแนนเลย ไม่ต้องรอเพิ่มเงา
        if (game === 'shadow' && state?.round?.game === 'shadow') { await run('admin_set_phase', { p_phase: 'leaderboard' }); return }
        onError(game === 'most' ? 'เล่นคำถามครบทุกข้อแล้ว (เลือกเล่นซ้ำจากรายการได้)' : 'ยังไม่มีโจทย์เงา หรือเล่นครบแล้ว')
      } else onError(errMsg(e))
    } finally { setBusy(false) }
  }, [code, refresh, run, onError, state])

  // ปิดโหวตเลือกโหมด แล้วเริ่มเกม 1 ตามเสียงข้างมาก (เสมอ → tie=true ให้ Host เลือกเอง)
  const [tie, setTie] = useState(false)
  const modeUntil = state?.mode_vote?.until
  useEffect(() => { setTie(false) }, [modeUntil])
  const finishMode = useCallback(async (force?: boolean) => {
    setBusy(true)
    try {
      // ไม่ส่งข้อ → เซิร์ฟเวอร์สุ่มข้อที่ยังไม่เล่นให้ (ถ้าแอดมินเลือกข้อไว้ก็ใช้ข้อนั้น)
      await rpc('admin_finish_mode_vote', { p_code: code, ...(force == null ? {} : { p_force: force }) })
      setTie(false)
      await refresh()
    } catch (e) {
      if (String((e as any)?.message ?? '').includes('mode_tie')) setTie(true)
      else onError(errMsg(e))
    } finally { setBusy(false) }
  }, [code, refresh, onError])

  const phase = state?.room?.phase
  const round = state?.round
  const rv = round?.reveal
  let primary: { label: string; act: () => void } | null = null
  const draw = state?.draw
  const drawSpinning = !!draw?.last && Date.now() < Date.parse(draw.last.show_at) + 300
  if (phase === 'lobby' && draw) primary = drawSpinning || draw.left === 0 ? null
    : { label: !draw.last ? 'สุ่มคนแรก' : draw.turn_name ? `สุ่มแทน ${draw.turn_name}` : 'สุ่มต่อ', act: () => void run('draw_spin') }
  else if (phase === 'lobby' && state?.mode_vote) primary = tie ? null : { label: 'ปิดโหวต เริ่มเกม 1', act: () => void finishMode() }
  else if (phase === 'ended') primary = { label: 'เปิดห้องเล่นต่อ', act: () => run('admin_reopen_room', { p_reset_scores: false }) }
  else if (phase === 'voting') primary = { label: 'ปิดโหวต', act: () => run('admin_close_round') }
  else if (phase === 'closed' || phase === 'revealing') {
    const lbl = nextRevealLabel(rv)
    if (lbl) primary = { label: lbl, act: () => run('admin_reveal_next') }
    else if (revealFinished(rv) || rv?.no_votes) primary = { label: round?.game === 'shadow' ? (nextItem('shadow') ? 'โจทย์เงาถัดไป' : 'สรุปคะแนน') : 'คำถามถัดไป', act: () => startNext(round?.game ?? 'most', !!round?.elim) }
  }
  return { busy, run, primary, startNext, nextItem, content, finishMode, tie, onError }
}

/** showAnswers=false บนจอโปรเจกเตอร์ เพื่อไม่ให้เฉลยโจทย์เงาหลุดขึ้นจอ */
export function ControlPanel({ state, code, actions, showAnswers = false, collapsible = false, onDeleted }: any) {
  const { busy, run, primary, startNext, content, finishMode, tie, onError } = actions as ReturnType<typeof useHostActions>
  const modeVote = state.mode_vote
  const [tab, setTab] = useState<'most' | 'shadow' | 'players' | 'room' | 'draw'>('most')
  const [open, setOpen] = useState(!collapsible)
  const [max, setMax] = useState<number>(state.room.max_players)
  useEffect(() => setMax(state.room.max_players), [state.room.max_players])
  const phase = state.room.phase
  const round = state.round
  const played = new Set<string>([...(state.admin?.played_questions ?? []), ...(state.admin?.played_shadows ?? [])])
  const voters = new Set<string>(state.admin?.voters ?? [])
  const scores = new Map<string, number>((state.admin?.scores ?? []).map((s: any) => [s.id, s.score]))
  const onlineCount = state.players.filter((p: any) => p.online).length
  const b = 'btn px-3 py-2 text-sm'
  const confirmRun = (msg: string, fn: string, args = {}) => { if (confirm(msg)) void run(fn, args) }
  return (
    <div className="space-y-3 text-left">
      <div className="flex flex-wrap items-center gap-2">
        <span className="tag">ห้อง {code}</span>
        <span className="chip text-sm">{PHASE_TH[phase] ?? phase}</span>
        <span className="chip text-sm"><Users size={15} /> {onlineCount} ออนไลน์ / {state.players.length} คน (สูงสุด {state.room.max_players})</span>
        {round && phase === 'voting' && <span className="chip text-sm"><Vote size={15} /> {round.votes_count} โหวต</span>}
      </div>

      <div className="flex flex-wrap gap-2 items-center">
        {primary && <button disabled={busy} onClick={primary.act} className="btn btn-hot px-5 py-2 text-base">{primary.label} <span className="text-xs opacity-75 font-semibold">[Space]</span></button>}
        {modeVote && <>
          {tie && <>
            <span className="tag" style={{ background: '#ff7ac6', color: '#111' }}>โหวตเสมอ! เลือกเอง:</span>
            <button disabled={busy} onClick={() => void finishMode(false)} className={`${b} btn-sun`}>โหวตได้ทุกคน</button>
            <button disabled={busy} onClick={() => void finishMode(true)} className={`${b} btn-bubble`}>ชนะแล้วหายไป</button>
          </>}
          <button disabled={busy} onClick={() => run('admin_cancel_mode_vote')} className={b}>ยกเลิกโหวตโหมด</button>
        </>}
        {state.draw && <>
          <button disabled={busy || !state.draw.last} onClick={() => confirmRun('เอาคนที่สุ่มได้ล่าสุดออก (เช่น ไม่อยู่) แล้วคืนชื่อกลับไปลุ้น?', 'admin_draw_reset', { p_last_only: true })} className={b}><Undo2 size={16} /> เอาคนล่าสุดออก</button>
          <button disabled={busy || !state.draw.winners.length} onClick={() => confirmRun('ล้างผู้โชคดีทั้งหมด? ทุกคนกลับมาลุ้นใหม่', 'admin_draw_reset')} className={b}><RotateCcw size={16} /> ล้างผู้โชคดี</button>
          <button disabled={busy} onClick={() => run('admin_stop_draw')} className={b}><X size={16} /> ปิดสุ่มรางวัล</button>
        </>}
        {!modeVote && !state.draw && (phase === 'lobby' || phase === 'leaderboard') && <>
          <button disabled={busy} onClick={() => run('admin_start_mode_vote')} className={`${b} btn-sun`}><Play size={16} /> เกม 1: Who is the most?</button>
          <button disabled={busy} onClick={() => startNext('shadow')} className={`${b} btn-sky`}><Play size={16} /> เกม 2: Who is this shadow?</button>
          <button disabled={busy} onClick={() => run('admin_start_draw')} className={`${b} btn-bubble`}><Gift size={16} /> สุ่มจับรางวัล</button>
        </>}
        {phase === 'ended' && <button disabled={busy} onClick={() => confirmRun('เปิดห้องใหม่และรีเซ็ตคะแนนทุกคนเป็น 0?', 'admin_reopen_room', { p_reset_scores: true })} className={b}><RotateCcw size={16} /> เล่นใหม่ (รีเซ็ตคะแนน)</button>}
        {phase === 'voting' && <button disabled={busy} onClick={() => confirmRun('ข้ามคำถามนี้? (ไม่นับผล)', 'admin_skip_round')} className={b}><SkipForward size={16} /> ข้ามคำถาม</button>}
        {phase !== 'lobby' && phase !== 'ended' && <button disabled={busy} onClick={() => run('admin_set_phase', { p_phase: 'lobby' })} className={b}><Pause size={16} /> กลับหน้ารอ</button>}
        {phase !== 'leaderboard' && phase !== 'ended' && <button disabled={busy} onClick={() => run('admin_set_phase', { p_phase: 'leaderboard' })} className={b}><Trophy size={16} /> ตารางคะแนน</button>}
        {phase !== 'ended' && <button disabled={busy} onClick={() => confirmRun('จบเกมเลยไหม? จอจะขึ้นสรุปคะแนนสุดท้าย (เปิดเล่นต่อทีหลังได้)', 'admin_set_phase', { p_phase: 'ended' })} className={`${b} btn-hot`}><Square size={16} /> จบเกม · สรุปคะแนน</button>}
        {collapsible && <button onClick={() => setOpen((o) => !o)} className={`${b} btn-ink ml-auto`}>{open ? <><ChevronDown size={16} /> ย่อ</> : <><ChevronUp size={16} /> จัดการ</>}</button>}
      </div>

      {open && <>
        <div className="flex gap-1.5 flex-wrap">
          {([['most', 'เกม 1 คำถาม'], ['shadow', 'เกม 2 เงา'], ['players', `ผู้เล่น (${state.players.length})`], ['draw', 'ชื่อจับของขวัญ'], ['room', 'ตั้งค่าห้อง']] as const).map(([k, l]) => (
            <button key={k} onClick={() => setTab(k)} className={`btn px-3 py-1 text-sm ${tab === k ? 'btn-ink' : ''}`}>{l}</button>
          ))}
          <button onClick={() => content.reload()} className="btn px-2 py-1 ml-auto" title="โหลดรายการใหม่"><RefreshCw size={15} /></button>
        </div>

        <div className="max-h-[34vh] overflow-y-auto no-scrollbar space-y-1.5 pr-1">
          {tab === 'most' && (
            <div className="card-sm flex flex-wrap items-center gap-2 px-3 py-1.5 text-sm" style={{ boxShadow: '2px 2px 0 #111', background: '#ffe9f4' }}>
              <span className="font-bold">โหมดตัดคนชนะ · ถูกตัดแล้ว:</span>
              {(state.admin?.elim_out ?? []).length === 0 ? <span className="opacity-60 font-semibold">ยังไม่มี</span>
                : state.admin.elim_out.map((p: any) => <span key={p.id} className="chip text-xs py-0">{p.name}</span>)}
              {(state.admin?.elim_out ?? []).length > 0 && <button disabled={busy} onClick={() => confirmRun('ล้างรายชื่อคนที่ถูกตัด ให้ทุกคนกลับมาโหวตได้?', 'admin_reset_elim')} className="btn px-2 py-0.5 text-xs ml-auto"><RotateCcw size={12} /> ล้างรายชื่อ</button>}
            </div>
          )}
          {tab === 'most' && (content.questions.length === 0
            ? <div className="font-semibold">ยังไม่มีคำถาม เพิ่มได้ในหน้าหลังบ้าน</div>
            : content.questions.map((q: any) => (
              <div key={q.id} className={`card-sm flex items-center gap-2 px-3 py-1.5 ${q.enabled ? '' : 'opacity-50'}`} style={{ boxShadow: '2px 2px 0 #111' }}>
                <span className="w-16 text-xs font-bold">{played.has(q.id) ? 'เล่นแล้ว' : ''}</span>
                <span className="flex-1 text-sm font-semibold">{q.text} <span className="opacity-60">· {q.time_limit} วิ{q.enabled ? '' : ' · ปิดใช้งาน'}</span></span>
                <button disabled={busy} onClick={() => run('admin_start_mode_vote', { p_item: q.id })} className="btn btn-hot px-3 py-0.5 text-sm">เล่น</button>
              </div>
            )))}
          {tab === 'shadow' && (content.shadows.length === 0
            ? <div className="font-semibold">ยังไม่มีโจทย์เงา เพิ่มได้ในหน้าหลังบ้าน</div>
            : content.shadows.map((s: any, i: number) => (
              <div key={s.id} className={`card-sm flex items-center gap-2 px-3 py-1.5 ${s.enabled ? '' : 'opacity-50'}`} style={{ boxShadow: '2px 2px 0 #111' }}>
                <span className="w-16 text-xs font-bold">{played.has(s.id) ? 'เล่นแล้ว' : ''}</span>
                <span className="flex-1 text-sm font-semibold">โจทย์เงา #{i + 1}{' '}
                  <span className="opacity-60">{showAnswers ? `(เฉลย: ${s.choices?.length >= 2 ? (s.answer_text || s.choices[s.correct]) : s.person_name ?? '-'}) ` : ''}· {s.time_limit} วิ{!s.shadow_path ? ' · ยังไม่มีรูปเงา!' : ''}</span></span>
                <button disabled={busy || !s.shadow_path} onClick={() => run('admin_start_round', { p_game: 'shadow', p_item: s.id })} className="btn btn-hot px-3 py-0.5 text-sm">เล่น</button>
              </div>
            )))}
          {tab === 'players' && (state.players.length === 0 ? <div className="font-semibold">ยังไม่มีผู้เล่น</div> :
            state.players.map((p: any) => (
              <div key={p.id} className="card-sm flex items-center gap-2 px-3 py-1 text-sm" style={{ boxShadow: '2px 2px 0 #111' }}>
                <span className="w-3 h-3 rounded-full border-2 border-black" style={{ background: p.online ? '#2bd67b' : '#ddd' }} />
                <span className="flex-1 font-semibold">{p.name}{voters.has(p.id) && phase === 'voting' ? '  (โหวตแล้ว)' : ''}</span>
                <span className="font-semibold">{scores.get(p.id) ?? 0} คะแนน</span>
                <button onClick={() => confirmRun(`เอา ${p.name} ออกจากห้อง? (ชื่อนี้จะว่าง ให้คนที่ถูกต้องเลือกได้)`, 'admin_kick', { p_player: p.id })} className="btn btn-hot px-2 py-0.5 text-xs"><UserX size={14} /> เอาออก</button>
              </div>
            )))}
          {tab === 'draw' && <DrawLabels notify={onError} compact />}
          {tab === 'room' && (
            <div className="space-y-3 text-sm font-semibold">
              <div className="flex items-center gap-2 flex-wrap">
                <span>จำนวนผู้เล่นสูงสุด</span>
                <input type="number" min={1} max={200} value={max} onChange={(e) => setMax(+e.target.value)} className="input w-20 py-1" />
                <button disabled={busy || max === state.room.max_players} onClick={() => run('admin_set_max_players', { p_max: max })} className={b}>บันทึก</button>
              </div>
              <div className="flex flex-wrap gap-2">
                <button disabled={busy} onClick={() => confirmRun('รีเซ็ตคะแนนทุกคนเป็น 0?', 'admin_reset_scores')} className={b}><RotateCcw size={16} /> รีเซ็ตคะแนน</button>
                <button disabled={busy} onClick={() => confirmRun('จบเกมและปิดห้องนี้? (เปิดกลับมาเล่นต่อได้)', 'admin_set_phase', { p_phase: 'ended' })} className={`${b} btn-hot`}><Square size={16} /> จบเกม / ปิดห้อง</button>
                <button disabled={busy} onClick={() => { if (confirm(`ลบห้อง ${code} ทิ้งถาวร? ผู้เล่นและผลโหวตทั้งหมดของห้องนี้จะหายไป (กู้คืนไม่ได้)`)) void run('admin_delete_room').then(() => onDeleted?.()) }} className={`${b} btn-ink`}><Trash2 size={16} /> ลบห้องนี้</button>
              </div>
            </div>
          )}
        </div>
      </>}
    </div>
  )
}
