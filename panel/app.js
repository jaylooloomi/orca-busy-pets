// Busy Pets panel. Draws the cat from the worker's counts. It never reads or shows agent titles,
// tasks or terminal text: the worker only sends counts and a status.
import { ANIMATIONS, BANG_ROW, TEXT, effectiveState, frameAfterSwitch, pickLocale } from '../src/busy-logic.js'

const SHEET_CELL = 48 // native px per sprite frame (assets/cat-sheet.png)
const SCALE = 2
const CELL = SHEET_CELL * SCALE // one sprite frame on screen, px
// Where the cat's head centre sits in its cell (native px, facing right), per animation.
const HEAD_X = { sleep: 36, walk: 33, trot: 33, sprint: 38.4 }
const BANG_CENTRE = 24 // the "!" bubble is centred in its cell

const runway = document.getElementById('runway')
const cat = document.getElementById('cat')
const bang = document.getElementById('bang')
const workingChip = document.getElementById('working')
const waitingChip = document.getElementById('waiting')
const caption = document.getElementById('caption')
const note = document.getElementById('note')
const titleEl = document.getElementById('title')

const locale = pickLocale(typeof orca !== 'undefined' ? orca.locale : navigator.language)
const T = TEXT[locale]
document.documentElement.lang = locale === 'zh-TW' ? 'zh-Hant' : 'en'
titleEl.textContent = T.title
note.textContent = T.note

const reducedQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
let reduced = reducedQuery.matches

// `view` is what the worker last sent; `shown` is what the panel displays (a reading older than
// the stale limit is shown as unable to read, review M2).
let view = { status: 'loading', working: 0, waiting: 0, capped: false, animation: 'sleep', updatedAt: null }
let shown = view
let anim = 'sleep'
let frame = 0
let frameElapsed = 0
let x = 0
let dir = 1
let lastNow = 0
let raf = 0

function setSprite(row, col) {
  cat.style.backgroundPosition = `${-col * CELL}px ${-row * CELL}px`
}

// The cat is mirrored when it walks left (dir -1), so the head's x inside the cell mirrors too,
// and the "!" follows the head on both sides.
function headX() {
  const h = HEAD_X[anim] * SCALE
  return dir > 0 ? h : CELL - h
}

function setPosition() {
  const max = Math.max(0, runway.clientWidth - CELL)
  if (x > max) x = max
  cat.style.left = `${x}px`
  cat.style.transform = `scaleX(${dir})`
  bang.style.left = `${x + headX() - (BANG_CENTRE * SCALE)}px`
}

function drawFrame() {
  setSprite(ANIMATIONS[anim].row, frame)
}

function paintText() {
  const s = shown
  const error = s.status === 'error'
  runway.classList.toggle('error', error)
  if (s.status === 'loading') {
    workingChip.textContent = T.loading
    workingChip.className = 'chip'
    waitingChip.hidden = true
  } else if (error) {
    workingChip.textContent = T.error
    workingChip.className = 'chip error'
    waitingChip.hidden = true
  } else {
    workingChip.textContent = T.working(s.working, s.capped)
    workingChip.className = 'chip'
    // Both numbers always show: "0 waiting" is neutral, anything above 0 is highlighted.
    waitingChip.hidden = false
    waitingChip.textContent = T.waiting(s.waiting, s.capped)
    waitingChip.className = s.waiting > 0 ? 'chip warn' : 'chip'
  }
  const showBang = s.status === 'ok' && s.waiting > 0
  runway.classList.toggle('has-bang', showBang)
  bang.style.backgroundPosition = `0px ${-BANG_ROW * CELL}px`
  // On a read failure the caption says so, instead of naming a speed the cat does not have.
  caption.textContent = s.status === 'error' ? T.error : s.status === 'loading' ? T.loading : (T[anim] ?? '')
}

function applyState(next) {
  if (!next || typeof next !== 'object') return
  view = {
    status: next.status ?? 'loading',
    working: Number.isFinite(next.working) ? next.working : 0,
    waiting: Number.isFinite(next.waiting) ? next.waiting : 0,
    capped: next.capped === true,
    animation: next.animation ?? 'sleep',
    updatedAt: Number.isFinite(next.updatedAt) ? next.updatedAt : null
  }
  shown = effectiveState(view, Date.now())
  anim = shown.status === 'ok' ? shown.animation : 'sleep'
  if (!ANIMATIONS[anim]) anim = 'sleep'
  // Keep the frame index across a speed change: the next frame shown continues the sequence.
  frame = frameAfterSwitch(frame, anim)
  paintText()
  drawFrame()
  setPosition()
  sync()
}

function step(now) {
  raf = 0
  const dt = lastNow ? Math.min(100, now - lastNow) : 0
  lastNow = now
  const spec = ANIMATIONS[anim]
  frameElapsed += dt
  if (frameElapsed >= spec.frameMs) {
    frameElapsed %= spec.frameMs
    frame = (frame + 1) % spec.frames
    drawFrame()
  }
  if (spec.pxPerSec > 0) {
    const max = Math.max(0, runway.clientWidth - CELL)
    x += (dir * spec.pxPerSec * dt) / 1000
    if (x >= max) {
      x = max
      dir = -1
    } else if (x <= 0) {
      x = 0
      dir = 1
    }
  }
  setPosition()
  raf = requestAnimationFrame(step)
}

// Animation runs only while the panel is visible and motion is allowed (plan section 6, items 4 and 6).
function shouldAnimate() {
  return !document.hidden && !reduced
}

function sync() {
  if (shouldAnimate()) {
    if (!raf) {
      lastNow = 0
      frameElapsed = 0
      raf = requestAnimationFrame(step)
    }
  } else {
    if (raf) cancelAnimationFrame(raf)
    raf = 0
    lastNow = 0
    // Reduced motion: a still frame, no travel. Numbers still update through applyState.
    frame = 0
    drawFrame()
    setPosition()
  }
}

document.addEventListener('visibilitychange', sync)
reducedQuery.addEventListener?.('change', (event) => {
  reduced = event.matches
  sync()
})

setPosition()
paintText()
drawFrame()

// A reading goes stale when the worker stops sending: re-check every few seconds, so the panel
// turns to "unable to read" without waiting for a new message.
setInterval(() => applyState(view), 5000)

if (typeof orca !== 'undefined') {
  // Orca sets the light/dark class on <html> itself; the CSS reads it, so theme needs no code here.
  orca.plugin.on('busy.changed', applyState)
  // The status bar text is written by the worker, which cannot read Orca's locale: send it once.
  orca.plugin.request('busy.locale', { locale: orca.locale }).catch(() => {})
  // The answer is the worker's handler result: the counts and status.
  orca.plugin
    .request('busy.state')
    .then(applyState)
    .catch(() => applyState({ status: 'error' }))
}
