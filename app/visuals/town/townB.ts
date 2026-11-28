// 街タイプB「住宅街」：なだらかな土地に川、家の並ぶ通り、学校と校庭、公園、団地、スーパー。
// 形・値・配置は UI モック（docs/MVP_SP版_画面遷移あり/KnScene.dc.html の buildB）のもの

import { seeded, TAU, type RGB, type Vec3 } from '../math'
import {
  at, COOL, countOf, createBuilder, emptyFar, farRidge, gs, house, nrmF, polyAt, road, sstep, terrainMesh, transform, WARM, WHITE, windowBands,
  type Point2, type Tree,
} from './geometry'
import type { SceneDensity, TownLife, TownScene } from './scene'

const riverZ = (x: number): number => -0.12 + 0.15 * Math.sin(x * 2.1 + 0.4)
const RW = 0.045
const SCH: Point2 = [0.4, 0.52]
const FIELD: Point2 = [0.42, 0.2]
const PARK: Point2 = [-0.5, 0.44]
const SHOP: Point2 = [0.06, -0.62]
const APTS: readonly Point2[] = [[-0.66, -0.64], [-0.4, -0.7], [0.62, -0.66]]
const ST_X = [-0.8, -0.2, 0.2, 0.82] as const
const ST_Z = [-0.47, 0.24, 0.78] as const

function heightAt(x: number, z: number): number {
  let h = 0.05 + 0.07 * gs(x + 0.55, z - 0.65, 0.5) + 0.06 * gs(x - 0.7, z - 0.75, 0.4) + 0.04 * gs(x - 0.6, z + 0.75, 0.35) + 0.012 * Math.sin(x * 4 + 1) * Math.sin(z * 3.3)
  const fl = Math.min(1, gs(x - 0.42, z - 0.36, 0.2) * 1.4)
  h = h * (1 - fl) + 0.075 * fl
  const d = Math.abs(z - riverZ(x))
  if (d < RW) return 0.012
  return 0.012 + (h - 0.012) * sstep(RW, RW + 0.1, d)
}

const isRiver = (x: number, z: number): boolean => Math.abs(z - riverZ(x)) < RW
const onStreet = (x: number, z: number, m: number): boolean =>
  ST_X.some(s => Math.abs(x - s) < m) || ST_Z.some(s => Math.abs(z - s) < m) || Math.abs(z + 0.86) < m * 0.8

interface Car {
  pl: Point2[]
  s: number
  v: number
  col: RGB
}

const CAR_COLORS: readonly RGB[] = [[230, 230, 236], [200, 60, 60], [60, 90, 150], [240, 200, 80], [40, 44, 52]]

/** 通りを走る車（舞台を作るたびに同じ並びになるよう、乱数の種を固定する） */
function initialCars(): Car[] {
  const r = seeded(9)
  const cars: Car[] = []
  for (let k = 0; k < 9; k++) {
    const vert = k % 2 === 0
    const c = vert ? at(ST_X, k % 4) : at(ST_Z, k % 3)
    const dir = r() < 0.5 ? 1 : -1
    const pl: Point2[] = vert ? [[c + 0.01 * dir, -0.97], [c + 0.01 * dir, 0.97]] : [[-0.97, c - 0.01 * dir], [0.97, c - 0.01 * dir]]
    const s = r() * 2
    const v = (0.08 + r() * 0.06) * dir
    cars.push({ pl, s, v, col: at(CAR_COLORS, Math.floor(r() * 5)) })
  }
  return cars
}

function createLife(): TownLife {
  const cars = initialCars()
  return {
    build(b, dt, kit) {
      for (const c of cars) {
        c.s += c.v * dt * kit.motion
        const q = polyAt(c.pl, c.s)
        const f = transform(q.x, heightAt(q.x, q.z), q.z, q.a, 1)
        b.box(f, -0.014, 0.002, -0.007, 0.014, 0.01, 0.007, c.col, { a: 0.85, ea: 0.85 })
      }
    },
    highlight(kit, intro) {
      const head = kit.sprite([225, 240, 255])
      for (const c of cars) {
        const q = polyAt(c.pl, c.s)
        const fw = Math.sign(c.v)
        const p = kit.P([q.x + Math.cos(q.a) * 0.016 * fw, heightAt(q.x, q.z) + 0.006, q.z + Math.sin(q.a) * 0.016 * fw])
        kit.glow(head, p.x, p.y, 0.012 * p.s, 0.5 * intro)
      }
    },
  }
}

const sceneCache = new Map<number, TownScene>()

export function townB(density: SceneDensity = { particles: 1 }): TownScene {
  const hit = sceneCache.get(density.particles)
  if (hit) return hit
  const faces: TownScene['faces'] = []
  const lines: TownScene['lines'] = []
  const b = createBuilder(faces, lines)
  const { face, line, box, gable, cyl, circleLines } = b
  const hT = heightAt

  // 地形：川・公園・校庭の色分け
  terrainMesh(b, hT, (x, z) => {
    if (isRiver(x, z)) return { rgb: [40, 100, 160], a: 0.72, edge: [130, 200, 255] }
    if (Math.hypot(x - PARK[0], z - PARK[1]) < 0.25) return { rgb: [62, 128, 78] }
    if (Math.abs(x - FIELD[0]) < 0.27 && Math.abs(z - FIELD[1]) < 0.13) return { rgb: [150, 126, 96] }
    return { rgb: [70, 100, 90] }
  }, [0.09, 0.12], 40)

  // 川の岸
  for (let k = 0; k < 40; k++) {
    const x0 = -1 + k * 0.05
    const x1 = x0 + 0.05
    for (const s of [-1, 1]) line([x0, 0.016, riverZ(x0) + s * RW], [x1, 0.016, riverZ(x1) + s * RW], [170, 220, 255], { a: 0.6, n: [0, 1, 0] })
  }
  // 通り
  for (const x of ST_X) road(b, hT, [[x, -0.98], [x, 0.98]], 0.022)
  for (const z of ST_Z) road(b, hT, [[-0.98, z], [0.98, z]], 0.022)
  road(b, hT, [[-0.98, -0.86], [0.98, -0.86]], 0.016, { noCenter: true })
  // 通りが川を渡る橋
  for (const x of ST_X) {
    const zc = riverZ(x)
    const f = transform(x, 0.03, zc, 0, 1)
    box(f, -0.03, -0.006, -RW - 0.03, 0.03, 0.004, RW + 0.03, [170, 174, 186], { a: 0.7, ea: 0.85 })
    for (const s of [-1, 1]) {
      line(f(s * 0.03, 0.016, -RW - 0.03), f(s * 0.03, 0.016, RW + 0.03), WHITE, { a: 0.8 })
      for (let k = 0; k <= 6; k++) {
        const z = -RW - 0.03 + k * (RW * 2 + 0.06) / 6
        line(f(s * 0.03, 0.004, z), f(s * 0.03, 0.016, z), WHITE, { a: 0.6 })
      }
    }
  }

  // ---- 学校：3階建ての長い校舎、時計のある階段室、かまぼこ屋根の体育館、トラックのある校庭
  {
    const f = transform(SCH[0], hT(SCH[0], SCH[1]), SCH[1], 0, 1)
    box(f, -0.2, 0, -0.04, 0.2, 0.1, 0.035, [226, 228, 222], { a: 0.62, ea: 0.9 })
    windowBands(b, f, -0.2, -0.04, 0.2, 0.035, 0, 0.1, 0.033, COOL, 0.8, 0)
    for (let k = 1; k < 16; k++) {
      const x = -0.2 + k * 0.025
      line(f(x, 0, -0.0412), f(x, 0.1, -0.0412), [200, 220, 240], { a: 0.35, n: nrmF(f, 0, 0, -1) })
    }
    box(f, -0.03, 0, -0.055, 0.03, 0.135, -0.03, [214, 216, 210], { a: 0.62, ea: 0.9 })
    circleLines(f, 0, 0.115, -0.0565, 0.012, 14, [255, 236, 190], { a: 0.95, n: nrmF(f, 0, 0, -1), glow: 0.5 }, 'z')
    line(f(0, 0.115, -0.057), f(0, 0.124, -0.057), [255, 236, 190], { a: 0.9 })
    line(f(0, 0.115, -0.057), f(0.007, 0.115, -0.057), [255, 236, 190], { a: 0.9 })
    box(f, -0.2, 0.1, -0.04, 0.2, 0.108, 0.035, [190, 192, 196], { a: 0.5, ea: 0.8 })
    // 体育館
    const g = transform(SCH[0] + 0.36, hT(SCH[0] + 0.36, SCH[1] + 0.02), SCH[1] + 0.02, Math.PI / 2, 1)
    box(g, -0.07, 0, -0.045, 0.07, 0.05, 0.045, [200, 204, 210], { a: 0.6, ea: 0.85 })
    for (let i = 0; i < 8; i++) {
      const a0 = i / 8 * Math.PI
      const a1 = (i + 1) / 8 * Math.PI
      face([g(-0.072, 0.05 + Math.sin(a0) * 0.03, Math.cos(a0) * 0.047), g(0.072, 0.05 + Math.sin(a0) * 0.03, Math.cos(a0) * 0.047), g(0.072, 0.05 + Math.sin(a1) * 0.03, Math.cos(a1) * 0.047), g(-0.072, 0.05 + Math.sin(a1) * 0.03, Math.cos(a1) * 0.047)], [96, 130, 160], g(0, 0.03, 0), { a: 0.7, ea: 0.9 })
    }
    for (let k = 0; k < 6; k++) line(g(-0.06 + k * 0.024, 0.03, -0.0455), g(-0.06 + k * 0.024, 0.045, -0.0455), COOL, { a: 0.7, n: nrmF(g, 0, 0, -1), w: 2 })
    // トラックとゴール
    const fy = 0.077
    const oval = (r: number): Vec3[] => {
      const pts: Vec3[] = []
      for (let i = 0; i <= 48; i++) {
        const a = i / 48 * TAU
        const cx = Math.cos(a) > 0 ? 0.13 : -0.13
        pts.push([FIELD[0] + cx + Math.cos(a) * r, fy, FIELD[1] + Math.sin(a) * r])
      }
      return pts
    }
    const tr = oval(0.095)
    for (let i = 0; i < 48; i++) line(at(tr, i), at(tr, i + 1), [250, 250, 250], { a: 0.75, n: [0, 1, 0] })
    const tr2 = oval(0.075)
    for (let i = 0; i < 48; i++) line(at(tr2, i), at(tr2, i + 1), [250, 250, 250], { a: 0.45, n: [0, 1, 0] })
    for (const s of [-1, 1]) {
      const x = FIELD[0] + s * 0.19
      line([x, fy, FIELD[1] - 0.03], [x, fy + 0.025, FIELD[1] - 0.03], WHITE, { a: 0.9 })
      line([x, fy, FIELD[1] + 0.03], [x, fy + 0.025, FIELD[1] + 0.03], WHITE, { a: 0.9 })
      line([x, fy + 0.025, FIELD[1] - 0.03], [x, fy + 0.025, FIELD[1] + 0.03], WHITE, { a: 0.9 })
    }
    // 校庭の柵
    const fence: [number, number, number, number][] = [[-0.27, -0.13, 0.27, -0.13], [0.27, -0.13, 0.27, 0.13], [0.27, 0.13, -0.27, 0.13], [-0.27, 0.13, -0.27, -0.13]]
    for (const e of fence) line([FIELD[0] + e[0], fy + 0.02, FIELD[1] + e[1]], [FIELD[0] + e[2], fy + 0.02, FIELD[1] + e[3]], [180, 200, 220], { a: 0.45 })
  }

  // ---- 公園：池、あずまや、遊具、小道
  {
    const pc: Point2 = [PARK[0] + 0.06, PARK[1] + 0.04]
    const pond: Vec3[] = []
    for (let i = 0; i < 16; i++) {
      const a = i / 16 * TAU
      const r = 0.075 + 0.015 * Math.sin(a * 3)
      pond.push([pc[0] + Math.cos(a) * r, hT(pc[0], pc[1]) + 0.004, pc[1] + Math.sin(a) * r * 0.75])
    }
    face(pond, [50, 120, 180], [pc[0], -9, pc[1]], { a: 0.75, ea: 0.9, edge: [160, 220, 255], glow: 0.4 })
    const pv = transform(PARK[0] - 0.12, hT(PARK[0] - 0.12, PARK[1] - 0.06), PARK[1] - 0.06, 0.4, 1)
    for (const p of [[-0.025, -0.02], [0.025, -0.02], [0.025, 0.02], [-0.025, 0.02]] as const) line(pv(p[0], 0, p[1]), pv(p[0], 0.03, p[1]), [220, 200, 170], { a: 0.8 })
    gable(pv, -0.035, -0.03, 0.035, 0.03, 0.03, 0.022, [150, 90, 70], [180, 150, 120], { a: 0.75, ea: 0.85 })
    const pg = transform(PARK[0] - 0.08, hT(PARK[0] - 0.08, PARK[1] + 0.14), PARK[1] + 0.14, -0.3, 1)
    const swing: RGB = [255, 200, 90]
    line(pg(-0.03, 0, -0.01), pg(-0.03, 0.03, 0), swing, { a: 0.9 })
    line(pg(-0.03, 0, 0.01), pg(-0.03, 0.03, 0), swing, { a: 0.9 })
    line(pg(0.03, 0, -0.01), pg(0.03, 0.03, 0), swing, { a: 0.9 })
    line(pg(0.03, 0, 0.01), pg(0.03, 0.03, 0), swing, { a: 0.9 })
    line(pg(-0.03, 0.03, 0), pg(0.03, 0.03, 0), swing, { a: 0.9 })
    for (const x of [-0.012, 0.012]) line(pg(x, 0.03, 0), pg(x, 0.012, 0), [220, 230, 240], { a: 0.7 })
    box(pg, 0.05, 0, -0.01, 0.07, 0.03, 0.01, [90, 170, 230], { a: 0.7, ea: 0.9 })
    face([pg(0.07, 0.03, -0.008), pg(0.07, 0.03, 0.008), pg(0.12, 0.002, 0.008), pg(0.12, 0.002, -0.008)], [240, 120, 90], pg(0.09, -1, 0), { a: 0.8, ea: 0.9 })
    // 曲がった小道
    const path: Point2[] = []
    for (let i = 0; i <= 20; i++) {
      const a = i / 20 * TAU
      path.push([PARK[0] + Math.cos(a) * 0.19, PARK[1] + Math.sin(a) * 0.17])
    }
    for (let i = 0; i < 20; i += 2) {
      const a = at(path, i)
      const c = at(path, i + 1)
      line([a[0], hT(a[0], a[1]) + 0.005, a[1]], [c[0], hT(c[0], c[1]) + 0.005, c[1]], [240, 226, 190], { a: 0.55, n: [0, 1, 0] })
    }
  }

  // ---- 団地：5階建て、南面のバルコニー、屋上の水槽
  APTS.forEach(([x, z], i) => {
    const f = transform(x, hT(x, z), z, 0, 1)
    const HH = 0.18
    const nF = nrmF(f, 0, 0, -1)
    box(f, -0.09, 0, -0.03, 0.09, HH, 0.03, [214, 206, 196], { a: 0.6, ea: 0.9 })
    for (let k = 1; k <= 5; k++) {
      const y = k * HH / 5.3
      box(f, -0.09, y - 0.004, -0.045, 0.09, y, -0.03, [236, 236, 232], { a: 0.6, ea: 0.85 })
      line(f(-0.09, y + 0.012, -0.045), f(0.09, y + 0.012, -0.045), [230, 236, 244], { a: 0.7, n: nF })
      for (let j = 0; j < 6; j++) {
        const xx = -0.08 + j * 0.03
        line(f(xx, y - 0.026, -0.0305), f(xx + 0.018, y - 0.026, -0.0305), j % 3 === i % 3 ? WARM : COOL, { a: 0.8, n: nF, w: 2 })
      }
      for (let j = 1; j < 6; j++) line(f(-0.09 + j * 0.03, y - 0.004, -0.045), f(-0.09 + j * 0.03, y + 0.012, -0.045), [230, 236, 244], { a: 0.45 })
    }
    box(f, -0.09, HH, -0.03, 0.09, HH + 0.008, 0.03, [180, 180, 184], { a: 0.5, ea: 0.8 })
    cyl(f, 0.05, HH + 0.008, 0.005, 0.012, 0.02, 10, [190, 196, 206], { a: 0.6, ea: 0.9 })
    box(f, -0.07, HH + 0.008, -0.01, -0.04, HH + 0.026, 0.02, [170, 174, 182], { a: 0.6, ea: 0.85 })
  })

  // ---- スーパー（看板の帯・駐車場）と、短い商店の並び
  {
    const f = transform(SHOP[0], hT(SHOP[0], SHOP[1]), SHOP[1], 0, 1)
    const nF = nrmF(f, 0, 0, 1)
    box(f, -0.11, 0, -0.06, 0.11, 0.05, 0.05, [210, 206, 198], { a: 0.62, ea: 0.9 })
    box(f, -0.11, 0.05, -0.06, 0.11, 0.056, 0.05, [170, 170, 176], { a: 0.5, ea: 0.8 })
    face([f(-0.08, 0.034, 0.0508), f(0.08, 0.034, 0.0508), f(0.08, 0.048, 0.0508), f(-0.08, 0.048, 0.0508)], [236, 120, 60], f(0, 0.03, 0), { a: 0.85, ea: 0.9, glow: 0.6 })
    line(f(-0.09, 0.016, 0.0512), f(0.09, 0.016, 0.0512), WARM, { a: 0.9, n: nF, w: 2.2 })
    for (let k = 0; k < 8; k++) {
      const x = -0.1 + k * 0.028
      line(f(x, 0.002, 0.07), f(x, 0.002, 0.11), [240, 240, 240], { a: 0.5, n: [0, 1, 0] })
    }
    const parked: readonly RGB[] = [[200, 60, 60], [230, 230, 236], [60, 90, 150], [40, 44, 52]]
    for (let k = 0; k < 4; k++) {
      const cf = transform(SHOP[0] - 0.086 + k * 0.056, hT(SHOP[0], SHOP[1] + 0.09), SHOP[1] + 0.09, Math.PI / 2, 1)
      box(cf, -0.014, 0, -0.008, 0.014, 0.01, 0.008, at(parked, k), { a: 0.8, ea: 0.85 })
    }
    const walls: readonly RGB[] = [[214, 200, 180], [200, 206, 214], [220, 214, 200], [196, 190, 184]]
    const awnings: readonly RGB[] = [[200, 70, 60], [60, 120, 90], [220, 160, 60], [70, 100, 170]]
    for (let k = 0; k < 4; k++) {
      const x = SHOP[0] + 0.19 + k * 0.05
      const z = SHOP[1] + 0.12
      const sf = transform(x, hT(x, z), z, 0, 1)
      box(sf, -0.02, 0, -0.02, 0.02, 0.045, 0.02, at(walls, k), { a: 0.6, ea: 0.85 })
      face([sf(-0.021, 0.02, 0.021), sf(0.021, 0.02, 0.021), sf(0.021, 0.014, 0.033), sf(-0.021, 0.014, 0.033)], at(awnings, k), sf(0, 0, 0), { a: 0.8, ea: 0.85 })
      line(sf(-0.014, 0.008, 0.0205), sf(0.014, 0.008, 0.0205), WARM, { a: 0.9, n: nrmF(sf, 0, 0, 1), w: 2 })
    }
  }

  // ---- 区画を埋める家
  const busy = (x: number, z: number): boolean => isRiver(x, z) || Math.abs(z - riverZ(x)) < RW + 0.05 || onStreet(x, z, 0.055)
    || (Math.abs(x - SCH[0] - 0.1) < 0.36 && Math.abs(z - SCH[1]) < 0.09) || (Math.abs(x - FIELD[0]) < 0.3 && Math.abs(z - FIELD[1]) < 0.16)
    || Math.hypot(x - PARK[0], z - PARK[1]) < 0.26 || (Math.abs(x - SHOP[0] - 0.1) < 0.24 && Math.abs(z - SHOP[1]) < 0.16)
    || APTS.some(([ax, az]) => Math.abs(x - ax) < 0.13 && Math.abs(z - az) < 0.08)
  const WALLS: readonly RGB[] = [[232, 226, 214], [214, 210, 204], [226, 214, 196], [200, 206, 214], [236, 232, 226]]
  const ROOFS: readonly RGB[] = [[150, 70, 60], [84, 92, 110], [122, 88, 70], [62, 84, 110], [100, 104, 96], [170, 120, 84]]
  const CARS_PARKED: readonly RGB[] = [[200, 200, 206], [180, 60, 60], [60, 70, 90], [230, 230, 232]]
  const spots: Point2[] = []
  const housePoints: Vec3[] = []
  {
    const r = seeded(31)
    let tries = 0
    while (spots.length < 150 && tries < 6000) {
      tries++
      const x = -0.96 + r() * 1.92
      const z = -0.96 + r() * 1.92
      if (busy(x, z)) continue
      if (spots.some(s => Math.abs(s[0] - x) < 0.075 && Math.abs(s[1] - z) < 0.065)) continue
      spots.push([x, z])
      const rot = (r() < 0.5 ? 0 : Math.PI / 2) + (r() - 0.5) * 0.08
      const w = 0.022 + r() * 0.01
      const d = 0.017 + r() * 0.006
      const two = r() < 0.6
      const wall = at(WALLS, Math.floor(r() * WALLS.length))
      const roof = at(ROOFS, Math.floor(r() * ROOFS.length))
      house(b, hT, x, z, rot, w, d, two ? 0.036 : 0.024, wall, roof, r() < 0.45)
      housePoints.push([x, hT(x, z) + (two ? 0.05 : 0.038), z])
      if (r() < 0.35) {
        const cf = transform(x + 0.03, hT(x + 0.03, z + 0.02), z + 0.02, rot, 1)
        box(cf, -0.012, 0, -0.007, 0.012, 0.009, 0.007, at(CARS_PARKED, Math.floor(r() * 4)), { a: 0.8, ea: 0.8 })
      }
    }
  }

  // ---- 木：街路樹、庭、公園、林の丘
  const trees: Tree[] = []
  {
    const r = seeded(37)
    for (const x of ST_X) {
      for (let z = -0.95; z < 0.96; z += 0.075) {
        const zz = z + r() * 0.02
        if (Math.abs(zz - riverZ(x)) < RW + 0.05) continue
        for (const s of [-1, 1]) {
          const xx = x + s * 0.036
          trees.push({ p: [xx, hT(xx, zz), zz], kind: 1, sz: 0.42 + r() * 0.12 })
        }
      }
    }
    for (const z of ST_Z) {
      for (let x = -0.95; x < 0.96; x += 0.09) {
        const xx = x + r() * 0.02
        if (ST_X.some(s => Math.abs(xx - s) < 0.05)) continue
        trees.push({ p: [xx, hT(xx, z + 0.036), z + 0.036], kind: 1, sz: 0.42 + r() * 0.1 })
      }
    }
    for (let k = 0; k < 90; k++) {
      const a = r() * TAU
      const rr = Math.sqrt(r()) * 0.24
      const x = PARK[0] + Math.cos(a) * rr
      const z = PARK[1] + Math.sin(a) * rr * 0.92
      if (Math.hypot(x - PARK[0] - 0.06, z - PARK[1] - 0.04) < 0.1) continue
      if (Math.hypot(x - PARK[0] + 0.08, z - PARK[1] - 0.14) < 0.07) continue
      trees.push({ p: [x, hT(x, z), z], kind: r() < 0.7 ? 1 : 0, sz: 0.55 + r() * 0.35 })
    }
    for (let k = 0; k < 1400; k++) {
      const x = -0.98 + r() * 1.96
      const z = -0.98 + r() * 1.96
      const h = hT(x, z)
      if (busy(x, z) || spots.some(s => Math.abs(s[0] - x) < 0.035 && Math.abs(s[1] - z) < 0.03)) continue
      const wild = h > 0.105 ? 0.85 : 0.07
      if (r() > wild) continue
      trees.push({ p: [x, h, z], kind: Math.floor(r() * 3), sz: 0.5 + r() * 0.4 })
    }
    for (const s of spots) {
      if (r() < 0.3) trees.push({ p: [s[0] + 0.035, hT(s[0] + 0.035, s[1] - 0.03), s[1] - 0.03], kind: 1, sz: 0.38 })
    }
  }

  // 遠景：ぐるりと低い山並みと雲
  const far = emptyFar()
  far.ridgeH = 0.5
  far.clouds.push({ b: 20, y: 0.32, w: 0.9, a: 0.55 }, { b: 140, y: 0.38, w: 0.8, a: 0.5 }, { b: 250, y: 0.3, w: 1.0, a: 0.55 })
  {
    const r = seeded(43)
    const n = countOf(3200, density.particles)
    farRidge(far.ridge, 0, 359, [[0, n], [1, n]], (bd, L) => 0.32 + 0.14 * Math.sin(bd * 0.06 + L * 2) + 0.08 * Math.sin(bd * 0.19 + L) + 0.04 * Math.sin(bd * 0.6 + L * 3), r, 1e-6)
  }

  const landmarks: Vec3[] = [
    [SCH[0], hT(SCH[0], SCH[1]) + 0.135, SCH[1] - 0.04],
    [PARK[0] - 0.12, hT(PARK[0], PARK[1]) + 0.05, PARK[1] - 0.06],
    [SHOP[0], hT(SHOP[0], SHOP[1]) + 0.06, SHOP[1]],
    ...APTS.map(([x, z]): Vec3 => [x, hT(x, z) + 0.2, z]),
  ]
  const scene: TownScene = {
    faces,
    lines,
    trees,
    glows: [],
    heightAt,
    anchors: [...landmarks, ...housePoints.filter((_, i) => i % 6 === 0)],
    seeds: landmarks.slice(0, 4),
    flagAt: [FIELD[0], 0.077, FIELD[1]],
    padAt: [FIELD[0] - 0.12, 0.08, FIELD[1]],
    padDir: 0,
    launchAt: [FIELD[0] + 0.05, 0.077, FIELD[1]],
    far,
    createLife,
  }
  sceneCache.set(density.particles, scene)
  return scene
}
