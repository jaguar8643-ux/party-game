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
            if i==5:
                await card.locator('button:has-text("สร้างจากรูปโปรไฟล์")').click(); await page.wait_for_timeout(500)
            else:
                await inputs.nth(1).set_input_files(f'assets/shadow{i}.png')
            if i<2: await inputs.nth(2).set_input_files(f'assets/voice{i}.wav')
            if i==0:
                await card.locator('input[type=file][multiple]').set_input_files(['assets/photo2.png','assets/photo3.png','assets/photo4.png'])
                await page.wait_for_timeout(300)
                await page.screenshot(path='shots/a1-person-preview.png')
            await card.locator('button:has-text("บันทึก")').click()
            await page.wait_for_selector(f'text=บันทึก {NAMES[i]} แล้ว'); await page.wait_for_timeout(300)
        print('✓ uploaded photo/shadow(/voice) for 6 people via UI (1 shadow auto-generated, 3 extra photos for บอส)')
        await page.screenshot(path='shots/a2-people.png')
        await page.click('button:has-text("เกม 2: เงา")'); await page.click('button:has-text("เพิ่มทุกคนที่มีรูปเงา")')
        await page.wait_for_selector('text=เพิ่ม 6 โจทย์'); await page.wait_for_timeout(500); print('✓ 6 shadow rounds created')
        await page.screenshot(path='shots/a3-shadows.png')
        await page.click('button:has-text("เกม 1: คำถาม")'); await page.wait_for_timeout(500)
        await page.fill('input[placeholder^="พิมพ์คำถามใหม่"]','ใครหลับในคาบเก่งที่สุด? 😴'); await page.keyboard.press('Enter')
        await page.wait_for_selector('text=เพิ่มคำถามแล้ว'); print('✓ question added')
        await page.screenshot(path='shots/a4-questions.png')
        await page.click('nav button:has-text("เสียง")'); await page.wait_for_timeout(500)
        row=page.locator('div.p-3.card-sm', has_text='อันดับ 3 — ตอนเปิดเผยรูป')
        await row.locator('input[type=file]').set_input_files('assets/voice1.wav')
        await row.locator('button:has-text("บันทึก")').click(); await page.wait_for_selector('text=บันทึกเสียงแล้ว'); print('✓ custom sound uploaded')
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
