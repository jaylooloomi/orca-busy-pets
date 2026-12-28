// Draws assets/cat-sheet.png: the cat's sprite sheet, made from code so every pixel is original.
// No third-party art, no dependencies: it writes the PNG with node:zlib.
//
// Layout: 4 columns of 48x48 frames, 5 rows:
//   row 0 sleep (2 frames: breathing, rising "z")   row 1 walk (4)   row 2 trot (4)
//   row 3 sprint, a gallop: gather, extend, airborne, land, with speed lines (4)
//   row 4 "!" mark (frame 0)
// Run: node tools/make-sprite.mjs                 writes assets/cat-sheet.png
//      node tools/make-sprite.mjs --preview       also writes .panel-test/cat-sheet-x6.png (6x, for review)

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
  outline: [46, 33, 24, 255],
  body: [242, 160, 84, 255],
  stripe: [205, 116, 48, 255],
  belly: [253, 234, 206, 255],
  ear: [244, 158, 176, 255],
  eye: [30, 22, 16, 255],
  nose: [226, 94, 124, 255],
  z: [84, 104, 160, 255],
  bangFill: [229, 72, 77, 255],
  white: [255, 255, 255, 255]
}

const blank = () => Array.from({ length: FRAME }, () => Array(FRAME).fill(null))
const maskOf = (pred) => {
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
const seg = (x1, y1, x2, y2, r) => (x, y) => segDist(x, y, x1, y1, x2, y2) <= r
// A polyline with round joints: each segment thick.
const path = (pts, r) => {
  const segs = pts.slice(1).map((p, i) => seg(pts[i][0], pts[i][1], p[0], p[1], r))
  return (x, y) => segs.some((s) => s(x, y))
}
function triangle(a, b, c) {
  return (x, y) => {
    const s = (p, q, r) => (p[0] - r[0]) * (q[1] - r[1]) - (q[0] - r[0]) * (p[1] - r[1])
    const p = [x, y]
    const d1 = s(p, a, b)
    const d2 = s(p, b, c)
    const d3 = s(p, c, a)
    return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0))
  }
}
const union = (...ps) => (x, y) => ps.some((p) => p(x, y))

// Draws one cat frame from a pose. Silhouette = body, head, ears, legs, tail; then the belly,
// stripes, ear insides, eyes and nose on top; then the outline on the silhouette edge.
function catCell(pose) {
  const sil = maskOf(
    union(
      pose.body,
      pose.head,
      ...pose.ears,
      ...pose.legs,
      pose.tail
    )
  )
  const inside = (pred) => maskOf(pred)
  const bellyM = inside(pose.belly)
  const stripeM = inside(pose.stripes)
  const earInM = inside(union(...pose.earInner))
  const eyeM = inside(union(...pose.eyes))
  const noseM = inside(pose.nose)
  const cell = blank()
  for (let y = 0; y < FRAME; y++)
    for (let x = 0; x < FRAME; x++) {
      if (!sil[y][x]) continue
      const edge = !sil[y - 1]?.[x] || !sil[y + 1]?.[x] || !sil[y][x - 1] || !sil[y][x + 1]
      let c = edge ? C.outline : C.body
      if (!edge) {
        if (bellyM[y][x]) c = C.belly
        if (stripeM[y][x] && !bellyM[y][x]) c = C.stripe
        if (earInM[y][x]) c = C.ear
        if (noseM[y][x]) c = C.nose
        if (eyeM[y][x]) c = C.eye
      }
      cell[y][x] = c
    }
  // Whiskers and speed lines are drawn only on empty pixels, so they never cover the cat.
  for (const ink of pose.ink ?? []) {
    const m = maskOf(ink.pred)
    for (let y = 0; y < FRAME; y++)
      for (let x = 0; x < FRAME; x++) if (m[y][x] && !cell[y][x]) cell[y][x] = ink.color ?? C.outline
  }
  return cell
}

// Sleep: a curled loaf, head on the body, tail wrapped round the front, one small or larger "z".
function sleepPose(frame) {
  const breath = frame % 2
  const head = circle(36, 31, 6.4)
  const body = ellipse(22, 34, 14, 7.6 + breath * 0.4)
  const tail = path([[9, 38], [11, 44], [24, 46], [35, 42]], 1.35)
  const z = frame === 0 ? { x: 38, y: 13, s: 3.4 } : { x: 40, y: 8, s: 4.6 }
  const zStroke = (x, y, s) =>
    union(
      seg(x - s, y - s, x + s, y - s, 0.7),
      seg(x + s, y - s, x - s, y + s, 0.7),
      seg(x - s, y + s, x + s, y + s, 0.7)
    )
  return {
    body,
    head,
    ears: [triangle([31.4, 28.2], [31.6, 21.6], [35.6, 27.2]), triangle([35.4, 27], [39.4, 21.2], [40.4, 28.6])],
    earInner: [triangle([32.6, 26.8], [32.6, 23.6], [34.6, 26.4]), triangle([36.4, 26.4], [38.6, 23.2], [38.9, 27.2])],
    legs: [],
    tail,
    belly: union(ellipse(31, 38, 6, 2.2), ellipse(36, 35, 3, 2)),
    stripes: union(path([[14, 28], [14, 33]], 0.6), path([[19, 27], [19, 33]], 0.6), path([[25, 28], [25, 33]], 0.6)),
    eyes: [path([[34.2, 31.6], [37.6, 31.2]], 0.55)],
    nose: circle(41.2, 34, 0.7),
    ink: [{ pred: zStroke(z.x, z.y, z.s), color: C.z }]
  }
}

// Standing poses (walk, trot): side view, round head, short legs, compact body.
function standPose({ bob = 0, feet, tail, headDrop = 0 }) {
  const cy = 29 + bob
  const hy = 18 + bob + headDrop
  const legs = [
    seg(29, 33 + bob, feet[0], feet[1], 1.25), // front near
    seg(26.5, 33 + bob, feet[2], feet[3], 1.25), // front far
    seg(17.5, 33 + bob, feet[4], feet[5], 1.25), // back near
    seg(20, 33 + bob, feet[6], feet[7], 1.25) // back far
  ]
  return {
    body: ellipse(22, cy, 10.5, 6.6),
    head: circle(33, hy, 8),
    ears: [triangle([26.6, hy - 4.2], [27.2, hy - 13.6], [33.4, hy - 7.6]), triangle([31.2, hy - 7.6], [38.6, hy - 13.8], [39.2, hy - 4.2])],
    earInner: [triangle([28.6, hy - 5.6], [28.8, hy - 11.2], [32, hy - 7.6]), triangle([32.4, hy - 7.6], [37.2, hy - 11.4], [37.6, hy - 5.4])],
    legs,
    tail,
    belly: union(ellipse(22, cy + 3.2, 8, 3), ellipse(34, hy + 5, 4, 2.6)),
    stripes: union(path([[15.5, cy - 4.5], [15.5, cy + 0.5]], 0.6), path([[19.5, cy - 5.5], [19.5, cy]], 0.6), path([[23.5, cy - 5.5], [23.5, cy]], 0.6)),
    eyes: [circle(36.2, hy - 1.4, 1.05)],
    nose: circle(40.4, hy + 1.5, 0.8),
    ink: [
      {
        pred: union(seg(41.4, hy + 2.6, 47.5, hy + 1, 0.42), seg(41.4, hy + 3.9, 47.5, hy + 3.9, 0.42), seg(41.2, hy + 5.1, 46.8, hy + 6.6, 0.42))
      }
    ]
  }
}

// Tail positions for the standing frames: walk curls up, trot points up straight.
const TAIL_WALK = [path([[12, 28], [5.5, 24], [5, 16]], 1.25), path([[12, 28], [5, 26], [3.6, 19]], 1.25), path([[12, 28], [5.5, 24], [5, 16]], 1.25), path([[12, 28], [5, 26], [3.6, 19]], 1.25)]
const TAIL_TROT = [path([[12, 27], [5, 22], [4.4, 12]], 1.25), path([[12, 27], [5, 22], [4.4, 12.5]], 1.25), path([[12, 27], [5, 22], [4.4, 12]], 1.25), path([[12, 27], [5, 22], [4.4, 12.5]], 1.25)]

const WALK = [
  [31, 42, 26, 43, 14, 43, 19, 41],
  [30, 41, 27, 42, 16, 41, 18, 43],
  [27, 43, 31, 42, 19, 41, 14, 43],
  [28, 41, 30, 41, 17, 43, 16, 41]
]
const TROT = [
  [35, 43, 27, 40, 12, 40, 21, 43],
  [31, 40, 29, 40, 17, 40, 17, 40],
  [27, 40, 35, 43, 21, 43, 12, 40],
  [29, 40, 31, 40, 19, 40, 19, 40]
]
const TROT_BOB = [0, -1, 0, -1]

// Sprint: a stretched gallop. Gather (legs folded), extend (legs reach), airborne (tucked), land.
function sprintPose(i) {
  const poses = [
    { bob: 0, feet: [37, 40, 35, 42, 19, 42, 21, 41] },
    { bob: -1, feet: [43, 41, 41, 40, 6, 41, 9, 40] },
    { bob: -3, feet: [37, 35, 34, 36, 17, 35, 14, 36] },
    { bob: 0, feet: [40, 42, 38, 43, 15, 43, 12, 43] }
  ][i]
  const cy = 28 + poses.bob
  const hy = 21 + poses.bob
  const f = poses.feet
  return {
    body: ellipse(23, cy, 13, 5.8),
    head: circle(38.4, hy, 7.2),
    ears: [triangle([33.6, hy - 4], [34.4, hy - 12.8], [40, hy - 7]), triangle([37.4, hy - 7], [44.4, hy - 13], [44.8, hy - 3.6])],
    earInner: [triangle([35.2, hy - 5.4], [35.4, hy - 10.4], [38.4, hy - 7.2]), triangle([38.6, hy - 7.2], [42.6, hy - 11.4], [43.4, hy - 5.2])],
    legs: [
      seg(29, cy + 4, f[0], f[1], 1.3),
      seg(26.5, cy + 4, f[2], f[3], 1.3),
      seg(16.5, cy + 4, f[4], f[5], 1.3),
      seg(19.5, cy + 4, f[6], f[7], 1.3)
    ],
    tail: path([[10.5, cy - 1], [4, cy + 2], [0.8, cy + 0.6]], 1.25),
    belly: union(ellipse(24, cy + 3, 9, 2.6), ellipse(40, hy + 4.5, 3.8, 2.2)),
    stripes: union(path([[17, cy - 4.5], [17, cy + 0.5]], 0.6), path([[21.5, cy - 5], [21.5, cy]], 0.6), path([[26, cy - 4.5], [26, cy]], 0.6)),
    eyes: [circle(41.2, hy - 1.3, 1.0)],
    nose: circle(44.8, hy + 1.2, 0.75),
    // Speed lines behind the cat; faster poses show them longer.
    ink: [
      {
        pred: union(
          seg(1, 14, 7 + i, 14, 0.5),
          seg(3, 20, 6 + i, 20, 0.5),
          seg(0, 36, 5 + i * 0.5, 36, 0.5),
          seg(2, 42, 6 + i, 42, 0.5)
        )
      }
    ]
  }
}

// The "!" mark: a red bubble with a white bar and dot, in the upper half of its cell.
function bangCell() {
  const bubble = maskOf(union(ellipse(24, 10, 9.6, 9.2), triangle([20.2, 17.6], [24, 23.4], [27.8, 17.6])))
  const inner = maskOf(ellipse(24, 10, 8, 7.6))
  const bar = maskOf(seg(24, 5.6, 24, 12.6, 1.4))
  const dot = maskOf(circle(24, 16, 1.5))
  const cell = blank()
  for (let y = 0; y < FRAME; y++)
    for (let x = 0; x < FRAME; x++) {
      if (!bubble[y][x]) continue
      cell[y][x] = inner[y][x] ? C.bangFill : C.outline
      if ((bar[y][x] || dot[y][x]) && inner[y][x]) cell[y][x] = C.white
    }
  return cell
}

function buildSheet() {
  const sheet = Array.from({ length: H }, () => Array(W).fill(null))
  const put = (row, col, cell) => {
    for (let y = 0; y < FRAME; y++) for (let x = 0; x < FRAME; x++) sheet[row * FRAME + y][col * FRAME + x] = cell[y][x]
  }
  put(0, 0, catCell(sleepPose(0)))
  put(0, 1, catCell(sleepPose(1)))
  WALK.forEach((feet, i) => put(1, i, catCell(standPose({ bob: 0, feet, tail: TAIL_WALK[i] }))))
  TROT.forEach((feet, i) => put(2, i, catCell(standPose({ bob: TROT_BOB[i], feet, tail: TAIL_TROT[i] }))))
  for (let i = 0; i < 4; i++) put(3, i, catCell(sprintPose(i)))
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
const out = join(here, '..', 'assets', 'cat-sheet.png')
mkdirSync(dirname(out), { recursive: true })
writeFileSync(out, encodePng(sheet, W, H))
console.log(`wrote ${out} (${W}x${H}, ${FRAME}px cells)`)
if (process.argv.includes('--preview')) {
  const dir = join(here, '..', '.panel-test')
  mkdirSync(dir, { recursive: true })
  const k = 6
  writeFileSync(join(dir, 'cat-sheet-x6.png'), encodePng(scaled(sheet, k), W * k, H * k))
  console.log(`preview: ${join(dir, 'cat-sheet-x6.png')}`)
}
