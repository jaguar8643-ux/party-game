import asyncio
from playwright.async_api import async_playwright
BASE='http://localhost:4173'
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox','--autoplay-policy=no-user-gesture-required'])
        ctx=await b.new_context(viewport={'width':1600,'height':900}); page=await ctx.new_page()
        errs=[]; page.on('pageerror',lambda e:errs.append(str(e)))
        await page.goto(BASE+'/draw')
        await page.fill('input[type=email]','admin@party.test'); await page.fill('input[type=password]','secret123'); await page.click('button:has-text("เข้าสู่ระบบ")')
        await page.wait_for_selector('text=ใครจะได้ของขวัญ?')
        await page.fill('input[placeholder="พิมพ์ชื่อแล้วกด Enter"]','บอส'); await page.keyboard.press('Enter')
        await page.click('button:has-text("วางหลายชื่อ")')
        await page.fill('textarea','มิ้นท์\nฟ้า\nเจเจ, ปาล์ม\nต้นข้าว\nบอส\nแสตมป์ แซงคูส\nไททันทีวีแมน')
        await page.click('button:has-text("เพิ่มทั้งหมด")'); await page.wait_for_selector('text=ซ้ำ 1 ชื่อ')
        assert await page.locator('text=รายชื่อ (8)').count()==1
        # แก้ชื่อ
        chip=page.locator('span.chip', has_text='ฟ้า').first
        await chip.locator('button[title="แก้ชื่อ"]').click()
        await page.locator('form input.input.w-40').fill('ฟ้าใส'); await page.keyboard.press('Enter')
        await page.wait_for_selector('span.chip:has-text("ฟ้าใส")')
        # ลบชื่อ
        await page.locator('span.chip', has_text='ต้นข้าว').locator('button[title="ลบชื่อ"]').click()
        assert await page.locator('text=รายชื่อ (7)').count()==1
        print('✓ add / bulk paste (dup skipped) / edit / delete names')
        await page.keyboard.press('Escape'); await page.mouse.click(5,300)
        await page.click('button:has-text("สุ่มเลย!")', force=True); await asyncio.sleep(2.5); await page.screenshot(path='shots/d1-spinning.png')
        await page.wait_for_selector('text=ยินดีด้วย!', timeout=12000); await asyncio.sleep(1.5); await page.screenshot(path='shots/d2-winner.png')
        w1=(await page.locator('div.fixed .card div.font-black').inner_text()).strip()
        await page.keyboard.press('Space'); await page.wait_for_selector('text=ยินดีด้วย!', state='detached')
        assert await page.locator('text=ผู้โชคดี (1)').count()==1 and await page.locator('text=เหลือลุ้น 6 คน').count()==1
        print('✓ spin -> winner', w1, '-> listed, removed from pool')
        await page.reload(); await page.wait_for_selector('text=ผู้โชคดี (1)'); print('✓ names + winners survive reload')
        # สุ่มจนหมด แล้วต้องขึ้นข้อความ
        for i in range(6):
            await page.keyboard.press('Space'); await page.wait_for_selector('text=ยินดีด้วย!', timeout=12000); await page.keyboard.press('Space')
            await page.wait_for_selector('text=ยินดีด้วย!', state='detached')
        ws=await page.locator('.card-sm span.flex-1').all_inner_texts()
        assert len(ws)==7 and len(set(ws))==7, ws
        await page.keyboard.press('Space'); await page.wait_for_selector('text=ทุกคนได้รางวัลแล้ว')
        await page.screenshot(path='shots/d3-all.png')
        print('✓ 7 draws, no repeats, then "everyone won" message')
        assert not errs, errs; print('✓ no page errors')
        await b.close()
asyncio.run(main())
