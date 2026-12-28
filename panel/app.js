// Busy Pets panel. Draws the cat from the worker's counts. It never reads or shows agent titles,
// tasks or terminal text: the worker only sends counts and a status.
import { ANIMATIONS, BANG_ROW, TEXT, pickLocale } from '../src/busy-logic.js'

const SCALE = 3
const CELL = 32 * SCALE // one sprite frame on screen, px

const runway = document.getElementById('runway')
const cat = document.getElementById('cat')
const bang = document.getElementById('bang')
const workingChip = document.getElementById('working')
const waitingChip = document.getElementById('waiting')
const caption = document.getElementById('caption')
const note = document.getElementById('note')
const titleEl = document.getElementById('title')

const T = TEXT[pickLocale(typeof orca !== 'undefined' ? orca.locale : navigator.language)]
document.documentElement.lang = pickLocale(typeof orca !== 'undefined' ? orca.locale : navigator.language) === 'zh-TW' ? 'zh-Hant' : 'en'
titleEl.textContent = T.title
note.textContent = T.note

const reducedQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
let reduced = reducedQuery.matches

let view = { status: 'loading', working: 0, waiting: 0, animation: 'sleep' }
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

function setPosition() {
  const max = Math.max(0, runway.clientWidth - CELL)
  if (x > max) x = max
  cat.style.left = `${x}px`
  cat.style.transform = `scaleX(${dir})`
  // Above the head: the head sits near the cat's right edge; the mark is 64px (2x) with its bubble centred.
  bang.style.left = `${x + 37}px`
}

function drawFrame() {
  setSprite(ANIMATIONS[anim].row, frame)
}

function paintText() {
  const ok = view.status === 'ok'
  const error = view.status === 'error'
  runway.classList.toggle('error', error)
  if (view.status === 'loading') {
    workingChip.textContent = T.loading
    workingChip.className = 'chip'
    waitingChip.hidden = true
  } else if (error) {
    workingChip.textContent = T.error
    workingChip.className = 'chip error'
    waitingChip.hidden = true
  } else {
    workingChip.textContent = T.working(view.working)
    workingChip.className = 'chip'
    waitingChip.hidden = view.waiting === 0
    waitingChip.textContent = T.waiting(view.waiting)
    waitingChip.className = 'chip warn'
  }
  const showBang = ok && view.waiting > 0
  runway.classList.toggle('has-bang', showBang)
  bang.style.backgroundPosition = `0px ${-BANG_ROW * 64}px`
  // On a read failure the caption says so, instead of naming a speed the cat does not have.
  caption.textContent = view.status === 'error' ? T.error : view.status === 'loading' ? T.loading : (T[anim] ?? '')
}

function applyState(next) {
  if (!next || typeof next !== 'object') return
  view = {
    status: next.status ?? 'loading',
    working: Number.isFinite(next.working) ? next.working : 0,
    waiting: Number.isFinite(next.waiting) ? next.waiting : 0,
    animation: next.animation ?? 'sleep'
  }
  // Keep the current frame index when the speed changes, so the switch does not skip a frame.
  anim = view.status === 'ok' ? view.animation : 'sleep'
  if (!ANIMATIONS[anim]) anim = 'sleep'
  frame = frame % ANIMATIONS[anim].frames
  paintText()
  drawFrame()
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

if (typeof orca !== 'undefined') {
  // Orca sets the light/dark class on <html> itself; the CSS reads it, so theme needs no code here.
  orca.plugin.on('busy.changed', applyState)
  // The answer is the worker's handler result: the counts and status.
  orca.plugin
    .request('busy.state')
    .then(applyState)
    .catch(() => applyState({ status: 'error' }))
}
