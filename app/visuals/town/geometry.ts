// 街の舞台（街タイプ A〜D）の共通部品：ホログラムの面と線を積む道具、地形の網、道路・家・窓の帯、
// 遠景の粒子（海・山並み・街並み）、木と星のスプライト。形と値は UI モック（docs/MVP_SP版_画面遷移あり/KnScene.dc.html）のもの。
//
// 座標：x は西→東、z は南→北、y は高さ。台座は x・z が −1〜1

import { clamp, D2R, seeded, TAU, type RGB, type Vec3 } from '../math'

/** ホログラムの面：半透明の塗り＋光る輪郭 */
export interface Face {
  p: Vec3[]
  /** 外向きの法線（裏向きの面は描かない） */
  n: Vec3
  ctr: Vec3
  rgb: RGB
  a: number
  edge: RGB
  ea: number
  glow: number
  /** 地形・台座の面（衝動の色に強く染める） */
  tier: number
}

export interface Line {
  a: Vec3
  b: Vec3
  col: RGB
  a0: number
  /** 向き。カメラから裏になる線は描かない */
  n: Vec3 | null
  w: number
  glow: number
}

export interface FaceOptions {
  a?: number
  edge?: RGB
  ea?: number
  glow?: number
  tier?: number
  bottom?: boolean
}

export interface LineOptions {
  a?: number
  n?: Vec3
  w?: number
  glow?: number
}

export interface BoxColors {
  top?: RGB
  front?: RGB
  back?: RGB
  right?: RGB
  left?: RGB
}

/** 位置・回転・大きさを持つ座標の変換 */
export type Transform = (x: number, y: number, z: number) => Vec3

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const crs = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
export const dot3 = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const nrm = (a: Vec3): Vec3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1
  return [a[0] / l, a[1] / l, a[2] / l]
}
export const cross3 = crs
export const sub3 = sub

export function avg(pts: readonly Vec3[]): Vec3 {
  let x = 0
  let y = 0
  let z = 0
  for (const p of pts) {
    x += p[0]
    y += p[1]
    z += p[2]
  }
  return [x / pts.length, y / pts.length, z / pts.length]
}

/** 光の向き（面の明るさ） */
const LIGHT = nrm([-0.45, 0.85, -0.35])

export function transform(ox: number, oy: number, oz: number, rot = 0, scale = 1): Transform {
  const c = Math.cos(rot)
  const s = Math.sin(rot)
  return (x, y, z) => [ox + (x * c - z * s) * scale, oy + y * scale, oz + (x * s + z * c) * scale]
}

/** 面と線を積む道具。静的な舞台と、毎フレーム作り直す動くもの（牛・ケーブルカー）の両方で使う */
export function createBuilder(faces: Face[], lines: Line[]) {
  function face(input: Vec3[], col: RGB, center: Vec3, o: FaceOptions = {}): void {
    const first = input[0]
    const second = input[1]
    const third = input[2]
    if (!first || !second || !third) return
    let pts = input
    let n = nrm(crs(sub(second, first), sub(third, first)))
    const c = avg(pts)
    if (dot3(n, sub(c, center)) < 0) {
      pts = [...pts].reverse()
      n = [-n[0], -n[1], -n[2]]
    }
    const sh = 0.55 + 0.45 * Math.max(0, dot3(n, LIGHT))
    faces.push({
      p: pts,
      n,
      ctr: c,
      rgb: [col[0] * sh, col[1] * sh, col[2] * sh],
      a: o.a ?? 0.5,
      edge: o.edge ?? [Math.min(255, col[0] * 0.6 + 120), Math.min(255, col[1] * 0.6 + 130), Math.min(255, col[2] * 0.6 + 150)],
      ea: o.ea ?? 0.75,
      glow: o.glow ?? 0,
      tier: o.tier ?? 0,
    })
  }

  function line(a: Vec3, b: Vec3, col: RGB, o: LineOptions = {}): void {
    lines.push({ a, b, col, a0: o.a ?? 0.8, n: o.n ?? null, w: o.w ?? 1, glow: o.glow ?? 0 })
  }

  function box(f: Transform, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, col: RGB, o: FaceOptions = {}, cols: BoxColors = {}): void {
    const v: Vec3[] = [f(x0, y0, z0), f(x1, y0, z0), f(x1, y0, z1), f(x0, y0, z1), f(x0, y1, z0), f(x1, y1, z0), f(x1, y1, z1), f(x0, y1, z1)]
    const [v0, v1, v2, v3, v4, v5, v6, v7] = v as [Vec3, Vec3, Vec3, Vec3, Vec3, Vec3, Vec3, Vec3]
    const c = f((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)
    face([v4, v5, v6, v7], cols.top ?? col, c, o)
    face([v0, v1, v5, v4], cols.front ?? col, c, o)
    face([v2, v3, v7, v6], cols.back ?? col, c, o)
    face([v1, v2, v6, v5], cols.right ?? col, c, o)
    face([v3, v0, v4, v7], cols.left ?? col, c, o)
    if (o.bottom) face([v0, v1, v2, v3], col, c, o)
  }

  function gable(f: Transform, x0: number, z0: number, x1: number, z1: number, y0: number, hg: number, col: RGB, gcol: RGB, o: FaceOptions): void {
    const zm = (z0 + z1) / 2
    const cen = f((x0 + x1) / 2, y0 - 0.01, zm)
    const a = f(x0, y0, z0)
    const b = f(x1, y0, z0)
    const c = f(x1, y0, z1)
    const d = f(x0, y0, z1)
    const r0 = f(x0, y0 + hg, zm)
    const r1 = f(x1, y0 + hg, zm)
    face([a, b, r1, r0], col, cen, o)
    face([c, d, r0, r1], col, cen, o)
    face([a, d, r0], gcol, cen, o)
    face([b, c, r1], gcol, cen, o)
  }

  /** 腰折れ屋根。棟は x 方向、片側の幅の 55% で折れる */
  function gambrel(f: Transform, x0: number, z0: number, x1: number, z1: number, y0: number, hg: number, col: RGB, gcol: RGB, o: FaceOptions): void {
    const zm = (z0 + z1) / 2
    const hw = (z1 - z0) / 2
    const cen = f((x0 + x1) / 2, y0 - 0.02, zm)
    const prof: [number, number][] = [[z0, y0], [zm - hw * 0.5, y0 + hg * 0.68], [zm, y0 + hg], [zm + hw * 0.5, y0 + hg * 0.68], [z1, y0]]
    for (let k = 0; k < 4; k++) {
      const p = prof[k]
      const q = prof[k + 1]
      if (!p || !q) continue
      face([f(x0, p[1], p[0]), f(x1, p[1], p[0]), f(x1, q[1], q[0]), f(x0, q[1], q[0])], col, cen, o)
    }
    face(prof.map(p => f(x0, p[1], p[0])), gcol, f((x0 + x1) / 2, y0 + hg * 0.3, zm), o)
    face(prof.map(p => f(x1, p[1], p[0])), gcol, f((x0 + x1) / 2, y0 + hg * 0.3, zm), o)
  }

  /** 円柱。top が false なら蓋をしない */
  function cyl(f: Transform, x: number, y: number, z: number, r: number, h: number, seg: number, col: RGB, o: FaceOptions, top: RGB | false | null = null): void {
    const cen = f(x, y + h / 2, z)
    const tp: Vec3[] = []
    for (let i = 0; i < seg; i++) {
      const a0 = i / seg * TAU
      const a1 = (i + 1) / seg * TAU
      face([f(x + Math.cos(a0) * r, y, z + Math.sin(a0) * r), f(x + Math.cos(a1) * r, y, z + Math.sin(a1) * r), f(x + Math.cos(a1) * r, y + h, z + Math.sin(a1) * r), f(x + Math.cos(a0) * r, y + h, z + Math.sin(a0) * r)], col, cen, o)
      tp.push(f(x + Math.cos(a0) * r, y + h, z + Math.sin(a0) * r))
    }
    if (top !== false) face(tp, top ?? col, cen, o)
  }

  function dome(f: Transform, x: number, y: number, z: number, r: number, seg: number, rings: number, col: RGB, o: FaceOptions): void {
    const cen = f(x, y, z)
    const P = (a: number, b: number) => f(x + Math.cos(a) * Math.cos(b) * r, y + Math.sin(b) * r, z + Math.sin(a) * Math.cos(b) * r)
    for (let k = 0; k < rings; k++) {
      const b0 = k / rings * Math.PI / 2
      const b1 = (k + 1) / rings * Math.PI / 2
      for (let i = 0; i < seg; i++) {
        const a0 = i / seg * TAU
        const a1 = (i + 1) / seg * TAU
        if (k === rings - 1) face([P(a0, b0), P(a1, b0), P(a0, b1)], col, cen, o)
        else face([P(a0, b0), P(a1, b0), P(a1, b1), P(a0, b1)], col, cen, o)
      }
    }
  }

  function cone(f: Transform, x: number, y: number, z: number, r: number, h: number, seg: number, col: RGB, o: FaceOptions): void {
    const apex = f(x, y + h, z)
    const cen = f(x, y + h * 0.3, z)
    for (let i = 0; i < seg; i++) {
      const a0 = i / seg * TAU
      const a1 = (i + 1) / seg * TAU
      face([f(x + Math.cos(a0) * r, y, z + Math.sin(a0) * r), f(x + Math.cos(a1) * r, y, z + Math.sin(a1) * r), apex], col, cen, o)
    }
  }

  function circleLines(f: Transform, x: number, y: number, z: number, r: number, seg: number, col: RGB, o: LineOptions, axis: 'y' | 'z' = 'y'): void {
    const pts: Vec3[] = []
    for (let i = 0; i <= seg; i++) {
      const a = i / seg * TAU
      pts.push(axis === 'z' ? f(x + Math.cos(a) * r, y + Math.sin(a) * r, z) : f(x + Math.cos(a) * r, y, z + Math.sin(a) * r))
    }
    for (let i = 0; i < seg; i++) {
      const a = pts[i]
      const b = pts[i + 1]
      if (a && b) line(a, b, col, o)
    }
  }

  return { face, line, box, gable, gambrel, cyl, dome, cone, circleLines }
}

export type Builder = ReturnType<typeof createBuilder>

/** 配列の要素。範囲内であることが分かっている添字で使う（範囲外は実装の誤りなので投げる） */
export function at<T>(list: readonly T[], i: number): T {
  const item = list[i]
  if (item === undefined) throw new Error(`添字 ${i} が範囲外`)
  return item
}

export const sstep = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}
export const gs = (dx: number, dz: number, r: number): number => Math.exp(-(dx * dx + dz * dz) / (2 * r * r))

/** 台座の底の高さ */
export const BASE_Y = -0.16

export const GLASS: RGB = [150, 206, 240]
export const WHITE: RGB = [232, 234, 238]
/** 窓の灯り（暖色・寒色） */
export const WARM: RGB = [255, 214, 150]
export const COOL: RGB = [190, 225, 250]

/** 変換 f の下での、局所の向きの世界座標での法線 */
export function nrmF(f: Transform, dx: number, dy: number, dz: number): Vec3 {
  return nrm(sub(f(dx, dy, dz), f(0, 0, 0)))
}

export type HeightFn = (x: number, z: number) => number

/** 地形の色。透明度と輪郭の色を変えたいときは a・edge を付ける（水面など） */
export interface TerrainColor {
  rgb: RGB
  a?: number
  edge?: RGB
}

/** 地形の網・地形に沿った台座の側面・底・縁・等高線 */
export function terrainMesh(b: Builder, hT: HeightFn, color: (x: number, z: number, h: number) => TerrainColor, levels: readonly number[], G = 40): void {
  const { face, line } = b
  const CS = 2 / G
  const gh: number[][] = []
  for (let i = 0; i <= G; i++) {
    const row: number[] = []
    for (let j = 0; j <= G; j++) row.push(hT(-1 + i * CS, -1 + j * CS))
    gh.push(row)
  }
  const h = (i: number, j: number): number => gh[i]?.[j] ?? 0
  for (let i = 0; i < G; i++) {
    for (let j = 0; j < G; j++) {
      const x0 = -1 + i * CS
      const z0 = -1 + j * CS
      const x1 = x0 + CS
      const z1 = z0 + CS
      const pts: Vec3[] = [[x0, h(i, j), z0], [x1, h(i + 1, j), z0], [x1, h(i + 1, j + 1), z1], [x0, h(i, j + 1), z1]]
      const hm = (h(i, j) + h(i + 1, j + 1)) / 2
      const c = color(x0 + CS / 2, z0 + CS / 2, hm)
      face(pts, c.rgb, [x0, -9, z0], { a: c.a ?? 0.8, ea: 0.13, edge: c.edge ?? [120, 190, 170], tier: 1 })
    }
  }
  for (let i = 0; i < G; i++) {
    const x0 = -1 + i * CS
    const x1 = x0 + CS
    const o: FaceOptions = { a: 0.7, ea: 0.3, edge: [120, 160, 220], tier: 1 }
    const c: RGB = [30, 40, 60]
    face([[x0, BASE_Y, -1], [x1, BASE_Y, -1], [x1, h(i + 1, 0), -1], [x0, h(i, 0), -1]], c, [0, 0, 0], o)
    face([[x0, BASE_Y, 1], [x1, BASE_Y, 1], [x1, h(i + 1, G), 1], [x0, h(i, G), 1]], c, [0, 0, 0], o)
    face([[-1, BASE_Y, x0], [-1, BASE_Y, x1], [-1, h(0, i + 1), x1], [-1, h(0, i), x0]], c, [0, 0, 0], o)
    face([[1, BASE_Y, x0], [1, BASE_Y, x1], [1, h(G, i + 1), x1], [1, h(G, i), x0]], c, [0, 0, 0], o)
  }
  face([[-1, BASE_Y, -1], [1, BASE_Y, -1], [1, BASE_Y, 1], [-1, BASE_Y, 1]], [26, 36, 58], [0, 1, 0], { a: 0.7, ea: 0.6, edge: [120, 160, 220], tier: 1 })
  const edges: [number, number, number, number][] = [[-1, -1, 1, -1], [1, -1, 1, 1], [1, 1, -1, 1], [-1, 1, -1, -1]]
  for (const e of edges) {
    line([e[0], BASE_Y, e[1]], [e[2], BASE_Y, e[3]], [150, 190, 240], { a: 0.8, w: 1.4 })
    line([e[0], BASE_Y, e[1]], [e[0], hT(e[0], e[1]), e[1]], [150, 190, 240], { a: 0.7 })
  }
  // 標高が読めるよう、光る等高線（マーチングスクエア）
  for (const lv of levels) {
    for (let i = 0; i < G; i++) {
      for (let j = 0; j < G; j++) {
        const c: [number, number][] = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]]
        const pts: Vec3[] = []
        for (let k = 0; k < 4; k++) {
          const a = at(c, k)
          const bb = at(c, (k + 1) % 4)
          const ha = h(a[0], a[1])
          const hb = h(bb[0], bb[1])
          if ((ha < lv) !== (hb < lv)) {
            const t = (lv - ha) / (hb - ha)
            pts.push([-1 + (a[0] + (bb[0] - a[0]) * t) * CS, lv + 0.004, -1 + (a[1] + (bb[1] - a[1]) * t) * CS])
          }
        }
        const p0 = pts[0]
        const p1 = pts[1]
        if (p0 && p1) line(p0, p1, [150, 235, 200], { a: 0.32, n: [0, 1, 0] })
      }
    }
  }
}

export type Point2 = readonly [number, number]

export interface RoadOptions {
  edge?: RGB
  center?: RGB
  ea?: number
  noCenter?: boolean
}

/** 道路：淡い両端の線と、中央の破線。地形に沿わせる */
export function road(b: Builder, hT: HeightFn, pl: readonly Point2[], w: number, o: RoadOptions = {}): void {
  const ec = o.edge ?? [200, 214, 236]
  const cc = o.center ?? [255, 226, 180]
  const ea = o.ea ?? 0.42
  for (let k = 0; k < pl.length - 1; k++) {
    const [ax, az] = at(pl, k)
    const [bx, bz] = at(pl, k + 1)
    const l = Math.hypot(bx - ax, bz - az) || 1
    const nx = -(bz - az) / l
    const nz = (bx - ax) / l
    const n = Math.max(2, Math.ceil(l / 0.05))
    const p = (u: number, off: number): Vec3 => {
      const x = ax + (bx - ax) * u + nx * off
      const z = az + (bz - az) * u + nz * off
      return [x, hT(x, z) + 0.005, z]
    }
    for (let s = 0; s < n; s++) {
      const u0 = s / n
      const u1 = (s + 1) / n
      b.line(p(u0, w), p(u1, w), ec, { a: ea, n: [0, 1, 0] })
      b.line(p(u0, -w), p(u1, -w), ec, { a: ea, n: [0, 1, 0] })
      if (s % 2 === 0 && !o.noCenter) b.line(p(u0, 0), p(u1, 0), cc, { a: 0.5, n: [0, 1, 0] })
    }
  }
}

/** 切妻屋根の家：壁・屋根・灯りの窓 */
export function house(b: Builder, hT: HeightFn, x: number, z: number, rot: number, w: number, d: number, hg: number, wall: RGB, roof: RGB, lit: boolean): void {
  const f = transform(x, hT(x, z), z, rot, 1)
  b.box(f, -w, 0, -d, w, hg, d, wall, { a: 0.55, ea: 0.62 })
  b.gable(f, -w - 0.004, -d - 0.005, w + 0.004, d + 0.005, hg, d * 0.95, roof, wall, { a: 0.72, ea: 0.7 })
  const nF = nrmF(f, 0, 0, -1)
  const nB = nrmF(f, 0, 0, 1)
  b.line(f(-w * 0.62, hg * 0.55, -d - 0.001), f(-w * 0.18, hg * 0.55, -d - 0.001), lit ? WARM : COOL, { a: lit ? 0.85 : 0.5, n: nF, w: 1.6 })
  if (w > 0.026) b.line(f(w * 0.18, hg * 0.55, -d - 0.001), f(w * 0.62, hg * 0.55, -d - 0.001), COOL, { a: 0.5, n: nF, w: 1.6 })
  b.line(f(-w * 0.4, hg * 0.55, d + 0.001), f(w * 0.4, hg * 0.55, d + 0.001), lit ? WARM : COOL, { a: 0.45, n: nB, w: 1.4 })
}

/** 箱の4面に、階ごとの光る窓の帯（mull は縦の桟の数） */
export function windowBands(b: Builder, f: Transform, x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, step: number, col: RGB, a: number, mull = 0): void {
  const sides: [Point2, Point2, Vec3][] = [[[x0, z0], [x1, z0], [0, 0, -1]], [[x1, z0], [x1, z1], [1, 0, 0]], [[x1, z1], [x0, z1], [0, 0, 1]], [[x0, z1], [x0, z0], [-1, 0, 0]]]
  for (const [p, q, n] of sides) {
    const e = 0.0012
    const nw = nrmF(f, n[0], n[1], n[2])
    const ox = n[0] * e
    const oz = n[2] * e
    for (let y = y0 + step * 0.6; y < y1 - step * 0.2; y += step) {
      b.line(f(p[0] + ox, y, p[1] + oz), f(q[0] + ox, y, q[1] + oz), col, { a: a * (0.7 + 0.3 * Math.sin(y * 91 + p[0] * 13)), n: nw, w: 1.5 })
    }
    for (let m = 1; m < mull; m++) {
      const u = m / mull
      b.line(f(p[0] + (q[0] - p[0]) * u + ox, y0, p[1] + (q[1] - p[1]) * u + oz), f(p[0] + (q[0] - p[0]) * u + ox, y1, p[1] + (q[1] - p[1]) * u + oz), [200, 225, 245], { a: 0.35, n: nw })
    }
  }
}

export interface PolyPoint {
  x: number
  z: number
  /** 進む向き（x 軸からの角） */
  a: number
  /** 折れ線の全長 */
  tot: number
}

/** 折れ線の上を動くもの（車・電車・船）の、距離 s での位置と向き。端を越えたら最初に戻る */
export function polyAt(pl: readonly Point2[], s: number): PolyPoint {
  const seg: number[] = []
  let tot = 0
  for (let k = 0; k < pl.length - 1; k++) {
    const a = at(pl, k)
    const b = at(pl, k + 1)
    const l = Math.hypot(b[0] - a[0], b[1] - a[1])
    seg.push(l)
    tot += l
  }
  let d = ((s % tot) + tot) % tot
  for (let k = 0; k < seg.length; k++) {
    const l = at(seg, k)
    const a = at(pl, k)
    const b = at(pl, k + 1)
    if (d <= l) {
      const u = d / l
      return { x: a[0] + (b[0] - a[0]) * u, z: a[1] + (b[1] - a[1]) * u, a: Math.atan2(b[1] - a[1], b[0] - a[0]), tot }
    }
    d -= l
  }
  const first = at(pl, 0)
  return { x: first[0], z: first[1], a: 0, tot }
}

// ================= 遠景の粒子（地平線上。富士山と同じ距離） =================

/** 海のきらめき。b は方位（北から時計回り、ラジアン） */
export interface SeaParticle {
  b: number
  t: number
  ends: number
  tw: number
  sp: number
  sz: number
}

/** 山並みの粒子 */
export interface RidgeParticle {
  b: number
  h: number
  t: number
  ends: number
  L: number
  tw: number
  sz: number
}

/** 遠くの街並み（窓・屋上・航空障害灯） */
export interface SkylineParticle {
  b: number
  h: number
  t: number
  ends: number
  kind: 'body' | 'lit' | 'roof' | 'beacon'
  tw: number
  sz: number
}

export interface CloudParticle {
  x: number
  y: number
  sp: number
  a: number
  sz: number
}

/** 遠景の雲の帯（b は方位の度、y は地平線からの高さ、w は幅） */
export interface FarCloud {
  b: number
  y: number
  w: number
  a: number
}

/** 地平線のぼんやりした光（街の灯りの照り返し） */
export interface FarGlow {
  b: number
  c: RGB
  r: number
  a: number
}

export interface FarScenery {
  sea: SeaParticle[]
  ridge: RidgeParticle[]
  sky: SkylineParticle[]
  clouds: FarCloud[]
  glow: FarGlow[]
  /** 海の帯・山並みの高さ（地平線からの割合） */
  seaH: number
  ridgeH: number
}

export function emptyFar(): FarScenery {
  return { sea: [], ridge: [], sky: [], clouds: [], glow: [], seaH: 0.09, ridgeH: 0.28 }
}

/** 粒子の数に掛ける。低性能の端末では減らす */
export const countOf = (n: number, density: number): number => Math.round(n * density)

export function farSea(list: SeaParticle[], b0: number, b1: number, n: number, r: () => number): void {
  for (let k = 0; k < n; k++) {
    const bd = b0 + r() * (b1 - b0)
    const t = Math.pow(r(), 1.6)
    list.push({ b: bd * D2R, t, ends: Math.pow(Math.min(1, (bd - b0) / 20, (b1 - bd) / 20), 1.5), tw: r() * TAU, sp: 0.8 + r() * 1.6, sz: 0.9 + r() * 1.1 })
  }
}

export function farRidge(list: RidgeParticle[], b0: number, b1: number, layers: readonly (readonly [number, number])[], hfn: (bd: number, L: number) => number, r: () => number, fade = 14): void {
  for (const [L, n] of layers) {
    for (let k = 0; k < n; k++) {
      const bd = b0 + r() * (b1 - b0)
      const t = Math.pow(r(), 0.45)
      const ends = Math.min(1, (bd - b0) / fade, (b1 - bd) / fade)
      list.push({ b: bd * D2R, h: hfn(bd, L) * (0.75 + L * 0.2) * Math.min(1, ends * 1.5 + 0.2), t, ends, L, tw: r() * TAU, sz: 0.9 + r() * 1 })
    }
  }
}

export function farSkyline(list: SkylineParticle[], b0: number, b1: number, r: () => number, hmax: number, density: number): void {
  let bd = b0
  while (bd < b1) {
    const bw = 0.8 + r() * 2.4
    const ends = Math.min(1, (bd - b0) / 16, (b1 - bd) / 16)
    const h = (0.15 + Math.pow(r(), 2) * 0.85) * hmax * (0.35 + 0.65 * ends)
    const n = Math.round(10 + h * 160 * bw)
    for (let k = 0; k < n; k++) {
      const t = r()
      const b = (bd + r() * bw) * D2R
      const lit = r() < 0.22
      const tw = r() * TAU
      const sz = 0.8 + r() * 0.8
      // 低性能の端末では窓の粒子を間引く（並びは同じ乱数列のまま）
      if (density < 1 && (k % 2) === 1) continue
      list.push({ b, h, t, ends, kind: lit ? 'lit' : 'body', tw, sz })
    }
    for (let k = 0; k < 8; k++) list.push({ b: (bd + r() * bw) * D2R, h, t: 1, ends, kind: 'roof', tw: r() * TAU, sz: 1 })
    if (h > hmax * 0.55 && r() < 0.6) list.push({ b: (bd + bw / 2) * D2R, h: h * 1.05, t: 1, ends, kind: 'beacon', tw: r() * TAU, sz: 2 })
    bd += bw + r() * 0.6
  }
}

let cloudCache: { far: CloudParticle[], under: CloudParticle[] } | null = null

/** 遠景の雲と、台座の下を流れる雲の粒子（全舞台で共通） */
export function cloudParticles(): { far: CloudParticle[], under: CloudParticle[] } {
  if (cloudCache) return cloudCache
  const r = seeded(29)
  const far: CloudParticle[] = []
  const under: CloudParticle[] = []
  for (let k = 0; k < 1800; k++) far.push({ x: r(), y: r(), sp: 0.004 + r() * 0.006, a: r(), sz: 1.2 + r() * 1.8 })
  for (let k = 0; k < 2200; k++) under.push({ x: r(), y: r(), sp: 0.006 + r() * 0.01, a: r(), sz: 1.2 + r() * 2 })
  cloudCache = { far, under }
  return cloudCache
}

export interface Tree {
  p: Vec3
  kind: number
  sz: number
}

/** 光る点（つつじなど）。r は大きさ */
export interface GlowPoint {
  p: Vec3
  c: RGB
  r: number
}

let treeSpriteCache: HTMLCanvasElement[] | null = null

/** 木のスプライト3種（針葉樹・広葉樹・細い針葉樹） */
export function treeSprites(): HTMLCanvasElement[] {
  if (treeSpriteCache) return treeSpriteCache
  const fills = ['rgba(26,104,70,0.9)', 'rgba(34,122,74,0.9)', 'rgba(22,90,66,0.9)']
  const edges = ['rgba(130,255,190,0.95)', 'rgba(160,255,170,0.95)', 'rgba(110,235,200,0.95)']
  treeSpriteCache = [0, 1, 2].map((kind) => {
    const c = document.createElement('canvas')
    c.width = 40
    c.height = 56
    const x = c.getContext('2d')
    if (!x) throw new Error('Canvas 2D を使えない')
    x.fillStyle = fills[kind] ?? 'rgba(26,104,70,0.9)'
    x.strokeStyle = edges[kind] ?? 'rgba(130,255,190,0.95)'
    x.lineWidth = 1.6
    x.lineJoin = 'round'
    if (kind === 1) {
      x.beginPath()
      x.arc(20, 22, 14, 0, TAU)
      x.arc(11, 30, 9, 0, TAU)
      x.arc(29, 30, 9, 0, TAU)
      x.fill()
      x.beginPath()
      x.arc(20, 22, 14, Math.PI * 0.95, Math.PI * 2.05)
      x.stroke()
      x.beginPath()
      x.arc(11, 30, 9, Math.PI * 0.5, Math.PI * 1.3)
      x.stroke()
      x.beginPath()
      x.arc(29, 30, 9, -Math.PI * 0.3, Math.PI * 0.5)
      x.stroke()
      x.fillRect(18, 38, 4, 14)
    }
    else {
      const k = kind === 2 ? 0.8 : 1
      for (const t of [[20, 3, 14, 26], [20, 14, 17, 40], [20, 26, 19, 52]] as const) {
        x.beginPath()
        x.moveTo(t[0], t[1])
        x.lineTo(t[0] + t[2] * k, t[3])
        x.lineTo(t[0] - t[2] * k, t[3])
        x.closePath()
        x.fill()
        x.stroke()
      }
    }
    return c
  })
  return treeSpriteCache
}

let starCache: HTMLCanvasElement | null = null

/** 星空（UI モックの KnScene の値。オリジナル版の星より少し多く明るい） */
export function townStars(): HTMLCanvasElement {
  if (starCache) return starCache
  const c = document.createElement('canvas')
  c.width = 1024
  c.height = 1024
  const x = c.getContext('2d')
  if (!x) throw new Error('Canvas 2D を使えない')
  const r = seeded(5)
  for (let k = 0; k < 760; k++) {
    x.fillStyle = `rgba(220,230,255,${0.15 + r() * 0.6})`
    x.beginPath()
    x.arc(r() * 1024, r() * 1024, 0.3 + r() * 0.9, 0, TAU)
    x.fill()
  }
  starCache = c
  return c
}
