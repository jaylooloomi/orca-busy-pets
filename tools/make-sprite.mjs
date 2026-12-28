// Draws assets/cat-sheet.png: the cat's sprite sheet, made from code so every pixel is original.
// No third-party art, no dependencies: it writes the PNG with node:zlib.
//
// Layout: 4 columns of 32x32 frames, 5 rows:
//   row 0 sleep (2 frames used)   row 1 walk   row 2 trot   row 3 sprint   row 4 "!" mark (frame 0)
// Run: node tools/make-sprite.mjs   (writes assets/cat-sheet.png)

import { deflateSync } from 'node:zlib'
import { writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const FRAME = 32
const COLS = 4
const ROWS = 5
const W = FRAME * COLS
const H = FRAME * ROWS

const C = {
  none: null,
  outline: [46, 33, 24, 255],
  body: [242, 166, 90, 255],
  stripe: [217, 130, 58, 255],
  belly: [253, 233, 207, 255],
  ear: [245, 163, 178, 255],
  eye: [46, 33, 24, 255],
  nose: [224, 96, 126, 255],
  bangFill: [229, 72, 77, 255],
  white: [255, 255, 255, 255]
}

// A canvas of FRAME x FRAME cells, each either null (transparent) or a colour.
function blank() {
  return Array.from({ length: FRAME }, () => Array(FRAME).fill(null))
}

function fillMask(pred) {
  const m = Array.from({ length: FRAME }, () => Array(FRAME).fill(false))
  for (let y = 0; y < FRAME; y++) for (let x = 0; x < FRAME; x++) m[y][x] = pred(x + 0.5, y + 0.5)
  return m
}

const ellipse = (cx, cy, rx, ry) => (x, y) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1
const circle = (cx, cy, r) => (x, y) => (x - cx) ** 2 + (y - cy) ** 2 <= r * r

function segDist(x, y, x1, y1, x2, y2) {
  const dx = x2 - x1
  const dy = y2 - y1
  const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy || 1)))
  return Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy))
}
const thick = (x1, y1, x2, y2, r) => (x, y) => segDist(x, y, x1, y1, x2, y2) <= r

function triangle(a, b, c) {
  return (x, y) => {
    const s = (p, q, r) => (p[0] - r[0]) * (q[1] - r[1]) - (q[0] - r[0]) * (p[1] - r[1])
    const p = [x, y]
    const d1 = s(p, a, b)
    const d2 = s(p, b, c)
    const d3 = s(p, c, a)
    const neg = d1 < 0 || d2 < 0 || d3 < 0
    const pos = d1 > 0 || d2 > 0 || d3 > 0
    return !(neg && pos)
  }
}

function union(...preds) {
  return (x, y) => preds.some((p) => p(x, y))
}

// Paints one standing or walking cat frame. `pose` sets bob, leg offsets and tail wave.
function standingFrame({ bob, legs, wave, stretch = false, lean = 0 }) {
  const cy = 19 + bob
  const body = stretch ? ellipse(14, cy, 10.5, 4.6) : ellipse(14, cy, 9, 5)
  const head = circle(23 + lean, 13 + bob, 5)
  const ears = union(
    triangle([19 + lean, 9.5 + bob], [19.5 + lean, 3.5 + bob], [23 + lean, 8.5 + bob]),
    triangle([22 + lean, 8.5 + bob], [25.5 + lean, 3.5 + bob], [26.5 + lean, 9.5 + bob])
  )
  const earInner = union(
    triangle([20 + lean, 8.5 + bob], [20.2 + lean, 5.2 + bob], [22 + lean, 7.8 + bob]),
    triangle([23 + lean, 7.8 + bob], [25.2 + lean, 5.2 + bob], [25.5 + lean, 8.5 + bob])
  )
  const legFront = thick(20, 22 + bob, 20 + legs[0][0], 28, 1.05)
  const legBack = thick(9, 22 + bob, 9 + legs[1][0], 28, 1.05)
  const legFront2 = thick(23, 22 + bob, 23 + legs[2][0], 28, 1.05)
  const legBack2 = thick(12, 22 + bob, 12 + legs[3][0], 28, 1.05)
  const tail = thick(5, cy - 1, 2 + wave[0], cy - 6 + wave[1], 1.25)
  const tailTip = thick(2 + wave[0], cy - 6 + wave[1], 1.5 + wave[2], cy - 11 + wave[3], 1.25)
  const silhouette = fillMask(union(body, head, ears, legFront, legBack, legFront2, legBack2, tail, tailTip))
  const bellyMask = fillMask(ellipse(14, cy + 2, 7, 2.6))
  const headBelly = fillMask(ellipse(24 + lean, 15 + bob, 3.2, 1.8))
  const stripes = fillMask(
    union(thick(10, cy - 4, 10, cy - 1, 0.55), thick(14, cy - 4.5, 14, cy - 1.5, 0.55), thick(18, cy - 4, 18, cy - 1, 0.55))
  )
  const eyeMask = fillMask(circle(25.5 + lean, 12 + bob, 0.6))
  const noseMask = fillMask(circle(28 + lean, 14.4 + bob, 0.55))
  const earInnerMask = fillMask(earInner)
  return paint(silhouette, { bellyMask, headBelly, stripes, eyeMask, noseMask, earInnerMask })
}

// Paints one sleeping (curled loaf) frame; `breath` changes the body height.
function sleepFrame(breath) {
  const body = ellipse(15, 24, 11, 4.8 + breath * 0.5)
  const head = circle(25.5, 21.5, 4.6)
  const ear = triangle([22, 18.5], [22.6, 14.8], [25, 17.8])
  const ear2 = triangle([25.6, 17.8], [27.6, 14.6], [28.4, 18.6])
  const tail = thick(5, 25, 1.5, 22.5 - breath * 0.5, 1.3)
  const silhouette = fillMask(union(body, head, ear, ear2, tail))
  const bellyMask = fillMask(ellipse(14, 26, 8, 1.8))
  const stripes = fillMask(union(thick(9, 21, 9, 24, 0.55), thick(14, 20, 14, 24, 0.55), thick(19, 20.5, 19, 24, 0.55)))
  const eyeMask = fillMask(thick(23.3, 21.2, 25.6, 21.8, 0.45))
  const noseMask = fillMask(circle(28.1, 22.2, 0.5))
  const earInnerMask = fillMask(triangle([23.2, 17.4], [23.4, 15.9], [24.6, 17.3]))
  return paint(silhouette, { bellyMask, headBelly: fillMask(circle(-99, -99, 0)), stripes, eyeMask, noseMask, earInnerMask })
}

// Exclamation mark bubble for the waiting state.
function bangFrame() {
  const cell = blank()
  const bubble = fillMask(union(ellipse(16, 16, 9, 10), triangle([12, 24], [16, 30], [18, 24])))
  const bar = fillMask(union(thick(16, 8, 16, 18, 1.5)))
  const dot = fillMask(circle(16, 22.5, 1.6))
  const inner = fillMask(ellipse(16, 16, 7.2, 8.2))
  for (let y = 0; y < FRAME; y++)
    for (let x = 0; x < FRAME; x++) {
      if (!bubble[y][x]) continue
      cell[y][x] = C.outline
      if (inner[y][x]) cell[y][x] = C.bangFill
    }
  for (let y = 0; y < FRAME; y++)
    for (let x = 0; x < FRAME; x++) {
      if (bar[y][x] && cell[y][x] && cell[y][x] !== C.outline) cell[y][x] = C.white
      if (dot[y][x] && cell[y][x] && cell[y][x] !== C.outline) cell[y][x] = C.white
    }
  return cell
}

function paint(silhouette, parts) {
  const cell = blank()
  for (let y = 0; y < FRAME; y++)
    for (let x = 0; x < FRAME; x++) {
      if (!silhouette[y][x]) continue
      const edge =
        x === 0 || y === 0 || x === FRAME - 1 || y === FRAME - 1 ||
        !silhouette[y - 1][x] || !silhouette[y + 1][x] || !silhouette[y][x - 1] || !silhouette[y][x + 1]
      cell[y][x] = edge ? C.outline : C.body
      if (!edge && parts.bellyMask[y][x] && parts.headBelly[y][x] === false) cell[y][x] = C.belly
      if (!edge && parts.bellyMask[y][x]) cell[y][x] = C.belly
      if (!edge && parts.stripes[y][x] && !parts.bellyMask[y][x]) cell[y][x] = C.stripe
      if (!edge && parts.earInnerMask[y][x]) cell[y][x] = C.ear
      if (parts.headBelly[y][x] && !edge) cell[y][x] = C.belly
      if (parts.eyeMask[y][x] && !edge) cell[y][x] = C.eye
      if (parts.noseMask[y][x] && !edge) cell[y][x] = C.nose
    }
  return cell
}

// Row definitions. Leg tuples are [front-hip foot dx, back-hip foot dx, front2 dx, back2 dx].
const WALK = [
  { bob: 0, legs: [[2, 0], [-2, 0], [-2, 0], [2, 0]], wave: [0, 0, 0, 0] },
  { bob: 0, legs: [[0, 0], [0, 0], [0, 0], [0, 0]], wave: [0.4, -0.6, 0.6, -0.6] },
  { bob: 0, legs: [[-2, 0], [2, 0], [2, 0], [-2, 0]], wave: [0, 0, 0, 0] },
  { bob: 0, legs: [[0, 0], [0, 0], [0, 0], [0, 0]], wave: [-0.4, 0.6, -0.6, 0.6] }
]
const TROT = [
  { bob: 0, legs: [[3, 0], [-3, 0], [-3, 0], [3, 0]], wave: [0, 0, 0, 0] },
  { bob: -1, legs: [[1, 0], [-1, 0], [-1, 0], [1, 0]], wave: [0.6, -0.6, 0.8, -0.8] },
  { bob: 0, legs: [[-3, 0], [3, 0], [3, 0], [-3, 0]], wave: [0, 0, 0, 0] },
  { bob: -1, legs: [[-1, 0], [1, 0], [1, 0], [-1, 0]], wave: [-0.6, 0.6, -0.8, 0.8] }
]
const SPRINT = [
  { bob: 0, legs: [[5, 0], [-5, 0], [-4, 0], [4, 0]], wave: [-2, -1, -3, -2], stretch: true, lean: 1 },
  { bob: -1, legs: [[1, 0], [-1, 0], [-1, 0], [1, 0]], wave: [-2, 0, -3, 0], stretch: true, lean: 1 },
  { bob: 0, legs: [[-5, 0], [5, 0], [4, 0], [-4, 0]], wave: [-2, 1, -3, 1], stretch: true, lean: 1 },
  { bob: -1, legs: [[-1, 0], [1, 0], [1, 0], [-1, 0]], wave: [-2, 0, -3, 0], stretch: true, lean: 1 }
]

function buildSheet() {
  const sheet = Array.from({ length: H }, () => Array(W).fill(null))
  const put = (row, col, cell) => {
    for (let y = 0; y < FRAME; y++)
      for (let x = 0; x < FRAME; x++) sheet[row * FRAME + y][col * FRAME + x] = cell[y][x]
  }
  put(0, 0, sleepFrame(0))
  put(0, 1, sleepFrame(1))
  WALK.forEach((p, i) => put(1, i, standingFrame(p)))
  TROT.forEach((p, i) => put(2, i, standingFrame(p)))
  SPRINT.forEach((p, i) => put(3, i, standingFrame(p)))
  put(4, 0, bangFrame())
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
function encodePng(sheet) {
  const raw = Buffer.alloc((W * 4 + 1) * H)
  for (let y = 0; y < H; y++) {
    raw[y * (W * 4 + 1)] = 0
    for (let x = 0; x < W; x++) {
      const px = sheet[y][x] ?? [0, 0, 0, 0]
      const o = y * (W * 4 + 1) + 1 + x * 4
      raw[o] = px[0]
      raw[o + 1] = px[1]
      raw[o + 2] = px[2]
      raw[o + 3] = px[3]
    }
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(W, 0)
  ihdr.writeUInt32BE(H, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ])
}

const here = dirname(fileURLToPath(import.meta.url))
const out = join(here, '..', 'assets', 'cat-sheet.png')
mkdirSync(dirname(out), { recursive: true })
writeFileSync(out, encodePng(buildSheet()))
console.log(`wrote ${out} (${W}x${H})`)
