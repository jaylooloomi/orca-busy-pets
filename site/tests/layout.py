"""Layout, language and behaviour checks for site/index.html.

Run from the repository root with Python, Playwright Chromium and Node:

    python site/tests/layout.py [part of a check's name]

One browser runs every check, a few pages at a time:
- languages: at six widths, switching between the 11 languages moves no component, in several demo states;
- loading: each language opens from the browser locale and from ?lang=, with the plugin's own words;
- behaviour: the press, the reply, the settings, the copy button, the language list, reduced motion;
- pets: the sea shows every pet of the tier, whole, at every slider stop and all through the lap;
- scale: the pets on the scale stay inside their tile, in every language and all through the reveal;
- looks: text contrast in light and dark, calm and waiting; touch targets; no sideways scroll.
"""
import asyncio
import json
import subprocess
import sys
from pathlib import Path

from playwright.async_api import async_playwright

URL = Path("site/index.html").resolve().as_uri()
PLUGIN = json.loads(subprocess.check_output([
    "node", "--input-type=module", "-e",
    "import {TABLE, ACTIONS} from './src/i18n.js'; console.log(JSON.stringify({TABLE, ACTIONS}))"
]))
WORDS = {"zh-Hans" if k == "zh" else k: {**t, "press": PLUGIN["ACTIONS"][k]} for k, t in PLUGIN["TABLE"].items()}
WIDTHS = [360, 390, 768, 1024, 1440, 1920]
STOPS = [0, 1, 5, 10, 15, 20, 50, 101, 501]
COMMAND = "orca plugin install jaylooloomi.busy-pets --catalog community"

# Every component's box. Left out: drawings, the inside of a text cell, the moving pets and the floating list.
BOXES = """() => {
  const out = {}
  const all = document.querySelectorAll('#first, #first *:not(svg, svg *, #ocean, #ocean *, .bubble, #options, #options *, #tip, #said, [data-copy] *, .reserve *)')
  all.forEach((el, i) => {
    const r = el.getBoundingClientRect()
    out[i + ' ' + el.tagName + '#' + el.id + '.' + (el.dataset.copy || el.classList)] = [r.x, r.y + scrollY, r.width, r.height]
  })
  return out
}"""
# Boxes that may not change either when the numbers do.
PARTS = """() => ['.top', '.hero-copy', '.panel', '#work', '.asks', '#agents', '#pause', '#swim', '#counts', '.hint', '#bar',
  '#scale', '.cols', '.set', '.cmd', '#copy', 'footer'].concat([1, 2, 3].map(n => `#agents li:nth-child(${n})`)).map(s => {
    const r = document.querySelector(s).getBoundingClientRect(); return [s, r.x, r.y + scrollY, r.width, r.height] })"""
SPILL = """() => {
  if (document.documentElement.scrollWidth > innerWidth) return 'page is ' + document.documentElement.scrollWidth
  for (const el of document.querySelectorAll('[data-copy] > .on, .reserve > :first-child, #current')) {
    const box = (el.id ? el : el.parentElement).getBoundingClientRect(), range = document.createRange()
    range.selectNodeContents(el)
    const r = range.getBoundingClientRect()
    if (r.width && (r.right > innerWidth + 1 || r.right > box.right + 2 || r.left < box.left - 2 || r.bottom > box.bottom + parseFloat(getComputedStyle(el).fontSize) * .3))
      return (el.parentElement.dataset.copy || el.parentElement.id) + ': ' + el.textContent + ' ' + [r.right, box.right, r.bottom, box.bottom]
  }
}"""
TARGETS = """() => [...document.querySelectorAll('button, a, summary, input[type=range], .asks label, .seg label, label.row')]
  .map(el => [el.id || el.className || el.tagName, el.getBoundingClientRect()]).filter(([, r]) => r.width && (r.height < 44 || r.width < 44))
  .map(([n, r]) => n + ' ' + r.width + 'x' + r.height)"""
CONTRAST = """() => {
  const parse = c => { const n = c.match(/-?[\\d.]+(e-?\\d+)?/g).map(Number)
    return c.startsWith('color(') ? [n[0] * 255, n[1] * 255, n[2] * 255, n[3] ?? 1] : [n[0], n[1], n[2], n[3] ?? 1] }
  const over = (a, b) => [0, 1, 2].map(i => a[i] * a[3] + b[i] * (1 - a[3])).concat(1)
  const lum = c => { const [r, g, b] = c.map(v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b }
  const bad = [], seen = { lowest: 99, checked: 0 }
  const walk = document.createTreeWalker(document.querySelector('#first'), NodeFilter.SHOW_TEXT)
  while (walk.nextNode()) {
    const el = walk.currentNode.parentElement
    if (!walk.currentNode.data.trim() || el.closest('#options, .sr, #tip, :disabled') || getComputedStyle(el).visibility === 'hidden' || !el.getClientRects().length) continue
    const layers = []
    for (let p = el; p; p = p.parentElement) {
      if (p.id === 'swim') { layers.push(parse(getComputedStyle(document.querySelector('.wave.c')).fill)); break }
      let c = parse(getComputedStyle(p).backgroundColor)
      // A checked number's bubble is the input beside it.
      if (p.matches('.asks label')) c = parse(getComputedStyle(p.querySelector('input')).backgroundColor)
      if (c[3]) layers.push(c)
      if (c[3] === 1) break
    }
    const back = layers.reverse().reduce((b, a) => over(a, b))
    const style = getComputedStyle(el), a = lum(over(parse(style.color), back)), b = lum(back)
    const ratio = (Math.max(a, b) + .05) / (Math.min(a, b) + .05)
    const large = parseFloat(style.fontSize) >= 24 || parseFloat(style.fontSize) >= 18.66 && style.fontWeight >= 700
    seen.lowest = Math.min(seen.lowest, ratio); seen.checked++
    if (ratio < (large ? 3 : 4.5)) bad.push(el.textContent.trim().slice(0, 40) + ' ' + ratio.toFixed(2))
  }
  return { bad, ...seen }
}"""
# Animation frames that come only when a check calls frames(ms).
FRAMES = """(() => {
  let now = 0, waiting = []
  performance.now = () => now
  window.requestAnimationFrame = f => waiting.push(f)
  window.frames = ms => { now += ms; const due = waiting; waiting = []; due.forEach(f => f(now)) }
})()"""
# Pets of the sea seen whole: not cut by an edge, over another pet, under a control or deep in the front wave.
SEA = """() => {
  const box = e => e.getBoundingClientRect()
  const sea = box(document.querySelector('#swim')), pets = [...document.querySelectorAll('#ocean .pet')].map(box)
  const wave = box(document.querySelector('.wave.c')).top, under = ['.panel', '#get', '#counts', '.hint'].map(s => box(document.querySelector(s)))
  const meet = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
  const whole = pets.filter((r, i) => r.width > 40 && r.left >= Math.max(0, sea.left) && r.right <= Math.min(innerWidth, sea.right) && r.top >= sea.top
    && r.bottom - wave < r.height * .4 && !under.some(b => meet(r, b)) && !pets.some((b, j) => j !== i && meet(r, b)))
  const waves = [...document.querySelectorAll('#ocean .tilde')].filter(e => e.style.opacity > .9 && box(e).left >= 0 && box(e).right <= innerWidth)
  return { whole: whole.length, waves: waves.length, water: document.querySelector('#ocean .tilde').style.transform, track: document.querySelector('#track').textContent, boxes: pets.map(r => [r.left, r.top, r.right, r.bottom].map(Math.round)) }
}"""
SCALE = """() => {
  const bad = [], box = e => e.getBoundingClientRect()
  document.querySelectorAll('.pool').forEach((tile, n) => {
    const t = box(tile), pets = [...tile.querySelectorAll('svg')].map(box)
    if (pets.length !== n + 1) bad.push(`tile ${n + 1} has ${pets.length} pets`)
    pets.forEach((r, i) => {
      if (r.left < t.left || r.right > t.right || r.top < t.top || r.bottom > t.bottom) bad.push(`tile ${n + 1}, pet ${i + 1}: ${[r.left - t.left, t.right - r.right, r.top - t.top, t.bottom - r.bottom].map(Math.round)}`)
      if (pets.some((b, j) => j < i && r.left < b.right - 1 && b.left < r.right - 1 && r.top < b.bottom - 1 && b.top < r.bottom - 1)) bad.push(`tile ${n + 1}, pet ${i + 1} is on another`)
    })
  })
  return bad
}"""
SET = """([stop, wait]) => {
  const work = document.querySelector('#work')
  work.value = stop
  work.dispatchEvent(new Event('input', { bubbles: true }))
  document.querySelector(`[name=asks][value="${wait}"]`).click()
}"""
CHOOSE = "lang => { document.querySelector('#language').click(); document.querySelector(`#options [lang=${lang}]`).click() }"


def tip(lang, n, w):
    t = WORDS[lang]
    counts = [t["tipWait"].format(n=w), t["tipWork"].format(n=n), t["tipDone"].format(n=18)]
    return t["tipSep"].join(counts) + " · " + t["press"][1 if w else 0]


class Checks:
    def __init__(self, browser):
        self.browser, self.gate = browser, asyncio.Semaphore(6)

    async def run(self, name, check, *args, by_hand=False, **options):
        if not all(word in name for word in sys.argv[1:]):
            return "skipped"
        async with self.gate:
            context = await self.browser.new_context(**{"viewport": {"width": 1440, "height": 900}, "locale": "en", **options})
            page, errors = await context.new_page(), []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.on("console", lambda m: errors.append(m.text) if m.type in ("error", "warning") else None)
            page.on("request", lambda r: None if r.url.startswith((URL, "data:")) else errors.append(r.url))
            if by_hand:
                await page.add_init_script(FRAMES)
            await page.goto(URL)
            result = await check(page, *args)
            assert not errors, (name, errors)
            await context.close()
            print("ok ", name, result or "", flush=True)


async def languages(page, width):
    """No component moves between languages, whatever the demo shows."""
    await page.evaluate("document.querySelector('details').open = true")
    states = [[3, 0], [3, 2], [8, 3], [0, 0]]
    count = await page.evaluate("""([states, langs]) => {
      const set = %s, choose = %s, boxes = %s, parts = %s, spill = %s
      const far = (a, b) => a.some((v, i) => typeof v === 'number' && Math.abs(v - b[i]) > 1)
      let first, total
      for (const [stop, wait] of states) {
        set([stop, wait])
        if (wait) document.querySelector('#swim').click()
        choose('en')
        const start = boxes()
        total = Object.keys(start).length
        for (const lang of langs) {
          choose(lang)
          const where = `${lang}, stop ${stop}, waiting ${wait}: `
          for (const [key, box] of Object.entries(boxes())) if (far(box, start[key])) throw Error(where + key + ' ' + start[key] + ' -> ' + box)
          const now = parts()
          first ??= now
          now.forEach((part, i) => { if (far(part, first[i])) throw Error(where + first[i] + ' -> ' + part) })
          const over = spill()
          if (over) throw Error(where + over)
        }
      }
      return total
    }""" % (SET, CHOOSE, BOXES, PARTS, SPILL), [states, list(WORDS)])
    small = await page.evaluate(TARGETS)
    assert not small, small
    return f"{count} boxes, {len(WORDS)} languages, {len(states)} states"


async def every_stop(page):
    """The slider stops, counts, hover text and hint are the plugin's."""
    for stop, n in enumerate(STOPS):
        for w in range(4):
            await page.evaluate(SET, [stop, w])
            t = WORDS["en"]
            assert await page.locator("#counts > :first-child").inner_text() == t["count"].format(n=n, m=w)
            assert await page.locator("#actual > :first-child").inner_text() == t["count"].format(n=n, m=w)
            assert await page.locator("#tip").text_content() == tip("en", n, w)
            assert await page.locator(".hint .ask").is_visible() == (w > 0)
            assert await page.locator(".hint .calm").is_visible() == (w == 0)
            assert await page.locator("#bar.warn").count() == (w > 0)
            pets = await page.locator("#ocean .pet").count()
            assert pets == await page.evaluate("n => petsFor(n)", n)
            assert (await page.locator("#track").text_content()).count("\U0001F40B") == pets
            assert await page.locator("#agents [data-state=wait]").count() == w
            assert await page.locator("#agents [data-state=work]").count() == min(n, 3 - w)
    # The pace that is drawn is the pace of the plugin: about 4 steps a second at the top.
    await page.evaluate(SET, [5, 0])
    steps = await page.evaluate("""() => new Promise(done => { let last = track.textContent, steps = 0
      new MutationObserver(() => { if (track.textContent !== last) { last = track.textContent; steps++ } }).observe(track, { childList: true })
      setTimeout(() => done(steps), 3000) })""")
    assert 10 <= steps <= 13, steps
    return f"{len(STOPS)} stops, {steps} steps in 3 s at 250 ms"


async def pets(page):
    """A whole lap at every slider stop, frame by frame: the sea always shows the tier's number of whole pets, as the bar does."""
    looks = few = None
    for name, emoji in [("orca", "\U0001F40B"), ("sauropod", "\U0001F995")]:
        found = await page.evaluate("""([name, emoji, stops]) => {
          const set = %s, look = %s, out = { looks: 0, few: 99 }
          document.querySelector(`[name=pet][value=${name}]`).click()
          stops.forEach((n, stop) => {
            set([stop, 0])
            const tier = petsFor(n), cells = trackCells(tier), step = stepMsFor(n), seen = new Set(), sea = new Set()
            const frame = step ? step / Math.ceil(step / 50) : 50
            for (let t = 0; t <= (step ? cells * step + step : 0); t += frame) {
              const now = look()
              if (now.whole !== tier || now.track.split(emoji).length - 1 !== tier) throw Error(`${name}, ${n} working, ${t} ms: ${now.whole} whole pets of ${tier}, bar ${now.track}, ${JSON.stringify(now.boxes)}`)
              seen.add(now.track); sea.add(now.water); out.looks++; out.few = Math.min(out.few, now.waves)
              frames(frame)
            }
            const all = new Set(Array.from({ length: step ? cells : 1 }, (_, p) => catTrack(p, name, tier)))
            if (seen.size !== all.size) throw Error(`${n} working: ${seen.size} of ${all.size} positions seen`)
            if (step && sea.size < cells) throw Error(`${n} working: the water stands still`)
          })
          return out
        }""" % (SET, SEA), [name, emoji, STOPS])
        looks, few = (looks or 0) + found["looks"], min(few or 99, found["few"])
    assert few, "waves stay between the pets"
    return f"{len(STOPS)} stops, 2 pets, {looks} looks, at least {few} waves"


async def scale(page, width):
    """Wherever the page is scrolled, so also halfway through the reveal, and in every language."""
    count = 0
    for lang in WORDS:
        await page.evaluate(CHOOSE, lang)
        bad = await page.evaluate("""async () => {
          const look = %s, bad = [], top = document.querySelector('#scale').getBoundingClientRect().top + scrollY, tall = document.querySelector('#scale').offsetHeight
          for (let y = 0; y <= innerHeight + tall; y += innerHeight / 8) {
            scrollTo({ top: Math.max(0, top - innerHeight + y), behavior: 'instant' })
            await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame)
            const now = look(); if (now.length) bad.push([Math.round(y), ...now])
          }
          scrollTo({ top: 0, behavior: 'instant' }); await new Promise(requestAnimationFrame)
          return bad.concat(look())
        }""" % SCALE)
        assert not bad, (lang, width, bad[:3])
        count += 1
    return f"{count} languages"


async def loading(page, lang):
    """The language comes from the browser, then from the address, and is kept."""
    html = page.locator("html")
    assert await html.get_attribute("lang") == lang
    t = WORDS[lang]
    assert await page.locator("#actual > :first-child").inner_text() == t["count"].format(n=10, m=0)
    for i, name in enumerate(["hintIdle", "hintWait"]):
        assert await page.locator(f"[data-copy={name}] > .on").text_content() == t["press"][i]
    shown = [(await el.text_content()).replace("\u00a0", " ") for el in await page.locator("[data-tip] > :first-child").all()]
    assert shown == [tip(lang, 10, 2), tip(lang, 10, 0)]
    assert await page.locator("#install .on code").text_content() == "--approve <fingerprint>"
    readme = "README.zh-TW.md" if lang.startswith("zh") else "README.md"
    for link in ["#docs", "#source"]:
        assert (await page.locator(link).get_attribute("href")).endswith("/blob/main/" + readme)
    other = "ja" if lang != "ja" else "en"
    await page.goto(URL + "?lang=" + other + "#install")
    assert await html.get_attribute("lang") == other
    await page.evaluate("scrollTo({ top: 600, behavior: 'instant' })")
    await page.evaluate(CHOOSE, lang)
    assert await page.evaluate("scrollY") == 600 and "?lang=" + lang in page.url
    await page.goto(URL)
    assert await html.get_attribute("lang") == lang


async def press(page):
    """A press goes to the longest wait, then the next; with nobody waiting it switches pets."""
    here = page.locator("#agents .here b > :first-child")
    pet = page.locator("#ocean .pet use").first
    assert await pet.get_attribute("href") == "#whale"
    await page.click("#swim")
    assert await pet.get_attribute("href") == "#dino"
    assert "\U0001F995" in await page.locator("#track").text_content()
    await page.click("#bar")
    assert await pet.get_attribute("href") == "#whale"
    await page.check("[name=asks][value='3']")
    order = []
    for button in ["#swim", "#bar", "#swim", "#bar"]:
        await page.click(button)
        order.append((await here.inner_text())[-1])
    assert order == ["B", "A", "C", "B"], order
    assert await pet.get_attribute("href") == "#whale", "the pet stays while someone waits"
    for left in [2, 1, 0]:
        await page.click("#agents .here .answer")
        assert await page.locator("[name=asks]:checked").get_attribute("value") == str(left)
        if left:
            await page.keyboard.press("Enter")
    assert await page.locator("#first.waiting").count() == 0
    # Keyboard only: the sea and the bar are buttons, and the numbers are radio buttons.
    await page.focus("[name=asks]:checked")
    await page.keyboard.press("ArrowRight")
    assert await page.locator("#first.waiting").count() == 1
    await page.focus("#bar")
    assert await page.locator("#tip").is_visible()
    await page.keyboard.press("Space")
    assert await here.inner_text() == "Agent B"
    return "order " + " ".join(order)


async def bar(page):
    """As in Orca, a warning changes the bar's text and waves, not its background."""
    look = """() => ['#bar', '#bar2', '.case:first-child .strip', '.case:last-child .strip'].map(s => {
      const e = document.querySelector(s); return [getComputedStyle(e).backgroundColor, getComputedStyle(e.querySelector('.track')).color,
        getComputedStyle(e.querySelector('.reserve')).color] })"""
    dark, calm, warn = "rgb(36, 36, 36)", "rgb(229, 229, 229)", "rgb(234, 179, 8)"
    samples = [[dark, warn, warn], [dark, calm, calm]]
    assert await page.evaluate(look) == [[dark, calm, calm]] * 2 + samples
    await page.evaluate(SET, [3, 1])
    assert await page.evaluate(look) == [[dark, warn, warn]] * 2 + samples


async def settings(page):
    await page.check("[name=pet][value=sauropod]")
    assert await page.locator("#ocean .pet use").first.get_attribute("href") == "#dino"
    assert "\U0001F995" in await page.locator("#track2").text_content()
    await page.check("#still")
    still = await page.locator("#track").text_content()
    await page.wait_for_timeout(1300)
    assert await page.locator("#track").text_content() == still
    assert await page.locator("#pause.paused").count() == 1
    await page.click("#pause")
    assert not await page.is_checked("#still")
    await page.uncheck("#show")
    assert await page.locator("#track").is_hidden() and await page.locator("#ocean .pet").count() == 0
    assert await page.locator("#actual2 > :first-child").inner_text() == "10 working · 0 waiting"
    assert await page.is_disabled("#pause"), "nothing moves, so there is nothing to pause"
    await page.check("#show")
    assert await page.is_enabled("#pause")
    await page.evaluate(SET, [0, 0])
    assert await page.is_disabled("#pause")


async def copy(page):
    await page.context.grant_permissions(["clipboard-read", "clipboard-write"])
    await page.click("#copy")
    await page.wait_for_selector("#copy.done")
    assert await page.locator("#copy .ok").is_visible() and not await page.locator("#copy .go").is_visible()
    assert await page.evaluate("navigator.clipboard.readText()") == COMMAND
    assert await page.locator("#said").text_content() == "Copied"
    await page.wait_for_selector("#copy:not(.done)")
    # Blocked clipboard: the command is selected and the button says what to press.
    await page.evaluate("""() => { navigator.clipboard.writeText = () => Promise.reject(); document.execCommand = () => false }""")
    await page.click("#copy")
    await page.wait_for_selector("#copy.fail")
    assert await page.locator("#copy .bad").is_visible()
    assert await page.evaluate("getSelection().toString().trim()") == COMMAND


async def language_list(page, height):
    menu, panel = page.locator("#language"), page.locator("#options")
    focused = page.locator("[role=option]:focus")
    before = await page.evaluate(BOXES)
    assert await menu.get_attribute("aria-label") and not await panel.is_visible()
    await page.focus("#language")
    await page.keyboard.press("Enter")
    assert await page.evaluate(BOXES) == before, "the open list moves nothing"
    assert await panel.get_by_role("option").count() == 11
    assert await panel.locator("[aria-selected=true]").get_attribute("lang") == "en"
    assert await panel.evaluate("""e => { const r = e.getBoundingClientRect()
      return getComputedStyle(e).position === 'fixed' && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight }""")
    await page.keyboard.press("End")
    assert await focused.get_attribute("lang") == "ko"
    assert await focused.evaluate("e => e.getBoundingClientRect().bottom <= innerHeight")
    await page.keyboard.press("Home")
    await page.keyboard.type("deu")
    assert await focused.get_attribute("lang") == "de"
    await page.keyboard.press("ArrowUp")
    await page.keyboard.press("ArrowDown")
    await page.keyboard.press("Escape")
    assert await menu.evaluate("e => e === document.activeElement") and await menu.get_attribute("aria-expanded") == "false"
    await menu.click()
    await page.mouse.click(2, 2)
    assert await menu.get_attribute("aria-expanded") == "false"
    return f"at {height} px high"


async def story(page):
    """Untouched, one sample agent starts waiting after a few seconds; reduced motion and any use prevent it."""
    await page.wait_for_selector("#first.waiting", timeout=9000)
    assert await page.locator("#counts > :first-child").inner_text() == "10 working · 1 waiting"


async def quiet(page):
    """Reduced motion: still at first, no running animation, and the visitor may start it."""
    assert await page.locator("#pause.paused").count() == 1
    still = await page.locator("#track").text_content()
    await page.wait_for_timeout(6800)
    assert await page.locator("#track").text_content() == still and await page.locator("#first.waiting").count() == 0
    await page.click("#swim")
    assert await page.evaluate("document.getAnimations().length") == 0
    await page.click("#pause")
    await page.wait_for_function("t => track.textContent !== t", arg=await page.locator("#track").text_content())


async def contrast(page):
    lowest = 99
    await page.evaluate("document.querySelector('details').open = true")
    for wait in [0, 2]:
        await page.evaluate(SET, [3, wait])
        if wait:
            await page.evaluate("document.querySelector('#swim').click()")
        found = await page.evaluate(CONTRAST)
        assert not found["bad"], (wait, found["bad"])
        assert found["checked"] > 80, found
        lowest = min(lowest, found["lowest"])
    return f"lowest {lowest:.2f}"


async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch()
        c = Checks(browser)
        jobs = [c.run(f"languages at {w} px", languages, w, viewport={"width": w, "height": 900}, reduced_motion="reduce") for w in WIDTHS]
        jobs += [c.run(f"loading {lang}", loading, lang, locale=lang, reduced_motion="reduce") for lang in WORDS]
        jobs += [c.run(f"contrast {scheme}", contrast, color_scheme=scheme, reduced_motion="reduce") for scheme in ["light", "dark"]]
        jobs += [c.run(f"pets at {w} px", pets, by_hand=True, viewport={"width": w, "height": 900}) for w in WIDTHS]
        jobs += [c.run(f"scale at {w} px{' without motion' if still else ''}", scale, w, viewport={"width": w, "height": 900}, reduced_motion="reduce" if still else "no-preference") for w in WIDTHS for still in [False, True]]
        jobs += [c.run("language list", language_list, 900), c.run("language list on a short phone", language_list, 280, viewport={"width": 360, "height": 280}, reduced_motion="reduce")]
        jobs += [c.run("every stop", every_stop), c.run("press", press), c.run("settings", settings), c.run("bar", bar, reduced_motion="reduce"), c.run("copy", copy),
                 c.run("story", story), c.run("reduced motion", quiet, reduced_motion="reduce")]
        results = await asyncio.gather(*jobs, return_exceptions=True)
        await browser.close()
    failed = [r for r in results if isinstance(r, BaseException)]
    for r in failed:
        print("FAILED", type(r).__name__, ascii(r)[:1200])
    print(f"{results.count(None)} passed, {len(failed)} failed")
    raise SystemExit(bool(failed))


asyncio.run(main())
