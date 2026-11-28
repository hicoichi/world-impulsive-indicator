// 街の舞台（街タイプ A〜D）の共通の形。描画エンジン（engine.ts）はどの街かを知らない。
// 舞台は衝動によらないため1回だけ作って全画面で使い回し、動くもの（車・電車・牛など）は画面ごとに持つ

import type { RGB, Vec3 } from '../math'
import type { Builder, CloudParticle, Face, FarScenery, GlowPoint, HeightFn, Line, Tree } from './geometry'

export interface Projected {
  x: number
  y: number
  z: number
  s: number
}

/** 名所の光を描くための道具。エンジンが毎フレーム渡す */
export interface DrawKit {
  ctx: CanvasRenderingContext2D
  /** 3D の点を画面に投影する */
  P(p: Vec3): Projected
  glow(sprite: HTMLCanvasElement, x: number, y: number, r: number, a: number): void
  sprite(rgb: RGB, soft?: boolean): HTMLCanvasElement
  cloudBand(list: readonly CloudParticle[], cx: number, cy: number, wid: number, hgt: number, alpha: number, col: string): void
  /** カメラの拡大率（台座の大きさの目安）と中心 */
  cam: { k: number, cx: number, cy: number }
  /** 画面の幅 */
  W: number
  /** 経過秒（動きを減らす設定では進まない部分がある） */
  T: number
  /** 動きを減らす設定では 0 */
  motion: number
}

/** 遠景を描く範囲（舞台の上端の位置と高さ） */
export interface FarFrame {
  /** 台座の中心の投影（遠景の手前・奥の判定に使う） */
  center: Projected
  intro: number
  top: number
  stageHeight: number
}

/** 画面ごとの動くもの */
export interface TownLife {
  /** 毎フレーム作り直す面と線（車・電車・船・牛など） */
  build(b: Builder, dt: number, kit: DrawKit): void
  /** 面を描いた後の光（灯台・ビルの灯り・車のライトなど） */
  highlight(kit: DrawKit, intro: number, dt: number): void
  /** 共通の遠景の後に描く、その街だけの遠景（街タイプ A の富士山） */
  far?(kit: DrawKit, frame: FarFrame): void
}

export interface TownScene {
  faces: Face[]
  lines: Line[]
  trees: Tree[]
  /** 光る点（つつじなど） */
  glows: GlowPoint[]
  heightAt: HeightFn
  /** 投票の演出の起点（名所の上など） */
  anchors: Vec3[]
  /** 骨を埋めたいの根が最初から伸びている場所 */
  seeds: Vec3[]
  /** レア演出：巨大な旗が立つ場所、飛行機が走り出す場所と向き、ロケットの発射台 */
  flagAt: Vec3
  padAt: Vec3
  padDir: number
  launchAt: Vec3
  far: FarScenery
  createLife(): TownLife
}

/** 粒子の数。低性能の端末では減らす（USM §5「パフォーマンス」） */
export interface SceneDensity {
  /** 1 が UI モックの数。遠景・雲の粒子に掛ける */
  particles: number
}
