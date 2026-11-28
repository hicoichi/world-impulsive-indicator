// 街タイプD「海辺の町」：南に湾と砂浜、港（防波堤・桟橋・倉庫・クレーン）、海沿いの道路と鉄道、
// 岬の灯台、浜辺のホテル、林の丘を上る家々。形・値・配置は UI モック（docs/MVP_SP版_画面遷移あり/KnScene.dc.html の buildD）のもの

import { clamp, seeded, TAU, type RGB, type Vec3 } from '../math'
import {
  at, COOL, countOf, createBuilder, emptyFar, farRidge, farSea, GLASS, gs, house, nrmF, polyAt, road, sstep, terrainMesh, transform, WARM, WHITE,
  type Point2, type Tree,
} from './geometry'
import type { SceneDensity, TownLife, TownScene } from './scene'

const coastZ = (x: number): number => -0.16 + 0.1 * Math.sin(x * 2.6 + 0.5) - 0.06 * gs(x + 0.62, 0, 0.18)
const capeV = (x: number, z: number): number => 1 - Math.pow((x - 0.8) / 0.17, 2) - Math.pow((z + 0.5) / 0.4, 2)
const landK = (x: number, z: number): number => Math.max(sstep(-0.012, 0.012, z - coastZ(x)), sstep(-0.08, 0.08, capeV(x, z)))
const SEA_Y = 0.01

function heightAt(x: number, z: number): number {
  const lk = landK(x, z)
  if (lk <= 0) return SEA_Y - 0.004
  const up = Math.max(0, z - coastZ(x))
  let h = 0.035 + 0.5 * Math.pow(sstep(0.12, 1.05, up), 1.25) + 0.12 * gs(x + 0.5, z - 0.85, 0.3) + 0.1 * gs(x - 0.45, z - 0.9, 0.28) + 0.03 * Math.sin(x * 7 + z * 3) * sstep(0.4, 0.8, up)
  h += 0.11 * gs(x - 0.82, z + 0.62, 0.12) * sstep(0, 0.3, capeV(x, z))
  return SEA_Y + (h - SEA_Y) * lk
}

const isSea = (x: number, z: number): boolean => landK(x, z) < 0.5
const upOf = (x: number, z: number): number => z - coastZ(x)

/** 海岸線（波の線・道路・鉄道の基準） */
const SHORE: readonly Point2[] = Array.from({ length: 51 }, (_, i): Point2 => {
  const x = -1 + i * 0.04
  return [x, coastZ(x)]
})
const ROAD_OFF = 0.1
const RAIL_OFF = 0.17
const RAIL: readonly Point2[] = SHORE.map(([x]): Point2 => [x, coastZ(x) + RAIL_OFF])
const LH: Point2 = [0.82, -0.8]
const LHY = heightAt(LH[0], LH[1])

interface Boat {
  x: number
  z: number
  a: number
  ph: number
  col: RGB
}

interface Runner {
  pl: Point2[]
  s: number
  v: number
}

const BOAT_COLORS: readonly RGB[] = [[236, 236, 240], [70, 120, 200], [220, 80, 70]]

function createLife(): TownLife {
  const boats: Boat[] = []
  {
    const r = seeded(77)
    for (let k = 0; k < 6; k++) boats.push({ x: -0.88 + k * 0.045, z: -0.36 - (k % 2) * 0.05, a: Math.PI / 2 + (r() - 0.5) * 0.4, ph: r() * TAU, col: at(BOAT_COLORS, k % 3) })
  }
  const routes: Point2[][] = [[[-0.55, -0.5], [-0.3, -0.75], [0.1, -0.92], [0.5, -0.95]], [[-0.7, -0.45], [-0.62, -0.7], [-0.2, -0.88], [0.25, -0.75]]]
  const runners: Runner[] = routes.map((pl, i) => ({ pl: [...pl, ...pl.slice(0, -1).reverse()], s: i * 0.7, v: 0.07 + i * 0.02 }))
  let trainS = 0
  return {
    build(b, dt, kit) {
      const T = kit.T
      const bob = kit.motion
      for (const bt of boats) {
        const f = transform(bt.x, SEA_Y + 0.003 * Math.sin(T * 1.6 + bt.ph) * bob, bt.z, bt.a + 0.05 * Math.sin(T * 1.1 + bt.ph) * bob, 1)
        b.box(f, -0.022, 0, -0.008, 0.022, 0.008, 0.008, bt.col, { a: 0.85, ea: 0.9 })
        b.box(f, -0.004, 0.008, -0.005, 0.01, 0.018, 0.005, WHITE, { a: 0.8, ea: 0.9 })
      }
      for (const rn of runners) {
        rn.s += rn.v * dt * kit.motion
        const q = polyAt(rn.pl, rn.s)
        const f = transform(q.x, SEA_Y + 0.003 * Math.sin(T * 1.8) * bob, q.z, q.a, 1.2)
        b.box(f, -0.022, 0, -0.008, 0.022, 0.008, 0.008, [236, 236, 240], { a: 0.85, ea: 0.9 })
        b.box(f, -0.012, 0.008, -0.005, 0.004, 0.019, 0.005, [70, 120, 200], { a: 0.85, ea: 0.9 })
      }
      trainS += dt * 0.22 * kit.motion
      const span = polyAt(RAIL, 0).tot
      const s0 = (Math.sin(trainS) * 0.5 + 0.5) * (span - 0.2) + 0.1
      for (let c = 0; c < 2; c++) {
        const q = polyAt(RAIL, s0 - c * 0.07)
        const f = transform(q.x, heightAt(q.x, q.z) + 0.006, q.z, q.a, 1)
        b.box(f, -0.032, 0, -0.01, 0.032, 0.022, 0.01, [236, 226, 200], { a: 0.8, ea: 0.95 }, { top: [80, 130, 160] })
        b.line(f(-0.028, 0.013, -0.0105), f(0.028, 0.013, -0.0105), [255, 160, 80], { a: 0.9, n: nrmF(f, 0, 0, -1), w: 2 })
      }
    },
    highlight(kit, intro) {
      const { ctx, P, T } = kit
      // 浜に寄せる波
      for (let w = 0; w < 3; w++) {
        const ph = (T * 0.35 + w / 3) % 1
        const off = -0.008 - ph * 0.06
        ctx.globalAlpha = Math.sin(ph * Math.PI) * 0.75 * intro
        ctx.strokeStyle = 'rgba(225,245,255,1)'
        ctx.lineWidth = 1.4
        ctx.beginPath()
        let started = false
        for (const [x] of SHORE) {
          if (x < -0.3 || x > 0.62) {
            started = false
            continue
          }
          const p = P([x, SEA_Y + 0.002, coastZ(x) + off])
          if (started) ctx.lineTo(p.x, p.y)
          else {
            ctx.moveTo(p.x, p.y)
            started = true
          }
        }
        ctx.stroke()
      }
      // 湾のきらめき
      const sw = kit.sprite([225, 240, 255])
      for (let k = 0; k < 40; k++) {
        const x = -0.95 + ((k * 0.377 + T * 0.01) % 1) * 1.6
        const z = -0.97 + ((k * 0.613) % 1) * 0.6
        if (!isSea(x, z)) continue
        const p = P([x, SEA_Y + 0.002, z])
        kit.glow(sw, p.x, p.y, 0.01 * p.s, Math.max(0, Math.sin(T * 1.7 + k * 2.3)) * 0.6 * intro)
      }
      // 灯台の灯りと、回る光の帯
      const lp = P([LH[0], LHY + 0.163, LH[1]])
      kit.glow(kit.sprite([255, 236, 170]), lp.x, lp.y, 0.06 * lp.s, 0.8 * intro)
      const a = T * 0.9
      const far = P([LH[0] + Math.cos(a) * 0.9, LHY + 0.16, LH[1] + Math.sin(a) * 0.9])
      const gr = ctx.createLinearGradient(lp.x, lp.y, far.x, far.y)
      gr.addColorStop(0, 'rgba(255,236,180,0.5)')
      gr.addColorStop(1, 'rgba(255,236,180,0)')
      ctx.globalAlpha = intro
      ctx.fillStyle = gr
      ctx.beginPath()
      ctx.moveTo(lp.x, lp.y)
      const nx = -Math.sin(a) * 0.08
      const nz = Math.cos(a) * 0.08
      const f1 = P([LH[0] + Math.cos(a) * 0.9 + nx, LHY + 0.16, LH[1] + Math.sin(a) * 0.9 + nz])
      const f2 = P([LH[0] + Math.cos(a) * 0.9 - nx, LHY + 0.16, LH[1] + Math.sin(a) * 0.9 - nz])
      ctx.lineTo(f1.x, f1.y)
      ctx.lineTo(f2.x, f2.y)
      ctx.closePath()
      ctx.fill()
      // 防波堤の灯台（赤・緑の点滅）
      for (const [x, y, z, col] of [[-0.62, 0.08, -0.6, [255, 80, 70]], [-0.48, 0.08, -0.56, [120, 255, 160]]] as const) {
        const p = P([x, y, z])
        if (!kit.motion || Math.sin(T * 3 + x * 9) > 0) kit.glow(kit.sprite([col[0], col[1], col[2]]), p.x, p.y, 0.025 * p.s, 0.9 * intro)
      }
    },
  }
}

const sceneCache = new Map<number, TownScene>()

export function townD(density: SceneDensity = { particles: 1 }): TownScene {
  const hit = sceneCache.get(density.particles)
  if (hit) return hit
  const faces: TownScene['faces'] = []
  const lines: TownScene['lines'] = []
  const b = createBuilder(faces, lines)
  const { face, line, box, gable, cyl, cone, circleLines } = b
  const hT = heightAt

  terrainMesh(b, hT, (x, z, h) => {
    if (isSea(x, z)) return { rgb: [30, 86, 146], a: 0.7, edge: [120, 190, 255] }
    const up = upOf(x, z)
    if (up < 0.07 && x > -0.35 && x < 0.55) return { rgb: [196, 178, 140] }
    if (h > 0.2) return { rgb: [34, 84, 60] }
    return { rgb: [70, 96, 90] }
  }, [0.18, 0.3, 0.42], 40)

  // 港：2本の防波堤、桟橋、倉庫、クレーン
  const HB: Point2 = [-0.62, coastZ(-0.62)]
  {
    const arm = (pts: readonly Point2[]): void => {
      for (let k = 0; k < pts.length - 1; k++) {
        const a = at(pts, k)
        const c = at(pts, k + 1)
        const l = Math.hypot(c[0] - a[0], c[1] - a[1])
        const nx = -(c[1] - a[1]) / l * 0.014
        const nz = (c[0] - a[0]) / l * 0.014
        face([[a[0] - nx, 0.026, a[1] - nz], [c[0] - nx, 0.026, c[1] - nz], [c[0] + nx, 0.026, c[1] + nz], [a[0] + nx, 0.026, a[1] + nz]], [176, 180, 188], [a[0], -9, a[1]], { a: 0.8, ea: 0.9 })
        for (const s of [-1, 1]) line([a[0] + nx * s, 0.026, a[1] + nz * s], [a[0] + nx * s, SEA_Y, a[1] + nz * s], [176, 180, 188], { a: 0.5 })
      }
    }
    arm([[-0.95, coastZ(-0.95)], [-0.92, -0.42], [-0.78, -0.56], [-0.62, -0.6]])
    arm([[-0.32, coastZ(-0.32) + 0.01], [-0.36, -0.42], [-0.48, -0.56]])
    cyl(transform(-0.62, 0.026, -0.6, 0, 1), 0, 0, 0, 0.012, 0.05, 10, [230, 60, 60], { a: 0.8, ea: 0.9 })
    cyl(transform(-0.48, 0.026, -0.56, 0, 1), 0, 0, 0, 0.012, 0.05, 10, [236, 236, 236], { a: 0.8, ea: 0.9 })
    const pf = transform(-0.66, 0.024, HB[1] - 0.08, 0, 1)
    box(pf, -0.012, -0.012, -0.09, 0.012, 0.004, 0.08, [170, 160, 150], { a: 0.8, ea: 0.85 })
    for (let k = 0; k < 6; k++) line(pf(-0.012, -0.012, -0.08 + k * 0.03), pf(-0.012, -0.03, -0.08 + k * 0.03), [170, 160, 150], { a: 0.5 })
    const sheds: readonly [number, number][] = [[-0.84, 0.07], [-0.74, 0.07], [-0.5, 0.06]]
    const walls: readonly RGB[] = [[150, 160, 176], [190, 186, 176], [120, 140, 160]]
    const roofs: readonly RGB[] = [[70, 110, 150], [150, 80, 60], [90, 96, 104]]
    sheds.forEach(([x, dz], i) => {
      const z = coastZ(x) + dz
      const f = transform(x, hT(x, z), z, 0, 1)
      box(f, -0.045, 0, -0.03, 0.045, 0.04, 0.03, at(walls, i), { a: 0.6, ea: 0.85 })
      gable(f, -0.047, -0.032, 0.047, 0.032, 0.04, 0.02, at(roofs, i), [190, 186, 176], { a: 0.75, ea: 0.85 })
      line(f(-0.03, 0.016, -0.0305), f(0.03, 0.016, -0.0305), WARM, { a: 0.8, n: nrmF(f, 0, 0, -1), w: 2 })
    })
    // 門型のクレーン
    const cr = transform(-0.57, hT(-0.57, coastZ(-0.57) + 0.03), coastZ(-0.57) + 0.03, 0.3, 1)
    const cc: RGB = [240, 160, 70]
    for (const p of [[-0.02, -0.015], [0.02, -0.015], [-0.02, 0.015], [0.02, 0.015]] as const) line(cr(p[0], 0, p[1]), cr(p[0], 0.11, p[1]), cc, { a: 0.9, w: 1.4 })
    line(cr(-0.02, 0.11, -0.015), cr(0.02, 0.11, -0.015), cc, { a: 0.9 })
    line(cr(-0.02, 0.11, 0.015), cr(0.02, 0.11, 0.015), cc, { a: 0.9 })
    line(cr(0, 0.11, -0.1), cr(0, 0.11, 0.06), cc, { a: 0.95, w: 1.6 })
    line(cr(0, 0.135, 0), cr(0, 0.11, -0.1), cc, { a: 0.7 })
    line(cr(0, 0.135, 0), cr(0, 0.11, 0.06), cc, { a: 0.7 })
    line(cr(0, 0.11, 0), cr(0, 0.135, 0), cc, { a: 0.8 })
    line(cr(0, 0.11, -0.08), cr(0, 0.05, -0.08), [220, 220, 228], { a: 0.7 })
  }
  // 岬の灯台
  {
    const f = transform(LH[0], LHY, LH[1], 0, 1)
    cyl(f, 0, 0, 0, 0.026, 0.02, 14, [220, 220, 226], { a: 0.7, ea: 0.9 })
    for (let k = 0; k < 6; k++) cyl(f, 0, 0.02 + k * 0.022, 0, 0.022 - k * 0.0015, 0.022, 14, [244, 244, 246], { a: 0.62, ea: 0.9 }, false)
    circleLines(f, 0, 0.152, 0, 0.026, 16, WHITE, { a: 0.9, w: 1.3 })
    cyl(f, 0, 0.152, 0, 0.014, 0.022, 12, GLASS, { a: 0.35, ea: 0.9, glow: 1 }, false)
    cone(f, 0, 0.174, 0, 0.018, 0.02, 12, [200, 60, 56], { a: 0.8, ea: 0.9 })
    box(f, -0.05, 0, 0.03, -0.015, 0.025, 0.06, WHITE, { a: 0.55, ea: 0.85 })
    gable(f, -0.052, 0.028, -0.013, 0.062, 0.025, 0.014, [200, 60, 56], WHITE, { a: 0.7, ea: 0.85 })
  }
  // 海沿いの道路と鉄道（鉄道は少し内陸）
  road(b, hT, SHORE.map(([x]): Point2 => [x, coastZ(x) + ROAD_OFF]), 0.02, { ea: 0.5 })
  for (let k = 0; k < RAIL.length - 1; k++) {
    const a = at(RAIL, k)
    const c = at(RAIL, k + 1)
    for (const o of [-0.008, 0.008]) line([a[0], hT(a[0], a[1] + o) + 0.006, a[1] + o], [c[0], hT(c[0], c[1] + o) + 0.006, c[1] + o], [220, 220, 228], { a: 0.75 })
    line([a[0], hT(a[0], a[1]) + 0.005, a[1] - 0.012], [a[0], hT(a[0], a[1]) + 0.005, a[1] + 0.012], [170, 150, 140], { a: 0.5 })
  }
  // 線路の小さな駅
  {
    const x = 0.05
    const z = coastZ(x) + RAIL_OFF + 0.045
    const f = transform(x, hT(x, z), z, 0, 1)
    box(f, -0.05, 0, -0.018, 0.05, 0.032, 0.02, [226, 222, 214], { a: 0.6, ea: 0.9 })
    gable(f, -0.055, -0.022, 0.055, 0.024, 0.032, 0.016, [80, 104, 136], [226, 222, 214], { a: 0.75, ea: 0.85 })
    box(f, -0.08, 0, -0.04, 0.08, 0.008, -0.024, [190, 190, 196], { a: 0.6, ea: 0.8 })
    line(f(-0.03, 0.016, -0.0185), f(0.03, 0.016, -0.0185), WARM, { a: 0.85, n: nrmF(f, 0, 0, -1), w: 2 })
  }
  // 浜辺のホテル
  const HOT: readonly [number, number][] = [[0.18, 0.15], [0.32, 0.16], [-0.12, 0.16]]
  const hotelTops: Vec3[] = []
  HOT.forEach(([x, dz], i) => {
    const z = coastZ(x) + ROAD_OFF + dz - 0.02
    const f = transform(x, hT(x, z), z, 0, 1)
    const HH = 0.11 + i * 0.03
    const nF = nrmF(f, 0, 0, -1)
    box(f, -0.05, 0, -0.025, 0.05, HH, 0.025, [236, 236, 232], { a: 0.6, ea: 0.9 })
    for (let k = 1; k * 0.028 < HH; k++) {
      const y = k * 0.028
      box(f, -0.05, y - 0.003, -0.034, 0.05, y, -0.025, WHITE, { a: 0.55, ea: 0.8 })
      for (let j = 0; j < 4; j++) line(f(-0.042 + j * 0.024, y - 0.018, -0.0255), f(-0.03 + j * 0.024, y - 0.018, -0.0255), (j + k + i) % 3 === 0 ? WARM : COOL, { a: 0.85, n: nF, w: 2 })
    }
    box(f, -0.05, HH, -0.025, 0.05, HH + 0.006, 0.025, [180, 186, 196], { a: 0.5, ea: 0.8 })
    hotelTops.push([x, hT(x, z) + HH + 0.01, z])
  })
  // 斜面の家：海の近くに多く、上へ行くほどまばら
  const WALLS: readonly RGB[] = [[236, 232, 224], [214, 222, 226], [230, 214, 196], [206, 214, 222]]
  const ROOFS: readonly RGB[] = [[64, 92, 130], [150, 70, 60], [90, 96, 110], [70, 120, 130], [170, 120, 84]]
  const spots: Point2[] = []
  const housePoints: Vec3[] = []
  {
    const r = seeded(71)
    let tries = 0
    while (spots.length < 120 && tries < 8000) {
      tries++
      const x = -0.97 + r() * 1.94
      const z = -0.6 + r() * 1.55
      if (isSea(x, z) || capeV(x, z) > -0.2) continue
      const up = upOf(x, z)
      if (up < 0.21 || up > 0.85) continue
      if (r() > 1.15 - up * 1.1) continue
      if (Math.abs(up - RAIL_OFF) < 0.04 || Math.abs(up - ROAD_OFF) < 0.04) continue
      if (HOT.some(([hx]) => Math.abs(x - hx) < 0.07 && up < 0.32)) continue
      if (Math.abs(x - 0.05) < 0.1 && up < 0.27) continue
      if (x < -0.4 && up < 0.26) continue
      if (spots.some(s => Math.abs(s[0] - x) < 0.07 && Math.abs(s[1] - z) < 0.06)) continue
      spots.push([x, z])
      const w = 0.02 + r() * 0.01
      const d = 0.016 + r() * 0.005
      const two = r() < 0.5
      const rot = (r() - 0.5) * 0.35
      const wall = at(WALLS, Math.floor(r() * 4))
      const roof = at(ROOFS, Math.floor(r() * 5))
      house(b, hT, x, z, rot, w, d, two ? 0.034 : 0.024, wall, roof, r() < 0.5)
      housePoints.push([x, hT(x, z) + 0.045, z])
    }
  }
  // 浜の道沿いの松、丘と岬の森
  const trees: Tree[] = []
  {
    const r = seeded(73)
    for (let x = -0.3; x < 0.56; x += 0.045) {
      const z = coastZ(x) + 0.065 + r() * 0.01
      trees.push({ p: [x, hT(x, z), z], kind: 0, sz: 0.5 + r() * 0.2 })
    }
    const sp = 0.046
    for (let x = -0.985; x < 0.99; x += sp) {
      for (let z = -0.985; z < 0.99; z += sp) {
        const px = clamp(x + (r() - 0.5) * sp * 0.9, -0.99, 0.99)
        const pz = clamp(z + (r() - 0.5) * sp * 0.9, -0.99, 0.99)
        if (isSea(px, pz)) continue
        const up = upOf(px, pz)
        const cv = capeV(px, pz)
        const rv = r()
        let dens = sstep(0.55, 0.85, up)
        if (cv > 0 && Math.hypot(px - LH[0], pz - LH[1]) > 0.1) dens = Math.max(dens, 0.8 * sstep(0, 0.3, cv))
        if (up > 0.25 && up < 0.6) dens = Math.max(dens, 0.12)
        if (rv > dens) continue
        if (spots.some(s => Math.abs(s[0] - px) < 0.035 && Math.abs(s[1] - pz) < 0.03)) continue
        trees.push({ p: [px, hT(px, pz), pz], kind: Math.floor(r() * 3), sz: 0.7 + r() * 0.55 })
      }
    }
  }

  // 遠景：南に広い海、沖の島、背後の山並み
  const far = emptyFar()
  far.seaH = 0.12
  {
    const r = seeded(83)
    const count = (n: number) => countOf(n, density.particles)
    farSea(far.sea, 95, 265, count(5200), r)
    farRidge(far.ridge, 148, 168, [[1, count(500)]], bd => 0.25 + 0.18 * Math.exp(-Math.pow((bd - 156) / 4, 2)) + 0.04 * Math.sin(bd * 1.3), r, 5)
    farRidge(far.ridge, 214, 230, [[1, count(380)]], bd => 0.16 + 0.12 * Math.exp(-Math.pow((bd - 221) / 3, 2)), r, 4)
    farRidge(far.ridge, 285, 435, [[0, count(1700)], [1, count(1900)]], (bd, L) => 0.5 + 0.2 * Math.sin(bd * 0.09 + L * 2) + 0.1 * Math.sin(bd * 0.27 + L) + 0.05 * Math.sin(bd * 0.8 + L * 3), r, 14)
  }

  const craneX = -0.57
  const craneZ = coastZ(craneX) + 0.03
  const landmarks: Vec3[] = [
    ...hotelTops,
    [LH[0], LHY + 0.17, LH[1]],
    [craneX, hT(craneX, craneZ) + 0.12, craneZ],
    [0.05, hT(0.05, coastZ(0.05) + 0.215) + 0.05, coastZ(0.05) + 0.215],
  ]
  const flagZ = coastZ(0.12) + 0.035
  const flagAt: Vec3 = [0.12, hT(0.12, flagZ), flagZ]
  const scene: TownScene = {
    faces,
    lines,
    trees,
    glows: [],
    heightAt,
    anchors: [...landmarks, ...housePoints.filter((_, i) => i % 6 === 0)],
    seeds: landmarks.slice(0, 5),
    flagAt,
    padAt: [-0.28, 0, coastZ(-0.28) + 0.1],
    padDir: 0,
    launchAt: flagAt,
    far,
    createLife,
  }
  sceneCache.set(density.particles, scene)
  return scene
}
