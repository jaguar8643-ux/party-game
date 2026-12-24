import asyncio, re
from playwright.async_api import async_playwright
BASE='http://localhost:4173'
NAMES=['บอส','มิ้นท์','ฟ้า','เจเจ','ปาล์ม','ต้นข้าว']+[f'เพื่อน{i:02d}' for i in range(7,30)]
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox','--autoplay-policy=no-user-gesture-required'])
        ctx=await b.new_context(viewport={'width':1280,'height':900}); page=await ctx.new_page()
        errs=[]; page.on('pageerror',lambda e:errs.append(str(e)))
        page.on('console',lambda m: errs.append(m.text) if m.type=='error' and 'realtime' not in m.text and 'WebSocket' not in m.text and '404' not in m.text else None)
        await page.goto(BASE+'/admin')
        await page.fill('input[type=email]','admin@party.test'); await page.fill('input[type=password]','wrong')
        await page.click('button:has-text("เข้าสู่ระบบ")'); await page.wait_for_selector('text=อีเมลหรือรหัสผ่านไม่ถูกต้อง'); print('✓ wrong password rejected')
        await page.fill('input[type=password]','secret123'); await page.click('button:has-text("เข้าสู่ระบบ")')
        await page.wait_for_selector('h1:has-text("หลังบ้าน")'); print('✓ admin login')
        await page.click('button:has-text("บุคคล")')
        await page.fill('textarea', '\n'.join(NAMES)); await page.click('button:has-text("＋ เพิ่ม")')
        await page.wait_for_selector('text=เพิ่ม 29 คนแล้ว'); await page.wait_for_timeout(800); print('✓ bulk added 29 people')
        cards=page.locator('main div.p-4.card')
        for i in range(6):
            card=cards.nth(i); inputs=card.locator('input[type=file]')
            await inputs.nth(0).set_input_files(f'assets/photo{i}.png')
            if i<2: await inputs.nth(1).set_input_files(f'assets/voice{i}.wav')
            if i==0:
                await card.locator('input[type=file][multiple]').set_input_files(['assets/photo2.png','assets/photo3.png','assets/photo4.png'])
                await page.wait_for_timeout(300)
                await page.screenshot(path='shots/a1-person-preview.png')
            await card.locator('button:has-text("บันทึก")').click()
            await page.wait_for_selector(f'text=บันทึก {NAMES[i]} แล้ว'); await page.wait_for_timeout(300)
        assert await cards.nth(0).locator('text=รูปเงา').count() == 0
        print('✓ uploaded photo(/voice) for 6 people via UI (3 extra photos for บอส); People tab has no shadow slot')
        await page.screenshot(path='shots/a2-people.png')
        await page.click('button:has-text("เกม 2: เงา")'); await page.wait_for_timeout(500)
        for i in range(6):
            await page.click('button:has-text("เพิ่มโจทย์ใหม่")'); await page.wait_for_timeout(300)
            nw = page.locator('div.card.p-4', has_text='โจทย์ใหม่').first
            await nw.locator('button:has-text("ทายเพื่อน")').click()
            await nw.locator('select').nth(1).select_option(label=NAMES[i])
            if i == 0:
                # รูปของเพื่อนในแท็บบุคคลต้องไม่โผล่มาในโจทย์ (ไม่ลิงก์กัน)
                assert await nw.locator('img').count() == 0, 'puzzle borrowed photo from People tab'
            fi = nw.locator('input[type=file]')
            await fi.nth(1).set_input_files(f'assets/photo{i}.png')
            if i == 5:
                await nw.locator('button:has-text("สร้างจากรูปเฉลย")').click(); await page.wait_for_timeout(600)
            else:
                await fi.nth(0).set_input_files(f'assets/shadow{i}.png')
            await nw.locator('button:has-text("บันทึก")').click(); await page.wait_for_selector('text=บันทึกโจทย์แล้ว'); await page.wait_for_timeout(700)
        print('✓ 6 "guess the friend" puzzles created with their own shadow/photo (1 shadow auto-generated); no photos borrowed from People')
        await page.click('button:has-text("เพิ่มโจทย์ใหม่")'); await page.wait_for_timeout(300)
        nw = page.locator('div.card.p-4', has_text='โจทย์ใหม่').first
        fi = nw.locator('input[type=file]')
        await fi.nth(0).set_input_files('assets/shadow1.png'); await fi.nth(1).set_input_files('assets/portrait.png')
        await fi.nth(3).set_input_files(['assets/meme0.png'])
        ch = nw.locator('input[placeholder^="เช่น"], input[placeholder="ตัวเลือก"]')
        await ch.nth(0).fill('โน้ตบุ๊ก'); await ch.nth(1).fill('จอทีวี + คีย์บอร์ด'); await ch.nth(2).fill('ไมโครเวฟ')
        await nw.locator('input[type=radio]').nth(1).check()
        await page.screenshot(path='shots/a3b-puzzle-edit.png')
        await nw.locator('button:has-text("บันทึก")').click(); await page.wait_for_selector('text=บันทึกโจทย์แล้ว'); await page.wait_for_timeout(500)
        print('✓ standalone choice puzzle created via UI (shadow, photo, extra photo, 3 choices)')
        await page.screenshot(path='shots/a3-shadows.png')
        await page.click('button:has-text("เกม 1: คำถาม")'); await page.wait_for_timeout(500)
        await page.fill('input[placeholder^="พิมพ์คำถามใหม่"]','ใครหลับในคาบเก่งที่สุด? 😴'); await page.keyboard.press('Enter')
        await page.wait_for_selector('text=เพิ่มคำถามแล้ว'); print('✓ question added')
        await page.screenshot(path='shots/a4-questions.png')
        await page.click('nav button:has-text("เสียง")'); await page.wait_for_timeout(500)
        row=page.locator('div.p-3.card-sm', has_text='เสียงตอนเปิดรูป')
        await row.locator('input[type=file]').set_input_files(['assets/voice1.wav','assets/voice0.wav'])
        await row.locator('button:has-text("บันทึก 2 ไฟล์")').click(); await page.wait_for_selector('text=บันทึกเสียงแล้ว (2 ไฟล์)')
        await row.locator('input[type=file]').set_input_files('assets/voice0.wav')
        await row.locator('button:has-text("บันทึก 1 ไฟล์")').click(); await page.wait_for_selector('text=บันทึกเสียงแล้ว (3 ไฟล์)')
        assert await row.locator('text=ใช้ไฟล์ที่อัปโหลด 3 ไฟล์ (สุ่มเล่น)').count()==1
        page.once('dialog', lambda d: asyncio.ensure_future(d.accept()))
        await row.locator('button[title="ลบไฟล์นี้"]').first.click(); await page.wait_for_selector('text=ลบไฟล์เสียงแล้ว')
        assert await row.locator('text=ใช้ไฟล์ที่อัปโหลด 2 ไฟล์ (สุ่มเล่น)').count()==1
        r1=page.locator('div.p-3.card-sm', has_text='ผู้เล่นเข้าห้อง')
        await r1.locator('input[type=file]').set_input_files('assets/voice1.wav')
        await r1.locator('button:has-text("บันทึก 1 ไฟล์")').click(); await page.wait_for_selector('text=บันทึกเสียงแล้ว (1 ไฟล์)')
        await page.reload(); await page.click('nav button:has-text("เสียง")'); await page.wait_for_timeout(600)
        assert await row.locator('text=ใช้ไฟล์ที่อัปโหลด 2 ไฟล์').count()==1 and await r1.locator('text=ใช้ไฟล์ที่อัปโหลด 1 ไฟล์').count()==1
        assert await page.locator('text=ตอนเปิดเผยรูป').count()==0
        print('✓ ONE merged reveal-sound slot: upload 2+1, delete 1, other slot kept, survives reload')
        await page.screenshot(path='shots/a5-sounds.png')
        await page.click('nav button:has-text("สติกเกอร์มีม")'); await page.wait_for_timeout(500)
        await page.screenshot(path='shots/a6-stickers-empty.png')
        for cat, files in [('ตอนเฉลย / ชนะ', ['assets/meme0.png','assets/meme1.png']), ('ตอนพลาด / หมดเวลา', ['assets/meme2.png'])]:
            await page.locator('div.card-sm.p-4', has_text=cat).locator('input[type=file]').set_input_files(files)
            await page.wait_for_selector(f'text=เพิ่มสติกเกอร์ {len(files)} รูปแล้ว'); await page.wait_for_timeout(600)
        print('✓ meme stickers uploaded (win x2, fail x1)')
        await page.screenshot(path='shots/a7-stickers.png')
        print('ERRORS', errs); await b.close()
asyncio.run(main())
