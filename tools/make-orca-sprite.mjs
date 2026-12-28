// Draws assets/orca-sheet.png: the little orca's sprite sheet, made from code so every pixel is original.
// No third-party art, no dependencies: it writes the PNG with node:zlib.
//
// Same format as assets/cat-sheet.png: 4 columns of 48x48 frames, 5 rows, facing right:
//   row 0 sleep (2 frames: floating level, eye closed, bubbles)
//   row 1 walk = slow swim (4)   row 2 trot = fast swim (4)
//   row 3 sprint = dash: stretched body, strong tail beat, bubble trail (4)
//   row 4 "!" mark (frame 0), the same mark as in the cat's sheet
// Run: node tools/make-orca-sprite.mjs                 writes assets/orca-sheet.png
//      node tools/make-orca-sprite.mjs --preview       also writes .panel-test/orca-sheet-x6.png (6x, for review)

import { deflateSync } from 'node:zlib'
import { writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const FRAME = 48
const COLS = 4
const ROWS = 5
const W = FRAME * COLS
const H = FRAME * ROWS

const C = {
  rim: [156, 190, 222, 255], // light edge: shows the black body on a dark panel, the white belly on a white one
  black: [24, 28, 40, 255],
  white: [255, 255, 255, 255],
  belly: [222, 233, 243, 255], // shade along the bottom of the belly
  saddle: [134, 146, 164, 255],
  eye: [120, 178, 224, 255],
  cheek: [244, 158, 176, 255],
  bubble: [126, 190, 232, 255],
  bangOutline: [46, 33, 24, 255],
  bangFill: [229, 72, 77, 255]
}

const blank = () => Array.from({ length: FRAME }, () => Array(FRAME).fill(null))
const maskOf = (pred) => {
  const m = Array.from({ length: FRAME }, () => Array(FRAME).fill(false))
  for (let y = 0; y < FRAME; y++) for (let x = 0; x < FRAME; x++) m[y][x] = pred(x + 0.5, y + 0.5)
  return m
}
const ellipse = (cx, cy, rx, ry, deg = 0) => {
  const c = Math.cos((deg * Math.PI) / 180)
  const s = Math.sin((deg * Math.PI) / 180)
  return (x, y) => (((x - cx) * c + (y - cy) * s) / rx) ** 2 + (((y - cy) * c - (x - cx) * s) / ry) ** 2 <= 1
}
const circle = (cx, cy, r) => ellipse(cx, cy, r, r)
const seg = (x1, y1, x2, y2, r) => (x, y) => {
  const dx = x2 - x1
  const dy = y2 - y1
  const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy || 1)))
  return Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy)) <= r
}
const polygon = (pts) => (x, y) => {
  let inside = false
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i]
    const [xj, yj] = pts[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}
const union = (...ps) => (x, y) => ps.some((p) => p(x, y))

// A smooth curve through points (Catmull-Rom), as a list of points for polygon().
function curve(pts, closed = false) {
  const out = []
  const n = pts.length
  const at = (i) => (closed ? pts[(i + n) % n] : pts[Math.max(0, Math.min(n - 1, i))])
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)]
    for (let k = 0; k < 8; k++) {
      const t = k / 8
      out.push([0, 1].map((j) => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t ** 3)))
    }
  }
  if (!closed) out.push(pts[n - 1])
  return out
}

// Draws one orca frame. The body is drawn at rest, then bent: every column moves up or down by
// `bend(x)`, which is 0 at the head and grows to the tail, so the head never jumps.
// tail = height of the fluke above the body's middle line (px), flex = how far the fluke's tips
// bend up (+) or down (-), stretch = 0 chubby .. 1 long and slim.
function orcaCell({ tail, flex, stretch = 0, eyeClosed = false, fin = 0, bubbles = [], dy = 0 }) {
  const cy = 28 + dy
  const tailX = 13 - stretch * 2 // where the body ends and the tail stock starts
  const nose = 1 + stretch
  const slim = stretch * 2.8
  const lift = -tail * 0.42 // how far the body's end follows the fluke
  const bend = (x) => {
    const u = Math.max(0, (29 - x) / (29 - tailX))
    return lift * u * u
  }
  const bent = (pred) => (x, y) => pred(x, y - bend(x))

  const body = bent(
    polygon(
      curve(
        [
          [tailX, cy - 2], [17, cy - 5.4 + slim], [22, cy - 9.4 + slim], [30, cy - 11.4 + slim], [38 + nose, cy - 9.4 + slim * 0.8], [43 + nose, cy - 3.6],
          [43.6 + nose, cy + 2.4], [40 + nose, cy + 7.6 - slim * 0.6], [31, cy + 10.4 - slim], [23, cy + 8.8 - slim], [16.5, cy + 4.6 - slim * 0.6], [tailX, cy + 2.2]
        ],
        true
      )
    )
  )
  const back = cy - 11 + slim
  const lean = stretch
  const dorsal = bent(polygon(curve([[31, back + 3], [27.4, back - 2.6], [23.4 - lean, back - 7.6], [20 - lean, back - 9], [19.4 - lean, back - 7.4], [20.8 - lean, back - 2.6], [19.6, back + 4]])))

  // The tail stock curves from the body to the fluke. The fluke is horizontal, seen slightly from
  // above: its two lobes spread left and right of the stock, with a notch between them.
  const fx = 8.5
  const fy = cy - tail
  const stock = polygon(curve([[tailX + 3, cy - 2.6 + bend(tailX + 3)], [tailX - 1, cy - 1.8 + lift * 1.2], [fx + 1.8, fy], [fx - 1.8, fy], [tailX - 2.6, cy + 1.8 + lift * 1.1], [tailX + 3, cy + 3.4 + bend(tailX + 3)]], true))
  const up = tail >= 0 ? -1 : 1 // the lobes sweep away from the body
  const lobe = (dir) => {
    const tip = flex * -up
    const at = (across, along) => [fx + dir * across, fy + up * along]
    return polygon(curve([at(-0.6, -2), at(3, -0.9), at(5.6, 1.6 + tip), at(6.3, 4 + tip), at(5, 4 + tip), at(2.4, 2.4 + tip * 0.4), at(0, 1), at(-0.6, 0.8)], true))
  }
  const fluke = union(stock, lobe(-1), lobe(1))
  const pectoral = polygon(curve([[34.4, cy + 4.6], [33, cy + 9], [29 - fin, cy + 13], [26.4 - fin, cy + 13], [26.6, cy + 9], [28.6, cy + 4.6]], true))

  // The white stops where the tail stock starts, on a slant.
  const stockM = maskOf((x, y) => x < tailX + 1.5 + stretch * 1.5 + (y - bend(x) - cy - 2) * 0.7 || fluke(x, y))
  const sil = maskOf(union(body, dorsal, fluke, pectoral))
  const bellyM = maskOf(
    bent(
      union(
        polygon(curve([[48, cy + 1.4], [41, cy + 3.2], [34, cy + 3.8], [26, cy + 5.4], [19, cy + 5.2 - slim * 0.5], [12, cy + 2.4], [12, cy + 14], [48, cy + 14]])),
        ellipse(18.6, cy + 3.2 - slim * 0.4, 4.6, 1.9, 24)
      )
    )
  )
  const shadeM = maskOf(bent((x, y) => y > cy + 8.8 - slim))
  const saddleM = maskOf(bent(ellipse(19, cy - 5 + slim, 4, 1.9, -30)))
  const patchM = maskOf(ellipse(32.4 + nose, cy - 4 + slim * 0.3, 4, 2.5, -12))
  const pecM = maskOf(pectoral)
  const ex = 39 + Math.round(stretch)
  const eyeM = maskOf(eyeClosed ? union(seg(ex - 0.5, cy - 1.5, ex - 0.5, cy - 1.5, 0.6), seg(ex + 0.5, cy - 0.5, ex + 1.5, cy - 0.5, 0.6), seg(ex + 2.5, cy - 1.5, ex + 2.5, cy - 1.5, 0.6)) : (x, y) => x > ex && x < ex + 2 && y > cy - 3 && y < cy)
  const glintM = maskOf((x, y) => !eyeClosed && x > ex + 1 && x < ex + 2 && y > cy - 3 && y < cy - 2)
  const cheekM = maskOf(ellipse(38.5 + nose, cy + 5.2, 1.7, 1.1))

  const cell = blank()
  for (let y = 0; y < FRAME; y++)
    for (let x = 0; x < FRAME; x++) {
      if (!sil[y][x]) {
        if (sil[y - 1]?.[x] || sil[y + 1]?.[x] || sil[y][x - 1] || sil[y][x + 1]) cell[y][x] = C.rim
        continue
      }
      let c = C.black
      if (bellyM[y][x] && !stockM[y][x]) c = shadeM[y][x] ? C.belly : C.white
      if (saddleM[y][x]) c = C.saddle
      if (patchM[y][x]) c = C.white
      if (cheekM[y][x]) c = C.cheek
      if (pecM[y][x]) c = C.black
      if (eyeM[y][x]) c = glintM[y][x] || eyeClosed ? C.white : C.eye
      cell[y][x] = c
    }
  // Bubbles are drawn only on empty pixels, so they never cover the orca.
  for (const [bx, by, r] of bubbles) {
    const m = maskOf((x, y) => circle(bx, by, r)(x, y) && !(r > 1.6 && circle(bx, by, r - 1)(x, y)))
    for (let y = 0; y < FRAME; y++) for (let x = 0; x < FRAME; x++) if (m[y][x] && !cell[y][x]) cell[y][x] = C.bubble
  }
  return cell
}

// One tail beat in 4 frames: middle going up, up, middle going down, down. The fluke's tips lag:
// they hang while the tail rises and stand up while it falls.
const BEAT = [0, 1, 0, -1]
const FLEX = [-1, 0, 1, 0]

const sleepCell = (i) =>
  orcaCell({ tail: 4.5, flex: 0, eyeClosed: true, dy: i, bubbles: i ? [[42.5, 10.5, 2.5], [38, 14, 1.2]] : [[41.5, 12.5, 2.5], [45, 8, 1.2]] })
const swimCell = (i, mid, amp, flex, fin) => orcaCell({ tail: mid + BEAT[i] * amp, flex: FLEX[i] * flex, fin: BEAT[i] * fin })
// The trail drifts back 3 px a frame and repeats every 12 px, so the loop has no jump.
const dashTrail = (i) => [
  ...[19.5, 7.5].map((x) => [x - i * 3, 42.5, 2.5]),
  ...[25, 13, 1].map((x) => [x - i * 3, 46, 1.2])
]
const dashCell = (i) => orcaCell({ tail: 4 + BEAT[i] * 7.5, flex: FLEX[i] * 1.4, stretch: 1, fin: 3, bubbles: dashTrail(i) })

// The "!" mark: the same red bubble with a white bar and dot as in the cat's sheet.
function bangCell() {
  const bubble = maskOf(union(ellipse(24, 10, 9.6, 9.2), polygon([[20.2, 17.6], [24, 23.4], [27.8, 17.6]])))
  const inner = maskOf(ellipse(24, 10, 8, 7.6))
  const mark = maskOf(union(seg(24, 5.6, 24, 12.6, 1.4), circle(24, 16, 1.5)))
  const cell = blank()
  for (let y = 0; y < FRAME; y++)
    for (let x = 0; x < FRAME; x++) {
      if (!bubble[y][x]) continue
      cell[y][x] = !inner[y][x] ? C.bangOutline : mark[y][x] ? C.white : C.bangFill
    }
  return cell
}

function buildSheet() {
  const sheet = Array.from({ length: H }, () => Array(W).fill(null))
  const put = (row, col, cell) => {
    for (let y = 0; y < FRAME; y++) for (let x = 0; x < FRAME; x++) sheet[row * FRAME + y][col * FRAME + x] = cell[y][x]
  }
  for (let i = 0; i < 2; i++) put(0, i, sleepCell(i))
  for (let i = 0; i < 4; i++) {
    put(1, i, swimCell(i, 8.5, 2, 0.6, 0.6))
    put(2, i, swimCell(i, 8, 4.5, 1.2, 1.4))
    put(3, i, dashCell(i))
  }
  put(4, 0, bangCell())
  return sheet
}

// --- PNG encoder (8-bit RGBA, no filters) ---
const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()
function crc32(buf) {
  let c = 0xffffffff
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(td))
  return Buffer.concat([len, td, crc])
}
function encodePng(pixels, w, h) {
  const stride = w * 4 + 1
  const raw = Buffer.alloc(stride * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const px = pixels[y][x] ?? [0, 0, 0, 0]
      const o = y * stride + 1 + x * 4
      raw[y * stride] = 0
      raw[o] = px[0]
      raw[o + 1] = px[1]
      raw[o + 2] = px[2]
      raw[o + 3] = px[3]
    }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0)
  ihdr.writeUInt32BE(h, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ])
}
function scaled(sheet, k) {
  return Array.from({ length: H * k }, (_, y) => Array.from({ length: W * k }, (_, x) => sheet[Math.floor(y / k)][Math.floor(x / k)]))
}

const here = dirname(fileURLToPath(import.meta.url))
const sheet = buildSheet()
const out = join(here, '..', 'assets', 'orca-sheet.png')
mkdirSync(dirname(out), { recursive: true })
writeFileSync(out, encodePng(sheet, W, H))
console.log(`wrote ${out} (${W}x${H}, ${FRAME}px cells)`)
if (process.argv.includes('--preview')) {
  const dir = join(here, '..', '.panel-test')
  mkdirSync(dir, { recursive: true })
  const k = 6
  writeFileSync(join(dir, 'orca-sheet-x6.png'), encodePng(scaled(sheet, k), W * k, H * k))
  console.log(`preview: ${join(dir, 'orca-sheet-x6.png')}`)
}
