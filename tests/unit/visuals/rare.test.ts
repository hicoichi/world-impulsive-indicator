import { afterEach, describe, expect, test, vi } from 'vitest'
import { createRareEffects } from '../../../app/visuals/town/rare'
import type { DrawKit } from '../../../app/visuals/town/scene'
import { townScene } from '../../../app/visuals/town/engine'

// 骨を埋めたいのレア演出（光の大樹。docs/街_レア演出調整/KnScene.dc.html）。
// 描画の中身は確かめず、光の数（glow の呼び出し）で葉の数・木の本数を数える
function fakeKit() {
  const glow = vi.fn()
  const ctx = new Proxy({}, { get: () => () => {}, set: () => true }) as unknown as CanvasRenderingContext2D
  const kit: DrawKit = {
    ctx,
    P: p => ({ x: p[0] * 100, y: p[1] * 100, z: 5, s: 100 }),
    glow,
    sprite: () => document.createElement('canvas'),
    cloudBand: () => {},
    cam: { k: 300, cx: 0, cy: 0 },
    W: 390,
    T: 0,
    motion: 1,
  }
  return { kit, glow }
}

function setup(weak = false) {
  // 枝分かれと葉の配置を毎回同じにする
  vi.spyOn(Math, 'random').mockReturnValue(0.3)
  const growRoots = vi.fn()
  const rare = createRareEffects({ scene: townScene('b'), impulse: 'settle', addEmbers: () => {}, growRoots, weak })
  return { rare, growRoots }
}

/** 葉がすべて灯った頃（落ち始める前）まで進め、最後のフレームの光の数を返す */
function glowsAt(rare: ReturnType<typeof setup>['rare'], seconds: number): number {
  const { kit, glow } = fakeKit()
  const step = 0.1
  for (let t = 0; t < seconds; t += step) {
    glow.mockClear()
    rare.draw(kit, step)
  }
  return glow.mock.calls.length
}

afterEach(() => vi.restoreAllMocks())

describe('骨を埋めたいのレア演出（光の大樹）', () => {
  test('根を7本、街の中心から台座へ伸ばす', () => {
    const { rare, growRoots } = setup()
    rare.start()
    expect(growRoots).toHaveBeenCalledTimes(7)
    const [from] = growRoots.mock.calls[0] ?? []
    expect(from?.[0]).toBe(0)
    expect(from?.[2]).toBe(0)
  })

  test('葉の光が灯り、12秒で消える', () => {
    const { rare } = setup()
    rare.start()
    expect(glowsAt(rare, 6)).toBeGreaterThan(500)
    expect(glowsAt(rare, 7)).toBe(0)
  })

  test('木は同時に1本まで（続けて起きたら入れ替える）', () => {
    const one = setup()
    one.rare.start()
    const single = glowsAt(one.rare, 6)
    vi.restoreAllMocks()
    const two = setup()
    two.rare.start()
    two.rare.start()
    expect(glowsAt(two.rare, 6)).toBe(single)
  })

  test('低性能の端末では葉の光を半分にする', () => {
    const normal = setup()
    normal.rare.start()
    const full = glowsAt(normal.rare, 6)
    vi.restoreAllMocks()
    const weak = setup(true)
    weak.rare.start()
    const half = glowsAt(weak.rare, 6)
    expect(half).toBeLessThan(full * 0.6)
    expect(half).toBeGreaterThan(full * 0.4)
  })
})
