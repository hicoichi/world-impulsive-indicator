// 街のビジュアル（街タイプ A〜D）の名前と説明。値は UI モック（docs/MVP_SP版_画面遷移あり/Create.dc.html）のもの。
// 汎用のテンプレートで、特定の街との地理的な一致を保証しない（MVP USM US-03）。種類と順序は shared/domain/page.ts

import type { TownType } from '#shared/domain/page'

export interface TownTypeInfo {
  title: string
  sub: string
  desc: string
}

export const TOWN_TYPE_INFO: Record<TownType, TownTypeInfo> = {
  a: { title: '街タイプA', sub: '山と森と田園', desc: '山林と田園、街並みが共存するジオラマ。遠くに山と海が見えます。' },
  b: { title: '街タイプB', sub: '住宅街', desc: '家々が並ぶ住宅街。川と公園、学校のある穏やかな街です。' },
  c: { title: '街タイプC', sub: '都市', desc: 'ビルが密集する都市部。高架の鉄道と高速道路が走ります。' },
  d: { title: '街タイプD', sub: '海辺の町', desc: '湾と砂浜、港のある海辺の町。斜面に家々が連なります。' },
}

/** 英字の小さな識別ラベル（例：TOWN TYPE A） */
export function townCode(town: TownType): string {
  return `TOWN TYPE ${town.toUpperCase()}`
}

/** 作成画面のレア演出の初期値（2026-11-28 決定：ON） */
export const DEFAULT_RARE = true
