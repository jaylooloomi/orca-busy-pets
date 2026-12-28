"""Run with Python, Playwright Chromium and Node from the repository root."""
import asyncio
import json
import subprocess
from pathlib import Path

from playwright.async_api import async_playwright

url = Path("site/index.html").resolve().as_uri()
table = json.loads(subprocess.check_output([
    "node", "--input-type=module", "-e",
    "import {TABLE} from './src/i18n.js'; console.log(JSON.stringify(TABLE))"
]))
boxes = """() => {
  const result = {}
  const selector = 'nav,.brand,select,.cta,header,h1,header p,article,.scene,.row,#pause,#swim,#ocean,.reserve,small,#bar,.tools,label,input,.ticks,section,h2,#tiers,#tiers>div,.pair,h3,li,#install>*,details,summary,footer,footer>*'
  for (const [i,el] of [...document.querySelectorAll(selector)].entries()) {
    const {x,y,width,height} = el.getBoundingClientRect()
    result[i+el.tagName+el.id] = [x,y+scrollY,width,height]
  }
  for (const el of document.querySelectorAll('body,body *:not(svg *)')) {
    if (el.clientWidth && el.scrollWidth > el.clientWidth+1)
      throw Error(el.outerHTML.slice(0,100)+' overflow '+el.scrollWidth+'/'+el.clientWidth)
  }
  return result
}"""


async def check(browser, width, lang, reference=None):
    page = await browser.new_page(viewport={"width": width, "height": 900}, locale=lang)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.on("request", lambda r: errors.append(r.url) if not r.url.startswith(url) else None)
    await page.goto(url)
    if lang == 'en':
        await page.keyboard.press('Tab')
        await page.keyboard.press('End')
        assert await page.locator('select:focus').input_value() != 'en'
        await page.keyboard.press('Home')
    menu = page.get_by_role("combobox")
    assert await menu.input_value() == lang
    assert await menu.get_attribute("aria-label")
    assert (await page.locator(".cta").inner_text()).strip(" ?\u2193\u00a0")
    assert await page.locator("html").get_attribute("lang") == lang
    await page.evaluate("document.querySelector('details').open=true")
    assert await page.locator("#install > code").text_content() == (
        "orca plugin install jaylooloomi.busy-pets --catalog community")
    assert await page.locator("#install .active code").text_content() == "--approve <fingerprint>"
    assert await page.locator("#source").get_attribute("href") == await page.locator("#docs").get_attribute("href")
    assert await page.locator(".active .phrase").evaluate_all(
        "els => els.every(el => el.getClientRects().length === 1)")
    start = await page.evaluate(boxes)
    await page.evaluate("scrollTo(0,600)")
    for value in ["de" if lang == "en" else "en", lang]:
        await page.evaluate("""value => {
          const menu=document.querySelector('select')
          menu.value=value
          menu.dispatchEvent(new Event('change'))
        }""", value)
        assert await page.evaluate("scrollY") == 600
    assert "?lang="+lang in page.url
    t = table["zh" if lang == "zh-Hans" else lang]
    assert await page.locator("#actual").inner_text() == t["count"].format(n=23, m=0)
    tip = t["tipSep"].join(t[k].format(n=n) for k,n in
                           zip(["tipWait","tipWork","tipDone"], [0,23,18]))
    assert await page.locator("#bar").get_attribute("data-tip") == tip
    await page.emulate_media(color_scheme="dark", reduced_motion="reduce")
    await page.wait_for_function("document.querySelector('#pause').textContent.includes('▶')")
    for stop in range(8):
        await page.evaluate("""stop => {
          work.value=stop
          work.dispatchEvent(new Event('input'))
          document.querySelector('#wait').click()
          swim.click()
        }""", stop)
        current = await page.evaluate(boxes)
        for key, coords in (reference or start).items():
            for sample in [start,current]:
                assert all(abs(a-b)<=1 for a,b in zip(coords,sample[key])), (
                    width, lang, key, coords, sample[key])
    assert (await page.locator("#docs").get_attribute("href")).endswith(
        "README.zh-TW.md" if lang.startswith("zh") else "README.md")
    if width == 360:
        target = "ja" if lang == "en" else "en"
        await page.goto(url+"?lang="+target+"#install")
        assert await page.locator("html").get_attribute("lang") == target
    assert not errors, errors
    await page.close()
    return start


async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch()
        languages = ["zh-Hans" if k=="zh" else k for k in table if k!="en"]
        for width in [360,390,768,1024,1440]:
            base = await check(browser,width,"en")
            for i in range(0,len(languages),3):
                await asyncio.gather(*(check(browser,width,k,base) for k in languages[i:i+3]))
            print(width, "passed")
        await browser.close()


asyncio.run(main())
