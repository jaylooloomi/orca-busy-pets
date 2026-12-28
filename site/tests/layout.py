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
  const selector = 'nav,.brand,#language,.cta,header,h1,header p,article,.scene,.row,#pause,#swim,#ocean,.reserve,small,#bar,#track,.tools,label,input,.ticks,section,h2,#tiers,#tiers>div,.pair,h3,li,#install>*,details,summary,footer,footer>*'
  for (const [i,el] of [...document.querySelectorAll(selector)].entries()) {
    const {x,y,width,height} = el.getBoundingClientRect()
    result[i+el.tagName+el.id] = [x,y+scrollY,width,height]
  }
  for (const el of document.querySelectorAll('body,body *:not(svg *)')) {
    if (el.clientWidth && el.scrollWidth > el.clientWidth+1)
      throw Error(el.outerHTML.slice(0,100)+' overflow '+el.scrollWidth+'/'+el.clientWidth)
  }
  // Measure rendered text, since fixed hit areas can conceal misalignment.
  function near(label, actual, expected) {
    if (Math.abs(actual-expected)>1)
      throw Error(document.documentElement.lang+' '+innerWidth+' '+label+' '+actual+' vs '+expected)
  }
  function textBox(selector) {
    const range = document.createRange()
    range.selectNodeContents(document.querySelector(selector))
    return range.getBoundingClientRect()
  }
  const rect = selector => document.querySelector(selector).getBoundingClientRect()
  near('pause',textBox('#pause').right,rect('.scene .row').right)
  near('summary',textBox('summary .active').left,rect('main').left)
  near('license',textBox('footer strong .active').left,rect('main').left)
  const center = rect('footer>span')
  near('footer center',center.left+center.width/2,rect('main').left+rect('main').width/2)
  near('docs',textBox('#docs .active').right,rect('main').right)
  for (const el of document.querySelectorAll('header p,.pair p,.pair h3[data-copy]')) {
    const copy = el.querySelector('.active')
    near(el.dataset.copy,copy.getBoundingClientRect().top,el.getBoundingClientRect().top)
  }
  if (document.querySelector('#options.open'))
    near('menu',rect('#options').right,rect('#language').right)
  return result
}"""


async def check(browser, width, lang, reference=None):
    page = await browser.new_page(viewport={"width": width, "height": 900}, locale=lang)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.on("request", lambda r: errors.append(r.url) if not r.url.startswith(url) else None)
    await page.goto(url)
    menu = page.locator("#language")
    panel = page.get_by_role("listbox")
    assert await menu.get_attribute("aria-label")
    assert await panel.count() == 0
    if lang == "en":
        await page.keyboard.press("Tab")
        await page.keyboard.press("Enter")
        await page.keyboard.press("End")
        assert await page.locator("[role=option]:focus").get_attribute("lang") == "ko"
        await page.keyboard.press("Home")
        await page.keyboard.type("deu")
        assert await page.locator("[role=option]:focus").get_attribute("lang") == "de"
        await page.keyboard.press("ArrowUp")
        await page.keyboard.press("ArrowDown")
        await page.keyboard.press("Escape")
        assert await menu.evaluate("el => el === document.activeElement")
        await menu.click()
        await page.mouse.click(2,2)
        assert await menu.evaluate("el => el === document.activeElement")
        assert await menu.get_attribute("aria-expanded") == "false"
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
    await menu.click()
    assert await panel.get_attribute("aria-label")
    assert await panel.get_by_role("option").count() == 11
    assert await panel.locator("[aria-selected=true]").get_attribute("lang") == lang
    assert await page.evaluate(boxes) == start
    assert await panel.evaluate("""e => {
        const r=e.getBoundingClientRect()
        return r.left>=0 && r.top>=0 && r.right<=innerWidth && r.bottom<=innerHeight
    }""")
    await page.keyboard.press("Enter")
    await page.evaluate("scrollTo(0,600)")
    for value in ["de" if lang == "en" else "en", lang]:
        await page.evaluate("""value => {
          document.querySelector('#language').click()
          document.querySelector('[role=option][lang="'+value+'"]').click()
        }""", value)
        assert await page.evaluate("scrollY") == 600
    assert "?lang="+lang in page.url
    t = table["zh" if lang == "zh-Hans" else lang]
    assert await page.locator("#actual").inner_text() == t["count"].format(n=23, m=0)
    tip = t["tipSep"].join(t[k].format(n=n) for k,n in
                           zip(["tipWait","tipWork","tipDone"], [0,23,18]))
    assert await page.locator("#bar").get_attribute("data-tip") == tip
    await page.emulate_media(color_scheme="dark", reduced_motion="reduce")
    await page.wait_for_function("document.querySelector('#pause').classList.contains('paused')")
    await menu.evaluate("el => el.click()")
    assert await page.evaluate(boxes) == start
    await page.keyboard.press("Escape")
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
        await page.set_viewport_size({"width":360,"height":280})
        await page.goto(url+"?lang="+target)
        await menu.click()
        await page.keyboard.press("End")
        assert await panel.evaluate("e => e.scrollTop>0 && e.getBoundingClientRect().bottom<=innerHeight")
        await page.keyboard.press("Escape")
        await page.goto(url)
        assert await menu.evaluate("e => e.value") == lang
        await page.goto(url+"?lang="+target+"#install")
        assert await page.locator("html").get_attribute("lang") == target
    assert not errors, errors
    await page.close()
    return start


async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch()
        languages = ["zh-Hans" if k=="zh" else k for k in table if k!="en"]
        for width in [360,390,768,1024,1440,1920]:
            base = await check(browser,width,"en")
            for i in range(0,len(languages),3):
                await asyncio.gather(*(check(browser,width,k,base) for k in languages[i:i+3]))
            print(width, "passed")
        await browser.close()


asyncio.run(main())
