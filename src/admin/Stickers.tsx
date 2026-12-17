import { useEffect, useRef, useState } from 'react'
import { ImagePlus, Trash2 } from 'lucide-react'
import { errMsg, rpc } from '../lib/api'
import { mediaUrl, removeMedia, uploadMedia } from '../lib/media'
import { STICKER_CATS, Spinner, Sticker, StickerProvider, type StickerCat } from '../components/ui'

/** คลังสติกเกอร์มีม: อัปโหลดรูปมีมเอง แยกตามช่วงของเกม (รองรับ GIF) */
export default function StickersTab({ notify }: { notify: (m: string) => void }) {
  const [map, setMap] = useState<Record<string, string[]> | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  useEffect(() => { rpc('admin_get_settings').then((s) => setMap(s.stickers || {})).catch((e) => notify(errMsg(e))) }, [notify])
  const save = async (next: Record<string, string[]>) => { await rpc('admin_save_settings', { p: { stickers: next } }); setMap(next) }

  const add = async (cat: StickerCat, files: FileList) => {
    if (!map) return
    setBusy(cat)
    try {
      const paths: string[] = []
      for (const f of Array.from(files)) paths.push(await uploadMedia(f, 'stickers'))
      await save({ ...map, [cat]: [...(map[cat] ?? []), ...paths] })
      notify(`เพิ่มสติกเกอร์ ${paths.length} รูปแล้ว`)
    } catch (e) { notify(errMsg(e)) } finally { setBusy(null) }
  }
  const remove = async (cat: StickerCat, path: string) => {
    if (!map || !confirm('ลบสติกเกอร์นี้?')) return
    try { await save({ ...map, [cat]: (map[cat] ?? []).filter((p) => p !== path) }); await removeMedia([path]) } catch (e) { notify(errMsg(e)) }
  }

  if (!map) return <Spinner />
  return (
    <div className="space-y-5">
      <p className="font-semibold">อัปโหลดรูปมีมที่ชอบ (PNG / JPG / GIF ไม่เกิน 10MB) เกมจะสุ่มหยิบมาแปะตามช่วงนั้น ๆ ทั้งบนจอใหญ่และมือถือ หมวดไหนยังไม่มีรูป จะใช้สติกเกอร์ตัวหนังสือแบบด้านขวาแทน</p>
      {STICKER_CATS.map((c) => <CatRow key={c.key} cat={c} list={map[c.key] ?? []} busy={busy === c.key} onAdd={(f) => add(c.key, f)} onRemove={(p) => remove(c.key, p)} />)}
    </div>
  )
}

function CatRow({ cat, list, busy, onAdd, onRemove }: { cat: (typeof STICKER_CATS)[number]; list: string[]; busy: boolean; onAdd: (f: FileList) => void; onRemove: (p: string) => void }) {
  const ref = useRef<HTMLInputElement>(null)
  return (
    <div className="card-sm p-4">
      <div className="flex flex-wrap items-center gap-3 mb-3">
        <div className="flex-1 min-w-[200px]"><div className="text-lg font-extrabold">{cat.label}</div><div className="text-sm opacity-70 font-semibold">{cat.hint}</div></div>
        <button disabled={busy} onClick={() => ref.current?.click()} className="btn btn-sun px-4 py-2"><ImagePlus size={18} /> {busy ? 'กำลังอัปโหลด…' : 'เพิ่มรูปมีม'}</button>
        <input ref={ref} type="file" hidden multiple accept="image/png,image/jpeg,image/webp,image/gif"
          onChange={(e) => { if (e.target.files?.length) onAdd(e.target.files); e.target.value = '' }} />
      </div>
      <div className="flex flex-wrap gap-4 items-center">
        {list.length === 0 && (
          <StickerProvider value={{}}>
            <div className="flex gap-4 items-center opacity-90"><span className="text-sm font-semibold">ตอนนี้ใช้:</span>
              {['a', 'b', 'c'].map((s) => <Sticker key={s} cat={cat.key} seed={s} size={110} anim="" />)}</div>
          </StickerProvider>
        )}
        {list.map((p) => (
          <div key={p} className="relative">
            <img src={mediaUrl(p)!} className="w-28 h-28 object-contain bg-white border-[3px] border-black rounded-xl" />
            <button onClick={() => onRemove(p)} className="btn btn-hot absolute -top-2 -right-2 p-1"><Trash2 size={14} /></button>
          </div>
        ))}
      </div>
    </div>
  )
}
