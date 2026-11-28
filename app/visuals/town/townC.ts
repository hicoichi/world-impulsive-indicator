// 街タイプC「都市」：碁盤の目の通りに並ぶビル、運河、高架の環状鉄道、高速道路、超高層ビル、駅、公園。
// 形・値・配置は UI モック（docs/MVP_SP版_画面遷移あり/KnScene.dc.html の buildC）のもの

import { seeded, type RGB, type Vec3 } from '../math'
import {
  at, COOL, createBuilder, emptyFar, farSkyline, GLASS, gs, nrmF, polyAt, road, terrainMesh, transform, WARM, windowBands,
  type Point2, type Tree,
} from './geometry'
import type { SceneDensity, TownLife, TownScene } from './scene'

const GY = 0.03
const CANZ = -0.62
const heightAt = (_x: number, z: number): number => (Math.abs(z - CANZ) < 0.04 ? 0.012 : GY)
const isPark = (x: number, z: number): boolean => x > 0.27 && x < 0.73 && z > 0.27 && z < 0.73
const SUPER: Point2 = [0.125, -0.125]
const STATION: Point2 = [-0.375, 0.375]
const RAIL_Y = GY + 0.13
const LOOP: readonly Point2[] = [[-0.625, -0.875], [0.625, -0.875], [0.875, -0.625], [0.875, 0.625], [0.625, 0.875], [-0.625, 0.875], [-0.875, 0.625], [-0.875, -0.625], [-0.625, -0.875]]
const EXP_Y = GY + 0.09
const EXP: readonly Point2[] = Array.from({ length: 31 }, (_, i): Point2 => {
  const u = i / 30
  return [-1 + 2 * u, -0.38 + 0.5 * u + 0.16 * Math.sin(u * 5.2)]
})

interface CarLight {
  s: number
  v: number
  lane: number
}

function createLife(carLights: readonly CarLight[], beacons: readonly Vec3[]): TownLife {
  const cars = carLights.map(c => ({ ...c }))
  let trainS = 0
  return {
    build(b, dt, kit) {
      trainS += dt * 0.32 * kit.motion
      for (let c = 0; c < 4; c++) {
        const q = polyAt(LOOP, trainS - c * 0.075)
        const f = transform(q.x, RAIL_Y, q.z, q.a, 1)
        b.box(f, -0.034, 0.002, -0.012, 0.034, 0.024, 0.012, [226, 232, 240], { a: 0.78, ea: 0.95, glow: 0.4 }, { top: [150, 160, 180] })
        b.line(f(-0.03, 0.014, -0.0125), f(0.03, 0.014, -0.0125), [120, 220, 160], { a: 0.9, n: nrmF(f, 0, 0, -1), w: 2 })
        b.line(f(-0.03, 0.014, 0.0125), f(0.03, 0.014, 0.0125), [120, 220, 160], { a: 0.9, n: nrmF(f, 0, 0, 1), w: 2 })
      }
    },
    highlight(kit, intro, dt) {
      const head = kit.sprite([225, 240, 255])
      const tail = kit.sprite([255, 80, 70])
      for (const c of cars) {
        c.s += c.v * dt * kit.motion
        const q = polyAt(EXP, c.s)
        const nx = -Math.sin(q.a)
        const nz = Math.cos(q.a)
        const p = kit.P([q.x + nx * c.lane, EXP_Y + 0.006, q.z + nz * c.lane])
        kit.glow(c.v > 0 ? head : tail, p.x, p.y, 0.014 * p.s, 0.75 * intro)
      }
      // 航空障害灯の点滅（動きを減らす設定では点けたまま）
      const beacon = kit.sprite([255, 70, 60])
      beacons.forEach((bp, i) => {
        const on = !kit.motion || Math.sin(kit.T * 2.4 + i * 1.7) > 0.2
        if (!on) return
        const p = kit.P(bp)
        kit.glow(beacon, p.x, p.y, 0.03 * p.s, 0.9 * intro)
      })
      const sp = kit.P([SUPER[0], GY + 1.29, SUPER[1]])
      kit.glow(head, sp.x, sp.y, 0.14 * sp.s, 0.35 * intro)
    },
  }
}

const sceneCache = new Map<number, TownScene>()

export function townC(density: SceneDensity = { particles: 1 }): TownScene {
  const hit = sceneCache.get(density.particles)
  if (hit) return hit
  const faces: TownScene['faces'] = []
  const lines: TownScene['lines'] = []
  const b = createBuilder(faces, lines)
  const { face, line, box, circleLines } = b
  const hT = heightAt

  terrainMesh(b, hT, (x, z) => {
    if (Math.abs(z - CANZ) < 0.04) return { rgb: [36, 96, 150], a: 0.75, edge: [130, 200, 255] }
    if (isPark(x, z)) return { rgb: [56, 116, 80] }
    return { rgb: [42, 52, 68], a: 0.85, edge: [110, 140, 190] }
  }, [], 40)
  // 運河の岸と水面のさざ波
  for (const s of [-1, 1]) line([-1, GY, CANZ + s * 0.04], [1, GY, CANZ + s * 0.04], [170, 220, 255], { a: 0.7, n: [0, 1, 0] })
  for (let k = 0; k < 20; k++) line([-0.95 + k * 0.1, 0.014, CANZ - 0.02 + (k % 3) * 0.015], [-0.9 + k * 0.1, 0.014, CANZ - 0.02 + (k % 3) * 0.015], [190, 230, 255], { a: 0.4, n: [0, 1, 0] })
  // 碁盤の目の通り（2本の大通りだけ中央線）
  const AVENUES = [-0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75] as const
  for (const v of AVENUES) {
    const main = v === 0
    road(b, hT, [[v, -0.98], [v, 0.98]], main ? 0.03 : 0.018, { noCenter: !main, ea: 0.5 })
    if (v !== -0.5) road(b, hT, [[-0.98, v], [0.98, v]], main ? 0.03 : 0.018, { noCenter: !main, ea: 0.5 })
  }
  // 運河を渡る橋
  for (const x of AVENUES) {
    const f = transform(x, GY, CANZ, 0, 1)
    box(f, -0.025, -0.006, -0.05, 0.025, 0.002, 0.05, [150, 156, 170], { a: 0.75, ea: 0.85 })
  }
  const blocks: Point2[] = []
  for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) blocks.push([-1 + i * 0.25 + 0.125, -1 + j * 0.25 + 0.125])
  const tops: Vec3[] = []
  const beacons: Vec3[] = []
  const trees: Tree[] = []
  const r = seeded(53)
  const TOWER: readonly RGB[] = [[70, 118, 168], [92, 140, 182], [58, 98, 146], [96, 150, 160]]
  const CONC: readonly RGB[] = [[150, 150, 160], [172, 164, 152], [110, 118, 134], [186, 184, 188], [140, 120, 110]]
  const base = transform(0, GY, 0, 0, 1)

  /** ビル。高いものは途中でセットバックし、屋上に設備・ヘリポートの輪・アンテナ */
  function tower(x0: number, z0: number, x1: number, z1: number, H: number, kind: number): void {
    const f = base
    const glass = kind === 0
    const col = glass ? at(TOWER, Math.floor(r() * 3)) : at(CONC, Math.floor(r() * 5))
    const set = H > 0.45 && r() < 0.55
    const H1 = set ? H * 0.68 : H
    const skin = glass ? { a: 0.42, ea: 0.5, glow: 0.12 } : { a: 0.62, ea: 0.45 }
    box(f, x0, 0, z0, x1, H1, z1, col, skin)
    windowBands(b, f, x0, z0, x1, z1, 0, H1, glass ? 0.04 : 0.032, r() < 0.5 ? WARM : COOL, glass ? 0.55 : 0.7, glass ? 3 : 0)
    let tx0 = x0
    let tz0 = z0
    let tx1 = x1
    let tz1 = z1
    let top = H1
    if (set) {
      const ix = (x1 - x0) * 0.18
      const iz = (z1 - z0) * 0.18
      tx0 = x0 + ix
      tz0 = z0 + iz
      tx1 = x1 - ix
      tz1 = z1 - iz
      box(f, tx0, H1, tz0, tx1, H, tz1, col, skin)
      windowBands(b, f, tx0, tz0, tx1, tz1, H1, H, 0.04, WARM, 0.55, 0)
      top = H
    }
    const cx = (tx0 + tx1) / 2
    const cz = (tz0 + tz1) / 2
    box(f, tx0, top, tz0, tx1, top + 0.006, tz1, [120, 126, 140], { a: 0.5, ea: 0.8 })
    if (top > 0.35 && r() < 0.5) circleLines(f, cx, top + 0.008, cz, Math.min(tx1 - tx0, tz1 - tz0) * 0.32, 16, [255, 220, 120], { a: 0.8, n: [0, 1, 0] })
    else if (r() < 0.6) box(f, cx - 0.012, top + 0.006, cz - 0.01, cx + 0.014, top + 0.022, cz + 0.012, [150, 156, 170], { a: 0.6, ea: 0.85 })
    if (top > 0.4) {
      line(f(cx, top, cz), f(cx, top + 0.06, cz), [220, 226, 236], { a: 0.8 })
      beacons.push([cx, GY + top + 0.06, cz])
    }
    tops.push([cx, GY + top + 0.01, cz])
  }

  for (const [bx, bz] of blocks) {
    if (isPark(bx, bz)) continue
    if (Math.abs(bz - CANZ) < 0.1) {
      // 運河沿い：低い倉庫・ロフト
      for (const dx of [-0.06, 0.06]) {
        const f = transform(bx + dx, GY, bz + 0.07, 0, 1)
        box(f, -0.045, 0, -0.03, 0.045, 0.05, 0.02, at(CONC, Math.floor(r() * 5)), { a: 0.6, ea: 0.8 })
        windowBands(b, f, -0.045, -0.03, 0.045, 0.02, 0, 0.05, 0.025, WARM, 0.7, 0)
        tops.push([bx + dx, GY + 0.06, bz + 0.07])
      }
      continue
    }
    if (Math.abs(bx - SUPER[0]) < 0.01 && Math.abs(bz - SUPER[1]) < 0.01) continue
    if (Math.abs(bx - STATION[0]) < 0.01 && Math.abs(bz - STATION[1]) < 0.01) continue
    const cen = gs(bx - 0.1, bz + 0.05, 0.5)
    const m = 0.1
    const split = r()
    const hgt = () => 0.08 + (0.12 + 0.62 * cen) * (0.35 + r() * 0.65)
    if (split < 0.3) {
      const h = hgt() * 1.15
      tower(bx - m + 0.005, bz - m + 0.005, bx + m - 0.005, bz + m - 0.005, h, r() < 0.55 ? 0 : 1)
    }
    else if (split < 0.65) {
      const h1 = hgt()
      tower(bx - m + 0.005, bz - m + 0.005, bx - 0.005, bz + m - 0.005, h1, r() < 0.5 ? 0 : 1)
      const h2 = hgt()
      tower(bx + 0.01, bz - m + 0.005, bx + m - 0.005, bz + m - 0.005, h2, r() < 0.5 ? 0 : 1)
    }
    else {
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
        if (r() < 0.12) continue
        const x0 = bx + (sx < 0 ? -m + 0.005 : 0.008)
        const z0 = bz + (sz < 0 ? -m + 0.005 : 0.008)
        const h = hgt() * 0.8
        tower(x0, z0, x0 + m - 0.013, z0 + m - 0.013, h, r() < 0.4 ? 0 : 1)
      }
    }
  }

  // 超高層ビル：細くなる4段、冠の輪、尖塔
  {
    const f = transform(SUPER[0], GY, SUPER[1], Math.PI / 4, 1)
    const stages: [number, number, number][] = [[0.07, 0, 0.5], [0.058, 0.5, 0.86], [0.046, 0.86, 1.12], [0.032, 1.12, 1.28]]
    for (const [w, y0, y1] of stages) {
      box(f, -w, y0, -w, w, y1, w, [110, 170, 220], { a: 0.4, ea: 0.75, glow: 0.35 })
      windowBands(b, f, -w, -w, w, w, y0, y1, 0.04, COOL, 0.55, 4)
    }
    circleLines(f, 0, 1.29, 0, 0.05, 24, [240, 248, 255], { a: 0.95, w: 1.6, glow: 1 })
    circleLines(f, 0, 1.24, 0, 0.045, 24, [240, 248, 255], { a: 0.7, glow: 1 })
    line(f(0, 1.28, 0), f(0, 1.46, 0), [240, 248, 255], { a: 0.9, w: 1.4 })
    box(f, -0.11, 0, -0.11, 0.11, 0.05, 0.11, [180, 200, 220], { a: 0.45, ea: 0.85 })
    tops.push([SUPER[0], GY + 1.3, SUPER[1]])
    beacons.push([SUPER[0], GY + 1.46, SUPER[1]])
  }
  // 駅：ホームを覆う長いガラスの屋根
  {
    const f = transform(STATION[0], GY, STATION[1], 0, 1)
    box(f, -0.1, 0, -0.07, 0.1, 0.06, 0.07, [200, 200, 206], { a: 0.55, ea: 0.85 })
    windowBands(b, f, -0.1, -0.07, 0.1, 0.07, 0, 0.06, 0.03, WARM, 0.7, 0)
    for (let i = 0; i < 8; i++) {
      const a0 = i / 8 * Math.PI
      const a1 = (i + 1) / 8 * Math.PI
      face([f(-0.105, 0.06 + Math.sin(a0) * 0.035, Math.cos(a0) * 0.075), f(0.105, 0.06 + Math.sin(a0) * 0.035, Math.cos(a0) * 0.075), f(0.105, 0.06 + Math.sin(a1) * 0.035, Math.cos(a1) * 0.075), f(-0.105, 0.06 + Math.sin(a1) * 0.035, Math.cos(a1) * 0.075)], GLASS, f(0, 0.04, 0), { a: 0.3, ea: 0.9, glow: 0.6 })
    }
    tops.push([STATION[0], GY + 0.1, STATION[1]])
  }
  // 公園の区画：木と噴水の広場
  {
    const pc: Point2 = [0.5, 0.5]
    const origin = transform(0, 0, 0, 0, 1)
    circleLines(origin, pc[0], GY + 0.004, pc[1], 0.05, 20, [200, 230, 255], { a: 0.8, n: [0, 1, 0], glow: 0.5 })
    circleLines(origin, pc[0], GY + 0.004, pc[1], 0.02, 14, [200, 230, 255], { a: 0.7, n: [0, 1, 0] })
    for (let k = 0; k < 80; k++) {
      const x = 0.29 + r() * 0.42
      const z = 0.29 + r() * 0.42
      if (Math.hypot(x - pc[0], z - pc[1]) < 0.07) continue
      trees.push({ p: [x, GY, z], kind: r() < 0.8 ? 1 : 0, sz: 0.5 + r() * 0.3 })
    }
  }
  // 大通りの並木
  for (let k = -0.96; k < 0.97; k += 0.06) {
    for (const s of [-1, 1]) {
      if (Math.abs(k) > 0.04 && Math.abs(k - CANZ) > 0.06) trees.push({ p: [s * 0.044, GY, k], kind: 1, sz: 0.36 })
      if (Math.abs(k) > 0.04) trees.push({ p: [k, GY, s * 0.044], kind: 1, sz: 0.36 })
    }
  }
  // 高架の環状鉄道（橋脚の上）
  for (let k = 0; k < LOOP.length - 1; k++) {
    const a = at(LOOP, k)
    const c = at(LOOP, k + 1)
    const l = Math.hypot(c[0] - a[0], c[1] - a[1])
    const n = Math.ceil(l / 0.06)
    const nx = -(c[1] - a[1]) / l
    const nz = (c[0] - a[0]) / l
    const p = (u: number, o: number): Vec3 => [a[0] + (c[0] - a[0]) * u + nx * o, RAIL_Y, a[1] + (c[1] - a[1]) * u + nz * o]
    for (let s = 0; s < n; s++) {
      const u0 = s / n
      const u1 = (s + 1) / n
      const mid = p(u0, 0)
      face([p(u0, -0.016), p(u1, -0.016), p(u1, 0.016), p(u0, 0.016)], [120, 126, 140], [mid[0], -9, mid[2]], { a: 0.7, ea: 0.5 })
      for (const o of [-0.016, 0.016]) line(p(u0, o), p(u1, o), [210, 220, 240], { a: 0.8 })
      if (s % 2 === 0) line([mid[0], GY, mid[2]], [mid[0], RAIL_Y, mid[2]], [170, 180, 200], { a: 0.6, w: 1.4 })
    }
  }
  // 高速道路：街を横切る高架の曲線
  for (let k = 0; k < EXP.length - 1; k++) {
    const a = at(EXP, k)
    const c = at(EXP, k + 1)
    const l = Math.hypot(c[0] - a[0], c[1] - a[1])
    const nx = -(c[1] - a[1]) / l
    const nz = (c[0] - a[0]) / l
    const p = (q: Point2, o: number): Vec3 => [q[0] + nx * o, EXP_Y, q[1] + nz * o]
    face([p(a, -0.028), p(c, -0.028), p(c, 0.028), p(a, 0.028)], [96, 104, 120], [a[0], -9, a[1]], { a: 0.75, ea: 0.4 })
    for (const o of [-0.028, 0.028]) line(p(a, o), p(c, o), [220, 226, 240], { a: 0.8 })
    if (k % 2 === 0) line([a[0], GY, a[1]], [a[0], EXP_Y, a[1]], [170, 180, 200], { a: 0.6, w: 1.6 })
  }
  const carLights: CarLight[] = []
  for (let k = 0; k < 26; k++) {
    const s = r() * 3
    const v = (0.15 + r() * 0.12) * (k % 2 ? 1 : -1)
    carLights.push({ s, v, lane: k % 2 ? 0.012 : -0.012 })
  }

  // 遠景：ぐるりと遠くの街並みと、地平線の街明かり
  const far = emptyFar()
  {
    const r2 = seeded(61)
    farSkyline(far.sky, 0, 359, r2, 0.34, density.particles)
    for (let bd = 0; bd < 360; bd += 45) far.glow.push({ b: bd, c: [255, 190, 120], r: 0.5, a: 0.18 })
  }

  const scene: TownScene = {
    faces,
    lines,
    trees,
    glows: [],
    heightAt,
    anchors: tops.filter((_, i) => i % 3 === 0),
    seeds: tops.filter((_, i) => i % 9 === 0).slice(0, 6),
    flagAt: [0.5, GY, 0.5],
    padAt: [-0.92, GY, 0.0],
    padDir: 0,
    launchAt: [0.5, GY, 0.5],
    far,
    createLife: () => createLife(carLights, beacons),
  }
  sceneCache.set(density.particles, scene)
  return scene
}
