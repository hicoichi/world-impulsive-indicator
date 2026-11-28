// 街ページのレア演出（作成時にレア演出 ON にしたページだけ。MVP USM US-04）。
// 形・動き・値は UI モック（docs/MVP_SP版_画面遷移あり/KnScene.dc.html の rareStart・rareDyn・rareDraw）のもの。
//
// - 骨を埋めたい：金色の花火が次々に上がり、街全体を金色のドームが包む
// - 一揆したい：街の中から巨大な旗が立ち上がる（火の粉が舞う）
// - 荷物をまとめたい：飛行機が街から離陸する（ときどきロケットが打ち上がる）
//
// 地球（街）の形は変えない。舞台の上に一時的なものを足すだけ（CLAUDE.md「ビジュアルと演出の原則」）

import type { TownImpulseKey } from '#shared/domain/page'
import { clamp, easeOut, pick, rnd, TAU, type RGB, type Vec3 } from '../math'
import { avg, BASE_Y, cross3, nrm, sub3, transform, type Builder, type FaceOptions, type Transform } from './geometry'
import type { DrawKit, TownScene } from './scene'

/** 荷物をまとめたいのレアで、飛行機の代わりにロケットが上がる確率 */
export const ROCKET_RATE = 0.3

/** 同時に走るレア演出の上限。連打しても重くならないよう、古いものから間引く */
const MAX_RARE = 4

interface Burst {
  t0: number
  at: Vec3
  col: RGB
  parts: Vec3[] | null
}

interface Trail {
  p: Vec3
  age: number
}

interface Smoke {
  p: Vec3
  v: Vec3
  age: number
  life: number
}

type RareEffect
  = | { kind: 'gold', t: number, dur: number, bursts: Burst[] }
    | { kind: 'flag', t: number, dur: number, at: Vec3 }
    | { kind: 'plane', t: number, dur: number, at: Vec3, dir: Vec3, trail: Trail[], pos: Vec3 | null }
    | { kind: 'rocket', t: number, dur: number, at: Vec3, smoke: Smoke[], pos: Vec3 | null }

export interface RareEffects {
  /** レア演出を始める */
  start(): void
  /** 毎フレーム作り直す面（旗・飛行機・ロケットの形） */
  build(b: Builder, T: number): void
  /** 面を描いた後の光（花火・ドーム・飛行機雲・煙・噴射） */
  draw(kit: DrawKit, dt: number): void
}

export interface RareOptions {
  scene: TownScene
  impulse: TownImpulseKey
  /** 旗が立つときの火の粉を足す */
  addEmbers(from: Vec3, n: number): void
  /** 花火が開いた瞬間に画面を明るくする */
  onFlare(): void
}

/** 局所の向き（fw＝機首、up）を持つ変換 */
function frameTransform(o: Vec3, fw: Vec3, up: Vec3): Transform {
  const rt = nrm(cross3(up, fw))
  const u2 = cross3(fw, rt)
  return (x, y, z) => [o[0] + fw[0] * x + u2[0] * y + rt[0] * z, o[1] + fw[1] * x + u2[1] * y + rt[1] * z, o[2] + fw[2] * x + u2[2] * y + rt[2] * z]
}

const rgba = (c: RGB, a: number): string => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a.toFixed(3)})`

export function createRareEffects(options: RareOptions): RareEffects {
  const { scene, impulse } = options
  const effects: RareEffect[] = []

  function push(e: RareEffect): void {
    effects.push(e)
    if (effects.length > MAX_RARE) effects.splice(0, effects.length - MAX_RARE)
  }

  function start(): void {
    if (impulse === 'settle') {
      const bursts: Burst[] = []
      const colors: RGB[] = [[255, 214, 120], [255, 240, 190], [255, 170, 80]]
      for (let k = 0; k < 7; k++) bursts.push({ t0: k * 0.45 + rnd(0, 0.2), at: [rnd(-0.8, 0.8), rnd(0.95, 1.45), rnd(-0.8, 0.8)], col: pick(colors), parts: null })
      push({ kind: 'gold', t: 0, dur: 6.5, bursts })
    }
    else if (impulse === 'ikki') {
      const fa = scene.flagAt
      push({ kind: 'flag', t: 0, dur: 6.5, at: [fa[0], fa[1], fa[2]] })
      options.addEmbers(fa, 160)
    }
    else if (Math.random() < ROCKET_RATE) {
      push({ kind: 'rocket', t: 0, dur: 6, at: [...scene.launchAt], smoke: [], pos: null })
    }
    else {
      const d: Vec3 = [Math.cos(scene.padDir), 0, Math.sin(scene.padDir)]
      const st: Vec3 = [scene.padAt[0], scene.heightAt(scene.padAt[0], scene.padAt[2]) + 0.006, scene.padAt[2]]
      push({ kind: 'plane', t: 0, dur: 6.5, at: st, dir: d, trail: [], pos: null })
    }
  }

  function cylAlong(b: Builder, X: Transform, x0: number, y: number, z: number, r: number, len: number, o: FaceOptions): void {
    const seg = 8
    const cen = X(x0 + len / 2, y, z)
    for (let i = 0; i < seg; i++) {
      const a0 = i / seg * TAU
      const a1 = (i + 1) / seg * TAU
      b.face([X(x0, y + Math.cos(a0) * r, z + Math.sin(a0) * r), X(x0 + len, y + Math.cos(a0) * r, z + Math.sin(a0) * r), X(x0 + len, y + Math.cos(a1) * r, z + Math.sin(a1) * r), X(x0, y + Math.cos(a1) * r, z + Math.sin(a1) * r)], [200, 206, 216], cen, o)
    }
  }

  function buildFlag(b: Builder, e: Extract<RareEffect, { kind: 'flag' }>, fade: number): void {
    const rise = easeOut(clamp(e.t / 1.1, 0, 1))
    const unf = easeOut(clamp((e.t - 0.7) / 0.9, 0, 1))
    const PH = 1.25 * rise
    const f = transform(e.at[0], e.at[1], e.at[2], 0, 1)
    const o: FaceOptions = { a: 0.85 * fade, ea: 0.95 * fade, glow: 0.4 }
    b.cyl(f, 0, 0, 0, 0.012, PH, 8, [210, 200, 190], o)
    if (rise > 0.98) {
      const top = f(0, PH + 0.02, 0)
      b.cyl(transform(top[0], top[1] - 0.02, top[2], 0, 1), 0, 0, 0, 0.022, 0.02, 8, [255, 210, 120], o)
    }
    if (unf <= 0.01) return
    const FW = 0.78 * unf
    const FH = 0.46
    const NU = 12
    const NV = 5
    const top = PH - 0.02
    const pt = (u: number, v: number): Vec3 => [u * FW, top - v * FH * (0.4 + 0.6 * unf) + 0.02 * u * Math.sin(u * 4 - e.t * 5), 0.07 * u * Math.sin(u * 5.5 - e.t * 6) + 0.02 * v * Math.sin(e.t * 3)]
    for (let i = 0; i < NU; i++) {
      for (let j = 0; j < NV; j++) {
        const u0 = i / NU
        const u1 = (i + 1) / NU
        const v0 = j / NV
        const v1 = (j + 1) / NV
        const q = [pt(u0, v0), pt(u1, v0), pt(u1, v1), pt(u0, v1)].map(p => f(p[0], p[1], p[2]))
        const [q0, q1, q2] = q
        if (!q0 || !q1 || !q2) continue
        const shade = 0.75 + 0.25 * Math.sin(u0 * 5.5 - e.t * 6 + 1)
        // 白い2本の帯が入った赤い旗
        const col: RGB = (j === 1 || j === 3) ? [255 * shade, 150 * shade, 110 * shade] : [232 * shade, 58 * shade, 36 * shade]
        const oo: FaceOptions = { a: 0.86 * fade, ea: 0.12, edge: [255, 170, 130], glow: 0.2 }
        const c = avg(q)
        const n = nrm(cross3(sub3(q1, q0), sub3(q2, q0)))
        // 布は両面を描く
        b.face(q, col, [c[0] - n[0], c[1] - n[1], c[2] - n[2]], oo)
        b.face([...q].reverse(), col, [c[0] + n[0], c[1] + n[1], c[2] + n[2]], oo)
      }
    }
  }

  function buildPlane(b: Builder, e: Extract<RareEffect, { kind: 'plane' }>, fade: number): void {
    const t = e.t
    const roll = Math.min(t, 1.2)
    const s = 0.12 * roll * roll + (t > 1.2 ? 0.29 * (t - 1.2) + 0.09 * (t - 1.2) * (t - 1.2) : 0)
    const climb = t > 1.0 ? 0.06 * Math.pow(t - 1.0, 2.1) : 0
    const pos: Vec3 = [e.at[0] + e.dir[0] * s, e.at[1] + climb + 0.01, e.at[2] + e.dir[2] * s]
    const vs = 0.24 * Math.min(t, 1.2) + (t > 1.2 ? 0.29 + 0.18 * (t - 1.2) : 0)
    const vy = t > 1 ? 0.126 * Math.pow(t - 1, 1.1) : 0
    const fw = nrm([e.dir[0] * vs, vy, e.dir[2] * vs + 1e-6])
    e.pos = pos
    const X = frameTransform(pos, fw, [0, 1, 0])
    const o: FaceOptions = { a: 0.9 * fade, ea: 0.95 * fade, glow: 0.3 }
    const W: RGB = [240, 244, 250]
    const B: RGB = [70, 130, 220]
    b.box(X, -0.09, -0.012, -0.012, 0.07, 0.012, 0.012, W, o)
    b.face([X(0.07, -0.012, -0.012), X(0.07, 0.012, -0.012), X(0.07, 0.012, 0.012), X(0.07, -0.012, 0.012)], W, X(0, 0, 0), o)
    b.box(X, 0.07, -0.008, -0.008, 0.095, 0.006, 0.008, W, o)
    // 主翼（上下の両面）
    for (const side of [-1, 1]) {
      const wing = [X(0.02, 0, 0.012 * side), X(-0.03, 0, 0.012 * side), X(-0.05, 0, 0.11 * side), X(-0.025, 0, 0.11 * side)]
      b.face(wing, W, X(0, 1, 0), o)
      b.face(wing, W, X(0, -1, 0), o)
    }
    // 垂直尾翼（両面）と水平尾翼
    const fin = [X(-0.06, 0.012, 0), X(-0.09, 0.012, 0), X(-0.1, 0.05, 0), X(-0.08, 0.05, 0)]
    b.face(fin, B, X(0, 0, 1), o)
    b.face(fin, B, X(0, 0, -1), o)
    b.face([X(-0.07, 0.004, -0.004), X(-0.09, 0.004, -0.004), X(-0.1, 0.004, -0.04), X(-0.088, 0.004, -0.04)], W, X(0, 1, 0), o)
    b.face([X(-0.07, 0.004, 0.004), X(-0.09, 0.004, 0.004), X(-0.1, 0.004, 0.04), X(-0.088, 0.004, 0.04)], W, X(0, 1, 0), o)
    for (const zz of [-0.05, 0.05]) cylAlong(b, X, -0.01, -0.016, zz, 0.008, 0.03, o)
    b.line(X(-0.085, -0.002, -0.0125), X(0.06, -0.002, -0.0125), B, { a: 0.9 * fade, w: 1.6 })
    b.line(X(-0.085, -0.002, 0.0125), X(0.06, -0.002, 0.0125), B, { a: 0.9 * fade, w: 1.6 })
    if (t > 0.9) e.trail.push({ p: X(-0.05, -0.002, -0.07), age: 0 }, { p: X(-0.05, -0.002, 0.07), age: 0 })
  }

  function buildRocket(b: Builder, e: Extract<RareEffect, { kind: 'rocket' }>, fade: number, T: number): void {
    const t = e.t
    const lift = t > 0.8 ? 0.09 * Math.pow(t - 0.8, 2.4) : 0
    const pos: Vec3 = [e.at[0], e.at[1] + lift, e.at[2]]
    e.pos = pos
    const f = transform(pos[0], pos[1], pos[2], T * 0.2, 1)
    const o: FaceOptions = { a: 0.88 * fade, ea: 0.95 * fade, glow: 0.4 }
    const blue: RGB = [70, 130, 220]
    b.cyl(f, 0, 0.04, 0, 0.03, 0.3, 12, [240, 242, 248], o, false)
    for (let k = 0; k < 3; k++) b.circleLines(f, 0, 0.1 + k * 0.08, 0, 0.0305, 12, blue, { a: 0.9 * fade, w: 1.4 })
    b.cone(f, 0, 0.34, 0, 0.03, 0.1, 12, [230, 70, 60], o)
    for (let k = 0; k < 4; k++) {
      const a = k / 4 * TAU + 0.4
      const c = Math.cos(a)
      const s = Math.sin(a)
      const fin = [f(c * 0.03, 0.04, s * 0.03), f(c * 0.03, 0.12, s * 0.03), f(c * 0.075, 0.03, s * 0.075), f(c * 0.075, 0.0, s * 0.075)]
      b.face(fin, blue, f(-s, 0.05, c), o)
      b.face(fin, blue, f(s, 0.05, -c), o)
    }
    // 発射台の骨組み（上がり始めるまで）
    if (t < 1.2) {
      const tw = transform(e.at[0], e.at[1], e.at[2], 0, 1)
      for (const p of [[-0.08, -0.08], [0.08, -0.08], [-0.08, 0.08], [0.08, 0.08]] as const) b.line(tw(p[0], 0, p[1]), tw(p[0] * 0.6, 0.42, p[1] * 0.6), [200, 200, 210], { a: 0.8 * (1.2 - t) })
    }
    if (t > 0.3) {
      for (let i = 0; i < 4; i++) e.smoke.push({ p: [pos[0] + rnd(-0.03, 0.03), pos[1] + 0.02, pos[2] + rnd(-0.03, 0.03)], v: [rnd(-0.25, 0.25), rnd(-0.05, 0.05), rnd(-0.25, 0.25)], age: 0, life: rnd(1.2, 2.4) })
    }
  }

  function build(b: Builder, T: number): void {
    for (const e of effects) {
      const fade = Math.min(1, (e.dur - e.t) / 0.8)
      if (e.kind === 'flag') buildFlag(b, e, fade)
      else if (e.kind === 'plane') buildPlane(b, e, fade)
      else if (e.kind === 'rocket') buildRocket(b, e, fade, T)
    }
  }

  function drawGold(kit: DrawKit, e: Extract<RareEffect, { kind: 'gold' }>): void {
    const { ctx, P, cam } = kit
    // 街を包む金色のドーム
    const dk = Math.sin(clamp(e.t / e.dur, 0, 1) * Math.PI)
    ctx.globalCompositeOperation = 'lighter'
    ctx.strokeStyle = 'rgba(255,214,120,1)'
    ctx.lineWidth = 1.2
    for (let ring = 1; ring <= 5; ring++) {
      const bb = ring / 6 * Math.PI / 2
      const rr = 1.55 * Math.cos(bb)
      const yy = BASE_Y + 1.55 * Math.sin(bb) * 0.8
      ctx.globalAlpha = 0.35 * dk
      ctx.beginPath()
      for (let j = 0; j <= 48; j++) {
        const a = j / 48 * TAU
        const q = P([Math.cos(a) * rr, yy, Math.sin(a) * rr])
        if (j) ctx.lineTo(q.x, q.y)
        else ctx.moveTo(q.x, q.y)
      }
      ctx.stroke()
    }
    for (let m = 0; m < 12; m++) {
      const a = m / 12 * TAU + kit.T * 0.1
      ctx.globalAlpha = 0.28 * dk
      ctx.beginPath()
      for (let j = 0; j <= 16; j++) {
        const bb = j / 16 * Math.PI / 2
        const q = P([Math.cos(a) * 1.55 * Math.cos(bb), BASE_Y + 1.55 * Math.sin(bb) * 0.8, Math.sin(a) * 1.55 * Math.cos(bb)])
        if (j) ctx.lineTo(q.x, q.y)
        else ctx.moveTo(q.x, q.y)
      }
      ctx.stroke()
    }
    const cc = P([0, 0.2, 0])
    kit.glow(kit.sprite([255, 200, 100], true), cc.x, cc.y, cam.k * 1.9, 0.5 * dk)
    // 金色の花火：地上から光が上がり、開いて垂れる
    const head = kit.sprite([255, 236, 170])
    const white = kit.sprite([225, 240, 255])
    for (const b of e.bursts) {
      const lt = e.t - b.t0
      if (lt < 0) continue
      const g: Vec3 = [b.at[0], scene.heightAt(b.at[0], b.at[2]), b.at[2]]
      if (lt < 0.6) {
        const u = easeOut(lt / 0.6)
        const p = P([g[0], g[1] + (b.at[1] - g[1]) * u, g[2]])
        kit.glow(head, p.x, p.y, 4, 0.9)
        continue
      }
      if (!b.parts) {
        b.parts = []
        for (let k = 0; k < 110; k++) {
          const th = Math.acos(rnd(-1, 1))
          const ph = rnd(0, TAU)
          const sp = rnd(0.35, 0.55)
          b.parts.push([Math.sin(th) * Math.cos(ph) * sp, Math.cos(th) * sp, Math.sin(th) * Math.sin(ph) * sp])
        }
        options.onFlare()
      }
      const bt = lt - 0.6
      const life = 2.2
      if (bt > life) continue
      const kk = bt / life
      const spr = kit.sprite(b.col)
      const drag = (1 - Math.exp(-bt * 2.2)) / 2.2
      for (const v of b.parts) {
        const p = P([b.at[0] + v[0] * drag, b.at[1] + v[1] * drag - 0.18 * bt * bt, b.at[2] + v[2] * drag])
        const p0 = P([b.at[0] + v[0] * drag * 0.8, b.at[1] + v[1] * drag * 0.8 - 0.18 * bt * bt * 0.8, b.at[2] + v[2] * drag * 0.8])
        ctx.globalAlpha = (1 - kk) * 0.7
        ctx.strokeStyle = rgba(b.col, 1)
        ctx.lineWidth = 1.3
        ctx.beginPath()
        ctx.moveTo(p0.x, p0.y)
        ctx.lineTo(p.x, p.y)
        ctx.stroke()
        kit.glow(spr, p.x, p.y, 3.4, (1 - kk) * (0.7 + 0.3 * Math.sin(kit.T * 30 + v[0] * 50)))
      }
      if (bt < 0.3) {
        const p = P(b.at)
        kit.glow(white, p.x, p.y, 0.4 * p.s, (0.3 - bt) * 2)
      }
    }
  }

  function draw(kit: DrawKit, dt: number): void {
    const { ctx, P, cam } = kit
    for (let i = effects.length - 1; i >= 0; i--) {
      const e = effects[i]
      if (!e) continue
      e.t += dt
      if (e.t > e.dur) {
        effects.splice(i, 1)
        continue
      }
      const fade = Math.min(1, (e.dur - e.t) / 0.8)
      if (e.kind === 'gold') drawGold(kit, e)
      else if (e.kind === 'flag') {
        const fa = P(e.at)
        if (e.t < 1.3) kit.glow(kit.sprite([255, 120, 60], true), fa.x, fa.y, cam.k * 0.9, (1.3 - e.t) * 0.6)
        const tp = P([e.at[0], e.at[1] + 1.25, e.at[2]])
        kit.glow(kit.sprite([255, 236, 170]), tp.x, tp.y, 0.08 * tp.s, 0.6 * fade)
      }
      else if (e.kind === 'plane') {
        ctx.globalCompositeOperation = 'lighter'
        const sw = kit.sprite([225, 240, 255])
        for (let k = e.trail.length - 1; k >= 0; k--) {
          const q = e.trail[k]
          if (!q) continue
          q.age += dt
          if (q.age > 2.4) {
            e.trail.splice(k, 1)
            continue
          }
          const p = P(q.p)
          kit.glow(sw, p.x, p.y, 3 + q.age * 3, (1 - q.age / 2.4) * 0.45 * fade)
        }
        // 翼端の航行灯の点滅
        if (e.pos && Math.sin(kit.T * 8) > 0) {
          const p = P(e.pos)
          kit.glow(kit.sprite([255, 80, 70]), p.x, p.y, 0.03 * p.s, 0.9)
        }
      }
      else {
        ctx.globalCompositeOperation = 'lighter'
        const smoke = kit.sprite([210, 220, 240], true)
        for (let k = e.smoke.length - 1; k >= 0; k--) {
          const q = e.smoke[k]
          if (!q) continue
          q.age += dt
          if (q.age > q.life) {
            e.smoke.splice(k, 1)
            continue
          }
          q.p = [q.p[0] + q.v[0] * dt, q.p[1] + q.v[1] * dt, q.p[2] + q.v[2] * dt]
          const p = P(q.p)
          const kk = q.age / q.life
          kit.glow(smoke, p.x, p.y, (0.04 + kk * 0.12) * p.s, (1 - kk) * 0.35 * fade)
        }
        if (e.pos && e.t > 0.3) {
          // 噴射の炎
          const p = P([e.pos[0], e.pos[1] + 0.02, e.pos[2]])
          const bt = P([e.pos[0], e.pos[1] - 0.12, e.pos[2]])
          kit.glow(kit.sprite([255, 190, 90]), p.x, p.y, 0.1 * p.s, 0.95 * fade)
          const gr = ctx.createLinearGradient(p.x, p.y, bt.x, bt.y)
          gr.addColorStop(0, 'rgba(255,230,170,0.9)')
          gr.addColorStop(1, 'rgba(255,120,40,0)')
          ctx.globalAlpha = fade
          ctx.fillStyle = gr
          const w = 0.025 * p.s
          ctx.beginPath()
          ctx.moveTo(p.x - w, p.y)
          ctx.lineTo(p.x + w, p.y)
          ctx.lineTo(bt.x, bt.y)
          ctx.closePath()
          ctx.fill()
        }
      }
    }
    ctx.globalCompositeOperation = 'source-over'
    ctx.globalAlpha = 1
  }

  return { start, build, draw }
}
