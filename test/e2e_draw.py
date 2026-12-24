import asyncio, subprocess
from playwright.async_api import async_playwright
BASE='http://localhost:4173'
def psql(q): return subprocess.run(['psql','-h','/tmp','-p','54322','-U','postgres','-d','pg','-tAq','-c',q],capture_output=True,text=True,check=True).stdout.strip()
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox','--autoplay-policy=no-user-gesture-required'])
        errs=[]
        def watch(pg, tag): pg.on('pageerror',lambda e:errs.append(f'{tag}: {e}'))
        host=await (await b.new_context(viewport={'width':1600,'height':900})).new_page(); watch(host,'host')
        await host.goto(BASE+'/host'); await host.fill('input[type=email]','admin@party.test'); await host.fill('input[type=password]','secret123')
        await host.click('button:has-text("เข้าสู่ระบบ")'); await host.click('button:has-text("สร้างห้อง")')
        await host.wait_for_url('**/host/*'); code=host.url.rsplit('/',1)[1]
        ph=await (await b.new_context(viewport={'width':390,'height':844},is_mobile=True,has_touch=True)).new_page(); watch(ph,'phone')
        await ph.goto(f'{BASE}/join/{code}'); await ph.click('button:has-text("บอส")'); await ph.click('button:has-text("ใช่ เข้าเกม!")'); await ph.wait_for_selector('text=เข้าห้องแล้ว')
        await host.click('button:has-text("จัดการ")'); await host.click('button:has-text("ชื่อจับของขวัญ")')
        host.once('dialog', lambda dlg: asyncio.ensure_future(dlg.accept()))
        await host.click('button:has-text("ใส่ ก–ฮ ให้อัตโนมัติ")'); await host.wait_for_selector('text=บันทึกแล้ว')
        inp=host.locator('label.card-sm', has_text='บอส').locator('input')
        await inp.fill('ของขวัญพิเศษ'); await inp.press('Enter'); await asyncio.sleep(0.8)
        assert psql("select draw_label from people where name='บอส'")=='ของขวัญพิเศษ'
        assert psql("select draw_label from people where name='มิ้นท์'") in 'กขฃคฅฆงจฉชซฌญ'
        print('✓ gift names (ก–ฮ auto + typed) saved from host panel')
        await host.click('button:has-text("ย่อ")')
        await host.click('button:has-text("สุ่มจับรางวัล")')
        await host.wait_for_selector('text=Host กดสุ่มคนแรก'); await ph.wait_for_selector('text=รอ Host สุ่มคนแรก', timeout=8000)
        await host.screenshot(path='shots/d0-idle.png'); print('✓ draw opened on host + phone (names from People tab)')
        await host.keyboard.press('Space'); await host.wait_for_selector('text=กำลังสุ่ม…'); await ph.wait_for_selector('text=กำลังสุ่ม…', timeout=8000)
        await asyncio.sleep(2.5); await host.screenshot(path='shots/d1-spinning.png')
        await host.wait_for_selector('text=ยินดีด้วย!', timeout=10000)
        room=psql(f"select id from rooms where code='{code}'")
        w1=psql(f"select p.name from draw_wins w join people p on p.id=w.person_id where w.room_id='{room}' order by w.created_at desc limit 1")
        await ph.wait_for_selector(f'text={w1}', timeout=8000)
        lab=psql(f"select draw_label from people where name='{w1}'")
        assert await host.locator(f'text={lab} คือ').count()==1, lab
        print('✓ host spin -> reel stops -> winner', w1, 'shown on host and phone')
        # บังคับให้ "บอส" เป็นคนเดียวที่เหลือ + อีก 1 คน เพื่อทดสอบปุ่มบนมือถือ
        psql(f"delete from draw_wins where room_id='{room}'")
        psql(f"insert into draw_wins(room_id, person_id, show_at) select '{room}', id, now()-interval '1 minute' from people where name not in ('บอส','มิ้นท์')")
        await asyncio.sleep(2.5)
        await host.keyboard.press('Space')   # สุ่มแทน
        await host.wait_for_selector('text=กำลังสุ่ม…', timeout=8000)
        await host.wait_for_selector('text=ยินดีด้วย!', timeout=10000)
        w2=psql(f"select p.name from draw_wins w join people p on p.id=w.person_id where w.room_id='{room}' order by w.created_at desc limit 1")
        if w2 != 'บอส':   # ได้มิ้นท์ → เอาออกแล้วสุ่มใหม่ (เหลือบอสคนเดียวแน่นอน)
            psql(f"update draw_wins set show_at = now()-interval '2 second' where room_id='{room}'")
            psql(f"insert into draw_wins(room_id, person_id, show_at) select '{room}', id, now()-interval '1 second' from people where name='มิ้นท์' and not exists (select 1 from draw_wins where room_id='{room}' and person_id=people.id)")
            await asyncio.sleep(2.5); await host.keyboard.press('Space'); await host.wait_for_selector('text=ยินดีด้วย!', timeout=12000)
        await ph.wait_for_selector('text=ถึงตานายแล้ว!', timeout=8000)
        await asyncio.sleep(1.5); await host.screenshot(path='shots/d2-winner-photos.png'); await ph.screenshot(path='shots/d3-phone-myturn.png')
        assert await host.locator('text=กดสุ่มต่อบนมือถือเลย').count()==1
        print('✓ winner (บอส) reveal shows all their photos; phone gets "ถึงตานายแล้ว!" button')
        psql(f"delete from draw_wins where room_id='{room}' and person_id=(select id from people where name='มิ้นท์')")
        await asyncio.sleep(1)
        await ph.click('button:has-text("ถึงตานายแล้ว!")', force=True)
        await host.wait_for_selector('text=บอส เป็นคนกดสุ่ม', timeout=8000); await ph.wait_for_selector('text=กำลังสุ่ม…')
        await host.wait_for_selector('text=ยินดีด้วย!', timeout=10000); await host.wait_for_selector('text=มิ้นท์')
        await asyncio.sleep(1.2); await host.screenshot(path='shots/d4-label-reveal.png')
        await host.wait_for_selector('text=สุ่มครบทุกคนแล้ว!')
        print('✓ phone spin -> next winner revealed -> "สุ่มครบทุกคนแล้ว"')
        await host.click('button:has-text("ปิดสุ่มรางวัล")'); await ph.wait_for_selector('text=เข้าห้องแล้ว', timeout=8000)
        print('✓ close draw -> phone back to lobby')
        assert not errs, errs; print('✓ no page errors')
        await b.close()
asyncio.run(main())
