import { afterEach, describe, expect, test, vi } from 'vitest'
import { TOWN_IMPULSE_KEYS, TOWN_TYPES, type TownImpulseKey, type TownType } from '#shared/domain/page'
import { IDLE_VISUAL } from '../../../app/domain/visualState'
import { createTownEngine, townScene, type TownPreview } from '../../../app/visuals/town/engine'
import { heightAt } from '../../../app/visuals/town/townA'

// happy-dom には Canvas 2D がないため、呼び出しを数えるだけの偽物を使う。
// 描画の中身は確かめず、例外なく描き続けられること・止められることだけを確かめる
function fakeContext() {
  const calls = { fill: 0, stroke: 0, drawImage: 0 }
  const gradient = { addColorStop: () => {} }
  const target: Record<string, unknown> = {
    createLinearGradient: () => gradient,
    createRadialGradient: () => gradient,
    fill: () => {
      calls.fill++
    },
    stroke: () => {
      calls.stroke++
    },
    drawImage: () => {
      calls.drawImage++
    },
  }
  const ctx = new Proxy(target, {
    get(t, key) {
      if (typeof key === 'string' && key in t) return t[key]
      return () => {}
    },
    set(t, key, value) {
      if (typeof key === 'string') t[key] = value
      return true
    },
  })
  return { ctx, calls }
}

function setup(impulse: TownImpulseKey | null, town: TownType = 'a', preview?: TownPreview) {
  const { ctx, calls } = fakeContext()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ctx as unknown as CanvasRenderingContext2D)
  const frames: FrameRequestCallback[] = []
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => {
    frames.push(fn)
    return frames.length
  })
  vi.stubGlobal('cancelAnimationFrame', () => {})
  const root = document.createElement('div')
  const stage = document.createElement('div')
  const canvas = document.createElement('canvas')
  const rect = { x: 0, y: 0, left: 0, top: 0, right: 390, bottom: 844, width: 390, height: 844, toJSON: () => ({}) }
  root.getBoundingClientRect = () => rect
  stage.getBoundingClientRect = () => ({ ...rect, top: 56, height: 552, bottom: 608 })
  const engine = createTownEngine({ canvas, root, stage, impulse, town, preview, intro: true, reducedMotion: false })
  /** 描画ループを n フレーム進める */
  const run = (n: number) => {
    for (let i = 0; i < n; i++) {
      const fn = frames.shift()
      fn?.(performance.now() + i * 16)
    }
  }
  return { engine, calls, run }
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('街の舞台', () => {
  test.each(TOWN_TYPES)('地形・建物・木・遠景が作られ、作り直さない（街タイプ %s）', (town) => {
    const scene = townScene(town)
    expect(scene.faces.length).toBeGreaterThan(500)
    expect(scene.lines.length).toBeGreaterThan(300)
    expect(scene.trees.length).toBeGreaterThan(50)
    expect(scene.anchors.length).toBeGreaterThan(0)
    expect(scene.seeds.length).toBeGreaterThan(0)
    expect(scene.far.sea.length + scene.far.ridge.length + scene.far.sky.length).toBeGreaterThan(1000)
    expect(townScene(town)).toBe(scene)
  })

  test('4種類は別の舞台', () => {
    const faces = TOWN_TYPES.map(town => townScene(town).faces.length)
    expect(new Set(faces).size).toBe(4)
  })

  test.each(TOWN_TYPES)('低性能の端末向けに、遠景の粒子を減らせる（街タイプ %s）', (town) => {
    const count = (s: ReturnType<typeof townScene>) => s.far.sea.length + s.far.ridge.length + s.far.sky.length
    expect(count(townScene(town, { particles: 0.5 }))).toBeLessThan(count(townScene(town)))
  })

  test('街タイプA の高さは、名所のあたりで UI モックの値になる', () => {
    // 十国峠は約 770 m（0.7）、役場のある低地は約 20 m（0.03）
    expect(heightAt(0.68, 0.34)).toBeCloseTo(0.7, 1)
    expect(heightAt(-0.58, -0.56)).toBeCloseTo(0.03, 1)
  })

  test.each(TOWN_TYPES)('レア演出の旗・飛行機・ロケットの場所は台座の上（街タイプ %s）', (town) => {
    const scene = townScene(town)
    for (const p of [scene.flagAt, scene.padAt, scene.launchAt]) {
      expect(Math.abs(p[0])).toBeLessThanOrEqual(1)
      expect(Math.abs(p[2])).toBeLessThanOrEqual(1)
    }
  })
})

describe('街の描画エンジン', () => {
  const cases = TOWN_TYPES.flatMap(town => TOWN_IMPULSE_KEYS.map(impulse => [town, impulse] as const))

  test.each(cases)('例外なく描き続け、投票の演出とレア演出を重ねられる（街タイプ %s・%s）', (town, impulse) => {
    const { engine, calls, run } = setup(impulse, town)
    engine.setVisual({ ...IDLE_VISUAL, activity: 0.8 })
    run(30)
    for (let i = 0; i < 40; i++) engine.play({ kind: 'normal', index: 0 })
    for (let i = 0; i < 6; i++) engine.play({ kind: 'rare' })
    run(200)
    expect(calls.fill).toBeGreaterThan(0)
    expect(calls.drawImage).toBeGreaterThan(0)
    engine.destroy()
  })

  test('荷物をまとめたいのレアは、飛行機でもロケットでも描ける', () => {
    for (const r of [0.1, 0.9]) {
      vi.spyOn(Math, 'random').mockReturnValue(r)
      const { engine, run } = setup('pack', 'c')
      engine.play({ kind: 'rare' })
      expect(() => run(120)).not.toThrow()
      engine.destroy()
      vi.restoreAllMocks()
    }
  })

  test('動きを減らす設定でも描ける', () => {
    const { engine, run, calls } = setup('pack', 'd')
    engine.setReducedMotion(true)
    run(10)
    engine.play({ kind: 'normal', index: 0 })
    run(10)
    expect(calls.stroke).toBeGreaterThan(0)
    engine.destroy()
  })

  test('破棄したら描かない', () => {
    const { engine, run, calls } = setup('ikki')
    engine.destroy()
    run(5)
    expect(calls.fill).toBe(0)
  })

  test.each(TOWN_TYPES)('作成画面の大きなプレビューを描ける（街タイプ %s）', (town) => {
    const { engine, run, calls } = setup(null, town, 'big')
    run(20)
    expect(calls.fill).toBeGreaterThan(0)
    engine.destroy()
  })

  test('サムネイルは1回描いたら止まる', () => {
    const { engine, run, calls } = setup(null, 'b', 'thumb')
    run(1)
    const first = calls.fill
    expect(first).toBeGreaterThan(0)
    run(10)
    expect(calls.fill).toBe(first)
    engine.destroy()
  })
})
