// 街の舞台（街タイプ A〜D）の描画エンジン：ゆっくり周回するカメラ、ホログラムの舞台、感情の光、投票の演出、レア演出。
// アルゴリズムと値は UI モック（docs/MVP_SP版_画面遷移あり/KnScene.dc.html）のもの。モックとの違い：
//
// - 持続的な演出の強さ（感情の光の量・染まり具合）は、集計の寄与度から決めた「にぎわい」で決める
//   （モックは画面内で押した回数で強めていた。CLAUDE.md「持続的な状態は集計数だけから決める」）
// - レア演出を起こすかは抽選（app/domain/effectLottery.ts）で決め、ここは渡された結果を演じるだけ
// - 舞台は全画面で使い回し、描画ループは全画面で1つ（ticker.ts）。表示中の画面だけを描く
// - 動きを減らす設定では、カメラの周回・揺れ・星の流れ・常時の光の粒・車などの動きを止める（投票の演出は残す）
// - 作成画面のプレビュー（大・サムネイル）は衝動の色を持たない。サムネイルは1回描いたら止める

import type { TownImpulseKey, TownType } from '#shared/domain/page'
import type { EffectChoice } from '../../domain/effectLottery'
import type { ImpulseVisual } from '../../domain/visualState'
import { glow as drawGlow, sprite } from '../draw'
import { clamp, D2R, easeOut, pick, rnd, TAU, type RGB, type Vec3 } from '../math'
import type { SceneEngine, SceneEngineOptions } from '../sceneEngine'
import { subscribeFrame } from '../ticker'
import { BASE_Y, cloudParticles, createBuilder, dot3, sub3, cross3, nrm, townStars, treeSprites, type CloudParticle, type Face, type FarScenery, type Line } from './geometry'
import { createRareEffects } from './rare'
import type { DrawKit, Projected, SceneDensity, TownScene } from './scene'
import { townA } from './townA'
import { townB } from './townB'
import { townC } from './townC'
import { townD } from './townD'

/** 作成画面のプレビュー。big は大きなプレビュー（動く）、thumb はカードのサムネイル（止まった絵） */
export type TownPreview = 'big' | 'thumb'

export interface TownEngineOptions extends SceneEngineOptions {
  town: TownType
  /** 衝動。プレビューでは null（衝動の色を持たない） */
  impulse: TownImpulseKey | null
  preview?: TownPreview
}

/** 衝動ごとの感情の光の色 */
interface Emotion {
  acc: RGB
  acc2: RGB
  /** 背景の星雲 */
  neb: RGB
  /** 台座の下からの光 */
  under: RGB
}

const EMOTIONS: Record<TownImpulseKey, Emotion> = {
  ikki: { acc: [255, 98, 56], acc2: [255, 196, 90], neb: [120, 26, 12], under: [255, 80, 30] },
  settle: { acc: [255, 196, 92], acc2: [255, 236, 170], neb: [96, 64, 16], under: [255, 180, 70] },
  pack: { acc: [140, 206, 255], acc2: [225, 245, 255], neb: [16, 50, 120], under: [110, 190, 255] },
}

/** プレビューの光（衝動によらない淡い青） */
const PREVIEW_EMOTION: Emotion = { acc: [160, 205, 255], acc2: [225, 240, 255], neb: [18, 36, 86], under: [120, 160, 255] }

const TOWNS: Record<TownType, (density: SceneDensity) => TownScene> = { a: townA, b: townB, c: townC, d: townD }

/** 舞台を作る。同じ街・同じ密度なら作り直さない */
export function townScene(town: TownType, density: SceneDensity = { particles: 1 }): TownScene {
  return TOWNS[town](density)
}

/** サムネイルのカメラの向き（モックの値） */
const THUMB_YAW = 0.95

/** プレビューでのにぎわい（票がない前提の基本の光） */
const PREVIEW_ACTIVITY = 0

/** にぎわいが目標へ近づく速さ（1秒あたり。オリジナル版と同じ） */
const VISUAL_EASE_PER_SEC = 1.2

/** 同時に描く投票の演出の上限。連打しても重くならないよう、古いものから間引く */
const MAX_EFFECTS = 24

/** 光の粒（火の粉・光の筋）と根の上限 */
const MAX_EMBERS = 700
const MAX_STREAMS = 500
const MAX_ROOTS = 900

/** 遠景（海・山並み・街並み）を置く距離 */
const SCENERY_RADIUS = 2.2

interface Ember {
  p: Vec3
  v: Vec3
  age: number
  life: number
  big?: boolean
}

interface Root {
  a: Vec3
  b: Vec3
  t0: number
  w: number
}

interface Stream {
  p: Vec3
  sp: number
  age: number
  life: number
  len: number
  big?: boolean
}

type PressEffect = { kind: 'bloom', t: number, dur: number, at: Vec3, ground: Vec3 } | { kind: 'beam', t: number, dur: number, at: Vec3 }

type Visible
  = | { kind: 'face', z: number, pts: Projected[], f: Face, idx: number }
    | { kind: 'line', z: number, l: Line, idx: number, a: Projected, b: Projected }
    | { kind: 'tree', z: number, tree: number, q: Projected }
    | { kind: 'glow', z: number, g: number, q: Projected }

function lowPower(): boolean {
  const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4
  return cores <= 4
}

const mixc = (a: RGB, b: RGB, k: number): RGB => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]
const rgba = (c: RGB, a: number): string => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a.toFixed(3)})`

export function createTownEngine(options: TownEngineOptions): SceneEngine {
  const { canvas, root, stage: stageEl, impulse, preview } = options
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Canvas 2D を使えない')
  const ctx: CanvasRenderingContext2D = context
  const thumb = preview === 'thumb'
  let reducedMotion = options.reducedMotion
  const intro0 = options.intro && !reducedMotion && !thumb
  // 低性能の端末では、遠景の粒子を半分にし、解像度を下げる（USM §5「パフォーマンス」）
  const weak = lowPower()
  const scene = townScene(options.town, { particles: weak ? 0.5 : 1 })
  const life = scene.createLife()
  const clouds = cloudParticles()
  const EMO = impulse ? EMOTIONS[impulse] : PREVIEW_EMOTION
  const ACC = EMO.acc

  // 静的な面・線の色は、染まり具合の段階が変わったときだけ作り直す（画面ごとに色が違うため、ここで持つ）
  const faceTint = new Int16Array(scene.faces.length).fill(-1)
  const faceFill: string[] = []
  const faceEdge: string[] = []
  const lineTint = new Int16Array(scene.lines.length).fill(-1)
  const lineStroke: string[] = []

  // 毎フレーム作り直す、動くもの（車・電車・船・牛など）とレア演出の形
  const dynFaces: Face[] = []
  const dynLines: Line[] = []
  const dyn = createBuilder(dynFaces, dynLines)

  const TREES = treeSprites()
  const STARS = townStars()
  const SA = sprite(ACC)
  const SAs = sprite(ACC, true)
  const SA2 = sprite(EMO.acc2)
  const SU = sprite(EMO.under, true)
  const IKKI_UNDER = sprite([255, 90, 30], true)
  const SETTLE_UNDER = sprite([255, 200, 100], true)
  const PACK_UNDER = sprite([120, 190, 255], true)
  const GLOW_SPRITES = scene.glows.map(g => sprite(g.c))
  const glow = (s: HTMLCanvasElement, x: number, y: number, r: number, a: number) => drawGlow(ctx, s, x, y, r, a)

  let W = 1
  let H = 1
  let DPR = 1
  let T = 0
  let activity = PREVIEW_ACTIVITY
  let activityTarget = PREVIEW_ACTIVITY
  let flare = 0
  let drawn = false

  const cam = { yaw: 0.6, pitch: 0.6, D: 7, k: 300, cx: 0, cy: 0, pos: [0, 0, 0] as Vec3, r: [1, 0, 0] as Vec3, u: [0, 1, 0] as Vec3, f: [0, 0, 1] as Vec3, tgt: [0, 0.3, 0] as Vec3 }

  function setupCam(): void {
    const cp = Math.cos(cam.pitch)
    const sp = Math.sin(cam.pitch)
    cam.pos = [cam.tgt[0] + cam.D * cp * Math.sin(cam.yaw), cam.tgt[1] + cam.D * sp, cam.tgt[2] - cam.D * cp * Math.cos(cam.yaw)]
    cam.f = nrm(sub3(cam.tgt, cam.pos))
    cam.r = nrm(cross3([0, 1, 0], cam.f))
    cam.u = cross3(cam.f, cam.r)
  }

  function P(p: Vec3): Projected {
    const v: Vec3 = [p[0] - cam.pos[0], p[1] - cam.pos[1], p[2] - cam.pos[2]]
    const z = dot3(v, cam.f)
    const s = cam.k * cam.D / Math.max(0.05, z)
    return { x: cam.cx + dot3(v, cam.r) * s, y: cam.cy - dot3(v, cam.u) * s, z, s }
  }

  function cloudBand(list: readonly CloudParticle[], cx: number, cy: number, wid: number, hgt: number, alpha: number, col: string): void {
    ctx.fillStyle = col
    for (const c of list) {
      const xx = (c.x + T * c.sp) % 1
      const yy = c.y
      const lump = 0.55 + 0.45 * Math.sin(xx * 19 + c.y * 7) * Math.sin(xx * 7 - c.y * 3)
      const d = Math.abs(yy - 0.5) * 2
      if (d > lump) continue
      const a = alpha * (1 - d / Math.max(0.05, lump)) * (0.5 + 0.5 * Math.sin(T * 1.2 + c.a * 9)) * Math.sin(xx * Math.PI)
      if (a < 0.02) continue
      ctx.globalAlpha = a
      const sz = c.sz * Math.max(1, cam.k / 200)
      ctx.fillRect(cx + (xx - 0.5) * wid - sz / 2, cy + (yy - 0.5) * hgt - sz / 2, sz, sz)
    }
  }

  // 街ごとの描画（名所の光・遠景）に渡す道具。値は毎フレーム更新する
  const kit: DrawKit = { ctx, P, glow, sprite, cloudBand, cam, W: 1, T: 0, motion: 1 }

  // ================= 感情の光 =================
  const effects: PressEffect[] = []
  /** にぎわいから決まる光の強さ。票が0でも基本の光は残す（USM Activity 2） */
  const level = () => 0.35 + 0.65 * activity
  const tops = (): Vec3 => {
    const x = rnd(-0.95, 0.95)
    const z = rnd(-0.95, 0.95)
    return [x, scene.heightAt(x, z) + 0.006, z]
  }
  // 一揆したい：台座から舞い上がる火の粉
  const embers: Ember[] = []
  // 骨を埋めたい：高台を這う金色の根
  const roots: Root[] = []
  // 荷物をまとめたい：台座から上へ流れ去る光
  const streams: Stream[] = []

  function trimEmbers(): void {
    if (embers.length > MAX_EMBERS) embers.splice(0, embers.length - MAX_EMBERS)
  }

  function growRoots(from: Vec3, n: number, gen: number): void {
    let p = from
    let ang = rnd(0, TAU)
    for (let i = 0; i < n; i++) {
      ang += rnd(-0.7, 0.7)
      const nx = clamp(p[0] + Math.cos(ang) * 0.06, -0.99, 0.99)
      const nz = clamp(p[2] + Math.sin(ang) * 0.06, -0.99, 0.99)
      const q: Vec3 = [nx, scene.heightAt(nx, nz) + 0.006, nz]
      roots.push({ a: p, b: q, t0: T + i * 0.06 + gen, w: Math.max(0.6, 2 - i * 0.12) })
      if (Math.random() < 0.18 && n - i > 3) growRoots(q, Math.floor((n - i) * 0.6), gen + i * 0.06)
      p = q
    }
    if (roots.length > MAX_ROOTS) roots.splice(0, roots.length - MAX_ROOTS)
  }

  if (impulse === 'settle') {
    for (const c of scene.seeds) growRoots([c[0], c[1] + 0.006, c[2]], 12, -5)
    for (const r of roots) r.t0 = -10
  }

  const rare = impulse
    ? createRareEffects({
        scene,
        impulse,
        addEmbers(from, n) {
          for (let i = 0; i < n; i++) embers.push({ p: [from[0] + rnd(-0.12, 0.12), from[1] + rnd(0, 0.05), from[2] + rnd(-0.12, 0.12)], v: [rnd(-0.25, 0.25), rnd(0.4, 1.1), rnd(-0.25, 0.25)], age: 0, life: rnd(1.5, 3), big: true })
          trimEmbers()
        },
        growRoots(from, n, delay) {
          growRoots(from, n, delay)
        },
        weak,
      })
    : null

  function pushEffect(effect: PressEffect): void {
    effects.push(effect)
    if (effects.length > MAX_EFFECTS) effects.splice(0, effects.length - MAX_EFFECTS)
  }

  function vote(): void {
    flare = 1
    const at = Math.random() < 0.45 && scene.anchors.length ? pick(scene.anchors) : tops()
    const ground: Vec3 = [at[0], scene.heightAt(at[0], at[2]) + 0.004, at[2]]
    pushEffect({ kind: 'bloom', t: 0, dur: 2.2, at, ground })
    if (impulse === 'ikki') {
      for (let i = 0; i < 70; i++) embers.push({ p: [at[0] + rnd(-0.05, 0.05), at[1], at[2] + rnd(-0.05, 0.05)], v: [rnd(-0.12, 0.12), rnd(0.25, 0.7), rnd(-0.12, 0.12)], age: 0, life: rnd(1.2, 2.4), big: true })
      trimEmbers()
    }
    if (impulse === 'settle') {
      for (let k = 0; k < 3; k++) growRoots(ground, 12 + Math.floor(Math.random() * 8), 0)
    }
    if (impulse === 'pack') {
      pushEffect({ kind: 'beam', t: 0, dur: 3, at })
      for (let i = 0; i < 40; i++) streams.push({ p: [at[0] + rnd(-0.06, 0.06), at[1] + rnd(0, 0.1), at[2] + rnd(-0.06, 0.06)], sp: rnd(0.6, 1.3), age: 0, life: rnd(1.5, 2.6), len: rnd(0.08, 0.2), big: true })
      if (streams.length > MAX_STREAMS) streams.splice(0, streams.length - MAX_STREAMS)
    }
  }

  // ================= 描画 =================
  function resize(): void {
    W = Math.max(1, root.offsetWidth)
    H = Math.max(1, root.offsetHeight)
    DPR = Math.min(window.devicePixelRatio || 1, weak ? 1.25 : 1.5)
    canvas.width = Math.round(W * DPR)
    canvas.height = Math.round(H * DPR)
    // サムネイルは大きさが変わったときだけ描き直す
    drawn = false
  }

  function scenePoint(b: number): Projected {
    return P([Math.sin(b) * SCENERY_RADIUS, 0, Math.cos(b) * SCENERY_RADIUS])
  }

  /** 遠景：地平線の光、海のきらめき、山並み、遠くの街並み、雲 */
  function drawFar(F: FarScenery, cc: Projected, intro: number, top: number, sh: number): void {
    const yTop = Math.max(6, top - sh * 0.02)
    const yBase = cam.cy + cam.k * 0.6
    const Hf = yBase - yTop
    const yH = yTop + Hf * 0.72
    const sk = Math.max(1, cam.k / 220)
    const facing = (p: Projected) => clamp((p.z - cc.z) / 1.3, 0, 1)
    ctx.globalCompositeOperation = 'lighter'
    for (const g of F.glow) {
      const p = scenePoint(g.b * D2R)
      const fa = facing(p) * intro
      if (fa < 0.02) continue
      glow(sprite(g.c, true), p.x, yH - Hf * 0.03, Hf * g.r, g.a * fa)
    }
    for (const q of F.sea) {
      const p = scenePoint(q.b)
      const fa = facing(p) * q.ends * intro
      if (fa < 0.02) continue
      const sh2 = 0.5 + 0.5 * Math.sin(T * q.sp + q.tw + q.b * 40)
      const y = yH + q.t * Hf * F.seaH
      let a = (0.1 + 0.45 * Math.pow(sh2, 3)) * (1 - q.t * 0.5)
      if (q.t < 0.015) a = 0.45
      ctx.globalAlpha = a * fa
      ctx.fillStyle = q.t < 0.015 ? '#D2E8FF' : (sh2 > 0.85 ? '#D8F0FF' : '#6FAEF0')
      const sz = q.sz * sk * 0.85
      const gl = sz * (1.2 + 2.2 * sh2)
      ctx.fillRect(p.x - gl / 2, y - sz * 0.3, gl, sz * 0.6)
    }
    for (const q of F.ridge) {
      const p = scenePoint(q.b)
      const fa = facing(p) * q.ends * intro
      if (fa < 0.02) continue
      const crest = q.t > 0.94
      const y = yH - q.h * Hf * F.ridgeH * q.t
      ctx.globalAlpha = (crest ? 1 : 0.18 + 0.55 * q.t * q.t) * (1 - q.L * 0.25) * fa * (0.75 + 0.25 * Math.sin(T * 1.3 + q.tw))
      ctx.fillStyle = crest ? '#DCE6FA' : '#8CA3D6'
      const sz = q.sz * sk
      ctx.fillRect(p.x - sz / 2, y - sz / 2, sz, sz)
    }
    for (const q of F.sky) {
      const p = scenePoint(q.b)
      const fa = facing(p) * q.ends * intro
      if (fa < 0.02) continue
      const y = yH - q.h * Hf * q.t
      let a: number
      let col: string
      if (q.kind === 'beacon') {
        a = reducedMotion ? 0.95 : Math.max(0, Math.sin(T * 2.6 + q.tw)) * 0.95
        col = '#FF5A4A'
      }
      else if (q.kind === 'roof') {
        a = 0.75
        col = '#CFE0FF'
      }
      else if (q.kind === 'lit') {
        a = 0.55 + 0.35 * Math.sin(T * 0.7 + q.tw)
        col = '#FFD79A'
      }
      else {
        a = 0.12 + 0.18 * q.t
        col = '#7F98CF'
      }
      ctx.globalAlpha = a * fa
      ctx.fillStyle = col
      const sz = q.sz * sk
      ctx.fillRect(p.x - sz / 2, y - sz / 2, sz, sz)
    }
    for (const c of F.clouds) {
      const p = scenePoint(c.b * D2R)
      const fa = facing(p) * intro
      if (fa < 0.02) continue
      cloudBand(clouds.far, p.x, yH - Hf * c.y, Hf * c.w, Hf * 0.1, c.a * fa, '#D6E2F8')
    }
    ctx.globalCompositeOperation = 'source-over'
    ctx.globalAlpha = 1
  }

  function drawFace(v: Extract<Visible, { kind: 'face' }>, tintK: number, tb: number, intro: number, shimmer: number): void {
    const f = v.f
    ctx.beginPath()
    v.pts.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)))
    ctx.closePath()
    ctx.globalCompositeOperation = 'source-over'
    ctx.globalAlpha = intro
    let fill: string
    let edge: string
    const cached = v.idx >= 0 && faceTint[v.idx] === tb
    if (cached) {
      fill = faceFill[v.idx] ?? ''
      edge = faceEdge[v.idx] ?? ''
    }
    else {
      fill = rgba(mixc(f.rgb, ACC, tintK * (f.tier ? 0.45 : 0.25)), f.a)
      edge = rgba(mixc(f.edge, ACC, tintK * (f.tier ? 0.8 : 0.45)), 1)
      if (v.idx >= 0) {
        faceTint[v.idx] = tb
        faceFill[v.idx] = fill
        faceEdge[v.idx] = edge
      }
    }
    ctx.fillStyle = fill
    ctx.fill()
    if (f.ea < 0.2) {
      ctx.strokeStyle = fill
      ctx.lineWidth = 0.6
      ctx.stroke()
      return
    }
    ctx.globalCompositeOperation = 'lighter'
    ctx.globalAlpha = f.ea * intro * shimmer
    ctx.strokeStyle = edge
    ctx.lineWidth = f.tier ? 1.2 : 1
    ctx.stroke()
    if (f.glow) {
      ctx.globalAlpha = f.glow * 0.15 * intro
      ctx.fillStyle = 'rgba(200,235,255,1)'
      ctx.fill()
    }
  }

  function drawLine(v: Extract<Visible, { kind: 'line' }>, tintK: number, tb: number, intro: number, shimmer: number): void {
    const l = v.l
    ctx.globalCompositeOperation = 'lighter'
    ctx.globalAlpha = l.a0 * intro * shimmer
    let stroke: string
    if (v.idx >= 0 && lineTint[v.idx] === tb) stroke = lineStroke[v.idx] ?? ''
    else {
      stroke = rgba(mixc(l.col, ACC, tintK * 0.6 + l.glow * 0.1), 1)
      if (v.idx >= 0) {
        lineTint[v.idx] = tb
        lineStroke[v.idx] = stroke
      }
    }
    ctx.strokeStyle = stroke
    ctx.lineWidth = l.w
    ctx.beginPath()
    ctx.moveTo(v.a.x, v.a.y)
    ctx.lineTo(v.b.x, v.b.y)
    ctx.stroke()
  }

  /** 常時の感情の光（強さは glowK。にぎわいから決まる）。プレビューでは描かない */
  function drawEmotion(dt: number, glowK: number, intro: number): void {
    const ambient = !reducedMotion
    if (impulse === 'ikki') {
      // 下から照らす火と、舞い上がる火の粉
      if (ambient && Math.random() < 18 * glowK * dt * 3) {
        for (let i = 0; i < 2; i++) embers.push({ p: tops(), v: [rnd(-0.05, 0.05), rnd(0.15, 0.4), rnd(-0.05, 0.05)], age: 0, life: rnd(1.5, 3) })
      }
      const und = P([0, BASE_Y - 0.05, 0])
      glow(IKKI_UNDER, und.x, und.y, cam.k * 1.4, 0.45 * glowK * (ambient ? 0.8 + 0.2 * Math.sin(T * 13) : 1))
      for (let i = embers.length - 1; i >= 0; i--) {
        const e = embers[i]
        if (!e) continue
        e.age += dt
        if (e.age > e.life) {
          embers.splice(i, 1)
          continue
        }
        e.p = [e.p[0] + e.v[0] * dt + Math.sin(T * 3 + i) * 0.002, e.p[1] + e.v[1] * dt, e.p[2] + e.v[2] * dt]
        const q = P(e.p)
        const k = e.age / e.life
        glow(k < 0.4 ? SA2 : SA, q.x, q.y, (e.big ? 3.2 : 2.4) * (1 - k * 0.5), (1 - k) * (0.6 + 0.4 * Math.sin(T * 20 + i)))
      }
    }
    else if (impulse === 'settle') {
      // 高台の金色の根と、根を伝わる脈
      for (let i = 0; i < roots.length; i++) {
        const r = roots[i]
        if (!r) continue
        const k = clamp((T - r.t0) / 0.25, 0, 1)
        if (k <= 0) continue
        const a = P(r.a)
        const b0 = P(r.b)
        const b = { x: a.x + (b0.x - a.x) * k, y: a.y + (b0.y - a.y) * k }
        const pulse = ambient ? 0.55 + 0.45 * Math.sin(T * 2.2 - i * 0.15) : 0.8
        ctx.globalAlpha = Math.min(1, (0.35 + 0.5 * glowK) * pulse * intro)
        ctx.strokeStyle = rgba(EMO.acc, 1)
        ctx.lineWidth = r.w * Math.max(0.8, cam.k / 360)
        ctx.beginPath()
        ctx.moveTo(a.x, a.y)
        ctx.lineTo(b.x, b.y)
        ctx.stroke()
        if (i % 7 === 0) glow(SAs, b.x, b.y, 6 + 6 * glowK, 0.35 * pulse)
      }
      if (ambient && Math.random() < dt * 14 * glowK) embers.push({ p: tops(), v: [rnd(-0.02, 0.02), rnd(0.05, 0.12), rnd(-0.02, 0.02)], age: 0, life: rnd(2, 3.5) })
      for (let i = embers.length - 1; i >= 0; i--) {
        const e = embers[i]
        if (!e) continue
        e.age += dt
        if (e.age > e.life) {
          embers.splice(i, 1)
          continue
        }
        e.p = [e.p[0] + e.v[0] * dt, e.p[1] + e.v[1] * dt, e.p[2] + e.v[2] * dt]
        const q = P(e.p)
        glow(SA2, q.x, q.y, 2.6, Math.sin(e.age / e.life * Math.PI) * 0.8)
      }
      const und = P([0, 0.2, 0])
      glow(SETTLE_UNDER, und.x, und.y, cam.k * 1.5, 0.22 * glowK)
    }
    else if (impulse === 'pack') {
      // 上へ流れ去る冷たい光
      if (ambient && Math.random() < dt * 22 * glowK) {
        for (let i = 0; i < 2; i++) streams.push({ p: tops(), sp: rnd(0.35, 0.8), age: 0, life: rnd(2, 3.5), len: rnd(0.06, 0.16) })
      }
      for (let i = streams.length - 1; i >= 0; i--) {
        const s = streams[i]
        if (!s) continue
        s.age += dt
        if (s.age > s.life) {
          streams.splice(i, 1)
          continue
        }
        s.p = [s.p[0], s.p[1] + s.sp * dt * (1 + s.age), s.p[2]]
        const a = P(s.p)
        const b = P([s.p[0], s.p[1] - s.len * (1 + s.age), s.p[2]])
        const k = s.age / s.life
        const gr = ctx.createLinearGradient(a.x, a.y, b.x, b.y)
        gr.addColorStop(0, rgba(EMO.acc2, (1 - k) * 0.9))
        gr.addColorStop(1, rgba(EMO.acc, 0))
        ctx.globalAlpha = 1
        ctx.strokeStyle = gr
        ctx.lineWidth = s.big ? 2.2 : 1.4
        ctx.beginPath()
        ctx.moveTo(a.x, a.y)
        ctx.lineTo(b.x, b.y)
        ctx.stroke()
        glow(SA, a.x, a.y, 2.5, (1 - k) * 0.8)
      }
      const und = P([0, 0.3, 0])
      glow(PACK_UNDER, und.x, und.y - cam.k * 0.4, cam.k * 1.3, 0.22 * glowK)
    }
  }

  /** 投票の演出：押した場所の光と広がる輪、荷物をまとめたいは空への光の柱 */
  function drawPressEffects(dt: number): void {
    for (let i = effects.length - 1; i >= 0; i--) {
      const e = effects[i]
      if (!e) continue
      e.t += dt
      if (e.t > e.dur) {
        effects.splice(i, 1)
        continue
      }
      const k = e.t / e.dur
      if (e.kind === 'bloom') {
        const p = P(e.at)
        glow(SA, p.x, p.y, (0.12 + 0.25 * easeOut(Math.min(1, e.t * 3))) * p.s * (1 - k), 1 - k)
        glow(SAs, p.x, p.y, 0.55 * p.s * easeOut(k), (1 - k) * 0.7)
        const gy = e.ground[1]
        const R = 0.04 + 0.36 * easeOut(k)
        ctx.globalAlpha = (1 - k) * 0.9
        ctx.strokeStyle = rgba(EMO.acc2, 1)
        ctx.lineWidth = 2
        ctx.beginPath()
        for (let j = 0; j <= 40; j++) {
          const a = j / 40 * TAU
          const q = P([e.ground[0] + Math.cos(a) * R, gy, e.ground[2] + Math.sin(a) * R])
          if (j) ctx.lineTo(q.x, q.y)
          else ctx.moveTo(q.x, q.y)
        }
        ctx.stroke()
      }
      else {
        const a = P(e.at)
        const b = P([e.at[0], e.at[1] + 3, e.at[2]])
        const w = (1 - k) * 0.05 * a.s + 2
        const gr = ctx.createLinearGradient(a.x, a.y, b.x, b.y)
        gr.addColorStop(0, rgba(EMO.acc2, (1 - k) * 0.9))
        gr.addColorStop(1, rgba(EMO.acc, 0))
        ctx.globalAlpha = 1
        ctx.fillStyle = gr
        ctx.beginPath()
        ctx.moveTo(a.x - w, a.y)
        ctx.lineTo(a.x + w, a.y)
        ctx.lineTo(b.x + w * 0.2, b.y)
        ctx.lineTo(b.x - w * 0.2, b.y)
        ctx.closePath()
        ctx.fill()
      }
    }
  }

  let last = performance.now()

  function render(now: number): void {
    // 画面外（隣の衝動・非表示の画面）にいる間は描かない。スワイプ中は隣も見えるので描く
    const vr = root.getBoundingClientRect()
    if (vr.width < 2 || vr.right <= 0 || vr.left >= (window.innerWidth || 1e9)) {
      last = now
      return
    }
    // 大きさは resize と同じく 1 以上に丸めて比べる（大きさ 0 の間に毎回作り直さない）
    if (Math.abs(Math.max(1, root.offsetWidth) - W) > 0.5 || Math.abs(Math.max(1, root.offsetHeight) - H) > 0.5) resize()
    // サムネイルは止まった絵なので、1回描いたら描き直さない
    if (thumb && drawn) {
      last = now
      return
    }
    drawn = true
    let dt = (now - last) / 1000
    last = now
    if (!(dt > 0)) dt = 0
    if (dt > 0.1) dt = 0.1
    T += dt
    const sc = vr.width / (root.offsetWidth || 1) || 1
    const st = stageEl.getBoundingClientRect()
    const sw = st.width / sc
    const sh = st.height / sc
    const top = (st.top - vr.top) / sc
    const intro = intro0 ? easeOut(clamp(T / 2.4, 0, 1)) : 1
    activity += (activityTarget - activity) * Math.min(1, dt * VISUAL_EASE_PER_SEC)
    const LV = level()
    flare = Math.max(0, flare - dt * 0.8)
    const flicker = impulse === 'ikki' && !reducedMotion ? 0.85 + 0.15 * Math.sin(T * 9) * Math.sin(T * 5.3) : 1
    const glowK = LV * flicker + flare * 0.5
    const motion = reducedMotion || thumb ? 0 : 1

    cam.k = Math.min(sw * 0.36, sh * 0.44)
    cam.cx = (st.left - vr.left) / sc + sw / 2
    cam.cy = top + sh * 0.55 + Math.sin(T * 0.8) * 4 * motion + (1 - intro) * sh * 0.3
    cam.yaw = thumb ? THUMB_YAW : 0.6 + T * 0.1 * motion
    cam.pitch = 0.6
    setupCam()
    kit.W = W
    kit.T = T
    kit.motion = motion

    // 宇宙の背景
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0)
    ctx.globalCompositeOperation = 'source-over'
    ctx.globalAlpha = 1
    const bg = ctx.createLinearGradient(0, 0, 0, H)
    bg.addColorStop(0, '#000208')
    bg.addColorStop(0.6, '#020818')
    bg.addColorStop(1, '#03091a')
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, W, H)
    ctx.globalAlpha = 0.8
    for (let x = -((T * 3 * motion) % 1024); x < W; x += 1024) {
      for (let y = 0; y < H; y += 1024) ctx.drawImage(STARS, x, y)
    }
    const neb = ctx.createRadialGradient(cam.cx, cam.cy, cam.k * 0.3, cam.cx, cam.cy, cam.k * 2.6)
    neb.addColorStop(0, rgba(EMO.neb, 0.35 + 0.25 * glowK))
    neb.addColorStop(1, rgba(EMO.neb, 0))
    ctx.globalAlpha = 1
    ctx.fillStyle = neb
    ctx.fillRect(0, 0, W, H)

    // 投影機の円盤と下からの光
    ctx.globalCompositeOperation = 'lighter'
    const pc = P([0, -0.6, 0])
    for (let k = 0; k < 4; k++) {
      ctx.globalAlpha = (0.35 - k * 0.07) * intro
      ctx.strokeStyle = rgba(EMO.under, 1)
      ctx.lineWidth = 1
      ctx.beginPath()
      for (let i = 0; i <= 48; i++) {
        const a = i / 48 * TAU
        const q = P([Math.cos(a) * (0.5 + k * 0.32), -0.6, Math.sin(a) * (0.5 + k * 0.32)])
        if (i) ctx.lineTo(q.x, q.y)
        else ctx.moveTo(q.x, q.y)
      }
      ctx.stroke()
    }
    glow(SU, pc.x, pc.y - cam.k * 0.3, cam.k * 1.5, (0.35 + 0.45 * glowK) * intro)
    for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
      const a = P([x * 0.5, -0.6, z * 0.5])
      const b = P([x, BASE_Y, z])
      const gr = ctx.createLinearGradient(a.x, a.y, b.x, b.y)
      gr.addColorStop(0, rgba(EMO.under, 0.35 * intro))
      gr.addColorStop(1, rgba(EMO.under, 0))
      ctx.globalAlpha = 1
      ctx.strokeStyle = gr
      ctx.lineWidth = 1.2
      ctx.beginPath()
      ctx.moveTo(a.x, a.y)
      ctx.lineTo(b.x, b.y)
      ctx.stroke()
    }
    ctx.globalCompositeOperation = 'source-over'

    // 遠景（共通の粒子と、街ごとの遠景）
    const center = P([0, 0, 0])
    drawFar(scene.far, center, intro, top, sh)
    life.far?.(kit, { center, intro, top, stageHeight: sh })
    // 台座の下を流れる雲の粒子
    ctx.globalCompositeOperation = 'lighter'
    cloudBand(clouds.under, cam.cx, cam.cy + cam.k * 0.72, Math.min(cam.k * 3.4, W * 1.1), cam.k * 0.4, 0.65 * intro, '#C2D2F2')
    ctx.globalCompositeOperation = 'source-over'
    ctx.globalAlpha = 1

    // 動くもの・レア演出の形は毎フレーム作り直す
    dynFaces.length = 0
    dynLines.length = 0
    life.build(dyn, dt, kit)
    rare?.build(dyn, T)

    // ホログラムの面と線、木、光る点を奥から手前へ
    const vis: Visible[] = []
    const addFace = (f: Face, idx: number) => {
      if (dot3(f.n, sub3(cam.pos, f.ctr)) <= 0) return
      const pts = f.p.map(P)
      let z = 0
      for (const q of pts) z += q.z
      vis.push({ kind: 'face', z: z / pts.length, pts, f, idx })
    }
    scene.faces.forEach(addFace)
    for (const f of dynFaces) addFace(f, -1)
    const addLine = (l: Line, idx: number) => {
      if (l.n && dot3(l.n, sub3(cam.pos, l.a)) <= 0) return
      const a = P(l.a)
      const b = P(l.b)
      vis.push({ kind: 'line', z: (a.z + b.z) / 2 - 0.02, l, idx, a, b })
    }
    scene.lines.forEach(addLine)
    for (const l of dynLines) addLine(l, -1)
    scene.trees.forEach((t, index) => {
      const q = P(t.p)
      vis.push({ kind: 'tree', z: q.z - 0.01, tree: index, q })
    })
    scene.glows.forEach((g, index) => {
      const q = P(g.p)
      vis.push({ kind: 'glow', z: q.z - 0.012, g: index, q })
    })
    vis.sort((a, b) => b.z - a.z)
    const tintK = Math.round(clamp(0.15 + 0.35 * glowK, 0, 0.7) * 16) / 16
    const tb = Math.round(tintK * 16)
    const shimmer = motion ? 0.92 + 0.08 * Math.sin(T * 30) : 0.96
    for (const v of vis) {
      if (v.kind === 'tree') {
        const tree = scene.trees[v.tree]
        const img = tree ? TREES[tree.kind] : undefined
        if (!tree || !img) continue
        const h = 0.085 * tree.sz * v.q.s
        const w = h * 0.72
        ctx.globalCompositeOperation = 'source-over'
        ctx.globalAlpha = 0.95 * intro
        ctx.drawImage(img, v.q.x - w / 2, v.q.y - h * 0.96, w, h)
      }
      else if (v.kind === 'glow') {
        const g = scene.glows[v.g]
        const s = GLOW_SPRITES[v.g]
        if (!g || !s) continue
        ctx.globalCompositeOperation = 'lighter'
        glow(s, v.q.x, v.q.y, g.r * v.q.s, 0.9 * intro)
      }
      else if (v.kind === 'line') drawLine(v, tintK, tb, intro, shimmer)
      else drawFace(v, tintK, tb, intro, shimmer)
    }

    // 名所の光（街ごと）
    ctx.globalCompositeOperation = 'lighter'
    life.highlight(kit, intro, dt)
    ctx.globalCompositeOperation = 'lighter'

    drawEmotion(dt, glowK, intro)
    drawPressEffects(dt)
    rare?.draw(kit, dt)

    ctx.globalCompositeOperation = 'source-over'
    ctx.globalAlpha = 1
    const vg = ctx.createRadialGradient(W / 2, H * 0.45, Math.min(W, H) * 0.35, W / 2, H * 0.45, Math.max(W, H) * 0.8)
    vg.addColorStop(0, 'rgba(0,0,0,0)')
    vg.addColorStop(1, 'rgba(0,0,0,0.5)')
    ctx.fillStyle = vg
    ctx.fillRect(0, 0, W, H)
  }

  resize()
  const unsubscribe = subscribeFrame(render)

  return {
    setVisual(visual: ImpulseVisual) {
      activityTarget = visual.activity
    },
    play(choice: EffectChoice) {
      vote()
      if (choice.kind === 'rare') rare?.start()
    },
    setReducedMotion(value: boolean) {
      reducedMotion = value
    },
    destroy() {
      unsubscribe()
    },
  }
}
