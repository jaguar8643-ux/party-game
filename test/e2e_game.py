import asyncio, json, threading, time, urllib.request, sys
from playwright.async_api import async_playwright
BASE='http://localhost:4173'; API='http://localhost:54321'; KEY='local-test-anon-key-0123456789'
def http(path, body=None, tok=None):
    req=urllib.request.Request(API+path, data=json.dumps(body or {}).encode(), method='POST',
        headers={'Content-Type':'application/json','apikey':KEY, **({'Authorization':'Bearer '+tok} if tok else {})})
    try:
        with urllib.request.urlopen(req, timeout=10) as r: return json.loads(r.read() or 'null')
    except urllib.error.HTTPError as e: return {'__error': json.loads(e.read())['message']}

class Bot:
    """Simulated phone: anonymous sign-in, join, keep polling like the real app (every 2.5s)."""
    def __init__(s, code, person_id):
        s.code=code; s.tok=http('/auth/v1/signup',{})['access_token']; s.state=None; s.alive=True; s.errors=[]
        r=http('/rest/v1/rpc/join_room',{'p_code':code,'p_person_id':person_id,'p_name':None},s.tok)
        if '__error' in r: s.errors.append(r['__error'])
        threading.Thread(target=s.loop,daemon=True).start()
    def loop(s):
        while s.alive:
            st=http('/rest/v1/rpc/get_state',{'p_code':s.code},s.tok)
            if '__error' in st: s.errors.append(st['__error'])
            else: s.state=st
            time.sleep(2.5)
    def vote(s, target=None, choice=None):
        body={'p_code':s.code,'p_round_id':s.state['round']['id']}
        if choice is None: body['p_target']=target
        else: body['p_choice']=choice
        r=http('/rest/v1/rpc/submit_vote',body,s.tok)
        if r and '__error' in r: s.errors.append(r['__error'])

async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox','--autoplay-policy=no-user-gesture-required'])
        errs=[]
        def watch(pg, tag):
            pg.on('pageerror',lambda e:errs.append(f'{tag}: {e}'))
            pg.on('console',lambda m: errs.append(f'{tag}: {m.text}') if m.type=='error' and not any(x in m.text for x in ['realtime','WebSocket','404','ERR_CONNECTION_REFUSED']) else None)
        hctx=await b.new_context(viewport={'width':1600,'height':900}); host=await hctx.new_page(); watch(host,'host')
        await host.goto(BASE+'/host'); await host.fill('input[type=email]','admin@party.test'); await host.fill('input[type=password]','secret123')
        await host.click('button:has-text("เข้าสู่ระบบ")'); await host.click('button:has-text("สร้างห้อง")')
        await host.wait_for_url('**/host/*'); code=host.url.rsplit('/',1)[1]; print('✓ room created', code)
        await host.wait_for_selector('text=รอเพื่อน ๆ เข้ามา')
        # 4 real phones
        names=['บอส','มิ้นท์','ฟ้า','เจเจ']; phones=[]
        for n in names:
            c=await b.new_context(viewport={'width':390,'height':844},is_mobile=True,has_touch=True); pg=await c.new_page(); watch(pg,n)
            await pg.goto(f'{BASE}/join/{code}'); await pg.click(f'button:has-text("{n}")'); await pg.click('button:has-text("ใช่ เข้าเกม!")')
            await pg.wait_for_selector('text=เข้าห้องแล้ว'); phones.append(pg)
        await phones[0].screenshot(path='shots/p1-lobby.png'); print('✓ 4 phones joined via UI')
        # 25 bots
        st=http('/rest/v1/rpc/get_state',{'p_code':code},phones and Bot.__new__(Bot) and http('/auth/v1/signup',{})['access_token'])
        people=st['people']; ids=[x['id'] for x in people]
        bots=[None]*25
        def mk(k): bots[k]=Bot(code, ids[4+k])
        ts=[threading.Thread(target=mk,args=(k,)) for k in range(25)]; [t.start() for t in ts]; [t.join() for t in ts]
        assert not any(x.errors for x in bots), [x.errors for x in bots if x.errors]
        await host.wait_for_selector('text=29/29', timeout=8000); print('✓ host lobby shows 29 players')
        await host.screenshot(path='shots/h1-lobby.png')
        # ---------- GAME 1
        async def mode_vote(opt, shots=False):
            await host.click('button:has-text("เกม 1: Who is the most?")')
            for pg in phones:
                await pg.wait_for_selector('text=เกม 1 อยากเล่นแบบไหน?', timeout=8000)
            if shots: await asyncio.sleep(0.5); await phones[0].screenshot(path='shots/p0-mode.png')
            for pg in phones:
                await pg.click(f'button:has-text("{opt}")'); await pg.wait_for_selector('text=โหวตแล้ว!', timeout=8000)
            await host.wait_for_selector(f'text=โหวตแล้ว {len(phones)} /', timeout=8000)
            if shots: await asyncio.sleep(0.6); await host.screenshot(path='shots/h0-mode.png'); await phones[0].screenshot(path='shots/p0-mode-voted.png')
            await host.keyboard.press('Space')
        await mode_vote('โหวตได้ทุกคน', shots=True)
        await phones[0].wait_for_selector('text=ตัวเอง', timeout=8000); print('✓ phones switched to voting together')
        await asyncio.sleep(0.6); await host.screenshot(path='shots/h2-voting.png'); await phones[0].screenshot(path='shots/p2-vote.png')
        async def ui_vote(pg, target):
            await pg.click(f'#root button:text-is("{target}")'); await pg.click('button:has-text("ยืนยัน!")'); await pg.wait_for_selector('text=โหวตแล้ว!')
        await ui_vote(phones[0],'มิ้นท์'); await ui_vote(phones[1],'บอส'); await ui_vote(phones[2],'บอส'); await ui_vote(phones[3],'ฟ้า')
        await phones[0].screenshot(path='shots/p3-voted.png')
        # bots: บอส+5 มิ้นท์+4 ฟ้า+4 เจเจ+3 ปาล์ม+2 ต้นข้าว+2 + 5 singles  => บอส7 มิ้นท์5 ฟ้า5 เจเจ3
        targets=[0]*5+[1]*4+[2]*4+[3]*3+[4]*2+[5]*2+[6,7,8,9,10]
        for _ in range(20):
            if all(x.state and x.state.get('round') for x in bots): break
            await asyncio.sleep(0.5)
        ts=[threading.Thread(target=bots[k].vote,args=(ids[targets[k]],)) for k in range(25)]; [t.start() for t in ts]; [t.join() for t in ts]
        assert not any(x.errors for x in bots), [x.errors for x in bots if x.errors]
        print('✓ 29 votes cast (4 UI + 25 concurrent bots)')
        await host.wait_for_selector('text=ปิดโหวตแล้ว!', timeout=10000); print('✓ host auto-closed voting when all 29 voted')
        await host.screenshot(path='shots/h3-closed.png')
        async def press(): await host.keyboard.press('Space'); await asyncio.sleep(1.0)
        await press(); await host.wait_for_selector('text=อันดับ 3 คือ…'); await host.screenshot(path='shots/h4-tease3.png'); await phones[3].screenshot(path='shots/p4-tease.png')
        await press(); await host.wait_for_selector('text=3 โหวต'); await asyncio.sleep(1.2); await host.screenshot(path='shots/h5-shown3.png')
        await phones[3].wait_for_selector('text=นายติดอันดับ 3', timeout=8000); await phones[3].screenshot(path='shots/p5-mine3.png'); print('✓ rank 3 = เจเจ; เจเจ phone shows "นายติดอันดับ 3"')
        await press(); await press(); await host.wait_for_selector('text=เสมอกัน 2 คน', state='detached', timeout=5000)
        await asyncio.sleep(1.2); await host.screenshot(path='shots/h6-shown2.png')
        txt=await host.inner_text('body'); assert 'มิ้นท์' in txt and 'ฟ้า' in txt and '5 โหวต' in txt, 'rank2 tie'; print('✓ rank 2 = มิ้นท์ & ฟ้า tied (5 votes)')
        await press(); await host.wait_for_selector('text=อันดับ 1 คือ…')
        await press(); await asyncio.sleep(0.9); await host.screenshot(path='shots/h7-countdown.png'); await phones[0].screenshot(path='shots/p6-countdown.png')
        assert 'บอส' not in (await host.inner_text('.flex-1.w-full')), 'leak during countdown'
        await host.wait_for_selector('text=7 โหวต', timeout=8000); await asyncio.sleep(1.8); await host.screenshot(path='shots/h8-shown1.png')
        n_polaroids = await host.locator('img.slap.object-cover').count()
        assert n_polaroids == 3, n_polaroids
        print('✓ rank-1 reveal shows 3 extra photos as polaroids + rotating main photo')
        await phones[0].wait_for_selector('text=นายติดอันดับ 1', timeout=8000); await phones[0].screenshot(path='shots/p7-mine1.png'); print('✓ rank 1 = บอส after countdown, synced to phones')
        assert 'คำถามถัดไป' not in await host.inner_text('body'), 'should wait for podium press'
        await asyncio.sleep(1); await press(); await host.wait_for_selector('button:has-text("คำถามถัดไป")'); await asyncio.sleep(1.2); await host.screenshot(path='shots/h9-podium.png')
        await phones[1].wait_for_selector('text=รอคำถามถัดไป', timeout=8000); await phones[1].screenshot(path='shots/p8-podium.png'); print('✓ final podium on host & phones')
        # ---------- GAME 1: elimination mode
        await host.click('button:has-text("กลับหน้ารอ")'); await asyncio.sleep(1)
        await mode_vote('ชนะแล้วหายไป')
        await phones[1].wait_for_selector('text=โหมดตัดคนชนะ', timeout=8000)
        for _ in range(20):
            if all(x.state and x.state.get('round') and x.state['round'].get('elim') and not x.state['round']['closed'] for x in bots): break
            await asyncio.sleep(0.5)
        ts=[threading.Thread(target=bots[k].vote,args=(ids[0] if k<10 else ids[1],)) for k in range(15)]; [t.start() for t in ts]; [t.join() for t in ts]
        assert not any(x.errors for x in bots), [x.errors for x in bots if x.errors]
        await asyncio.sleep(1); await press()
        await host.wait_for_selector('text=ปิดโหวตแล้ว!', timeout=8000)
        for _ in range(4): await press()
        await host.wait_for_selector('text=ถูกตัด!', timeout=9000); await asyncio.sleep(1.2); await host.screenshot(path='shots/h17-elim-winner.png')
        await press(); await host.wait_for_selector('button:has-text("คำถามถัดไป")', timeout=8000); await asyncio.sleep(0.8)
        await press()
        await phones[1].wait_for_selector('text=ชนะไปแล้ว', timeout=8000)
        assert await phones[1].locator('#root button:has-text("บอส")').is_disabled()
        await phones[1].screenshot(path='shots/p16-elim-vote.png'); await host.screenshot(path='shots/h18-elim-vote.png')
        print("✓ elimination mode: rank-1 winner (บอส) is crossed out and can't be voted in the next round")

        # ---------- GAME 2
        import subprocess  # game 2 is random now: keep only บอส's shadow round enabled so the vote plan matches
        subprocess.run(['psql','-h','/tmp','-p','54322','-U','postgres','-d','pg','-qc',"update shadow_rounds set enabled = coalesce(person_id = (select id from people where name='บอส'), false)"],check=True)
        await host.click('button:has-text("กลับหน้ารอ")'); await asyncio.sleep(1); await host.click('button:has-text("เกม 2: Who is this shadow?")')
        await phones[0].wait_for_selector('img[alt=shadow]', timeout=8000); await asyncio.sleep(0.5)
        await host.screenshot(path='shots/h10-shadow.png'); await phones[0].screenshot(path='shots/p9-shadow.png'); print('✓ shadow round on all screens')
        await ui_vote(phones[0],'บอส') if False else None
        async def ui_answer(pg, t):
            await pg.click(f'#root button:text-is("{t}")'); await pg.click('button:has-text("ยืนยัน!")'); await pg.wait_for_selector('text=ตอบแล้ว!')
        await ui_answer(phones[0],'บอส'); await ui_answer(phones[1],'บอส'); await ui_answer(phones[2],'มิ้นท์'); await ui_answer(phones[3],'บอส')
        for _ in range(20):
            if all(x.state and x.state['round'] and x.state['round']['game']=='shadow' for x in bots): break
            await asyncio.sleep(0.5)
        ts=[threading.Thread(target=bots[k].vote,args=(ids[0] if k<12 else ids[1],)) for k in range(25)]; [t.start() for t in ts]; [t.join() for t in ts]
        await host.wait_for_selector('text=หมดเวลา! ใครกันนะ?', timeout=10000)
        await press(); await asyncio.sleep(0.8); await host.screenshot(path='shots/h11-shadow-cd.png')
        await host.wait_for_selector('text=ตอบถูก', timeout=8000); await asyncio.sleep(1.6); await host.screenshot(path='shots/h12-shadow-shown.png')
        try: await phones[0].wait_for_selector('text=ถูกต้อง!', timeout=8000)
        except Exception:
            await phones[0].screenshot(path='shots/DEBUG-p0.png'); print('DEBUG body:', (await phones[0].inner_text('body'))[:300]); raise
        await phones[0].screenshot(path='shots/p10-correct.png')
        await phones[2].wait_for_selector('text=ผิดจ้า', timeout=8000); await phones[2].screenshot(path='shots/p11-wrong.png')
        body=await host.inner_text('body'); assert '15' in body and '/ 29' in body, body[-300:]; print('✓ shadow reveal: 15/29 correct; phones show right/wrong')
        # ---------- GAME 2 (new): standalone choice puzzle
        subprocess.run(['psql','-h','/tmp','-p','54322','-U','postgres','-d','pg','-qc',"update shadow_rounds set enabled = (person_id is null)"],check=True)
        await host.click('button:has-text("กลับหน้ารอ")'); await asyncio.sleep(1); await host.click('button:has-text("เกม 2: Who is this shadow?")')
        await phones[0].wait_for_selector('text=จอทีวี + คีย์บอร์ด', timeout=8000); await asyncio.sleep(0.6)
        await host.screenshot(path='shots/h15-puzzle-vote.png'); await phones[0].screenshot(path='shots/p14-puzzle-vote.png')
        async def ui_choice(pg, t):
            await pg.click(f'#root button:has-text("{t}")'); await pg.click('button:has-text("ยืนยัน!")'); await pg.wait_for_selector('text=ตอบแล้ว!')
        await ui_choice(phones[0],'จอทีวี + คีย์บอร์ด'); await ui_choice(phones[1],'โน้ตบุ๊ก'); await ui_choice(phones[2],'โน้ตบุ๊ก'); await ui_choice(phones[3],'จอทีวี + คีย์บอร์ด')
        for _ in range(20):
            if all(x.state and x.state['round'] and x.state['round'].get('choices') for x in bots): break
            await asyncio.sleep(0.5)
        ts=[threading.Thread(target=bots[k].vote,kwargs={'choice': 1 if k<8 else (0 if k<20 else 2)}) for k in range(25)]; [t.start() for t in ts]; [t.join() for t in ts]
        assert not any(x.errors for x in bots), [x.errors for x in bots if x.errors]
        await host.wait_for_selector('text=หมดเวลา! อะไรกันนะ?', timeout=10000)
        await press(); await host.wait_for_selector('text=ตอบถูก', timeout=8000); await asyncio.sleep(2.2)
        await host.screenshot(path='shots/h16-puzzle-reveal.png')
        body=await host.inner_text('body'); assert 'ตอบถูก 10 / 29' in body, body[-400:]
        await phones[0].wait_for_selector('text=ถูกต้อง!', timeout=8000); await phones[1].wait_for_selector('text=ผิดจ้า', timeout=8000)
        await phones[0].screenshot(path='shots/p15-puzzle-correct.png')
        print('✓ choice puzzle: phones answer A/B/C, host reveals answer + per-choice counts (10/29 correct)')
        await host.click('button:has-text("ตารางคะแนน")'); await asyncio.sleep(1.5); await host.screenshot(path='shots/h13-leader.png'); await phones[0].screenshot(path='shots/p12-leader.png')
        lb=bots[0].state; 
        # reconnect test: reload a phone mid-game, it keeps identity
        await phones[3].reload(); await phones[3].wait_for_selector('text=ตารางคะแนน', timeout=8000)
        assert 'นายอยู่อันดับ' in await phones[3].inner_text('body'); print('✓ reloaded phone rejoined with same identity')
        host.on('dialog', lambda d: asyncio.ensure_future(d.accept()))
        assert await host.locator('a:has-text("หลังบ้าน")').count() == 1
        await host.click('button:has-text("จบเกม · สรุปคะแนน")'); await host.wait_for_selector('text=จบเกม! ขอบคุณทุกคน')
        print('✓ "จบเกม · สรุปคะแนน" button ends game and shows final scores; host has "หลังบ้าน" link')
        await phones[0].wait_for_selector('text=ออกไปหน้าแรก', timeout=8000); await phones[0].screenshot(path='shots/p13-ended.png', full_page=True); await host.screenshot(path='shots/h14-ended.png')
        await host.click('button:has-text("เปิดห้องเล่นต่อ")'); await host.wait_for_selector('text=รหัสห้อง', timeout=8000)
        await phones[0].wait_for_selector('text=เข้าห้องแล้ว', timeout=8000)
        await mode_vote('โหวตได้ทุกคน'); await phones[0].wait_for_selector('text=ตัวเอง', timeout=8000)
        print('✓ ended game -> "เปิดห้องเล่นต่อ" -> phones back in lobby automatically -> new round plays')
        p1 = await host.inner_text('body')
        await press(); await host.wait_for_selector('text=ไม่มีใครโหวตข้อนี้เลย!', timeout=8000)
        await host.wait_for_selector('button:has-text("คำถามถัดไป")', timeout=5000); await press()
        await host.wait_for_selector('button:has-text("ปิดโหวต")', timeout=8000); await phones[0].wait_for_selector('text=ตัวเอง', timeout=8000)
        print('✓ round with no votes -> "คำถามถัดไป" works')
        # session-loss recovery: corrupt the phone's access token (as if it expired and refresh failed to apply)
        before = await phones[2].evaluate("JSON.parse(localStorage.getItem('partygame-auth')).user.id")
        await phones[2].evaluate("(()=>{const k='partygame-auth';const s=JSON.parse(localStorage.getItem(k));s.access_token='broken.token.x';s.expires_at=Math.floor(Date.now()/1000)+3000;localStorage.setItem(k,JSON.stringify(s))})()")
        await host.click('button:has-text("กลับหน้ารอ")')
        await phones[2].wait_for_selector('text=เข้าห้องแล้ว', timeout=12000)
        await asyncio.sleep(3)
        after = await phones[2].evaluate("JSON.parse(localStorage.getItem('partygame-auth')).user.id")
        body = await phones[2].inner_text('body')
        assert before == after and 'เน็ตสะดุด' not in body and 'permission' not in body, (before, after, body[:200])
        print('✓ phone with broken login token recovered by itself, same identity, no error shown')
        for x in bots: x.alive=False
        st=json.loads(urllib.request.urlopen(API+'/__stats').read()); print('server stats', st)
        print('ERRORS', errs)
        await b.close()
asyncio.run(main())
